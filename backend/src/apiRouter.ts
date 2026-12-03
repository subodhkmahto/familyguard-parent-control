// REST API Router with Multi-Tenant Enforcement & Role Verification
import * as http from 'http';
import * as url from 'url';
import { AuthService } from './services/authService.ts';
import { FamilyService } from './services/familyService.ts';
import { DeviceService } from './services/deviceService.ts';
import { PolicyService } from './services/policyService.ts';
import { UsageService } from './services/usageService.ts';
import { LocationService } from './services/locationService.ts';
import { MediaService } from './services/mediaService.ts';
import { SessionService } from './services/sessionService.ts';
import { AuditService } from './services/auditService.ts';
import { DataRetentionService } from './services/dataRetentionService.ts';
import { CryptoUtil } from './crypto.ts';
import { CONFIG } from './config.ts';
import { Database } from './database.ts';

export class ApiRouter {
  public static async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    // CORS headers
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Device-Token');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const parsedUrl = url.parse(req.url || '', true);
    const pathname = parsedUrl.pathname || '';
    const query = parsedUrl.query;
    const method = req.method || 'GET';

    try {
      const body = await this.readJsonBody(req);
      const ip = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '127.0.0.1';

      // 1. PUBLIC AUTH ROUTES
      if (pathname === '/api/v1/auth/captcha' && method === 'GET') {
        this.sendJson(res, 200, AuthService.generateCaptcha());
        return;
      }

      if (pathname === '/api/v1/auth/send-otp' && method === 'POST') {
        const purpose = body.purpose === 'RESET' ? 'RESET' : 'REGISTER';
        const result = await AuthService.sendOtp(body.email, purpose, body.captchaToken, body.captchaAnswer);
        this.sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/v1/auth/forgot-password' && method === 'POST') {
        const result = AuthService.resetPasswordWithOtp(body.email, body.otp, body.newPassword);
        this.sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/v1/auth/register' && method === 'POST') {
        const result = AuthService.registerWithOtp(body.email, body.password, body.name, body.otp);
        AuditService.log('GLOBAL', 'PARENT', result.user.id, 'USER_REGISTER', `User ${body.email} registered`, ip);
        this.sendJson(res, 201, result);
        return;
      }

      if (pathname === '/api/v1/auth/login' && method === 'POST') {
        const result = AuthService.login(body.email, body.password);
        AuditService.log('GLOBAL', 'PARENT', result.user.id, 'USER_LOGIN', `User ${body.email} logged in`, ip);
        this.sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/v1/auth/refresh' && method === 'POST') {
        const result = AuthService.refreshToken(body.refreshToken);
        this.sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/v1/auth/logout' && method === 'POST') {
        const result = AuthService.logout(body.refreshToken);
        this.sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/v1/auth/google/config' && method === 'GET') {
        this.sendJson(res, 200, {
          enabled: Boolean(CONFIG.GOOGLE_CLIENT_ID),
          clientId: CONFIG.GOOGLE_CLIENT_ID || null,
        });
        return;
      }

      if (pathname === '/api/v1/auth/google' && method === 'POST') {
        const result = await AuthService.loginWithGoogle(body.idToken);
        try {
          AuditService.log('GLOBAL', 'PARENT', result.user.id, 'USER_LOGIN_GOOGLE', `User ${result.user.email} logged in via Google`, ip);
        } catch (_) {
          // Global audit log may be skipped if audit_logs.family_id is NOT NULL
        }
        this.sendJson(res, 200, result);
        return;
      }

      // 2. DEVICE DIRECT PAIRING REDEMPTION
      if (pathname === '/api/v1/devices/redeem-pairing' && method === 'POST') {
        const result = DeviceService.redeemPairing(body);
        AuditService.log(
          result.device.familyId,
          'CHILD',
          result.device.id,
          'DEVICE_PAIRED',
          `Device ${result.device.deviceName} (${result.device.model}) paired successfully`,
          ip,
          result.device.childProfileId
        );
        this.sendJson(res, 201, result);
        return;
      }

      // 3. AUTHENTICATED CHILD DEVICE ROUTES (Protected by Device Token)
      const deviceToken = req.headers['x-device-token'] as string;
      if (pathname.startsWith('/api/v1/devices/')) {
        if (!deviceToken) {
          this.sendJson(res, 401, { error: 'Device token required' });
          return;
        }
        const verifyDev = CryptoUtil.verifyJwt<any>(deviceToken, CONFIG.DEVICE_SECRET_KEY);
        if (!verifyDev.valid || !verifyDev.payload || verifyDev.payload.role !== 'CHILD_DEVICE') {
          this.sendJson(res, 401, { error: 'Invalid device token' });
          return;
        }
        const devPayload = verifyDev.payload;
        if (!devPayload.sub || !devPayload.familyId) {
          this.sendJson(res, 401, { error: 'Invalid device token claims' });
          return;
        }

        // Verify device still exists in database and belongs to family
        const db = Database.getDb();
        const activeDev = db.prepare('SELECT 1 FROM devices WHERE id = ? AND family_id = ?').get(devPayload.sub, devPayload.familyId);
        if (!activeDev) {
          this.sendJson(res, 401, { error: 'Device has been unpaired or revoked' });
          return;
        }

        if (pathname === '/api/v1/devices/status' && method === 'PUT') {
          const updated = DeviceService.updateDeviceStatus(devPayload.sub, body);
          this.sendJson(res, 200, updated);
          return;
        }

        if (pathname === '/api/v1/devices/usage' && method === 'POST') {
          UsageService.ingestUsage({
            familyId: devPayload.familyId,
            childProfileId: devPayload.childProfileId,
            deviceId: devPayload.sub,
            records: body.records || [],
          });
          this.sendJson(res, 200, { success: true });
          return;
        }

        if (pathname === '/api/v1/devices/location' && method === 'POST') {
          const result = LocationService.recordLocation(
            devPayload.familyId,
            devPayload.childProfileId,
            devPayload.sub,
            body.latitude,
            body.longitude,
            body.accuracy || 10
          );
          this.sendJson(res, 201, result);
          return;
        }

        if (pathname === '/api/v1/devices/media' && method === 'POST') {
          const item = MediaService.shareApprovedMedia(
            devPayload.familyId,
            devPayload.childProfileId,
            devPayload.sub,
            body.title || 'Photo',
            body.mimeType || 'image/jpeg',
            body.fileSize || 0,
            body.mediaData,
            body.ttlHours || 168
          );
          AuditService.log(devPayload.familyId, 'CHILD', devPayload.sub, 'MEDIA_SHARED', `Photo ${item.title} shared via PhotoPicker`, ip);
          this.sendJson(res, 201, item);
          return;
        }

        if (pathname === '/api/v1/devices/request-app-approval' && method === 'POST') {
          const reqItem = PolicyService.createApprovalRequest(
            devPayload.familyId,
            devPayload.childProfileId,
            devPayload.sub,
            body.packageName,
            body.appName
          );
          AuditService.log(devPayload.familyId, 'CHILD', devPayload.sub, 'APP_APPROVAL_REQUEST', `Requested permission for ${body.appName}`, ip);
          this.sendJson(res, 201, reqItem);
          return;
        }
      }

      // 4. AUTHENTICATED PARENT / WEB ROUTES (Protected by Bearer JWT)
      const authHeader = req.headers['authorization'];
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        this.sendJson(res, 401, { error: 'Authorization header missing or invalid' });
        return;
      }

      const token = authHeader.substring(7);
      const verifyParent = CryptoUtil.verifyJwt<any>(token, CONFIG.JWT_SECRET);
      if (!verifyParent.valid || !verifyParent.payload) {
        this.sendJson(res, 401, { error: 'Invalid or expired access token' });
        return;
      }
      const parentUser = verifyParent.payload;

      // Families Management
      if (pathname === '/api/v1/families' && method === 'POST') {
        const family = FamilyService.createFamily(parentUser.sub, body.name);
        AuditService.log(family.id, 'PARENT', parentUser.sub, 'FAMILY_CREATED', `Family "${family.name}" created`, ip);
        this.sendJson(res, 201, family);
        return;
      }

      if (pathname === '/api/v1/auth/change-password' && method === 'POST') {
        const result = AuthService.changePassword(userId, body.currentPassword, body.newPassword);
        this.sendJson(res, 200, result);
        return;
      }

      if (pathname === '/api/v1/families' && method === 'GET') {
        const families = FamilyService.getFamiliesForUser(parentUser.sub);
        this.sendJson(res, 200, families);
        return;
      }

      // Sub-resource pattern: /api/v1/families/:familyId/...
      const familyMatch = pathname.match(/^\/api\/v1\/families\/([^/]+)(.*)$/);
      if (familyMatch) {
        const familyId = familyMatch[1];
        const subPath = familyMatch[2];

        // 1. Strict Tenant Boundary: Verify requesting parent is an authorized member of this family
        if (!this.verifyParentFamilyAccess(parentUser.sub, familyId)) {
          this.sendJson(res, 403, { error: 'Forbidden: You do not have access to this family' });
          return;
        }

        // Child Profiles
        if (subPath === '/children' && method === 'POST') {
          const child = FamilyService.createChildProfile(familyId, body.name, body.age, body.avatarUrl);
          AuditService.log(familyId, 'PARENT', parentUser.sub, 'CHILD_CREATED', `Child profile ${child.name} created`, ip, child.id);
          this.sendJson(res, 201, child);
          return;
        }

        if (subPath === '/children' && method === 'GET') {
          const children = FamilyService.getChildProfiles(familyId);
          this.sendJson(res, 200, children);
          return;
        }

        // Child Pairing Session Generation
        const pairMatch = subPath.match(/^\/children\/([^/]+)\/pair$/);
        if (pairMatch && method === 'POST') {
          const childId = pairMatch[1];
          if (!this.verifyChildBelongsToFamily(familyId, childId)) {
            this.sendJson(res, 404, { error: 'Child profile not found in this family' });
            return;
          }
          const pairing = FamilyService.createPairingSession(familyId, childId);
          AuditService.log(familyId, 'PARENT', parentUser.sub, 'PAIRING_SESSION_CREATED', `Generated pairing code for child`, ip, childId);
          this.sendJson(res, 201, pairing);
          return;
        }

        // Child Policy & Screen Time
        const policyMatch = subPath.match(/^\/children\/([^/]+)\/policy$/);
        if (policyMatch) {
          const childId = policyMatch[1];
          if (!this.verifyChildBelongsToFamily(familyId, childId)) {
            this.sendJson(res, 404, { error: 'Child profile not found in this family' });
            return;
          }
          if (method === 'GET') {
            const policy = PolicyService.getPolicy(familyId, childId);
            this.sendJson(res, 200, policy);
            return;
          }
          if (method === 'PUT') {
            const policy = PolicyService.updatePolicy(familyId, childId, body);
            AuditService.log(familyId, 'PARENT', parentUser.sub, 'POLICY_UPDATED', `Screen time policy modified`, ip, childId);
            this.sendJson(res, 200, policy);
            return;
          }
        }

        // App Rules & Blocking
        const appsMatch = subPath.match(/^\/children\/([^/]+)\/apps$/);
        if (appsMatch) {
          const childId = appsMatch[1];
          if (!this.verifyChildBelongsToFamily(familyId, childId)) {
            this.sendJson(res, 404, { error: 'Child profile not found in this family' });
            return;
          }
          if (method === 'GET') {
            const rules = PolicyService.getAppRules(familyId, childId);
            this.sendJson(res, 200, rules);
            return;
          }
          if (method === 'POST') {
            const rule = PolicyService.setAppRule(familyId, childId, body.packageName, body.appName, body.isBlocked, body.dailyLimitMinutes);
            AuditService.log(familyId, 'PARENT', parentUser.sub, 'APP_RULE_SET', `${body.appName}: blocked=${body.isBlocked}`, ip, childId);
            this.sendJson(res, 200, rule);
            return;
          }
        }

        // Approval Requests
        if (subPath === '/approval-requests' && method === 'GET') {
          if (query.childId && !this.verifyChildBelongsToFamily(familyId, query.childId as string)) {
            this.sendJson(res, 404, { error: 'Child profile not found in this family' });
            return;
          }
          const requests = PolicyService.getApprovalRequests(familyId, query.childId as string);
          this.sendJson(res, 200, requests);
          return;
        }

        const decideMatch = subPath.match(/^\/approval-requests\/([^/]+)$/);
        if (decideMatch && method === 'PUT') {
          const reqId = decideMatch[1];
          const decided = PolicyService.decideApprovalRequest(familyId, reqId, body.decision);
          AuditService.log(familyId, 'PARENT', parentUser.sub, 'APP_APPROVAL_DECIDED', `Request for ${decided.appName}: ${body.decision}`, ip);
          this.sendJson(res, 200, decided);
          return;
        }

        // Usage & WhatsApp Safety
        const usageMatch = subPath.match(/^\/children\/([^/]+)\/usage$/);
        if (usageMatch && method === 'GET') {
          const childId = usageMatch[1];
          if (!this.verifyChildBelongsToFamily(familyId, childId)) {
            this.sendJson(res, 404, { error: 'Child profile not found in this family' });
            return;
          }
          const targetDate = (query.date as string) || new Date().toISOString().split('T')[0];
          const usage = UsageService.getDailyUsage(familyId, childId, targetDate);
          this.sendJson(res, 200, usage);
          return;
        }

        const waMatch = subPath.match(/^\/children\/([^/]+)\/whatsapp-safety$/);
        if (waMatch && method === 'GET') {
          const childId = waMatch[1];
          if (!this.verifyChildBelongsToFamily(familyId, childId)) {
            this.sendJson(res, 404, { error: 'Child profile not found in this family' });
            return;
          }
          const waData = UsageService.getWhatsAppSafetyMetadata(familyId, childId);
          this.sendJson(res, 200, waData);
          return;
        }

        // Location & Geofencing
        const locMatch = subPath.match(/^\/children\/([^/]+)\/location$/);
        if (locMatch && method === 'GET') {
          const childId = locMatch[1];
          if (!this.verifyChildBelongsToFamily(familyId, childId)) {
            this.sendJson(res, 404, { error: 'Child profile not found in this family' });
            return;
          }
          const loc = LocationService.getLatestLocation(familyId, childId);
          this.sendJson(res, 200, loc);
          return;
        }

        const gfListMatch = subPath.match(/^\/children\/([^/]+)\/geofences$/);
        if (gfListMatch) {
          const childId = gfListMatch[1];
          if (!this.verifyChildBelongsToFamily(familyId, childId)) {
            this.sendJson(res, 404, { error: 'Child profile not found in this family' });
            return;
          }
          if (method === 'GET') {
            const fences = LocationService.getGeofences(familyId, childId);
            this.sendJson(res, 200, fences);
            return;
          }
          if (method === 'POST') {
            const fence = LocationService.createGeofence(familyId, childId, body.name, body.latitude, body.longitude, body.radiusMeters);
            AuditService.log(familyId, 'PARENT', parentUser.sub, 'GEOFENCE_CREATED', `Geofence ${fence.name} created`, ip, childId);
            this.sendJson(res, 201, fence);
            return;
          }
        }

        const gfDelMatch = subPath.match(/^\/geofences\/([^/]+)$/);
        if (gfDelMatch && method === 'DELETE') {
          const fenceId = gfDelMatch[1];
          const ok = LocationService.deleteGeofence(familyId, fenceId);
          this.sendJson(res, 200, { success: ok });
          return;
        }

        // Devices
        if (subPath === '/devices' && method === 'GET') {
          const devices = DeviceService.getDevicesForFamily(familyId);
          this.sendJson(res, 200, devices);
          return;
        }

        const devDetailMatch = subPath.match(/^\/devices\/([^/]+)$/);
        if (devDetailMatch) {
          const devId = devDetailMatch[1];
          if (!this.verifyDeviceBelongsToFamily(familyId, devId)) {
            this.sendJson(res, 404, { error: 'Device not found in this family' });
            return;
          }
          if (method === 'GET') {
            const dev = DeviceService.getDeviceById(familyId, devId);
            this.sendJson(res, dev ? 200 : 404, dev || { error: 'Device not found' });
            return;
          }
          if (method === 'DELETE') {
            const unp = DeviceService.unpairDevice(familyId, devId);
            AuditService.log(familyId, 'PARENT', parentUser.sub, 'DEVICE_UNPAIRED', `Device uncoupled from family`, ip, devId);
            this.sendJson(res, 200, { success: unp });
            return;
          }
        }

        // Media Sharing
        const mediaListMatch = subPath.match(/^\/children\/([^/]+)\/media$/);
        if (mediaListMatch && method === 'GET') {
          const childId = mediaListMatch[1];
          if (!this.verifyChildBelongsToFamily(familyId, childId)) {
            this.sendJson(res, 404, { error: 'Child profile not found in this family' });
            return;
          }
          const items = MediaService.getSharedMediaList(familyId, childId);
          this.sendJson(res, 200, items);
          return;
        }

        const mediaItemMatch = subPath.match(/^\/media\/([^/]+)$/);
        if (mediaItemMatch) {
          const mediaId = mediaItemMatch[1];
          if (method === 'GET') {
            const item = MediaService.getMediaItem(familyId, mediaId);
            this.sendJson(res, item ? 200 : 404, item || { error: 'Media not found' });
            return;
          }
          if (method === 'DELETE') {
            const ok = MediaService.revokeMedia(familyId, mediaId);
            AuditService.log(familyId, 'PARENT', parentUser.sub, 'MEDIA_REVOKED', `Media item deleted`, ip);
            this.sendJson(res, 200, { success: ok });
            return;
          }
        }

        // Interactive Live Sessions (Screen Sharing, Camera, Audio)
        if (subPath === '/sessions/request' && method === 'POST') {
          if (!body.childProfileId || !this.verifyChildBelongsToFamily(familyId, body.childProfileId)) {
            this.sendJson(res, 404, { error: 'Target child does not belong to this family' });
            return;
          }
          if (!body.deviceId || !this.verifyDeviceBelongsToFamily(familyId, body.deviceId)) {
            this.sendJson(res, 404, { error: 'Target device does not belong to this family' });
            return;
          }
          const session = SessionService.requestSession(
            familyId,
            body.childProfileId,
            body.deviceId,
            body.sessionType,
            'PARENT'
          );
          AuditService.log(familyId, 'PARENT', parentUser.sub, 'SESSION_REQUESTED', `Requested ${body.sessionType} session`, ip, body.deviceId);
          this.sendJson(res, 201, session);
          return;
        }

        if (subPath === '/sessions/active' && method === 'GET') {
          const sessions = SessionService.getActiveSessions(familyId);
          this.sendJson(res, 200, sessions);
          return;
        }

        // Audit Logs
        if (subPath === '/audit-logs' && method === 'GET') {
          const logs = AuditService.getAuditLogs(familyId, query.limit ? parseInt(query.limit as string, 10) : 100);
          this.sendJson(res, 200, logs);
          return;
        }

        // DPDP / GDPR Data Export & Account Deletion
        if (subPath === '/export' && method === 'GET') {
          const exportData = DataRetentionService.exportFamilyData(familyId);
          AuditService.log(familyId, 'PARENT', parentUser.sub, 'DATA_EXPORTED', `Family data exported under GDPR/DPDP`, ip);
          this.sendJson(res, 200, exportData);
          return;
        }

        if (subPath === '/account' && method === 'DELETE') {
          const db = Database.getDb();
          const fam = db.prepare('SELECT owner_id FROM families WHERE id = ?').get(familyId) as any;
          if (!fam || fam.owner_id !== parentUser.sub) {
            this.sendJson(res, 403, { error: 'Forbidden: Only the family owner can delete this account' });
            return;
          }
          const deleted = DataRetentionService.deleteFamilyAccount(familyId, parentUser.sub);
          this.sendJson(res, 200, { success: deleted, message: 'All family data and accounts have been permanently wiped' });
          return;
        }
      }

      this.sendJson(res, 404, { error: 'Route not found' });
    } catch (err: any) {
      console.error('API Error:', err);
      this.sendJson(res, 400, { error: err.message || 'Internal error' });
    }
  }

  private static sendJson(res: http.ServerResponse, statusCode: number, data: any): void {
    const payload = JSON.stringify(data);
    res.writeHead(statusCode, {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(payload),
    });
    res.end(payload);
  }

  private static readJsonBody(req: http.IncomingMessage): Promise<any> {
    return new Promise((resolve) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        if (!body) {
          resolve({});
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch (_) {
          resolve({});
        }
      });
    });
  }

  public static verifyParentFamilyAccess(userId: string, familyId: string): boolean {
    const db = Database.getDb();
    const row = db.prepare('SELECT 1 FROM family_members WHERE family_id = ? AND user_id = ?').get(familyId, userId);
    return Boolean(row);
  }

  public static verifyChildBelongsToFamily(familyId: string, childId: string): boolean {
    const db = Database.getDb();
    const row = db.prepare('SELECT 1 FROM child_profiles WHERE id = ? AND family_id = ?').get(childId, familyId);
    return Boolean(row);
  }

  public static verifyDeviceBelongsToFamily(familyId: string, deviceId: string): boolean {
    const db = Database.getDb();
    const row = db.prepare('SELECT 1 FROM devices WHERE id = ? AND family_id = ?').get(deviceId, familyId);
    return Boolean(row);
  }
}
