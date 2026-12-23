import { describe, expect, it, mock } from 'bun:test';

let onConflictDoNothingArgs: unknown[][] = [];
const insertBuilder = {
  values: () => ({
    onConflictDoNothing: (...args: unknown[]) => {
      onConflictDoNothingArgs.push(args);
      return Promise.resolve();
    },
  }),
};

mock.module('../db/index.js', () => ({
  getDb: () => ({ insert: () => insertBuilder }),
}));

describe('Legacy consent repository boundary', () => {
  it('exports read-only decision history without active grant mutations', async () => {
    const repository = await import('../repositories/consents.js');

    expect(typeof repository.listLegacyUserConsentDecisions).toBe('function');
    expect(typeof repository.listLegacyApplicationConsentDecisions).toBe('function');
    expect('grantConsent' in repository).toBe(false);
    expect('revokeConsent' in repository).toBe(false);
    expect('hasConsent' in repository).toBe(false);
  });

  it('inserts consent decisions with target-less ON CONFLICT DO NOTHING for insert-only runtime roles', async () => {
    onConflictDoNothingArgs = [];
    const { recordOAuthConsentDecision } = await import('../repositories/consents.js');

    await recordOAuthConsentDecision({
      authorizationId: 'authorization-one',
      userId: '00000000-0000-4000-8000-000000000001',
      applicationId: 'application-one',
      requestedScopes: ['openid'],
      decision: 'approved',
    });

    expect(onConflictDoNothingArgs).toEqual([[]]);
  });
});
