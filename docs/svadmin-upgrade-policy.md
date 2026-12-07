# SVAdmin 版本对齐与升级规则

Admin Console 依赖 `@svadmin/core`、`@svadmin/ui`、`@svadmin/sso`、`@svadmin/sveltekit`
四个同源发布包。它们之间通过 `peerDependencies` 强耦合：`@svadmin/ui` 与
`@svadmin/sso` 直接以 `@svadmin/core` 的公开类型和运行时导出为接口。

因此升级顺序固定为 **core 先行**：只有当 `@svadmin/core` 发布了 UI/SSO 声明的
peer 版本后，才能提交 UI/SSO 的升级。

## Registry 陷阱：镜像滞后会导致误判

本机 `~/.npmrc` 的默认 registry 是 `https://registry.npmmirror.com`。该镜像对新发布
版本有同步延迟，曾出现 `@svadmin/ui 0.142.0` 已同步、而它要求的
`@svadmin/core 0.85.0` 仍缺失的情况，从而把"可升级"误判成"被未发布依赖阻塞"。

- 判断某版本是否存在，必须查官方 registry：
  `npm view <pkg> version --registry https://registry.npmjs.org`。
- 项目的 `.npmrc` 已把 `@svadmin` 作用域固定到官方 registry，避免安装期解析到过期镜像。
- 升级后若 peer 版本看起来缺失，先复查官方 registry，再下结论。

## 当前版本（2026-12-07）

| 包 | 版本 | 说明 |
| --- | --- | --- |
| `@svadmin/core` | `^0.85.0` | UI/SSO 0.142 / 0.13.44 的 peer 基准 |
| `@svadmin/ui` | `^0.142.0` | 只允许 patch 漂移（`^0.142.0` 不跨到 `0.143.0`） |
| `@svadmin/sso` | `0.13.44` | 精确锁定：`^0.13.x` 可能浮到要求更高 core 的版本 |
| `@svadmin/sveltekit` | `^0.13.42` | peer 允许 `@svadmin/core <0.86.0` |

## 0.142.0 的破坏性变更与处理

### `ActionPalette` 移除

0.142.0 删除了 `components/ActionPalette.svelte`（旧版有 168 个组件被移除）。官方替代
`CommandPalette` 依赖 `QueryClient` 与 AdminContext 的访问控制查询：本控制台使用
BFF facade，没有 `QueryClientProvider`，直接替换会在浏览器抛
`No QueryClient was found in Svelte context`，命令面板完全不渲染。

处理方式：新增本地 `src/lib/components/QuickJumpPalette.svelte`，用同一套
`@svadmin/ui/components/ui/command` 原语实现等价面板（分组、搜索、键盘、Esc），
保持既有交互与 a11y；`AdminLayout` 改为渲染该组件，i18n 占位文案继续复用
`layout.quickJumpPlaceholder`。

### `@tanstack/svelte-table` 声明重定向

0.142 的 AutoTable 系列会经 `@svadmin/ui` 引入 `@tanstack/svelte-table` 的
`.svelte.js` 模块，而该包没有同名的 `.d.svelte.ts`，svelte-check 会报
`has no exported member 'default'`。处理方式与 `@tanstack/svelte-query` 相同：
`patches/@tanstack%2Fsvelte-table@9.3.1.patch` 为 `createTable`、`createTableHook`、
`createTableState` 补三行 `export *`，并登记到根 `patchedDependencies`。

### 主题与样式

`./app.theme.css` 在该版本被整包重写（约 1.8 万行差异）。控制台只导入
`@svadmin/ui/app.css`，并由 E2E 冒烟覆盖溢出、landmark、移动端断点与 a11y 断言，
升级后 4 项 E2E 全部通过。

## 防护

- `packages/admin-console/scripts/svadmin-peer-consistency.test.ts`
  读取已安装的四个 SVAdmin 包 manifest，校验 `@svadmin/*`、`svelte`、`@sveltejs/kit`、
  `@tanstack/svelte-query` peer 范围都被实际安装版本满足，并固定
  `core 0.84.6` 不满足 `^0.85.0` 这类真实回归。
- `packages/admin-console/scripts/tanstack-svelte-table-declarations.test.ts`
  校验补丁文件内容与 TypeScript 解析结果，防止 patch 漂移后 svelte-check 再次失败。
- `packages/admin-console/src/lib/svadmin-content-primitives.test.js`
  锁定 `AdminLayout` 不再引用已移除的 `ActionPalette.svelte`，且命令面板使用共享原语。

## 升级步骤

1. 用官方 registry 确认目标 UI/SSO 版本的 peer core 版本已发布。
2. 同步更新 `packages/admin-console/package.json`（core 与 UI/SSO/sveltekit），SSO 保持精确版本。
3. `bun install`，检查 `bun.lock` 只出现预期条目；若 peer 或声明重定向变化，按上文方式补 patch。
4. 顺序验证：`bun run --filter '@supauth/admin-console' test` →
   `check` → `build` → `test:ui-smoke`（浏览器 E2E，覆盖 Toast/ConfirmDialog/命令面板）→
   `bun run --filter '@supauth/auth-server' test` → `bun run check`。
5. 逐页核对被移除的组件/类型，按 `docs/admin-console-feature-comparison.md` 的页面清单替换并补测试。