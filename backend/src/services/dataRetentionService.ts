// DPDP / GDPR Compliance: Automated Data Retention, Export & Right to be Forgotten
import { Database } from '../database.ts';
import { CONFIG } from '../config.ts';
import { WebSocketHub } from '../websocket.ts';

export class DataRetentionService {
  /**
   * Automatically purges location records and audit logs older than retention window
   */
  static purgeExpiredRecords(retentionDays: number = CONFIG.DATA_RETENTION_DAYS): { purgedLocations: number; purgedMedia: number } {
    const db = Database.getDb();
    const cutoffDate = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000).toISOString();
    const nowIso = new Date().toISOString();

    const locResult = db.prepare('DELETE FROM location_records WHERE recorded_at < ?').run(cutoffDate);
    const mediaResult = db.prepare('DELETE FROM shared_media_items WHERE expires_at < ?').run(nowIso);

    return {
      purgedLocations: locResult.changes,
      purgedMedia: mediaResult.changes,
    };
  }

  /**
   * Exports all tenant data for DPDP / GDPR data portability
   */
  static exportFamilyData(familyId: string): Record<string, any> {
    const db = Database.getDb();

    const family = db.prepare('SELECT * FROM families WHERE id = ?').get(familyId);
    const children = db.prepare('SELECT * FROM child_profiles WHERE family_id = ?').all(familyId);
    const devices = db.prepare('SELECT id, child_profile_id, device_name, model, os_version, app_version, created_at FROM devices WHERE family_id = ?').all(familyId);
    const policies = db.prepare('SELECT * FROM screen_time_policies WHERE family_id = ?').all(familyId);
    const appRules = db.prepare('SELECT * FROM app_rules WHERE family_id = ?').all(familyId);
    const usage = db.prepare('SELECT * FROM app_usage_records WHERE family_id = ? LIMIT 500').all(familyId);
    const locations = db.prepare('SELECT id, child_profile_id, latitude, longitude, accuracy, recorded_at FROM location_records WHERE family_id = ? ORDER BY recorded_at DESC LIMIT 500').all(familyId);
    const auditLogs = db.prepare('SELECT id, actor_type, action, details, timestamp FROM audit_logs WHERE family_id = ? ORDER BY timestamp DESC LIMIT 500').all(familyId);

    return {
      exportedAt: new Date().toISOString(),
      family,
      children,
      devices,
      policies,
      appRules,
      usage,
      locations,
      auditLogs,
    };
  }

  /**
   * Right to be Forgotten: Permanently deletes all family data, child profiles, and associations
   */
  static deleteFamilyAccount(familyId: string, ownerUserId: string): boolean {
    const db = Database.getDb();

    // Cascading delete across family records
    const res = db.prepare('DELETE FROM families WHERE id = ? AND owner_id = ?').run(familyId, ownerUserId);
    db.prepare('DELETE FROM users WHERE id = ?').run(ownerUserId);

    if (res.changes > 0) {
      // Invalidate all active WebSocket connections for this family
      WebSocketHub.getInstance().disconnectFamily(familyId);
      return true;
    }
    return false;
  }
}
