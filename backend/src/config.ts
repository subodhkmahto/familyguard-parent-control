// Configuration settings for FamilyGuard Backend
import * as path from 'path';

export const INSECURE_DEFAULT_SECRETS = [
  'fg_master_jwt_secret_983471092834190823401928341',
  'fg_device_secret_auth_0918239012830192830192',
  'fg_storage_enc_key_32bytes_long!!',
  'secret',
  'changeme',
  'password',
  '12345678',
];

export function validateConfig(env: NodeJS.ProcessEnv = process.env): void {
  const isProduction = env.NODE_ENV === 'production';
  if (isProduction) {
    const requiredKeys = ['JWT_SECRET', 'DEVICE_SECRET_KEY', 'STORAGE_ENCRYPTION_KEY'] as const;
    for (const key of requiredKeys) {
      const val = env[key];
      if (!val || typeof val !== 'string' || val.trim().length === 0) {
        throw new Error(`Production Configuration Error: Required secret ${key} is missing or empty in environment.`);
      }
      if (val.length < 32) {
        throw new Error(`Production Configuration Error: Secret ${key} must have at least 32 characters (found ${val.length}).`);
      }
      if (INSECURE_DEFAULT_SECRETS.includes(val)) {
        throw new Error(`Production Configuration Error: Secret ${key} is using a known insecure default value.`);
      }
      // Cryptographic key policy: reject trivially repeated or low-diversity values (e.g. "aaaaa...", "123123...")
      const uniqueChars = new Set(val.split('')).size;
      if (uniqueChars < 8) {
        throw new Error(`Production Configuration Error: Secret ${key} has insufficient character diversity (${uniqueChars} unique characters). Secure cryptographically generated keys (e.g. from crypto.randomBytes(32)) are required.`);
      }
    }
  }
}

// Fail-fast validation on startup when in production mode
if (process.env.NODE_ENV === 'production') {
  validateConfig(process.env);
}

export const CONFIG = {
  PORT: process.env.PORT ? parseInt(process.env.PORT, 10) : 4000,
  HOST: process.env.HOST || '0.0.0.0',
  JWT_SECRET: process.env.JWT_SECRET || 'fg_master_jwt_secret_983471092834190823401928341',
  DEVICE_SECRET_KEY: process.env.DEVICE_SECRET_KEY || 'fg_device_secret_auth_0918239012830192830192',
  STORAGE_ENCRYPTION_KEY: process.env.STORAGE_ENCRYPTION_KEY || 'fg_storage_enc_key_32bytes_long!!', // 32 chars
  ACCESS_TOKEN_TTL_SECONDS: 15 * 60, // 15 minutes
  REFRESH_TOKEN_TTL_SECONDS: 7 * 24 * 60 * 60, // 7 days
  PAIRING_NONCE_TTL_SECONDS: 5 * 60, // 5 minutes
  DB_PATH: process.env.DB_PATH || path.join(import.meta.dirname, '..', 'familyguard.db'),
  MEDIA_STORAGE_DIR: process.env.MEDIA_STORAGE_DIR || path.join(import.meta.dirname, '..', 'uploads'),
  DATA_RETENTION_DAYS: 30, // Location & audit retention threshold
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
};
