// FamilyGuard Backend Types and Domain Contracts

export type UserRole = 'PARENT' | 'CHILD' | 'ADMIN';

export type CommandStatus = 
  | 'PENDING'
  | 'AWAITING_CHILD_APPROVAL'
  | 'AUTHORIZED'
  | 'EXECUTING'
  | 'COMPLETED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'FAILED';

export interface User {
  id: string;
  email: string;
  passwordHash: string;
  name: string;
  role: UserRole;
  createdAt: string;
}

export interface Family {
  id: string;
  name: string;
  ownerId: string;
  createdAt: string;
}

export interface ChildProfile {
  id: string;
  familyId: string;
  name: string;
  age: number;
  avatarUrl?: string;
  createdAt: string;
}

export interface Device {
  id: string;
  familyId: string;
  childProfileId: string;
  deviceName: string;
  model: string;
  osVersion: string;
  appVersion: string;
  batteryLevel?: number;
  isCharging?: boolean;
  networkType?: string;
  isOnline: boolean;
  lastSeenAt: string;
  deviceSecretHash: string;
  createdAt: string;
}

export interface PairingSession {
  id: string;
  familyId: string;
  childProfileId: string;
  pairingCode: string; // 6-digit numeric PIN
  nonce: string;       // cryptographic hex nonce
  expiresAt: string;   // 5 minutes TTL
  isConsumed: boolean;
  createdAt: string;
}

export interface ScreenTimePolicy {
  id: string;
  familyId: string;
  childProfileId: string;
  dailyLimitMinutes: number;
  bedtimeStart: string; // "21:30"
  bedtimeEnd: string;   // "07:00"
  isBedtimeEnabled: boolean;
  isDeviceLocked: boolean;
  updatedAt: string;
}

export interface AppRule {
  id: string;
  familyId: string;
  childProfileId: string;
  packageName: string;
  appName: string;
  isBlocked: boolean;
  dailyLimitMinutes?: number;
  updatedAt: string;
}

export interface AppApprovalRequest {
  id: string;
  familyId: string;
  childProfileId: string;
  deviceId: string;
  packageName: string;
  appName: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  requestedAt: string;
  decidedAt?: string;
}

export interface AppUsageRecord {
  id: string;
  familyId: string;
  childProfileId: string;
  deviceId: string;
  packageName: string;
  appName: string;
  durationSeconds: number;
  date: string; // YYYY-MM-DD
  recordedAt: string;
}

export interface LocationRecord {
  id: string;
  familyId: string;
  childProfileId: string;
  deviceId: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  recordedAt: string;
}

export interface Geofence {
  id: string;
  familyId: string;
  childProfileId: string;
  name: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  createdAt: string;
}

export interface SharedMediaItem {
  id: string;
  familyId: string;
  childProfileId: string;
  deviceId: string;
  title: string;
  mimeType: string;
  fileSize: number;
  mediaData: string; // Base64 or storage reference
  expiresAt: string;
  createdAt: string;
}

export interface LiveSessionRequest {
  id: string;
  familyId: string;
  childProfileId: string;
  deviceId: string;
  sessionType: 'SCREEN_SHARE' | 'CAMERA' | 'AUDIO';
  status: CommandStatus;
  requestedBy: 'PARENT' | 'CHILD';
  signalingOffer?: string;
  signalingAnswer?: string;
  createdAt: string;
  expiresAt: string;
}

export interface AuditLogEntry {
  id: string;
  familyId: string;
  actorType: 'PARENT' | 'CHILD' | 'SYSTEM';
  actorId: string;
  targetId?: string;
  action: string;
  details: string;
  ipHash: string;
  timestamp: string;
}
