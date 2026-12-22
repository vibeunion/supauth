import { Controller, defineModule, Injectable, Get, Patch } from '@supacloud/app';
import { mfaConfigRoutes } from '../../routes/mfa-config.js';
import type { HttpInvocation } from '../../http/operation.js';
import { adminHttpAspect, requireAdminAction } from '../admin-aspect.js';
import { Effect } from 'effect';
import { routeEffect, type RouteFailure } from '../route-effect.js';

@Injectable()
export class MfaConfigPatchRootAction {
  execute(context: Parameters<typeof mfaConfigRoutes.operations.patchRoot.execute>[0]) {
    requireAdminAction('security:manage');
    return mfaConfigRoutes.operations.patchRoot.execute(context);
  }
}

@Injectable({ scope: 'application' })
@Controller("/v1/mfa-config")
export class MfaConfigController {
  constructor(
    private readonly patchRootAction: MfaConfigPatchRootAction,
  ) {}

  @Get("/", {
    permission: "security:read",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/mfa-config.ts#getRoot" },
    aspects: [adminHttpAspect],
  })
  getRoot(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => mfaConfigRoutes.operations.getRoot.invoke(ctx));
  }

  @Patch("/", {
    permission: "security:manage",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/mfa-config.ts#patchRoot" },
    aspects: [adminHttpAspect],
  })
  patchRoot(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => mfaConfigRoutes.operations.patchRoot.invoke(ctx, context => this.patchRootAction.execute(context)));
  }
}

export const MfaConfigModule = defineModule({
  name: 'supauth-mfa-config',
  tags: ['type:feature', 'scope:supauth-mfa-config'],
  providers: [MfaConfigPatchRootAction],
  controllers: [MfaConfigController],
});
