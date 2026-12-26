#!/usr/bin/env bun

import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  createEdgeRuntimePlugins,
  sanitizeAndVerifyEdgeBundle,
} from '@supacloud/compiler';
import { verifySupAuthZeroEvalBundle } from './zero-eval-function-gate.js';

const root = resolve(new URL('..', import.meta.url).pathname);
const authServerDir = resolve(root, 'packages/auth-server');
const entrypoint = resolve(authServerDir, 'src/supacloud-function.ts');
const outdir = resolve(authServerDir, 'dist/supacloud-function');

// 构建只能消费已审核且未漂移的生成工厂，不在发布时静默重写。
const architectureCheck = Bun.spawnSync(
  ['bun', '--no-env-file', 'run', 'app:compile:check'],
  {
    cwd: authServerDir,
    stdout: 'inherit',
    stderr: 'inherit',
  },
);
if (architectureCheck.exitCode !== 0) {
  throw new Error(
    'SupAuth App 编译产物检查失败，请运行 app:compile 并审查变更',
  );
}

const typeCheck = Bun.spawnSync(['bun', '--no-env-file', 'run', 'typecheck'], {
  cwd: authServerDir,
  stdout: 'inherit',
});
if (typeCheck.exitCode !== 0) {
  throw new Error(
    'SupAuth Function 类型检查失败，禁止打包未通过严格检查的候选产物',
  );
}

const build = await Bun.build({
  entrypoints: [entrypoint],
  outdir,
  target: 'bun',
  format: 'esm',
  sourcemap: 'none',
  plugins: [
    {
      name: 'supauth-cuid-browser-entry',
      setup(builder) {
        builder.onResolve({ filter: /^cuid$/ }, (args) => {
          const cuidEntry = Bun.resolveSync('cuid', dirname(args.importer));
          return { path: resolve(dirname(cuidEntry), 'dist/cuid.js') };
        });
      },
    },
    ...createEdgeRuntimePlugins({
      fileTypeMode: 'memory-only',
      baseDir: authServerDir,
    }),
  ],
});

if (!build.success) {
  const details = build.logs
    .map((log) => log.message)
    .filter(Boolean)
    .join('\n');
  throw new Error(
    `SupAuth Function 构建失败${details ? `：\n${details}` : ''}`,
  );
}

const [bundle] = build.outputs;
if (build.outputs.length !== 1 || !bundle) {
  const outputs =
    build.outputs.map((output) => output.path).join(', ') || '(无输出)';
  throw new Error(
    `SupAuth Function 必须生成单文件 bundle，实际输出 ${build.outputs.length} 个：${outputs}`,
  );
}

const sanitized = sanitizeAndVerifyEdgeBundle(
  readFileSync(bundle.path, 'utf8'),
  'supacloud-function',
);
try {
  verifySupAuthZeroEvalBundle(sanitized, 'supacloud-function');
} catch (error) {
  rmSync(bundle.path, { force: true });
  throw error;
}
writeFileSync(bundle.path, sanitized);

console.log(`Built SupAuth Function bundle: ${bundle.path}`);
