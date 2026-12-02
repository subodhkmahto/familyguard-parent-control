// Screen-time, App Blocking, Bedtime Curfews, and Approval Service
import { Database } from '../database.ts';
import { CryptoUtil } from '../crypto.ts';
import type { ScreenTimePolicy, AppRule, AppApprovalRequest } from '../types.ts';

export class PolicyService {
  static getPolicy(familyId: string, childProfileId: string): ScreenTimePolicy {
    const db = Database.getDb();
    const row = db.prepare('SELECT * FROM screen_time_policies WHERE family_id = ? AND child_profile_id = ?').get(familyId, childProfileId) as any;
    if (!row) {
      // Auto-initialize if not existing
      const policyId = CryptoUtil.generateId();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO screen_time_policies (id, family_id, child_profile_id, daily_limit_minutes, bedtime_start, bedtime_end, is_bedtime_enabled, is_device_locked, updated_at)
        VALUES (?, ?, ?, 120, '21:30', '07:00', 1, 0, ?)
      `).run(policyId, familyId, childProfileId, now);

      return {
        id: policyId,
        familyId,
        childProfileId,
        dailyLimitMinutes: 120,
        bedtimeStart: '21:30',
        bedtimeEnd: '07:00',
        isBedtimeEnabled: true,
        isDeviceLocked: false,
        updatedAt: now,
      };
    }

    return {
      id: row.id,
      familyId: row.family_id,
      childProfileId: row.child_profile_id,
      dailyLimitMinutes: row.daily_limit_minutes,
      bedtimeStart: row.bedtime_start,
      bedtimeEnd: row.bedtime_end,
      isBedtimeEnabled: Boolean(row.is_bedtime_enabled),
      isDeviceLocked: Boolean(row.is_device_locked),
      updatedAt: row.updated_at,
    };
  }

  static updatePolicy(
    familyId: string,
    childProfileId: string,
    updates: {
      dailyLimitMinutes?: number;
      bedtimeStart?: string;
      bedtimeEnd?: string;
      isBedtimeEnabled?: boolean;
      isDeviceLocked?: boolean;
    }
  ): ScreenTimePolicy {
    const current = this.getPolicy(familyId, childProfileId);
    const db = Database.getDb();
    const nowIso = new Date().toISOString();

    const dailyLimit = updates.dailyLimitMinutes ?? current.dailyLimitMinutes;
    const bedtimeStart = updates.bedtimeStart ?? current.bedtimeStart;
    const bedtimeEnd = updates.bedtimeEnd ?? current.bedtimeEnd;
    const isBedtime = updates.isBedtimeEnabled !== undefined ? (updates.isBedtimeEnabled ? 1 : 0) : (current.isBedtimeEnabled ? 1 : 0);
    const isLocked = updates.isDeviceLocked !== undefined ? (updates.isDeviceLocked ? 1 : 0) : (current.isDeviceLocked ? 1 : 0);

    db.prepare(`
      UPDATE screen_time_policies
      SET daily_limit_minutes = ?, bedtime_start = ?, bedtime_end = ?, is_bedtime_enabled = ?, is_device_locked = ?, updated_at = ?
      WHERE family_id = ? AND child_profile_id = ?
    `).run(dailyLimit, bedtimeStart, bedtimeEnd, isBedtime, isLocked, nowIso, familyId, childProfileId);

    return {
      ...current,
      dailyLimitMinutes: dailyLimit,
      bedtimeStart,
      bedtimeEnd,
      isBedtimeEnabled: Boolean(isBedtime),
      isDeviceLocked: Boolean(isLocked),
      updatedAt: nowIso,
    };
  }

  static getAppRules(familyId: string, childProfileId: string): AppRule[] {
    const db = Database.getDb();
    const rows = db.prepare('SELECT * FROM app_rules WHERE family_id = ? AND child_profile_id = ?').all(familyId, childProfileId) as any[];

    return rows.map(r => ({
      id: r.id,
      familyId: r.family_id,
      childProfileId: r.child_profile_id,
      packageName: r.package_name,
      appName: r.app_name,
      isBlocked: Boolean(r.is_blocked),
      dailyLimitMinutes: r.daily_limit_minutes,
      updatedAt: r.updated_at,
    }));
  }

  static setAppRule(
    familyId: string,
    childProfileId: string,
    packageName: string,
    appName: string,
    isBlocked: boolean,
    dailyLimitMinutes?: number
  ): AppRule {
    const db = Database.getDb();
    const nowIso = new Date().toISOString();

    const existing = db.prepare('SELECT id FROM app_rules WHERE child_profile_id = ? AND package_name = ?').get(childProfileId, packageName) as any;

    if (existing) {
      db.prepare(`
        UPDATE app_rules
        SET is_blocked = ?, daily_limit_minutes = ?, updated_at = ?
        WHERE id = ?
      `).run(isBlocked ? 1 : 0, dailyLimitMinutes || null, nowIso, existing.id);

      return {
        id: existing.id,
        familyId,
        childProfileId,
        packageName,
        appName,
        isBlocked,
        dailyLimitMinutes,
        updatedAt: nowIso,
      };
    } else {
      const ruleId = CryptoUtil.generateId();
      db.prepare(`
        INSERT INTO app_rules (id, family_id, child_profile_id, package_name, app_name, is_blocked, daily_limit_minutes, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(ruleId, familyId, childProfileId, packageName, appName, isBlocked ? 1 : 0, dailyLimitMinutes || null, nowIso);

      return {
        id: ruleId,
        familyId,
        childProfileId,
        packageName,
        appName,
        isBlocked,
        dailyLimitMinutes,
        updatedAt: nowIso,
      };
    }
  }

  static createApprovalRequest(
    familyId: string,
    childProfileId: string,
    deviceId: string,
    packageName: string,
    appName: string
  ): AppApprovalRequest {
    const db = Database.getDb();
    const reqId = CryptoUtil.generateId();
    const nowIso = new Date().toISOString();

    db.prepare(`
      INSERT INTO app_approval_requests (id, family_id, child_profile_id, device_id, package_name, app_name, status, requested_at)
      VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?)
    `).run(reqId, familyId, childProfileId, deviceId, packageName, appName, nowIso);

    return {
      id: reqId,
      familyId,
      childProfileId,
      deviceId,
      packageName,
      appName,
      status: 'PENDING',
      requestedAt: nowIso,
    };
  }

  static getApprovalRequests(familyId: string, childProfileId?: string): AppApprovalRequest[] {
    const db = Database.getDb();
    let query = 'SELECT * FROM app_approval_requests WHERE family_id = ?';
    let params: any[] = [familyId];

    if (childProfileId) {
      query += ' AND child_profile_id = ?';
      params.push(childProfileId);
    }
    query += ' ORDER BY requested_at DESC';

    const rows = db.prepare(query).all(...params) as any[];
    return rows.map(r => ({
      id: r.id,
      familyId: r.family_id,
      childProfileId: r.child_profile_id,
      deviceId: r.device_id,
      packageName: r.package_name,
      appName: r.app_name,
      status: r.status,
      requestedAt: r.requested_at,
      decidedAt: r.decided_at,
    }));
  }

  static decideApprovalRequest(
    familyId: string,
    requestId: string,
    decision: 'APPROVED' | 'REJECTED'
  ): AppApprovalRequest {
    const db = Database.getDb();
    const nowIso = new Date().toISOString();

    const req = db.prepare('SELECT * FROM app_approval_requests WHERE family_id = ? AND id = ?').get(familyId, requestId) as any;
    if (!req) {
      throw new Error('Approval request not found');
    }

    db.prepare(`
      UPDATE app_approval_requests
      SET status = ?, decided_at = ?
      WHERE id = ?
    `).run(decision, nowIso, requestId);

    // If rejected, automatically add block rule
    if (decision === 'REJECTED') {
      this.setAppRule(familyId, req.child_profile_id, req.package_name, req.app_name, true);
    } else {
      this.setAppRule(familyId, req.child_profile_id, req.package_name, req.app_name, false);
    }

    return {
      id: req.id,
      familyId: req.family_id,
      childProfileId: req.child_profile_id,
      deviceId: req.device_id,
      packageName: req.package_name,
      appName: req.app_name,
      status: decision,
      requestedAt: req.requested_at,
      decidedAt: nowIso,
    };
  }
}
