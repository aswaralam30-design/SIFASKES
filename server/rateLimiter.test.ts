import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { LoginRateLimiter } from './rateLimiter';

test('LoginRateLimiter tracks failures separately per username across different IPs and persists in SQLite', () => {
  const db = new DatabaseSync(':memory:');
  const limiter = new LoginRateLimiter({
    maxAttempts: 3,
    windowMs: 60_000,
    blockDurationMs: 120_000,
    db,
  });

  const t0 = 1_000_000;
  assert.equal(limiter.check('192.168.1.10', 'admin.sulsel', t0).allowed, true);

  // Distributed brute-force across 3 different IPs against same username
  assert.equal(limiter.recordFailure('192.168.1.10', 'admin.sulsel', t0 + 100).blocked, false);
  assert.equal(limiter.recordFailure('192.168.1.11', 'admin.sulsel', t0 + 200).blocked, false);
  const third = limiter.recordFailure('192.168.1.12', 'admin.sulsel', t0 + 300);
  assert.equal(third.blocked, true);

  // Even a brand new IP is blocked for the locked username
  const checkNewIp = limiter.check('10.0.0.99', 'admin.sulsel', t0 + 5_000);
  assert.equal(checkNewIp.allowed, false);
  assert.ok(checkNewIp.retryAfterSec > 0);

  // Persists across server restart (new LoginRateLimiter instance reading same SQLite db)
  const restartedLimiter = new LoginRateLimiter({
    maxAttempts: 3,
    windowMs: 60_000,
    blockDurationMs: 120_000,
    db,
  });
  assert.equal(restartedLimiter.check('10.0.0.99', 'admin.sulsel', t0 + 5_500).allowed, false);

  // Other user from clean IP remains unaffected
  assert.equal(restartedLimiter.check('10.0.0.99', 'teknisi1', t0 + 5_500).allowed, true);

  // Reset clears block cleanly
  restartedLimiter.reset('192.168.1.10', 'admin.sulsel');
  assert.equal(restartedLimiter.check('10.0.0.99', 'admin.sulsel', t0 + 6_000).allowed, true);
});

test('LoginRateLimiter tracks failures separately per IP across different usernames', () => {
  const db = new DatabaseSync(':memory:');
  const limiter = new LoginRateLimiter({
    maxAttempts: 3,
    windowMs: 60_000,
    blockDurationMs: 120_000,
    db,
  });

  const t0 = 2_000_000;
  assert.equal(limiter.recordFailure('203.0.113.5', 'user_a', t0 + 10).blocked, false);
  assert.equal(limiter.recordFailure('203.0.113.5', 'user_b', t0 + 20).blocked, false);
  assert.equal(limiter.recordFailure('203.0.113.5', 'user_c', t0 + 30).blocked, true);

  // Same IP is blocked even for a completely new username
  assert.equal(limiter.check('203.0.113.5', 'user_d', t0 + 1_000).allowed, false);
  // Those usernames from another legitimate IP are NOT blocked
  assert.equal(limiter.check('198.51.100.7', 'user_a', t0 + 1_000).allowed, true);
});
