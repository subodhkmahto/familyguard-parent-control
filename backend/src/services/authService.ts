// Authentication & RBAC Service
import { Database } from '../database.ts';
import { CryptoUtil } from '../crypto.ts';
import { CONFIG } from '../config.ts';
import { EmailService } from './emailService.ts';
import type { User, UserRole } from '../types.ts';

export class AuthService {
  static generateCaptcha(): { question: string; captchaToken: string } {
    const a = Math.floor(1 + Math.random() * 15);
    const b = Math.floor(1 + Math.random() * 15);
    const answer = String(a + b);
    const captchaToken = CryptoUtil.signJwt({ answer }, CONFIG.JWT_SECRET, 300);
    return { question: `${a} + ${b} = ?`, captchaToken };
  }

  static verifyCaptcha(captchaToken: string, userAnswer: string): void {
    if (!captchaToken || !userAnswer) {
      throw new Error('CAPTCHA verification is required');
    }
    const verified = CryptoUtil.verifyJwt<{ answer: string }>(captchaToken, CONFIG.JWT_SECRET);
    if (!verified.valid || !verified.payload || String(userAnswer).trim() !== String(verified.payload.answer)) {
      throw new Error('Invalid or expired CAPTCHA answer');
    }
  }

  static async sendOtp(
    email: string,
    purpose: 'REGISTER' | 'RESET',
    captchaToken?: string,
    captchaAnswer?: string
  ): Promise<{ success: boolean; message: string; expiresInSeconds: number }> {
    if (!email || typeof email !== 'string' || !email.includes('@')) {
      throw new Error('Valid email address is required');
    }
    if (captchaToken !== undefined || captchaAnswer !== undefined) {
      this.verifyCaptcha(captchaToken || '', captchaAnswer || '');
    }

    const normalizedEmail = email.trim().toLowerCase();
    const db = Database.getDb();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);

    if (purpose === 'REGISTER' && existing) {
      throw new Error('Email is already registered');
    }
    if (purpose === 'RESET' && !existing) {
      throw new Error('No account found with this email');
    }

    const nowIso = new Date().toISOString();
    const existingOtp = db
      .prepare(
        'SELECT code, expires_at FROM email_otps WHERE email = ? AND purpose = ? AND verified = 0 AND expires_at > ? ORDER BY created_at DESC LIMIT 1'
      )
      .get(normalizedEmail, purpose, nowIso) as any;

    let code: string;
    let expiresInSeconds = 180;

    if (existingOtp) {
      code = existingOtp.code;
      expiresInSeconds = Math.max(1, Math.floor((new Date(existingOtp.expires_at).getTime() - Date.now()) / 1000));
    } else {
      code = String(Math.floor(100000 + Math.random() * 900000));
      const expiresAt = new Date(Date.now() + 3 * 60 * 1000).toISOString();
      db.prepare(
        'INSERT INTO email_otps (id, email, purpose, code, verified, expires_at, created_at) VALUES (?, ?, ?, ?, 0, ?, ?)'
      ).run(CryptoUtil.generateId(), normalizedEmail, purpose, code, expiresAt, nowIso);
    }

    await EmailService.sendOtpEmail(normalizedEmail, code, purpose);
    return { success: true, message: `OTP sent to ${normalizedEmail} (valid for 3 minutes)`, expiresInSeconds };
  }

  static verifyOtp(email: string, otp: string, purpose: 'REGISTER' | 'RESET'): boolean {
    const normalizedEmail = email.trim().toLowerCase();
    const db = Database.getDb();
    const nowIso = new Date().toISOString();
    const row = db
      .prepare(
        'SELECT id, code FROM email_otps WHERE email = ? AND purpose = ? AND verified = 0 AND expires_at > ? ORDER BY created_at DESC LIMIT 1'
      )
      .get(normalizedEmail, purpose, nowIso) as any;

    if (!row || row.code !== String(otp).trim()) {
      throw new Error('Invalid or expired OTP');
    }
    db.prepare('UPDATE email_otps SET verified = 1 WHERE id = ?').run(row.id);
    return true;
  }

  static registerWithOtp(
    email: string,
    passwordPlain: string,
    name: string,
    otp?: string
  ): { user: User; accessToken: string; refreshToken: string } {
    const smtpConfigured = Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
    if (smtpConfigured || otp) {
      if (!otp) {
        throw new Error('Email OTP is required to register');
      }
      this.verifyOtp(email, otp, 'REGISTER');
    }
    return this.register(email, passwordPlain, name, 'PARENT');
  }

  static changePassword(userId: string, currentPassword: string, newPassword: string): { success: boolean; message: string } {
    if (!currentPassword || !newPassword || newPassword.length < 8) {
      throw new Error('Current password and new password (min 8 chars) are required');
    }
    const db = Database.getDb();
    const row = db.prepare('SELECT id, password_hash FROM users WHERE id = ?').get(userId) as any;
    if (!row) {
      throw new Error('User not found');
    }
    if (!CryptoUtil.verifyPassword(currentPassword, row.password_hash)) {
      throw new Error('Current password is incorrect');
    }
    const newHash = CryptoUtil.hashPassword(newPassword);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, userId);
    this.revokeAllUserTokens(userId);
    return { success: true, message: 'Password updated successfully. Please sign in again.' };
  }

  static resetPasswordWithOtp(email: string, otp: string, newPassword: string): { success: boolean; message: string } {
    if (!newPassword || newPassword.length < 8) {
      throw new Error('New password must be at least 8 characters');
    }
    this.verifyOtp(email, otp, 'RESET');
    const normalizedEmail = email.trim().toLowerCase();
    const db = Database.getDb();
    const userRow = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail) as any;
    if (!userRow) {
      throw new Error('User not found');
    }
    const newHash = CryptoUtil.hashPassword(newPassword);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(newHash, userRow.id);
    this.revokeAllUserTokens(userRow.id);
    return { success: true, message: 'Password reset successfully. Please sign in.' };
  }
  static register(email: string, passwordPlain: string, name: string, role: UserRole = 'PARENT'): { user: User; accessToken: string; refreshToken: string } {
    const db = Database.getDb();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      throw new Error('Email is already registered');
    }

    const userId = CryptoUtil.generateId();
    const passwordHash = CryptoUtil.hashPassword(passwordPlain);
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO users (id, email, password_hash, name, role, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(userId, email, passwordHash, name, role, now);

    const user: User = {
      id: userId,
      email,
      passwordHash,
      name,
      role,
      createdAt: now,
    };

    const tokens = this.generateTokenPair(user);
    return { user, ...tokens };
  }

  static async loginWithGoogle(
    idToken: string,
    verifyTokenFn?: (token: string) => Promise<{ email: string; email_verified: boolean | string; name?: string; aud?: string }>
  ): Promise<{ user: User; accessToken: string; refreshToken: string }> {
    if (!idToken || typeof idToken !== 'string') {
      throw new Error('Google ID token is required');
    }

    const verifier =
      verifyTokenFn ||
      (async (token: string) => {
        const resp = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`);
        if (!resp.ok) {
          throw new Error('Invalid Google ID token');
        }
        return (await resp.json()) as { email: string; email_verified: boolean | string; name?: string; aud?: string };
      });

    const payload = await verifier(idToken);
    if (!payload || !payload.email) {
      throw new Error('Google token missing email');
    }

    const isVerified = payload.email_verified === true || payload.email_verified === 'true';
    if (!isVerified) {
      throw new Error('Google account email is not verified');
    }

    if (CONFIG.GOOGLE_CLIENT_ID && payload.aud !== CONFIG.GOOGLE_CLIENT_ID) {
      throw new Error('Google token audience mismatch');
    }

    const db = Database.getDb();
    let row = db.prepare('SELECT * FROM users WHERE email = ?').get(payload.email) as any;

    if (!row) {
      const userId = CryptoUtil.generateId();
      const randomPassword = CryptoUtil.generateId() + CryptoUtil.generateId();
      const passwordHash = CryptoUtil.hashPassword(randomPassword);
      const name = payload.name || payload.email.split('@')[0];
      const now = new Date().toISOString();

      db.prepare(`
        INSERT INTO users (id, email, password_hash, name, role, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(userId, payload.email, passwordHash, name, 'PARENT', now);

      row = {
        id: userId,
        email: payload.email,
        password_hash: passwordHash,
        name,
        role: 'PARENT',
        created_at: now,
      };
    }

    const user: User = {
      id: row.id,
      email: row.email,
      passwordHash: row.password_hash,
      name: row.name,
      role: row.role as UserRole,
      createdAt: row.created_at,
    };

    const tokens = this.generateTokenPair(user);
    return { user, ...tokens };
  }

  static login(email: string, passwordPlain: string): { user: User; accessToken: string; refreshToken: string } {
    const db = Database.getDb();
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email) as any;
    if (!row) {
      throw new Error('Invalid email or password');
    }

    const isMatch = CryptoUtil.verifyPassword(passwordPlain, row.password_hash);
    if (!isMatch) {
      throw new Error('Invalid email or password');
    }

    const user: User = {
      id: row.id,
      email: row.email,
      passwordHash: row.password_hash,
      name: row.name,
      role: row.role as UserRole,
      createdAt: row.created_at,
    };

    const tokens = this.generateTokenPair(user);
    return { user, ...tokens };
  }

  static async loginWithGoogle(
    idToken: string,
    verifyTokenFn?: (token: string) => Promise<{ email: string; email_verified: boolean | string; name?: string; aud?: string }>
  ): Promise<{ user: User; accessToken: string; refreshToken: string }> {
    if (!idToken || typeof idToken !== 'string') {
      throw new Error('Google ID token is required');
    }

    const verifier =
      verifyTokenFn ||
      (async (token: string) => {
        const resp = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(token)}`);
        if (!resp.ok) {
          throw new Error('Invalid Google ID token');
        }
        return (await resp.json()) as { email: string; email_verified: boolean | string; name?: string; aud?: string };
      });

    const payload = await verifier(idToken);
    if (!payload || !payload.email) {
      throw new Error('Google token missing email');
    }

    const isVerified = payload.email_verified === true || payload.email_verified === 'true';
    if (!isVerified) {
      throw new Error('Google account email is not verified');
    }

    if (CONFIG.GOOGLE_CLIENT_ID && payload.aud !== CONFIG.GOOGLE_CLIENT_ID) {
      throw new Error('Google token audience mismatch');
    }

    const db = Database.getDb();
    let row = db.prepare('SELECT * FROM users WHERE email = ?').get(payload.email) as any;

    if (!row) {
      const userId = CryptoUtil.generateId();
      const randomPassword = CryptoUtil.generateId() + CryptoUtil.generateId();
      const passwordHash = CryptoUtil.hashPassword(randomPassword);
      const name = payload.name || payload.email.split('@')[0];
      const now = new Date().toISOString();

      db.prepare(`
        INSERT INTO users (id, email, password_hash, name, role, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(userId, payload.email, passwordHash, name, 'PARENT', now);

      row = {
        id: userId,
        email: payload.email,
        password_hash: passwordHash,
        name,
        role: 'PARENT',
        created_at: now,
      };
    }

    const user: User = {
      id: row.id,
      email: row.email,
      passwordHash: row.password_hash,
      name: row.name,
      role: row.role as UserRole,
      createdAt: row.created_at,
    };

    const tokens = this.generateTokenPair(user);
    return { user, ...tokens };
  }

  static refreshToken(refreshTokenStr: string): { accessToken: string; refreshToken: string } {
    const verified = CryptoUtil.verifyJwt<{ tokenId: string; userId: string }>(refreshTokenStr, CONFIG.JWT_SECRET);
    if (!verified.valid || !verified.payload) {
      throw new Error('Invalid or expired refresh token');
    }

    const db = Database.getDb();
    const tokenRecord = db.prepare('SELECT * FROM refresh_tokens WHERE id = ?').get(verified.payload.tokenId) as any;
    if (!tokenRecord || tokenRecord.revoked === 1) {
      throw new Error('Refresh token has been revoked');
    }

    // Revoke old refresh token (Token Rotation)
    db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE id = ?').run(verified.payload.tokenId);

    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(verified.payload.userId) as any;
    if (!userRow) {
      throw new Error('User not found');
    }

    const user: User = {
      id: userRow.id,
      email: userRow.email,
      passwordHash: userRow.password_hash,
      name: userRow.name,
      role: userRow.role as UserRole,
      createdAt: userRow.created_at,
    };

    return this.generateTokenPair(user);
  }

  static logout(refreshTokenStr: string): { success: boolean; message: string } {
    if (!refreshTokenStr || typeof refreshTokenStr !== 'string') {
      return { success: true, message: 'No active session token provided' };
    }

    const verified = CryptoUtil.verifyJwt<{ tokenId: string; userId: string }>(refreshTokenStr, CONFIG.JWT_SECRET);
    if (!verified.valid || !verified.payload || !verified.payload.tokenId || !verified.payload.userId) {
      return { success: true, message: 'Session already terminated or invalid' };
    }

    const db = Database.getDb();
    const res = db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE id = ? AND user_id = ? AND revoked = 0').run(
      verified.payload.tokenId,
      verified.payload.userId
    );
    return { success: true, message: res.changes > 0 ? 'Session revoked successfully' : 'Session already revoked' };
  }

  static revokeAllUserTokens(userId: string): void {
    const db = Database.getDb();
    db.prepare('UPDATE refresh_tokens SET revoked = 1 WHERE user_id = ?').run(userId);
  }

  private static generateTokenPair(user: User): { accessToken: string; refreshToken: string } {
    const db = Database.getDb();
    const tokenId = CryptoUtil.generateId();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + CONFIG.REFRESH_TOKEN_TTL_SECONDS * 1000).toISOString();

    const accessToken = CryptoUtil.signJwt(
      {
        sub: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
      },
      CONFIG.JWT_SECRET,
      CONFIG.ACCESS_TOKEN_TTL_SECONDS
    );

    const refreshToken = CryptoUtil.signJwt(
      {
        tokenId,
        userId: user.id,
      },
      CONFIG.JWT_SECRET,
      CONFIG.REFRESH_TOKEN_TTL_SECONDS
    );

    const tokenHash = CryptoUtil.hashPassword(refreshToken);
    db.prepare(`
      INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, revoked, created_at)
      VALUES (?, ?, ?, ?, 0, ?)
    `).run(tokenId, user.id, tokenHash, expiresAt, now.toISOString());

    return { accessToken, refreshToken };
  }
}
