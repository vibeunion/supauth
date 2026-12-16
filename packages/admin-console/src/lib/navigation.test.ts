import { describe, expect, it } from 'bun:test';
import {
  buildConsoleCommandActions,
  buildConsoleQuickJumpItems,
  filterAuthorizedConsoleActions,
  isConsoleActionAuthorized,
  isNavigationEntryActive,
  navigationSections,
  resolveConsoleBreadcrumbs,
  resolveConsolePath,
} from './navigation.js';

describe('admin navigation', () => {
  it('keeps the Logto section order and visible entry count', () => {
    expect(navigationSections.map((navigationSection) => navigationSection.labelKey)).toEqual([
      'nav.section.overview',
      'nav.section.authentication',
      'nav.section.authorization',
      'nav.section.users',
      'nav.section.developer',
      'nav.section.tenant',
    ]);
    expect(navigationSections.flatMap((navigationSection) => navigationSection.entries.map((navigationEntry) => navigationEntry.path))).toEqual([
      '/get-started',
      '/dashboard',
      '/applications',
      '/sign-in-experience',
      '/mfa',
      '/connectors',
      '/enterprise-sso',
      '/security',
      '/api-resources',
      '/roles',
      '/organization-template',
      '/organizations',
      '/users',
      '/customize-jwt',
      '/webhooks',
      '/audit-logs',
      '/tenant-settings',
    ]);
  });

  it('marks nested routes active without matching sibling prefixes', () => {
    expect(isNavigationEntryActive('/admin/applications/client-1/settings', '/admin', '/applications')).toBe(true);
    expect(isNavigationEntryActive('/admin/applications-other', '/admin', '/applications')).toBe(false);
    expect(isNavigationEntryActive('/admin/dashboard/', '/admin', '/dashboard')).toBe(true);
  });

  it('resolves dynamic resource paths within the configured console base', () => {
    expect(resolveConsolePath('/applications/client%2F1/settings?tab=details#fields', '/admin'))
      .toBe('/admin/applications/client%2F1/settings?tab=details#fields');
    expect(resolveConsolePath('/dashboard', '')).toBe('/dashboard');
    expect(resolveConsolePath('/../dashboard', '/admin')).toBe('/admin/dashboard');
  });

  it('rejects external, relative and browser-normalized network paths', () => {
    for (const path of ['https://example.invalid', '//example.invalid', '/\\example.invalid', 'dashboard', '/\n/example.invalid']) {
      expect(() => resolveConsolePath(path, '/admin')).toThrow(TypeError);
    }
  });

  it('resolves breadcrumbs and quick-jump palette items for all canonical routes', () => {
    const tr = (key: string) => key;
    expect(resolveConsoleBreadcrumbs('/admin/applications/app-123/settings', '/admin', tr)).toEqual([
      { label: 'nav.section.authentication' },
      { label: 'nav.applications', href: '/admin/applications' },
      { label: 'detail.settings' },
    ]);
    expect(resolveConsoleBreadcrumbs('/admin/applications/app-123/guide', '/admin', tr)).toEqual([
      { label: 'nav.section.authentication' },
      { label: 'nav.applications', href: '/admin/applications' },
      { label: 'detail.guide' },
    ]);
    expect(resolveConsoleBreadcrumbs('/admin/dashboard', '/admin', tr)).toEqual([
      { label: 'nav.section.overview' },
      { label: 'nav.dashboard' },
    ]);

    const items = buildConsoleQuickJumpItems('/admin', tr);
    expect(items).toHaveLength(17);
    expect(items[0]).toEqual({
      id: '/get-started',
      label: 'nav.getStarted',
      category: 'nav.section.overview',
      description: '/admin/get-started',
    });
  });

  it('resolves 3-level detail breadcrumbs across dynamic admin routes and command actions', () => {
    const tr = (key: string) => key;
    expect(resolveConsoleBreadcrumbs('/admin/users/usr-1/roles', '/admin', tr)).toEqual([
      { label: 'nav.section.users' },
      { label: 'nav.users', href: '/admin/users' },
      { label: 'detail.roles' },
    ]);
    expect(resolveConsoleBreadcrumbs('/admin/roles/role-1/permissions', '/admin', tr)).toEqual([
      { label: 'nav.section.authorization' },
      { label: 'nav.roles', href: '/admin/roles' },
      { label: 'detail.permissions' },
    ]);
    expect(resolveConsoleBreadcrumbs('/admin/webhooks/wh-1/deliveries', '/admin', tr)).toEqual([
      { label: 'nav.section.developer' },
      { label: 'nav.webhooks', href: '/admin/webhooks' },
      { label: 'nav.tab.deliveries' },
    ]);
    expect(resolveConsoleBreadcrumbs('/admin/api-resources/res-1/general', '/admin', tr)).toEqual([
      { label: 'nav.section.authorization' },
      { label: 'nav.resources', href: '/admin/api-resources' },
      { label: 'detail.general' },
    ]);
    expect(resolveConsoleBreadcrumbs('/admin/enterprise-sso/sso-1/connection', '/admin', tr)).toEqual([
      { label: 'nav.section.authentication' },
      { label: 'nav.enterpriseSso', href: '/admin/enterprise-sso' },
      { label: 'detail.connection' },
    ]);
    expect(resolveConsoleBreadcrumbs('/admin/organizations/org-1/settings', '/admin', tr)).toEqual([
      { label: 'nav.section.users' },
      { label: 'nav.organizations', href: '/admin/organizations' },
      { label: 'detail.settings' },
    ]);
    expect(resolveConsoleBreadcrumbs('/admin/audit-logs/log-42', '/admin', tr)).toEqual([
      { label: 'nav.section.developer' },
      { label: 'nav.audit', href: '/admin/audit-logs' },
      { label: 'log-42' },
    ]);

    const actions = buildConsoleCommandActions('/admin', tr);
    expect(actions.map((action) => action.id)).toEqual([
      'action:new-application',
      'action:new-user',
      'action:new-role',
      'action:toggle-locale',
      'action:shortcuts',
    ]);
  });

  it('deduplicates adjacent section and entry breadcrumb labels when a translator returns identical text', () => {
    const duplicateSectionTr = (key: string) =>
      key === 'nav.section.users' || key === 'nav.users' ? 'Users' : key;
    expect(resolveConsoleBreadcrumbs('/admin/users', '/admin', duplicateSectionTr)).toEqual([
      { label: 'Users' },
    ]);
    expect(resolveConsoleBreadcrumbs('/admin/users/usr-1/roles', '/admin', duplicateSectionTr)).toEqual([
      { label: 'Users', href: '/admin/users' },
      { label: 'detail.roles' },
    ]);
  });

  it('filters Quick Jump creation commands against SVAdmin synchronous AccessMap', () => {
    const tr = (key: string) => key;
    const actions = buildConsoleCommandActions('/admin', tr);

    expect(filterAuthorizedConsoleActions(actions, null).map((action) => action.id)).toEqual([
      'action:new-application',
      'action:new-user',
      'action:new-role',
      'action:toggle-locale',
      'action:shortcuts',
    ]);

    const auditorAccess = { 'audit:list': true, 'audit:show': true };
    expect(filterAuthorizedConsoleActions(actions, auditorAccess).map((action) => action.id)).toEqual([
      'action:toggle-locale',
      'action:shortcuts',
    ]);
    expect(isConsoleActionAuthorized('action:new-application', auditorAccess)).toBe(false);
    expect(isConsoleActionAuthorized('action:toggle-locale', auditorAccess)).toBe(true);

    const appAndRoleAdminAccess = {
      'applications:create': true,
      'roles:create': () => true,
    };
    expect(filterAuthorizedConsoleActions(actions, appAndRoleAdminAccess).map((action) => action.id)).toEqual([
      'action:new-application',
      'action:new-role',
      'action:toggle-locale',
      'action:shortcuts',
    ]);
  });
});
