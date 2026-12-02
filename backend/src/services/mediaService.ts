// Approved Gallery Sharing & Secure Media Vault Service
import { Database } from '../database.ts';
import { CryptoUtil } from '../crypto.ts';
import type { SharedMediaItem } from '../types.ts';

export class MediaService {
  /**
   * Uploads a child-selected photo/media item with AES-256-GCM encryption at rest
   */
  static shareApprovedMedia(
    familyId: string,
    childProfileId: string,
    deviceId: string,
    title: string,
    mimeType: string,
    fileSizeBytes: number,
    rawBase64Data: string,
    ttlHours: number = 168 // default 7 days
  ): SharedMediaItem {
    const db = Database.getDb();
    const id = CryptoUtil.generateId();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlHours * 60 * 60 * 1000).toISOString();

    // Encrypt media data at rest
    const encryptedData = CryptoUtil.encryptData(rawBase64Data);

    db.prepare(`
      INSERT INTO shared_media_items (
        id, family_id, child_profile_id, device_id, title, mime_type, file_size, media_data, expires_at, created_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, familyId, childProfileId, deviceId, title, mimeType, fileSizeBytes, encryptedData, expiresAt, now.toISOString());

    return {
      id,
      familyId,
      childProfileId,
      deviceId,
      title,
      mimeType,
      fileSize: fileSizeBytes,
      mediaData: '[ENCRYPTED_VAULT]',
      expiresAt,
      createdAt: now.toISOString(),
    };
  }

  static getSharedMediaList(familyId: string, childProfileId?: string): Omit<SharedMediaItem, 'mediaData'>[] {
    const db = Database.getDb();
    let query = 'SELECT id, family_id, child_profile_id, device_id, title, mime_type, file_size, expires_at, created_at FROM shared_media_items WHERE family_id = ?';
    let params: any[] = [familyId];

    if (childProfileId) {
      query += ' AND child_profile_id = ?';
      params.push(childProfileId);
    }
    query += ' ORDER BY created_at DESC';

    const rows = db.prepare(query).all(...params) as any[];
    return rows.map(r => ({
      id: r.id,
      familyId: r.family_id,
      childProfileId: r.child_profile_id,
      deviceId: r.device_id,
      title: r.title,
      mimeType: r.mime_type,
      fileSize: r.file_size,
      expiresAt: r.expires_at,
      createdAt: r.created_at,
    }));
  }

  static getMediaItem(familyId: string, mediaId: string): SharedMediaItem | null {
    const db = Database.getDb();
    const r = db.prepare('SELECT * FROM shared_media_items WHERE family_id = ? AND id = ?').get(familyId, mediaId) as any;
    if (!r) return null;

    // Decrypt data at rest for authorized request
    const decryptedBase64 = CryptoUtil.decryptData(r.media_data);

    return {
      id: r.id,
      familyId: r.family_id,
      childProfileId: r.child_profile_id,
      deviceId: r.device_id,
      title: r.title,
      mimeType: r.mime_type,
      fileSize: r.file_size,
      mediaData: decryptedBase64,
      expiresAt: r.expires_at,
      createdAt: r.created_at,
    };
  }

  static revokeMedia(familyId: string, mediaId: string): boolean {
    const db = Database.getDb();
    const res = db.prepare('DELETE FROM shared_media_items WHERE family_id = ? AND id = ?').run(familyId, mediaId);
    return res.changes > 0;
  }
}
