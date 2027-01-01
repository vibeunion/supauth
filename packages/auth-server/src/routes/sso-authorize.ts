// FerrisKey OIDC 2.1 SSO entrypoint.
// SupaOAuth validates client/redirect syntax and hands off directly to FerrisKey /auth/v1/oauth/authorize.

import { accountContract, accountOutput, readAccountInput } from '../utils/account-contract.js';
import { getConfig, type ServerConfig } from '../config/index.js';
import { defineHttpOperation, defineHttpOperations } from '../http/operation.js';

type AuthorizeQuery = Record<string, unknown>;

const FORWARDED_AUTHORIZE_PARAMS = [
  'response_type',
  'client_id',
  'redirect_uri',
  'scope',
  'state',
  'nonce',
  'code_challenge',
  'code_challenge_method',
  'resource',
  'prompt',
  'max_age',
  'login_hint',
  'ui_locales',
  'acr_values',
  'kc_idp_hint',
  'kc_action',
] as const;

function stringParam(query: AuthorizeQuery, key: string) {
  const value = query[key];
  return typeof value === 'string' ? value : '';
}

export function isSafeOAuthClientId(clientId: string) {
  if (!clientId || clientId.length > 256) return false;
  return !/[/?#\\\u0000-\u001f\u007f]/.test(clientId);
}

export function isSafeRedirectUriSyntax(redirectUri: string) {
  if (!redirectUri) return false;
  try {
    const parsed = new URL(redirectUri);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (parsed.hash) return false;
  } catch {
    return false;
  }
  return true;
}

export function buildFerrisKeyOAuthAuthorizeUrl(runtimeUrl: string, query: AuthorizeQuery) {
  const base = new URL(runtimeUrl);
  const authorizePath = base.pathname.includes('/realms/')
    ? `${base.pathname.replace(/\/+$/, '')}/protocol/openid-connect/auth`
    : '/auth/v1/oauth/authorize';
  const url = new URL(authorizePath, base.origin);
  for (const key of FORWARDED_AUTHORIZE_PARAMS) {
    const value = stringParam(query, key);
    if (value) url.searchParams.set(key, value);
  }
  return url;
}

export const buildGoTrueOAuthAuthorizeUrl = buildFerrisKeyOAuthAuthorizeUrl;

export function publicOriginFromRequest(request: Request, trustProxyHeaders = false) {
  const forwardedHost = trustProxyHeaders
    ? request.headers.get('x-forwarded-host')?.split(',')[0]?.trim()
    : '';
  const forwardedProto = trustProxyHeaders
    ? request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
    : '';
  const parsed = new URL(request.url);
  const host = forwardedHost || request.headers.get('host') || parsed.host;
  const protocol = forwardedProto || parsed.protocol.replace(/:$/, '');
  return `${protocol}://${host}`;
}

function normalizePublicBaseUrl(value?: string) {
  if (!value) return '';
  const url = new URL(value);
  url.pathname = url.pathname.replace(/\/+$/, '');
  url.search = '';
  url.hash = '';
  return url.toString().replace(/\/$/, '');
}

export function createSsoAuthorizeRoutes(
  prefix: string,
  config: Pick<ServerConfig, 'publicBaseUrl' | 'trustProxyHeaders'> = getConfig(),
  _fetcher?: (input: URL, init: RequestInit) => Promise<Response>,
) {
  return defineHttpOperations({ prefix }, {
    getAuthorize: defineHttpOperation('GET', '/authorize', ({ query, request, set }) => {
      const clientId = stringParam(query, 'client_id');
      const redirectUri = stringParam(query, 'redirect_uri');
      const responseType = stringParam(query, 'response_type') || 'code';

      if (!clientId || !redirectUri) {
        set.status = 400;
        return { error: 'invalid_request', error_description: 'client_id and redirect_uri are required' };
      }

      if (!isSafeOAuthClientId(clientId)) {
        set.status = 400;
        return { error: 'invalid_request', error_description: 'client_id contains unsupported characters' };
      }

      if (!isSafeRedirectUriSyntax(redirectUri)) {
        set.status = 400;
        return { error: 'invalid_request', error_description: 'redirect_uri must be an http(s) URL without a fragment' };
      }

      if (responseType !== 'code') {
        set.status = 400;
        return { error: 'unsupported_response_type', error_description: 'Only authorization code flow is supported' };
      }

      const publicBaseUrl = normalizePublicBaseUrl(config.publicBaseUrl) || publicOriginFromRequest(request, config.trustProxyHeaders);
      const input = readAccountInput('authorize', request, { query });
      const prompts = stringParam(input.query, 'prompt').split(/\s+/).filter(Boolean);
      if (prompts.includes('login') && prompts.includes('none')) {
        set.status = 400;
        return { error: 'invalid_request', error_description: 'prompt=none cannot be combined with login' };
      }

      const authorizeUrl = buildFerrisKeyOAuthAuthorizeUrl(publicBaseUrl, input.query);
      set.headers['cache-control'] = 'no-store';
      set.status = 302;
      set.headers['location'] = authorizeUrl.toString();
      return accountOutput('authorize', { redirect: authorizeUrl.toString() });
    }, accountContract('authorize', {
      detail: {
        summary: 'Validate OAuth request and redirect to FerrisKey OIDC 2.1 authorization endpoint',
        tags: ['Public', 'SSO', 'Consent'],
      },
    })),
  });
}

export const oauthSsoRoutes = createSsoAuthorizeRoutes('/oauth/sso');
export const publicOauthSsoRoutes = createSsoAuthorizeRoutes('/v1/public/oauth/sso');

export const ssoAuthorizeRoutes = [oauthSsoRoutes, publicOauthSsoRoutes] as const;
