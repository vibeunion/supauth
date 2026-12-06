import { describe, expect, test } from 'bun:test';
import {
  CONSOLE_PERSPECTIVES,
  isConsolePerspective,
  perspectiveCollapsedNavSections,
  perspectiveSectionDefaults,
  recommendedPerspective,
} from './console-perspective';

describe('console perspective recommendations and defaults', () => {
  test('defaults owners, admins, and wildcard principals to overview', () => {
    expect(recommendedPerspective(['owner'], [])).toBe('overview');
    expect(recommendedPerspective(['admin'], [])).toBe('overview');
    expect(recommendedPerspective(['viewer'], ['*'])).toBe('overview');
  });

  test('recommends security or developer focus for scoped collaborators without locking out views', () => {
    expect(recommendedPerspective(['viewer'], ['audit.read', 'security.read'])).toBe('security');
    expect(recommendedPerspective(['member'], ['applications.read'])).toBe('developer');
    expect(recommendedPerspective(['viewer'], ['users.read'])).toBe('overview');
  });

  test('computes progressive-disclosure defaults per perspective', () => {
    const overview = perspectiveSectionDefaults('overview');
    expect(overview.showOidcEndpoints).toBe(false);
    expect(overview.showProtocolCapabilities).toBe(false);
    expect(overview.quickActions.map((item) => item.id)).toContain('applications');

    const developer = perspectiveSectionDefaults('developer');
    expect(developer.showOidcEndpoints).toBe(true);
    expect(developer.quickActions[0]?.id).toBe('applications');
    expect(developer.quickActions.map((item) => item.id)).toContain('customizeJwt');

    const security = perspectiveSectionDefaults('security');
    expect(security.showOidcEndpoints).toBe(false);
    expect(security.prioritizeCompatibilityAlert).toBe(true);
    expect(security.quickActions[0]?.id).toBe('security');
  });

  test('exposes valid perspective catalog entries', () => {
    expect(CONSOLE_PERSPECTIVES.map((entry) => entry.id).every(isConsolePerspective)).toBe(true);
    expect(isConsolePerspective('unknown')).toBe(false);
  });

  test('computes non-restrictive sidebar collapse hints per perspective', () => {
    expect(perspectiveCollapsedNavSections('overview')).toEqual({});
    expect(perspectiveCollapsedNavSections('developer')).toEqual({
      'nav.section.users': true,
      'nav.section.tenant': true,
    });
    expect(perspectiveCollapsedNavSections('security')).toEqual({
      'nav.section.tenant': true,
    });
  });
});
