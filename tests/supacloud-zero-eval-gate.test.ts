import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ZeroEvalBundleVerificationError } from '@supacloud/compiler';
import { verifySupAuthZeroEvalBundle } from '../scripts/zero-eval-function-gate.js';

describe('SupAuth Function zero-eval & zero-Elysia bundle gate', () => {
  test('accepts self-contained ESM bundles and ignores comments/strings', () => {
    const clean = `
      import { createHash } from 'node:crypto';
      // new Function('x', 'return x') and eval('1+1') and ElysiaAdapter
      const label = 'Function("binder") and eval() disabled';
      export const digest = (s) => createHash('sha256').update(s + label).digest('hex');
    `;
    expect(
      verifySupAuthZeroEvalBundle(clean, 'clean-supauth.js').runtimeImports,
    ).toEqual(['node:crypto']);
  });

  test.each([
    {
      code: 'const fn = Function("binder", "return binder")(x);',
      expected: 'DYNAMIC_FUNCTION_CONSTRUCTOR',
    },
    {
      code: 'export const make = (s) => new Function("a", s);',
      expected: 'DYNAMIC_FUNCTION_CONSTRUCTOR',
    },
    {
      code: 'export const make = (s) => globalThis.Function("a", s);',
      expected: 'DYNAMIC_FUNCTION_CONSTRUCTOR',
    },
    {
      code: 'export const run = (s) => eval(s);',
      expected: 'DIRECT_EVAL_CALL',
    },
    {
      code: 'export const run = (s) => (0, eval)(s);',
      expected: 'DIRECT_EVAL_CALL',
    },
    {
      code: 'export async function load(m) { return await import(m); }',
      expected: 'DYNAMIC_IMPORT',
    },
    {
      code: 'import vm from "node:vm"; export { vm };',
      expected: 'VM_CODEGEN_IMPORT',
    },
    {
      code: 'import { dlopen } from "bun:ffi"; export { dlopen };',
      expected: 'NATIVE_ADDON_LOAD',
    },
    {
      code: 'import { Elysia } from "elysia"; export { Elysia };',
      expected: 'EXTERNAL_PACKAGE_IMPORT',
    },
    {
      code: 'class ElysiaAdapter {} export const a = new ElysiaAdapter();',
      expected: 'ELYSIA_RUNTIME_ADAPTER',
    },
  ])('rejects $expected', ({ code, expected }) => {
    let caught: unknown;
    try {
      verifySupAuthZeroEvalBundle(code, 'bad-supauth.js');
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ZeroEvalBundleVerificationError);
    expect((caught as ZeroEvalBundleVerificationError).code).toBe(expected);
  });

  test('verifies built supacloud-function.js passes strict zero-eval & zero-Elysia gate', () => {
    const bundlePath = resolve(
      import.meta.dir,
      '../packages/auth-server/dist/supacloud-function/supacloud-function.js',
    );
    const source = readFileSync(bundlePath, 'utf8');
    const summary = verifySupAuthZeroEvalBundle(
      source,
      'supacloud-function.js',
    );
    expect(summary.runtimeImports.length).toBeGreaterThan(0);
  });

  test('allows literal runtime dynamic imports when disallowDynamicImport is false while still rejecting forbidden modules and eval', () => {
    const allowedLiteralDynamic = `
      export async function loadPath() {
        return await import(/* comment */ 'node:path');
      }
    `;
    expect(
      verifySupAuthZeroEvalBundle(allowedLiteralDynamic, 'literal-dynamic.js', {
        disallowDynamicImport: false,
      }).runtimeImports,
    ).toEqual(['node:path']);

    for (const [badCode, expectedCode] of [
      ['export const loadVm = () => import("node:vm");', 'VM_CODEGEN_IMPORT'],
      [
        'export const loadPkg = () => import("elysia");',
        'EXTERNAL_PACKAGE_IMPORT',
      ],
      [
        'export const make = (s) => Function("a", s);',
        'DYNAMIC_FUNCTION_CONSTRUCTOR',
      ],
    ] as const) {
      let caught: unknown;
      try {
        verifySupAuthZeroEvalBundle(badCode, 'bad-dynamic.js', {
          disallowDynamicImport: false,
        });
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(ZeroEvalBundleVerificationError);
      expect((caught as ZeroEvalBundleVerificationError).code).toBe(
        expectedCode,
      );
    }
  });
});
