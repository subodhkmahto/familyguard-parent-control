// Comprehensive Automated Test Suite for FamilyGuard Backend
import { Database } from '../src/database.ts';
import { CryptoUtil } from '../src/crypto.ts';
import { AuthService } from '../src/services/authService.ts';
import { FamilyService } from '../src/services/familyService.ts';
import { DeviceService } from '../src/services/deviceService.ts';
import { PolicyService } from '../src/services/policyService.ts';
import { UsageService } from '../src/services/usageService.ts';
import { LocationService } from '../src/services/locationService.ts';
import { MediaService } from '../src/services/mediaService.ts';
import { SessionService } from '../src/services/sessionService.ts';
import { AuditService } from '../src/services/auditService.ts';
import { DataRetentionService } from '../src/services/dataRetentionService.ts';
import { WebSocketHub } from '../src/websocket.ts';
import { CONFIG, validateConfig } from '../src/config.ts';
import { ApiRouter } from '../src/apiRouter.ts';
import { createServer } from '../src/server.ts';
import { EventEmitter } from 'events';
import * as net from 'net';
import * as http from 'http';

interface TestResult {
  name: string;
  category: string;
  passed: boolean;
  error?: string;
}

const results: TestResult[] = [];

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(message);
  }
}

async function runTest(category: string, name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    results.push({ name, category, passed: true });
    console.log(`  [PASS] ${category}: ${name}`);
  } catch (err: any) {
    results.push({ name, category, passed: false, error: err.message });
    console.error(`  [FAIL] ${category}: ${name} -> ${err.message}`);
  }
}

function mockHttpRequest(options: {
  method: string;
  url: string;
  headers?: Record<string, string>;
  body?: any;
}): Promise<{ statusCode: number; headers: Record<string, string>; body: any }> {
  return new Promise((resolve) => {
    const req: any = new EventEmitter();
    req.method = options.method;
    req.url = options.url;
    req.headers = options.headers || {};
    req.socket = { remoteAddress: '127.0.0.1' };

    let resBody = '';
    let resStatusCode = 200;
    const resHeaders: Record<string, string> = {};

    const res: any = {
      setHeader: (key: string, val: string) => { resHeaders[key.toLowerCase()] = val; },
      writeHead: (code: number, headers?: Record<string, string>) => {
        resStatusCode = code;
        if (headers) {
          for (const k in headers) resHeaders[k.toLowerCase()] = headers[k];
        }
      },
      end: (data?: string) => {
        if (data) resBody += data;
        let parsed: any = resBody;
        try { parsed = JSON.parse(resBody); } catch (_) {}
        resolve({ statusCode: resStatusCode, headers: resHeaders, body: parsed });
      }
    };

    ApiRouter.handle(req, res);

    if (options.body !== undefined) {
      const dataStr = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
      req.emit('data', dataStr);
    }
    req.emit('end');
  });
}

class MockSocket extends EventEmitter {
  public written: Buffer[] = [];
  public destroyed: boolean = false;

  write(chunk: any): void {
    if (typeof chunk === 'string') {
      this.written.push(Buffer.from(chunk));
    } else {
      this.written.push(chunk);
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.emit('close');
  }

  end(): void {
    this.emit('close');
  }

  getMessages(): any[] {
    const msgs: any[] = [];
    for (const buf of this.written) {
      if (buf.length >= 2 && (buf[0] & 0x0f) === 0x1) {
        let len = buf[1] & 0x7f;
        let offset = 2;
        if (len === 126) {
          len = buf.readUInt16BE(2);
          offset = 4;
        } else if (len === 127) {
          len = Number(buf.readBigUInt64BE(2));
          offset = 10;
        }
        if (buf.length >= offset + len) {
          const raw = buf.subarray(offset, offset + len).toString('utf8');
          try {
            msgs.push(JSON.parse(raw));
          } catch (_) {}
        }
      }
    }
    return msgs;
  }
}

function encodeClientWsFrame(msg: any): Buffer {
  const payload = Buffer.from(JSON.stringify(msg), 'utf8');
  const maskKey = Buffer.from([0x12, 0x34, 0x56, 0x78]);
  const masked = Buffer.alloc(payload.length);
  for (let i = 0; i < payload.length; i++) {
    masked[i] = payload[i] ^ maskKey[i % 4];
  }
  const len = payload.length;
  let header: Buffer;
  if (len < 126) {
    header = Buffer.from([0x81, 0x80 | len]);
  } else {
    header = Buffer.alloc(4);
    header[0] = 0x81;
    header[1] = 0x80 | 126;
    header.writeUInt16BE(len, 2);
  }
  return Buffer.concat([header, maskKey, masked]);
}

function createMockWs(hub: WebSocketHub): { socket: MockSocket; sendMsg: (msg: any) => void; getMsgs: () => any[] } {
  const socket = new MockSocket();
  const req: any = {
    headers: {
      'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
    },
  };
  hub.handleUpgrade(req, socket);

  const sendMsg = (msg: any) => {
    const frame = encodeClientWsFrame(msg);
    socket.emit('data', frame);
  };

  const getMsgs = () => socket.getMessages();

  return { socket, sendMsg, getMsgs };
}

export async function runAllTests() {
  console.log('====================================================');
  console.log('   FamilyGuard Backend Automated Test Suite');
  console.log('====================================================');

  // Reset database in-memory for clean isolated test execution
  Database.resetForTesting();

  // 1. CRYPTO & TOKEN TESTS
  await runTest('Crypto', 'Password hashing and verification with scrypt', () => {
    const rawPass = 'SecureParentPass#2026';
    const hash = CryptoUtil.hashPassword(rawPass);
    assert(hash.includes(':'), 'Hash must contain salt and key separated by colon');
    assert(CryptoUtil.verifyPassword(rawPass, hash), 'Correct password must verify');
    assert(!CryptoUtil.verifyPassword('WrongPassword', hash), 'Incorrect password must fail verification');
  });

  await runTest('Crypto', 'AES-256-GCM symmetric encryption and decryption at rest', () => {
    const secretData = 'Confidential_Child_Photo_Bytes_Base64_XYZ';
    const encrypted = CryptoUtil.encryptData(secretData);
    assert(encrypted !== secretData, 'Encrypted data must not match plaintext');
    const decrypted = CryptoUtil.decryptData(encrypted);
    assert(decrypted === secretData, 'Decrypted data must match original plaintext');
  });

  await runTest('Crypto', 'JWT signing, signature validation and expiration', () => {
    const token = CryptoUtil.signJwt({ sub: 'user_123', role: 'PARENT' }, CONFIG.JWT_SECRET, 60);
    const verified = CryptoUtil.verifyJwt(token, CONFIG.JWT_SECRET);
    assert(verified.valid, 'Valid token must be verified');
    assert(verified.payload.sub === 'user_123', 'Payload sub must match');

    const invalid = CryptoUtil.verifyJwt(token, 'wrong_secret_123');
    assert(!invalid.valid, 'Token verified with wrong secret must fail');
  });

  // 2. AUTHENTICATION & REFRESH TOKEN ROTATION
  let parentA: any;
  let parentB: any;

  await runTest('Auth', 'Parent registration and login', () => {
    parentA = AuthService.register('alice@familyguard.io', 'Password123!', 'Alice Smith');
    assert(parentA.user.email === 'alice@familyguard.io', 'User email must match');
    assert(parentA.accessToken.length > 20, 'Access token must be generated');
    assert(parentA.refreshToken.length > 20, 'Refresh token must be generated');

    // Duplicate email registration should fail
    let threw = false;
    try {
      AuthService.register('alice@familyguard.io', 'AnotherPass', 'Alice Dup');
    } catch (_) {
      threw = true;
    }
    assert(threw, 'Duplicate email registration must throw an error');

    // Login
    const loginRes = AuthService.login('alice@familyguard.io', 'Password123!');
    assert(loginRes.user.id === parentA.user.id, 'Logged in user ID must match');
  });

  await runTest('Auth', 'Refresh token rotation and replay prevention', () => {
    const oldRefresh = parentA.refreshToken;
    const newTokens = AuthService.refreshToken(oldRefresh);
    assert(newTokens.refreshToken !== oldRefresh, 'Refresh token must be rotated to a new token');

    // Replay attack: reusing old refresh token must be rejected
    let replayThrew = false;
    try {
      AuthService.refreshToken(oldRefresh);
    } catch (_) {
      replayThrew = true;
    }
    assert(replayThrew, 'Reusing an already-exchanged refresh token must fail');
  });

  await runTest('Auth', 'Server-side refresh token logout and session invalidation', () => {
    const pLogout = AuthService.register('logout_unit@fg.io', 'LogoutUnit#2026', 'Logout Unit');
    const res = AuthService.logout(pLogout.refreshToken);
    assert(res.success === true, 'Logout must return success');

    let threw = false;
    try {
      AuthService.refreshToken(pLogout.refreshToken);
    } catch (_) {
      threw = true;
    }
    assert(threw, 'Logged-out refresh token must be rejected upon refresh');

    // Idempotent repeated logout
    const res2 = AuthService.logout(pLogout.refreshToken);
    assert(res2.success === true, 'Repeated logout must be idempotent');
  });

  await runTest('Auth', 'Logout security: Forged JWT signature cannot revoke a session', () => {
    const victim = AuthService.register('forged_victim@fg.io', 'VictimPass#2026', 'Victim Parent');
    const verified = CryptoUtil.verifyJwt<{ tokenId: string; userId: string }>(victim.refreshToken, CONFIG.JWT_SECRET);
    assert(verified.valid && !!verified.payload, 'Victim token must be valid');
    const victimTokenId = verified.payload!.tokenId;

    // Craft a forged token with an invalid signature (signed with an attacker key)
    const forgedToken = CryptoUtil.signJwt(
      { tokenId: victimTokenId, userId: victim.user.id },
      'wrong_untrusted_signing_key_32_bytes_len!!',
      3600
    );

    const logoutRes = AuthService.logout(forgedToken);
    assert(logoutRes.success === true, 'Logout should return safe response');

    // Verify victim session in DB was NOT revoked
    const db = Database.getDb();
    const row = db.prepare('SELECT revoked FROM refresh_tokens WHERE id = ?').get(victimTokenId) as any;
    assert(row && row.revoked === 0, 'Victim session must remain active in database');

    // Victim can still refresh their token
    const refreshed = AuthService.refreshToken(victim.refreshToken);
    assert(refreshed.accessToken && refreshed.refreshToken, 'Victim must still be able to refresh session');
  });

  await runTest('Auth', 'Logout security: Access token passed to logout cannot revoke refresh session', () => {
    const user = AuthService.register('access_token_logout@fg.io', 'AccessPass#2026', 'Access User');
    const logoutRes = AuthService.logout(user.accessToken);
    assert(logoutRes.success === true, 'Logout handles invalid token format gracefully');

    // Refresh token must remain valid
    const refreshed = AuthService.refreshToken(user.refreshToken);
    assert(refreshed.accessToken && refreshed.refreshToken, 'Refresh token must remain active after access token passed to logout');
  });

  await runTest('Auth', 'Logout security: Valid token with mismatched user ownership cannot revoke another user session', () => {
    const victim = AuthService.register('ownership_victim@fg.io', 'VictimPass#2026', 'Victim User');
    const attacker = AuthService.register('ownership_attacker@fg.io', 'AttackerPass#2026', 'Attacker User');

    const victimVerified = CryptoUtil.verifyJwt<{ tokenId: string; userId: string }>(victim.refreshToken, CONFIG.JWT_SECRET);
    assert(victimVerified.valid && !!victimVerified.payload, 'Victim token must be valid');
    const victimTokenId = victimVerified.payload!.tokenId;

    // Attacker crafts a token signed with the server secret, but binds victim tokenId to attacker userId
    const crossUserToken = CryptoUtil.signJwt(
      { tokenId: victimTokenId, userId: attacker.user.id },
      CONFIG.JWT_SECRET,
      3600
    );

    const logoutRes = AuthService.logout(crossUserToken);
    assert(logoutRes.success === true, 'Logout returns idempotent response');

    // Victim session must NOT be revoked
    const db = Database.getDb();
    const row = db.prepare('SELECT revoked FROM refresh_tokens WHERE id = ?').get(victimTokenId) as any;
    assert(row && row.revoked === 0, 'Victim session must remain unrevoked despite validly signed cross-user token');

    // Victim must still be able to refresh
    const refreshed = AuthService.refreshToken(victim.refreshToken);
    assert(refreshed.accessToken && refreshed.refreshToken, 'Victim must still be able to refresh session');
  });

  await runTest('Auth', 'Logout security: Other active sessions for the same user remain usable after single session logout', () => {
    const user = AuthService.register('multisession@fg.io', 'MultiPass#2026', 'Multi Session User');
    const session1 = { accessToken: user.accessToken, refreshToken: user.refreshToken };
    
    // User signs in on a second client to create session 2
    const session2 = AuthService.login('multisession@fg.io', 'MultiPass#2026');

    // Logout session 1
    const res = AuthService.logout(session1.refreshToken);
    assert(res.success === true, 'Session 1 logout must succeed');

    // Session 1 must be revoked
    let s1Threw = false;
    try {
      AuthService.refreshToken(session1.refreshToken);
    } catch (_) {
      s1Threw = true;
    }
    assert(s1Threw, 'Session 1 must be revoked');

    // Session 2 must remain valid and usable
    const refreshed2 = AuthService.refreshToken(session2.refreshToken);
    assert(refreshed2.accessToken && refreshed2.refreshToken, 'Session 2 must remain usable after session 1 logout');
  });

  // 3. MULTI-TENANT ISOLATION TESTS
  let familyA: any;
  let childA: any;
  let deviceA: any;

  let familyB: any;
  let childB: any;

  await runTest('Multi-Tenant', 'Family and Child profile creation with tenant boundaries', () => {
    parentB = AuthService.register('bob@familyguard.io', 'BobPassword!2026', 'Bob Jones');

    familyA = FamilyService.createFamily(parentA.user.id, 'Smith Family');
    familyB = FamilyService.createFamily(parentB.user.id, 'Jones Family');

    childA = FamilyService.createChildProfile(familyA.id, 'Charlie Smith', 10);
    childB = FamilyService.createChildProfile(familyB.id, 'Daisy Jones', 8);

    assert(childA.familyId === familyA.id, 'Child A must belong to Family A');
    assert(childB.familyId === familyB.id, 'Child B must belong to Family B');

    const smithKids = FamilyService.getChildProfiles(familyA.id);
    assert(smithKids.length === 1 && smithKids[0].name === 'Charlie Smith', 'Family A should only see Smith kids');

    const jonesKids = FamilyService.getChildProfiles(familyB.id);
    assert(jonesKids.length === 1 && jonesKids[0].name === 'Daisy Jones', 'Family B should only see Jones kids');
  });

  // 4. DEVICE PAIRING PROTOCOL & NONCE LIFECYCLE
  let pairingSession: any;
  let deviceTokenA: string;

  await runTest('Pairing', 'Pairing session generation with 5-minute cryptographic nonce', () => {
    const res = FamilyService.createPairingSession(familyA.id, childA.id);
    pairingSession = res.session;
    assert(pairingSession.pairingCode.length === 6, 'Pairing code must be 6 digits');
    assert(pairingSession.nonce.length >= 16, 'Nonce must be at least 16 hex characters');
    assert(res.qrPayload.startsWith('FGPAIR:'), 'QR payload must have FamilyGuard format');
  });

  await runTest('Pairing', 'Device redemption, atomic consumption, and token issuance', () => {
    const regResult = DeviceService.redeemPairing({
      pairingCode: pairingSession.pairingCode,
      nonce: pairingSession.nonce,
      deviceName: "Charlie's Vivo V29",
      model: 'V2250',
      osVersion: 'Android 14 (OriginOS / Funtouch)',
      appVersion: '1.0.0',
    });

    deviceA = regResult.device;
    deviceTokenA = regResult.deviceToken;

    assert(deviceA.familyId === familyA.id, 'Device must be bound to Family A');
    assert(deviceA.childProfileId === childA.id, 'Device must be bound to Child A');
    assert(deviceTokenA.length > 20, 'Device token must be issued');

    // Attempting to redeem the same code twice must fail (Atomic Single-Use)
    let rePairThrew = false;
    try {
      DeviceService.redeemPairing({
        pairingCode: pairingSession.pairingCode,
        nonce: pairingSession.nonce,
        deviceName: "Duplicate Device",
        model: 'V2250',
        osVersion: 'Android 14',
        appVersion: '1.0.0',
      });
    } catch (_) {
      rePairThrew = true;
    }
    assert(rePairThrew, 'Re-using a consumed pairing code must fail');
  });

  await runTest('Multi-Tenant', 'Strict device query isolation between families', () => {
    const smithDevices = DeviceService.getDevicesForFamily(familyA.id);
    assert(smithDevices.length === 1 && smithDevices[0].id === deviceA.id, 'Family A must see its own device');

    const jonesDevices = DeviceService.getDevicesForFamily(familyB.id);
    assert(jonesDevices.length === 0, 'Family B must NOT see Family A devices');

    const crossQuery = DeviceService.getDeviceById(familyB.id, deviceA.id);
    assert(crossQuery === null, 'Family B querying Family A device ID must return null');
  });

  // 5. POLICY, BEDTIME SCHEDULES, AND REMOTE LOCK
  await runTest('Policy', 'Daily screen time limits and bedtime schedule enforcement', () => {
    const initialPolicy = PolicyService.getPolicy(familyA.id, childA.id);
    assert(initialPolicy.dailyLimitMinutes === 120, 'Default daily limit should be 120 mins');

    const updated = PolicyService.updatePolicy(familyA.id, childA.id, {
      dailyLimitMinutes: 90,
      bedtimeStart: '21:00',
      bedtimeEnd: '06:30',
      isBedtimeEnabled: true,
      isDeviceLocked: true,
    });

    assert(updated.dailyLimitMinutes === 90, 'Updated daily limit must be 90');
    assert(updated.bedtimeStart === '21:00', 'Bedtime start must be 21:00');
    assert(updated.isDeviceLocked === true, 'Device must be marked locked');
  });

  await runTest('Policy', 'App blocking rules and installation approval workflow', () => {
    // Parent blocks TikTok
    PolicyService.setAppRule(familyA.id, childA.id, 'com.zhiliaoapp.musically', 'TikTok', true);
    const rules = PolicyService.getAppRules(familyA.id, childA.id);
    const tiktokRule = rules.find(r => r.packageName === 'com.zhiliaoapp.musically');
    assert(tiktokRule !== undefined && tiktokRule.isBlocked === true, 'TikTok must be recorded as blocked');

    // Child requests approval for an educational app
    const approvalReq = PolicyService.createApprovalRequest(
      familyA.id,
      childA.id,
      deviceA.id,
      'com.duolingo',
      'Duolingo'
    );
    assert(approvalReq.status === 'PENDING', 'Approval request must initially be PENDING');

    // Parent approves Duolingo
    const approved = PolicyService.decideApprovalRequest(familyA.id, approvalReq.id, 'APPROVED');
    assert(approved.status === 'APPROVED', 'Status must transition to APPROVED');

    const updatedRules = PolicyService.getAppRules(familyA.id, childA.id);
    const duoRule = updatedRules.find(r => r.packageName === 'com.duolingo');
    assert(duoRule !== undefined && duoRule.isBlocked === false, 'Approved app must not be blocked');
  });

  // 6. USAGE INGESTION & WHATSAPP PRIVACY
  await runTest('Usage', 'App usage ingestion and aggregated reporting', () => {
    const today = new Date().toISOString().split('T')[0];
    UsageService.ingestUsage({
      familyId: familyA.id,
      childProfileId: childA.id,
      deviceId: deviceA.id,
      records: [
        { packageName: 'com.whatsapp', appName: 'WhatsApp', durationSeconds: 1800, date: today }, // 30 mins
        { packageName: 'com.google.android.youtube', appName: 'YouTube', durationSeconds: 2400, date: today }, // 40 mins
      ],
    });

    const dailyUsage = UsageService.getDailyUsage(familyA.id, childA.id, today);
    assert(dailyUsage.totalDurationMinutes === 70, `Total minutes should be 70 (30 + 40), got ${dailyUsage.totalDurationMinutes}`);
  });

  await runTest('Usage', 'WhatsApp safety metadata without message interception', () => {
    const waData = UsageService.getWhatsAppSafetyMetadata(familyA.id, childA.id);
    assert(waData.isInstalled === true, 'WhatsApp must be detected as installed');
    assert(waData.todayDurationMinutes === 30, 'Today duration must equal 30 mins');
    assert(waData.privacyRecommendations.length > 0, 'Must include educational privacy tips');
    assert(waData.complianceDisclaimer.includes('never intercepts, reads, or records'), 'Must state privacy non-interception disclaimer');
  });

  // 7. LOCATION & GEOFENCING
  await runTest('Location', 'Location reporting, freshness calculation and geofence alerts', () => {
    // Create Safe Geofence "Home" at 28.6139, 77.2090 with 200m radius
    LocationService.createGeofence(familyA.id, childA.id, 'Home Safe Zone', 28.6139, 77.2090, 200);

    // Child records location 50m away from Home
    const locResult = LocationService.recordLocation(
      familyA.id,
      childA.id,
      deviceA.id,
      28.6141,
      77.2091,
      10
    );

    assert(locResult.geofenceAlerts.length === 1, 'Must trigger safe zone arrival alert');
    assert(locResult.geofenceAlerts[0].includes('Home Safe Zone'), 'Alert must specify Home Safe Zone');

    const latest = LocationService.getLatestLocation(familyA.id, childA.id);
    assert(latest.location !== null, 'Latest location must be present');
    assert(latest.isFresh === true, 'Location just recorded must be marked fresh');
  });

  // 8. APPROVED GALLERY SHARING & ENCRYPTED VAULT
  let sharedMediaId: string;

  await runTest('Media', 'Child-selected photo sharing with AES-256-GCM encryption at rest', () => {
    const samplePhotoBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const media = MediaService.shareApprovedMedia(
      familyA.id,
      childA.id,
      deviceA.id,
      'School Project Drawing',
      'image/png',
      12000,
      samplePhotoBase64
    );

    sharedMediaId = media.id;
    assert(media.mediaData === '[ENCRYPTED_VAULT]', 'List/response metadata must not leak raw encrypted bytes');

    // Authorized retrieval decrypts and returns content
    const retrieved = MediaService.getMediaItem(familyA.id, sharedMediaId);
    assert(retrieved !== null && retrieved.mediaData === samplePhotoBase64, 'Decrypted media must match original uploaded data');

    // Tenant isolation: Family B cannot access Family A media
    const crossFamilyMedia = MediaService.getMediaItem(familyB.id, sharedMediaId);
    assert(crossFamilyMedia === null, 'Family B cannot access Family A media');
  });

  // 9. INTERACTIVE LIVE SESSIONS & CONSENT STATE MACHINE
  await runTest('Session', 'Consent state machine: PENDING -> AWAITING_CHILD_APPROVAL -> AUTHORIZED', () => {
    const sessionReq = SessionService.requestSession(
      familyA.id,
      childA.id,
      deviceA.id,
      'SCREEN_SHARE',
      'PARENT'
    );

    assert(sessionReq.status === 'AWAITING_CHILD_APPROVAL', 'Parent request must wait for child consent');

    // Child rejects session
    const rejectRes = SessionService.respondConsent(familyA.id, sessionReq.id, 'REJECTED');
    assert(rejectRes.status === 'REJECTED', 'Status must transition to REJECTED');

    // New request where child approves
    const approvedSession = SessionService.requestSession(
      familyA.id,
      childA.id,
      deviceA.id,
      'CAMERA',
      'PARENT'
    );
    const acceptRes = SessionService.respondConsent(familyA.id, approvedSession.id, 'APPROVED');
    assert(acceptRes.status === 'AUTHORIZED', 'Status must transition to AUTHORIZED upon child approval');

    // Signaling exchange
    const signaled = SessionService.updateSignaling(familyA.id, approvedSession.id, {
      offer: 'v=0\r\no=parent 123 2 IN IP4 127.0.0.1...',
      status: 'EXECUTING',
    });
    assert(signaled.status === 'EXECUTING', 'Status must transition to EXECUTING during active session');

    // Child terminates session
    SessionService.terminateSession(familyA.id, approvedSession.id);
  });

  // 10. AUDIT LOGGING & DPDP / GDPR RIGHT TO BE FORGOTTEN
  await runTest('Audit & Privacy', 'Immutable audit trail logging and verified IP anonymization', () => {
    AuditService.log(familyA.id, 'PARENT', parentA.user.id, 'SECURITY_CHECK', 'Parent audited privacy dashboard', '192.168.1.50');
    const logs = AuditService.getAuditLogs(familyA.id);
    assert(logs.length > 0, 'Audit logs must be present');
    assert(!logs[0].ipHash.includes('192.168.1.50'), 'IP address must be securely hashed for privacy');
  });

  await runTest('Audit & Privacy', 'DPDP / GDPR Data Portability Export', () => {
    const exported = DataRetentionService.exportFamilyData(familyA.id);
    assert(exported.family !== undefined, 'Exported bundle must contain family record');
    assert(exported.children.length === 1, 'Exported bundle must contain child records');
    assert(exported.devices.length === 1, 'Exported bundle must contain device records');
  });

  await runTest('Audit & Privacy', 'Right to be Forgotten (Account Deletion & Data Purge)', () => {
    const deleted = DataRetentionService.deleteFamilyAccount(familyA.id, parentA.user.id);
    assert(deleted === true, 'Account deletion must return true');

    const devicesAfter = DeviceService.getDevicesForFamily(familyA.id);
    assert(devicesAfter.length === 0, 'All devices must be purged after account deletion');

    const childrenAfter = FamilyService.getChildProfiles(familyA.id);
    assert(childrenAfter.length === 0, 'All child profiles must be purged after account deletion');
  });

  // 11. P1 PRODUCTION SECRET FAIL-FAST & KEY ENTROPY
  await runTest('P1 Config', 'Production configuration rejects missing secrets', () => {
    let threw = false;
    try {
      validateConfig({ NODE_ENV: 'production' } as any);
    } catch (e: any) {
      threw = true;
      assert(e.message.includes('Required secret JWT_SECRET is missing'), 'Must identify missing secret');
    }
    assert(threw, 'Must throw error if secrets are missing in production');
  });

  await runTest('P1 Config', 'Production configuration rejects insecure default secrets', () => {
    let threw = false;
    try {
      validateConfig({
        NODE_ENV: 'production',
        JWT_SECRET: 'fg_master_jwt_secret_983471092834190823401928341',
        DEVICE_SECRET_KEY: 'fg_device_secret_auth_0918239012830192830192',
        STORAGE_ENCRYPTION_KEY: 'fg_storage_enc_key_32bytes_long!!',
      } as any);
    } catch (e: any) {
      threw = true;
      assert(e.message.includes('known insecure default value'), 'Must identify insecure default');
    }
    assert(threw, 'Must reject default secrets in production');
  });

  await runTest('P1 Config', 'Production configuration rejects weak/short entropy secrets', () => {
    let threw = false;
    try {
      validateConfig({
        NODE_ENV: 'production',
        JWT_SECRET: 'short_key_123',
        DEVICE_SECRET_KEY: 'short_key_123',
        STORAGE_ENCRYPTION_KEY: 'short_key_123',
      } as any);
    } catch (e: any) {
      threw = true;
      assert(e.message.includes('at least 32 characters'), 'Must enforce 32-char entropy');
    }
    assert(threw, 'Must reject short secrets in production');
  });

  await runTest('P1 Config', 'Production configuration rejects low-diversity repeated character secrets', () => {
    let threw = false;
    try {
      validateConfig({
        NODE_ENV: 'production',
        JWT_SECRET: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', // 32 chars, 1 unique char
        DEVICE_SECRET_KEY: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        STORAGE_ENCRYPTION_KEY: 'cccccccccccccccccccccccccccccccc',
      } as any);
    } catch (e: any) {
      threw = true;
      assert(e.message.includes('insufficient character diversity'), 'Must identify lack of character diversity');
    }
    assert(threw, 'Must reject low-diversity repeated character keys in production');
  });

  await runTest('P1 Config', 'Production configuration accepts strong custom secrets', () => {
    validateConfig({
      NODE_ENV: 'production',
      JWT_SECRET: 'production_high_entropy_jwt_secret_key_64_bytes_long_alpha_beta_gamma_1234',
      DEVICE_SECRET_KEY: 'production_device_auth_secret_key_64_bytes_long_delta_epsilon_zeta_5678',
      STORAGE_ENCRYPTION_KEY: 'production_storage_enc_key_32_bytes_minimum_length_required_here!',
    } as any);
  });

  // 12. AUDIT LOG IMMUTABILITY ENGINE TRIGGER
  const auditId = CryptoUtil.generateId();

  await runTest('Audit Engine', 'SQLite trigger blocks UPDATE on audit_logs table', () => {
    const db = Database.getDb();
    db.prepare(`
      INSERT INTO audit_logs (id, family_id, actor_type, actor_id, target_id, action, details, ip_hash, timestamp)
      VALUES (?, ?, 'PARENT', 'user_test', null, 'TEST_ACTION', 'Original detail', 'hash123', '2026-11-17T00:00:00Z')
    `).run(auditId, familyB.id);

    let updateBlocked = false;
    try {
      db.prepare('UPDATE audit_logs SET details = ? WHERE id = ?').run('Tampered details', auditId);
    } catch (e: any) {
      updateBlocked = true;
      assert(e.message.includes('strictly immutable'), 'Error message must reflect immutability trigger');
    }
    assert(updateBlocked, 'Direct update to audit_logs must be rejected by SQLite engine trigger');
  });

  await runTest('Audit Engine', 'SQLite trigger blocks INSERT OR REPLACE overwrite on audit_logs table', () => {
    const db = Database.getDb();
    let replaceBlocked = false;
    try {
      db.prepare(`
        INSERT OR REPLACE INTO audit_logs (id, family_id, actor_type, actor_id, target_id, action, details, ip_hash, timestamp)
        VALUES (?, ?, 'PARENT', 'user_test', null, 'TEST_ACTION', 'Overwritten detail', 'hash123', '2026-11-17T00:00:00Z')
      `).run(auditId, familyB.id);
    } catch (e: any) {
      replaceBlocked = true;
      assert(e.message.includes('immutable') && e.message.includes('cannot be replaced'), 'Trigger must explicitly identify replacement attempt');
    }
    assert(replaceBlocked, 'INSERT OR REPLACE must be rejected by SQLite engine trigger');
    const row = db.prepare('SELECT details FROM audit_logs WHERE id = ?').get(auditId) as any;
    assert(row && row.details === 'Original detail', 'Original audit row content must remain unchanged');
  });

  await runTest('Audit Engine', 'SQLite trigger blocks ON CONFLICT DO UPDATE upsert on audit_logs table', () => {
    const db = Database.getDb();
    let upsertBlocked = false;
    try {
      db.prepare(`
        INSERT INTO audit_logs (id, family_id, actor_type, actor_id, target_id, action, details, ip_hash, timestamp)
        VALUES (?, ?, 'PARENT', 'user_test', null, 'TEST_ACTION', 'Upsert attempt', 'hash123', '2026-11-17T00:00:00Z')
        ON CONFLICT(id) DO UPDATE SET details = 'Tampered details'
      `).run(auditId, familyB.id);
    } catch (e: any) {
      upsertBlocked = true;
      assert(e.message.includes('immutable') && e.message.includes('cannot be replaced'), 'Trigger must reject conflict update');
    }
    assert(upsertBlocked, 'ON CONFLICT DO UPDATE must be rejected by SQLite engine trigger');
    const row = db.prepare('SELECT details FROM audit_logs WHERE id = ?').get(auditId) as any;
    assert(row && row.details === 'Original detail', 'Original details must remain untouched');
  });

  await runTest('Audit Engine', 'Foreign-key enforcement is enabled and rejects non-existent family on audit_logs', () => {
    const db = Database.getDb();
    let fkBlocked = false;
    try {
      db.prepare(`
        INSERT INTO audit_logs (id, family_id, actor_type, actor_id, target_id, action, details, ip_hash, timestamp)
        VALUES (?, 'non_existent_family_999', 'PARENT', 'user_test', null, 'TEST_ACTION', 'FK attempt', 'hash123', '2026-11-17T00:00:00Z')
      `).run(CryptoUtil.generateId());
    } catch (e: any) {
      fkBlocked = true;
      assert(e.message.includes('FOREIGN KEY constraint failed'), 'Must reject invalid foreign key family_id');
    }
    assert(fkBlocked, 'Foreign key constraint must be active and enforce valid family_id references');
  });

  await runTest('Audit Engine', 'Normal new INSERT INTO audit_logs succeeds with fresh unique ID', () => {
    const db = Database.getDb();
    const newAuditId = CryptoUtil.generateId();
    db.prepare(`
      INSERT INTO audit_logs (id, family_id, actor_type, actor_id, target_id, action, details, ip_hash, timestamp)
      VALUES (?, ?, 'PARENT', 'user_test', null, 'LEGIT_ACTION', 'Fresh legitimate detail', 'hash123', '2026-11-17T00:00:00Z')
    `).run(newAuditId, familyB.id);
    const row = db.prepare('SELECT details FROM audit_logs WHERE id = ?').get(newAuditId) as any;
    assert(row && row.details === 'Fresh legitimate detail', 'New audit row must be inserted cleanly');
  });

  // 13. P0 REST API TENANT ISOLATION AT HTTP BOUNDARY
  const p1 = AuthService.register('p1_tenant@familyguard.io', 'StrongParent1Pass#2026', 'Parent One');
  const p2 = AuthService.register('p2_tenant@familyguard.io', 'StrongParent2Pass#2026', 'Parent Two');

  const f1 = FamilyService.createFamily(p1.user.id, 'Tenant Family One');
  const f2 = FamilyService.createFamily(p2.user.id, 'Tenant Family Two');

  const c1 = FamilyService.createChildProfile(f1.id, 'Child One', 10);
  const c2 = FamilyService.createChildProfile(f2.id, 'Child Two', 8);

  const pair1 = FamilyService.createPairingSession(f1.id, c1.id);
  const d1 = DeviceService.redeemPairing({
    pairingCode: pair1.session.pairingCode,
    nonce: pair1.session.nonce,
    deviceName: 'Phone One',
    model: 'M1',
    osVersion: 'Android 14',
    appVersion: '1.0.0',
  });

  const pair2 = FamilyService.createPairingSession(f2.id, c2.id);
  const d2 = DeviceService.redeemPairing({
    pairingCode: pair2.session.pairingCode,
    nonce: pair2.session.nonce,
    deviceName: 'Phone Two',
    model: 'M2',
    osVersion: 'Android 14',
    appVersion: '1.0.0',
  });

  LocationService.recordLocation(f1.id, c1.id, d1.device.id, 28.61, 77.20, 5);
  AuditService.log(f1.id, 'PARENT', p1.user.id, 'INIT', 'Family 1 initialized', '127.0.0.1');

  await runTest('P0 HTTP Tenant', 'Parent 1 can access own Family 1 devices (HTTP 200)', async () => {
    const res = await mockHttpRequest({
      method: 'GET',
      url: `/api/v1/families/${f1.id}/devices`,
      headers: { authorization: `Bearer ${p1.accessToken}` },
    });
    assert(res.statusCode === 200, `Expected 200, got ${res.statusCode}`);
    assert(Array.isArray(res.body) && res.body.length === 1, 'Should return Family 1 devices');
    assert(res.body[0].id === d1.device.id, 'Must return device 1');
  });

  await runTest('P0 HTTP Tenant', 'Parent 2 can access own Family 2 devices (HTTP 200)', async () => {
    const res = await mockHttpRequest({
      method: 'GET',
      url: `/api/v1/families/${f2.id}/devices`,
      headers: { authorization: `Bearer ${p2.accessToken}` },
    });
    assert(res.statusCode === 200, `Expected 200, got ${res.statusCode}`);
    assert(Array.isArray(res.body) && res.body.length === 1, 'Should return Family 2 devices');
    assert(res.body[0].id === d2.device.id, 'Must return device 2');
  });

  await runTest('P0 HTTP Tenant', 'Parent 2 cannot list Family 1 devices (HTTP 403 Forbidden)', async () => {
    const res = await mockHttpRequest({
      method: 'GET',
      url: `/api/v1/families/${f1.id}/devices`,
      headers: { authorization: `Bearer ${p2.accessToken}` },
    });
    assert(res.statusCode === 403, `Expected 403 Forbidden on foreign family query, got ${res.statusCode}`);
    assert(res.body.error && res.body.error.includes('Forbidden'), 'Response must explain Forbidden');
  });

  await runTest('P0 HTTP Tenant', 'Parent 2 cannot read Family 1 child location (HTTP 403 Forbidden)', async () => {
    const res = await mockHttpRequest({
      method: 'GET',
      url: `/api/v1/families/${f1.id}/children/${c1.id}/location`,
      headers: { authorization: `Bearer ${p2.accessToken}` },
    });
    assert(res.statusCode === 403, `Expected 403, got ${res.statusCode}`);
  });

  await runTest('P0 HTTP Tenant', 'Parent 2 cannot read Family 1 audit logs (HTTP 403 Forbidden)', async () => {
    const res = await mockHttpRequest({
      method: 'GET',
      url: `/api/v1/families/${f1.id}/audit-logs`,
      headers: { authorization: `Bearer ${p2.accessToken}` },
    });
    assert(res.statusCode === 403, `Expected 403, got ${res.statusCode}`);
  });

  await runTest('P0 HTTP Tenant', 'Parent 2 cannot access Family 1 media resources (HTTP 403 Forbidden)', async () => {
    const res = await mockHttpRequest({
      method: 'GET',
      url: `/api/v1/families/${f1.id}/children/${c1.id}/media`,
      headers: { authorization: `Bearer ${p2.accessToken}` },
    });
    assert(res.statusCode === 403, `Expected 403, got ${res.statusCode}`);
  });

  await runTest('P0 HTTP Tenant', 'Parent 2 cannot issue session commands to Family 1 devices (HTTP 403 Forbidden)', async () => {
    const res = await mockHttpRequest({
      method: 'POST',
      url: `/api/v1/families/${f1.id}/sessions/request`,
      headers: { authorization: `Bearer ${p2.accessToken}` },
      body: { childProfileId: c1.id, deviceId: d1.device.id, sessionType: 'SCREEN_SHARE' },
    });
    assert(res.statusCode === 403, `Expected 403, got ${res.statusCode}`);
  });

  await runTest('P0 HTTP Tenant', 'Parent 2 cannot delete Family 1 account (HTTP 403 Forbidden)', async () => {
    const res = await mockHttpRequest({
      method: 'DELETE',
      url: `/api/v1/families/${f1.id}/account`,
      headers: { authorization: `Bearer ${p2.accessToken}` },
    });
    assert(res.statusCode === 403, `Expected 403, got ${res.statusCode}`);
  });

  await runTest('P0 HTTP Tenant', 'Nested Resource: Foreign child queried under Family 1 returns 404', async () => {
    const res = await mockHttpRequest({
      method: 'GET',
      url: `/api/v1/families/${f1.id}/children/${c2.id}/location`,
      headers: { authorization: `Bearer ${p1.accessToken}` },
    });
    assert(res.statusCode === 404, `Expected 404 for foreign child, got ${res.statusCode}`);
  });

  await runTest('P0 HTTP Tenant', 'Nested Resource: Foreign device queried under Family 1 returns 404', async () => {
    const res = await mockHttpRequest({
      method: 'GET',
      url: `/api/v1/families/${f1.id}/devices/${d2.device.id}`,
      headers: { authorization: `Bearer ${p1.accessToken}` },
    });
    assert(res.statusCode === 404, `Expected 404 for foreign device, got ${res.statusCode}`);
  });

  await runTest('P0 HTTP Tenant', 'Missing Authorization token returns 401 Unauthorized', async () => {
    const res = await mockHttpRequest({
      method: 'GET',
      url: `/api/v1/families/${f1.id}/devices`,
    });
    assert(res.statusCode === 401, `Expected 401, got ${res.statusCode}`);
  });

  await runTest('P0 HTTP Tenant', 'Invalid Authorization token returns 401 Unauthorized', async () => {
    const res = await mockHttpRequest({
      method: 'GET',
      url: `/api/v1/families/${f1.id}/devices`,
      headers: { authorization: 'Bearer invalid.tampered.token' },
    });
    assert(res.statusCode === 401, `Expected 401, got ${res.statusCode}`);
  });

  await runTest('P0 HTTP Tenant', 'Expired Authorization token returns 401 Unauthorized', async () => {
    const expiredToken = CryptoUtil.signJwt({ sub: p1.user.id }, CONFIG.JWT_SECRET, -60);
    const res = await mockHttpRequest({
      method: 'GET',
      url: `/api/v1/families/${f1.id}/devices`,
      headers: { authorization: `Bearer ${expiredToken}` },
    });
    assert(res.statusCode === 401, `Expected 401, got ${res.statusCode}`);
  });

  await runTest('P0 HTTP Tenant', 'Invalid or forged device token returns 401 Unauthorized', async () => {
    const res = await mockHttpRequest({
      method: 'PUT',
      url: '/api/v1/devices/status',
      headers: { 'x-device-token': 'forged_device_token_xyz' },
      body: { batteryLevel: 50 },
    });
    assert(res.statusCode === 401, `Expected 401 for forged device token, got ${res.statusCode}`);
  });

  // 14. P2 DEVICE REVOCATION & WEBSOCKET AUTHORIZATION REGRESSION TESTS
  const wsHub = WebSocketHub.getInstance();

  // Set up child device in Family 1
  const cWs = FamilyService.createChildProfile(f1.id, 'WS Child', 9);
  const pairWs = FamilyService.createPairingSession(f1.id, cWs.id);
  const regWs = DeviceService.redeemPairing({
    pairingCode: pairWs.session.pairingCode,
    nonce: pairWs.session.nonce,
    deviceName: 'Active WS Phone',
    model: 'Pixel 8',
    osVersion: 'Android 14',
    appVersion: '1.0.0',
  });
  const activeDevId = regWs.device.id;
  const activeDevToken = regWs.deviceToken;

  await runTest('P2 Device WS', 'Registered child device can authenticate on WebSocket', () => {
    const { socket, sendMsg, getMsgs } = createMockWs(wsHub);
    sendMsg({ type: 'AUTH', token: activeDevToken });
    const msgs = getMsgs();
    assert(msgs.some(m => m.type === 'AUTH_SUCCESS' && m.role === 'CHILD_DEVICE'), 'Must receive AUTH_SUCCESS for CHILD_DEVICE');
    assert(!socket.destroyed, 'Socket must remain connected');
    socket.destroy();
  });

  await runTest('P2 Device WS', 'Invalid device token is rejected with AUTH_FAILED', () => {
    const { socket, sendMsg, getMsgs } = createMockWs(wsHub);
    sendMsg({ type: 'AUTH', token: 'invalid_malformed_token_12345' });
    const msgs = getMsgs();
    assert(msgs.some(m => m.type === 'AUTH_FAILED'), 'Must receive AUTH_FAILED');
    assert(socket.destroyed, 'Socket must be terminated');
  });

  await runTest('P2 Device WS', 'Expired device token is rejected with AUTH_FAILED', () => {
    const expiredDevToken = CryptoUtil.signJwt(
      { sub: activeDevId, familyId: f1.id, role: 'CHILD_DEVICE' },
      CONFIG.DEVICE_SECRET_KEY,
      -60
    );
    const { socket, sendMsg, getMsgs } = createMockWs(wsHub);
    sendMsg({ type: 'AUTH', token: expiredDevToken });
    const msgs = getMsgs();
    assert(msgs.some(m => m.type === 'AUTH_FAILED'), 'Must receive AUTH_FAILED for expired token');
    assert(socket.destroyed, 'Socket must be terminated');
  });

  await runTest('P2 Device WS', 'Deleted device cannot authenticate using old valid token', () => {
    const cDel = FamilyService.createChildProfile(f1.id, 'Del Child', 7);
    const pDel = FamilyService.createPairingSession(f1.id, cDel.id);
    const regDel = DeviceService.redeemPairing({
      pairingCode: pDel.session.pairingCode,
      nonce: pDel.session.nonce,
      deviceName: 'Deleted Phone',
      model: 'Pixel 7',
      osVersion: 'Android 14',
      appVersion: '1.0.0',
    });
    // Manually delete device record
    const db = Database.getDb();
    db.prepare('DELETE FROM devices WHERE id = ?').run(regDel.device.id);

    const { socket, sendMsg, getMsgs } = createMockWs(wsHub);
    sendMsg({ type: 'AUTH', token: regDel.deviceToken });
    const msgs = getMsgs();
    assert(msgs.some(m => m.type === 'AUTH_FAILED' && m.error.includes('revoked/unpaired')), 'Must reject deleted device');
    assert(socket.destroyed, 'Socket must be terminated');
  });

  await runTest('P2 Device WS', 'Unpaired device cannot authenticate using old valid token', () => {
    const cUnp = FamilyService.createChildProfile(f1.id, 'Unpair Child', 8);
    const pUnp = FamilyService.createPairingSession(f1.id, cUnp.id);
    const regUnp = DeviceService.redeemPairing({
      pairingCode: pUnp.session.pairingCode,
      nonce: pUnp.session.nonce,
      deviceName: 'Unpaired Phone',
      model: 'Galaxy S23',
      osVersion: 'Android 14',
      appVersion: '1.0.0',
    });
    // Unpair device via official DeviceService
    DeviceService.unpairDevice(f1.id, regUnp.device.id);

    const { socket, sendMsg, getMsgs } = createMockWs(wsHub);
    sendMsg({ type: 'AUTH', token: regUnp.deviceToken });
    const msgs = getMsgs();
    assert(msgs.some(m => m.type === 'AUTH_FAILED' && m.error.includes('revoked/unpaired')), 'Must reject unpaired device');
    assert(socket.destroyed, 'Socket must be terminated');
  });

  await runTest('P2 Device WS', 'Device token from Family A cannot authenticate as Family B', () => {
    const { socket, sendMsg, getMsgs } = createMockWs(wsHub);
    sendMsg({ type: 'AUTH', token: activeDevToken, familyId: f2.id });
    const msgs = getMsgs();
    assert(msgs.some(m => m.type === 'AUTH_FAILED' && m.error.includes('mismatch')), 'Must reject family mismatch');
    assert(socket.destroyed, 'Socket must be terminated');
  });

  await runTest('P2 Device WS', 'Parent JWT cannot authenticate as CHILD_DEVICE', () => {
    const { socket, sendMsg, getMsgs } = createMockWs(wsHub);
    // Send parent JWT expecting it might match device auth
    sendMsg({ type: 'AUTH', token: p1.accessToken });
    const msgs = getMsgs();
    // It will authenticate as PARENT if valid, not CHILD_DEVICE
    const authSuccess = msgs.find(m => m.type === 'AUTH_SUCCESS');
    assert(!authSuccess || authSuccess.role === 'PARENT', 'Parent JWT must not authenticate as CHILD_DEVICE');
    socket.destroy();
  });

  await runTest('P2 Device WS', 'Child device JWT cannot authenticate as PARENT', () => {
    const { socket, sendMsg, getMsgs } = createMockWs(wsHub);
    sendMsg({ type: 'AUTH', token: activeDevToken, familyId: f1.id });
    const msgs = getMsgs();
    const authSuccess = msgs.find(m => m.type === 'AUTH_SUCCESS');
    assert(authSuccess && authSuccess.role === 'CHILD_DEVICE', 'Device token must ONLY authenticate as CHILD_DEVICE');
    socket.destroy();
  });

  await runTest('P2 Device WS', 'Unpaired device has active WebSocket terminated and location blocked', () => {
    // 1. Connect parent WS
    const parentWs = createMockWs(wsHub);
    parentWs.sendMsg({ type: 'AUTH', token: p1.accessToken, familyId: f1.id });

    // 2. Pair and connect a new child device
    const cLive = FamilyService.createChildProfile(f1.id, 'Live Child', 11);
    const pLive = FamilyService.createPairingSession(f1.id, cLive.id);
    const regLive = DeviceService.redeemPairing({
      pairingCode: pLive.session.pairingCode,
      nonce: pLive.session.nonce,
      deviceName: 'Live Revoke Phone',
      model: 'OnePlus 12',
      osVersion: 'Android 14',
      appVersion: '1.0.0',
    });
    const childWs = createMockWs(wsHub);
    childWs.sendMsg({ type: 'AUTH', token: regLive.deviceToken });

    // Verify child is authenticated
    assert(childWs.getMsgs().some(m => m.type === 'AUTH_SUCCESS'), 'Child must be authenticated');

    // 3. Unpair device while connection is active
    DeviceService.unpairDevice(f1.id, regLive.device.id);

    // Verify device connection was actively terminated and received DEVICE_REVOKED
    assert(childWs.socket.destroyed, 'Child socket must be destroyed upon unpairing');
    assert(childWs.getMsgs().some(m => m.type === 'DEVICE_REVOKED'), 'Child must receive DEVICE_REVOKED frame');

    // 4. Try sending REALTIME_LOCATION from disconnected device
    childWs.sendMsg({
      type: 'REALTIME_LOCATION',
      latitude: 12.97,
      longitude: 77.59,
      accuracy: 5,
    });

    // Parent must NOT receive this location update
    const parentMsgs = parentWs.getMsgs();
    const leakLocation = parentMsgs.some(m => m.type === 'LIVE_LOCATION_UPDATE' && m.deviceId === regLive.device.id);
    assert(!leakLocation, 'Parent must not receive location broadcasts from revoked device');

    parentWs.socket.destroy();
  });

  await runTest('P2 Device WS', 'Unpaired device cannot continue WebRTC signaling', () => {
    const parentWs = createMockWs(wsHub);
    parentWs.sendMsg({ type: 'AUTH', token: p1.accessToken, familyId: f1.id });

    const cWebRtc = FamilyService.createChildProfile(f1.id, 'WebRTC Child', 12);
    const pWebRtc = FamilyService.createPairingSession(f1.id, cWebRtc.id);
    const regWebRtc = DeviceService.redeemPairing({
      pairingCode: pWebRtc.session.pairingCode,
      nonce: pWebRtc.session.nonce,
      deviceName: 'WebRTC Phone',
      model: 'Sony Xperia',
      osVersion: 'Android 14',
      appVersion: '1.0.0',
    });
    const childWs = createMockWs(wsHub);
    childWs.sendMsg({ type: 'AUTH', token: regWebRtc.deviceToken });

    // Unpair
    DeviceService.unpairDevice(f1.id, regWebRtc.device.id);

    // Try sending WEBRTC_SIGNAL
    childWs.sendMsg({
      type: 'WEBRTC_SIGNAL',
      signal: { candidate: 'candidate:1 1 UDP 2130706431 127.0.0.1 5000 typ host' },
      sessionId: 'test_session_id',
    });

    const parentMsgs = parentWs.getMsgs();
    const leakSignal = parentMsgs.some(m => m.type === 'WEBRTC_SIGNAL' && m.sessionId === 'test_session_id');
    assert(!leakSignal, 'Parent must not receive WebRTC signals from revoked device');

    parentWs.socket.destroy();
  });

  await runTest('P2 Device WS', 'Revoking one device preserves sibling devices and parents', () => {
    const parentWs = createMockWs(wsHub);
    parentWs.sendMsg({ type: 'AUTH', token: p1.accessToken, familyId: f1.id });

    // Device A (to be revoked)
    const cA = FamilyService.createChildProfile(f1.id, 'Kid A', 6);
    const pA = FamilyService.createPairingSession(f1.id, cA.id);
    const devA = DeviceService.redeemPairing({
      pairingCode: pA.session.pairingCode,
      nonce: pA.session.nonce,
      deviceName: 'Phone A',
      model: 'M A',
      osVersion: 'Android 14',
      appVersion: '1.0.0',
    });
    const wsA = createMockWs(wsHub);
    wsA.sendMsg({ type: 'AUTH', token: devA.deviceToken });

    // Device B (to stay active)
    const cB = FamilyService.createChildProfile(f1.id, 'Kid B', 14);
    const pB = FamilyService.createPairingSession(f1.id, cB.id);
    const devB = DeviceService.redeemPairing({
      pairingCode: pB.session.pairingCode,
      nonce: pB.session.nonce,
      deviceName: 'Phone B',
      model: 'M B',
      osVersion: 'Android 14',
      appVersion: '1.0.0',
    });
    const wsB = createMockWs(wsHub);
    wsB.sendMsg({ type: 'AUTH', token: devB.deviceToken });

    // Unpair Device A only
    DeviceService.unpairDevice(f1.id, devA.device.id);

    assert(wsA.socket.destroyed, 'Device A socket must be destroyed');
    assert(!wsB.socket.destroyed, 'Device B socket must remain alive');
    assert(!parentWs.socket.destroyed, 'Parent socket must remain alive');

    // Device B broadcasts location
    wsB.sendMsg({
      type: 'REALTIME_LOCATION',
      latitude: 19.07,
      longitude: 72.87,
      accuracy: 3,
    });

    const parentMsgs = parentWs.getMsgs();
    const receivedFromB = parentMsgs.some(m => m.type === 'LIVE_LOCATION_UPDATE' && m.deviceId === devB.device.id);
    assert(receivedFromB, 'Parent must continue receiving broadcasts from unaffected Device B');

    wsB.socket.destroy();
    parentWs.socket.destroy();
  });

  await runTest('P2 HTTP Revocation', 'Unpaired device cannot call protected device HTTP routes', async () => {
    const cHttp = FamilyService.createChildProfile(f1.id, 'HTTP Child', 10);
    const pHttp = FamilyService.createPairingSession(f1.id, cHttp.id);
    const regHttp = DeviceService.redeemPairing({
      pairingCode: pHttp.session.pairingCode,
      nonce: pHttp.session.nonce,
      deviceName: 'HTTP Phone',
      model: 'M H',
      osVersion: 'Android 14',
      appVersion: '1.0.0',
    });

    // Unpair device
    DeviceService.unpairDevice(f1.id, regHttp.device.id);

    // Attempt PUT status with old device token
    const res = await mockHttpRequest({
      method: 'PUT',
      url: '/api/v1/devices/status',
      headers: { 'x-device-token': regHttp.deviceToken },
      body: { batteryLevel: 88 },
    });
    assert(res.statusCode === 401, `Expected 401 for revoked device on HTTP, got ${res.statusCode}`);
    assert(res.body.error && res.body.error.includes('unpaired or revoked'), 'Error must indicate uncoupling');
  });

  // 15. REAL LOCAL TCP & HTTP NETWORK INTEGRATION SUITE
  const realServer = createServer();
  await new Promise<void>((resolve) => {
    realServer.listen(0, '127.0.0.1', () => resolve());
  });
  const realPort = (realServer.address() as net.AddressInfo).port;

  function doRealHttp(method: string, path: string, headers: Record<string, string> = {}, body?: any): Promise<{ statusCode: number; headers: any; body: any }> {
    return new Promise((resolve, reject) => {
      const payload = body !== undefined ? (typeof body === 'string' ? body : JSON.stringify(body)) : null;
      const reqHeaders: Record<string, string> = { ...headers };
      if (payload) {
        reqHeaders['Content-Type'] = 'application/json';
        reqHeaders['Content-Length'] = Buffer.byteLength(payload).toString();
      }
      const req = http.request({
        host: '127.0.0.1',
        port: realPort,
        path,
        method,
        headers: reqHeaders,
      }, (res) => {
        let raw = '';
        res.on('data', chunk => { raw += chunk; });
        res.on('end', () => {
          let parsed: any = raw;
          try { parsed = JSON.parse(raw); } catch (_) {}
          resolve({ statusCode: res.statusCode || 0, headers: res.headers, body: parsed });
        });
      });
      req.on('error', reject);
      if (payload) req.write(payload);
      req.end();
    });
  }

  function connectRealTcpWsClient(): Promise<{
    socket: net.Socket;
    sendMsg: (msg: any) => void;
    getMsgs: () => any[];
    waitForMsg: (predicate: (m: any) => boolean, timeoutMs?: number) => Promise<any>;
    close: () => void;
  }> {
    return new Promise((resolve, reject) => {
      const socket = net.connect(realPort, '127.0.0.1', () => {
        const secKey = 'dGhlIHNhbXBsZSBub25jZQ==';
        const upgradeReq = [
          'GET / HTTP/1.1',
          'Host: 127.0.0.1',
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Key: ${secKey}`,
          'Sec-WebSocket-Version: 13',
          '\r\n',
        ].join('\r\n');
        socket.write(upgradeReq);
      });

      const parsedMessages: any[] = [];
      let upgraded = false;
      let bufferRemainder: Buffer = Buffer.alloc(0);

      const parseFrames = (chunk: Buffer) => {
        const total = Buffer.concat([bufferRemainder, chunk]);
        let offset = 0;
        while (offset < total.length) {
          if (total.length - offset < 2) break;
          const opcode = total[offset] & 0x0f;
          let len = total[offset + 1] & 0x7f;
          let headerLen = 2;
          if (len === 126) {
            if (total.length - offset < 4) break;
            len = total.readUInt16BE(offset + 2);
            headerLen = 4;
          } else if (len === 127) {
            if (total.length - offset < 10) break;
            len = Number(total.readBigUInt64BE(offset + 2));
            headerLen = 10;
          }
          if (total.length - offset < headerLen + len) break;
          const payload = total.subarray(offset + headerLen, offset + headerLen + len);
          offset += headerLen + len;
          if (opcode === 0x1) {
            try {
              parsedMessages.push(JSON.parse(payload.toString('utf8')));
            } catch (_) {}
          }
        }
        bufferRemainder = total.subarray(offset);
      };

      socket.on('data', (chunk: Buffer) => {
        if (!upgraded) {
          const str = chunk.toString('utf8');
          if (str.includes('101 Switching Protocols')) {
            upgraded = true;
            const sepIdx = chunk.indexOf('\r\n\r\n');
            if (sepIdx !== -1 && sepIdx + 4 < chunk.length) {
              parseFrames(chunk.subarray(sepIdx + 4));
            }
            resolve({
              socket,
              sendMsg,
              getMsgs: () => [...parsedMessages],
              waitForMsg,
              close: () => socket.destroy(),
            });
            return;
          }
        } else {
          parseFrames(chunk);
        }
      });

      socket.on('error', (err) => {
        if (!upgraded) reject(err);
      });

      function sendMsg(msg: any) {
        const frame = encodeClientWsFrame(msg);
        socket.write(frame);
      }

      function waitForMsg(predicate: (m: any) => boolean, timeoutMs = 2500): Promise<any> {
        return new Promise((res, rej) => {
          const match = parsedMessages.find(predicate);
          if (match) return res(match);
          const timeout = setTimeout(() => rej(new Error('Timed out waiting for real TCP WS message')), timeoutMs);
          const interval = setInterval(() => {
            const m = parsedMessages.find(predicate);
            if (m) {
              clearTimeout(timeout);
              clearInterval(interval);
              res(m);
            }
          }, 25);
        });
      }
    });
  }

  // Set up real network test data
  const pReal = AuthService.register('real_parent@fg.io', 'StrongParentNetwork#2026', 'Real Parent');
  const fReal = FamilyService.createFamily(pReal.user.id, 'Real Network Family');
  const cReal = FamilyService.createChildProfile(fReal.id, 'Real Child', 10);
  const pairReal = FamilyService.createPairingSession(fReal.id, cReal.id);
  const devReal = DeviceService.redeemPairing({
    pairingCode: pairReal.session.pairingCode,
    nonce: pairReal.session.nonce,
    deviceName: 'Real Pixel 8',
    model: 'Pixel 8',
    osVersion: 'Android 14',
    appVersion: '1.0.0',
  });

  // REAL HTTP INTEGRATION TESTS
  await runTest('Real HTTP', 'Valid parent login over real HTTP TCP port (200 OK)', async () => {
    const res = await doRealHttp('POST', '/api/v1/auth/login', {}, {
      email: 'real_parent@fg.io',
      password: 'StrongParentNetwork#2026',
    });
    assert(res.statusCode === 200, `Expected 200, got ${res.statusCode}`);
    assert(res.body.accessToken && res.body.user.email === 'real_parent@fg.io', 'Must return access token and user');
  });

  await runTest('Real HTTP', 'Parent logout over real HTTP revokes refresh token (200 OK)', async () => {
    const parentLogoutReal = AuthService.register('logout_real_http@fg.io', 'LogoutRealHttp#2026', 'Logout Real');
    const res = await doRealHttp('POST', '/api/v1/auth/logout', {}, {
      refreshToken: parentLogoutReal.refreshToken,
    });
    assert(res.statusCode === 200, `Expected 200, got ${res.statusCode}`);
    assert(res.body.success === true, 'Logout response must indicate success');

    // Replay over real HTTP must fail
    const replayRes = await doRealHttp('POST', '/api/v1/auth/refresh', {}, {
      refreshToken: parentLogoutReal.refreshToken,
    });
    assert(replayRes.statusCode === 400, 'Replayed refresh token over HTTP must return 400');
  });

  await runTest('Real HTTP', 'Missing and invalid JWT rejected over real HTTP (401 Unauthorized)', async () => {
    const noToken = await doRealHttp('GET', `/api/v1/families/${fReal.id}/devices`);
    assert(noToken.statusCode === 401, `Expected 401, got ${noToken.statusCode}`);

    const badToken = await doRealHttp('GET', `/api/v1/families/${fReal.id}/devices`, {
      authorization: 'Bearer forged.tampered.token',
    });
    assert(badToken.statusCode === 401, `Expected 401, got ${badToken.statusCode}`);
  });

  await runTest('Real HTTP', 'Cross-family access rejected over real HTTP (403 Forbidden)', async () => {
    // Parent 2 tries to access Real Family devices
    const res = await doRealHttp('GET', `/api/v1/families/${fReal.id}/devices`, {
      authorization: `Bearer ${p2.accessToken}`,
    });
    assert(res.statusCode === 403, `Expected 403, got ${res.statusCode}`);
    assert(res.body.error && res.body.error.includes('Forbidden'), 'Must explain forbidden');
  });

  await runTest('Real HTTP', 'Nested foreign child queried over real HTTP returns 404', async () => {
    const res = await doRealHttp('GET', `/api/v1/families/${fReal.id}/children/non_existent_child_id/location`, {
      authorization: `Bearer ${pReal.accessToken}`,
    });
    assert(res.statusCode === 404, `Expected 404, got ${res.statusCode}`);
  });

  await runTest('Real HTTP', 'Unpaired device cannot access status endpoint over real HTTP (401)', async () => {
    const cTemp = FamilyService.createChildProfile(fReal.id, 'Temp Kid', 8);
    const pTemp = FamilyService.createPairingSession(fReal.id, cTemp.id);
    const regTemp = DeviceService.redeemPairing({
      pairingCode: pTemp.session.pairingCode,
      nonce: pTemp.session.nonce,
      deviceName: 'Temp Phone',
      model: 'M',
      osVersion: 'Android 14',
      appVersion: '1.0.0',
    });
    DeviceService.unpairDevice(fReal.id, regTemp.device.id);

    const res = await doRealHttp('PUT', '/api/v1/devices/status', {
      'x-device-token': regTemp.deviceToken,
    }, { batteryLevel: 90 });
    assert(res.statusCode === 401, `Expected 401 for revoked device, got ${res.statusCode}`);
  });

  // REAL TCP WEBSOCKET INTEGRATION TESTS
  await runTest('Real TCP/WS', 'Registered child device authenticates over real local TCP socket', async () => {
    const client = await connectRealTcpWsClient();
    client.sendMsg({ type: 'AUTH', token: devReal.deviceToken });
    const msg = await client.waitForMsg(m => m.type === 'AUTH_SUCCESS');
    assert(msg.role === 'CHILD_DEVICE', 'Must authenticate as CHILD_DEVICE over real TCP');
    client.close();
  });

  await runTest('Real TCP/WS', 'Invalid device token rejected over real local TCP socket', async () => {
    const client = await connectRealTcpWsClient();
    client.sendMsg({ type: 'AUTH', token: 'invalid_tcp_token_xyz' });
    const msg = await client.waitForMsg(m => m.type === 'AUTH_FAILED');
    assert(msg.type === 'AUTH_FAILED', 'Must receive AUTH_FAILED on real TCP socket');
    client.close();
  });

  await runTest('Real TCP/WS', 'Expired device token rejected over real local TCP socket', async () => {
    const expiredToken = CryptoUtil.signJwt(
      { sub: devReal.device.id, familyId: fReal.id, role: 'CHILD_DEVICE' },
      CONFIG.DEVICE_SECRET_KEY,
      -30
    );
    const client = await connectRealTcpWsClient();
    client.sendMsg({ type: 'AUTH', token: expiredToken });
    const msg = await client.waitForMsg(m => m.type === 'AUTH_FAILED');
    assert(msg.type === 'AUTH_FAILED', 'Must reject expired token over real TCP');
    client.close();
  });

  await runTest('Real TCP/WS', 'Concurrent device unpairing revokes active TCP connection and blocks broadcasts', async () => {
    // 1. Connect parent over real TCP
    const parentCli = await connectRealTcpWsClient();
    parentCli.sendMsg({ type: 'AUTH', token: pReal.accessToken, familyId: fReal.id });
    await parentCli.waitForMsg(m => m.type === 'AUTH_SUCCESS');

    // 2. Connect Device A and Device B in same family over real TCP
    const cA = FamilyService.createChildProfile(fReal.id, 'Real Kid A', 7);
    const pA = FamilyService.createPairingSession(fReal.id, cA.id);
    const devA = DeviceService.redeemPairing({
      pairingCode: pA.session.pairingCode,
      nonce: pA.session.nonce,
      deviceName: 'TCP Dev A',
      model: 'M A',
      osVersion: 'Android 14',
      appVersion: '1.0.0',
    });
    const cliA = await connectRealTcpWsClient();
    cliA.sendMsg({ type: 'AUTH', token: devA.deviceToken });
    await cliA.waitForMsg(m => m.type === 'AUTH_SUCCESS');

    const cB = FamilyService.createChildProfile(fReal.id, 'Real Kid B', 12);
    const pB = FamilyService.createPairingSession(fReal.id, cB.id);
    const devB = DeviceService.redeemPairing({
      pairingCode: pB.session.pairingCode,
      nonce: pB.session.nonce,
      deviceName: 'TCP Dev B',
      model: 'M B',
      osVersion: 'Android 14',
      appVersion: '1.0.0',
    });
    const cliB = await connectRealTcpWsClient();
    cliB.sendMsg({ type: 'AUTH', token: devB.deviceToken });
    await cliB.waitForMsg(m => m.type === 'AUTH_SUCCESS');

    // 3. Parent unpairs Device A while both are connected over TCP
    DeviceService.unpairDevice(fReal.id, devA.device.id);

    // Device A must receive DEVICE_REVOKED over TCP
    const revMsg = await cliA.waitForMsg(m => m.type === 'DEVICE_REVOKED');
    assert(revMsg.type === 'DEVICE_REVOKED', 'Must receive revocation notification over TCP');

    // 4. Revoked Device A attempts to broadcast location over TCP
    cliA.sendMsg({
      type: 'REALTIME_LOCATION',
      latitude: 25.19,
      longitude: 55.27,
      accuracy: 5,
    });

    // Device B sends legitimate location broadcast over TCP
    cliB.sendMsg({
      type: 'REALTIME_LOCATION',
      latitude: 25.20,
      longitude: 55.28,
      accuracy: 4,
    });

    // Parent must receive broadcast from B, and zero broadcasts from revoked A
    const bBroadcast = await parentCli.waitForMsg(m => m.type === 'LIVE_LOCATION_UPDATE' && m.deviceId === devB.device.id);
    assert(bBroadcast.deviceId === devB.device.id, 'Parent must receive active Device B broadcast');

    const leakFromA = parentCli.getMsgs().some(m => m.type === 'LIVE_LOCATION_UPDATE' && m.deviceId === devA.device.id);
    assert(!leakFromA, 'Parent must NEVER receive broadcasts from revoked Device A over TCP');

    // 5. Device A attempts to reconnect over TCP with old token -> must fail
    const reconnectCli = await connectRealTcpWsClient();
    reconnectCli.sendMsg({ type: 'AUTH', token: devA.deviceToken });
    const reconnectFail = await reconnectCli.waitForMsg(m => m.type === 'AUTH_FAILED');
    assert(reconnectFail.type === 'AUTH_FAILED', 'Revoked device must not reconnect over TCP');

    parentCli.close();
    cliA.close();
    cliB.close();
    reconnectCli.close();
  });

  await runTest('Real TCP/WS', 'Family account deletion over real HTTP terminates family WebSocket sessions', async () => {
    // Create isolated family for deletion test
    const pWipe = AuthService.register('wipe_parent@fg.io', 'StrongParentWipe#2026', 'Wipe Parent');
    const fWipe = FamilyService.createFamily(pWipe.user.id, 'Wipe Family');
    const cWipe = FamilyService.createChildProfile(fWipe.id, 'Wipe Kid', 6);
    const pWipePair = FamilyService.createPairingSession(fWipe.id, cWipe.id);
    const devWipe = DeviceService.redeemPairing({
      pairingCode: pWipePair.session.pairingCode,
      nonce: pWipePair.session.nonce,
      deviceName: 'Wipe Phone',
      model: 'W1',
      osVersion: 'Android 14',
      appVersion: '1.0.0',
    });

    // Connect child and parent to real TCP WS
    const childWipeWs = await connectRealTcpWsClient();
    childWipeWs.sendMsg({ type: 'AUTH', token: devWipe.deviceToken });
    await childWipeWs.waitForMsg(m => m.type === 'AUTH_SUCCESS');

    // Connect unrelated observer family to ensure no cross-tenant disconnection
    const unrelatedWs = await connectRealTcpWsClient();
    unrelatedWs.sendMsg({ type: 'AUTH', token: p1.accessToken, familyId: f1.id });
    await unrelatedWs.waitForMsg(m => m.type === 'AUTH_SUCCESS');

    // Execute real HTTP account deletion
    const delRes = await doRealHttp('DELETE', `/api/v1/families/${fWipe.id}/account`, {
      authorization: `Bearer ${pWipe.accessToken}`,
    });
    assert(delRes.statusCode === 200, `Expected 200 for deletion, got ${delRes.statusCode}`);

    // Child in wiped family must receive ACCOUNT_DELETED frame over real TCP
    const wipedMsg = await childWipeWs.waitForMsg(m => m.type === 'ACCOUNT_DELETED');
    assert(wipedMsg.type === 'ACCOUNT_DELETED', 'Child in deleted family must be disconnected with frame');

    // Unrelated family connection must remain active and unaffected
    assert(!unrelatedWs.socket.destroyed, 'Unrelated family connection must remain active');

    childWipeWs.close();
    unrelatedWs.close();
  });

  // Cleanly close real TCP server
  try {
    (realServer as any).closeAllConnections?.();
    realServer.close();
  } catch (_) {}

  console.log('\n====================================================');
  const passCount = results.filter(r => r.passed).length;
  const failCount = results.filter(r => !r.passed).length;
  console.log(`Test Execution Summary: Total: ${results.length} | PASS: ${passCount} | FAIL: ${failCount}`);
  console.log('====================================================\n');

  if (failCount > 0) {
    process.exit(1);
  }
}

runAllTests();
