// Device Registration, Pairing Redemption, and Status Service
import { Database } from '../database.ts';
import { CryptoUtil } from '../crypto.ts';
import { CONFIG } from '../config.ts';
import { WebSocketHub } from '../websocket.ts';
import type { Device, PairingSession } from '../types.ts';

export interface DeviceRegistrationDto {
  pairingCode: string;
  nonce?: string;
  deviceName: string;
  model: string;
  osVersion: string;
  appVersion: string;
}

export class DeviceService {
  /**
   * Redeems a pairing session to register a new child device
   */
  static redeemPairing(dto: DeviceRegistrationDto): { device: Device; deviceToken: string } {
    const db = Database.getDb();
    const nowIso = new Date().toISOString();

    // Find active unconsumed pairing session
    let query = 'SELECT * FROM pairing_sessions WHERE pairing_code = ? AND is_consumed = 0 AND expires_at > ?';
    let params: any[] = [dto.pairingCode, nowIso];

    if (dto.nonce) {
      query += ' AND nonce = ?';
      params.push(dto.nonce);
    }

    const session = db.prepare(query).get(...params) as any;
    if (!session) {
      throw new Error('Invalid or expired pairing code');
    }

    // Atomically consume pairing session
    db.prepare('UPDATE pairing_sessions SET is_consumed = 1 WHERE id = ?').run(session.id);

    // Register device
    const deviceId = CryptoUtil.generateId();
    const rawSecret = CryptoUtil.generateNonce(32);
    const deviceSecretHash = CryptoUtil.hashPassword(rawSecret);

    db.prepare(`
      INSERT INTO devices (
        id, family_id, child_profile_id, device_name, model, os_version,
        app_version, battery_level, is_charging, network_type, is_online,
        last_seen_at, device_secret_hash, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, 100, 0, 'WIFI', 1, ?, ?, ?)
    `).run(
      deviceId,
      session.family_id,
      session.child_profile_id,
      dto.deviceName,
      dto.model,
      dto.osVersion,
      dto.appVersion,
      nowIso,
      deviceSecretHash,
      nowIso
    );

    const device: Device = {
      id: deviceId,
      familyId: session.family_id,
      childProfileId: session.child_profile_id,
      deviceName: dto.deviceName,
      model: dto.model,
      osVersion: dto.osVersion,
      appVersion: dto.appVersion,
      batteryLevel: 100,
      isCharging: false,
      networkType: 'WIFI',
      isOnline: true,
      lastSeenAt: nowIso,
      deviceSecretHash,
      createdAt: nowIso,
    };

    // Issue Device Auth Token (Long-lived JWT specifically for child device)
    const deviceToken = CryptoUtil.signJwt(
      {
        sub: deviceId,
        familyId: session.family_id,
        childProfileId: session.child_profile_id,
        role: 'CHILD_DEVICE',
      },
      CONFIG.DEVICE_SECRET_KEY,
      365 * 24 * 60 * 60 // 1 year device token
    );

    return { device, deviceToken };
  }

  static updateDeviceStatus(
    deviceId: string,
    status: { batteryLevel?: number; isCharging?: boolean; networkType?: string; isOnline?: boolean }
  ): Device {
    const db = Database.getDb();
    const nowIso = new Date().toISOString();

    const current = db.prepare('SELECT * FROM devices WHERE id = ?').get(deviceId) as any;
    if (!current) {
      throw new Error('Device not found');
    }

    const batteryLevel = status.batteryLevel !== undefined ? status.batteryLevel : current.battery_level;
    const isCharging = status.isCharging !== undefined ? (status.isCharging ? 1 : 0) : current.is_charging;
    const networkType = status.networkType !== undefined ? status.networkType : current.network_type;
    const isOnline = status.isOnline !== undefined ? (status.isOnline ? 1 : 0) : current.is_online;

    db.prepare(`
      UPDATE devices
      SET battery_level = ?, is_charging = ?, network_type = ?, is_online = ?, last_seen_at = ?
      WHERE id = ?
    `).run(batteryLevel, isCharging, networkType, isOnline, nowIso, deviceId);

    return {
      ...current,
      batteryLevel,
      isCharging: Boolean(isCharging),
      networkType,
      isOnline: Boolean(isOnline),
      lastSeenAt: nowIso,
    };
  }

  static getDevicesForFamily(familyId: string): Device[] {
    const db = Database.getDb();
    const rows = db.prepare('SELECT * FROM devices WHERE family_id = ?').all(familyId) as any[];

    return rows.map(r => ({
      id: r.id,
      familyId: r.family_id,
      childProfileId: r.child_profile_id,
      deviceName: r.device_name,
      model: r.model,
      osVersion: r.os_version,
      appVersion: r.app_version,
      batteryLevel: r.battery_level,
      isCharging: Boolean(r.is_charging),
      networkType: r.network_type,
      isOnline: Boolean(r.is_online),
      lastSeenAt: r.last_seen_at,
      deviceSecretHash: r.device_secret_hash,
      createdAt: r.created_at,
    }));
  }

  static getDeviceById(familyId: string, deviceId: string): Device | null {
    const db = Database.getDb();
    const r = db.prepare('SELECT * FROM devices WHERE family_id = ? AND id = ?').get(familyId, deviceId) as any;
    if (!r) return null;

    return {
      id: r.id,
      familyId: r.family_id,
      childProfileId: r.child_profile_id,
      deviceName: r.device_name,
      model: r.model,
      osVersion: r.os_version,
      appVersion: r.app_version,
      batteryLevel: r.battery_level,
      isCharging: Boolean(r.is_charging),
      networkType: r.network_type,
      isOnline: Boolean(r.is_online),
      lastSeenAt: r.last_seen_at,
      deviceSecretHash: r.device_secret_hash,
      createdAt: r.created_at,
    };
  }

  static unpairDevice(familyId: string, deviceId: string): boolean {
    const db = Database.getDb();
    const result = db.prepare('DELETE FROM devices WHERE family_id = ? AND id = ?').run(familyId, deviceId);
    if (result.changes > 0) {
      // Invalidate active WebSocket session for this device immediately
      WebSocketHub.getInstance().disconnectDevice(familyId, deviceId);
      return true;
    }
    return false;
  }
}
