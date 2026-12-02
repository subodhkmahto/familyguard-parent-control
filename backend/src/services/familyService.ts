// Family and Child Profile Management Service
import { Database } from '../database.ts';
import { CryptoUtil } from '../crypto.ts';
import { CONFIG } from '../config.ts';
import type { Family, ChildProfile, PairingSession } from '../types.ts';

export class FamilyService {
  static createFamily(ownerId: string, familyName: string): Family {
    const db = Database.getDb();
    const familyId = CryptoUtil.generateId();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO families (id, name, owner_id, created_at)
      VALUES (?, ?, ?, ?)
    `).run(familyId, familyName, ownerId, now);

    db.prepare(`
      INSERT INTO family_members (family_id, user_id, role, created_at)
      VALUES (?, ?, 'OWNER', ?)
    `).run(familyId, ownerId, now);

    return {
      id: familyId,
      name: familyName,
      ownerId,
      createdAt: now,
    };
  }

  static getFamiliesForUser(userId: string): Family[] {
    const db = Database.getDb();
    const rows = db.prepare(`
      SELECT f.id, f.name, f.owner_id, f.created_at
      FROM families f
      JOIN family_members fm ON f.id = fm.family_id
      WHERE fm.user_id = ?
    `).all(userId) as any[];

    return rows.map(r => ({
      id: r.id,
      name: r.name,
      ownerId: r.owner_id,
      createdAt: r.created_at,
    }));
  }

  static createChildProfile(familyId: string, name: string, age: number, avatarUrl?: string): ChildProfile {
    const db = Database.getDb();
    const childId = CryptoUtil.generateId();
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO child_profiles (id, family_id, name, age, avatar_url, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(childId, familyId, name, age, avatarUrl || null, now);

    // Automatically scaffold default screen time policy
    const policyId = CryptoUtil.generateId();
    db.prepare(`
      INSERT INTO screen_time_policies (id, family_id, child_profile_id, daily_limit_minutes, bedtime_start, bedtime_end, is_bedtime_enabled, is_device_locked, updated_at)
      VALUES (?, ?, ?, 120, '21:30', '07:00', 1, 0, ?)
    `).run(policyId, familyId, childId, now);

    return {
      id: childId,
      familyId,
      name,
      age,
      avatarUrl,
      createdAt: now,
    };
  }

  static getChildProfiles(familyId: string): ChildProfile[] {
    const db = Database.getDb();
    const rows = db.prepare(`
      SELECT * FROM child_profiles WHERE family_id = ?
    `).all(familyId) as any[];

    return rows.map(r => ({
      id: r.id,
      familyId: r.family_id,
      name: r.name,
      age: r.age,
      avatarUrl: r.avatar_url,
      createdAt: r.created_at,
    }));
  }

  /**
   * Generates a 5-minute single-use pairing session
   */
  static createPairingSession(familyId: string, childProfileId: string): { session: PairingSession; qrPayload: string } {
    const db = Database.getDb();
    const sessionId = CryptoUtil.generateId();
    const pairingCode = CryptoUtil.generatePairingCode();
    const nonce = CryptoUtil.generateNonce(16);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + CONFIG.PAIRING_NONCE_TTL_SECONDS * 1000).toISOString();

    db.prepare(`
      INSERT INTO pairing_sessions (id, family_id, child_profile_id, pairing_code, nonce, expires_at, is_consumed, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?)
    `).run(sessionId, familyId, childProfileId, pairingCode, nonce, expiresAt, now.toISOString());

    const session: PairingSession = {
      id: sessionId,
      familyId,
      childProfileId,
      pairingCode,
      nonce,
      expiresAt,
      isConsumed: false,
      createdAt: now.toISOString(),
    };

    // QR Payload with signature
    const qrData = JSON.stringify({
      familyId,
      childProfileId,
      pairingCode,
      nonce,
      expiresAt,
    });
    const signature = CryptoUtil.signJwt({ qrData }, CONFIG.DEVICE_SECRET_KEY, CONFIG.PAIRING_NONCE_TTL_SECONDS);
    const qrPayload = `FGPAIR:${CryptoUtil.base64UrlEncode(qrData)}.${signature}`;

    return { session, qrPayload };
  }
}
