import { expect, test } from 'bun:test';
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// 该包是 @svadmin/ui 的同级依赖，按 ui 的真实安装位置定位它的 dist 目录。
const uiDirectory = realpathSync(join(import.meta.dir, '..', 'node_modules', '@svadmin', 'ui'));
const packageDirectory = realpathSync(join(uiDirectory, '..', '..', '@tanstack', 'svelte-table'));
const dist = join(packageDirectory, 'dist');
// @svadmin/ui 0.142 起通过 AutoTable 引入这些 .svelte.js 模块，svelte-check 需要同名声明重定向。
const redirects = ['createTable', 'createTableHook', 'createTableState'] as const;

const options: ts.CompilerOptions = {
  strict: true,
  noUncheckedIndexedAccess: true,
  exactOptionalPropertyTypes: true,
  noImplicitOverride: true,
  noPropertyAccessFromIndexSignature: true,
  noFallthroughCasesInSwitch: true,
  skipLibCheck: false,
  noEmit: true,
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  allowImportingTsExtensions: true,
  lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
  types: [],
};

function diagnose(text: string, name: string) {
  const fixture = fileURLToPath(new URL(`./__${name}__.ts`, import.meta.url));
  const host = ts.createCompilerHost(options);
  const original = host.getSourceFile.bind(host);
  host.getSourceFile = (candidate, ...args) => candidate === fixture
    ? ts.createSourceFile(fixture, text, ts.ScriptTarget.ES2022, true)
    : original(candidate, ...args);
  return ts.getPreEmitDiagnostics(ts.createProgram([fixture], options, host)).map(diagnostic => ({
    code: diagnostic.code,
    file: diagnostic.file?.fileName,
    message: ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'),
  }));
}

test('the native Svelte redirects re-export the shipped implementations verbatim', () => {
  for (const name of redirects) {
    expect(readFileSync(join(dist, `${name}.d.svelte.ts`), 'utf8')).toBe(`export * from './${name}.svelte.js';\n`);
  }
});

test('the redirects let TypeScript resolve the real module exports', () => {
  for (const name of redirects) {
    const specifier = JSON.stringify(join(dist, `${name}.svelte.js`));
    const diagnostics = diagnose(
      `import * as moduleValue from ${specifier};\nconst exported: number = Object.keys(moduleValue).length;\nvoid exported;\n`,
      `svelte_table_${name}`,
    );
    expect(diagnostics).toEqual([]);
  }
});
