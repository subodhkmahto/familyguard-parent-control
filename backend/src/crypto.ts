// Cryptographic primitives for FamilyGuard
import * as crypto from 'crypto';
import { CONFIG } from './config.ts';

export class CryptoUtil {
  /**
   * Hashes a plaintext password using scrypt with random salt
   */
  static hashPassword(password: string): string {
    const salt = crypto.randomBytes(16).toString('hex');
    const derivedKey = crypto.scryptSync(password, salt, 64);
    return `${salt}:${derivedKey.toString('hex')}`;
  }

  /**
   * Verifies password against stored salt:hash
   */
  static verifyPassword(password: string, storedHash: string): boolean {
    const [salt, key] = storedHash.split(':');
    if (!salt || !key) return false;
    const derivedKey = crypto.scryptSync(password, salt, 64);
    const keyBuffer = Buffer.from(key, 'hex');
    return crypto.timingSafeEqual(derivedKey, keyBuffer);
  }

  /**
   * Generates a 6-digit numeric pairing code
   */
  static generatePairingCode(): string {
    const val = crypto.randomInt(100000, 999999);
    return val.toString();
  }

  /**
   * Generates a random cryptographic hex nonce
   */
  static generateNonce(bytes = 16): string {
    return crypto.randomBytes(bytes).toString('hex');
  }

  /**
   * Generates a unique UUID v4 string
   */
  static generateId(): string {
    return crypto.randomUUID();
  }

  /**
   * Base64Url encoding
   */
  static base64UrlEncode(str: string): string {
    return Buffer.from(str)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '');
  }

  /**
   * Base64Url decoding
   */
  static base64UrlDecode(str: string): string {
    let base64 = str.replace(/-/g, '+').replace(/_/g, '/');
    while (base64.length % 4) {
      base64 += '=';
    }
    return Buffer.from(base64, 'base64').toString('utf8');
  }

  /**
   * Signs a JWT with HMAC-SHA256
   */
  static signJwt(payload: Record<string, any>, secret: string, expiresInSeconds: number): string {
    const header = { alg: 'HS256', typ: 'JWT' };
    const now = Math.floor(Date.now() / 1000);
    const fullPayload = {
      ...payload,
      iat: now,
      exp: now + expiresInSeconds,
    };

    const encodedHeader = this.base64UrlEncode(JSON.stringify(header));
    const encodedPayload = this.base64UrlEncode(JSON.stringify(fullPayload));
    const dataToSign = `${encodedHeader}.${encodedPayload}`;

    const signature = crypto
      .createHmac('sha256', secret)
      .update(dataToSign)
      .digest('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=/g, '');

    return `${dataToSign}.${signature}`;
  }

  /**
   * Verifies a JWT signature and checks expiration
   */
  static verifyJwt<T = any>(token: string, secret: string): { valid: boolean; payload?: T; error?: string } {
    try {
      const parts = token.split('.');
      if (parts.length !== 3) {
        return { valid: false, error: 'Malformed token' };
      }

      const [encodedHeader, encodedPayload, signature] = parts;
      const dataToSign = `${encodedHeader}.${encodedPayload}`;

      const expectedSignature = crypto
        .createHmac('sha256', secret)
        .update(dataToSign)
        .digest('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=/g, '');

      if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature))) {
        return { valid: false, error: 'Invalid signature' };
      }

      const payload = JSON.parse(this.base64UrlDecode(encodedPayload));
      const now = Math.floor(Date.now() / 1000);

      if (payload.exp && payload.exp < now) {
        return { valid: false, error: 'Token expired' };
      }

      return { valid: true, payload };
    } catch (err: any) {
      return { valid: false, error: err.message };
    }
  }

  /**
   * Encrypts data at rest using AES-256-GCM
   */
  static encryptData(plaintext: string): string {
    const iv = crypto.randomBytes(12);
    const key = crypto.createHash('sha256').update(CONFIG.STORAGE_ENCRYPTION_KEY).digest();
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    let encrypted = cipher.update(plaintext, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const authTag = cipher.getAuthTag().toString('hex');
    return `${iv.toString('hex')}:${authTag}:${encrypted}`;
  }

  /**
   * Decrypts data at rest using AES-256-GCM
   */
  static decryptData(cipherData: string): string {
    const [ivHex, authTagHex, encrypted] = cipherData.split(':');
    const iv = Buffer.from(ivHex, 'hex');
    const authTag = Buffer.from(authTagHex, 'hex');
    const key = crypto.createHash('sha256').update(CONFIG.STORAGE_ENCRYPTION_KEY).digest();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    let decrypted = decipher.update(encrypted, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  }

  /**
   * Generates IP address hash for privacy-preserving audit logs
   */
  static hashIp(ip: string): string {
    return crypto.createHash('sha256').update(ip + '_fg_salt').digest('hex').substring(0, 16);
  }
}
