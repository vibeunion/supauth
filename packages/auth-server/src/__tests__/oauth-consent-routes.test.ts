import { strictFetch } from './helpers/strict-fetch.js';
import {
  afterAll,
  beforeEach,
  describe,
  expect,
  it,
  mock,
} from 'bun:test';
import { Elysia, operationTestPlugin } from './http-fixture.js';

const HTTPS = `${'https'}://`;
const recordOAuthConsentDecision = mock(async () => undefined);
const logAudit = mock(async () => undefined);

mock.module('../repositories/consents.js', () => ({
  recordOAuthConsentDecision,
}));
mock.module('../repositories/audit.js', () => ({ logAudit }));

process.env['OAUTH_RUNTIME_URL'] = `${HTTPS}ferriskey.example.test`;
process.env['OAUTH_RUNTIME_INTERNAL_URL'] = `${HTTPS}ferriskey.example.test`;
process.env['SUPAUTH_PUBLIC_URL'] = `${HTTPS}auth.example.test`;

const originalFetch = globalThis.fetch;
const { loadConfig } = await import('../config/index.js');
loadConfig();
const { publicOAuthRoutes } = await import('../routes/sign-in-experience.js');

function oauthRequest(path: string, init?: RequestInit, includeBearer = true) {
  const app = new Elysia().use(operationTestPlugin(publicOAuthRoutes));
  const headers = new Headers(init?.headers);
  if (includeBearer) headers.set('Authorization', 'Bearer user-access-token');
  return app.handle(
    new Request(`${HTTPS}auth.example.test/v1/public/oauth${path}`, {
      ...init,
      headers,
    }),
  );
}

describe('retired GoTrue OAuth consent BFF routes (FerrisKey OIDC 2.1 cutover)', () => {
  beforeEach(() => {
    recordOAuthConsentDecision.mockClear();
    logAudit.mockClear();
  });

  afterAll(() => {
    globalThis.fetch = originalFetch;
  });

  it('requires Bearer authentication and validates consent action before returning 410', async () => {
    const upstream = mock(async () => Response.json({}));
    globalThis.fetch = strictFetch(upstream);

    const missingGetBearer = await oauthRequest('/authorizations/authz-1', undefined, false);
    expect(missingGetBearer.status).toBe(401);
    expect(await missingGetBearer.json()).toEqual({ error: 'missing_bearer_token' });

    const missingPostBearer = await oauthRequest(
      '/authorizations/authz-1/consent',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'approve' }),
      },
      false,
    );
    expect(missingPostBearer.status).toBe(401);
    expect(await missingPostBearer.json()).toEqual({ error: 'missing_bearer_token' });

    const invalidAction = await oauthRequest('/authorizations/authz-1/consent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'other' }),
    });
    expect(invalidAction.status).toBe(400);
    expect(await invalidAction.json()).toEqual({
      error: 'validation_failed',
      message: "action must be 'approve' or 'deny'",
    });
    expect(upstream).not.toHaveBeenCalled();
  });

  it('returns HTTP 410 ferriskey_native_oidc_consent without calling upstream GoTrue or mutating audit tables', async () => {
    const upstream = mock(async () => {
      throw new Error('Must not contact retired GoTrue /oauth/authorizations endpoint');
    });
    globalThis.fetch = strictFetch(upstream);

    const lookup = await oauthRequest('/authorizations/authorization-one');
    expect(lookup.status).toBe(410);
    expect(await lookup.json()).toEqual({
      error: 'ferriskey_native_oidc_consent',
      error_description:
        'GoTrue /oauth/authorizations overlay is retired; initiate standard FerrisKey OIDC 2.1 authorization at /auth/v1/oauth/authorize.',
    });

    for (const action of ['approve', 'deny'] as const) {
      const consent = await oauthRequest('/authorizations/authorization-one/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      expect(consent.status).toBe(410);
      expect(await consent.json()).toEqual({
        error: 'ferriskey_native_oidc_consent',
        error_description:
          'GoTrue /oauth/authorizations overlay is retired; initiate standard FerrisKey OIDC 2.1 authorization at /auth/v1/oauth/authorize.',
      });
    }

    expect(upstream).not.toHaveBeenCalled();
    expect(recordOAuthConsentDecision).not.toHaveBeenCalled();
    expect(logAudit).not.toHaveBeenCalled();
  });
});
