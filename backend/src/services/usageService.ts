// Application Usage Ingestion, Screen Time Aggregation & WhatsApp Safety Service
import { Database } from '../database.ts';
import { CryptoUtil } from '../crypto.ts';
import type { AppUsageRecord } from '../types.ts';

export interface UsageIngestDto {
  familyId: string;
  childProfileId: string;
  deviceId: string;
  records: Array<{
    packageName: string;
    appName: string;
    durationSeconds: number;
    date: string; // YYYY-MM-DD
  }>;
}

export class UsageService {
  static ingestUsage(dto: UsageIngestDto): void {
    const db = Database.getDb();
    const nowIso = new Date().toISOString();

    const insertStmt = db.prepare(`
      INSERT INTO app_usage_records (
        id, family_id, child_profile_id, device_id, package_name, app_name, duration_seconds, date, recorded_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const record of dto.records) {
      const id = CryptoUtil.generateId();
      insertStmt.run(
        id,
        dto.familyId,
        dto.childProfileId,
        dto.deviceId,
        record.packageName,
        record.appName,
        record.durationSeconds,
        record.date,
        nowIso
      );
    }
  }

  static getDailyUsage(familyId: string, childProfileId: string, date: string): { totalDurationMinutes: number; apps: Array<{ packageName: string; appName: string; durationMinutes: number }> } {
    const db = Database.getDb();
    const rows = db.prepare(`
      SELECT package_name, app_name, SUM(duration_seconds) as total_seconds
      FROM app_usage_records
      WHERE family_id = ? AND child_profile_id = ? AND date = ?
      GROUP BY package_name, app_name
      ORDER BY total_seconds DESC
    `).all(familyId, childProfileId, date) as any[];

    let totalDurationSeconds = 0;
    const apps = rows.map(r => {
      totalDurationSeconds += r.total_seconds;
      return {
        packageName: r.package_name,
        appName: r.app_name,
        durationMinutes: Math.round(r.total_seconds / 60),
      };
    });

    return {
      totalDurationMinutes: Math.round(totalDurationSeconds / 60),
      apps,
    };
  }

  /**
   * Transparent, privacy-preserving WhatsApp safety analysis without reading messages
   */
  static getWhatsAppSafetyMetadata(familyId: string, childProfileId: string): {
    isInstalled: boolean;
    todayDurationMinutes: number;
    weeklyAvgMinutes: number;
    lastActiveDate?: string;
    privacyRecommendations: string[];
    complianceDisclaimer: string;
  } {
    const db = Database.getDb();
    const today = new Date().toISOString().split('T')[0];

    const todayUsage = db.prepare(`
      SELECT SUM(duration_seconds) as sec
      FROM app_usage_records
      WHERE family_id = ? AND child_profile_id = ? AND date = ? AND package_name = 'com.whatsapp'
    `).get(familyId, childProfileId, today) as any;

    const history = db.prepare(`
      SELECT date, SUM(duration_seconds) as sec
      FROM app_usage_records
      WHERE family_id = ? AND child_profile_id = ? AND package_name = 'com.whatsapp'
      GROUP BY date
      ORDER BY date DESC
      LIMIT 7
    `).all(familyId, childProfileId) as any[];

    const isInstalled = history.length > 0 || (todayUsage?.sec && todayUsage.sec > 0);
    const todayMinutes = todayUsage?.sec ? Math.round(todayUsage.sec / 60) : 0;
    
    let weeklyTotalSec = 0;
    for (const h of history) {
      weeklyTotalSec += h.sec;
    }
    const weeklyAvgMinutes = history.length > 0 ? Math.round(weeklyTotalSec / (history.length * 60)) : 0;

    return {
      isInstalled: Boolean(isInstalled),
      todayDurationMinutes: todayMinutes,
      weeklyAvgMinutes,
      lastActiveDate: history[0]?.date,
      privacyRecommendations: [
        'Review WhatsApp Privacy Settings with your child (enable "My Contacts" for Profile Photo, Status, and About).',
        'Enable Two-Step Verification inside WhatsApp for account protection.',
        'Educate your child never to share OTP codes or bank/identity details over chat.',
        'Encourage reporting and blocking unknown or harassing numbers.',
      ],
      complianceDisclaimer: 'FamilyGuard strictly respects end-to-end encryption. In full compliance with Android policies, Google Play rules, and data privacy laws, FamilyGuard never intercepts, reads, or records private WhatsApp messages, calls, or chats.',
    };
  }
}
