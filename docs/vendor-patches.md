# Vendor 类型声明补丁治理清单

SupaOAuth 工作区开启了严格的类型检查门禁（含 TypeScript 6+ 与 `skipLibCheck: false` / `@typescript/native` 检查），因此在根 [package.json](file:///Users/zhd/workspace/supaoauth/package.json) 的 `patchedDependencies` 中为 8 个第三方依赖维护了声明文件（`.d.ts`）补丁。所有 `@supacloud/*` 依赖均零补丁。

## 补丁台账

| 依赖包与锁定版本 | 补丁文件 | 受影响 `.d.ts` 文件 | 根因说明 | 上游移除条件 |
| --- | --- | --- | --- | --- |
| `@supabase/auth-js@2.118.0` | [@supabase%2Fauth-js@2.118.0.patch](file:///Users/zhd/workspace/supaoauth/patches/@supabase%2Fauth-js@2.118.0.patch) | `dist/{main,module}/lib/{types,webauthn,webauthn.dom}.d.ts` | WebAuthn Passkey 类型引入更精确的 `RegistrationResponseInput` / `AuthenticationResponseInput` 及 DOM/Legacy 兼容性声明，避免严格声明检查及浏览器/Worker 消费端类型报错 | 上游 `@supabase/auth-js` 发布新版包含完整 Passkey 输入类型声明后移除 |
| `elysia@2.0.0-rc.9` | [elysia@2.0.0-rc.9.patch](file:///Users/zhd/workspace/supaoauth/patches/elysia@2.0.0-rc.9.patch) | `dist/{base,error,types,ws/types,handler/utils}.d.ts`、`dist/type/elysia/{array-string,object-string}.d.ts` | 修复 TS 6 严格声明检查下的泛型索引访问问题（引入 `MacroContextField<MacroContext, ...>` 等类型辅助，避免在严格模式下标引未约束的 `MacroContext['derive' \| 'return']` 报错；同时为 `Definitions['typebox']` 索引、`StatusMap` 状态码索引、`InlineHandler` 的 `MacroContext` 约束补上安全条件分支），将 `ArrayString` / `ObjectString` 的 `StaticType` 适配为 `typebox@1.4.9` 四参数签名，并修正 `dist/handler/utils.d.ts` 失效的相对路径 `../node_modules/undici-types/fetch.js` 为裸包导入 | 上游 `elysia@2.0.0` 正式版适配 `typebox@1.4.9`、修复声明路径并通过 TS 6 `skipLibCheck: false` 声明校验后移除（`@supacloud/elysia@0.60.2` 当前精确约束 rc.9） |
| `@zenstackhq/orm@3.10.0` | [@zenstackhq%2Form@3.10.0.patch](file:///Users/zhd/workspace/supaoauth/patches/@zenstackhq%2Form@3.10.0.patch) | `dist/index.{d.cts,d.mts}` | `QueryRelevantOptions` 交并 `QueryOptions<Schema>`、`GetAllIncludedOperations<Slicing>` / `GetAllExcludedOperations<Slicing>` 放宽过严泛型约束以适配严格类型推断 | 上游 `@zenstackhq/orm` 升级修复该类型约束后移除 |
| `drizzle-orm@0.45.4` | [drizzle-orm@0.45.4.patch](file:///Users/zhd/workspace/supaoauth/patches/drizzle-orm@0.45.4.patch) | `gel-core/`、`mysql-core/`、`pg-core/`、`singlestore-core/`、`sqlite-core/` 下部分 `policies` / `roles` / `query` `.d.ts` | 修复接口实现与状态可空性定义（如 `GelPolicy` / `PgPolicy` 映射可选字段、`getSQL(): SQL` 声明补充）以满足 `skipLibCheck: false` | 上游 `drizzle-orm` 修复对应 `.d.ts` 定义且不再触发 `tsc --skipLibCheck=false` 报错后移除 |
| `@tanstack/svelte-query@6.4.7` | [@tanstack%2Fsvelte-query@6.4.7.patch](file:///Users/zhd/workspace/supaoauth/patches/@tanstack%2Fsvelte-query@6.4.7.patch) | 新增 `dist/containers.d.svelte.ts` | 补齐 Svelte 组件容器导出声明 `export * from './containers.svelte.js'`，解决 `svelte-check` / TS 解析缺失声明的问题 | 上游 `@tanstack/svelte-query` 补全该 `.d.svelte.ts` 类型声明后移除 |
| `@tanstack/svelte-table@9.3.1` | [@tanstack%2Fsvelte-table@9.3.1.patch](file:///Users/zhd/workspace/supaoauth/patches/@tanstack%2Fsvelte-table@9.3.1.patch) | 新增 `dist/{createTable,createTableHook,createTableState}.d.svelte.ts` | 补齐 Svelte 组件 `.d.svelte.ts` 声明入口（`export * from './createTable*.svelte.js'`），解决 `svelte-check` 无法解析 `createTable` / `createTableHook` / `createTableState` 类型的问题 | 上游 `@tanstack/svelte-table` 补全 `.d.svelte.ts` 声明后移除 |
| `bits-ui@2.22.0` | [bits-ui@2.22.0.patch](file:///Users/zhd/workspace/supaoauth/patches/bits-ui@2.22.0.patch) | `dist/bits/{button,calendar}/components/*.svelte.d.ts` | 为过于庞大的 Svelte 组件 Props 联合类型增加 `// @ts-ignore`，防止超出 TypeScript 类型表示深度/复杂度上限 | 上游 `bits-ui` 或 Svelte/TypeScript 编译器简化或优化对应 Props 类型联合后移除 |
| `@svadmin/core@0.92.2` | [@svadmin%2Fcore@0.92.2.patch](file:///Users/zhd/workspace/supaoauth/patches/@svadmin%2Fcore@0.92.2.patch) | `src/scoped-draft-store.ts` | 为 `Object.freeze({ status: 'restored' \| 'conflict', ... })` 返回字面量补齐 `as const`，避免 `status` 在 `svelte-check --tsgo-experimental-api` 下拓宽为 `string` 而不满足 `ScopedDraftReadResult` 判别联合类型（早期 `@svadmin/ui@0.147.1` 补丁已随上游修复移除） | 上游 `@svadmin/core` 在 `scoped-draft-store.ts` 返回对象补齐字面量收窄或显式返回类型断言后移除 |

## 升级与清理流程

1. 升级上述任一依赖前，先检查新版 `.d.ts` 是否已修复对应问题；先移除对应 `patchedDependencies` 条目与补丁文件后执行 `bun install`。
2. 必须通过全量类型安全与控制台检查验证后方可合入：
   ```sh
   bun run check:type-safety
   bun run --filter '@supauth/admin-console' check
   ```
3. 本文档仅覆盖 `patches/` 下的声明补丁策略；SupaCloud 平台同步与本地构建链路无上游待提 PR 的源码分叉。
