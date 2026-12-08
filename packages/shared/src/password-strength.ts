export const PASSWORD_POLICY_SYMBOL_CHARS = "!@#$%^&*()_+-=[]{};':\"\\|<>?,./`~";

const COMMON_WEAK_PASSWORDS = new Set([
  'password',
  'password123',
  'password123!',
  '12345678',
  '123456789',
  '1234567890',
  'qwerty123',
  'admin123',
  'letmein1',
  'welcome1',
  'iloveyou',
  'abc12345',
  'supaoauth',
  'supabase',
]);

export type PasswordStrengthCheckId =
  | 'min_length'
  | 'uppercase'
  | 'lowercase'
  | 'number'
  | 'symbol'
  | 'personal_info'
  | 'common_weak';

export interface PasswordStrengthPolicyInput {
  min_length: number;
  require_uppercase: boolean;
  require_lowercase: boolean;
  require_numbers: boolean;
  require_symbols: boolean;
}

export interface PasswordStrengthCheck {
  id: PasswordStrengthCheckId;
  passed: boolean;
  required: boolean;
}

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  checks: PasswordStrengthCheck[];
  personalInfoOverlap: boolean;
  isCommonWeak: boolean;
  meetsRequiredPolicy: boolean;
}

function normalizedIdentityTokens(context?: { email?: string; username?: string }): string[] {
  const tokens: string[] = [];
  const email = (context?.email || '').trim().toLowerCase();
  if (email.includes('@')) {
    const localPart = email.split('@')[0] || '';
    if (localPart.length >= 3) tokens.push(localPart);
    for (const part of localPart.split(/[._+-]+/)) {
      if (part.length >= 3) tokens.push(part);
    }
  } else if (email.length >= 3) {
    tokens.push(email);
  }
  const username = (context?.username || '').trim().toLowerCase();
  if (username.length >= 3) tokens.push(username);
  return [...new Set(tokens)];
}

/**
 * Evaluates password strength against GoTrue policy requirements, personal-info
 * overlap (email local-part/username), and common weak passwords.
 */
export function evaluatePasswordStrength(
  password: string,
  policy: PasswordStrengthPolicyInput,
  context?: { email?: string; username?: string },
): PasswordStrengthResult {
  const value = password || '';
  const lower = value.toLowerCase();
  const minLengthPassed = value.length >= Math.max(1, policy.min_length);
  const uppercasePassed = /[A-Z]/.test(value);
  const lowercasePassed = /[a-z]/.test(value);
  const numberPassed = /[0-9]/.test(value);
  const symbolPassed = Array.from(value).some((ch) => PASSWORD_POLICY_SYMBOL_CHARS.includes(ch));

  const personalTokens = normalizedIdentityTokens(context);
  const personalInfoOverlap = value.length > 0 && personalTokens.some((token) => lower.includes(token));
  const isCommonWeak = value.length > 0 && COMMON_WEAK_PASSWORDS.has(lower);

  const checks: PasswordStrengthCheck[] = [
    { id: 'min_length', passed: minLengthPassed, required: true },
    { id: 'uppercase', passed: uppercasePassed, required: policy.require_uppercase },
    { id: 'lowercase', passed: lowercasePassed, required: policy.require_lowercase },
    { id: 'number', passed: numberPassed, required: policy.require_numbers },
    { id: 'symbol', passed: symbolPassed, required: policy.require_symbols },
    { id: 'personal_info', passed: value.length > 0 && !personalInfoOverlap, required: false },
    { id: 'common_weak', passed: value.length > 0 && !isCommonWeak, required: false },
  ];

  const meetsRequiredPolicy = checks.every((check) => !check.required || check.passed);

  let scoreNum = 0;
  if (value.length > 0) {
    const classVariety = [uppercasePassed, lowercasePassed, numberPassed, symbolPassed].filter(Boolean).length;
    if (minLengthPassed) scoreNum += 1;
    if (value.length >= Math.max(12, policy.min_length + 4)) scoreNum += 1;
    if (classVariety >= 3) scoreNum += 1;
    if (classVariety >= 4 || value.length >= 16) scoreNum += 1;
    if (!meetsRequiredPolicy || personalInfoOverlap || isCommonWeak) {
      scoreNum = Math.min(scoreNum, 1);
    }
    if (value.length < 6 || isCommonWeak) {
      scoreNum = Math.min(scoreNum, 1);
    }
  }
  const boundedScore: 0 | 1 | 2 | 3 | 4 = scoreNum <= 0
    ? 0
    : scoreNum === 1
      ? 1
      : scoreNum === 2
        ? 2
        : scoreNum === 3
          ? 3
          : 4;

  return {
    score: boundedScore,
    checks,
    personalInfoOverlap,
    isCommonWeak,
    meetsRequiredPolicy,
  };
}
