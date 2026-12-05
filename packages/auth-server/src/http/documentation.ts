export interface DocumentedOperation {
  readonly method: string;
  readonly path: string;
  readonly options: {
    readonly detail?: Record<string, unknown>;
    readonly body?: unknown;
  };
}

export function openApiPath(path: string): string {
  return path.split('/').map(segment => {
    if (!segment.startsWith(':')) return segment;
    const name = segment.slice(1);
    return `{${name.endsWith('?') ? name.slice(0, -1) : name}}`;
  }).join('/');
}

const info = {
  title: 'SupaOAuth Management API',
  version: '0.3.0',
  description: 'SupaOAuth is a SupaCloud-hosted enterprise IAM and user-center control plane. In gotrue mode, GoTrue remains the OAuth/OIDC runtime and token issuer; SupaOAuth provides hosted UI, product RBAC, organizations, connectors, audit, configuration, and compatibility tooling.',
};

const tags = [
  { name: 'Health', description: 'Server health and project info' },
  { name: 'Project', description: 'Project-level metadata' },
  { name: 'Runtime', description: 'OIDC runtime (GoTrue) gateway checks' },
  { name: 'Applications', description: 'OAuth client application management' },
  { name: 'Bindings', description: 'Application-resource/scope bindings' },
  { name: 'Connectors', description: 'Social/enterprise SSO provider management' },
  { name: 'Resources', description: 'API resource and scope definitions' },
  { name: 'Scopes', description: 'OAuth scope management' },
  { name: 'Users', description: 'User CRUD and permission resolution' },
  { name: 'Organizations', description: 'Organization and member management' },
  { name: 'Org Templates', description: 'Organization templates for auto-provisioning roles and permissions' },
  { name: 'Members', description: 'Organization member operations' },
  { name: 'RBAC', description: 'Role-based access control — roles, permissions, assignments' },
  { name: 'Permissions', description: 'Permission management under roles' },
  { name: 'Assignments', description: 'Role assignment and revocation' },
  { name: 'Auth Config', description: 'GoTrue auth configuration proxy' },
  { name: 'Sign-in Experience', description: 'Customizable sign-in flow configuration' },
  { name: 'Compatibility', description: 'Supabase compatibility inspector' },
  { name: 'Audit', description: 'Admin action audit log queries' },
  { name: 'Webhooks', description: 'Webhook endpoint management and event delivery' },
  { name: 'Auth', description: 'Admin console authentication' },
  { name: 'Storage', description: 'Avatar and branding asset storage proxy' },
  { name: 'Admin Tools', description: 'RLS migration assistant and SDK tools' },
  { name: 'Consents', description: 'User consent management for OAuth authorization' },
  { name: 'Security', description: 'Production security configuration and enforcement' },
  { name: 'Provisioning', description: 'SupaCloud project provisioning and idempotent reconcile (P0-26: project-scoped)' },
  { name: 'Enterprise SSO', description: 'Enterprise SSO configuration, domain discovery, JIT provisioning' },
  { name: 'API Versions', description: 'API version tracking and breaking change detection' },
  { name: 'Tenant Config', description: 'Captcha, message templates, domains, phrases, branding, and custom profile fields' },
  { name: 'Consent', description: 'Application consent configuration' },
  { name: 'Connector Factory', description: 'Connector provider catalog and factory definitions' },
  { name: 'Invitations', description: 'Organization invitations' },
  { name: 'JIT', description: 'Organization just-in-time provisioning settings' },
  { name: 'Account Center', description: 'Bearer-authenticated user profile, OAuth grants, linked identities, TOTP MFA, and scoped logout' },
  { name: 'Auth Hooks', description: 'Supabase Auth Hooks bridge for signup policy, token shaping, and MFA risk checks' },
  { name: 'RBAC Bridge', description: 'Legacy role migration and compatibility bridge (P0-28)' },
  { name: 'Route Gate', description: 'Route/domain integration gate for deployment verification (P0-29)' },
  { name: 'SSO', description: 'GoTrue-compatible SSO authorization entrypoints' },
  { name: 'Account Provisioning', description: 'Bulk account provisioning, SupaOAuth user creation, and self-service account claiming' },
];

// 保持 @elysiajs/swagger 1.3.1 的路径分段与首字符大写规则，稳定既有客户端标识。
function generateOperationId(method: string, path: string): string {
  const capitalize = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);
  if (path === '/') return `${method}Index`;
  return method + path.split('/').map(segment =>
    segment.startsWith('{') ? `By${capitalize(segment.slice(1, -1))}` : capitalize(segment),
  ).join('');
}

export function buildSupAuthOpenApi(operations: Iterable<DocumentedOperation>) {
  const paths: Record<string, Record<string, Record<string, unknown>>> = {};
  for (const operation of operations) {
    const detail = operation.options.detail ?? {};
    if (detail['hide'] === true) continue;
    const method = operation.method.toLowerCase();
    if (!['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'].includes(method)) {
      throw new Error(`Unsupported OpenAPI method: ${operation.method}`);
    }
    const path = openApiPath(operation.path);
    const pathItem = paths[path] ?? {};
    if (Object.hasOwn(pathItem, method)) throw new Error(`Duplicate OpenAPI operation: ${method} ${path}`);
    // 输入及响应 schema 由领域契约提供；不读取运行时 router 或猜测 schema。
    pathItem[method] = {
      operationId: detail['operationId'] ?? generateOperationId(method, path),
      ...detail,
      // 旧 Swagger 在 detail 之后写入 body：显式运行时 schema 优先，不与较宽文档合并。
      ...(operation.options.body !== undefined ? {
        requestBody: {
          required: true,
          content: Object.fromEntries(
            ['application/json', 'multipart/form-data', 'text/plain']
              .map(mediaType => [mediaType, { schema: operation.options.body }]),
          ),
        },
      } : {}),
    };
    paths[path] = pathItem;
  }
  return { openapi: '3.0.3', info: { ...info }, tags: tags.map(tag => ({ ...tag })), paths };
}

export function swaggerHtml(): Response {
  return new Response(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SupaOAuth Management API</title>
<style>
  :root { color-scheme: light dark; font-family: ui-sans-serif, system-ui, -apple-system, sans-serif; }
  body { margin: 0; padding: 2rem 1.25rem 4rem; max-width: 980px; margin-inline: auto; line-height: 1.5; background: #0b1020; color: #e2e8f0; }
  header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 1rem; border-bottom: 1px solid #1e293b; padding-bottom: 1rem; margin-bottom: 1.5rem; }
  h1 { margin: 0; font-size: 1.5rem; }
  .meta { color: #94a3b8; font-size: 0.9rem; }
  a { color: #38bdf8; }
  .toolbar { display: flex; gap: 0.75rem; align-items: center; margin-bottom: 1.5rem; }
  input[type="search"] { flex: 1; padding: 0.6rem 0.8rem; border-radius: 0.5rem; border: 1px solid #334155; background: #0f172a; color: inherit; font-size: 0.95rem; }
  .tag-group { margin-bottom: 1.75rem; }
  .tag-title { font-size: 1.1rem; margin: 0 0 0.75rem; color: #cbd5e1; border-left: 3px solid #38bdf8; padding-left: 0.6rem; }
  .op { display: grid; grid-template-columns: 5.5rem 1fr; gap: 0.75rem; padding: 0.65rem 0.85rem; border: 1px solid #1e293b; border-radius: 0.5rem; background: #0f172a; margin-bottom: 0.5rem; align-items: baseline; }
  .method { display: inline-block; text-align: center; font-weight: 700; font-size: 0.75rem; padding: 0.2rem 0.45rem; border-radius: 0.35rem; text-transform: uppercase; background: #1e293b; color: #e2e8f0; }
  .method-get { background: #0c4a6e; color: #bae6fd; }
  .method-post { background: #14532d; color: #bbf7d0; }
  .method-put, .method-patch { background: #713f12; color: #fef08a; }
  .method-delete { background: #7f1d1d; color: #fecaca; }
  .path { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.9rem; word-break: break-all; }
  .summary { color: #94a3b8; font-size: 0.875rem; margin-top: 0.2rem; }
  .status { color: #94a3b8; }
</style>
</head>
<body>
<header>
  <div>
    <h1 id="api-title">SupaOAuth Management API</h1>
    <div id="api-desc" class="meta"></div>
  </div>
  <div class="meta">
    <span id="api-version"></span>
    · <a id="spec-link" href="/swagger/json">OpenAPI JSON</a>
  </div>
</header>
<div class="toolbar">
  <input id="filter" type="search" placeholder="Filter by path, method, tag, or summary..." autocomplete="off">
  <span id="op-count" class="meta"></span>
</div>
<main id="ops" class="status">Loading OpenAPI specification...</main>
<script>
(() => {
  const base = window.location.pathname.replace(/\\/+$/, '');
  const specUrl = (base ? base : '/swagger') + '/json';
  const specLink = document.getElementById('spec-link');
  if (specLink) specLink.setAttribute('href', specUrl);
  const opsEl = document.getElementById('ops');
  const filterEl = document.getElementById('filter');
  const countEl = document.getElementById('op-count');
  const titleEl = document.getElementById('api-title');
  const descEl = document.getElementById('api-desc');
  const versionEl = document.getElementById('api-version');
  let allOps = [];

  function render(query) {
    if (!opsEl) return;
    opsEl.replaceChildren();
    const needle = query.trim().toLowerCase();
    const filtered = needle
      ? allOps.filter((op) => op.searchText.includes(needle))
      : allOps;
    if (countEl) countEl.textContent = filtered.length + ' operations';
    if (filtered.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'status';
      empty.textContent = 'No matching operations.';
      opsEl.appendChild(empty);
      return;
    }
    const groups = new Map();
    for (const op of filtered) {
      const list = groups.get(op.tag) || [];
      list.push(op);
      groups.set(op.tag, list);
    }
    for (const [tag, items] of groups) {
      const section = document.createElement('section');
      section.className = 'tag-group';
      const heading = document.createElement('h2');
      heading.className = 'tag-title';
      heading.textContent = tag;
      section.appendChild(heading);
      for (const item of items) {
        const row = document.createElement('div');
        row.className = 'op';
        const badge = document.createElement('span');
        badge.className = 'method method-' + item.method;
        badge.textContent = item.method;
        const body = document.createElement('div');
        const pathLine = document.createElement('div');
        pathLine.className = 'path';
        pathLine.textContent = item.path;
        body.appendChild(pathLine);
        if (item.summary) {
          const sum = document.createElement('div');
          sum.className = 'summary';
          sum.textContent = item.summary;
          body.appendChild(sum);
        }
        row.appendChild(badge);
        row.appendChild(body);
        section.appendChild(row);
      }
      opsEl.appendChild(section);
    }
  }

  fetch(specUrl)
    .then((res) => {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    })
    .then((doc) => {
      if (titleEl && doc.info && typeof doc.info.title === 'string') titleEl.textContent = doc.info.title;
      if (versionEl && doc.info && typeof doc.info.version === 'string') versionEl.textContent = 'v' + doc.info.version;
      if (descEl && doc.info && typeof doc.info.description === 'string') descEl.textContent = doc.info.description;
      const paths = doc && typeof doc.paths === 'object' && doc.paths ? doc.paths : {};
      const collected = [];
      for (const [pathKey, methods] of Object.entries(paths)) {
        if (!methods || typeof methods !== 'object') continue;
        for (const [methodKey, op] of Object.entries(methods)) {
          if (!op || typeof op !== 'object') continue;
          const tag = Array.isArray(op.tags) && typeof op.tags[0] === 'string' ? op.tags[0] : 'General';
          const summary = typeof op.summary === 'string' ? op.summary : '';
          collected.push({
            tag,
            method: methodKey.toLowerCase(),
            path: pathKey,
            summary,
            searchText: (tag + ' ' + methodKey + ' ' + pathKey + ' ' + summary).toLowerCase(),
          });
        }
      }
      allOps = collected;
      render(filterEl && 'value' in filterEl ? String(filterEl.value) : '');
    })
    .catch((err) => {
      if (opsEl) opsEl.textContent = 'Failed to load OpenAPI spec: ' + (err && err.message ? err.message : 'unknown error');
    });

  if (filterEl) {
    filterEl.addEventListener('input', () => {
      render('value' in filterEl ? String(filterEl.value) : '');
    });
  }
})();
</script>
</body>
</html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
