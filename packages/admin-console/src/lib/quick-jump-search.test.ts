import { describe, expect, test } from 'bun:test';
import { searchConsoleEntities, type QuickJumpSearchDeps } from './quick-jump-search.js';

const mockT = (key: string) => key;

function createMockDeps(): QuickJumpSearchDeps {
  return {
    listUsers: async () => ({
      items: [
        { id: 'u-1', email: 'alice@example.com' },
        { id: 'u-2', email: 'bob@example.com' },
      ],
    }),
    listApplications: async () => ({
      items: [
        {
          client_id: 'app-web',
          client_name: 'Alice Portal',
          client_type: 'public',
        },
      ],
    }),
    listOrganizations: async () => ({
      items: [
        { id: 'org-1', name: 'Acme Workspace', description: 'Alice team org' },
      ],
    }),
    listRoles: async () => ({
      items: [
        { id: 'role-admin', name: 'alice_operator', description: 'Operator role' },
      ],
    }),
    listWebhooks: async () => ({
      items: [
        {
          id: 'wh-1',
          url: 'https://hooks.alice.example.com/events',
          events: ['user.created'],
        },
      ],
    }),
  };
}

describe('QuickJump global entity search', () => {
  test('skips remote search for queries shorter than 2 characters', async () => {
    let called = false;
    const deps = createMockDeps();
    const results = await searchConsoleEntities('a', mockT, undefined, {
      ...deps,
      listUsers: async () => {
        called = true;
        return { items: [], total: 0 };
      },
    });
    expect(results).toEqual([]);
    expect(called).toBe(false);
  });

  test('aggregates users, applications, organizations, roles, and webhooks for matching queries', async () => {
    const results = await searchConsoleEntities('alice', mockT, undefined, createMockDeps());
    expect(results.map((item) => item.id)).toEqual([
      '/users/u-1',
      '/applications/app-web',
      '/organizations/org-1',
      '/roles/role-admin',
      '/webhooks/wh-1',
    ]);
  });

  test('continues returning healthy entity categories when one endpoint rejects', async () => {
    const deps = createMockDeps();
    const results = await searchConsoleEntities('alice', mockT, undefined, {
      ...deps,
      listWebhooks: async () => {
        throw new Error('upstream unavailable');
      },
    });
    expect(results.some((item) => item.id === '/users/u-1')).toBe(true);
    expect(results.some((item) => item.id === '/webhooks/wh-1')).toBe(false);
  });
});
