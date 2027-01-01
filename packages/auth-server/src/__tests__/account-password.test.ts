import { strictProperty, strictRecord } from './helpers/strict-values.js';
import { strictFetch } from './helpers/strict-fetch.js';
import { describe, expect, test } from 'bun:test';
import { ApiContractError } from '../utils/api-contract.js';
import {
  changePasswordWithFerrisKey,
  changePasswordWithGoTrue,
  createPublicAccountPasswordRoutes,
} from '../routes/account-password.js';
import { sanitizeAccountCenterConfig } from '../routes/account-self-service.js';
import { GOTRUE_PASSWORD_CHARACTER_POLICIES } from '../utils/password-policy.js';
import { Elysia, operationTestPlugin } from './http-fixture.js';

const HTTPS = `${'https'}://`;
const HTTP = `${'http'}://`;
const AUTH_BASE = `${HTTPS}auth.example.test`;
const LOCAL_ENDPOINT = `${HTTP}localhost/v1/public/account-password/change`;

const permissiveAccountCenterConfig = sanitizeAccountCenterConfig({
  enabled: true,
  value: { security: { password_change: true } },
});

const noCharacterRequirements = {
  password_min_length: 6,
  password_required_characters: GOTRUE_PASSWORD_CHARACTER_POLICIES.none,
};

function passwordChangeRequest(email: string, newPassword = 'NewPass123!', bearer = 'oidc-user-token') {
  return new Request(LOCAL_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
    },
    body: JSON.stringify({
      email,
      new_password: newPassword,
      confirm_password: newPassword,
    }),
  });
}

function responseWithBodyError(error: unknown) {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(error);
      },
    }),
    { status: 200 },
  );
}

function enabledRouteOptions(
  changePassword: NonNullable<
    NonNullable<
      Parameters<typeof createPublicAccountPasswordRoutes>[0]
    >['changePassword']
  >,
) {
  return {
    changePassword,
    getAccountCenterConfig: async () => permissiveAccountCenterConfig,
    getAuthConfig: async () => noCharacterRequirements,
  };
}

describe('account password self-service (FerrisKey OIDC 2.1 + SupaCloud Management API)', () => {
  test('verifies identity via FerrisKey OIDC userinfo and updates password through Management API', async () => {
    const calls: Array<{ url: string; auth: string | null }> = [];
    const updates: Array<{ userId: string; password: string }> = [];
    const fetchImpl = async (url: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      calls.push({ url: String(url), auth: headers.get('Authorization') });
      if (String(url).endsWith('/auth/v1/oauth/userinfo')) {
        return Response.json({
          sub: 'user-1',
          email: 'user@example.test',
        });
      }
      return Response.json({ message: 'not found' }, { status: 404 });
    };

    const result = await changePasswordWithFerrisKey(
      {
        email: 'user@example.test',
        newPassword: 'NewPass123!',
      },
      {
        accessToken: 'oidc-access-token',
        fetchImpl: strictFetch(fetchImpl),
        runtimeBaseUrls: [AUTH_BASE],
        updateUserImpl: async (userId, data) => {
          updates.push({ userId, password: data.password });
          return { id: userId };
        },
        auditImpl: async () => {},
      },
    );

    expect(result).toEqual({ ok: true, userId: 'user-1' });
    expect(calls).toEqual([
      { url: `${AUTH_BASE}/auth/v1/oauth/userinfo`, auth: 'Bearer oidc-access-token' },
    ]);
    expect(updates).toEqual([{ userId: 'user-1', password: 'NewPass123!' }]);
    expect(changePasswordWithGoTrue).toBe(changePasswordWithFerrisKey);
  });

  test('supports direct FerrisKey /realms/{realm} userinfo and /auth/v1/user gateway fallback', async () => {
    const realmBase = `${HTTPS}idp.example.test/realms/project-a`;
    const realmFetch = async (url: string | URL | Request, _init?: RequestInit) => {
      expect(String(url)).toBe(`${realmBase}/protocol/openid-connect/userinfo`);
      return Response.json({ sub: 'user-realm', email: 'user@example.test' });
    };
    const realmResult = await changePasswordWithFerrisKey(
      { email: 'user@example.test', newPassword: 'NewPass123!' },
      {
        accessToken: 'realm-token',
        fetchImpl: strictFetch(realmFetch),
        runtimeBaseUrls: [realmBase],
        updateUserImpl: async () => ({ id: 'user-realm' }),
        auditImpl: async () => {},
      },
    );
    expect(realmResult).toEqual({ ok: true, userId: 'user-realm' });

    const seenFallbackUrls: string[] = [];
    const fallbackFetch = async (url: string | URL | Request, _init?: RequestInit) => {
      seenFallbackUrls.push(String(url));
      if (String(url).endsWith('/oauth/userinfo')) {
        return Response.json({ error: 'not_found' }, { status: 404 });
      }
      return Response.json({ id: 'user-gw', email: 'user@example.test' });
    };
    const fallbackResult = await changePasswordWithFerrisKey(
      { email: 'user@example.test', newPassword: 'NewPass123!' },
      {
        accessToken: 'gateway-token',
        fetchImpl: strictFetch(fallbackFetch),
        runtimeBaseUrls: [AUTH_BASE],
        updateUserImpl: async () => ({ id: 'user-gw' }),
        auditImpl: async () => {},
      },
    );
    expect(fallbackResult).toEqual({ ok: true, userId: 'user-gw' });
    expect(seenFallbackUrls).toEqual([
      `${AUTH_BASE}/auth/v1/oauth/userinfo`,
      `${AUTH_BASE}/auth/v1/user`,
    ]);
  });

  test('requires an active FerrisKey OIDC Bearer token and rejects email mismatches', async () => {
    const missingToken = await changePasswordWithFerrisKey(
      { email: 'user@example.test', newPassword: 'NewPass123!' },
      { runtimeBaseUrls: [AUTH_BASE] },
    );
    expect(missingToken).toMatchObject({
      ok: false,
      status: 401,
      code: 'oidc_bearer_required',
    });

    let updated = false;
    const mismatch = await changePasswordWithFerrisKey(
      { email: 'other@example.test', newPassword: 'NewPass123!' },
      {
        accessToken: 'valid-token',
        fetchImpl: strictFetch(async () =>
          Response.json({ sub: 'user-1', email: 'owner@example.test' }),
        ),
        runtimeBaseUrls: [AUTH_BASE],
        updateUserImpl: async () => {
          updated = true;
        },
      },
    );
    expect(mismatch).toMatchObject({
      ok: false,
      status: 403,
      code: 'account_email_mismatch',
    });
    expect(updated).toBe(false);
  });

  test('does not misclassify or swallow an audit failure after Management API updates the password', async () => {
    await expect(
      changePasswordWithFerrisKey(
        {
          email: 'user@example.test',
          newPassword: 'NewPass123!',
        },
        {
          accessToken: 'oidc-token',
          fetchImpl: strictFetch(async () =>
            Response.json({ sub: 'user-1', email: 'user@example.test' }),
          ),
          runtimeBaseUrls: [AUTH_BASE],
          updateUserImpl: async () => ({ id: 'user-1' }),
          auditImpl: async () => {
            throw new Error('audit unavailable');
          },
        },
      ),
    ).rejects.toThrow('audit unavailable');
  });

  test('public route validates input, forwards Bearer token, and returns a stable success response', async () => {
    const app = new Elysia().use(
      operationTestPlugin(
        createPublicAccountPasswordRoutes(
          enabledRouteOptions(async (input, context) => {
            expect(input).toEqual({
              email: 'user@example.test',
              newPassword: 'NewPass123!',
            });
            expect(context?.accessToken).toBe('bearer-session-1');
            return { ok: true, userId: 'user-1' };
          }),
        ),
      ),
    );

    const response = await app.handle(
      new Request(LOCAL_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer bearer-session-1',
        },
        body: JSON.stringify({
          email: ' USER@example.test ',
          new_password: 'NewPass123!',
          confirm_password: 'NewPass123!',
        }),
      }),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      status: 'password_changed',
    });
  });

  test('public route rejects mismatched password confirmation', async () => {
    const app = new Elysia().use(
      operationTestPlugin(
        createPublicAccountPasswordRoutes(
          enabledRouteOptions(async () => ({ ok: true })),
        ),
      ),
    );

    const response = await app.handle(
      new Request(LOCAL_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: 'user@example.test',
          new_password: 'NewPass123!',
          confirm_password: 'Mismatch123!',
        }),
      }),
    );
    const body = strictRecord(await response.json());

    expect(response.status).toBe(400);
    expect(body['success']).toBe(false);
    expect(strictProperty(body, 'error', 'code')).toBe('password_mismatch');
  });

  test('requires both account center and password change feature gates before runtime access', async () => {
    for (const [email, accountCenterConfig] of [
      [
        'center-disabled@example.test',
        sanitizeAccountCenterConfig({ enabled: false }),
      ],
      [
        'password-disabled@example.test',
        sanitizeAccountCenterConfig({
          enabled: true,
          value: { security: { password_change: false } },
        }),
      ],
    ] as const) {
      let authConfigReads = 0;
      let passwordChanges = 0;
      const app = new Elysia().use(
        operationTestPlugin(
          createPublicAccountPasswordRoutes({
            getAccountCenterConfig: async () => accountCenterConfig,
            getAuthConfig: async () => {
              authConfigReads += 1;
              return noCharacterRequirements;
            },
            changePassword: async () => {
              passwordChanges += 1;
              return { ok: true };
            },
          }),
        ),
      );

      const response = await app.handle(passwordChangeRequest(email));

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({
        success: false,
        error: {
          code: 'password_change_disabled',
          message: 'Password change is disabled for this account center.',
        },
      });
      expect(authConfigReads).toBe(0);
      expect(passwordChanges).toBe(0);
    }
  });

  test('returns a stable 503 when account center configuration cannot be read', async () => {
    let authConfigReads = 0;
    let passwordChanges = 0;
    const app = new Elysia().use(
      operationTestPlugin(
        createPublicAccountPasswordRoutes({
          getAccountCenterConfig: async () => {
            throw new Error('db.internal:5432 connection failed');
          },
          getAuthConfig: async () => {
            authConfigReads += 1;
            return noCharacterRequirements;
          },
          changePassword: async () => {
            passwordChanges += 1;
            return { ok: true };
          },
        }),
      ),
    );

    const response = await app.handle(
      passwordChangeRequest('config-failure@example.test'),
    );
    const body = strictRecord(await response.json());

    expect(response.status).toBe(503);
    expect(body).toEqual({
      success: false,
      error: {
        code: 'account_center_unavailable',
        message: 'Account center configuration is temporarily unavailable.',
      },
    });
    expect(JSON.stringify(body)).not.toContain('db.internal');
    expect(authConfigReads).toBe(0);
    expect(passwordChanges).toBe(0);
  });

  test('keeps the documented enabled defaults when the account center row is missing', async () => {
    let accountCenterReads = 0;
    let authConfigReads = 0;
    let passwordChanges = 0;
    const app = new Elysia().use(
      operationTestPlugin(
        createPublicAccountPasswordRoutes({
          getAccountCenterConfig: async () => {
            accountCenterReads += 1;
            return sanitizeAccountCenterConfig({});
          },
          getAuthConfig: async () => {
            authConfigReads += 1;
            return noCharacterRequirements;
          },
          changePassword: async () => {
            passwordChanges += 1;
            return { ok: true };
          },
        }),
      ),
    );

    const response = await app.handle(
      passwordChangeRequest('missing-row@example.test'),
    );

    expect(response.status).toBe(200);
    expect(accountCenterReads).toBe(1);
    expect(authConfigReads).toBe(1);
    expect(passwordChanges).toBe(1);
  });

  test('enforces the authoritative password policy before OIDC verification or update', async () => {
    const cases = [
      {
        email: 'min-length@example.test',
        authConfig: {
          password_min_length: 12,
          password_required_characters: GOTRUE_PASSWORD_CHARACTER_POLICIES.none,
        },
        password: 'Short1!',
        code: 'password_too_short',
      },
      {
        email: 'standard@example.test',
        authConfig: {
          password_min_length: 12,
          password_required_characters:
            GOTRUE_PASSWORD_CHARACTER_POLICIES.standard,
        },
        password: 'lowercase1234',
        code: 'password_requires_uppercase',
      },
      {
        email: 'strong@example.test',
        authConfig: {
          password_min_length: 12,
          password_required_characters:
            GOTRUE_PASSWORD_CHARACTER_POLICIES.strong,
        },
        password: 'NoSymbols123A',
        code: 'password_requires_symbol',
      },
    ];

    for (const policyCase of cases) {
      let passwordChanges = 0;
      const app = new Elysia().use(
        operationTestPlugin(
          createPublicAccountPasswordRoutes({
            getAccountCenterConfig: async () => permissiveAccountCenterConfig,
            getAuthConfig: async () => policyCase.authConfig,
            changePassword: async () => {
              passwordChanges += 1;
              return { ok: true };
            },
          }),
        ),
      );

      const response = await app.handle(
        passwordChangeRequest(policyCase.email, policyCase.password),
      );
      const body = strictRecord(await response.json());

      expect(response.status).toBe(400);
      expect(strictProperty(body['error'], 'code')).toBe(policyCase.code);
      expect(passwordChanges).toBe(0);
    }
  });

  test('fails closed when upstream returns an invalid password policy', async () => {
    let passwordChanges = 0;
    const app = new Elysia().use(
      operationTestPlugin(
        createPublicAccountPasswordRoutes({
          getAccountCenterConfig: async () => permissiveAccountCenterConfig,
          getAuthConfig: async () => ({
            password_min_length: 12,
            password_required_characters: 'custom-unrepresentable-policy',
          }),
          changePassword: async () => {
            passwordChanges += 1;
            return { ok: true };
          },
        }),
      ),
    );

    const response = await app.handle(
      passwordChangeRequest('invalid-policy@example.test', 'ValidPass12!'),
    );

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      success: false,
      error: {
        code: 'password_policy_unavailable',
        message: 'Password policy is temporarily unavailable.',
      },
    });
    expect(passwordChanges).toBe(0);
  });

  test('classifies OIDC userinfo and Management API failures without exposing upstream details', async () => {
    for (const failureCase of [
      { status: 401, expectedStatus: 401, code: 'invalid_token' },
      { status: 403, expectedStatus: 403, code: 'upstream_forbidden' },
      { status: 429, expectedStatus: 429, code: 'upstream_rate_limited' },
      { status: 500, expectedStatus: 502, code: 'runtime_unavailable' },
    ]) {
      const result = await changePasswordWithFerrisKey(
        { email: 'matrix@example.test', newPassword: 'NewPass123!' },
        {
          accessToken: 'oidc-token',
          fetchImpl: strictFetch(async () =>
            Response.json(
              { message: 'private detail at auth.internal secret' },
              { status: failureCase.status },
            ),
          ),
          runtimeBaseUrls: [AUTH_BASE],
        },
      );
      expect(result).toMatchObject({
        ok: false,
        status: failureCase.expectedStatus,
        code: failureCase.code,
      });
      expect(JSON.stringify(result)).not.toContain('auth.internal');
      expect(JSON.stringify(result)).not.toContain('secret');
    }

    for (const mgmtCase of [
      {
        err: new ApiContractError(422, 'weak_password', 'Password is too weak'),
        status: 400,
        code: 'weak_password',
      },
      {
        err: new ApiContractError(404, 'not_found', 'private auth.internal detail'),
        status: 404,
        code: 'upstream_not_found',
      },
      {
        err: new DOMException('auth.internal timed out', 'TimeoutError'),
        status: 504,
        code: 'runtime_timeout',
      },
      {
        err: new TypeError('getaddrinfo ENOTFOUND auth.internal?token=secret'),
        status: 502,
        code: 'runtime_unavailable',
      },
    ]) {
      const result = await changePasswordWithFerrisKey(
        { email: 'mgmt@example.test', newPassword: 'NewPass123!' },
        {
          accessToken: 'oidc-token',
          fetchImpl: strictFetch(async () =>
            Response.json({ sub: 'user-1', email: 'mgmt@example.test' }),
          ),
          runtimeBaseUrls: [AUTH_BASE],
          updateUserImpl: async () => {
            throw mgmtCase.err;
          },
        },
      );
      expect(result).toMatchObject({
        ok: false,
        status: mgmtCase.status,
        code: mgmtCase.code,
      });
      expect(JSON.stringify(result)).not.toContain('auth.internal');
      expect(JSON.stringify(result)).not.toContain('secret');
    }
  });

  test('classifies userinfo response-body timeouts and mixed candidate failures safely', async () => {
    const bodyTimeout = await changePasswordWithFerrisKey(
      { email: 'timeout@example.test', newPassword: 'NewPass123!' },
      {
        accessToken: 'oidc-token',
        fetchImpl: strictFetch(async () =>
          responseWithBodyError(new DOMException('private detail', 'TimeoutError')),
        ),
        runtimeBaseUrls: [AUTH_BASE],
      },
    );
    expect(bodyTimeout).toMatchObject({
      ok: false,
      status: 504,
      code: 'runtime_timeout',
    });

    let calls = 0;
    const mixed = await changePasswordWithFerrisKey(
      { email: 'mixed@example.test', newPassword: 'NewPass123!' },
      {
        accessToken: 'oidc-token',
        fetchImpl: strictFetch(async () => {
          calls += 1;
          if (calls === 1) throw new DOMException('private timeout detail', 'TimeoutError');
          throw new TypeError('private DNS detail');
        }),
        runtimeBaseUrls: [`${HTTPS}first.example.test`, `${HTTPS}second.example.test`],
      },
    );
    expect(mixed).toMatchObject({
      ok: false,
      status: 504,
      code: 'runtime_timeout',
    });
    expect(JSON.stringify(mixed)).not.toContain('private');
  });
});
