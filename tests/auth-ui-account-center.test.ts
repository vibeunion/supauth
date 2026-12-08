import { describe, expect, test } from 'bun:test';
import {
  AccountCenterClientError,
  createAccountCenterClient,
  resolveAccountCenterCapabilities,
} from '../packages/sdks/auth-ui/src/index.js';

describe('Embedded Account Center SDK', () => {
  test('resolves public account center feature flags safely', () => {
    const caps = resolveAccountCenterCapabilities({
      config: {
        profile: { edit_mode: 'editable' },
        security: { mfa: true, email_change: true, phone_change: false, password_change: true },
        grants: { enabled: true },
        identities: { enabled: false },
        delete_account: { enabled: true },
      },
      capabilities: {
        provider_linking: { supported_providers: ['google', 'github'] },
      },
    });
    expect(caps).toEqual({
      profileEditable: true,
      emailChangeEnabled: true,
      phoneChangeEnabled: false,
      passwordChangeEnabled: true,
      mfaEnabled: true,
      grantsEnabled: true,
      identitiesEnabled: false,
      deleteAccountEnabled: true,
      supportedProviders: ['google', 'github'],
    });
  });

  test('injects bearer token and maps errors from /v1/public/account endpoints', async () => {
    const requests: Array<{ url: string; method: string; auth?: string; body?: string }> = [];
    const client = createAccountCenterClient({
      baseUrl: 'https://auth.example.com/',
      getAccessToken: () => 'user-jwt',
      fetch: (async (input, init) => {
        const headers = new Headers(init?.headers);
        const auth = headers.get('authorization');
        requests.push({
          url: String(input),
          method: init?.method || 'GET',
          ...(auth ? { auth } : {}),
          ...(typeof init?.body === 'string' ? { body: init.body } : {}),
        });
        if (String(input).endsWith('/profile')) {
          return new Response(JSON.stringify({ success: true, user: { id: 'u-1' } }), { status: 200 });
        }
        return new Response(JSON.stringify({ error: { code: 'mfa_disabled', message: 'Disabled' } }), { status: 403 });
      }) as typeof fetch,
    });

    const updated = await client.updateProfile({ name: 'Alice' });
    expect(updated['success']).toBe(true);
    expect(requests[0]?.url).toBe('https://auth.example.com/v1/public/account/profile');
    expect(requests[0]?.auth).toBe('Bearer user-jwt');

    await expect(client.listMfaFactors()).rejects.toThrow(AccountCenterClientError);
  });
});
