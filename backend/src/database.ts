// Database abstraction and migrations using native node:sqlite
import { DatabaseSync } from 'node:sqlite';
import * as fs from 'fs';
import * as path from 'path';
import { CONFIG } from './config.ts';

export class Database {
  private static instance: DatabaseSync | null = null;

  private static replicateToTurso(sql: string, params: any[]): void {
    const tursoUrl = process.env.TURSO_DATABASE_URL;
    const tursoToken = process.env.TURSO_AUTH_TOKEN;
    if (!tursoUrl || !tursoToken) return;

    const httpUrl = tursoUrl.replace(/^libsql:\/\//, 'https://') + '/v2/pipeline';
    const args = params.map((p) => {
      if (p === null || p === undefined) return { type: 'null' };
      if (typeof p === 'number') return Number.isInteger(p) ? { type: 'integer', value: String(p) } : { type: 'float', value: p };
      return { type: 'text', value: String(p) };
    });

    fetch(httpUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tursoToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requests: [
          { type: 'execute', stmt: { sql, args } },
          { type: 'close' },
        ],
      }),
    }).catch((err) => {
      console.warn('[Turso Replication Warning]', err?.message || err);
    });
  }

  public static getDb(customPath?: string): DatabaseSync {
    if (!Database.instance) {
      const dbPath = customPath || CONFIG.DB_PATH;
      const dbDir = path.dirname(dbPath);
      if (!fs.existsSync(dbDir)) {
        fs.mkdirSync(dbDir, { recursive: true });
      }

      const db = new DatabaseSync(dbPath);
      // Enable foreign keys and WAL mode
      db.exec('PRAGMA foreign_keys = ON;');

      if (process.env.TURSO_DATABASE_URL && process.env.TURSO_AUTH_TOKEN) {
        const origPrepare = db.prepare.bind(db);
        (db as any).prepare = (sql: string) => {
          const stmt = origPrepare(sql);
          const origRun = stmt.run.bind(stmt);
          stmt.run = (...args: any[]) => {
            const res = origRun(...args);
            if (!Database.isHydrating) {
              Database.replicateToTurso(sql, args);
            }
            return res;
          };
          return stmt;
        };
      }

      Database.instance = db;
      Database.migrate(db);

      if (process.env.TURSO_DATABASE_URL && process.env.TURSO_AUTH_TOKEN) {
        Database.replicateSchemaToTurso();
      }
    }
    return Database.instance;
  }

  private static isHydrating: boolean = false;
  private static lastMigrationSql: string = '';

  public static async hydrateFromTurso(): Promise<void> {
    const tursoUrl = process.env.TURSO_DATABASE_URL;
    const tursoToken = process.env.TURSO_AUTH_TOKEN;
    if (!tursoUrl || !tursoToken) return;

    const db = Database.getDb();
    const tables = [
      'users',
      'families',
      'family_members',
      'refresh_tokens',
      'email_otps',
      'child_profiles',
      'devices',
      'pairing_sessions',
      'screen_time_policies',
      'app_rules',
      'app_approval_requests',
      'app_usage_records',
      'location_records',
      'geofences',
      'shared_media_items',
      'live_sessions',
    ];

    const httpUrl = tursoUrl.replace(/^libsql:\/\//, 'https://') + '/v2/pipeline';
    const requests: any[] = tables.map((t) => ({ type: 'execute', stmt: { sql: `SELECT * FROM ${t}` } }));
    requests.push({ type: 'close' });

    try {
      const resp = await fetch(httpUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${tursoToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ requests }),
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as any;
      if (!data?.results) return;

      Database.isHydrating = true;
      db.exec('PRAGMA foreign_keys = OFF;');
      for (let i = 0; i < tables.length; i++) {
        const res = data.results[i];
        if (res?.type !== 'ok') continue;
        const result = res.response?.result;
        const cols = (result?.cols || []).map((c: any) => c.name);
        const rows = result?.rows || [];
        if (cols.length === 0 || rows.length === 0) continue;

        const placeholders = cols.map(() => '?').join(', ');
        const insertSql = `INSERT OR IGNORE INTO ${tables[i]} (${cols.join(', ')}) VALUES (${placeholders})`;
        const stmt = db.prepare(insertSql);
        for (const row of rows) {
          const values = row.map((cell: any) => {
            if (!cell || cell.type === 'null') return null;
            if (cell.type === 'integer') return parseInt(cell.value, 10);
            if (cell.type === 'float') return Number(cell.value);
            return cell.value;
          });
          stmt.run(...values);
        }
      }
      db.exec('PRAGMA foreign_keys = ON;');
      console.log('[Turso] Hydrated local SQLite state from Turso Cloud');
    } catch (err: any) {
      console.warn('[Turso Hydration Warning]', err?.message || err);
    } finally {
      Database.isHydrating = false;
    }
  }

  private static replicateSchemaToTurso(): void {
    const tursoUrl = process.env.TURSO_DATABASE_URL;
    const tursoToken = process.env.TURSO_AUTH_TOKEN;
    if (!tursoUrl || !tursoToken || !Database.lastMigrationSql) return;

    const httpUrl = tursoUrl.replace(/^libsql:\/\//, 'https://') + '/v2/pipeline';
    const statements = Database.lastMigrationSql
      .split(';')
      .map((s) => s.trim())
      .filter((s) => s.length > 0 && !s.startsWith('PRAGMA'));

    const requests: any[] = statements.map((sql) => ({
      type: 'execute',
      stmt: { sql },
    }));
    requests.push({ type: 'close' });

    fetch(httpUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tursoToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ requests }),
    }).catch((err) => {
      console.warn('[Turso Schema Replication Warning]', err?.message || err);
    });
  }

  public static close(): void {
    if (Database.instance) {
      Database.instance.close();
      Database.instance = null;
    }
  }

  public static resetForTesting(): DatabaseSync {
    Database.close();
    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON;');
    Database.instance = db;
    Database.migrate(db);
    return db;
  }

  private static migrate(db: DatabaseSync): void {
    const migrationSql = `
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        name TEXT NOT NULL,
        role TEXT NOT NULL CHECK(role IN ('PARENT', 'CHILD', 'ADMIN')),
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS families (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS family_members (
        family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        role TEXT NOT NULL,
        created_at TEXT NOT NULL,
        PRIMARY KEY (family_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS refresh_tokens (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        token_hash TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        revoked INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS email_otps (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        purpose TEXT NOT NULL CHECK(purpose IN ('REGISTER', 'RESET')),
        code TEXT NOT NULL,
        verified INTEGER NOT NULL DEFAULT 0,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS child_profiles (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        age INTEGER NOT NULL,
        avatar_url TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS devices (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
        child_profile_id TEXT NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
        device_name TEXT NOT NULL,
        model TEXT NOT NULL,
        os_version TEXT NOT NULL,
        app_version TEXT NOT NULL,
        battery_level INTEGER,
        is_charging INTEGER,
        network_type TEXT,
        is_online INTEGER NOT NULL DEFAULT 0,
        last_seen_at TEXT NOT NULL,
        device_secret_hash TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS pairing_sessions (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
        child_profile_id TEXT NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
        pairing_code TEXT NOT NULL,
        nonce TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        is_consumed INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS screen_time_policies (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
        child_profile_id TEXT UNIQUE NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
        daily_limit_minutes INTEGER NOT NULL DEFAULT 120,
        bedtime_start TEXT NOT NULL DEFAULT '21:30',
        bedtime_end TEXT NOT NULL DEFAULT '07:00',
        is_bedtime_enabled INTEGER NOT NULL DEFAULT 1,
        is_device_locked INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS app_rules (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
        child_profile_id TEXT NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
        package_name TEXT NOT NULL,
        app_name TEXT NOT NULL,
        is_blocked INTEGER NOT NULL DEFAULT 0,
        daily_limit_minutes INTEGER,
        updated_at TEXT NOT NULL,
        UNIQUE (child_profile_id, package_name)
      );

      CREATE TABLE IF NOT EXISTS app_approval_requests (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
        child_profile_id TEXT NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
        device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        package_name TEXT NOT NULL,
        app_name TEXT NOT NULL,
        status TEXT NOT NULL CHECK(status IN ('PENDING', 'APPROVED', 'REJECTED')),
        requested_at TEXT NOT NULL,
        decided_at TEXT
      );

      CREATE TABLE IF NOT EXISTS app_usage_records (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
        child_profile_id TEXT NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
        device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        package_name TEXT NOT NULL,
        app_name TEXT NOT NULL,
        duration_seconds INTEGER NOT NULL,
        date TEXT NOT NULL,
        recorded_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS location_records (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
        child_profile_id TEXT NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
        device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        accuracy REAL NOT NULL,
        recorded_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS geofences (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
        child_profile_id TEXT NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        radius_meters REAL NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS shared_media_items (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
        child_profile_id TEXT NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
        device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        file_size INTEGER NOT NULL,
        media_data TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS live_sessions (
        id TEXT PRIMARY KEY,
        family_id TEXT NOT NULL REFERENCES families(id) ON DELETE CASCADE,
        child_profile_id TEXT NOT NULL REFERENCES child_profiles(id) ON DELETE CASCADE,
        device_id TEXT NOT NULL REFERENCES devices(id) ON DELETE CASCADE,
        session_type TEXT NOT NULL CHECK(session_type IN ('SCREEN_SHARE', 'CAMERA', 'AUDIO')),
        status TEXT NOT NULL,
        requested_by TEXT NOT NULL CHECK(requested_by IN ('PARENT', 'CHILD')),
        signaling_offer TEXT,
        signaling_answer TEXT,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        family_id TEXT REFERENCES families(id) ON DELETE CASCADE,
        actor_type TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        target_id TEXT,
        action TEXT NOT NULL,
        details TEXT NOT NULL,
        ip_hash TEXT NOT NULL,
        timestamp TEXT NOT NULL
      );

      -- Indices for optimal query performance and tenant queries
      CREATE INDEX IF NOT EXISTS idx_devices_family ON devices(family_id);
      CREATE INDEX IF NOT EXISTS idx_devices_child ON devices(child_profile_id);
      CREATE INDEX IF NOT EXISTS idx_usage_family_date ON app_usage_records(family_id, date);
      CREATE INDEX IF NOT EXISTS idx_location_device_rec ON location_records(device_id, recorded_at);
      CREATE INDEX IF NOT EXISTS idx_audit_family ON audit_logs(family_id, timestamp);

      -- Enforce audit immutability at SQLite engine level (prevent modification/tampering)
      CREATE TRIGGER IF NOT EXISTS trg_audit_no_update BEFORE UPDATE ON audit_logs
      BEGIN
        SELECT RAISE(FAIL, 'Audit log entries are strictly immutable and cannot be updated');
      END;

      -- Enforce prevention of INSERT OR REPLACE / overwrite on existing audit records
      CREATE TRIGGER IF NOT EXISTS trg_audit_no_replace BEFORE INSERT ON audit_logs
      WHEN EXISTS (SELECT 1 FROM audit_logs WHERE id = NEW.id)
      BEGIN
        SELECT RAISE(FAIL, 'Audit log entries are immutable and existing IDs cannot be replaced or overwritten');
      END;
    `;

    Database.lastMigrationSql = migrationSql;
    db.exec(migrationSql);
  }
}
