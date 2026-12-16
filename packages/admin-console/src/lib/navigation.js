// 这些浏览器路由只定义控制台信息架构，不能派生或替代 /api/v1 管理接口。
export const navigationSections = [
  {
    labelKey: 'nav.section.overview',
    entries: [
      { path: '/get-started', labelKey: 'nav.getStarted', icon: '✦' },
      { path: '/dashboard', labelKey: 'nav.dashboard', icon: '◉' },
    ],
  },
  {
    labelKey: 'nav.section.authentication',
    entries: [
      { path: '/applications', labelKey: 'nav.applications', icon: '⬡' },
      { path: '/sign-in-experience', labelKey: 'nav.signInExperience', icon: '◌' },
      { path: '/mfa', labelKey: 'nav.mfa', icon: '⌁' },
      { path: '/connectors', labelKey: 'nav.connectors', icon: '⊕' },
      { path: '/enterprise-sso', labelKey: 'nav.enterpriseSso', icon: '⇄' },
      { path: '/security', labelKey: 'nav.security', icon: '◇' },
    ],
  },
  {
    labelKey: 'nav.section.authorization',
    entries: [
      { path: '/api-resources', labelKey: 'nav.resources', icon: '◆' },
      { path: '/roles', labelKey: 'nav.roles', icon: '★' },
      { path: '/organization-template', labelKey: 'nav.orgTemplates', icon: '▦' },
    ],
  },
  {
    labelKey: 'nav.section.users',
    entries: [
      { path: '/organizations', labelKey: 'nav.organizations', icon: '⬢' },
      { path: '/users', labelKey: 'nav.users', icon: '⊙' },
    ],
  },
  {
    labelKey: 'nav.section.developer',
    entries: [
      { path: '/customize-jwt', labelKey: 'nav.customizeJwt', icon: '⌘' },
      { path: '/webhooks', labelKey: 'nav.webhooks', icon: '↗' },
      { path: '/audit-logs', labelKey: 'nav.audit', icon: '≡' },
    ],
  },
  {
    labelKey: 'nav.section.tenant',
    entries: [
      { path: '/tenant-settings', labelKey: 'nav.tenantSettings', icon: '⚙' },
    ],
  },
];

/**
 * @param {string} currentPath
 * @param {string} basePath
 * @param {string} entryPath
 */
export function isNavigationEntryActive(currentPath, basePath, entryPath) {
  const canonicalPath = `${basePath}${entryPath}`.replace(/\/$/, '') || '/';
  const normalizedCurrentPath = currentPath.replace(/\/$/, '') || '/';
  return normalizedCurrentPath === canonicalPath || normalizedCurrentPath.startsWith(`${canonicalPath}/`);
}

/**
 * 动态资源路径不伪装成编译期 RouteId；只允许控制台内的绝对路径。
 * @param {string} path
 * @param {string} basePath
 */
export function resolveConsolePath(path, basePath) {
  if (!path.startsWith("/") || path.startsWith("//") || /[\\\u0000-\u0020]/.test(path)) {
    throw new TypeError("Expected an absolute console path");
  }
  const url = new URL(path, "https://supauth.invalid");
  return `${basePath}${url.pathname}${url.search}${url.hash}`;
}

/**
 * @param {string} currentPath
 * @param {string} basePath
 */
export function stripConsoleBasePath(currentPath, basePath) {
  const normalizedBase = basePath.replace(/\/$/, "");
  const normalizedPath = currentPath.replace(/\/$/, "") || "/";
  if (!normalizedBase) return normalizedPath;
  if (normalizedPath === normalizedBase) return "/";
  return normalizedPath.startsWith(`${normalizedBase}/`)
    ? normalizedPath.slice(normalizedBase.length) || "/"
    : normalizedPath;
}

/** @type {Record<string, string>} */
export const DETAIL_SEGMENT_LABEL_KEYS = {
  settings: "detail.settings",
  guide: "detail.guide",
  roles: "detail.roles",
  logs: "detail.logs",
  branding: "signIn.tab.branding",
  permissions: "detail.permissions",
  organizations: "detail.organizations",
  grants: "detail.grants",
  members: "detail.members",
  invitations: "nav.tab.invitations",
  general: "detail.general",
  deliveries: "nav.tab.deliveries",
  connection: "detail.connection",
  experience: "detail.experience",
  password: "detail.password",
  captcha: "detail.captcha",
  blocklist: "detail.blocklist",
  advanced: "tenant.tab.advanced",
  domains: "tenant.tab.domains",
  "oidc-configs": "tenant.tab.oidc",
  diagnostics: "tenant.tab.diagnostics",
  "custom-ui": "signIn.tab.customUi",
  "account-center": "signIn.tab.accountCenter",
  "collect-user-profile": "signIn.tab.profile",
  "sign-up-and-sign-in": "signIn.tab.methods",
  content: "signIn.tab.content",
  rules: "detail.rules",
  applications: "nav.tab.applications",
  users: "nav.tab.users",
  sessions: "nav.tab.sessions",
};

/**
 * @param {string} currentPath
 * @param {string} basePath
 * @param {(key: string) => string} translate
 * @returns {{ label: string; href?: string }[]}
 */
export function resolveConsoleBreadcrumbs(currentPath, basePath, translate) {
  const relativePath = stripConsoleBasePath(currentPath, basePath);
  /** @type {{ label: string; href?: string }[]} */
  const crumbs = [{ label: translate("nav.dashboard"), href: resolveConsolePath("/dashboard", basePath) }];

  for (const section of navigationSections) {
    for (const entry of section.entries) {
      if (relativePath === entry.path || relativePath.startsWith(`${entry.path}/`)) {
        const entryHref = resolveConsolePath(entry.path, basePath);
        const entryLabel = translate(entry.labelKey);
        if (entry.path === "/dashboard") {
          return [{ label: translate(section.labelKey) }, { label: entryLabel }];
        }
        const sectionLabel = translate(section.labelKey);
        crumbs.length = 0;
        if (sectionLabel && sectionLabel !== entryLabel) {
          crumbs.push({ label: sectionLabel });
        }
        const suffix = relativePath.slice(entry.path.length).replace(/^\//, "");
        if (!suffix) {
          crumbs.push({ label: entryLabel });
          return crumbs;
        }
        crumbs.push({ label: entryLabel, href: entryHref });
        const segments = suffix.split("/").filter(Boolean);
        const tail = segments.length > 1 ? segments[segments.length - 1] : segments[0];
        if (tail) {
          const decodedTail = decodeURIComponent(tail);
          const mappedKey = DETAIL_SEGMENT_LABEL_KEYS[decodedTail];
          crumbs.push({ label: mappedKey ? translate(mappedKey) : decodedTail });
        }
        return crumbs;
      }
    }
  }
  return crumbs;
}

/**
 * @param {string} basePath
 * @param {(key: string) => string} translate
 */
export function buildConsoleQuickJumpItems(basePath, translate) {
  return navigationSections.flatMap((section) =>
    section.entries.map((entry) => ({
      id: entry.path,
      label: translate(entry.labelKey),
      category: translate(section.labelKey),
      description: resolveConsolePath(entry.path, basePath),
    })),
  );
}

/**
 * @param {string} basePath
 * @param {(key: string) => string} translate
 */
export function buildConsoleCommandActions(basePath, translate) {
  const category = translate("layout.action.category");
  return [
    {
      id: "action:new-application",
      label: translate("layout.action.newApplication"),
      category,
      description: `${translate("layout.action.newApplicationDesc")} (${resolveConsolePath("/applications?create=1", basePath)})`,
    },
    {
      id: "action:new-user",
      label: translate("layout.action.newUser"),
      category,
      description: `${translate("layout.action.newUserDesc")} (${resolveConsolePath("/users?create=1", basePath)})`,
    },
    {
      id: "action:new-role",
      label: translate("layout.action.newRole"),
      category,
      description: `${translate("layout.action.newRoleDesc")} (${resolveConsolePath("/roles?create=1", basePath)})`,
    },
    {
      id: "action:toggle-locale",
      label: translate("layout.action.toggleLocale"),
      category,
      description: translate("layout.action.toggleLocaleDesc"),
    },
    {
      id: "action:shortcuts",
      label: translate("layout.action.shortcuts"),
      category,
      description: translate("layout.action.shortcutsDesc"),
    },
  ];
}

/** @type {Readonly<Record<string, string>>} */
export const CONSOLE_ACTION_REQUIRED_ACCESS = Object.freeze({
  "action:new-application": "applications:create",
  "action:new-user": "users:create",
  "action:new-role": "roles:create",
});

/**
 * @param {string} actionId
 * @param {Readonly<Record<string, boolean | ((params?: Record<string, unknown>) => boolean)>> | null | undefined} accessMap
 */
export function isConsoleActionAuthorized(actionId, accessMap) {
  const required = CONSOLE_ACTION_REQUIRED_ACCESS[actionId];
  if (!required || accessMap === null || accessMap === undefined) return true;
  const rule = accessMap[required];
  return typeof rule === "function" ? Boolean(rule()) : Boolean(rule);
}

/**
 * @template {{ id: string }} T
 * @param {readonly T[]} actions
 * @param {Readonly<Record<string, boolean | ((params?: Record<string, unknown>) => boolean)>> | null | undefined} accessMap
 * @returns {T[]}
 */
export function filterAuthorizedConsoleActions(actions, accessMap) {
  if (accessMap === null || accessMap === undefined) return [...actions];
  return actions.filter((action) => isConsoleActionAuthorized(action.id, accessMap));
}
