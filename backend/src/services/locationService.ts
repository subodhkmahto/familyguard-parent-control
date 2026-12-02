// Location Ingestion, Freshness Tracking & Geofencing Service
import { Database } from '../database.ts';
import { CryptoUtil } from '../crypto.ts';
import type { LocationRecord, Geofence } from '../types.ts';

export class LocationService {
  static recordLocation(
    familyId: string,
    childProfileId: string,
    deviceId: string,
    latitude: number,
    longitude: number,
    accuracy: number
  ): { record: LocationRecord; geofenceAlerts: string[] } {
    const db = Database.getDb();
    const id = CryptoUtil.generateId();
    const nowIso = new Date().toISOString();

    db.prepare(`
      INSERT INTO location_records (id, family_id, child_profile_id, device_id, latitude, longitude, accuracy, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, familyId, childProfileId, deviceId, latitude, longitude, accuracy, nowIso);

    const record: LocationRecord = {
      id,
      familyId,
      childProfileId,
      deviceId,
      latitude,
      longitude,
      accuracy,
      recordedAt: nowIso,
    };

    // Evaluate geofences
    const geofences = this.getGeofences(familyId, childProfileId);
    const geofenceAlerts: string[] = [];

    for (const gf of geofences) {
      const distance = this.calculateDistanceMeters(latitude, longitude, gf.latitude, gf.longitude);
      if (distance <= gf.radiusMeters) {
        geofenceAlerts.push(`Child arrived at safe zone: ${gf.name} (within ${Math.round(distance)}m)`);
      }
    }

    return { record, geofenceAlerts };
  }

  static getLatestLocation(familyId: string, childProfileId: string): { location: LocationRecord | null; freshness: string; isFresh: boolean } {
    const db = Database.getDb();
    const row = db.prepare(`
      SELECT * FROM location_records
      WHERE family_id = ? AND child_profile_id = ?
      ORDER BY recorded_at DESC
      LIMIT 1
    `).get(familyId, childProfileId) as any;

    if (!row) {
      return { location: null, freshness: 'No location reported', isFresh: false };
    }

    const recordedTime = new Date(row.recorded_at).getTime();
    const diffSeconds = Math.max(0, Math.floor((Date.now() - recordedTime) / 1000));

    let freshness = 'Just now';
    let isFresh = true;

    if (diffSeconds < 60) {
      freshness = `${diffSeconds}s ago`;
    } else if (diffSeconds < 3600) {
      const mins = Math.floor(diffSeconds / 60);
      freshness = `${mins} min${mins > 1 ? 's' : ''} ago`;
      if (mins > 15) isFresh = false;
    } else {
      const hours = Math.floor(diffSeconds / 3600);
      freshness = `${hours} hour${hours > 1 ? 's' : ''} ago (Stale)`;
      isFresh = false;
    }

    return {
      location: {
        id: row.id,
        familyId: row.family_id,
        childProfileId: row.child_profile_id,
        deviceId: row.device_id,
        latitude: row.latitude,
        longitude: row.longitude,
        accuracy: row.accuracy,
        recordedAt: row.recorded_at,
      },
      freshness,
      isFresh,
    };
  }

  static createGeofence(
    familyId: string,
    childProfileId: string,
    name: string,
    latitude: number,
    longitude: number,
    radiusMeters: number
  ): Geofence {
    const db = Database.getDb();
    const id = CryptoUtil.generateId();
    const nowIso = new Date().toISOString();

    db.prepare(`
      INSERT INTO geofences (id, family_id, child_profile_id, name, latitude, longitude, radius_meters, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, familyId, childProfileId, name, latitude, longitude, radiusMeters, nowIso);

    return {
      id,
      familyId,
      childProfileId,
      name,
      latitude,
      longitude,
      radiusMeters,
      createdAt: nowIso,
    };
  }

  static getGeofences(familyId: string, childProfileId: string): Geofence[] {
    const db = Database.getDb();
    const rows = db.prepare('SELECT * FROM geofences WHERE family_id = ? AND child_profile_id = ?').all(familyId, childProfileId) as any[];

    return rows.map(r => ({
      id: r.id,
      familyId: r.family_id,
      childProfileId: r.child_profile_id,
      name: r.name,
      latitude: r.latitude,
      longitude: r.longitude,
      radiusMeters: r.radius_meters,
      createdAt: r.created_at,
    }));
  }

  static deleteGeofence(familyId: string, geofenceId: string): boolean {
    const db = Database.getDb();
    const res = db.prepare('DELETE FROM geofences WHERE family_id = ? AND id = ?').run(familyId, geofenceId);
    return res.changes > 0;
  }

  /**
   * Haversine formula to compute distance in meters between two coordinates
   */
  private static calculateDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371e3; // Earth radius in meters
    const phi1 = (lat1 * Math.PI) / 180;
    const phi2 = (lat2 * Math.PI) / 180;
    const deltaPhi = ((lat2 - lat1) * Math.PI) / 180;
    const deltaLambda = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(deltaPhi / 2) * Math.sin(deltaPhi / 2) +
      Math.cos(phi1) * Math.cos(phi2) * Math.sin(deltaLambda / 2) * Math.sin(deltaLambda / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
  }
}
