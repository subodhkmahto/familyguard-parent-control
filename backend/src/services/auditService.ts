// Immutable Security & Activity Audit Log Service
import { Database } from '../database.ts';
import { CryptoUtil } from '../crypto.ts';
import type { AuditLogEntry } from '../types.ts';

export class AuditService {
  static log(
    familyId: string,
    actorType: 'PARENT' | 'CHILD' | 'SYSTEM',
    actorId: string,
    action: string,
    details: string,
    ip: string = '127.0.0.1',
    targetId?: string
  ): AuditLogEntry {
    const db = Database.getDb();
    const id = CryptoUtil.generateId();
    const nowIso = new Date().toISOString();
    const ipHash = CryptoUtil.hashIp(ip);
    const dbFamilyId = (!familyId || familyId === 'GLOBAL') ? null : familyId;

    db.prepare(`
      INSERT INTO audit_logs (id, family_id, actor_type, actor_id, target_id, action, details, ip_hash, timestamp)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, dbFamilyId, actorType, actorId, targetId || null, action, details, ipHash, nowIso);

    return {
      id,
      familyId,
      actorType,
      actorId,
      targetId,
      action,
      details,
      ipHash,
      timestamp: nowIso,
    };
  }

  static getAuditLogs(familyId: string, limit: number = 100): AuditLogEntry[] {
    const db = Database.getDb();
    const rows = db.prepare(`
      SELECT * FROM audit_logs
      WHERE family_id = ?
      ORDER BY timestamp DESC
      LIMIT ?
    `).all(familyId, limit) as any[];

    return rows.map(r => ({
      id: r.id,
      familyId: r.family_id,
      actorType: r.actor_type,
      actorId: r.actor_id,
      targetId: r.target_id,
      action: r.action,
      details: r.details,
      ipHash: r.ip_hash,
      timestamp: r.timestamp,
    }));
  }
}
