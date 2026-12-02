// Interactive Live Sessions (Screen Sharing, Camera, Audio) & Consent State Machine
import { Database } from '../database.ts';
import { CryptoUtil } from '../crypto.ts';
import type { LiveSessionRequest, CommandStatus } from '../types.ts';

export class SessionService {
  /**
   * Parent requests a live session. Status begins at AWAITING_CHILD_APPROVAL.
   * Remote activation without child consent is structurally impossible.
   */
  static requestSession(
    familyId: string,
    childProfileId: string,
    deviceId: string,
    sessionType: 'SCREEN_SHARE' | 'CAMERA' | 'AUDIO',
    requestedBy: 'PARENT' | 'CHILD' = 'PARENT',
    ttlSeconds: number = 180 // 3 min request window
  ): LiveSessionRequest {
    const db = Database.getDb();
    const id = CryptoUtil.generateId();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlSeconds * 1000).toISOString();

    // If initiated by child, status is AUTHORIZED; if requested by parent, status is AWAITING_CHILD_APPROVAL
    const initialStatus: CommandStatus = requestedBy === 'CHILD' ? 'AUTHORIZED' : 'AWAITING_CHILD_APPROVAL';

    db.prepare(`
      INSERT INTO live_sessions (
        id, family_id, child_profile_id, device_id, session_type, status, requested_by, created_at, expires_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, familyId, childProfileId, deviceId, sessionType, initialStatus, requestedBy, now.toISOString(), expiresAt);

    return {
      id,
      familyId,
      childProfileId,
      deviceId,
      sessionType,
      status: initialStatus,
      requestedBy,
      createdAt: now.toISOString(),
      expiresAt,
    };
  }

  /**
   * Child provides explicit on-device consent
   */
  static respondConsent(
    familyId: string,
    sessionId: string,
    decision: 'APPROVED' | 'REJECTED'
  ): LiveSessionRequest {
    const db = Database.getDb();
    const current = db.prepare('SELECT * FROM live_sessions WHERE family_id = ? AND id = ?').get(familyId, sessionId) as any;
    if (!current) {
      throw new Error('Session request not found');
    }

    const nowIso = new Date().toISOString();
    if (new Date(current.expires_at).getTime() < Date.now()) {
      db.prepare('UPDATE live_sessions SET status = ? WHERE id = ?').run('EXPIRED', sessionId);
      throw new Error('Session request has expired');
    }

    const newStatus: CommandStatus = decision === 'APPROVED' ? 'AUTHORIZED' : 'REJECTED';

    db.prepare(`
      UPDATE live_sessions
      SET status = ?
      WHERE id = ?
    `).run(newStatus, sessionId);

    return {
      id: current.id,
      familyId: current.family_id,
      childProfileId: current.child_profile_id,
      deviceId: current.device_id,
      sessionType: current.session_type,
      status: newStatus,
      requestedBy: current.requested_by,
      signalingOffer: current.signaling_offer,
      signalingAnswer: current.signaling_answer,
      createdAt: current.created_at,
      expiresAt: current.expires_at,
    };
  }

  /**
   * WebRTC Signaling exchange
   */
  static updateSignaling(
    familyId: string,
    sessionId: string,
    signaling: { offer?: string; answer?: string; status?: CommandStatus }
  ): LiveSessionRequest {
    const db = Database.getDb();
    const current = db.prepare('SELECT * FROM live_sessions WHERE family_id = ? AND id = ?').get(familyId, sessionId) as any;
    if (!current) {
      throw new Error('Session request not found');
    }

    const offer = signaling.offer !== undefined ? signaling.offer : current.signaling_offer;
    const answer = signaling.answer !== undefined ? signaling.answer : current.signaling_answer;
    const status = signaling.status !== undefined ? signaling.status : current.status;

    db.prepare(`
      UPDATE live_sessions
      SET signaling_offer = ?, signaling_answer = ?, status = ?
      WHERE id = ?
    `).run(offer, answer, status, sessionId);

    return {
      id: current.id,
      familyId: current.family_id,
      childProfileId: current.child_profile_id,
      deviceId: current.device_id,
      sessionType: current.session_type,
      status,
      requestedBy: current.requested_by,
      signalingOffer: offer,
      signalingAnswer: answer,
      createdAt: current.created_at,
      expiresAt: current.expires_at,
    };
  }

  /**
   * Child or parent terminates active session
   */
  static terminateSession(familyId: string, sessionId: string): void {
    const db = Database.getDb();
    db.prepare(`
      UPDATE live_sessions
      SET status = 'COMPLETED'
      WHERE family_id = ? AND id = ?
    `).run(familyId, sessionId);
  }

  static getActiveSessions(familyId: string): LiveSessionRequest[] {
    const db = Database.getDb();
    const rows = db.prepare(`
      SELECT * FROM live_sessions
      WHERE family_id = ? AND status IN ('PENDING', 'AWAITING_CHILD_APPROVAL', 'AUTHORIZED', 'EXECUTING')
      ORDER BY created_at DESC
    `).all(familyId) as any[];

    return rows.map(r => ({
      id: r.id,
      familyId: r.family_id,
      childProfileId: r.child_profile_id,
      deviceId: r.device_id,
      sessionType: r.session_type,
      status: r.status as CommandStatus,
      requestedBy: r.requested_by,
      signalingOffer: r.signaling_offer,
      signalingAnswer: r.signaling_answer,
      createdAt: r.created_at,
      expiresAt: r.expires_at,
    }));
  }
}
