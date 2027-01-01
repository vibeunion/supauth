# Changelog

## [0.12.0](https://github.com/vibeunion/supauth/compare/sdk-typescript-v0.11.1...sdk-typescript-v0.12.0) (2027-01-01)


### Features

* **auth:** pure FerrisKey OIDC 2.1 single-track cutover and legacy project migration ([#161](https://github.com/vibeunion/supauth/issues/161)) ([7287f97](https://github.com/vibeunion/supauth/commit/7287f9711f708cdf7341775ffe571792a689f1d5))
* **mfa:** add Logto-aligned MFA control plane, policy contracts, SDK and /mfa console ([b1e124e](https://github.com/vibeunion/supauth/commit/b1e124e1755a6e8f891f993754db84894d9915f1))

## [0.11.1](https://github.com/vibeunion/supauth/compare/sdk-typescript-v0.11.0...sdk-typescript-v0.11.1) (2026-12-20)


### Miscellaneous Chores

* **typecheck,fmt:** adopt Bun 1.5.0 incremental bun check -i and bun fmt scripts ([#157](https://github.com/vibeunion/supauth/issues/157)) ([56ebcac](https://github.com/vibeunion/supauth/commit/56ebcac3e95167918bae89c743ab1e05fec6321e))

## [0.11.0](https://github.com/vibeunion/supauth/compare/sdk-typescript-v0.10.0...sdk-typescript-v0.11.0) (2026-12-17)


### Features

* **auth:** migrate permissions to colon canonical syntax ([5e871c9](https://github.com/vibeunion/supauth/commit/5e871c97c2af5e1577653fc8b605a573d17648de))

## [0.10.0](https://github.com/vibeunion/supauth/compare/sdk-typescript-v0.9.1...sdk-typescript-v0.10.0) (2026-12-10)


### Features

* **platform:** add identity analytics, B2B org loop, dark mode, MCP tooling, and security controls ([59149f9](https://github.com/vibeunion/supauth/commit/59149f990da4b0cdc4a8d6285caa05215f726cc0))

## [0.9.1](https://github.com/vibeunion/supauth/compare/sdk-typescript-v0.9.0...sdk-typescript-v0.9.1) (2026-12-06)


### Elegance & Refactoring

* split remaining large auth routes, hosted views, SDK transport, and tooling scripts ([f1e2d43](https://github.com/vibeunion/supauth/commit/f1e2d4346b28ec00599f7be3c1a3d00a04cf0dbd))

## [0.9.0](https://github.com/vibeunion/supauth/compare/sdk-typescript-v0.8.0...sdk-typescript-v0.9.0) (2026-11-17)


### Features

* **auth:** migrate to latest SupaCloud app and SVAdmin UI ([f2fd67d](https://github.com/vibeunion/supauth/commit/f2fd67d089238bfdb2cd190220b5fac84e741aa5))

## [0.8.0](https://github.com/vibeunion/supauth/compare/sdk-typescript-v0.7.0...sdk-typescript-v0.8.0) (2026-09-18)


### Features

* adopt strict SupaCloud contracts ([2f59ffa](https://github.com/vibeunion/supauth/commit/2f59ffa9dce9e0145492eb2368dad6aa37bfff63))


### Bug Fixes

* **sdk:** normalize early `createApplication` and `updateApplication` schema failures to `SupaOAuthRequestContractError` without leaking internal validation details or calling transport; preserve explicit OAuth session errors and asynchronous HTTP/response errors ([#116](https://github.com/vibeunion/supauth/issues/116)) ([c2a901b](https://github.com/vibeunion/supauth/commit/c2a901b66ae78a3080fab7f6dfb3b55f14df293f))
* **tests:** validate effective HTTP methods through `Request`, retaining the existing implicit GET behavior; cover invalid application inputs, redacted errors and zero transport calls without type-check suppressions ([#116](https://github.com/vibeunion/supauth/issues/116)) ([c2a901b](https://github.com/vibeunion/supauth/commit/c2a901b66ae78a3080fab7f6dfb3b55f14df293f))

## [0.7.0](https://github.com/vibeunion/supauth/compare/sdk-typescript-v0.6.0...sdk-typescript-v0.7.0) (2026-09-12)


### Features

* **sdk:** guard explicitly refreshable OAuth clients ([#113](https://github.com/vibeunion/supauth/issues/113)) ([2b8da70](https://github.com/vibeunion/supauth/commit/2b8da708add605602efe1941bd250ac70e94af42))

## [0.6.0](https://github.com/vibeunion/supauth/compare/sdk-typescript-v0.5.7...sdk-typescript-v0.6.0) (2026-09-07)


### Features

* **sdk:** validate request contracts and permission receipts ([#106](https://github.com/vibeunion/supauth/issues/106)) ([0ec0702](https://github.com/vibeunion/supauth/commit/0ec070241aaf60a46107bfca2c2119925d30ff63))

## [0.5.7](https://github.com/vibeunion/supauth/compare/sdk-typescript-v0.5.6...sdk-typescript-v0.5.7) (2026-09-07)


### Bug Fixes

* **sdk:** validate runtime responses and explicit void results ([#104](https://github.com/vibeunion/supauth/issues/104)) ([c68802e](https://github.com/vibeunion/supauth/commit/c68802ece86aa362f02e7e9c860e57518fd28d2d))

## [0.5.6](https://github.com/vibeunion/supauth/compare/sdk-typescript-v0.5.5...sdk-typescript-v0.5.6) (2026-09-05)


### Bug Fixes

* harden auth server contracts and provisioning ([8360b32](https://github.com/vibeunion/supauth/commit/8360b32ab2548693ae64248bc53fe5e0c8a3ac55))


### Miscellaneous Chores

* **deps:** upgrade dependencies to latest and migrate svadmin ([378aa88](https://github.com/vibeunion/supauth/commit/378aa8880b6c7757d02c30dabe3034af9fb2b4e5))

## [0.5.5](https://github.com/vibeunion/supauth/compare/sdk-typescript-v0.5.4...sdk-typescript-v0.5.5) (2026-08-18)


### Bug Fixes

* harden management boundaries and installer ([566b00b](https://github.com/vibeunion/supauth/commit/566b00bf562338c8f8c403020326ff3de893a15b))
* harden management boundaries and installer ([64dfd18](https://github.com/vibeunion/supauth/commit/64dfd1876540f389ce38958612fc93c7932d3910))

## [0.5.4](https://github.com/vibeunion/supauth/compare/sdk-typescript-v0.5.3...sdk-typescript-v0.5.4) (2026-08-18)


### Bug Fixes

* resolve code quality findings ([eb83fd0](https://github.com/vibeunion/supauth/commit/eb83fd0c9856d07b71e53f8ced7981c28496361c))
* resolve code quality findings ([8840964](https://github.com/vibeunion/supauth/commit/88409644602dccc38cf88b4cd94f70d0ef9dbcbe))

## [0.5.3](https://github.com/vibeunion/supauth/compare/sdk-typescript-v0.5.2...sdk-typescript-v0.5.3) (2026-08-18)


### Miscellaneous Chores

* trigger release checks ([eda49b1](https://github.com/vibeunion/supauth/commit/eda49b17bcd11d5d74c35ea37399f1cd73416d94))

## [0.5.2](https://github.com/vibeunion/supauth/compare/sdk-typescript-v0.5.1...sdk-typescript-v0.5.2) (2026-08-18)


### Miscellaneous Chores

* update repository URLs to vibeunion/supauth ([#79](https://github.com/vibeunion/supauth/issues/79)) ([7527319](https://github.com/vibeunion/supauth/commit/752731959a39ea35788f78d2a2ea9f5f9fbcbfba))

## [0.5.1](https://github.com/zuohuadong/supauth/compare/sdk-typescript-v0.5.0...sdk-typescript-v0.5.1) (2026-08-02)


### Bug Fixes

* **auth:** harden SupAuth release and admin boundaries ([e0adfc0](https://github.com/zuohuadong/supauth/commit/e0adfc012cf1d8db6e5ef4c7ce5a68031a3ebdc3))

## [0.5.0](https://github.com/zuohuadong/supauth/compare/sdk-typescript-v0.4.0...sdk-typescript-v0.5.0) (2026-07-30)


### Features

* **rbac:** scope role management by application ([318323c](https://github.com/zuohuadong/supauth/commit/318323c7769a61437977088f8b2be6d11b1a9779))

## [0.4.0](https://github.com/zuohuadong/supauth/compare/sdk-typescript-v0.3.0...sdk-typescript-v0.4.0) (2026-07-29)


### Features

* add application-specific sign-in experience ([7b865fb](https://github.com/zuohuadong/supauth/commit/7b865fb27de72985db75db644411b67d527c9114))
* add authorization compiler and auth hooks bridge ([d86a298](https://github.com/zuohuadong/supauth/commit/d86a2984165fd141cab1a6e0be4e15ad39981d54))
* add release-please CI, npm publish pipeline, and auth-ui hosted page error handling ([db46032](https://github.com/zuohuadong/supauth/commit/db460328a23b0803bbcebaf958fd20b87e5d8481))
* add supabase auth-ui bridge sdk ([2f834c2](https://github.com/zuohuadong/supauth/commit/2f834c2af151eb7bf191f5f85b068bb15bd8da51))
* add Supabase compatibility validation ([a0f5733](https://github.com/zuohuadong/supauth/commit/a0f5733dc9df37141f1f76619081ff096c0a4a8c))
* **admin-console:** improve SupaCloud-backed diagnostics ([#19](https://github.com/zuohuadong/supauth/issues/19)) ([aabec40](https://github.com/zuohuadong/supauth/commit/aabec405c07a4df26f54aeb2bf2ae49162a1f0cf))
* **auth-ui:** add @supaoauth/sdk-auth-ui bridge package ([2f834c2](https://github.com/zuohuadong/supauth/commit/2f834c2af151eb7bf191f5f85b068bb15bd8da51))
* **auth:** ship GoTrue-only SupaOAuth 0.3.0 ([ab78f72](https://github.com/zuohuadong/supauth/commit/ab78f7220c451d42630a6b4d724550c98e041361))
* complete P0-P2 tasks — roles, bindings, webhooks delivery, sync, docs, UI ([3e88b39](https://github.com/zuohuadong/supauth/commit/3e88b39ca20014ad311165998a10afaf3e2bccf4))
* extend IdP capabilities — tenant config, enterprise SSO, consents, org templates, passkeys, provisioning, API versioning, security config, DR scripts, docs ([ac8a49f](https://github.com/zuohuadong/supauth/commit/ac8a49f78f049ed3c27408d91ef8de1fa6c14aaf))
* mature hosted auth customization and rbac console ([2883a6a](https://github.com/zuohuadong/supauth/commit/2883a6aba37c852c2a4d78382ea93d53db38dd29))
* rename [@supaoauth](https://github.com/supaoauth) to [@supauth](https://github.com/supauth) scope and fix SDK publish build chain ([894ad52](https://github.com/zuohuadong/supauth/commit/894ad525b6270e54a69699460f2384166fa265f1))
* **sdk:** extend public auth contract ([2f834c2](https://github.com/zuohuadong/supauth/commit/2f834c2af151eb7bf191f5f85b068bb15bd8da51))


### Bug Fixes

* **port:** use 4010 as default auth-server port ([6c61115](https://github.com/zuohuadong/supauth/commit/6c6111511e3c53fb9769aa6526a3c81b7ea4ab4d))
* rename [@supaoauth](https://github.com/supaoauth) to [@supauth](https://github.com/supauth) scope in SDK package.json files ([c13d369](https://github.com/zuohuadong/supauth/commit/c13d369bb87d3f327219f4086cd835cf1881ebc7))


### Documentation

* add SDK usage to README and per-package README files ([e3e10a1](https://github.com/zuohuadong/supauth/commit/e3e10a17dc05efc04b21dfb7a13f16ec7e3360d2))


### Miscellaneous Chores

* release main ([15fe62b](https://github.com/zuohuadong/supauth/commit/15fe62b9516e5a913ff1638ca47b7484422f1314))
* release main ([9a4afbc](https://github.com/zuohuadong/supauth/commit/9a4afbcd5f4ec8bb5501690000064e3c6267d874))
* release main ([#17](https://github.com/zuohuadong/supauth/issues/17)) ([19a118f](https://github.com/zuohuadong/supauth/commit/19a118f67c0caae73f99b3262948dd5d7084bbb6))
* upgrade Supabase and SupaCloud SDK compatibility ([b9e9ac8](https://github.com/zuohuadong/supauth/commit/b9e9ac821e617e88443921ae789e7633363395f3))

## [0.2.0](https://github.com/zuohuadong/supauth/compare/sdk-typescript-v0.1.0...sdk-typescript-v0.2.0) (2026-06-19)


### Features

* **admin-console:** improve SupaCloud-backed diagnostics ([#19](https://github.com/zuohuadong/supauth/issues/19)) ([aabec40](https://github.com/zuohuadong/supauth/commit/aabec405c07a4df26f54aeb2bf2ae49162a1f0cf))

## [0.1.0](https://github.com/zuohuadong/supauth/compare/sdk-typescript-v0.0.1...sdk-typescript-v0.1.0) (2026-06-04)


### Features

* add application-specific sign-in experience ([7b865fb](https://github.com/zuohuadong/supauth/commit/7b865fb27de72985db75db644411b67d527c9114))
* add authorization compiler and auth hooks bridge ([d86a298](https://github.com/zuohuadong/supauth/commit/d86a2984165fd141cab1a6e0be4e15ad39981d54))
* add release-please CI, npm publish pipeline, and auth-ui hosted page error handling ([2ef0a8d](https://github.com/zuohuadong/supauth/commit/2ef0a8da34d33aeba0dd617a0206d5e3193b20a8))
* add supabase auth-ui bridge sdk ([3b911c1](https://github.com/zuohuadong/supauth/commit/3b911c14048010c021160e8dfbaf455152f9761c))
* add Supabase compatibility validation ([a0f5733](https://github.com/zuohuadong/supauth/commit/a0f5733dc9df37141f1f76619081ff096c0a4a8c))
* **auth-ui:** add @supaoauth/sdk-auth-ui bridge package ([3b911c1](https://github.com/zuohuadong/supauth/commit/3b911c14048010c021160e8dfbaf455152f9761c))
* complete P0-P2 tasks — roles, bindings, webhooks delivery, sync, docs, UI ([3e88b39](https://github.com/zuohuadong/supauth/commit/3e88b39ca20014ad311165998a10afaf3e2bccf4))
* extend IdP capabilities — tenant config, enterprise SSO, consents, org templates, passkeys, provisioning, API versioning, security config, DR scripts, docs ([ac8a49f](https://github.com/zuohuadong/supauth/commit/ac8a49f78f049ed3c27408d91ef8de1fa6c14aaf))
* rename [@supaoauth](https://github.com/supaoauth) to [@supauth](https://github.com/supauth) scope and fix SDK publish build chain ([65ae780](https://github.com/zuohuadong/supauth/commit/65ae780bb074d5a5cbf76888e1235375139e077c))
* **sdk:** extend public auth contract ([3b911c1](https://github.com/zuohuadong/supauth/commit/3b911c14048010c021160e8dfbaf455152f9761c))


### Bug Fixes

* **port:** use 4010 as default auth-server port ([66546b5](https://github.com/zuohuadong/supauth/commit/66546b56b0a6e5aa8041a0a1e34b953818375402))
* rename [@supaoauth](https://github.com/supaoauth) to [@supauth](https://github.com/supauth) scope in SDK package.json files ([dbaf9b3](https://github.com/zuohuadong/supauth/commit/dbaf9b3a6f03ffaad64a98544c39a81785a32179))


### Documentation

* add SDK usage to README and per-package README files ([3ff54f2](https://github.com/zuohuadong/supauth/commit/3ff54f25805915a102bd9ed6a120286bda6b24f4))
