import { describe, expect, mock, test } from 'bun:test';
import type { SSOSession } from '@svadmin/sso';
import { AdminMfaStepUp, createAdminSsoStorage } from './admin-mfa-step-up.js';

function storage() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };
}

function session(accessToken = 'access-aal1') {
  return {
    access_token: accessToken,
    refresh_token: 'refresh-aal1',
    id_token: 'id-token',
    token_type: 'Bearer',
    expires_at: 100,
  };
}

type MfaClient = NonNullable<ConstructorParameters<typeof AdminMfaStepUp>[2]>;

function client(overrides: Partial<MfaClient> = {}) {
  return {
    setSession: mock(async () => ({
      data: { session: { access_token: 'access-aal1', refresh_token: 'refresh-aal1' } },
      error: null,
    })),
    mfa: {
      enroll: mock(async () => ({
        data: {
          id: 'factor-enrollment',
          type: 'totp',
          totp: {
            qr_code: 'data:image/svg+xml;utf-8,%3Csvg%2F%3E',
            secret: 'must-not-reach-the-admin-ui',
            uri: 'otpauth://totp/SupaAuth?secret=must-not-reach-the-admin-ui',
          },
        },
        error: null,
      })),
      listFactors: mock(async () => ({ data: { totp: [{ id: 'factor-1', status: 'verified', friendly_name: 'Admin key' }] }, error: null })),
      challengeAndVerify: mock(async () => ({
        data: { access_token: 'access-aal2', refresh_token: 'refresh-aal2', token_type: 'bearer', expires_at: 200 },
        error: null,
      })),
    },
    ...overrides,
  };
}

function storedSession(backing: ReturnType<typeof storage>): unknown {
  const raw = backing.getItem('actual-provider-key');
  if (raw === null) throw new Error('Expected stored OAuth session');
  return JSON.parse(raw);
}

describe('admin MFA post-exchange step-up', () => {
  test('creates TOTP enrollment from the current SSO session without exposing the secret', async () => {
    const backing = storage();
    const observed = createAdminSsoStorage(backing);
    observed.setItem('actual-provider-key', JSON.stringify(session()));
    const mfaClient = client();
    const stepUp = new AdminMfaStepUp(
      { getSession: mock(async () => session()) },
      observed,
      mfaClient,
    );

    await expect(stepUp.enroll({ friendlyName: 'Admin Console', issuer: 'SupaAuth Admin' })).resolves.toEqual({
      factorId: 'factor-enrollment',
      qrCode: 'data:image/svg+xml;utf-8,%3Csvg%2F%3E',
    });
    expect(mfaClient.mfa.enroll).toHaveBeenCalledWith({
      factorType: 'totp',
      friendlyName: 'Admin Console',
      issuer: 'SupaAuth Admin',
    });
  });

  test('fails closed when enrollment does not return a safe QR data URL', async () => {
    const backing = storage();
    const observed = createAdminSsoStorage(backing);
    observed.setItem('actual-provider-key', JSON.stringify(session()));
    const stepUp = new AdminMfaStepUp(
      { getSession: mock(async () => session()) },
      observed,
      client({
        mfa: {
          ...client().mfa,
          enroll: mock(async () => ({
            data: { id: 'factor-enrollment', type: 'totp', totp: { qr_code: 'https://untrusted.example.test/qr.svg' } },
            error: null,
          })),
        },
      }),
    );

    await expect(stepUp.enroll({ friendlyName: 'Admin Console', issuer: 'SupaAuth Admin' }))
      .rejects.toThrow('未返回安全的 TOTP 二维码');
  });

  test('replaces the observed complete OAuth session atomically after TOTP verification', async () => {
    const backing = storage();
    const observed = createAdminSsoStorage(backing);
    backing.setItem('actual-provider-key', JSON.stringify(session()));
    const provider = {
      getSession: mock(async () => {
        observed.getItem('actual-provider-key');
        return session();
      }),
    };
    const mfaClient = client();
    const stepUp = new AdminMfaStepUp(provider, observed, mfaClient);

    await expect(stepUp.state()).resolves.toEqual({
      factors: [{ id: 'factor-1', label: 'Admin key' }],
    });
    await stepUp.verify('factor-1', '123456');

    expect(mfaClient.mfa.challengeAndVerify).toHaveBeenCalledWith({ factorId: 'factor-1', code: '123456' });
    expect(storedSession(backing)).toEqual({
      access_token: 'access-aal2',
      refresh_token: 'refresh-aal2',
      id_token: 'id-token',
      token_type: 'bearer',
      expires_at: 200,
    });
  });

  test('fails closed when the OAuth session was not written by the provider or has no refresh token', async () => {
    const observed = createAdminSsoStorage(storage());
    const stepUp = new AdminMfaStepUp(
      { getSession: mock(async () => ({ access_token: 'access-aal1', token_type: 'Bearer' })) },
      observed,
      client(),
    );

    await expect(stepUp.state()).rejects.toThrow('缺少刷新凭据');
  });

  test('fails closed when no verified factor exists', async () => {
    const backing = storage();
    const observed = createAdminSsoStorage(backing);
    observed.setItem('actual-provider-key', JSON.stringify(session()));
    const stepUp = new AdminMfaStepUp(
      { getSession: mock(async () => session()) },
      observed,
      client({ mfa: { ...client().mfa, listFactors: mock(async () => ({ data: { totp: [] }, error: null })) } }),
    );

    await expect(stepUp.state()).resolves.toEqual({ factors: [] });
  });

  test('does not write a partial MFA token response', async () => {
    const backing = storage();
    const observed = createAdminSsoStorage(backing);
    observed.setItem('actual-provider-key', JSON.stringify(session()));
    const stepUp = new AdminMfaStepUp(
      { getSession: mock(async () => session()) },
      observed,
      client({ mfa: { ...client().mfa, challengeAndVerify: mock(async () => ({ data: { access_token: 'access-aal2' }, error: null })) } }),
    );

    await expect(stepUp.verify('factor-1', '123456')).rejects.toThrow('未返回可用于管理员 MFA 的升级会话');
    expect(storedSession(backing)).toEqual(session());
  });

  test('does not observe a partial provider session without a refresh token', () => {
    const backing = storage();
    const observed = createAdminSsoStorage(backing);
    observed.setItem('partial-provider-key', JSON.stringify({
      access_token: 'access-aal1',
      token_type: 'Bearer',
    }));

    expect(() => observed.replaceWithMfaSession(
      { access_token: 'access-aal1', refresh_token: 'refresh-aal1' },
      { access_token: 'access-aal2', refresh_token: 'refresh-aal2' },
    )).toThrow('尚未建立');
  });

  test('does not overwrite a session that changes while MFA verification is in flight', async () => {
    const backing = storage();
    const observed = createAdminSsoStorage(backing);
    observed.setItem('actual-provider-key', JSON.stringify(session()));
    const mfaClient = client({
      mfa: {
        ...client().mfa,
        challengeAndVerify: mock(async () => {
          backing.setItem('actual-provider-key', JSON.stringify(session('access-new-login')));
          return {
            data: { access_token: 'access-aal2', refresh_token: 'refresh-aal2' },
            error: null,
          };
        }),
      },
    });
    const stepUp = new AdminMfaStepUp(
      { getSession: mock(async () => session()) },
      observed,
      mfaClient,
    );

    await expect(stepUp.verify('factor-1', '123456')).rejects.toThrow('会话在 MFA 验证期间已变化');
    expect(storedSession(backing)).toEqual(session('access-new-login'));
  });

  test('delegates session upgrade to provider.updateSession when supported by @svadmin/sso', async () => {
    const observed = createAdminSsoStorage(storage());
    const updateSession = mock(async (next: SSOSession): Promise<SSOSession> => next);
    const stepUp = new AdminMfaStepUp(
      {
        getSession: mock(async () => session()),
        updateSession,
      },
      observed,
      client(),
    );

    await stepUp.verify('factor-1', '123456');

    expect(updateSession).toHaveBeenCalledWith(
      {
        access_token: 'access-aal2',
        refresh_token: 'refresh-aal2',
        id_token: 'id-token',
        token_type: 'bearer',
        expires_at: 200,
      },
      {
        expected: {
          access_token: 'access-aal1',
          refresh_token: 'refresh-aal1',
        },
      },
    );
  });
});
