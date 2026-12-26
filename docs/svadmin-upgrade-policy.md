# SVAdmin 版本对齐与升级规则

Admin Console 依赖 `@svadmin/core`、`@svadmin/ui`、`@svadmin/sso`、`@svadmin/sveltekit`
四个同源发布包。它们之间通过 `peerDependencies` 强耦合：`@svadmin/ui` 与
`@svadmin/sso` 直接以 `@svadmin/core` 的公开类型和运行时导出为接口。

因此升级顺序固定为 **core 先行**：只有当 `@svadmin/core` 发布了 UI/SSO 声明的
peer 版本后，才能提交 UI/SSO 的升级。

## Registry 陷阱：镜像滞后会导致误判

本机 `~/.npmrc` 的默认 registry 是 `https://registry.npmmirror.com`。该镜像对新发布
版本有同步延迟，曾出现 `@svadmin/ui` 已同步、而它要求的 `@svadmin/core` 仍缺失的情况，
从而把"可升级"误判成"被未发布依赖阻塞"。

- 判断某版本是否存在，必须查官方 registry：
  `npm view <pkg> version --registry https://registry.npmjs.org`。
- 项目的 `.npmrc` 已把 `@svadmin` 作用域固定到官方 registry，避免安装期解析到过期镜像。
- 升级后若 peer 版本看起来缺失，先复查官方 registry，再下结论。

## 当前版本（2026-12-26）

| 包                   | 版本      | 说明                                                                                            |
| -------------------- | --------- | ----------------------------------------------------------------------------------------------- |
| `@svadmin/core`      | `0.95.0`  | UI/SSO/sveltekit 0.166.0 / 0.14.9 / 0.16.2 的 peer 基准（精确锁定以对齐 `patchedDependencies`） |
| `@svadmin/ui`        | `0.166.0` | Tailwind v4 CSS-first 单入口发布线（精确锁定，peer 要求 `@svadmin/core ^0.95.0`）               |
| `@svadmin/sso`       | `0.14.9`  | 精确锁定：`^0.14.x` 可能浮到要求更高 core 的版本（peer 要求 `@svadmin/core ^0.95.0`）           |
| `@svadmin/sveltekit` | `0.16.2`  | 精确锁定，peer 允许 `@svadmin/core >=0.32.2 <0.96.0`                                            |

## 关键集成与兼容约定

### 全栈权限上下文与 `QueryClientProvider` 挂载（0.88.1 / 0.147.1）

`src/routes/+layout.svelte` 在管理员认证完成后统一装配三层 SVAdmin 运行时上下文：

1. **异步 `AccessControlProvider`**：`registerAdminAccessControl` 通过
   `createPermissionAccessControlProvider`（`@svadmin/core`）将 SupaOAuth 的点分权限
   （含 `roles:read` / `roles:manage` 等 35 项管理台目录权限）投影为 SVAdmin `resource:action`
   目录快照，支撑 `<CanAccess>` 与 `useCan`。
2. **同步声明式 `provideAccess` / `useAccess`**：根布局调用 `provideAccess(() => adminAccessMap ?? {})`
   （`@svadmin/core/access`），仅接受并注入 canonical `resource:action` 键；
   `AdminLayout.svelte` 通过 `useAccess()` 对快捷跳转命令面板中的创建类动作
   （`action:new-application`、`action:new-user`、`action:new-role`）执行前端最小权限过滤。
3. **`QueryClientProvider`**：根布局为已认证会话包裹 `@tanstack/svelte-query` 的
   `QueryClientProvider`，确保依赖 TanStack Query 的 SVAdmin hooks 与组件开箱可用，并在会话卸载时清理缓存。

### `QuickJumpPalette` 与命令原语

`0.142.0+` 删除了早期 `components/ActionPalette.svelte`。控制台保留轻量的
`src/lib/components/QuickJumpPalette.svelte`，直接基于 `@svadmin/ui/components/ui/command`
原语实现分组、跨实体异步搜索、键盘导航与无障碍语义，并由 `AdminLayout.svelte` 结合
`useAccess()` 注入受权快捷动作。

### 严格类型声明补丁

- `@tanstack/svelte-table@9.3.1`：`patches/@tanstack%2Fsvelte-table@9.3.1.patch` 为
  `createTable`、`createTableHook`、`createTableState` 补齐 `.d.svelte.ts` 声明转发。
- `@svadmin/core@0.95.0`：`patches/@svadmin%2Fcore@0.95.0.patch` 在
  `src/scoped-draft-store.ts` 的 `Object.freeze({ status: 'restored' | 'conflict', ... })`
  返回字面量上补齐 `as const`，以通过 `svelte-check --tsgo-experimental-api` 严格字面量联合类型校验（`@svadmin/ui@0.166.0` 零本地补丁）。

### 主题与样式（Tailwind v4 单入口架构）

`@svadmin/ui@0.150.0` 起已退役旧预编译静态样式入口 `@svadmin/ui/app.css`，当前 `0.166.0` 延续同一架构。控制台在 `src/app.css` 紧接 `@import "tailwindcss";` 之后统一导入 `@import "@svadmin/ui/tailwind.css";`（配合 `vite.config.js` 中 `tailwindcss()` 位于 `sveltekit()` 之前），由 `@svadmin/ui/tailwind.css` 原生提供 `@source` 组件扫描与 `@theme inline` 语义令牌桥接，并由 E2E 冒烟测试覆盖溢出、landmark、移动端断点与 a11y 断言。

## 防护

- `packages/admin-console/scripts/svadmin-peer-consistency.test.ts`
  读取已安装的四个 SVAdmin 包 manifest，校验 `@svadmin/*`、`svelte`、`@sveltejs/kit`、
  `@tanstack/svelte-query` peer 范围都被实际安装版本满足，并固定历史与当前版本边界断言。
- `packages/admin-console/scripts/tanstack-svelte-table-declarations.test.ts`
  校验补丁文件内容与 TypeScript 解析结果，防止 patch 漂移后 `svelte-check` 再次失败。
- `packages/admin-console/src/lib/svadmin-content-primitives.test.js`
  锁定 `AdminLayout` 不再引用已移除的 `ActionPalette.svelte`，且命令面板使用共享原语。

## 升级步骤

1. 用官方 registry 确认目标 UI/SSO/sveltekit 版本的 peer core 版本已发布。
2. 同步更新 `packages/admin-console/package.json`（core 与 UI/SSO/sveltekit），SSO 保持精确版本。
3. `bun install`，检查 `bun.lock` 只出现预期条目；若 peer 或声明重定向变化，按上文方式补 patch 并登记到 `docs/vendor-patches.md`。
4. 顺序验证：`bun run --filter '@supauth/admin-console' test` →
   `check` → `build` → `bun run test:admin-smoke`（浏览器 E2E）→
   `bun run --filter '@supauth/auth-server' test` → `bun run check`。
5. 逐页核对被移除的组件/类型，按 `docs/admin-console-feature-comparison.md` 的页面清单替换并补测试。
