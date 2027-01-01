import type { SSOAuthProvider, SSOSession, TokenStorage } from '@svadmin/sso';
import { isUnknownRecord } from './unknown-value.js';

const SESSION_STORAGE_PREFIX = 'supaoauth.admin.sso.';

export interface AdminMfaFactor {
  id: string;
  label: string;
}

export interface AdminMfaStepUpState {
  factors: AdminMfaFactor[];
}

export interface AdminTotpEnrollment {
  factorId: string;
  qrCode: string;
}

type RefreshableSsoSession = SSOSession & { refresh_token: string };
type ExpectedSsoSession = Pick<RefreshableSsoSession, 'access_token' | 'refresh_token'>;

export interface AdminMfaSessionProvider extends Pick<SSOAuthProvider, 'getSession'> {
  updateSession?: (
    next: SSOSession,
    options?: { expected?: ExpectedSsoSession; broadcast?: boolean },
  ) => Promise<SSOSession>;
}

interface GoTrueMfaSession {
  access_token?: unknown;
  refresh_token?: unknown;
  token_type?: unknown;
  expires_at?: unknown;
  expires_in?: unknown;
}

interface GoTrueMfaClient {
  setSession(input: { access_token: string; refresh_token: string }): Promise<{
    data: { session: GoTrueMfaSession | null };
    error: Error | null;
  }>;
  mfa: {
    enroll(input: { factorType: 'totp'; friendlyName: string; issuer: string }): Promise<{
      data: { id?: unknown; type?: unknown; totp?: { qr_code?: unknown } } | null;
      error: Error | null;
    }>;
    listFactors(): Promise<{
      data: { totp?: Array<{ id?: string; status?: string; friendly_name?: string | null }> } | null;
      error: Error | null;
    }>;
    challengeAndVerify(input: { factorId: string; code: string }): Promise<{
      data: GoTrueMfaSession | null;
      error: Error | null;
    }>;
  };
}

type SessionStorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function adminAuthErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function validRefreshableSsoSession(value: unknown): value is RefreshableSsoSession {
  if (!isUnknownRecord(value)) return false;
  const session = value;
  return typeof session["access_token"] === 'string'
    && session["access_token"].length > 0
    && typeof session["refresh_token"] === 'string'
    && session["refresh_token"].length > 0
    && typeof session["token_type"] === 'string'
    && session["token_type"].length > 0
    && (session["id_token"] === undefined || typeof session["id_token"] === 'string')
    && (session["expires_at"] === undefined || (typeof session["expires_at"] === 'number' && Number.isFinite(session["expires_at"])));
}

function parseRefreshableSsoSession(raw: string | null): RefreshableSsoSession | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return validRefreshableSsoSession(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function expiresAt(session: GoTrueMfaSession): number | undefined {
  if (typeof session.expires_at === 'number' && Number.isFinite(session.expires_at)) return session.expires_at;
  if (typeof session.expires_in === 'number' && Number.isFinite(session.expires_in)) {
    return Math.floor(Date.now() / 1000) + session.expires_in;
  }
  return undefined;
}

function mfaSessionOrThrow(session: GoTrueMfaSession | null): {
  access_token: string;
  refresh_token: string;
  token_type?: string;
  expires_at?: number;
} {
  if (!session || typeof session.access_token !== 'string' || !session.access_token
    || typeof session.refresh_token !== 'string' || !session.refresh_token) {
    throw new Error('认证服务未返回可用于管理员 MFA 的升级会话。');
  }
  const sessionExpiresAt = expiresAt(session);
  return {
    access_token: session.access_token,
    refresh_token: session.refresh_token,
    ...(typeof session.token_type === 'string' && session.token_type ? { token_type: session.token_type } : {}),
    ...(sessionExpiresAt !== undefined ? { expires_at: sessionExpiresAt } : {}),
  };
}

function assertCurrentSsoSession(current: RefreshableSsoSession, expected: ExpectedSsoSession): void {
  if (current.access_token !== expected.access_token || current.refresh_token !== expected.refresh_token) {
    throw new Error('管理员 OAuth 会话在 MFA 验证期间已变化，请使用当前会话重试。');
  }
}

/**
 * 将 @svadmin/sso 限定在单标签页 sessionStorage，并只在它实际写入合法
 * 完整会话后记录 token key。这样 MFA 不依赖未公开的存储键约定。
 */
export class ObservedAdminSsoStorage implements TokenStorage {
  private observedTokenKey: string | null = null;

  constructor(private readonly storage: SessionStorageLike) {}

  getItem(key: string): string | null {
    const storedValue = this.storage.getItem(key);
    if (parseRefreshableSsoSession(storedValue)) this.observedTokenKey = key;
    return storedValue;
  }

  setItem(key: string, value: string): void {
    const session = parseRefreshableSsoSession(value);
    if (session) this.observedTokenKey = key;
    this.storage.setItem(key, value);
  }

  removeItem(key: string): void {
    if (this.observedTokenKey === key) this.observedTokenKey = null;
    this.storage.removeItem(key);
  }

  replaceWithMfaSession(expected: ExpectedSsoSession, upgraded: GoTrueMfaSession | null): void {
    if (!this.observedTokenKey) throw new Error('管理员 OAuth 会话尚未建立，请重新登录。');
    const current = parseRefreshableSsoSession(this.storage.getItem(this.observedTokenKey));
    if (!current) throw new Error('管理员 OAuth 会话已失效，请重新登录。');
    assertCurrentSsoSession(current, expected);
    const replacement = mfaSessionOrThrow(upgraded);
    const next: SSOSession = {
      ...current,
      access_token: replacement.access_token,
      refresh_token: replacement.refresh_token,
      token_type: replacement.token_type || current.token_type,
      ...(replacement.expires_at !== undefined ? { expires_at: replacement.expires_at } : {}),
    };
    // 一次写入完整 token set；autoRefresh=false 且 storage 为 sessionStorage，避免刷新竞争。
    this.storage.setItem(this.observedTokenKey, JSON.stringify(next));
  }
}

export function createAdminSsoStorage(storage: SessionStorageLike): ObservedAdminSsoStorage {
  return new ObservedAdminSsoStorage(storage);
}

function verifiedTotpFactors(factorPayload: Awaited<ReturnType<GoTrueMfaClient['mfa']['listFactors']>>['data']): AdminMfaFactor[] {
  if (!factorPayload?.totp) return [];
  return factorPayload.totp.flatMap((factor, index) => (
    factor.id && factor.status === 'verified'
      ? [{ id: factor.id, label: factor.friendly_name || `Authenticator ${index + 1}` }]
      : []
  ));
}

function enrollmentOrThrow(enrollment: Awaited<ReturnType<GoTrueMfaClient['mfa']['enroll']>>['data']): AdminTotpEnrollment {
  if (!enrollment || enrollment.type !== 'totp' || typeof enrollment.id !== 'string' || !enrollment.id) {
    throw new Error('认证服务未返回可验证的 TOTP 绑定信息。');
  }
  const qrCode = enrollment.totp?.qr_code;
  if (typeof qrCode !== 'string' || !qrCode.startsWith('data:image/svg+xml;')) {
    throw new Error('认证服务未返回安全的 TOTP 二维码，请重试。');
  }
  return { factorId: enrollment.id, qrCode };
}

export class AdminMfaStepUp {
  constructor(
    private readonly provider: AdminMfaSessionProvider,
    private readonly storage: ObservedAdminSsoStorage,
    private client?: GoTrueMfaClient,
    private readonly clientLoader?: () => Promise<GoTrueMfaClient>,
  ) {}

  private async getClient(): Promise<GoTrueMfaClient> {
    if (this.client) return this.client;
    if (!this.clientLoader) {
      throw new Error('管理员 MFA 客户端尚未配置，请重新登录。');
    }
    this.client = await this.clientLoader();
    return this.client;
  }

  private async mfaContext(): Promise<{ client: GoTrueMfaClient; expected: ExpectedSsoSession }> {
    const client = await this.getClient();
    const session = await this.provider.getSession();
    if (!session?.access_token || !session.refresh_token) {
      throw new Error('管理员 OAuth 会话缺少刷新凭据，请重新登录。');
    }
    const restored = await client.setSession({
      access_token: session.access_token,
      refresh_token: session.refresh_token,
    });
    if (restored.error || !restored.data.session?.access_token || !restored.data.session.refresh_token) {
      throw new Error(`无法恢复管理员 MFA 会话：${adminAuthErrorMessage(restored.error, '请重新登录。')}`);
    }
    return {
      client,
      expected: { access_token: session.access_token, refresh_token: session.refresh_token },
    };
  }

  async state(): Promise<AdminMfaStepUpState> {
    const { client } = await this.mfaContext();
    const factors = await client.mfa.listFactors();
    if (factors.error) throw new Error(`无法读取 MFA 验证器：${adminAuthErrorMessage(factors.error, '请重试。')}`);
    return { factors: verifiedTotpFactors(factors.data) };
  }

  async enroll(input: { friendlyName: string; issuer: string }): Promise<AdminTotpEnrollment> {
    const { client } = await this.mfaContext();
    const enrollmentResponse = await client.mfa.enroll({
      factorType: 'totp',
      friendlyName: input.friendlyName,
      issuer: input.issuer,
    });
    if (enrollmentResponse.error) throw new Error(`无法创建 MFA 绑定：${adminAuthErrorMessage(enrollmentResponse.error, '请重试。')}`);
    return enrollmentOrThrow(enrollmentResponse.data);
  }

  async verify(factorId: string, code: string): Promise<void> {
    if (!factorId) throw new Error('请选择已验证的 Authenticator。');
    if (!/^\d{6,8}$/.test(code)) throw new Error('请输入 6 至 8 位动态码。');
    const { client, expected } = await this.mfaContext();
    const result = await client.mfa.challengeAndVerify({ factorId, code });
    if (result.error) throw new Error(`动态码验证失败：${adminAuthErrorMessage(result.error, '请重试。')}`);
    if (typeof this.provider.updateSession === 'function') {
      const current = await this.provider.getSession();
      if (!current?.access_token || !current.refresh_token) {
        throw new Error('管理员 OAuth 会话已失效，请重新登录。');
      }
      assertCurrentSsoSession({ ...current, refresh_token: current.refresh_token }, expected);
      const replacement = mfaSessionOrThrow(result.data);
      await this.provider.updateSession(
        {
          ...current,
          access_token: replacement.access_token,
          refresh_token: replacement.refresh_token,
          token_type: replacement.token_type || current.token_type,
          ...(replacement.expires_at !== undefined ? { expires_at: replacement.expires_at } : {}),
        },
        { expected },
      );
      return;
    }
    this.storage.replaceWithMfaSession(expected, result.data);
  }
}

function createFerrisKeyAdminMfaClient(issuer: string): GoTrueMfaClient {
  const baseUrl = issuer.replace(/\/+$/, '');
  let activeAccessToken = '';
  let activeRefreshToken = '';

  async function readJsonRecord(res: Response): Promise<Record<string, unknown> | null> {
    const text = await res.text();
    if (!text.trim()) return null;
    try {
      const parsed: unknown = JSON.parse(text);
      return isUnknownRecord(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  function factorEndpoint(suffix: string): string {
    return `${baseUrl}${suffix}`;
  }

  return {
    async setSession(input) {
      if (!input.access_token || !input.refresh_token) {
        return { data: { session: null }, error: new Error('缺少有效的管理员 OAuth 会话令牌。') };
      }
      activeAccessToken = input.access_token;
      activeRefreshToken = input.refresh_token;
      return {
        data: {
          session: {
            access_token: activeAccessToken,
            refresh_token: activeRefreshToken,
          },
        },
        error: null,
      };
    },
    mfa: {
      async listFactors() {
        try {
          const res = await fetch(factorEndpoint('/user'), {
            method: 'GET',
            headers: { Authorization: `Bearer ${activeAccessToken}` },
          });
          const payload = await readJsonRecord(res);
          if (!res.ok || !payload) {
            return {
              data: null,
              error: new Error(String(payload?.['message'] || payload?.['msg'] || `HTTP ${res.status}`)),
            };
          }
          const rawFactors: unknown[] = Array.isArray(payload['factors']) ? payload['factors'] : [];
          const totp = rawFactors.flatMap((entry: unknown) => {
            if (!isUnknownRecord(entry)) return [];
            const kind = entry['factor_type'] ?? entry['type'];
            if (kind !== 'totp') return [];
            return [{
              ...(typeof entry['id'] === 'string' ? { id: entry['id'] } : {}),
              ...(typeof entry['status'] === 'string' ? { status: entry['status'] } : {}),
              ...(typeof entry['friendly_name'] === 'string' || entry['friendly_name'] === null
                ? { friendly_name: entry['friendly_name'] }
                : {}),
            }];
          });
          return { data: { totp }, error: null };
        } catch (err) {
          return { data: null, error: err instanceof Error ? err : new Error(String(err)) };
        }
      },
      async enroll(input) {
        try {
          const res = await fetch(factorEndpoint('/factors'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${activeAccessToken}`,
            },
            body: JSON.stringify({
              factor_type: input.factorType,
              friendly_name: input.friendlyName,
              issuer: input.issuer,
            }),
          });
          const payload = await readJsonRecord(res);
          if (!res.ok || !payload) {
            return {
              data: null,
              error: new Error(String(payload?.['message'] || payload?.['msg'] || `HTTP ${res.status}`)),
            };
          }
          const totp = isUnknownRecord(payload['totp']) ? payload['totp'] : undefined;
          return {
            data: {
              id: payload['id'],
              type: payload['type'] ?? payload['factor_type'] ?? 'totp',
              ...(totp ? { totp: { qr_code: totp['qr_code'] } } : {}),
            },
            error: null,
          };
        } catch (err) {
          return { data: null, error: err instanceof Error ? err : new Error(String(err)) };
        }
      },
      async challengeAndVerify(input) {
        try {
          const encodedId = encodeURIComponent(input.factorId);
          const challengeRes = await fetch(factorEndpoint(`/factors/${encodedId}/challenge`), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${activeAccessToken}`,
            },
            body: JSON.stringify({}),
          });
          const challengePayload = await readJsonRecord(challengeRes);
          const challengeId = challengePayload?.['id'] ?? challengePayload?.['challenge_id'];
          if (!challengeRes.ok || typeof challengeId !== 'string' || !challengeId) {
            return {
              data: null,
              error: new Error(String(challengePayload?.['message'] || challengePayload?.['msg'] || `HTTP ${challengeRes.status}`)),
            };
          }
          const verifyRes = await fetch(factorEndpoint(`/factors/${encodedId}/verify`), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${activeAccessToken}`,
            },
            body: JSON.stringify({
              challenge_id: challengeId,
              code: input.code,
            }),
          });
          const verifyPayload = await readJsonRecord(verifyRes);
          if (!verifyRes.ok || !verifyPayload) {
            return {
              data: null,
              error: new Error(String(verifyPayload?.['message'] || verifyPayload?.['msg'] || `HTTP ${verifyRes.status}`)),
            };
          }
          return { data: verifyPayload as GoTrueMfaSession, error: null };
        } catch (err) {
          return { data: null, error: err instanceof Error ? err : new Error(String(err)) };
        }
      },
    },
  };
}

export function createAdminMfaStepUp(
  issuer: string,
  provider: AdminMfaSessionProvider,
  storage: ObservedAdminSsoStorage,
): AdminMfaStepUp {
  void SESSION_STORAGE_PREFIX;
  return new AdminMfaStepUp(provider, storage, undefined, async () =>
    createFerrisKeyAdminMfaClient(issuer),
  );
}
