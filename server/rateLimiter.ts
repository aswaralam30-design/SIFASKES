import type { DatabaseSync } from 'node:sqlite';
import { getDb } from './db';

export interface RateLimitEntry {
  failures: number[];
  blockedUntil: number;
}

export class LoginRateLimiter {
  private readonly dbProvider: () => DatabaseSync;
  private readonly maxAttempts: number;
  private readonly windowMs: number;
  private readonly blockDurationMs: number;
  private tableInitialized = false;

  constructor(options?: {
    maxAttempts?: number;
    windowMs?: number;
    blockDurationMs?: number;
    db?: DatabaseSync;
    dbProvider?: () => DatabaseSync;
  }) {
    this.maxAttempts = options?.maxAttempts ?? 7;
    this.windowMs = options?.windowMs ?? 15 * 60 * 1000;
    this.blockDurationMs = options?.blockDurationMs ?? 15 * 60 * 1000;
    this.dbProvider = options?.dbProvider ?? (options?.db ? () => options.db! : () => getDb());
  }

  private getDb(): DatabaseSync {
    const db = this.dbProvider();
    if (!this.tableInitialized) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS login_rate_limits (
          rate_key TEXT PRIMARY KEY,
          failures_json TEXT NOT NULL DEFAULT '[]',
          blocked_until INTEGER NOT NULL DEFAULT 0,
          updated_at INTEGER NOT NULL DEFAULT 0
        );
      `);
      this.tableInitialized = true;
    }
    return db;
  }

  private getKeys(ip: string | undefined, username: string): { ipKey: string; userKey: string } {
    const normIp = (ip || 'unknown').trim().toLowerCase() || 'unknown';
    const normUser = username.trim().toLowerCase() || 'unknown';
    return {
      ipKey: `ip:${normIp}`,
      userKey: `user:${normUser}`,
    };
  }

  private readEntry(db: DatabaseSync, key: string, now: number): RateLimitEntry | null {
    const row = db
      .prepare('SELECT failures_json, blocked_until FROM login_rate_limits WHERE rate_key = ?')
      .get(key) as { failures_json: string; blocked_until: number } | undefined;
    if (!row) return null;

    let parsed: number[] = [];
    try {
      const raw = JSON.parse(row.failures_json);
      if (Array.isArray(raw)) {
        parsed = raw.filter((v) => typeof v === 'number' && now - v < this.windowMs);
      }
    } catch {
      parsed = [];
    }

    const blockedUntil = Number(row.blocked_until || 0);
    if (blockedUntil <= now && parsed.length === 0) {
      db.prepare('DELETE FROM login_rate_limits WHERE rate_key = ?').run(key);
      return null;
    }

    return { failures: parsed, blockedUntil };
  }

  check(
    ip: string | undefined,
    username: string,
    now = Date.now()
  ): { allowed: boolean; retryAfterSec: number } {
    const db = this.getDb();
    const { ipKey, userKey } = this.getKeys(ip, username);
    const ipEntry = this.readEntry(db, ipKey, now);
    const userEntry = this.readEntry(db, userKey, now);

    const maxBlockedUntil = Math.max(
      ipEntry?.blockedUntil ?? 0,
      userEntry?.blockedUntil ?? 0
    );

    if (maxBlockedUntil > now) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((maxBlockedUntil - now) / 1000)),
      };
    }

    return { allowed: true, retryAfterSec: 0 };
  }

  private incrementKey(
    db: DatabaseSync,
    key: string,
    now: number
  ): { blocked: boolean; remainingAttempts: number } {
    const existing = this.readEntry(db, key, now) ?? { failures: [], blockedUntil: 0 };
    const recent = existing.failures.filter((ts) => now - ts < this.windowMs);
    recent.push(now);

    const blocked = recent.length >= this.maxAttempts;
    const blockedUntil = blocked ? now + this.blockDurationMs : 0;

    db.prepare(
      `INSERT INTO login_rate_limits (rate_key, failures_json, blocked_until, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(rate_key) DO UPDATE SET
         failures_json = excluded.failures_json,
         blocked_until = excluded.blocked_until,
         updated_at = excluded.updated_at`
    ).run(key, JSON.stringify(recent), blockedUntil, now);

    return {
      blocked,
      remainingAttempts: blocked ? 0 : Math.max(0, this.maxAttempts - recent.length),
    };
  }

  recordFailure(
    ip: string | undefined,
    username: string,
    now = Date.now()
  ): { blocked: boolean; remainingAttempts: number } {
    const db = this.getDb();
    const { ipKey, userKey } = this.getKeys(ip, username);

    db.exec('BEGIN IMMEDIATE;');
    try {
      const ipRes = this.incrementKey(db, ipKey, now);
      const userRes = this.incrementKey(db, userKey, now);
      db.exec('COMMIT;');
      return {
        blocked: ipRes.blocked || userRes.blocked,
        remainingAttempts: Math.min(ipRes.remainingAttempts, userRes.remainingAttempts),
      };
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore rollback error
      }
      throw err;
    }
  }

  reset(ip: string | undefined, username: string): void {
    const db = this.getDb();
    const { ipKey, userKey } = this.getKeys(ip, username);
    db.prepare('DELETE FROM login_rate_limits WHERE rate_key IN (?, ?)').run(ipKey, userKey);
  }
}

export const loginRateLimiter = new LoginRateLimiter();
