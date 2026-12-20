# Changelog

## [0.6.1](https://github.com/vibeunion/supauth/compare/authorization-conformance-v0.6.0...authorization-conformance-v0.6.1) (2026-12-20)


### Miscellaneous Chores

* **typecheck,fmt:** adopt Bun 1.5.0 incremental bun check -i and bun fmt scripts ([#157](https://github.com/vibeunion/supauth/issues/157)) ([56ebcac](https://github.com/vibeunion/supauth/commit/56ebcac3e95167918bae89c743ab1e05fec6321e))

## [0.6.0](https://github.com/vibeunion/supauth/compare/authorization-conformance-v0.5.0...authorization-conformance-v0.6.0) (2026-12-17)


### Features

* **authorization-conformance:** verify permission catalog digest consistency ([#151](https://github.com/vibeunion/supauth/issues/151)) ([a982619](https://github.com/vibeunion/supauth/commit/a982619eeb43e8722edc70af84c49455288734c1))

## [0.5.0](https://github.com/vibeunion/supauth/compare/authorization-conformance-v0.4.0...authorization-conformance-v0.5.0) (2026-11-17)


### Features

* **auth:** migrate to latest SupaCloud app and SVAdmin UI ([f2fd67d](https://github.com/vibeunion/supauth/commit/f2fd67d089238bfdb2cd190220b5fac84e741aa5))

## [0.4.0](https://github.com/vibeunion/supauth/compare/authorization-conformance-v0.3.3...authorization-conformance-v0.4.0) (2026-09-18)


### Features

* adopt strict SupaCloud contracts ([2f59ffa](https://github.com/vibeunion/supauth/commit/2f59ffa9dce9e0145492eb2368dad6aa37bfff63))
* **authorization:** add application permission catalog contract ([#116](https://github.com/vibeunion/supauth/issues/116)) ([c2a901b](https://github.com/vibeunion/supauth/commit/c2a901b66ae78a3080fab7f6dfb3b55f14df293f))

## [0.3.3](https://github.com/vibeunion/supauth/compare/authorization-conformance-v0.3.2...authorization-conformance-v0.3.3) (2026-09-05)


### Bug Fixes

* **compat:** harden GoTrue 2.196 release gates ([cac13e1](https://github.com/vibeunion/supauth/commit/cac13e157307785695b3235d8b8291f522b8e08f))
* **compat:** harden GoTrue 2.196 release gates ([99d1963](https://github.com/vibeunion/supauth/commit/99d1963831f6f5a27681024b2b9de6413c7e635a))


### Miscellaneous Chores

* **deps:** upgrade dependencies to latest and migrate svadmin ([378aa88](https://github.com/vibeunion/supauth/commit/378aa8880b6c7757d02c30dabe3034af9fb2b4e5))

## [0.3.2](https://github.com/vibeunion/supauth/compare/authorization-conformance-v0.3.1...authorization-conformance-v0.3.2) (2026-08-18)


### Miscellaneous Chores

* trigger release checks ([eda49b1](https://github.com/vibeunion/supauth/commit/eda49b17bcd11d5d74c35ea37399f1cd73416d94))

## [0.3.1](https://github.com/vibeunion/supauth/compare/authorization-conformance-v0.3.0...authorization-conformance-v0.3.1) (2026-08-18)


### Miscellaneous Chores

* update repository URLs to vibeunion/supauth ([#79](https://github.com/vibeunion/supauth/issues/79)) ([7527319](https://github.com/vibeunion/supauth/commit/752731959a39ea35788f78d2a2ea9f5f9fbcbfba))

## [0.3.0](https://github.com/zuohuadong/supauth/compare/authorization-conformance-v0.2.1...authorization-conformance-v0.3.0) (2026-08-05)


### ⚠ BREAKING CHANGES

* **authorization:** replace snapshot and package-owned role adapter contracts with application-owned current effective grants and an executed conformance harness.

### Features

* **authorization:** consume application effective grants ([8e4a32e](https://github.com/zuohuadong/supauth/commit/8e4a32e80736f0cb94b43d22ef00d962ae8f1efd))


### Bug Fixes

* **authorization:** emit SupaCloud-safe migration SQL ([deabf9f](https://github.com/zuohuadong/supauth/commit/deabf9f751d78eeb71928f15f23fe6871af90df4))
* **authorization:** separate projection preflight from migrations ([40965da](https://github.com/zuohuadong/supauth/commit/40965da9cfd20855ce9fc3d7b3a65065947ddab8))

## [0.2.1](https://github.com/zuohuadong/supauth/compare/authorization-conformance-v0.2.0...authorization-conformance-v0.2.1) (2026-08-04)


### Documentation

* **authorization:** document native SupaCloud RBAC adoption ([a8604f4](https://github.com/zuohuadong/supauth/commit/a8604f499b8a068bd202ba913d39755205a6f9de))
* **authorization:** update SupaCloud RBAC guidance ([88ce68e](https://github.com/zuohuadong/supauth/commit/88ce68e22d317813294f36d421bdb697e7dc609d))

## [0.2.0](https://github.com/zuohuadong/supauth/compare/authorization-conformance-v0.1.0...authorization-conformance-v0.2.0) (2026-08-04)


### Features

* add reusable application authorization kit ([3ed9ed5](https://github.com/zuohuadong/supauth/commit/3ed9ed534ee90c192dee3bd07184ca60c2d32cd5))
* **authorization:** add reusable application authorization kit ([ee26b83](https://github.com/zuohuadong/supauth/commit/ee26b835e07be66d9919dab3a9bcfbe785e26c8e))


### Miscellaneous Chores

* upgrade Supabase and SupaCloud SDK compatibility ([b9e9ac8](https://github.com/zuohuadong/supauth/commit/b9e9ac821e617e88443921ae789e7633363395f3))
