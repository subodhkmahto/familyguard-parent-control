// Authentication & RBAC Service
import { Database } from '../database.ts';
import { CryptoUtil } from '../crypto.ts';
import { CONFIG } from '../config.ts';
import type { User, UserRole } from '../types.ts';

export class AuthService {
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
