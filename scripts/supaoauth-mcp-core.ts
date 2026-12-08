import type { SdkEndpointInput, SdkEndpointResult } from '@supauth/shared';
import {
  exportDeclarativeConfig,
  redactConfigSecrets,
  type SupaOAuthConfigClient,
} from './supaoauth-config-core.js';

export const MCP_PROTOCOL_VERSION = '2024-11-05';
export const MCP_SERVER_INFO = {
  name: 'supaoauth-management-mcp',
  version: '0.3.0',
} as const;

export interface SupaOAuthMcpToolClient extends SupaOAuthConfigClient {
  listApplications(): Promise<SdkEndpointResult<'listApplications'>>;
  listOrganizations(
    params?: NonNullable<SdkEndpointInput<'listOrganizations'>['query']>,
  ): Promise<SdkEndpointResult<'listOrganizations'>>;
  listUsers(
    params?: NonNullable<SdkEndpointInput<'listUsers'>['query']>,
  ): Promise<SdkEndpointResult<'listUsers'>>;
  listAuditLogs(
    params?: NonNullable<SdkEndpointInput<'listAuditLogs'>['query']>,
  ): Promise<SdkEndpointResult<'listAuditLogs'>>;
  createApplication(
    data: SdkEndpointInput<'createApplication'>['body'],
  ): Promise<SdkEndpointResult<'createApplication'>>;
  createOrganizationInvitation(
    orgId: string,
    data: SdkEndpointInput<'createOrganizationInvitation'>['body'],
  ): Promise<SdkEndpointResult<'createOrganizationInvitation'>>;
  updateOrganizationMfaPolicy(
    orgId: string,
    data: SdkEndpointInput<'updateOrganizationMfaPolicy'>['body'],
  ): Promise<SdkEndpointResult<'updateOrganizationMfaPolicy'>>;
}

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface McpToolDefinition {
  name: string;
  description: string;
  readOnly: boolean;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
  execute: (
    client: SupaOAuthMcpToolClient,
    args: Record<string, unknown>,
  ) => Promise<unknown>;
}

export interface McpDispatcherOptions {
  readOnly?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function readOptionalString(args: Record<string, unknown>, key: string): string | undefined {
  const raw = args[key];
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'string') {
    throw new McpInvalidParamsError(`Expected "${key}" to be a string.`);
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function readRequiredString(args: Record<string, unknown>, key: string): string {
  const value = readOptionalString(args, key);
  if (!value) {
    throw new McpInvalidParamsError(`Missing required string argument "${key}".`);
  }
  return value;
}

function readOptionalNumber(args: Record<string, unknown>, key: string): number | undefined {
  const raw = args[key];
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    throw new McpInvalidParamsError(`Expected "${key}" to be a finite number.`);
  }
  return raw;
}

function readRequiredBoolean(args: Record<string, unknown>, key: string): boolean {
  const raw = args[key];
  if (typeof raw !== 'boolean') {
    throw new McpInvalidParamsError(`Missing or invalid boolean argument "${key}".`);
  }
  return raw;
}

function readRequiredStringArray(args: Record<string, unknown>, key: string): string[] {
  const raw = args[key];
  if (!isUnknownArray(raw) || raw.length === 0) {
    throw new McpInvalidParamsError(`Missing required non-empty string array "${key}".`);
  }
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || !item.trim()) {
      throw new McpInvalidParamsError(`Every element of "${key}" must be a non-empty string.`);
    }
    out.push(item.trim());
  }
  return out;
}

class McpInvalidParamsError extends Error {}

const MCP_TOOLS: readonly McpToolDefinition[] = [
  {
    name: 'supaoauth_list_applications',
    description: 'List OAuth/OIDC applications registered in SupaOAuth (client secrets redacted).',
    readOnly: true,
    inputSchema: { type: 'object', properties: {} },
    execute: (client) => client.listApplications(),
  },
  {
    name: 'supaoauth_get_sign_in_experience',
    description: 'Read current Sign-In Experience branding, enabled methods, and password policy.',
    readOnly: true,
    inputSchema: { type: 'object', properties: {} },
    execute: (client) => client.getSignInExperience(),
  },
  {
    name: 'supaoauth_list_organizations',
    description: 'List B2B organizations configured in SupaOAuth.',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Optional max results' },
        search: { type: 'string', description: 'Optional name/slug filter' },
      },
    },
    execute: (client, args) => {
      const limit = readOptionalNumber(args, 'limit');
      const search = readOptionalString(args, 'search');
      return client.listOrganizations({
        ...(limit !== undefined ? { limit } : {}),
        ...(search !== undefined ? { search } : {}),
      });
    },
  },
  {
    name: 'supaoauth_list_roles',
    description: 'List RBAC roles configured in SupaOAuth.',
    readOnly: true,
    inputSchema: { type: 'object', properties: {} },
    execute: (client) => client.listRoles(),
  },
  {
    name: 'supaoauth_list_resources',
    description: 'List protected API resources and their permission scopes.',
    readOnly: true,
    inputSchema: { type: 'object', properties: {} },
    execute: (client) => client.listResources(),
  },
  {
    name: 'supaoauth_list_users',
    description: 'List or search SupaOAuth users.',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        page: { type: 'number', description: '1-based page index' },
        limit: { type: 'number', description: 'Page size limit' },
        search: { type: 'string', description: 'Optional search term' },
      },
    },
    execute: (client, args) => {
      const page = readOptionalNumber(args, 'page');
      const limit = readOptionalNumber(args, 'limit');
      const search = readOptionalString(args, 'search');
      return client.listUsers({
        ...(page !== undefined ? { page } : {}),
        ...(limit !== undefined ? { limit } : {}),
        ...(search !== undefined ? { search } : {}),
      });
    },
  },
  {
    name: 'supaoauth_list_webhooks',
    description: 'List registered webhook endpoints (signing secrets redacted).',
    readOnly: true,
    inputSchema: { type: 'object', properties: {} },
    execute: (client) => client.listWebhooks(),
  },
  {
    name: 'supaoauth_list_audit_logs',
    description: 'Read recent SupaOAuth audit log events.',
    readOnly: true,
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: 'Max events to return' },
        event_type: { type: 'string', description: 'Optional event_type filter' },
      },
    },
    execute: (client, args) => {
      const limit = readOptionalNumber(args, 'limit');
      const eventType = readOptionalString(args, 'event_type');
      return client.listAuditLogs({
        ...(limit !== undefined ? { limit } : {}),
        ...(eventType !== undefined ? { event_type: eventType } : {}),
      });
    },
  },
  {
    name: 'supaoauth_export_config',
    description: 'Export full declarative SupaOAuth tenant configuration (secrets redacted).',
    readOnly: true,
    inputSchema: { type: 'object', properties: {} },
    execute: (client) => exportDeclarativeConfig(client),
  },
  {
    name: 'supaoauth_create_application',
    description: 'Create an OAuth/OIDC client application (requires --allow-writes).',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        client_name: { type: 'string' },
        client_type: { type: 'string', enum: ['public', 'confidential'] },
        redirect_uris: { type: 'array', items: { type: 'string' } },
      },
      required: ['redirect_uris'],
    },
    execute: (client, args) => {
      const redirectUris = readRequiredStringArray(args, 'redirect_uris');
      const clientName = readOptionalString(args, 'client_name');
      const rawClientType = readOptionalString(args, 'client_type');
      let clientType: 'public' | 'confidential' | undefined;
      if (rawClientType !== undefined) {
        if (rawClientType !== 'public' && rawClientType !== 'confidential') {
          throw new McpInvalidParamsError('Expected "client_type" to be "public" or "confidential".');
        }
        clientType = rawClientType;
      }
      return client.createApplication({
        redirect_uris: redirectUris,
        ...(clientName !== undefined ? { client_name: clientName } : {}),
        ...(clientType !== undefined ? { client_type: clientType } : {}),
      });
    },
  },
  {
    name: 'supaoauth_invite_organization_member',
    description: 'Create an email invitation for a B2B organization (requires --allow-writes).',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        org_id: { type: 'string' },
        email: { type: 'string' },
        role: { type: 'string' },
      },
      required: ['org_id', 'email'],
    },
    execute: (client, args) => {
      const orgId = readRequiredString(args, 'org_id');
      const email = readRequiredString(args, 'email');
      const role = readOptionalString(args, 'role');
      return client.createOrganizationInvitation(orgId, {
        email,
        ...(role !== undefined ? { role } : {}),
      });
    },
  },
  {
    name: 'supaoauth_update_org_mfa_policy',
    description: 'Update organization-level mandatory MFA policy (requires --allow-writes).',
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        org_id: { type: 'string' },
        require_mfa: { type: 'boolean' },
      },
      required: ['org_id', 'require_mfa'],
    },
    execute: (client, args) => {
      const orgId = readRequiredString(args, 'org_id');
      const requireMfa = readRequiredBoolean(args, 'require_mfa');
      return client.updateOrganizationMfaPolicy(orgId, { require_mfa: requireMfa });
    },
  },
];

const TOOL_MAP = new Map<string, McpToolDefinition>(
  MCP_TOOLS.map((tool) => [tool.name, tool]),
);

export function listMcpTools(options: McpDispatcherOptions = {}): Array<{
  name: string;
  description: string;
  inputSchema: McpToolDefinition['inputSchema'];
  annotations: { readOnlyHint: boolean };
}> {
  const readOnly = options.readOnly ?? true;
  return MCP_TOOLS
    .filter((tool) => !readOnly || tool.readOnly)
    .map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema,
      annotations: { readOnlyHint: tool.readOnly },
    }));
}

export async function handleMcpRequest(
  client: SupaOAuthMcpToolClient,
  request: unknown,
  options: McpDispatcherOptions = {},
): Promise<JsonRpcResponse | null> {
  if (!isRecord(request) || request['jsonrpc'] !== '2.0' || typeof request['method'] !== 'string') {
    return {
      jsonrpc: '2.0',
      id: isRecord(request) && (typeof request['id'] === 'string' || typeof request['id'] === 'number')
        ? request['id']
        : null,
      error: { code: -32600, message: 'Invalid JSON-RPC 2.0 request.' },
    };
  }

  const method = request['method'];
  const rawId = request['id'];
  const id = typeof rawId === 'string' || typeof rawId === 'number' || rawId === null ? rawId : null;

  if (method === 'notifications/initialized') {
    return null;
  }

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: MCP_SERVER_INFO,
      },
    };
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        tools: listMcpTools(options),
      },
    };
  }

  if (method === 'tools/call') {
    const params = request['params'];
    if (!isRecord(params) || typeof params['name'] !== 'string') {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: 'tools/call requires params.name.' },
      };
    }

    const tool = TOOL_MAP.get(params['name']);
    if (!tool) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32601, message: `Unknown MCP tool: ${params['name']}` },
      };
    }

    const readOnly = options.readOnly ?? true;
    if (readOnly && !tool.readOnly) {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [
            {
              type: 'text',
              text: `Write tool "${tool.name}" is blocked in read-only mode. Restart MCP server with --allow-writes to enable mutations.`,
            },
          ],
        },
      };
    }

    const rawArgs = params['arguments'] === undefined ? {} : params['arguments'];
    if (!isRecord(rawArgs)) {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32602, message: 'Tool arguments must be a JSON object.' },
      };
    }

    try {
      const output = await tool.execute(client, rawArgs);
      const safeOutput = redactConfigSecrets(output);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          content: [
            {
              type: 'text',
              text: JSON.stringify(safeOutput, null, 2),
            },
          ],
        },
      };
    } catch (error) {
      if (error instanceof McpInvalidParamsError) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: -32602, message: error.message },
        };
      }
      const message = error instanceof Error ? error.message : String(error);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          isError: true,
          content: [{ type: 'text', text: message }],
        },
      };
    }
  }

  if (id === null) {
    return null;
  }

  return {
    jsonrpc: '2.0',
    id,
    error: { code: -32601, message: `Unsupported MCP method: ${method}` },
  };
}
