import { Controller, defineModule, Get, Injectable } from '@supacloud/app';
import { Effect } from 'effect';
import type { HttpInvocation } from '../../http/operation.js';
import { analyticsRoutes } from '../../routes/analytics.js';
import { adminHttpAspect } from '../admin-aspect.js';
import { routeEffect, type RouteFailure } from '../route-effect.js';

@Injectable({ scope: 'application' })
@Controller('/v1/analytics')
export class AnalyticsController {
  @Get('/identity', {
    permission: "operations:read",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: 'src/routes/analytics.ts#getIdentity' },
    aspects: [adminHttpAspect],
  })
  getIdentity(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => analyticsRoutes.operations.getIdentity.invoke(ctx));
  }
}

export const AnalyticsModule = defineModule({
  name: 'supauth-analytics',
  tags: ['type:feature', 'scope:supauth-analytics'],
  controllers: [AnalyticsController],
});
