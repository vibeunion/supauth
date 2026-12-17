import {
  createQueryKey,
  invalidateByTags,
  type QueryClientLike,
  type QueryKey,
} from '@supacloud/query';
import {
  createSvelteCommandScope,
  describeAuthzDenial,
  formatAuthzDiagnosticTicket,
  parseAuthzDeniedPayload,
  type AuthzDenialView,
  type SvelteAuthzExplanation,
  type SvelteAuthzLocale,
} from '@supacloud/app-svelte';
import { createCommandScope, type CommandScope } from '@supacloud/contracts/client';
import type { Readable } from 'svelte/store';

export const SUPAUTH_ADMIN_QUERY_TAGS = Object.freeze({
  applications: 'supauth:applications',
  users: 'supauth:users',
  organizations: 'supauth:organizations',
  roles: 'supauth:roles',
  permissions: 'supauth:permissions',
  connectors: 'supauth:connectors',
  webhooks: 'supauth:webhooks',
  auditLogs: 'supauth:audit-logs',
  tenantSettings: 'supauth:tenant-settings',
  applicationDetail: (appId: string) => `supauth:application:${appId}`,
  userDetail: (userId: string) => `supauth:user:${userId}`,
  organizationDetail: (orgId: string) => `supauth:organization:${orgId}`,
  roleDetail: (roleId: string) => `supauth:role:${roleId}`,
});

export interface SupAuthAdminIdentityScope {
  readonly projectRef?: string;
  readonly tenantId?: string;
  readonly actorId?: string;
}

export function createSupAuthAdminQueryKeyPrefix(
  scope: SupAuthAdminIdentityScope = {},
): readonly [string, string, string, string] {
  return [
    'supaoauth-admin',
    scope.projectRef?.trim() || 'default',
    scope.tenantId?.trim() || 'default',
    scope.actorId?.trim() || 'anonymous',
  ] as const;
}

export function createSupAuthAdminQueryKeys(scope: SupAuthAdminIdentityScope = {}) {
  const prefix = createSupAuthAdminQueryKeyPrefix(scope);
  return Object.freeze({
    prefix,
    applications: (filters?: Readonly<Record<string, unknown>>): QueryKey =>
      createQueryKey('applications.list', filters, prefix),
    applicationDetail: (appId: string): QueryKey =>
      createQueryKey('applications.detail', { appId }, prefix),
    users: (filters?: Readonly<Record<string, unknown>>): QueryKey =>
      createQueryKey('users.list', filters, prefix),
    userDetail: (userId: string): QueryKey =>
      createQueryKey('users.detail', { userId }, prefix),
    organizations: (filters?: Readonly<Record<string, unknown>>): QueryKey =>
      createQueryKey('organizations.list', filters, prefix),
    organizationDetail: (orgId: string): QueryKey =>
      createQueryKey('organizations.detail', { orgId }, prefix),
    roles: (filters?: Readonly<Record<string, unknown>>): QueryKey =>
      createQueryKey('rbac.roles', filters, prefix),
    roleDetail: (roleId: string): QueryKey =>
      createQueryKey('rbac.roleDetail', { roleId }, prefix),
    connectors: (): QueryKey =>
      createQueryKey('connectors.list', undefined, prefix),
    webhooks: (): QueryKey =>
      createQueryKey('webhooks.list', undefined, prefix),
    auditLogs: (filters?: Readonly<Record<string, unknown>>): QueryKey =>
      createQueryKey('platform.auditLogs', filters, prefix),
    tenantSettings: (): QueryKey =>
      createQueryKey('platform.tenantSettings', undefined, prefix),
  });
}

export function invalidateSupAuthAdminTags(
  queryClient: QueryClientLike,
  tags: string | readonly string[],
  scope?: SupAuthAdminIdentityScope,
): Promise<void> {
  const expectedPrefix: QueryKey | undefined = scope
    ? ['supacloud', ...createSupAuthAdminQueryKeyPrefix(scope)]
    : undefined;
  if (!expectedPrefix) {
    return invalidateByTags(queryClient, tags);
  }
  const scopedClient: QueryClientLike = {
    invalidateQueries(filters) {
      const upstreamPredicate = filters.predicate;
      return queryClient.invalidateQueries({
        ...filters,
        queryKey: expectedPrefix,
        predicate(query) {
          const key = query.queryKey;
          const prefixMatches = Array.isArray(key)
            && expectedPrefix.every((segment, index) => key[index] === segment);
          if (!prefixMatches) return false;
          return upstreamPredicate ? upstreamPredicate(query) : true;
        },
      });
    },
  };
  return invalidateByTags(scopedClient, tags, expectedPrefix);
}

export function createSupAuthAdminCommandScope(options?: {
  readonly target?: Readable<string>;
  onNavigate?(invalidate: () => void): void | (() => void);
}): CommandScope {
  try {
    return createSvelteCommandScope(options);
  } catch {
    const scope = createCommandScope();
    let initialized = false;
    let currentTarget = '';
    options?.target?.subscribe((next) => {
      if (initialized && next !== currentTarget) {
        scope.invalidate();
      }
      currentTarget = next;
      initialized = true;
    });
    options?.onNavigate?.(() => scope.invalidate());
    return scope;
  }
}

export interface SupAuthAdminDenialDiagnostic {
  readonly explanation: SvelteAuthzExplanation;
  readonly view: AuthzDenialView;
  readonly ticket: string;
}

export function resolveSupAuthAdminDenial(
  payload: unknown,
  options: {
    readonly locale?: SvelteAuthzLocale;
    readonly requestId?: string;
    readonly permission?: string;
    readonly domainType?: string;
    readonly domainId?: string;
  } = {},
): SupAuthAdminDenialDiagnostic | null {
  const explanation = parseAuthzDeniedPayload(payload, {
    ...(options.requestId !== undefined ? { requestId: options.requestId } : {}),
    ...(options.permission !== undefined ? { permission: options.permission } : {}),
    ...(options.domainType !== undefined ? { domainType: options.domainType } : {}),
    ...(options.domainId !== undefined ? { domainId: options.domainId } : {}),
  });
  if (!explanation) return null;
  const locale = options.locale ?? 'zh-CN';
  const view = describeAuthzDenial(explanation, { locale });
  const ticket = formatAuthzDiagnosticTicket(explanation, locale);
  return { explanation, view, ticket };
}
