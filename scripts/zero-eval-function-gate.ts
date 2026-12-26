import {
  stripJsCommentsAndStringPayloads,
  verifySelfContainedZeroEvalBundle,
  ZeroEvalBundleVerificationError,
  type VerifiedZeroEvalBundleSummary,
} from '@supacloud/compiler';

const DYNAMIC_OR_GLOBAL_FUNCTION_PATTERN =
  /(?:^|[^.\w$])(?:new\s+)?Function\s*\(|\b(?:globalThis|global|window|self)\s*\.\s*Function\s*\(/u;
const INDIRECT_OR_GLOBAL_EVAL_PATTERN =
  /(?:\(\s*0\s*,\s*eval\s*\)|\b(?:globalThis|global|window|self)\s*\.\s*eval)\s*\(/u;

export interface VerifySupAuthZeroEvalBundleOptions {
  disallowDynamicImport?: boolean;
}

/**
 * Enforces full SupaCloud zero-eval & zero-Elysia invariants on SupAuth Function bundles,
 * closing the gap where bare `Function(...)` (without `new`), `globalThis.Function(...)`,
 * `(0, eval)(...)`, and `ElysiaAdapter` must be strictly rejected alongside compiler bundle checks.
 */
export function verifySupAuthZeroEvalBundle(
  code: string,
  label = 'supacloud-function',
  options?: VerifySupAuthZeroEvalBundleOptions,
): VerifiedZeroEvalBundleSummary {
  const summary = verifySelfContainedZeroEvalBundle(code, {
    label,
    disallowEval: true,
    disallowDynamicImport: options?.disallowDynamicImport ?? true,
    disallowNativeAddons: true,
    requireSelfContained: true,
    disallowElysiaAdapter: true,
  });

  const executable = stripJsCommentsAndStringPayloads(code);
  if (DYNAMIC_OR_GLOBAL_FUNCTION_PATTERN.test(executable)) {
    throw new ZeroEvalBundleVerificationError(
      'DYNAMIC_FUNCTION_CONSTRUCTOR',
      label,
      `Bundle '${label}' retains dynamic 'Function(...)' code generation forbidden under verifyZeroEval`,
    );
  }
  if (INDIRECT_OR_GLOBAL_EVAL_PATTERN.test(executable)) {
    throw new ZeroEvalBundleVerificationError(
      'DIRECT_EVAL_CALL',
      label,
      `Bundle '${label}' retains indirect or globalThis.eval(...) execution forbidden under verifyZeroEval`,
    );
  }
  return summary;
}
