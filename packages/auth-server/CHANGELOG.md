# Changelog

## [0.16.0](https://github.com/vibeunion/supauth/compare/auth-server-v0.15.1...auth-server-v0.16.0) (2027-01-01)


### Features

* **auth-server:** add SupaCloud delivery HTTP host and align svadmin 0.94.0 patch ([24e0a9b](https://github.com/vibeunion/supauth/commit/24e0a9bc2418b69e6277fee2f295002218de5859))
* **auth-server:** migrate HTTP runtime from elysia adapter to @supacloud/host and enforce zero-eval bundle gate ([89cf938](https://github.com/vibeunion/supauth/commit/89cf938c03ceaf8c45a7b7df50cee2da6aa7baa5))
* **auth:** pure FerrisKey OIDC 2.1 single-track cutover and legacy project migration ([#161](https://github.com/vibeunion/supauth/issues/161)) ([7287f97](https://github.com/vibeunion/supauth/commit/7287f9711f708cdf7341775ffe571792a689f1d5))
* **db:** enforce forced RLS and harden overlay helper grants ([4363215](https://github.com/vibeunion/supauth/commit/43632154b4f09f96c3d31605cad29c92a92e0110))
* **deps:** migrate to latest SupaCloud and SVAdmin contracts ([07d9040](https://github.com/vibeunion/supauth/commit/07d904003f37ff5be9b909b29315138e0256d62e))
* **hosted-mfa:** add inline TOTP enrollment, prompt cooldown, multi-factor challenge and /account MFA hardening ([d9ca475](https://github.com/vibeunion/supauth/commit/d9ca475d34eeeac53a80cec2c637be783a898542))
* **mfa:** add Logto-aligned MFA control plane, policy contracts, SDK and /mfa console ([b1e124e](https://github.com/vibeunion/supauth/commit/b1e124e1755a6e8f891f993754db84894d9915f1))


### Bug Fixes

* **oauth:** keep consent approval working with insert-only overlay role ([73acc7a](https://github.com/vibeunion/supauth/commit/73acc7a2ebc0d7b68a53d14c9e2da47f91d35bb6))
* **oauth:** map GoTrue terminal authorization 400 to restartable 404 ([44cd5c6](https://github.com/vibeunion/supauth/commit/44cd5c6296c7be895d1819f2a20cd6eb84a826dc))


### Miscellaneous Chores

* **deps:** 升级 SVAdmin 与 SupaCloud 至最新版并完成兼容迁移 ([d16aa13](https://github.com/vibeunion/supauth/commit/d16aa13ebaa63e57a2fd97ed916e2881f6803eb1))

## [0.15.1](https://github.com/vibeunion/supauth/compare/auth-server-v0.15.0...auth-server-v0.15.1) (2026-12-20)


### Miscellaneous Chores

* **typecheck,fmt:** adopt Bun 1.5.0 incremental bun check -i and bun fmt scripts ([#157](https://github.com/vibeunion/supauth/issues/157)) ([56ebcac](https://github.com/vibeunion/supauth/commit/56ebcac3e95167918bae89c743ab1e05fec6321e))

## [0.15.0](https://github.com/vibeunion/supauth/compare/auth-server-v0.14.0...auth-server-v0.15.0) (2026-12-17)


### Features

* **auth:** adopt SupaCloud route permissions and upgrade admin tooling ([7eb4d2d](https://github.com/vibeunion/supauth/commit/7eb4d2db840f973c762e9ef84ac2a4dd6bf8220b))
* **auth:** migrate permissions to colon canonical syntax ([5e871c9](https://github.com/vibeunion/supauth/commit/5e871c97c2af5e1577653fc8b605a573d17648de))
* **supauth:** 升级 SupaCloud 0.80/0.47/0.36/0.51.1/0.12 与 SVAdmin 0.148/0.14 工具链及查询治理基线 ([81fdffd](https://github.com/vibeunion/supauth/commit/81fdffd81889b87206179165d3b3ce354ec2b517))
* **supauth:** 升级 SupaCloud 0.81.0/0.48.0 并修复 AdminLayout 动态桶导入导致的快捷键冒烟失败 ([4905a74](https://github.com/vibeunion/supauth/commit/4905a740de3d7f776ca735e85f1a78c7d72bbc96))


### Bug Fixes

* **auth:** harden colon permission migration and admin projection ([88bddaf](https://github.com/vibeunion/supauth/commit/88bddafbbd565e00d515858e4e8b5c5133981362))

## [0.14.0](https://github.com/vibeunion/supauth/compare/auth-server-v0.13.0...auth-server-v0.14.0) (2026-12-10)


### Features

* **platform:** add identity analytics, B2B org loop, dark mode, MCP tooling, and security controls ([59149f9](https://github.com/vibeunion/supauth/commit/59149f990da4b0cdc4a8d6285caa05215f726cc0))


### Miscellaneous Chores

* **deps:** upgrade SupaCloud toolchain ([616d2fe](https://github.com/vibeunion/supauth/commit/616d2fed5eaa9e0495a41326e2b52828f84b3d31))
* **deps:** upgrade SupaCloud toolchain to compiler 0.70 and elysia rc.6 ([583b5f5](https://github.com/vibeunion/supauth/commit/583b5f5d78aa21e255c9a6e74e1a3fbc3ad71e88))

## [0.13.0](https://github.com/vibeunion/supauth/compare/auth-server-v0.12.0...auth-server-v0.13.0) (2026-12-06)


### Features

* **auth:** support default login email domains ([89fcb38](https://github.com/vibeunion/supauth/commit/89fcb38b207b3ee7bb398fabb1a8d4d1506c7448))
* **hosted:** add en/zh-CN localization for hosted account, change-password, and logout pages ([8e52ffd](https://github.com/vibeunion/supauth/commit/8e52ffdb9b1d497ccad4b00c17447ddead9c9a21))
* **hosted:** remove inline onclick, add language switcher, and complete hosted en/zh-CN localization ([381a80f](https://github.com/vibeunion/supauth/commit/381a80f95ba5353db173db92e534bca0187a4250))


### Bug Fixes

* **auth:** 托管退出页按 global scope 撤销 SSO 会话 ([#147](https://github.com/vibeunion/supauth/issues/147)) ([018c769](https://github.com/vibeunion/supauth/commit/018c76973d12bc2f185be8896f08daddcbbc3e6b))
* **hosted:** close missing style tag in account.html and add Chromium E2E smoke suite ([ad3e660](https://github.com/vibeunion/supauth/commit/ad3e66074f35b191765d92f3258624b99e27958c))
* **hosted:** guard documentElement access in minimal DOM environments ([8ca2110](https://github.com/vibeunion/supauth/commit/8ca21105ce3036090b7b5b188b2fe900117135f0))
* **hosted:** load public-api-base before hosted authorize script ([7d23439](https://github.com/vibeunion/supauth/commit/7d23439bac5b0549c9b183abd1b79b9f6768c9f7))
* **security:** harden auth-server webhooks, auth sessions, CORS, and self-contained docs ([0c17260](https://github.com/vibeunion/supauth/commit/0c17260bd46f941f095ddf8440e5fbb6e14a8176))


### Elegance & Refactoring

* **auth-server:** split adapter, account self-service, and sign-in custom-ui modules ([88f7586](https://github.com/vibeunion/supauth/commit/88f7586018d956a87d0a7560e4aeb67dd855095b))
* split admin api client, installer, adapter, and hosted helpers ([d7e748a](https://github.com/vibeunion/supauth/commit/d7e748a1cf74ae7c25fb99210b7e033579c56afe))
* split remaining large auth routes, hosted views, SDK transport, and tooling scripts ([f1e2d43](https://github.com/vibeunion/supauth/commit/f1e2d4346b28ec00599f7be3c1a3d00a04cf0dbd))


### Miscellaneous Chores

* **auth:** update generated hosted-pages bundle after dependency alignment ([c1b4170](https://github.com/vibeunion/supauth/commit/c1b417045948cdae4638954fe65f875fefde4a0d))
* **deps:** upgrade SupaCloud and SVAdmin dependencies and prune obsolete patches ([891799d](https://github.com/vibeunion/supauth/commit/891799d482f21ef9680be109ad0fa6cf580995b0))
* **deps:** upgrade SupaCloud, SVAdmin UI, Tailwind, and jose patch releases ([ea1fe09](https://github.com/vibeunion/supauth/commit/ea1fe090094520f2669202d97548f7c51e1f1fb1))
* **openapi:** refresh reviewed baseline for tenant-config sign_in ([8dc10a3](https://github.com/vibeunion/supauth/commit/8dc10a3361f0277f3571cc367286c1a7e9061d0b))

## [0.12.0](https://github.com/vibeunion/supauth/compare/auth-server-v0.11.0...auth-server-v0.12.0) (2026-11-17)


### Features

* **auth:** migrate to latest SupaCloud app and SVAdmin UI ([f2fd67d](https://github.com/vibeunion/supauth/commit/f2fd67d089238bfdb2cd190220b5fac84e741aa5))


### Bug Fixes

* **auth:** retry transient upstream GETs and advertise Retry-After ([#144](https://github.com/vibeunion/supauth/issues/144)) ([#145](https://github.com/vibeunion/supauth/issues/145)) ([80db11b](https://github.com/vibeunion/supauth/commit/80db11bdb7718ac20df8b7cdc9a70b72bd25066a))
* **release:** complete SupaCloud deployment upgrade ([d420f3b](https://github.com/vibeunion/supauth/commit/d420f3b6e7a7ccf1ad55e84e306306f69d3aa2ee))


### Miscellaneous Chores

* upgrade SupaCloud and SVAdmin dependencies ([9fdc316](https://github.com/vibeunion/supauth/commit/9fdc3164c6acf435a5de2a7411003e52484939d5))

## [0.11.0](https://github.com/vibeunion/supauth/compare/auth-server-v0.10.1...auth-server-v0.11.0) (2026-10-26)


### Features

* **auth:** migrate to latest SupaCloud app ([#140](https://github.com/vibeunion/supauth/issues/140)) ([6dfd41a](https://github.com/vibeunion/supauth/commit/6dfd41a2a49e7f31b9f2e000ae735124873d89cf))


### Bug Fixes

* **auth:** preserve forced reauthentication handoff ([#142](https://github.com/vibeunion/supauth/issues/142)) ([bbefb0d](https://github.com/vibeunion/supauth/commit/bbefb0d967d32ea16c2486d0d2902eb60c9e9d6c))

## [0.10.1](https://github.com/vibeunion/supauth/compare/auth-server-v0.10.0...auth-server-v0.10.1) (2026-10-06)


### Bug Fixes

* **auth:** avoid node:http in edge runtime ([#134](https://github.com/vibeunion/supauth/issues/134)) ([9189ba7](https://github.com/vibeunion/supauth/commit/9189ba759d88f8d0e00bc6ba1c9ccb84b59f47f3))

## [0.10.0](https://github.com/vibeunion/supauth/compare/auth-server-v0.9.1...auth-server-v0.10.0) (2026-10-03)


### Features

* **auth:** migrate to compiled SupaCloud architecture ([#132](https://github.com/vibeunion/supauth/issues/132)) ([f8d6c4f](https://github.com/vibeunion/supauth/commit/f8d6c4febf30fe7c9c98839f1caff6973c3a18af))
* **db:** use Bun SQL for SupaOAuth metadata ([#130](https://github.com/vibeunion/supauth/issues/130)) ([3d8d594](https://github.com/vibeunion/supauth/commit/3d8d594957e11b2840b013f55684e79755ebb7a7))


### Bug Fixes

* **auth:** prefer application name over internal project name for sign-in title ([#3436](https://github.com/vibeunion/supauth/issues/3436)) ([#127](https://github.com/vibeunion/supauth/issues/127)) ([d020ad8](https://github.com/vibeunion/supauth/commit/d020ad84af58087b8a3a17931070ca9de52fefb1))
* **auth:** prefer project display name over internal machine name for sign-in title ([#3436](https://github.com/vibeunion/supauth/issues/3436)) ([#131](https://github.com/vibeunion/supauth/issues/131)) ([2a62ae5](https://github.com/vibeunion/supauth/commit/2a62ae51c051eae6e8c840f4cbc5b3d39823c5e1))


### Elegance & Refactoring

* **db:** separate hosted SQL sources from migration execution ([#133](https://github.com/vibeunion/supauth/issues/133)) ([39919a0](https://github.com/vibeunion/supauth/commit/39919a0f295e79c96e895526c239c426eec4e570))

## [0.9.1](https://github.com/vibeunion/supauth/compare/auth-server-v0.9.0...auth-server-v0.9.1) (2026-09-21)


### Bug Fixes

* **auth:** preserve missing OAuth authorization errors ([#117](https://github.com/vibeunion/supauth/issues/117)) ([82fb3a0](https://github.com/vibeunion/supauth/commit/82fb3a03be00431f9024dd42bed90d60c5241a26))

## [0.9.0](https://github.com/vibeunion/supauth/compare/auth-server-v0.8.10...auth-server-v0.9.0) (2026-09-18)


### Features

* adopt strict SupaCloud contracts ([2f59ffa](https://github.com/vibeunion/supauth/commit/2f59ffa9dce9e0145492eb2368dad6aa37bfff63))

## [0.8.10](https://github.com/vibeunion/supauth/compare/auth-server-v0.8.9...auth-server-v0.8.10) (2026-09-07)


### Bug Fixes

* **auth:** simplify public account claiming to require external ID only ([#102](https://github.com/vibeunion/supauth/issues/102)) ([a4eb699](https://github.com/vibeunion/supauth/commit/a4eb699e62db214d26690b111ad1a74226e9188e))

## [0.8.9](https://github.com/vibeunion/supauth/compare/auth-server-v0.8.8...auth-server-v0.8.9) (2026-09-05)


### Bug Fixes

* **compat:** harden GoTrue 2.196 release gates ([cac13e1](https://github.com/vibeunion/supauth/commit/cac13e157307785695b3235d8b8291f522b8e08f))
* **compat:** harden GoTrue 2.196 release gates ([99d1963](https://github.com/vibeunion/supauth/commit/99d1963831f6f5a27681024b2b9de6413c7e635a))
* handle latest file-type in supauth build ([9090496](https://github.com/vibeunion/supauth/commit/9090496f23d8ded2981780059e7db2f307f0e803))
* harden auth server contracts and provisioning ([8360b32](https://github.com/vibeunion/supauth/commit/8360b32ab2548693ae64248bc53fe5e0c8a3ac55))


### Miscellaneous Chores

* **deps:** upgrade dependencies to latest and migrate svadmin ([378aa88](https://github.com/vibeunion/supauth/commit/378aa8880b6c7757d02c30dabe3034af9fb2b4e5))

## [0.8.8](https://github.com/vibeunion/supauth/compare/auth-server-v0.8.7...auth-server-v0.8.8) (2026-08-19)


### Bug Fixes

* **auth:** restore magic-link OAuth sessions ([fa613c8](https://github.com/vibeunion/supauth/commit/fa613c8abfd7f72a234b3fbcc08457b83cc5dda2))
* **auth:** restore magic-link OAuth sessions ([9130308](https://github.com/vibeunion/supauth/commit/9130308015324840cc82453e375b74d5b7f679c6))

## [0.8.7](https://github.com/vibeunion/supauth/compare/auth-server-v0.8.6...auth-server-v0.8.7) (2026-08-18)


### Bug Fixes

* harden management boundaries and installer ([566b00b](https://github.com/vibeunion/supauth/commit/566b00bf562338c8f8c403020326ff3de893a15b))
* harden management boundaries and installer ([64dfd18](https://github.com/vibeunion/supauth/commit/64dfd1876540f389ce38958612fc93c7932d3910))
* **webhooks:** preserve accepted enqueue status ([84ba3ea](https://github.com/vibeunion/supauth/commit/84ba3ea946d02be106d5f81df1b6c6ef7b2a1cd4))
* **webhooks:** preserve accepted enqueue status ([edb1606](https://github.com/vibeunion/supauth/commit/edb160670d4ae5199e11464bde8979fa1adaa2e7))

## [0.8.6](https://github.com/vibeunion/supauth/compare/auth-server-v0.8.5...auth-server-v0.8.6) (2026-08-18)


### Bug Fixes

* resolve code quality findings ([eb83fd0](https://github.com/vibeunion/supauth/commit/eb83fd0c9856d07b71e53f8ced7981c28496361c))
* resolve code quality findings ([8840964](https://github.com/vibeunion/supauth/commit/88409644602dccc38cf88b4cd94f70d0ef9dbcbe))

## [0.8.5](https://github.com/vibeunion/supauth/compare/auth-server-v0.8.4...auth-server-v0.8.5) (2026-08-18)


### Bug Fixes

* **auth:** preserve missing-user delete contract ([092f569](https://github.com/vibeunion/supauth/commit/092f569f78a2dc887418edb63f5c663a155b551e))
* **auth:** preserve missing-user delete contract ([59b6dc2](https://github.com/vibeunion/supauth/commit/59b6dc2acf83acdd63ea1350286fdfbbd1ca34cc))
* **connectors:** separate visibility from runtime state ([2abf280](https://github.com/vibeunion/supauth/commit/2abf28069859e304e8324048ec59081ce9fd5010))
* **connectors:** separate visibility from runtime state ([1f1b53e](https://github.com/vibeunion/supauth/commit/1f1b53ea9ffd06942d22252306df70f6cbf77b1a))
* **rbac:** persist inline role permissions ([ca1bd45](https://github.com/vibeunion/supauth/commit/ca1bd4594f11aaecfb826b79022d4a4ce90880f2))
* **rbac:** persist inline role permissions ([50b2905](https://github.com/vibeunion/supauth/commit/50b29053039685ceba53f5210692319c3570070f))

## [0.8.4](https://github.com/vibeunion/supauth/compare/auth-server-v0.8.3...auth-server-v0.8.4) (2026-08-18)


### Bug Fixes

* **auth:** validate user management boundaries ([96c3452](https://github.com/vibeunion/supauth/commit/96c34522372f1bb0f5698bf633d49f30df3945a0))
* **auth:** validate user management boundaries ([046cbe4](https://github.com/vibeunion/supauth/commit/046cbe4cfd1ab3dfe8e7da13ed7460df09552fe9))

## [0.8.3](https://github.com/vibeunion/supauth/compare/auth-server-v0.8.2...auth-server-v0.8.3) (2026-08-18)


### Bug Fixes

* **admin:** restore branding asset previews ([685d176](https://github.com/vibeunion/supauth/commit/685d176b836e5d3c5df692d48c4aca49617b90f3))
* **admin:** restore branding asset previews ([59717f2](https://github.com/vibeunion/supauth/commit/59717f2478c97f8b9ee487bfd0c015b76da86a02))

## [0.8.2](https://github.com/zuohuadong/supauth/compare/auth-server-v0.8.1...auth-server-v0.8.2) (2026-08-15)


### Bug Fixes

* **connectors:** retry confirmed runtime failures ([00f3b40](https://github.com/zuohuadong/supauth/commit/00f3b40e2bd4e9dd9b24121bc371e2769cfe579b))
* **connectors:** retry confirmed runtime failures ([8fd07cc](https://github.com/zuohuadong/supauth/commit/8fd07cc6e02d5e7fa08d59f97430a32e42799c0b))
* **storage:** separate Storage service credentials ([57ba124](https://github.com/zuohuadong/supauth/commit/57ba1242e5e1f31bfffdc553699ec0d4074ccb1d))
* **storage:** separate Storage service credentials ([8e5a597](https://github.com/zuohuadong/supauth/commit/8e5a597ffed8327de56a0c696f2234544b74ce34))

## [0.8.1](https://github.com/zuohuadong/supauth/compare/auth-server-v0.8.0...auth-server-v0.8.1) (2026-08-13)


### Bug Fixes

* **auth:** localize account accessibility labels ([#72](https://github.com/zuohuadong/supauth/issues/72)) ([d790e8a](https://github.com/zuohuadong/supauth/commit/d790e8aa75784fb513f58218071500736183b3a3))
* **auth:** localize hosted account title ([#70](https://github.com/zuohuadong/supauth/issues/70)) ([dacb5bd](https://github.com/zuohuadong/supauth/commit/dacb5bd159d4735b6ded6a1ac76d544764f8e1bd))

## [0.8.0](https://github.com/zuohuadong/supauth/compare/auth-server-v0.7.2...auth-server-v0.8.0) (2026-08-13)


### Features

* **compat:** support GoTrue v2.195 runtime contracts ([139d05c](https://github.com/zuohuadong/supauth/commit/139d05c98b8d378ae47851e9d39bb01cc7bb0077))
* **compat:** validate GoTrue v2.195 runtime contracts ([5992eef](https://github.com/zuohuadong/supauth/commit/5992eeff1aa3b39748ae2db7850bb90fdc998cad))


### Bug Fixes

* **account:** handle banned GoTrue users safely ([0002850](https://github.com/zuohuadong/supauth/commit/00028505e9efd3d450689dec2a007c6b4dd828cd))
* **admin:** refine branding and connector feedback ([#58](https://github.com/zuohuadong/supauth/issues/58)) ([7f9aaaa](https://github.com/zuohuadong/supauth/commit/7f9aaaa467373fa8f5bba8caafd1e8436325c8f1))
* **auth:** report active signing algorithm ([#66](https://github.com/zuohuadong/supauth/issues/66)) ([78b8e4a](https://github.com/zuohuadong/supauth/commit/78b8e4ae9ceb39091931dcce0d499887ca959eef))
* **connectors:** enforce runtime configuration ([9f71d2b](https://github.com/zuohuadong/supauth/commit/9f71d2bdccb1bddadc976150d99be0fbfe50e158))
* **connectors:** enforce runtime configuration ([b6ae620](https://github.com/zuohuadong/supauth/commit/b6ae62094003e18d2204128d2426bfe4977f036a))
* **provisioning:** preserve structured failures ([58c742d](https://github.com/zuohuadong/supauth/commit/58c742df2cefbd2cc825cb54079d06ab14c1ac7c))
* **provisioning:** preserve structured failures ([03d9901](https://github.com/zuohuadong/supauth/commit/03d9901351aec1f70d42686cbf4689f6ff4a1a76))
* **storage:** degrade branding uploads safely ([6fb46c9](https://github.com/zuohuadong/supauth/commit/6fb46c98ae5cbfcc1fa245e3a874d90d62f85ca9))
* **storage:** degrade branding uploads safely ([8b9f4b0](https://github.com/zuohuadong/supauth/commit/8b9f4b0d84615ede969f1f1ea4107d23c7b6026f))
* **storage:** normalize runtime fallback URL ([#67](https://github.com/zuohuadong/supauth/issues/67)) ([4d37b42](https://github.com/zuohuadong/supauth/commit/4d37b425c03e3812584e2402115e831502da3c9c))
* **storage:** preserve explicit URL priority ([#68](https://github.com/zuohuadong/supauth/issues/68)) ([245bd09](https://github.com/zuohuadong/supauth/commit/245bd090e14b71635b1d0c676e62e8715e59526b))

## [0.7.2](https://github.com/zuohuadong/supauth/compare/auth-server-v0.7.1...auth-server-v0.7.2) (2026-08-07)


### Bug Fixes

* **admin:** repair console form inputs and branding storage handling ([#53](https://github.com/zuohuadong/supauth/issues/53)) ([d7c72e6](https://github.com/zuohuadong/supauth/commit/d7c72e651b38ad1e603564c1c00efbac8ff79a70))
* **auth:** avoid Promise.allSettled in hosted sign-in resolution ([#56](https://github.com/zuohuadong/supauth/issues/56)) ([97a9ff7](https://github.com/zuohuadong/supauth/commit/97a9ff7a371cab35df0524d04b938830af6d5417))

## [0.7.1](https://github.com/zuohuadong/supauth/compare/auth-server-v0.7.0...auth-server-v0.7.1) (2026-08-05)


### Bug Fixes

* **admin:** repair organization creation flow ([22b86b0](https://github.com/zuohuadong/supauth/commit/22b86b0cef05a2d481a833fa124ed5a3ac2e328d))
* **admin:** repair organization creation flow ([#44](https://github.com/zuohuadong/supauth/issues/44)) ([01059a5](https://github.com/zuohuadong/supauth/commit/01059a52222e5c999b2c56ae1135f9f17078a7d3))
* **admin:** repair roles and organization templates ([#48](https://github.com/zuohuadong/supauth/issues/48)) ([0272d15](https://github.com/zuohuadong/supauth/commit/0272d158e54faecf9c87c811f8bc641048c30a40))
* **admin:** resolve CNB issues 5-9 ([c8415c7](https://github.com/zuohuadong/supauth/commit/c8415c710abace26c51f69de483f3f47b7c2dac4))
* **auth:** default organization JIT domains ([#52](https://github.com/zuohuadong/supauth/issues/52)) ([11e7b77](https://github.com/zuohuadong/supauth/commit/11e7b778f8594d249ce8fdd5a1bf1e9439f72b2e))
* **auth:** repair connector runtime workflows ([#45](https://github.com/zuohuadong/supauth/issues/45)) ([b4bee7e](https://github.com/zuohuadong/supauth/commit/b4bee7e3bc6d212dbc17154519b8f897c10854ad))
* **auth:** resolve CNB issues 17-21 ([#51](https://github.com/zuohuadong/supauth/issues/51)) ([2d3edf8](https://github.com/zuohuadong/supauth/commit/2d3edf8cf484dba73951a105117257f242c1360a))
* **connectors:** align SAML runtime readback ([#46](https://github.com/zuohuadong/supauth/issues/46)) ([c39ced9](https://github.com/zuohuadong/supauth/commit/c39ced99dedb29eca428b5d112797404a72b25e9))

## [0.7.0](https://github.com/zuohuadong/supauth/compare/auth-server-v0.6.2...auth-server-v0.7.0) (2026-08-05)


### Features

* **auth:** harden SupAuth control plane and console ([3b1b1db](https://github.com/zuohuadong/supauth/commit/3b1b1dbb015ea8a7424605c62df22907b5813b56))


### Bug Fixes

* **auth:** remove dormant Custom UI pipeline ([9c38c97](https://github.com/zuohuadong/supauth/commit/9c38c97520898b02d7434f26b244e71b6c855106))

## [0.6.2](https://github.com/zuohuadong/supauth/compare/auth-server-v0.6.1...auth-server-v0.6.2) (2026-08-04)


### Documentation

* **authorization:** align RBAC guidance with main ([9d36d5c](https://github.com/zuohuadong/supauth/commit/9d36d5c05cff66dc64a71208a56aed887972d0be))

## [0.6.1](https://github.com/zuohuadong/supauth/compare/auth-server-v0.6.0...auth-server-v0.6.1) (2026-08-04)


### Bug Fixes

* **auth:** build Edge Runtime compatible function ([386a17f](https://github.com/zuohuadong/supauth/commit/386a17f3eafd5c0c735f6ed69379753192e500af))
* **auth:** build Edge Runtime compatible function ([84a00fa](https://github.com/zuohuadong/supauth/commit/84a00faa1df14c1c75a6fccbcba0da7a432795a7))

## [0.6.0](https://github.com/zuohuadong/supauth/compare/auth-server-v0.5.1...auth-server-v0.6.0) (2026-08-04)


### Features

* add reusable application authorization kit ([3ed9ed5](https://github.com/zuohuadong/supauth/commit/3ed9ed534ee90c192dee3bd07184ca60c2d32cd5))
* **authorization:** add reusable application authorization kit ([ee26b83](https://github.com/zuohuadong/supauth/commit/ee26b835e07be66d9919dab3a9bcfbe785e26c8e))

## [0.5.1](https://github.com/zuohuadong/supauth/compare/auth-server-v0.5.0...auth-server-v0.5.1) (2026-08-02)


### Bug Fixes

* **auth:** harden SupAuth release and admin boundaries ([e0adfc0](https://github.com/zuohuadong/supauth/commit/e0adfc012cf1d8db6e5ef4c7ce5a68031a3ebdc3))

## [0.5.0](https://github.com/zuohuadong/supauth/compare/auth-server-v0.4.0...auth-server-v0.5.0) (2026-07-30)


### Features

* **admin:** make AAL2 enforcement configurable ([34ac1a9](https://github.com/zuohuadong/supauth/commit/34ac1a9ae614000bd8cf15517d42b509462600e6))
* **auth:** enforce admin SSO AAL2 baseline ([390fa3e](https://github.com/zuohuadong/supauth/commit/390fa3e480eda22b620ab8d6498351f44036e446))
* **rbac:** add application-scoped role management ([513660b](https://github.com/zuohuadong/supauth/commit/513660b8fcc814a8dfa2bda6ba733690941a178e))
* **rbac:** scope role management by application ([318323c](https://github.com/zuohuadong/supauth/commit/318323c7769a61437977088f8b2be6d11b1a9779))


### Bug Fixes

* **auth:** enforce live claim password policy ([c99f29c](https://github.com/zuohuadong/supauth/commit/c99f29c7e89f5f906d889b04a12a99a4a5be5430))
* **auth:** prevent claim password hint overlap ([6b57f7c](https://github.com/zuohuadong/supauth/commit/6b57f7c4cabb81406ccaee27b611c76982deba7d))
* **deploy:** use function scoped runtime env ([94c502c](https://github.com/zuohuadong/supauth/commit/94c502cc32c4b92013eda2049bf56b28b6dbf9f8))

## [0.4.0](https://github.com/zuohuadong/supauth/compare/auth-server-v0.3.0...auth-server-v0.4.0) (2026-07-29)


### Features

* add application-specific sign-in experience ([7b865fb](https://github.com/zuohuadong/supauth/commit/7b865fb27de72985db75db644411b67d527c9114))
* add authorization compiler and auth hooks bridge ([d86a298](https://github.com/zuohuadong/supauth/commit/d86a2984165fd141cab1a6e0be4e15ad39981d54))
* add gotrue-compatible sso authorize entry ([8f589e9](https://github.com/zuohuadong/supauth/commit/8f589e9ddb31e93c2ffd9553411c751e3edb1072))
* add release-please CI, npm publish pipeline, and auth-ui hosted page error handling ([db46032](https://github.com/zuohuadong/supauth/commit/db460328a23b0803bbcebaf958fd20b87e5d8481))
* add Supabase compatibility validation ([a0f5733](https://github.com/zuohuadong/supauth/commit/a0f5733dc9df37141f1f76619081ff096c0a4a8c))
* **admin-console:** improve SupaCloud-backed diagnostics ([#19](https://github.com/zuohuadong/supauth/issues/19)) ([aabec40](https://github.com/zuohuadong/supauth/commit/aabec405c07a4df26f54aeb2bf2ae49162a1f0cf))
* **admin:** add refresh-aware SSO requests ([b13be80](https://github.com/zuohuadong/supauth/commit/b13be80394e2b3969f1bacaf3ccc29f3aa72005e))
* **admin:** add refresh-aware SSO requests ([dd10032](https://github.com/zuohuadong/supauth/commit/dd100325c160a5dcd9f55df2cef2b9521112069f))
* align enterprise IAM with Supabase Auth compatibility ([4cfd321](https://github.com/zuohuadong/supauth/commit/4cfd32162346c76bdbca3ca78166f459749f881f))
* **auth:** add rotation-safe hosted sessions ([c49f677](https://github.com/zuohuadong/supauth/commit/c49f67714e3a83480237cd0053eb0fddc6bc6f2e))
* **auth:** add rotation-safe hosted sessions ([470b613](https://github.com/zuohuadong/supauth/commit/470b6137248cb44ebc6cb8c8eda7dc3ecdebad05))
* **auth:** ship GoTrue-only SupaOAuth 0.3.0 ([ab78f72](https://github.com/zuohuadong/supauth/commit/ab78f7220c451d42630a6b4d724550c98e041361))
* **brand:** drive system display name from sign-in-experience.page_title ([a297325](https://github.com/zuohuadong/supauth/commit/a297325133f29c4f31014047455731cc50380103))
* complete P0-25~P0-29 — adapter live contract, project-scoped reconcile, app_metadata merge safety, RBAC bridge, route gate ([b63ccda](https://github.com/zuohuadong/supauth/commit/b63ccda22840c546652887866b15dc76836a82f4))
* complete P0-P2 tasks — roles, bindings, webhooks delivery, sync, docs, UI ([3e88b39](https://github.com/zuohuadong/supauth/commit/3e88b39ca20014ad311165998a10afaf3e2bccf4))
* extend IdP capabilities — tenant config, enterprise SSO, consents, org templates, passkeys, provisioning, API versioning, security config, DR scripts, docs ([ac8a49f](https://github.com/zuohuadong/supauth/commit/ac8a49f78f049ed3c27408d91ef8de1fa6c14aaf))
* harden hosted account and admin auth ([c7dedee](https://github.com/zuohuadong/supauth/commit/c7dedee10376a271ba8feaa2b6c6fd7e929a96a3))
* hosted sign-in page — social login, custom phrases, signup/forgot-password UI, custom UI assets upload ([ab348e8](https://github.com/zuohuadong/supauth/commit/ab348e8cf9c54e13ab81f7ccf61aaaf666479771))
* **hosted-ui:** custom phrases from tenant_configs ([ab348e8](https://github.com/zuohuadong/supauth/commit/ab348e8cf9c54e13ab81f7ccf61aaaf666479771))
* **hosted-ui:** custom UI assets zip upload ([ab348e8](https://github.com/zuohuadong/supauth/commit/ab348e8cf9c54e13ab81f7ccf61aaaf666479771))
* **hosted-ui:** signup and forgot-password forms ([ab348e8](https://github.com/zuohuadong/supauth/commit/ab348e8cf9c54e13ab81f7ccf61aaaf666479771))
* **hosted-ui:** social login buttons from SupaCloud providers ([ab348e8](https://github.com/zuohuadong/supauth/commit/ab348e8cf9c54e13ab81f7ccf61aaaf666479771))
* mature hosted auth customization and rbac console ([2883a6a](https://github.com/zuohuadong/supauth/commit/2883a6aba37c852c2a4d78382ea93d53db38dd29))
* productize account center self-service ([3b3d22f](https://github.com/zuohuadong/supauth/commit/3b3d22fef6efc98bf3e47ecede900b0d7ce6ab99))
* rename [@supaoauth](https://github.com/supaoauth) to [@supauth](https://github.com/supauth) scope and fix SDK publish build chain ([894ad52](https://github.com/zuohuadong/supauth/commit/894ad525b6270e54a69699460f2384166fa265f1))
* run SupAuth as a SupaCloud app ([609acdf](https://github.com/zuohuadong/supauth/commit/609acdf807ece32f60b27673fcff1051410af947))
* run supauth as supacloud app ([95058b5](https://github.com/zuohuadong/supauth/commit/95058b589f72c24dd065a3ed5cf925205574068c))
* webhook durable queue, DB-backed security config, V4/V5 migrations, release gate hardening ([e019d10](https://github.com/zuohuadong/supauth/commit/e019d107b2ede9f0678269d97c8102905d958464))


### Bug Fixes

* add admin spa route fallback ([4939d9f](https://github.com/zuohuadong/supauth/commit/4939d9f8130ff46a37b92ec4346bc310c517a9e6))
* add admin spa route fallback ([7185859](https://github.com/zuohuadong/supauth/commit/71858598c740dc2b133f111f738eebb28cee96ad))
* address PR review findings ([10b758d](https://github.com/zuohuadong/supauth/commit/10b758df7defdee24f714265081f49c48928931b))
* **admin:** adopt rotation-safe sso sessions ([97c1b0a](https://github.com/zuohuadong/supauth/commit/97c1b0ad8eebfe2bc70a8da5896f1894ea48fef3))
* **auth-server:** export connector provider type ([9b9dd8f](https://github.com/zuohuadong/supauth/commit/9b9dd8f39d9c9e339fc2ea427da45f962bfca47b))
* **auth-server:** export connector provider type ([bff97ce](https://github.com/zuohuadong/supauth/commit/bff97ceeea823c948db28c73b35cf5f8c9440112))
* **auth-server:** harden hosted page path resolution ([1f7c11a](https://github.com/zuohuadong/supauth/commit/1f7c11a8de3344db2c3c5baf33788a42e08b5615))
* **auth-server:** harden sso client lookup ([282d53c](https://github.com/zuohuadong/supauth/commit/282d53c97eb90ec129f5c069d6f3b459857a3146))
* **auth-server:** only show enabled connectors on login page ([4961556](https://github.com/zuohuadong/supauth/commit/4961556b5d74298d9d9997836530dde827af4017))
* **auth-server:** resolve admin-console build path for Bun bundle ([c9bacf9](https://github.com/zuohuadong/supauth/commit/c9bacf90b4bae5a8ad0ac97da5ba1acc1076f93f))
* **auth:** accept case-insensitive bearer schemes ([af86e6b](https://github.com/zuohuadong/supauth/commit/af86e6b61a772fba2d7221a78a940cf09ebb9b0c))
* **auth:** allow registered client-only logout redirects ([2ef2391](https://github.com/zuohuadong/supauth/commit/2ef2391811dfb30c10c9f26362feaec5a934b946))
* **auth:** complete logout session flow ([8853b0c](https://github.com/zuohuadong/supauth/commit/8853b0c3a6bfa6edd1ec65a1be6193ce4606c4d4))
* **auth:** enforce deployable admin sso with strict compat ([95cbe7c](https://github.com/zuohuadong/supauth/commit/95cbe7cd8e474a7c6a4a4f3071e1a0c7535e9e7d))
* **auth:** harden hosted sign-in and account claiming ([27afc22](https://github.com/zuohuadong/supauth/commit/27afc22f4791419a77bc610ff321ec1c1a4df4c8))
* **auth:** harden project-scoped runtime reconciliation ([3a9ba57](https://github.com/zuohuadong/supauth/commit/3a9ba57adc179f055f0b136008d584b1d17774a0))
* **auth:** keep hosted session rotation safe ([4190c7c](https://github.com/zuohuadong/supauth/commit/4190c7c04c7d999aefc52546e8ccb2d974c95ee9))
* **auth:** prefer dedicated OAuth internal runtime URL ([efc9bf4](https://github.com/zuohuadong/supauth/commit/efc9bf450c7ba8fcc5864845e97ce261d5b4c72a))
* **auth:** preserve central idp oauth flow ([4607594](https://github.com/zuohuadong/supauth/commit/46075940595a9c30d2daab78155663ca13db9251))
* **auth:** resolve bundled admin console assets ([daadd1e](https://github.com/zuohuadong/supauth/commit/daadd1e4058ceebf0204e691e6fd37f9a73a02f3))
* **auth:** restore live admin sso oauth project routing ([d7d136f](https://github.com/zuohuadong/supauth/commit/d7d136fa13d12b8097bc00ba5977c44fcfacef20))
* **auth:** serve admin assets with safe media types ([243fc2e](https://github.com/zuohuadong/supauth/commit/243fc2e4298e4d92e5448ab27a047022c83a6976))
* **auth:** serve hosted login at /login ([6893e7b](https://github.com/zuohuadong/supauth/commit/6893e7b911b3a478c254db25eaacbe9e998397d1))
* **auth:** serve hosted oauth page with custom domain API base ([bad20e8](https://github.com/zuohuadong/supauth/commit/bad20e881f452cf9dbf0f2b55032c534355b1dfd))
* **auth:** stabilize account claims and project mapping ([964d3fd](https://github.com/zuohuadong/supauth/commit/964d3fd11b4371d48a23f79687a2bfc4d0073c95))
* **auth:** support standalone hosted login ([9d0b02b](https://github.com/zuohuadong/supauth/commit/9d0b02b20645d3803735a57687b74c1ca232c866))
* **auth:** surface signup runtime drift ([af75a69](https://github.com/zuohuadong/supauth/commit/af75a699d53a1c43b96590d30c3c44783f79b5b4))
* **auth:** surface signup runtime drift ([ec76910](https://github.com/zuohuadong/supauth/commit/ec769104db9fc4e9a76df081f0fa60446dcdf3cf))
* avoid spa fallback for admin assets ([c826e78](https://github.com/zuohuadong/supauth/commit/c826e78c0d25d9f375d26bacb42e5f28537cb4c1))
* avoid spa fallback for admin assets ([cd0075d](https://github.com/zuohuadong/supauth/commit/cd0075d2e9775e5725bf6efe9875f7cb765c8da1))
* **brand:** keep non-stock tenant system name from being overridden by app metadata ([e2d7a66](https://github.com/zuohuadong/supauth/commit/e2d7a66373da277d3389b8f0b2542c0f4d884f6e))
* **deploy:** support latest SupaCloud gateway ([564f914](https://github.com/zuohuadong/supauth/commit/564f914c50ed83d0dd911733e61523fa0393639f))
* **hosted-auth:** block expired authorization pages ([09f001a](https://github.com/zuohuadong/supauth/commit/09f001a678b04b19abf12d19c85ab7bd16454ff1))
* **hosted-auth:** require explicit connector enablement ([4ed8527](https://github.com/zuohuadong/supauth/commit/4ed8527c2ede785fa3b0c06c4461e290a7b0dfa2))
* **hosted-auth:** serve favicon on hosted pages ([671a96d](https://github.com/zuohuadong/supauth/commit/671a96d33e732dffcc4157bcacac6627ce57717b))
* **port:** use 4010 as default auth-server port ([6c61115](https://github.com/zuohuadong/supauth/commit/6c6111511e3c53fb9769aa6526a3c81b7ea4ab4d))
* resolve incomplete logout — clear GoTrue session cookie and inject end_session_endpoint ([0cfbb3f](https://github.com/zuohuadong/supauth/commit/0cfbb3f8ca372634da0169bf2941c849fa3cf6bb))


### Elegance & Refactoring

* **auth-server:** move hosted pages to dedicated route module ([#5](https://github.com/zuohuadong/supauth/issues/5)) ([49bb0df](https://github.com/zuohuadong/supauth/commit/49bb0dfb7032a4db386c4681a46ea931326c4b70))


### Miscellaneous Chores

* release main ([6567d04](https://github.com/zuohuadong/supauth/commit/6567d04d3572a875e373db01794af36e955c8f11))
* release main ([01226b4](https://github.com/zuohuadong/supauth/commit/01226b43a5fbb6710aab4361a5c9c8294015fc2e))
* release main ([01439f5](https://github.com/zuohuadong/supauth/commit/01439f5da1246a155ab9ec91621358b8e2382c60))
* release main ([700367f](https://github.com/zuohuadong/supauth/commit/700367f61c108b45d89692474646d0f89970e3a3))
* release main ([#17](https://github.com/zuohuadong/supauth/issues/17)) ([19a118f](https://github.com/zuohuadong/supauth/commit/19a118f67c0caae73f99b3262948dd5d7084bbb6))
* remove project-specific branding from repo ([dbc1c9c](https://github.com/zuohuadong/supauth/commit/dbc1c9c3d8600f0bdff056b429abc19af176565d))
* upgrade Supabase and SupaCloud SDK compatibility ([b9e9ac8](https://github.com/zuohuadong/supauth/commit/b9e9ac821e617e88443921ae789e7633363395f3))
* upgrade Supabase and SupaCloud SDK compatibility ([bc757a7](https://github.com/zuohuadong/supauth/commit/bc757a7f04cdbb1d31df9e89357bd58fe38ee141))


### CI

* publish server and console release artifacts ([3045c7a](https://github.com/zuohuadong/supauth/commit/3045c7a465f375360e67f44f859a3c2445ec8bb7))

## [0.2.0](https://github.com/zuohuadong/supauth/compare/auth-server-v0.1.1...auth-server-v0.2.0) (2026-06-19)


### Features

* **admin-console:** improve SupaCloud-backed diagnostics ([#19](https://github.com/zuohuadong/supauth/issues/19)) ([aabec40](https://github.com/zuohuadong/supauth/commit/aabec405c07a4df26f54aeb2bf2ae49162a1f0cf))
* harden hosted account and admin auth ([c7dedee](https://github.com/zuohuadong/supauth/commit/c7dedee10376a271ba8feaa2b6c6fd7e929a96a3))
* productize account center self-service ([3b3d22f](https://github.com/zuohuadong/supauth/commit/3b3d22fef6efc98bf3e47ecede900b0d7ce6ab99))
* run SupAuth as a SupaCloud app ([609acdf](https://github.com/zuohuadong/supauth/commit/609acdf807ece32f60b27673fcff1051410af947))
* run supauth as supacloud app ([95058b5](https://github.com/zuohuadong/supauth/commit/95058b589f72c24dd065a3ed5cf925205574068c))
* webhook durable queue, DB-backed security config, V4/V5 migrations, release gate hardening ([e019d10](https://github.com/zuohuadong/supauth/commit/e019d107b2ede9f0678269d97c8102905d958464))


### Bug Fixes

* resolve incomplete logout — clear GoTrue session cookie and inject end_session_endpoint ([0cfbb3f](https://github.com/zuohuadong/supauth/commit/0cfbb3f8ca372634da0169bf2941c849fa3cf6bb))


### Miscellaneous Chores

* remove project-specific branding from repo ([dbc1c9c](https://github.com/zuohuadong/supauth/commit/dbc1c9c3d8600f0bdff056b429abc19af176565d))

## [0.1.1](https://github.com/zuohuadong/supauth/compare/auth-server-v0.1.0...auth-server-v0.1.1) (2026-06-04)


### Bug Fixes

* **auth-server:** export connector provider type ([0a1151d](https://github.com/zuohuadong/supauth/commit/0a1151d5765abd918413163dd5dbf08ddc028fdd))
* **auth-server:** export connector provider type ([21b61f7](https://github.com/zuohuadong/supauth/commit/21b61f7e3ab919d4277554739c0c31db25a702b4))

## [0.1.0](https://github.com/zuohuadong/supauth/compare/auth-server-v0.0.1...auth-server-v0.1.0) (2026-06-04)


### Features

* add application-specific sign-in experience ([7b865fb](https://github.com/zuohuadong/supauth/commit/7b865fb27de72985db75db644411b67d527c9114))
* add authorization compiler and auth hooks bridge ([d86a298](https://github.com/zuohuadong/supauth/commit/d86a2984165fd141cab1a6e0be4e15ad39981d54))
* add gotrue-compatible sso authorize entry ([d774a06](https://github.com/zuohuadong/supauth/commit/d774a064f3a4ea0adee18c8d5bbac5369337c854))
* add release-please CI, npm publish pipeline, and auth-ui hosted page error handling ([2ef0a8d](https://github.com/zuohuadong/supauth/commit/2ef0a8da34d33aeba0dd617a0206d5e3193b20a8))
* add Supabase compatibility validation ([a0f5733](https://github.com/zuohuadong/supauth/commit/a0f5733dc9df37141f1f76619081ff096c0a4a8c))
* complete P0-25~P0-29 — adapter live contract, project-scoped reconcile, app_metadata merge safety, RBAC bridge, route gate ([610ecec](https://github.com/zuohuadong/supauth/commit/610ececf0c4ceb6c90826bd13c8ab5a9259b486c))
* complete P0-P2 tasks — roles, bindings, webhooks delivery, sync, docs, UI ([3e88b39](https://github.com/zuohuadong/supauth/commit/3e88b39ca20014ad311165998a10afaf3e2bccf4))
* extend IdP capabilities — tenant config, enterprise SSO, consents, org templates, passkeys, provisioning, API versioning, security config, DR scripts, docs ([ac8a49f](https://github.com/zuohuadong/supauth/commit/ac8a49f78f049ed3c27408d91ef8de1fa6c14aaf))
* hosted sign-in page — social login, custom phrases, signup/forgot-password UI, custom UI assets upload ([206404d](https://github.com/zuohuadong/supauth/commit/206404d5a2576be4fd3e4714fc16c08770db4b5d))
* **hosted-ui:** custom phrases from tenant_configs ([206404d](https://github.com/zuohuadong/supauth/commit/206404d5a2576be4fd3e4714fc16c08770db4b5d))
* **hosted-ui:** custom UI assets zip upload ([206404d](https://github.com/zuohuadong/supauth/commit/206404d5a2576be4fd3e4714fc16c08770db4b5d))
* **hosted-ui:** signup and forgot-password forms ([206404d](https://github.com/zuohuadong/supauth/commit/206404d5a2576be4fd3e4714fc16c08770db4b5d))
* **hosted-ui:** social login buttons from SupaCloud providers ([206404d](https://github.com/zuohuadong/supauth/commit/206404d5a2576be4fd3e4714fc16c08770db4b5d))
* rename [@supaoauth](https://github.com/supaoauth) to [@supauth](https://github.com/supauth) scope and fix SDK publish build chain ([65ae780](https://github.com/zuohuadong/supauth/commit/65ae780bb074d5a5cbf76888e1235375139e077c))


### Bug Fixes

* address PR review findings ([94222ba](https://github.com/zuohuadong/supauth/commit/94222bae80ca6c43cc02efef24eb7b541f0966d2))
* **auth-server:** harden hosted page path resolution ([e0bb7f8](https://github.com/zuohuadong/supauth/commit/e0bb7f8492937e742819d755a7c10f7e91c85251))
* **auth-server:** harden sso client lookup ([aeadd22](https://github.com/zuohuadong/supauth/commit/aeadd22b41ded7c615ea4912a93779f67be8d84b))
* **auth-server:** only show enabled connectors on login page ([f0e40ca](https://github.com/zuohuadong/supauth/commit/f0e40ca5d1d45fa58c9001e854b19c73bf6c22c8))
* **auth-server:** resolve admin-console build path for Bun bundle ([bf40d31](https://github.com/zuohuadong/supauth/commit/bf40d314e9f3557d22c6aaaba31243b1215e6fac))
* **auth:** harden project-scoped runtime reconciliation ([9cc85df](https://github.com/zuohuadong/supauth/commit/9cc85df70c4ee60f5646d0f324c823947fbc5282))
* **auth:** serve hosted oauth page with custom domain API base ([7d0e156](https://github.com/zuohuadong/supauth/commit/7d0e1566f92ff6bb3d2b5b406f32df065659a421))
* **auth:** surface signup runtime drift ([5e6d160](https://github.com/zuohuadong/supauth/commit/5e6d1605e01c9f812d054d74e46c1e40fcc824d0))
* **auth:** surface signup runtime drift ([fc8e90e](https://github.com/zuohuadong/supauth/commit/fc8e90ea5160a40b53a70f7702c64a0c2f607c71))
* **hosted-auth:** block expired authorization pages ([6b0ff58](https://github.com/zuohuadong/supauth/commit/6b0ff581421bb530a6e485866e6b5548a2e041c6))
* **hosted-auth:** require explicit connector enablement ([066f69a](https://github.com/zuohuadong/supauth/commit/066f69a82bd23a16fe50b9befc7b8d5893562ffd))
* **hosted-auth:** serve favicon on hosted pages ([effcd14](https://github.com/zuohuadong/supauth/commit/effcd14b13f2bc42e116f4566a5d0260c0fe2a34))
* **port:** use 4010 as default auth-server port ([66546b5](https://github.com/zuohuadong/supauth/commit/66546b56b0a6e5aa8041a0a1e34b953818375402))


### Elegance & Refactoring

* **auth-server:** move hosted pages to dedicated route module ([#5](https://github.com/zuohuadong/supauth/issues/5)) ([2f4e256](https://github.com/zuohuadong/supauth/commit/2f4e25624e3ee1b74eb8160befb0eb60b143799f))


### CI

* publish server and console release artifacts ([1e66299](https://github.com/zuohuadong/supauth/commit/1e66299fc8ea2938a7b31d495668e08ed48c5960))
