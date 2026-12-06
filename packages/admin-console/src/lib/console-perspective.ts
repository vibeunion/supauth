export type ConsolePerspective = 'overview' | 'developer' | 'security';

export interface PerspectiveQuickAction {
  id: string;
  path: '/applications' | '/users' | '/organizations' | '/connectors' | '/security' | '/mfa' | '/enterprise-sso' | '/customize-jwt' | '/webhooks' | '/audit-logs' | '/sign-in-experience' | '/get-started';
  labelKey: string;
  descKey: string;
}

export interface PerspectiveSectionDefaults {
  showOidcEndpoints: boolean;
  showProtocolCapabilities: boolean;
  showAllCapabilitiesInline: boolean;
  prioritizeCompatibilityAlert: boolean;
  quickActions: readonly PerspectiveQuickAction[];
}

export const CONSOLE_PERSPECTIVES: readonly { id: ConsolePerspective; labelKey: string }[] = Object.freeze([
  { id: 'overview', labelKey: 'dashboard.perspective.overview' },
  { id: 'developer', labelKey: 'dashboard.perspective.developer' },
  { id: 'security', labelKey: 'dashboard.perspective.security' },
]);

const PERSPECTIVE_STORAGE_KEY = 'supaoauth.admin.console-perspective.v1';

const QUICK_ACTIONS_BY_ID: Readonly<Record<string, PerspectiveQuickAction>> = {
  applications: {
    id: 'applications',
    path: '/applications',
    labelKey: 'dashboard.quickAction.applications.label',
    descKey: 'dashboard.quickAction.applications.desc',
  },
  users: {
    id: 'users',
    path: '/users',
    labelKey: 'dashboard.quickAction.users.label',
    descKey: 'dashboard.quickAction.users.desc',
  },
  connectors: {
    id: 'connectors',
    path: '/connectors',
    labelKey: 'dashboard.quickAction.connectors.label',
    descKey: 'dashboard.quickAction.connectors.desc',
  },
  signInExperience: {
    id: 'signInExperience',
    path: '/sign-in-experience',
    labelKey: 'dashboard.quickAction.signInExperience.label',
    descKey: 'dashboard.quickAction.signInExperience.desc',
  },
  customizeJwt: {
    id: 'customizeJwt',
    path: '/customize-jwt',
    labelKey: 'dashboard.quickAction.customizeJwt.label',
    descKey: 'dashboard.quickAction.customizeJwt.desc',
  },
  webhooks: {
    id: 'webhooks',
    path: '/webhooks',
    labelKey: 'dashboard.quickAction.webhooks.label',
    descKey: 'dashboard.quickAction.webhooks.desc',
  },
  getStarted: {
    id: 'getStarted',
    path: '/get-started',
    labelKey: 'dashboard.quickAction.getStarted.label',
    descKey: 'dashboard.quickAction.getStarted.desc',
  },
  security: {
    id: 'security',
    path: '/security',
    labelKey: 'dashboard.quickAction.security.label',
    descKey: 'dashboard.quickAction.security.desc',
  },
  mfa: {
    id: 'mfa',
    path: '/mfa',
    labelKey: 'dashboard.quickAction.mfa.label',
    descKey: 'dashboard.quickAction.mfa.desc',
  },
  enterpriseSso: {
    id: 'enterpriseSso',
    path: '/enterprise-sso',
    labelKey: 'dashboard.quickAction.enterpriseSso.label',
    descKey: 'dashboard.quickAction.enterpriseSso.desc',
  },
  auditLogs: {
    id: 'auditLogs',
    path: '/audit-logs',
    labelKey: 'dashboard.quickAction.auditLogs.label',
    descKey: 'dashboard.quickAction.auditLogs.desc',
  },
};

const QUICK_ACTION_ORDER: Readonly<Record<ConsolePerspective, readonly string[]>> = {
  overview: ['applications', 'users', 'connectors', 'signInExperience', 'auditLogs'],
  developer: ['applications', 'customizeJwt', 'webhooks', 'getStarted', 'connectors'],
  security: ['security', 'mfa', 'enterpriseSso', 'auditLogs', 'users'],
};

export function isConsolePerspective(value: unknown): value is ConsolePerspective {
  return value === 'overview' || value === 'developer' || value === 'security';
}

/**
 * Recommends an initial focus perspective from roles/permissions without
 * restricting users from switching views or expanding full technical details.
 */
export function recommendedPerspective(
  roles: readonly string[] = [],
  permissions: readonly string[] = [],
): ConsolePerspective {
  const normalizedRoles = new Set(roles.map((role) => role.toLowerCase()));
  if (normalizedRoles.has('owner') || normalizedRoles.has('admin') || permissions.includes('*')) {
    return 'overview';
  }
  const hasAuditOrSecurity = permissions.some((perm) =>
    perm.startsWith('audit.') || perm.startsWith('audit:') || perm.startsWith('security.') || perm.startsWith('security:'),
  );
  const hasAppOrDev = permissions.some((perm) =>
    perm.startsWith('applications.') || perm.startsWith('applications:') || perm.startsWith('webhooks.') || perm.startsWith('webhooks:'),
  );
  if (hasAuditOrSecurity && !hasAppOrDev) return 'security';
  if (normalizedRoles.has('member') || (hasAppOrDev && !normalizedRoles.has('viewer'))) return 'developer';
  return 'overview';
}

export function perspectiveSectionDefaults(perspective: ConsolePerspective): PerspectiveSectionDefaults {
  const order = QUICK_ACTION_ORDER[perspective];
  const quickActions = order
    .map((id) => QUICK_ACTIONS_BY_ID[id])
    .filter((entry): entry is PerspectiveQuickAction => Boolean(entry));

  return {
    showOidcEndpoints: perspective === 'developer',
    showProtocolCapabilities: false,
    showAllCapabilitiesInline: false,
    prioritizeCompatibilityAlert: perspective === 'security',
    quickActions,
  };
}

/**
 * Returns non-restrictive default sidebar collapse hints tailored to the active perspective.
 * Active routes and manual user toggles always remain expandable.
 */
export function perspectiveCollapsedNavSections(
  perspective: ConsolePerspective,
): Record<string, boolean> {
  if (perspective === 'developer') {
    return {
      'nav.section.users': true,
      'nav.section.tenant': true,
    };
  }
  if (perspective === 'security') {
    return {
      'nav.section.tenant': true,
    };
  }
  return {};
}

export function readStoredPerspective(): ConsolePerspective | null {
  try {
    if (typeof globalThis.localStorage === 'undefined') return null;
    const raw = globalThis.localStorage.getItem(PERSPECTIVE_STORAGE_KEY);
    return isConsolePerspective(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function writeStoredPerspective(perspective: ConsolePerspective): void {
  try {
    if (typeof globalThis.localStorage === 'undefined') return;
    globalThis.localStorage.setItem(PERSPECTIVE_STORAGE_KEY, perspective);
  } catch {
    // Ignore storage quota / private-mode errors gracefully.
  }
}
