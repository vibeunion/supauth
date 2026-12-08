import { describe, expect, it } from 'bun:test';
import { evaluatePasswordStrength } from '../password-strength.js';

const strictPolicy = {
  min_length: 8,
  require_uppercase: true,
  require_lowercase: true,
  require_numbers: true,
  require_symbols: true,
};

describe('evaluatePasswordStrength', () => {
  it('scores strong passwords that satisfy all policy rules highly', () => {
    const res = evaluatePasswordStrength('K9#xL2!mQ8zP', strictPolicy, { email: 'alice@example.com' });
    expect(res.score).toBe(4);
    expect(res.meetsRequiredPolicy).toBe(true);
    expect(res.personalInfoOverlap).toBe(false);
    expect(res.isCommonWeak).toBe(false);
    expect(res.checks.every((c) => c.passed)).toBe(true);
  });

  it('detects email local-part overlap and common weak passwords', () => {
    const personal = evaluatePasswordStrength('Alice2026!#', strictPolicy, { email: 'alice.smith@example.com' });
    expect(personal.personalInfoOverlap).toBe(true);
    expect(personal.score).toBeLessThanOrEqual(1);

    const common = evaluatePasswordStrength('Password123!', {
      min_length: 8,
      require_uppercase: false,
      require_lowercase: false,
      require_numbers: false,
      require_symbols: false,
    });
    expect(common.isCommonWeak).toBe(true);
    expect(common.score).toBeLessThanOrEqual(1);
  });

  it('marks unmet required policy rules cleanly', () => {
    const res = evaluatePasswordStrength('short', strictPolicy);
    expect(res.meetsRequiredPolicy).toBe(false);
    expect(res.score).toBeLessThanOrEqual(1);
    expect(res.checks.find((c) => c.id === 'min_length')?.passed).toBe(false);
    expect(res.checks.find((c) => c.id === 'uppercase')?.passed).toBe(false);
    expect(res.checks.find((c) => c.id === 'number')?.passed).toBe(false);
    expect(res.checks.find((c) => c.id === 'symbol')?.passed).toBe(false);
  });
});
