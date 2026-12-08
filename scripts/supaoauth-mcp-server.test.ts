import { describe, expect, mock, test } from 'bun:test';
import { responses } from '../packages/sdks/typescript/src/__tests__/domain-fixtures.js';
import { handleMcpRequest, listMcpTools, type SupaOAuthMcpToolClient } from './supaoauth-mcp-core.js';

function createMockClient() {
  const updateOrganizationMfaPolicy = mock<SupaOAuthMcpToolClient['updateOrganizationMfaPolicy']>(async (orgId, body) => ({
    ...responses.updateOrganizationMfaPolicy,
    organization_id: orgId,
    require_mfa: body.require_mfa,
  }));

  const client: SupaOAuthMcpToolClient = {
    listApplications: mock(async () => ({
      items: [
        {
          ...responses.getApplication,
          client_id: 'app-one',
          client_name: 'Portal',
          client_type: 'confidential',
          client_secret: 'super-secret-value',
          redirect_uris: ['https://app.example.test/callback'],
        },
      ],
      total: 1,
    })),
    getSignInExperience: mock(async () => responses.getSignInExperience),
    getSignInExperienceLegal: mock(async () => responses.getSignInExperienceLegal),
    updateSignInExperience: mock(async () => responses.updateSignInExperience),
    updateSignInExperienceLegal: mock(async () => responses.updateSignInExperienceLegal),
    getCustomAccessTokenPolicy: mock(async () => responses.getCustomAccessTokenPolicy),
    updateCustomAccessTokenPolicy: mock(async () => responses.updateCustomAccessTokenPolicy),
    listOrganizations: mock(async () => responses.listOrganizations),
    listRoles: mock(async () => responses.listRoles),
    createRole: mock(async () => responses.createRole),
    updateRole: mock(async () => responses.updateRole),
    listResources: mock(async () => responses.listResources),
    createResource: mock(async () => responses.createResource),
    listUsers: mock(async () => responses.listUsers),
    listWebhooks: mock(async () => ({
      items: [
        {
          ...responses.getWebhook,
          id: 'hook-one',
          url: 'https://hooks.example.test',
          secret: 'whsec_secret',
          events: [],
          enabled: true,
        },
      ],
      total: 1,
    })),
    createWebhook: mock(async () => responses.createWebhook),
    updateWebhook: mock(async () => responses.updateWebhook),
    listEnterpriseSSOConfigs: mock(async () => responses.listEnterpriseSSOConfigs),
    createEnterpriseSSOConfig: mock(async () => responses.createEnterpriseSSOConfig),
    listTenantConfigs: mock(async () => responses.listTenantConfigs),
    upsertTenantConfig: mock(async () => responses.upsertTenantConfig),
    listAuditLogs: mock(async () => responses.listAuditLogs),
    createApplication: mock<SupaOAuthMcpToolClient['createApplication']>(async (body) => ({
      ...responses.createApplication,
      client_id: 'app-created',
      client_name: body.client_name ?? 'Created App',
      client_secret: 'created-secret-never-shown',
      redirect_uris: body.redirect_uris,
    })),
    createOrganizationInvitation: mock<SupaOAuthMcpToolClient['createOrganizationInvitation']>(async (_orgId, body) => ({
      ...responses.createOrganizationInvitation,
      email: body.email,
      ...(body.role !== undefined ? { role: body.role } : {}),
    })),
    updateOrganizationMfaPolicy,
  };

  return { client, updateOrganizationMfaPolicy };
}

describe('SupaOAuth Management MCP Server', () => {
  test('handles initialize and notifications/initialized', async () => {
    const { client } = createMockClient();
    const initRes = await handleMcpRequest(client, { jsonrpc: '2.0', id: 1, method: 'initialize' });
    expect(initRes).toMatchObject({
      jsonrpc: '2.0',
      id: 1,
      result: {
        serverInfo: { name: 'supaoauth-management-mcp' },
      },
    });
    const notifyRes = await handleMcpRequest(client, { jsonrpc: '2.0', method: 'notifications/initialized' });
    expect(notifyRes).toBeNull();
  });

  test('defaults to read-only tools and redacts client/webhook secrets', async () => {
    const { client } = createMockClient();
    expect(listMcpTools()).toHaveLength(9);
    expect(listMcpTools({ readOnly: false })).toHaveLength(12);

    const listRes = await handleMcpRequest(client, {
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'supaoauth_list_applications', arguments: {} },
    });
    expect(listRes?.error).toBeUndefined();
    const text = (listRes?.result as { content: Array<{ text: string }> }).content[0]?.text ?? '';
    expect(text).toContain('app-one');
    expect(text).not.toContain('super-secret-value');
  });

  test('blocks write tools when readOnly is enabled and allows them when --allow-writes is enabled', async () => {
    const { client, updateOrganizationMfaPolicy } = createMockClient();
    const blocked = await handleMcpRequest(client, {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'supaoauth_update_org_mfa_policy',
        arguments: { org_id: 'org-one', require_mfa: true },
      },
    });
    expect((blocked?.result as { isError?: boolean }).isError).toBe(true);
    expect(updateOrganizationMfaPolicy).not.toHaveBeenCalled();

    const allowed = await handleMcpRequest(
      client,
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'supaoauth_update_org_mfa_policy',
          arguments: { org_id: 'org-one', require_mfa: true },
        },
      },
      { readOnly: false },
    );
    expect(updateOrganizationMfaPolicy).toHaveBeenCalledTimes(1);
    const text = (allowed?.result as { content: Array<{ text: string }> }).content[0]?.text ?? '';
    expect(text).toContain('"require_mfa": true');
  });

  test('validates tool parameters and unknown tools cleanly', async () => {
    const { client } = createMockClient();
    const invalid = await handleMcpRequest(
      client,
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: {
          name: 'supaoauth_create_application',
          arguments: { client_name: 'BadApp' },
        },
      },
      { readOnly: false },
    );
    expect(invalid?.error?.code).toBe(-32602);

    const unknown = await handleMcpRequest(client, {
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: { name: 'supaoauth_nonexistent' },
    });
    expect(unknown?.error?.code).toBe(-32601);
  });
});
