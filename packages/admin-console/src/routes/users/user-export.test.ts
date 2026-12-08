import { describe, expect, test } from 'bun:test';
import { buildUsersCsv, buildUsersJson } from './user-export.js';
import type { UserView } from '#lib/management-view-types.js';

describe('user bulk export helpers', () => {
  test('neutralizes CSV formula prefixes and excludes sensitive credentials', () => {
    const sampleUsers: UserView[] = [
      {
        id: 'u-1',
        aud: 'authenticated',
        email: 'alice@example.test',
        phone: '+8613800138000',
        user_metadata: { name: '=HYPERLINK("http://evil.test","click")' },
        app_metadata: { role: 'admin' },
        factors: [{ id: 'f-1', factor_type: 'totp', status: 'verified' }],
        created_at: '2026-12-01T00:00:00Z',
        last_sign_in_at: '2026-12-08T00:00:00Z',
        banned_until: '2099-01-01T00:00:00Z',
      },
    ];

    const csv = buildUsersCsv(sampleUsers);
    expect(csv).toContain(`"'=HYPERLINK(""http://evil.test"",""click"")"`);
    expect(csv).toContain(',suspended,');

    const parsedJson = JSON.parse(buildUsersJson(sampleUsers)) as Array<Record<string, unknown>>;
    expect(parsedJson[0]?.['id']).toBe('u-1');
    expect(parsedJson[0]?.['mfa_factors_count']).toBe(1);
    expect(parsedJson[0]?.['app_metadata']).toBeUndefined();
  });
});
