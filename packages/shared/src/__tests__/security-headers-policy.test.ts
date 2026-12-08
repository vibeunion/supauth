import { describe, expect, it } from 'bun:test';
import {
  isSafeCspOrigin,
  mergeCspAllowlist,
  normalizeSecurityHeadersPolicy,
  readSecurityHeadersPolicy,
} from '../security-headers-policy.js';

describe('security headers policy', () => {
  it('validates strict HTTPS origins without paths or wildcards', () => {
    expect(isSafeCspOrigin('https://cdn.example.com')).toBe(true);
    expect(isSafeCspOrigin('https://auth.example.com:8443')).toBe(true);
    expect(isSafeCspOrigin('http://cdn.example.com')).toBe(false);
    expect(isSafeCspOrigin('https://cdn.example.com/path')).toBe(false);
    expect(isSafeCspOrigin('https://*.example.com')).toBe(false);
    expect(isSafeCspOrigin("https://cdn.example.com; script-src 'unsafe-eval'")).toBe(false);
  });

  it('normalizes input and defaults safely when empty or disabled', () => {
    const normalized = normalizeSecurityHeadersPolicy({
      coop_policy: 'same-origin-allow-popups',
      extra_script_src: ['https://cdn.example.com', ' https://cdn.example.com '],
      extra_connect_src: ['https://api.example.com'],
      extra_frame_src: [],
      extra_img_src: [],
    });
    expect(normalized.coop_policy).toBe('same-origin-allow-popups');
    expect(normalized.extra_script_src).toEqual(['https://cdn.example.com']);
    expect(() => normalizeSecurityHeadersPolicy({ coop_policy: 'bad', extra_script_src: [] })).toThrow();

    expect(readSecurityHeadersPolicy({ enabled: false, value: normalized }).coop_policy).toBe('same-origin');
    expect(readSecurityHeadersPolicy(null).extra_connect_src).toEqual([]);
  });

  it('merges allowed origins into target CSP directives without weakening frame-ancestors', () => {
    const base = "default-src 'self'; frame-ancestors 'none'; object-src 'none'; script-src 'self' 'unsafe-inline'; connect-src 'self'";
    const merged = mergeCspAllowlist(base, {
      coop_policy: 'same-origin-allow-popups',
      extra_script_src: ['https://cdn.example.com'],
      extra_connect_src: ['https://telemetry.example.com'],
      extra_frame_src: ['https://widget.example.com'],
      extra_img_src: [],
    });
    expect(merged).toContain("frame-ancestors 'none'");
    expect(merged).toContain("object-src 'none'");
    expect(merged).toContain("script-src 'self' 'unsafe-inline' https://cdn.example.com");
    expect(merged).toContain("connect-src 'self' https://telemetry.example.com");
    expect(merged).toContain('frame-src https://widget.example.com');
  });
});
