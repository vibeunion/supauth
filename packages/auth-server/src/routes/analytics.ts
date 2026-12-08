import { getSupaCloudAdapter } from '../supacloud/adapter.js';
import { ApiContractError } from '../utils/api-contract.js';
import { operationContract, operationOutput } from '../utils/operation-contract.js';
import { defineHttpOperation, defineHttpOperations } from '../http/operation.js';

const adapter = getSupaCloudAdapter();

function analyticsDays(rawDays: unknown): number {
  if (rawDays === undefined || rawDays === null || rawDays === '') return 30;
  const days = typeof rawDays === 'number' ? rawDays : Number(rawDays);
  if (!Number.isInteger(days) || days < 1 || days > 90) {
    throw new ApiContractError(400, 'invalid_analytics_window', 'days must be an integer between 1 and 90');
  }
  return days;
}

export const analyticsRoutes = defineHttpOperations({ prefix: '/v1/analytics' }, {
  getIdentity: defineHttpOperation('GET', '/identity', async ({ query }) => {
    const days = analyticsDays(query["days"]);
    return operationOutput('getIdentityAnalytics', await adapter.getIdentityAnalytics({ days }));
  }, operationContract('getIdentityAnalytics', {
    detail: {
      summary: 'Get identity analytics (DAU/WAU/MAU, MFA adoption, daily series)',
      tags: ['Analytics'],
    },
  }, ({ query }) => {
    if (query && typeof query === 'object' && 'days' in query) {
      analyticsDays(query.days);
    }
  })),
});
