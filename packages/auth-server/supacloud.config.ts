import { defineSupacloudConfig } from '@supacloud/compiler';

// 日常编译固定使用可离线运行的源契约校验；发布门禁显式设置
// SUPACLOUD_DATABASE_GOVERNANCE=enforce，由 Management API 使用项目上下文执行 Catalog 对账。
// 不在应用配置中绑定数据库连接环境变量，避免把连接凭据带入构建或运行时。
const databaseGovernanceMode =
  process.env['SUPACLOUD_DATABASE_GOVERNANCE'] === 'enforce'
    ? 'enforce'
    : 'check';

export default defineSupacloudConfig({
  root: 'src/app',
  include: ['**/*.ts'],
  outDir: 'generated',
  hostTarget: 'bun-native',
  strict: true,
  // 路由输入/响应由 domain 契约与运行期解码器负责，生成器不再重复要求 TypeBox 声明。
  requireRouteContracts: false,
  databaseGovernance: {
    mode: databaseGovernanceMode,
    projectRoot: '.',
    moduleFile: 'src/db/modules.ts',
    schemas: ['supaoauth'],
  },
  generateClient: false,
  generateOpenApi: false,
  generatePermissions: true,
  // 统一采用冒号形式（resource:action）；点号旧权限通过一次性迁移工具与 v20 迁移处理。
  permissions: { syntax: 'colon' },
  moduleBoundaryPreset: 'modular-monolith',
  typeSafety: {
    scanProductionSource: true,
    noAnyInGenerated: true,
  },
});
