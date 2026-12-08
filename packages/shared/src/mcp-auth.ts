export interface McpProtectedResourceMetadataOptions {
  resourceUrl: string;
  issuer: string;
  scopesSupported?: readonly string[];
  bearerMethodsSupported?: readonly string[];
}

export interface McpProtectedResourceMetadata {
  resource: string;
  authorization_servers: string[];
  scopes_supported?: string[];
  bearer_methods_supported: string[];
}

export interface McpWwwAuthenticateOptions {
  resourceMetadataUrl?: string;
  error?: string;
  errorDescription?: string;
  scope?: string;
}

export interface McpJwtValidationOptions {
  issuer: string;
  audience: string | readonly string[];
  requiredScopes?: readonly string[];
  resourceUrl?: string;
  projectRef?: string;
  clockSkewSeconds?: number;
  nowSeconds?: number;
}

export interface McpExtractedSupaoauthAccess {
  roles: string[];
  permissions: string[];
  organizationIds: string[];
  organizations: Array<{ organization_id: string; slug: string; role: string }>;
}

export type McpValidationResult =
  | {
      ok: true;
      subject: string;
      issuer: string;
      audience: string[];
      scopes: string[];
      roles: string[];
      permissions: string[];
      organizationIds: string[];
      organizations: Array<{ organization_id: string; slug: string; role: string }>;
      claims: Record<string, unknown>;
    }
  | {
      ok: false;
      status: 401 | 403;
      error: string;
      errorDescription: string;
    };

export type McpVerifyJwtFn = (
  token: string,
  context: { issuer: string; jwksUrl: string },
) => Promise<Record<string, unknown>> | Record<string, unknown>;

export interface McpAuthVerifierOptions extends McpJwtValidationOptions {
  resourceMetadataUrl?: string;
  jwksUrl?: string;
  verifyJwt: McpVerifyJwtFn;
}

const BASE64_URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeIssuer(issuer: string): string {
  return issuer.trim().replace(/\/+$/, '');
}

export function decodeBase64UrlToBytes(input: string): Uint8Array {
  const clean = input.trim().replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  if (!clean) return new Uint8Array(0);
  const out: number[] = [];
  let buffer = 0;
  let bitsCollected = 0;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean.charAt(i);
    const val = BASE64_URL_ALPHABET.indexOf(ch);
    if (val === -1) {
      throw new Error('Invalid base64url character in JWT segment');
    }
    buffer = (buffer << 6) | val;
    bitsCollected += 6;
    if (bitsCollected >= 8) {
      bitsCollected -= 8;
      out.push((buffer >> bitsCollected) & 0xff);
    }
  }
  return Uint8Array.from(out);
}

export function decodeBase64UrlToUtf8(input: string): string {
  const bytes = decodeBase64UrlToBytes(input);
  let result = '';
  let i = 0;
  while (i < bytes.length) {
    const b0 = bytes[i] ?? 0;
    if (b0 < 0x80) {
      result += String.fromCharCode(b0);
      i += 1;
    } else if ((b0 & 0xe0) === 0xc0 && i + 1 < bytes.length) {
      const b1 = bytes[i + 1] ?? 0;
      result += String.fromCharCode(((b0 & 0x1f) << 6) | (b1 & 0x3f));
      i += 2;
    } else if ((b0 & 0xf0) === 0xe0 && i + 2 < bytes.length) {
      const b1 = bytes[i + 1] ?? 0;
      const b2 = bytes[i + 2] ?? 0;
      result += String.fromCharCode(((b0 & 0x0f) << 12) | ((b1 & 0x3f) << 6) | (b2 & 0x3f));
      i += 3;
    } else if ((b0 & 0xf8) === 0xf0 && i + 3 < bytes.length) {
      const b1 = bytes[i + 1] ?? 0;
      const b2 = bytes[i + 2] ?? 0;
      const b3 = bytes[i + 3] ?? 0;
      const codePoint =
        (((b0 & 0x07) << 18) | ((b1 & 0x3f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f)) - 0x10000;
      result += String.fromCharCode(0xd800 + (codePoint >> 10), 0xdc00 + (codePoint & 0x3ff));
      i += 4;
    } else {
      i += 1;
    }
  }
  return result;
}

export function decodeJwtPayloadUnsafe(token: string): Record<string, unknown> | null {
  const parts = token.trim().split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const parsed: unknown = JSON.parse(decodeBase64UrlToUtf8(parts[1]));
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function parseBearerToken(authorizationHeader: string | null | undefined): string | null {
  if (!authorizationHeader) return null;
  const trimmed = authorizationHeader.trim();
  const match = /^Bearer\s+(\S+)$/i.exec(trimmed);
  return match?.[1] ?? null;
}

export function buildProtectedResourceMetadata(
  options: McpProtectedResourceMetadataOptions,
): McpProtectedResourceMetadata {
  const metadata: McpProtectedResourceMetadata = {
    resource: options.resourceUrl,
    authorization_servers: [normalizeIssuer(options.issuer)],
    bearer_methods_supported: [...(options.bearerMethodsSupported ?? ['header'])],
  };
  if (options.scopesSupported && options.scopesSupported.length > 0) {
    metadata.scopes_supported = [...options.scopesSupported];
  }
  return metadata;
}

function escapeChallengeValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

export function buildWwwAuthenticateChallenge(options: McpWwwAuthenticateOptions = {}): string {
  const parts: string[] = [];
  if (options.resourceMetadataUrl) {
    parts.push(`resource_metadata="${escapeChallengeValue(options.resourceMetadataUrl)}"`);
  }
  if (options.error) {
    parts.push(`error="${escapeChallengeValue(options.error)}"`);
  }
  if (options.errorDescription) {
    parts.push(`error_description="${escapeChallengeValue(options.errorDescription)}"`);
  }
  if (options.scope) {
    parts.push(`scope="${escapeChallengeValue(options.scope)}"`);
  }
  return parts.length > 0 ? `Bearer ${parts.join(', ')}` : 'Bearer';
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function stringList(value: unknown): string[] {
  return isUnknownArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
    : [];
}

function extractScopes(claims: Record<string, unknown>): string[] {
  const scopes = new Set<string>();
  const rawScope = claims['scope'];
  if (typeof rawScope === 'string') {
    for (const part of rawScope.split(/\s+/)) {
      if (part) scopes.add(part);
    }
  }
  for (const item of stringList(claims['scp'])) {
    scopes.add(item);
  }
  return [...scopes];
}

export function extractSupaoauthAccess(
  claims: Record<string, unknown>,
  projectRef?: string,
): McpExtractedSupaoauthAccess {
  const appMetadata = isRecord(claims['app_metadata']) ? claims['app_metadata'] : {};
  const supaoauth = isRecord(appMetadata['supaoauth']) ? appMetadata['supaoauth'] : {};
  const projects = isRecord(supaoauth['projects']) ? supaoauth['projects'] : {};
  const projectKey = projectRef && isRecord(projects[projectRef])
    ? projectRef
    : Object.keys(projects)[0];
  const projection = projectKey && isRecord(projects[projectKey]) ? projects[projectKey] : {};

  const roles = stringList(projection['roles']);
  const permissions = stringList(projection['permissions']);
  const organizations: Array<{ organization_id: string; slug: string; role: string }> = [];
  if (isUnknownArray(projection['organization_memberships'])) {
    for (const item of projection['organization_memberships']) {
      if (
        isRecord(item) &&
        typeof item['organization_id'] === 'string' &&
        typeof item['slug'] === 'string' &&
        typeof item['role'] === 'string'
      ) {
        organizations.push({
          organization_id: item['organization_id'],
          slug: item['slug'],
          role: item['role'],
        });
      }
    }
  }
  const organizationIds = [
    ...new Set([
      ...stringList(projection['organization_ids']),
      ...organizations.map((org) => org.organization_id),
    ]),
  ];

  return { roles, permissions, organizationIds, organizations };
}

export function validateMcpJwtClaims(
  claims: Record<string, unknown>,
  options: McpJwtValidationOptions,
): McpValidationResult {
  const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const skew = options.clockSkewSeconds ?? 60;

  const expectedIssuer = normalizeIssuer(options.issuer);
  const tokenIssuer = typeof claims['iss'] === 'string' ? normalizeIssuer(claims['iss']) : '';
  if (!tokenIssuer || tokenIssuer !== expectedIssuer) {
    return { ok: false, status: 401, error: 'invalid_token', errorDescription: 'Token issuer mismatch' };
  }

  const subject = typeof claims['sub'] === 'string' ? claims['sub'].trim() : '';
  if (!subject) {
    return { ok: false, status: 401, error: 'invalid_token', errorDescription: 'Token subject is missing' };
  }

  const exp = typeof claims['exp'] === 'number' ? claims['exp'] : null;
  if (exp === null || !Number.isFinite(exp) || exp + skew < nowSeconds) {
    return { ok: false, status: 401, error: 'invalid_token', errorDescription: 'Token is expired or missing exp' };
  }

  if (claims['nbf'] !== undefined) {
    const nbf = typeof claims['nbf'] === 'number' ? claims['nbf'] : NaN;
    if (!Number.isFinite(nbf) || nbf - skew > nowSeconds) {
      return { ok: false, status: 401, error: 'invalid_token', errorDescription: 'Token is not yet active' };
    }
  }

  const tokenAudience = typeof claims['aud'] === 'string'
    ? [claims['aud']]
    : stringList(claims['aud']);
  const expectedAudiences: readonly string[] = typeof options.audience === 'string'
    ? [options.audience]
    : options.audience;
  const audienceMatched = expectedAudiences.some((aud) => tokenAudience.includes(aud));
  if (!audienceMatched) {
    return { ok: false, status: 401, error: 'invalid_token', errorDescription: 'Token audience mismatch' };
  }

  if (options.resourceUrl && claims['resource'] !== undefined && claims['resource'] !== options.resourceUrl) {
    return { ok: false, status: 401, error: 'invalid_token', errorDescription: 'Token resource indicator mismatch' };
  }

  const scopes = extractScopes(claims);
  if (options.requiredScopes && options.requiredScopes.length > 0) {
    const missing = options.requiredScopes.filter((required) => !scopes.includes(required));
    if (missing.length > 0) {
      return {
        ok: false,
        status: 403,
        error: 'insufficient_scope',
        errorDescription: `Missing required scope(s): ${missing.join(', ')}`,
      };
    }
  }

  const access = extractSupaoauthAccess(claims, options.projectRef);
  return {
    ok: true,
    subject,
    issuer: tokenIssuer,
    audience: tokenAudience,
    scopes,
    roles: access.roles,
    permissions: access.permissions,
    organizationIds: access.organizationIds,
    organizations: access.organizations,
    claims,
  };
}

export function createMcpAuthVerifier(options: McpAuthVerifierOptions) {
  const issuer = normalizeIssuer(options.issuer);
  const jwksUrl = options.jwksUrl ?? `${issuer}/.well-known/jwks.json`;

  function protectedResourceMetadata(): McpProtectedResourceMetadata {
    if (!options.resourceUrl) {
      throw new Error('resourceUrl is required to build RFC 9728 protected resource metadata');
    }
    return buildProtectedResourceMetadata({
      resourceUrl: options.resourceUrl,
      issuer,
      ...(options.requiredScopes ? { scopesSupported: options.requiredScopes } : {}),
    });
  }

  function wwwAuthenticateHeader(
    failure?: { error?: string; errorDescription?: string; scope?: string },
  ): string {
    return buildWwwAuthenticateChallenge({
      ...(options.resourceMetadataUrl ? { resourceMetadataUrl: options.resourceMetadataUrl } : {}),
      ...(failure?.error ? { error: failure.error } : {}),
      ...(failure?.errorDescription ? { errorDescription: failure.errorDescription } : {}),
      ...(failure?.scope ? { scope: failure.scope } : {}),
    });
  }

  async function verifyAuthorizationHeader(
    authorizationHeader: string | null | undefined,
    overrides: Partial<McpJwtValidationOptions> = {},
  ): Promise<McpValidationResult & { wwwAuthenticate?: string }> {
    const token = parseBearerToken(authorizationHeader);
    if (!token) {
      return {
        ok: false,
        status: 401,
        error: 'invalid_token',
        errorDescription: 'Missing Bearer token in Authorization header',
        wwwAuthenticate: wwwAuthenticateHeader({ error: 'invalid_token', errorDescription: 'Missing Bearer token' }),
      };
    }
    try {
      const claims = await options.verifyJwt(token, { issuer, jwksUrl });
      const result = validateMcpJwtClaims(claims, {
        ...options,
        ...overrides,
      });
      if (!result.ok) {
        return {
          ...result,
          wwwAuthenticate: wwwAuthenticateHeader({
            error: result.error,
            errorDescription: result.errorDescription,
            ...(overrides.requiredScopes?.length ? { scope: overrides.requiredScopes.join(' ') } : {}),
          }),
        };
      }
      return result;
    } catch (error) {
      const description = error instanceof Error ? error.message : 'JWT verification failed';
      return {
        ok: false,
        status: 401,
        error: 'invalid_token',
        errorDescription: description,
        wwwAuthenticate: wwwAuthenticateHeader({ error: 'invalid_token', errorDescription: description }),
      };
    }
  }

  return {
    issuer,
    jwksUrl,
    protectedResourceMetadata,
    wwwAuthenticateHeader,
    verifyAuthorizationHeader,
  };
}
