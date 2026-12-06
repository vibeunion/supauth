import { describe, expect, test } from 'bun:test';
import {
  createHostedTranslator,
  detectHostedLocale,
  HOSTED_LOCALE_STORAGE_KEY,
  normalizeHostedLocale,
} from './locale.js';

describe('hosted locale utilities', () => {
  test('normalizes en and zh variants strictly', () => {
    expect(normalizeHostedLocale('en')).toBe('en');
    expect(normalizeHostedLocale('en-US')).toBe('en');
    expect(normalizeHostedLocale('en_GB')).toBe('en');
    expect(normalizeHostedLocale('zh')).toBe('zh-CN');
    expect(normalizeHostedLocale('zh_CN')).toBe('zh-CN');
    expect(normalizeHostedLocale('zh-Hant')).toBe('zh-CN');
    expect(normalizeHostedLocale('fr-FR')).toBeNull();
    expect(normalizeHostedLocale(null)).toBeNull();
  });

  test('detects locale by precedence: query params > localStorage > navigator > default', () => {
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

    try {
      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: { languages: ['fr-FR', 'en-US'], language: 'en-US' },
      });
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: { getItem: (key: string) => (key === HOSTED_LOCALE_STORAGE_KEY ? 'zh-CN' : null) },
      });
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: { location: { href: 'https://auth.example.test/account.html?lang=en' } },
      });

      expect(detectHostedLocale('zh-CN')).toBe('en');

      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: { location: { href: 'https://auth.example.test/account.html' } },
      });
      expect(detectHostedLocale('en')).toBe('zh-CN');

      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: { getItem: () => null },
      });
      expect(detectHostedLocale('zh-CN')).toBe('en');

      Object.defineProperty(globalThis, 'navigator', {
        configurable: true,
        value: undefined,
      });
      expect(detectHostedLocale('zh-CN')).toBe('zh-CN');
    } finally {
      if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
      else Reflect.deleteProperty(globalThis, 'window');
      if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
      else Reflect.deleteProperty(globalThis, 'localStorage');
      if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
      else Reflect.deleteProperty(globalThis, 'navigator');
    }
  });

  test('interpolates translator parameters', () => {
    const t = createHostedTranslator(
      {
        'zh-CN': { greeting: '你好，{name}' },
        en: { greeting: 'Hello, {name}' },
      },
      'en',
    );
    expect(t('greeting', { name: 'SupaOAuth' })).toBe('Hello, SupaOAuth');
  });
});
