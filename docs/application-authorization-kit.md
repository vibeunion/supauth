# Application Authorization Kit

## Boundary

SupAuth has two deliberately separate authorization products:

| Layer | Source of truth | Purpose |
| --- | --- | --- |
| SupaCloud-authoritative RBAC | SupaCloud Management API, projected by SupAuth | SupAuth's platform control plane and compatibility surface |
| Application-local authorization kit | Each application's PostgreSQL schema and resolver | Business data-plane authorization for FA and other independent systems |

The npm packages do not move business memberships, assignments, roles, or audit ownership into SupAuth or SupaCloud. SupaCloud/GoTrue is the standard identity boundary; SupAuth is an optional management and OAuth/UX integration layer. The application resolves authorization from its own current data after validating issuer, subject, principal kind, application, and domain.

## Packages

- `@supauth/authorization-core` defines canonical `resource:action` permissions, verified request context, 403 versus 503 errors, and one current effective-grant resolution per request.
- `@supauth/authorization-postgres` generates review-only PostgreSQL/Supabase SQL that consumes an application-owned effective-grant view and produces hardened scope helpers and RLS policies.
- `@supauth/authorization-conformance` runs the application's negative-scenario harness and checks SQL safety plus parsed authenticated execution plans.

The packages are published independently on npm. Install only the layers the application uses:

```sh
# Runtime dependency for API/resolver decisions
npm install @supauth/authorization-core

# Build/migration and CI dependencies for PostgreSQL/RLS adopters
npm install --save-dev @supauth/authorization-postgres @supauth/authorization-conformance
```

Native SupaCloud applications do not install SupAuth to use these packages. `authorization-postgres` is normally a development or migration dependency; generated SQL runs in the application's PostgreSQL database, not in a package-provided service.

The public contract intentionally has no wildcard, explicit deny, role inheritance, ABAC, remote PDP, database connection, automatic migration, or cross-application role store. Applications may use those policy features internally, but they must resolve them to exact effective allow grants before crossing the adapter boundary.

## Revocation And JWT Consistency

Identity claims come from the verified JWT. Business permission claims in a JWT are only a UI hint and must not be the current authorization fact. API resolvers read current local policy once per request and return only exact effective allow grants. The core package has no cross-request cache or stale-snapshot contract. A resolver outage or malformed grant list is 503; it must never be converted to an ordinary 403. Missing, inactive, revoked, ambiguous, cross-domain, cross-application, denied, or unknown permission state produces an empty grant set and 403.

PostgreSQL helpers read the application's ordinary effective-grant view once per statement. Under normal READ COMMITTED operation, revocation must deny on the next request or statement without waiting for token refresh. Applications using a stronger transaction isolation level must account for that transaction's visibility rules.

## PostgreSQL And RLS Invariants

- One authorization schema belongs to one fixed application ID.
- The application supplies an ordinary `effective_permission_grants(principal_kind, principal_issuer, principal_subject, application_id, domain_type, domain_id, permission_name)` view. Every column is `TEXT`; every row is a current exact allow grant.
- `generateAuthorizationProjectionPreflightSql` returns one `rule`/`message` row per projection contract violation and zero rows on success. Clients execute it separately and require zero rows before submitting installation SQL; it is never appended to a migration whose query results are ignored.
- The view resolves profile/account state, membership activity and ambiguity, roles, direct grants, inheritance, wildcard expansion, and explicit-deny precedence. Missing, inactive, revoked, denied, or ambiguous facts do not project rows.
- The package creates no permission catalog, role mapping, membership, or assignment table. The projection must not be directly readable by `PUBLIC`, `anon`, or `authenticated`.
- Generated helpers are `STABLE SECURITY DEFINER SET search_path=''`; the schema revokes `PUBLIC`, grants `USAGE` to `authenticated`, and grants helper execution only to `authenticated` without table access.
- RLS sends permission and domain-type constants to `authorization_allowed_scope_ids`; the helper owns the installed application constant, and a row ID is never an argument.
- The application ID is fixed when the authorization schema is installed and is not a helper argument. A native SupaCloud/GoTrue JWT may omit application claims; if signed `client_id` or `app_metadata.authorization_context.application_id` exists, it must exactly match the installed value. `client_id` has presence-based precedence, so empty or JSON `null` values fail closed instead of falling back.
- Applications can set `requireOAuthApplicationClaim: true` when generating the schema SQL. This requires at least one root `client_id` or `azp` claim; every present claim must be a JSON string matching the installed application ID. Conflicts, malformed values, and metadata-only application context fail closed. The option defaults to `false` for existing native GoTrue deployments.
- Authorization reads only signed JWT `iss`, `sub`, root `client_id`/`azp`, and `app_metadata.authorization_context`. It never trusts `user_metadata` or a JWT header. The default mode ignores `azp`; strict OAuth binding validates it whenever present.
- User principals always use root `sub`. Service principals require signed `kind: "service"` and a non-blank signed subject; they never fall back to root `sub`.
- The target domain column remains UUID or text without a cast, and an uncorrelated `IN (SELECT ...)` allows a hashed scope subplan.
- Source tables need indexes that support the application's effective-grant projection plus each protected table's domain column.
- Projection preflight, installation, RLS, and legacy cleanup are separate static SQL artifacts without top-level procedural `DO` blocks. Structural SQL checks accept only the generator's canonical shape and are not a general parser or authorization proof. Releases require an observed empty preflight result plus real negative database observations. Large tables (250,000 or more rows) and principals with more than 1,000 scopes also require authenticated `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` where each helper has `Actual Loops = 1` inside the hashed subplan referenced by its ancestor filter.

The PostgreSQL preset depends on Supabase/PostgREST `auth.jwt()` and the `anon` / `authenticated` roles. A bare PostgreSQL deployment needs a separately reviewed identity adapter and is not represented by this preset.

Native SupaCloud applications do not need SupAuth or a runtime package that adds JWT claims. They may install `@supauth/authorization-postgres` only as a development/migration tool to generate the standard helper and RLS policies. SupAuth/OAuth applications can opt in to strict token application consistency by setting `requireOAuthApplicationClaim: true` when generating the installation SQL.

## Adoption

For the strict external user-center adapter, see
[SupaCloud Identity Integration](supacloud-identity-integration.md) for the
OAuth-client/project/business-application ID mapping, 401/403/503 behavior and
the pinned cross-project contract gate. This does not change native GoTrue
authorization-postgres defaults or move application state into SupAuth.

### Built-In SupaCloud Toolchain Integration (`@supacloud/app` 0.45+ / `@supacloud/db` 0.34+)

Starting with `@supacloud/db@0.34.0`, `@supacloud/app@0.45.0`, `@supacloud/compiler@0.78.1`, and `@supacloud/app-svelte@0.11.0`, the SupaCloud toolchain ships built-in resource-level RBAC + ReBAC code generation and guards that **directly bundle and reuse `@supauth/authorization-core`, `@supauth/authorization-postgres`, and `@supauth/authorization-conformance` from this repository** as their underlying kernel:

- **Business Data-Plane Apps (`@supacloud/db` + `@supacloud/app` + `@supacloud/app-svelte`)**: `@supacloud/db` (`rebac-codegen`) generates the application-owned `supacloud_memberships` / `supacloud_resource_grants` / `supacloud_access_requests` ledger tables, the 7-column `TEXT` `effective_permission_grants` view, `@supauth/authorization-postgres` `authorization_allowed_scope_ids(TEXT, TEXT)` helpers, uncorrelated `IN (SELECT ...)` RLS policies, and `supacloud_explain_access` RPCs; `@supacloud/app` (`resource_authz`) provides `createSqlExplainAuthzPort`, `createResourcePermissionGuard`, `@RequirePermission`, and `createCommandAuthzAuthorizer`; `@supacloud/app-svelte` provides `PermissionBoundary.svelte`. `@supauth/authorization-*` in this repository remains the authoritative upstream kernel and conformance harness for those built-in capabilities.
- **SupAuth Control-Plane BFF (`packages/auth-server`)**: SupAuth's own management routes (`/v1/*`) are a stateless control-plane facade delegating product RBAC storage to SupaCloud Management API (`/v1/projects/{projectRef}/rbac/*`), rather than a business data-plane Postgres app. `packages/auth-server` uses SupaCloud's built-in declarative route permission metadata (`@Get/@Post(..., { permission: "..." })` with `generatePermissions: true` and `permissions: { syntax: "colon" }` in `supacloud.config.ts`) so `@supacloud/compiler` emits `generated/permissions.ts` plus `generated/permissions.manifest.json`. `AppPermissions` matches the Admin Console `PERMISSION_CATALOG` exactly, and the 32 canonical `resource:action` tokens are validated at compile time; legacy dotted tokens are migrated once with `bun run migrate:colon-permissions` and forward migration v20. At runtime `adminHttpAspect` reads `context.metadata.permission` / `context.metadata.auth` through `@supacloud/app`'s `readRoutePermissionMetadata`, falling back to the compiled `RoutePermissions` table via `createRoutePermissionResolver` for off-router callers; `principalHasAction` uses `permissionGrantSatisfies` with explicit atomic grants (no implicit `manage -> read`). The contract test locks all 215 protected routes plus the legacy imperative `requireAdminAction` calls to the same declarations.

Application adoption is a separate application PR: create the authorization schema and effective-grant view over application-owned facts in one immutable migration; execute the read-only projection preflight separately and require zero rows; then install the fixed-application helper, replace generated policies, and place any legacy cleanup last in a second immutable migration. Integrate the current-state resolver, run conformance, and capture authenticated plans. The conformance revocation scenario must observe allow, perform a real fixture revocation, then observe denial on the next request. The packages never modify or connect to application databases by themselves.

## npm Distribution And Release Boundary

The three package names are already bootstrapped and publicly installable. Consumers must not run repository publish commands; install a tagged npm version through the commands above.

Release Please versions and tags the packages independently. When a release PR is merged, `.github/workflows/release-please.yml` publishes the public packages reported by Release Please directly from the same workflow, in dependency order, using npm Trusted Publisher OIDC and provenance. Its `workflow_dispatch` input remains the idempotent recovery path for one existing release tag; a historical version older than the current npm `latest` is published under the `backfill` dist-tag so it cannot move `latest` backwards. Both paths build every SDK dependency, run package dry-runs, check bootstrap state, and skip versions already present on npm. A newly named package still needs a one-time maintainer bootstrap before Trusted Publisher can manage later versions. A missing package must not block publication of unrelated packages.

Treat publishing evidence precisely:

- a merged release PR proves only that source versions and changelogs reached `main`;
- a GitHub tag or Release does not prove npm publication;
- an idempotent workflow that skips an existing version does not prove that version was published with OIDC provenance;
- release acceptance requires npm registry read-back, a clean install/import smoke, and provenance/attestation read-back when provenance is claimed.

Publishing these packages does not apply SQL, migrate an application, install SupAuth, or deploy a SupaCloud project.

## References

The kit borrows domain-scoped RBAC semantics and conformance ideas; it does not copy Casbin or Logto storage engines, policy languages, role inheritance, watchers, or remote authorization services.

- [Casbin RBAC with domains](https://casbin.org/docs/rbac-with-domains)
- [Casbin performance optimization](https://casbin.org/docs/performance)
- [Casbin watchers](https://casbin.org/docs/watchers)
- [Logto role-based access control](https://docs.logto.io/authorization/role-based-access-control)
- [Logto organization permissions](https://docs.logto.io/authorization/organization-permissions)
- [Supabase Row Level Security](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Supabase custom claims and RBAC](https://supabase.com/docs/guides/api/custom-claims-and-role-based-access-control-rbac)
- [PostgreSQL row security policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html)
