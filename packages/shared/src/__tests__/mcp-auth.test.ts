import { describe, expect, test } from 'bun:test';
import {
  buildProtectedResourceMetadata,
  buildWwwAuthenticateChallenge,
  createMcpAuthVerifier,
  decodeJwtPayloadUnsafe,
  parseBearerToken,
  validateMcpJwtClaims,
} from '../mcp-auth.js';

describe('MCP Server Auth Kit', () => {
  test('builds RFC 9728 protected resource metadata and WWW-Authenticate challenge', () => {
    const metadata = buildProtectedResourceMetadata({
      resourceUrl: 'https://mcp.example.com/sse',
      issuer: 'https://auth.example.com/',
      scopesSupported: ['mcp:read', 'mcp:write'],
    });
    expect(metadata).toEqual({
      resource: 'https://mcp.example.com/sse',
      authorization_servers: ['https://auth.example.com'],
      scopes_supported: ['mcp:read', 'mcp:write'],
      bearer_methods_supported: ['header'],
    });

    const challenge = buildWwwAuthenticateChallenge({
      resourceMetadataUrl: 'https://mcp.example.com/.well-known/oauth-protected-resource',
      error: 'insufficient_scope',
      scope: 'mcp:write',
    });
    expect(challenge).toContain('resource_metadata="https://mcp.example.com/.well-known/oauth-protected-resource"');
    expect(challenge).toContain('error="insufficient_scope"');
    expect(challenge).toContain('scope="mcp:write"');
  });

  test('validates JWT claims, scopes, and extracts supaoauth RBAC/org context', async () => {
    const now = 1_800_000_000;
    const verifier = createMcpAuthVerifier({
      issuer: 'https://auth.example.com',
      audience: 'mcp-app',
      resourceUrl: 'https://mcp.example.com/sse',
      resourceMetadataUrl: 'https://mcp.example.com/.well-known/oauth-protected-resource',
      requiredScopes: ['mcp:read'],
      nowSeconds: now,
      verifyJwt: async (token) => {
        if (token !== 'valid-jwt') throw new Error('Bad signature');
        return {
          iss: 'https://auth.example.com/',
          sub: 'user-123',
          aud: 'mcp-app',
          exp: now + 600,
          scope: 'openid mcp:read mcp:write',
          resource: 'https://mcp.example.com/sse',
          app_metadata: {
            supaoauth: {
              schema_version: 2,
              projects: {
                'proj-1': {
                  roles: ['mcp_admin'],
                  permissions: ['tools:invoke'],
                  organization_memberships: [
                    { organization_id: 'org-1', slug: 'acme', role: 'owner' },
                  ],
                },
              },
            },
          },
        };
      },
    });

    const missing = await verifier.verifyAuthorizationHeader(undefined);
    expect(missing.ok).toBe(false);
    if (!missing.ok) {
      expect(missing.status).toBe(401);
      expect(missing.wwwAuthenticate).toContain('Bearer resource_metadata=');
    }

    const valid = await verifier.verifyAuthorizationHeader('Bearer valid-jwt');
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.subject).toBe('user-123');
      expect(valid.roles).toEqual(['mcp_admin']);
      expect(valid.permissions).toEqual(['tools:invoke']);
      expect(valid.organizationIds).toEqual(['org-1']);
    }

    const forbidden = validateMcpJwtClaims(
      { iss: 'https://auth.example.com', sub: 'u1', aud: 'mcp-app', exp: now + 60, scope: 'openid' },
      { issuer: 'https://auth.example.com', audience: 'mcp-app', requiredScopes: ['mcp:write'], nowSeconds: now },
    );
    expect(forbidden.ok).toBe(false);
    if (!forbidden.ok) expect(forbidden.status).toBe(403);
  });

  test('parses Bearer tokens and decodes UTF-8 base64url JWT payloads safely', () => {
    expect(parseBearerToken('Bearer abc.def.ghi')).toBe('abc.def.ghi');
    expect(parseBearerToken('Basic foo')).toBeNull();
    // {"sub":"user-1"}
    const payload = Buffer.from(JSON.stringify({ sub: 'user-中文' }), 'utf8').toString('base64url');
    expect(decodeJwtPayloadUnsafe(`hdr.${payload}.sig`)).toEqual({ sub: 'user-中文' });
  });
});
