import { afterEach, beforeEach, describe, expect, it, spyOn } from 'bun:test';
import { loadConfig } from '../config/index.js';
import { Elysia, operationTestPlugin } from './http-fixture.js';

const HTTPS = `${'https'}://`;
const RUNTIME_INVALID = `${HTTPS}runtime.invalid`;
const AUTH_INVALID = `${HTTPS}auth.invalid`;
const INTERNAL_INVALID = `${HTTPS}internal.invalid`;
const PUBLIC_INVALID = `${HTTPS}public.invalid`;

process.env['OAUTH_RUNTIME_URL'] = RUNTIME_INVALID;
process.env['OAUTH_RUNTIME_INTERNAL_URL'] = RUNTIME_INVALID;
process.env['SUPAUTH_PUBLIC_URL'] = AUTH_INVALID;
const config = loadConfig();
const { changePasswordWithFerrisKey } =
  await import('../routes/account-password.js');
const {
  publicOAuthRoutes,
  resolvePublicSignInExperience,
  getAuthConfigRuntimeConsistency,
} = await import('../routes/sign-in-experience.js');
const { getSupaCloudAdapter } = await import('../supacloud/adapter.js');

const originalFetch = globalThis.fetch;
const input = {
  email: 'strict@example.test',
  newPassword: 'synthetic-new-fixture',
};
const verifiedUserInfo = {
  sub: 'strict-user',
  email: 'strict@example.test',
};

beforeEach(() => {
  config.oauthRuntimeUrl = RUNTIME_INVALID;
  config.oauthRuntimeInternalUrl = RUNTIME_INVALID;
  config.publicBaseUrl = AUTH_INVALID;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function oauthRequest(consent = false): Promise<Response> {
  return new Elysia().use(operationTestPlugin(publicOAuthRoutes)).handle(
    new Request(
      `${AUTH_INVALID}/v1/public/oauth/authorizations/strict-authorization${consent ? '/consent' : ''}`,
      {
        method: consent ? 'POST' : 'GET',
        headers: {
          Authorization: 'Bearer synthetic-user-fixture',
          'Content-Type': 'application/json',
        },
        ...(consent ? { body: JSON.stringify({ action: 'approve' }) } : {}),
      },
    ),
  );
}

function malformedResponses(): Array<() => Response> {
  return [
    () => Response.json(null),
    () => Response.json([]),
    () => Response.json(42),
    () =>
      new Response('{', { headers: { 'Content-Type': 'application/json' } }),
  ];
}

describe('actual upstream reader compatibility', () => {
  it('reports missing sign-in experience explicitly instead of asserting away null', async () => {
    await expect(
      resolvePublicSignInExperience(undefined, {
        getExperience: async () => null,
        getConnectors: async () => [],
        getAuthConfig: async () => ({
          password_min_length: 8,
          password_required_characters: '',
        }),
      }),
    ).rejects.toMatchObject({
      status: 503,
      code: 'sign_in_experience_unavailable',
    });
  });

  it('rejects malformed OIDC userinfo payloads before password mutation or audit', async () => {
    for (const response of malformedResponses()) {
      let calls = 0;
      let updated = false;
      let audited = false;
      const fetchImpl = Object.assign(
        async () => {
          calls++;
          return response();
        },
        { preconnect() {} },
      );
      const result = await changePasswordWithFerrisKey(input, {
        accessToken: 'synthetic-oidc-bearer',
        fetchImpl,
        runtimeBaseUrls: [RUNTIME_INVALID],
        updateUserImpl: async () => {
          updated = true;
        },
        auditImpl: async () => {
          audited = true;
        },
      });
      expect(result).toMatchObject({
        ok: false,
        status: 502,
        code: 'invalid_upstream_response',
      });
      expect(calls).toBe(1);
      expect(updated).toBe(false);
      expect(audited).toBe(false);
    }
  });

  it('fails over across runtime candidates for OIDC userinfo verification before updating password once', async () => {
    const requests: string[] = [];
    let updates = 0;
    let audited = false;
    const fetchImpl = Object.assign(
      async (target: string | URL | Request) => {
        const url = target instanceof Request ? target.url : String(target);
        requests.push(url);
        if (url.startsWith(`${INTERNAL_INVALID}/`)) {
          throw new TypeError('Unavailable');
        }
        return Response.json(verifiedUserInfo);
      },
      { preconnect() {} },
    );
    const result = await changePasswordWithFerrisKey(input, {
      accessToken: 'synthetic-oidc-bearer',
      fetchImpl,
      runtimeBaseUrls: [INTERNAL_INVALID, PUBLIC_INVALID],
      updateUserImpl: async () => {
        updates += 1;
        return { id: 'strict-user' };
      },
      auditImpl: async () => {
        audited = true;
      },
    });
    expect(result).toMatchObject({ ok: true, userId: 'strict-user' });
    expect(requests).toEqual([
      `${INTERNAL_INVALID}/auth/v1/oauth/userinfo`,
      `${PUBLIC_INVALID}/auth/v1/oauth/userinfo`,
    ]);
    expect(updates).toBe(1);
    expect(audited).toBe(true);
  });

  it('preserves HTTP failure classification for non-JSON OIDC userinfo error pages', async () => {
    const fetchImpl = Object.assign(
      async () => new Response('private detail', { status: 403 }),
      { preconnect() {} },
    );
    const result = await changePasswordWithFerrisKey(input, {
      accessToken: 'synthetic-oidc-bearer',
      fetchImpl,
      runtimeBaseUrls: [RUNTIME_INVALID],
      auditImpl: async () => {
        throw new Error('Unexpected audit');
      },
    });
    expect(result).toMatchObject({
      ok: false,
      status: 403,
      code: 'upstream_forbidden',
    });
    expect(JSON.stringify(result)).not.toContain('private detail');
  });

  it('returns HTTP 410 on retired GoTrue OAuth lookup and consent routes without contacting upstream', async () => {
    for (const consent of [false, true]) {
      let calls = 0;
      globalThis.fetch = Object.assign(
        async () => {
          calls++;
          return Response.json({});
        },
        { preconnect() {} },
      );
      const result = await oauthRequest(consent);
      expect(result.status).toBe(410);
      expect(await result.json()).toMatchObject({
        error: 'ferriskey_native_oidc_consent',
      });
      expect(calls).toBe(0);
    }
  });

  it('validates actual runtime settings receipts and preserves valid missing-field defaults', async () => {
    const authConfig = spyOn(
      getSupaCloudAdapter(),
      'getAuthConfig',
    ).mockResolvedValue({ enable_signup: false });
    try {
      for (const response of [
        ...malformedResponses(),
        () => Response.json({ disable_signup: 'false' }),
        () => Response.json({ disable_signup: null }),
      ]) {
        let calls = 0;
        const fetchImpl = Object.assign(
          async () => {
            calls++;
            return response();
          },
          { preconnect() {} },
        );
        await expect(
          getAuthConfigRuntimeConsistency(fetchImpl),
        ).rejects.toMatchObject({
          status: 502,
          code: 'invalid_upstream_response',
        });
        expect(calls).toBe(1);
      }
      for (const [value, enabled] of [
        [{}, true],
        [{ disable_signup: false }, true],
        [{ disable_signup: true }, false],
      ] as const) {
        const fetchImpl = Object.assign(async () => Response.json(value), {
          preconnect() {},
        });
        expect(await getAuthConfigRuntimeConsistency(fetchImpl)).toMatchObject({
          runtime: { signups_enabled: enabled },
          consistent: !enabled,
        });
      }
    } finally {
      authConfig.mockRestore();
    }
  });

  it('allows empty successful settings GET to fall back but rejects JSON null without fallback', async () => {
    const authConfig = spyOn(
      getSupaCloudAdapter(),
      'getAuthConfig',
    ).mockResolvedValue({ enable_signup: false });
    try {
      let calls = 0;
      const fetchImpl = Object.assign(
        async () => {
          calls++;
          return calls === 1
            ? new Response(null, { status: 204 })
            : Response.json({ disable_signup: true });
        },
        { preconnect() {} },
      );
      expect(await getAuthConfigRuntimeConsistency(fetchImpl)).toMatchObject({
        consistent: true,
      });
      expect(calls).toBe(2);

      calls = 0;
      const nullFetch = Object.assign(
        async () => {
          calls++;
          return Response.json(null);
        },
        { preconnect() {} },
      );
      await expect(
        getAuthConfigRuntimeConsistency(nullFetch),
      ).rejects.toMatchObject({
        status: 502,
        code: 'invalid_upstream_response',
      });
      expect(calls).toBe(1);
    } finally {
      authConfig.mockRestore();
    }
  });
});
