import { listApplications } from '#lib/api/applications.js';
import { listOrganizations } from '#lib/api/organizations.js';
import { listRoles } from '#lib/api/rbac.js';
import { listUsers } from '#lib/api/users.js';
import { listWebhooks } from '#lib/api/webhooks.js';
import type { AdminRequestOptions } from '#lib/admin-api.js';

export interface QuickJumpItem {
  id: string;
  label: string;
  category?: string;
  description?: string;
  shortcut?: string;
}

export interface QuickJumpSearchDeps {
  listUsers: (
    params: { limit?: number; search?: string },
    options?: AdminRequestOptions,
  ) => Promise<{ items: ReadonlyArray<{ id: string; email?: string | null; phone?: string | null }> }>;
  listApplications: (
    options?: AdminRequestOptions,
  ) => Promise<{ items: ReadonlyArray<{ client_id: string; client_name?: string | null; client_type?: string | null }> }>;
  listOrganizations: (
    params: { limit?: number },
    options?: AdminRequestOptions,
  ) => Promise<{ items: ReadonlyArray<{ id: string; name: string; description?: string | null }> }>;
  listRoles: (
    options?: AdminRequestOptions,
  ) => Promise<{ items: ReadonlyArray<{ id: string; name: string; description?: string | null }> }>;
  listWebhooks: (
    options?: AdminRequestOptions,
  ) => Promise<{ items: ReadonlyArray<{ id: string; url: string; events: ReadonlyArray<string> }> }>;
}

const defaultDeps: QuickJumpSearchDeps = {
  listUsers,
  listApplications,
  listOrganizations,
  listRoles,
  listWebhooks,
};

const MAX_ENTITY_RESULTS = 4;

function matchesQuery(needle: string, ...fields: Array<string | null | undefined>): boolean {
  for (const value of fields) {
    if (value && value.toLowerCase().includes(needle)) return true;
  }
  return false;
}

export async function searchConsoleEntities(
  rawQuery: string,
  t: (key: string) => string,
  signal?: AbortSignal,
  deps: QuickJumpSearchDeps = defaultDeps,
): Promise<QuickJumpItem[]> {
  const query = rawQuery.trim();
  if (query.length < 2) return [];
  const needle = query.toLowerCase();
  const options: AdminRequestOptions = signal ? { signal } : {};

  const [usersResult, appsResult, orgsResult, rolesResult, webhooksResult] = await Promise.allSettled([
    deps.listUsers({ limit: 8, search: query }, options),
    deps.listApplications(options),
    deps.listOrganizations({ limit: 30 }, options),
    deps.listRoles(options),
    deps.listWebhooks(options),
  ]);

  if (signal?.aborted) return [];

  const results: QuickJumpItem[] = [];

  if (usersResult.status === 'fulfilled') {
    const category = t('nav.users');
    for (const user of usersResult.value.items
      .filter((entry) => matchesQuery(needle, entry.email, entry.phone, entry.id))
      .slice(0, MAX_ENTITY_RESULTS)) {
      const label = user.email || user.phone || user.id;
      results.push({
        id: `/users/${encodeURIComponent(user.id)}`,
        label,
        category,
        description: user.id,
      });
    }
  }

  if (appsResult.status === 'fulfilled') {
    const category = t('nav.applications');
    for (const app of appsResult.value.items
      .filter((entry) => matchesQuery(needle, entry.client_name, entry.client_id, entry.client_type))
      .slice(0, MAX_ENTITY_RESULTS)) {
      results.push({
        id: `/applications/${encodeURIComponent(app.client_id)}`,
        label: app.client_name || app.client_id,
        category,
        description: `${app.client_type || 'oauth'} · ${app.client_id}`,
      });
    }
  }

  if (orgsResult.status === 'fulfilled') {
    const category = t('nav.organizations');
    for (const org of orgsResult.value.items
      .filter((entry) => matchesQuery(needle, entry.name, entry.description, entry.id))
      .slice(0, MAX_ENTITY_RESULTS)) {
      results.push({
        id: `/organizations/${encodeURIComponent(org.id)}`,
        label: org.name,
        category,
        description: org.description || org.id,
      });
    }
  }

  if (rolesResult.status === 'fulfilled') {
    const category = t('nav.roles');
    for (const role of rolesResult.value.items
      .filter((entry) => matchesQuery(needle, entry.name, entry.description, entry.id))
      .slice(0, MAX_ENTITY_RESULTS)) {
      results.push({
        id: `/roles/${encodeURIComponent(role.id)}`,
        label: role.name,
        category,
        description: role.description || role.id,
      });
    }
  }

  if (webhooksResult.status === 'fulfilled') {
    const category = t('nav.webhooks');
    for (const webhook of webhooksResult.value.items
      .filter((entry) => matchesQuery(needle, entry.url, entry.id, ...entry.events))
      .slice(0, MAX_ENTITY_RESULTS)) {
      results.push({
        id: `/webhooks/${encodeURIComponent(webhook.id)}`,
        label: webhook.url,
        category,
        description: webhook.events.slice(0, 2).join(', ') || webhook.id,
      });
    }
  }

  return results;
}
