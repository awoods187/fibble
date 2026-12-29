import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from '@/app/api/health/route';
import { handleHealth, hourOf } from '@/lib/health-service';
import { brokenSource } from './helpers';

describe('GET /api/health', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is 200 while the site can read its days, even with none for today', async () => {
    const res = await GET();
    expect([res.status, await res.json()]).toEqual([200, { ok: true }]);
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it("is 503 when the database fails, and never shows or logs the error's text", async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const res = await handleHealth(() => brokenSource().previousDate('2026-11-24'));
    expect([res.status, await res.json()]).toEqual([503, { ok: false }]);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(log.mock.calls).toEqual([['Health check failed (TypeError)']]);
  });

  it('asks the database again when the hour changes', () => {
    expect(hourOf(new Date('2026-12-29T01:59:59Z'))).toBe('2026-12-29T01');
    expect(hourOf(new Date('2026-12-29T02:00:00Z'))).toBe('2026-12-29T02');
  });
});
