export interface AccountCenterClientOptions {
  baseUrl: string;
  getAccessToken?: () => Promise<string | null> | string | null;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export interface AccountCenterRequestErrorPayload {
  code?: string;
  message?: string;
}

export class AccountCenterClientError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly code: string,
  ) {
    super(message);
    this.name = 'AccountCenterClientError';
  }
}

export interface AccountCenterCapabilitiesSummary {
  profileEditable: boolean;
  emailChangeEnabled: boolean;
  phoneChangeEnabled: boolean;
  passwordChangeEnabled: boolean;
  mfaEnabled: boolean;
  grantsEnabled: boolean;
  identitiesEnabled: boolean;
  deleteAccountEnabled: boolean;
  supportedProviders: string[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

export function resolveAccountCenterCapabilities(configResponse: unknown): AccountCenterCapabilitiesSummary {
  const root = isRecord(configResponse) ? configResponse : {};
  const config = isRecord(root['config']) ? root['config'] : root;
  const profile = isRecord(config['profile']) ? config['profile'] : {};
  const security = isRecord(config['security']) ? config['security'] : {};
  const grants = isRecord(config['grants']) ? config['grants'] : {};
  const identities = isRecord(config['identities']) ? config['identities'] : {};
  const deleteAccount = isRecord(config['delete_account']) ? config['delete_account'] : {};
  const caps = isRecord(root['capabilities']) ? root['capabilities'] : {};
  const providerLinking = isRecord(caps['provider_linking']) ? caps['provider_linking'] : {};
  const rawProviders = providerLinking['supported_providers'];
  const supportedProviders = isUnknownArray(rawProviders)
    ? rawProviders.filter((entry): entry is string => typeof entry === 'string')
    : [];

  return {
    profileEditable: profile['edit_mode'] === 'editable',
    emailChangeEnabled: security['email_change'] === true,
    phoneChangeEnabled: security['phone_change'] === true,
    passwordChangeEnabled: security['password_change'] === true,
    mfaEnabled: security['mfa'] === true,
    grantsEnabled: grants['enabled'] === true,
    identitiesEnabled: identities['enabled'] === true,
    deleteAccountEnabled: deleteAccount['enabled'] === true,
    supportedProviders,
  };
}

export function createAccountCenterClient(options: AccountCenterClientOptions) {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const fetchImpl = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 15000;

  async function resolveToken(explicitToken?: string): Promise<string> {
    if (explicitToken) return explicitToken;
    const provided = await options.getAccessToken?.();
    if (provided) return provided;
    throw new AccountCenterClientError('Access token is required for Account Center API', 401, 'access_token_required');
  }

  async function requestJson<T>(
    path: string,
    init: { method: string; body?: unknown; requireAuth?: boolean; accessToken?: string },
  ): Promise<T> {
    const headers: Record<string, string> = {};
    if (init.requireAuth !== false) {
      const token = await resolveToken(init.accessToken);
      headers['Authorization'] = `Bearer ${token}`;
    }
    if (init.body !== undefined) {
      headers['Content-Type'] = 'application/json';
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${baseUrl}${path}`, {
        method: init.method,
        headers,
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        signal: controller.signal,
      });
      const text = await response.text();
      let payload: unknown = {};
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch {
          payload = { message: text };
        }
      }
      if (!response.ok) {
        const errObj = isRecord(payload) && isRecord(payload['error']) ? payload['error'] : payload;
        const code = isRecord(errObj) && typeof errObj['code'] === 'string'
          ? errObj['code']
          : 'account_center_request_failed';
        const message = isRecord(errObj) && typeof errObj['message'] === 'string'
          ? errObj['message']
          : `Request failed with HTTP ${response.status}`;
        throw new AccountCenterClientError(message, response.status, code);
      }
      return payload as T;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    getConfig() {
      return requestJson<Record<string, unknown>>('/v1/public/account/config', {
        method: 'GET',
        requireAuth: false,
      });
    },
    getMe(accessToken?: string) {
      return requestJson<Record<string, unknown>>('/v1/public/account/me', {
        method: 'GET',
        ...(accessToken ? { accessToken } : {}),
      });
    },
    updateProfile(data: Record<string, string>, accessToken?: string) {
      return requestJson<Record<string, unknown>>('/v1/public/account/profile', {
        method: 'PATCH',
        body: { data },
        ...(accessToken ? { accessToken } : {}),
      });
    },
    updateEmail(email: string, accessToken?: string) {
      return requestJson<Record<string, unknown>>('/v1/public/account/email', {
        method: 'PATCH',
        body: { email },
        ...(accessToken ? { accessToken } : {}),
      });
    },
    updatePhone(phone: string, accessToken?: string) {
      return requestJson<Record<string, unknown>>('/v1/public/account/phone', {
        method: 'PATCH',
        body: { phone },
        ...(accessToken ? { accessToken } : {}),
      });
    },
    listGrants(accessToken?: string) {
      return requestJson<{ success: boolean; items: Array<Record<string, unknown>> }>('/v1/public/account/grants', {
        method: 'GET',
        ...(accessToken ? { accessToken } : {}),
      });
    },
    revokeGrant(clientId: string, accessToken?: string) {
      return requestJson<Record<string, unknown>>(`/v1/public/account/grants/${encodeURIComponent(clientId)}`, {
        method: 'DELETE',
        ...(accessToken ? { accessToken } : {}),
      });
    },
    listIdentities(accessToken?: string) {
      return requestJson<{ success: boolean; items: Array<Record<string, unknown>> }>('/v1/public/account/identities', {
        method: 'GET',
        ...(accessToken ? { accessToken } : {}),
      });
    },
    authorizeIdentity(input: { provider: string; redirect_to: string }, accessToken?: string) {
      return requestJson<{ success: boolean; authorization: { url: string; provider?: string } }>(
        '/v1/public/account/identities/authorize',
        {
          method: 'POST',
          body: input,
          ...(accessToken ? { accessToken } : {}),
        },
      );
    },
    unlinkIdentity(identityId: string, accessToken?: string) {
      return requestJson<Record<string, unknown>>(`/v1/public/account/identities/${encodeURIComponent(identityId)}`, {
        method: 'DELETE',
        ...(accessToken ? { accessToken } : {}),
      });
    },
    listMfaFactors(accessToken?: string) {
      return requestJson<{ success: boolean; items: Array<Record<string, unknown>> }>('/v1/public/account/mfa', {
        method: 'GET',
        ...(accessToken ? { accessToken } : {}),
      });
    },
    enrollTotp(input: { friendly_name?: string; issuer?: string } = {}, accessToken?: string) {
      return requestJson<Record<string, unknown>>('/v1/public/account/mfa/totp/enroll', {
        method: 'POST',
        body: input,
        ...(accessToken ? { accessToken } : {}),
      });
    },
    verifyMfaFactor(
      factorId: string,
      input: { code: string; challenge_id?: string },
      accessToken?: string,
    ) {
      return requestJson<Record<string, unknown>>(`/v1/public/account/mfa/${encodeURIComponent(factorId)}/verify`, {
        method: 'POST',
        body: input,
        ...(accessToken ? { accessToken } : {}),
      });
    },
    unenrollMfaFactor(factorId: string, accessToken?: string) {
      return requestJson<Record<string, unknown>>(`/v1/public/account/mfa/${encodeURIComponent(factorId)}`, {
        method: 'DELETE',
        ...(accessToken ? { accessToken } : {}),
      });
    },
    logout(scope: 'local' | 'global' | 'others' = 'local', accessToken?: string) {
      return requestJson<Record<string, unknown>>(`/v1/public/account/logout?scope=${encodeURIComponent(scope)}`, {
        method: 'POST',
        ...(accessToken ? { accessToken } : {}),
      });
    },
    deleteAccount(accessToken?: string) {
      return requestJson<Record<string, unknown>>('/v1/public/account', {
        method: 'DELETE',
        body: { confirmation: 'DELETE' },
        ...(accessToken ? { accessToken } : {}),
      });
    },
  };
}
