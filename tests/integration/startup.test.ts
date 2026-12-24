import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as health } from '@/app/api/health/route';
import { createPgPool } from '@/lib/context';
import { setLogSink } from '@/lib/security/log';

const g = globalThis as unknown as { __policytwin_ctx?: unknown };
// Port 1 is never a PostgreSQL server: the connection is refused immediately.
const UNREACHABLE = 'postgres://user:s3cret-pw@127.0.0.1:1/policytwin_test';

afterEach(() => {
  g.__policytwin_ctx = undefined;
  vi.unstubAllEnvs();
});

describe('database outages', () => {
  it('health answers 503 (not a generic 500) when the database is unreachable at startup, without leaking details', async () => {
    g.__policytwin_ctx = undefined;
    vi.stubEnv('DATABASE_URL', UNREACHABLE);
    const res = await health();
    expect(res.status).toBe(503);
    const body = await res.text();
    expect(JSON.parse(body)).toMatchObject({ ok: false, status: 'unavailable', checks: { startup: 'failed' } });
    expect(body).not.toMatch(/ECONNREFUSED|s3cret-pw|127\.0\.0\.1/);
  });

  it('an idle connection dropped by the server is logged, and does not become an uncaught "error" event', async () => {
    const lines: string[] = [];
    const restore = setLogSink((l) => lines.push(l));
    const pool = await createPgPool(UNREACHABLE, {});
    try {
      // What node-postgres emits when PostgreSQL restarts or closes an idle connection.
      expect(() => pool.emit('error', new Error('terminating connection due to administrator command'))).not.toThrow();
      expect(lines.join('\n')).toContain('idle database connection error');
    } finally {
      restore();
      await pool.end();
    }
  });
});
