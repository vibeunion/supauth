import { Controller, defineModule, Injectable, Get, Put } from '@supacloud/app';
import { securityConfigRoutes } from '../../routes/security-config.js';
import type { HttpInvocation } from '../../http/operation.js';
import { adminHttpAspect, requireAdminAction } from '../admin-aspect.js';
import { Effect } from 'effect';
import { routeEffect, type RouteFailure } from '../route-effect.js';

@Injectable()
export class SecurityConfigPutRootAction {
  execute(context: Parameters<typeof securityConfigRoutes.operations.putRoot.execute>[0]) {
    requireAdminAction('security.manage');
    return securityConfigRoutes.operations.putRoot.execute(context);
  }
}

@Injectable()
export class SecurityConfigPutHeadersPolicyAction {
  execute(context: Parameters<typeof securityConfigRoutes.operations.putHeadersPolicy.execute>[0]) {
    requireAdminAction('security.manage');
    return securityConfigRoutes.operations.putHeadersPolicy.execute(context);
  }
}

@Injectable({ scope: 'application' })
@Controller("/v1/security-config")
export class SecurityConfigController {
  constructor(
    private readonly putRootAction: SecurityConfigPutRootAction,
    private readonly putHeadersPolicyAction: SecurityConfigPutHeadersPolicyAction,
  ) {}

  @Get("/", {
    permission: "security.read",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/security-config.ts#getRoot" },
    aspects: [adminHttpAspect],
  })
  getRoot(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => securityConfigRoutes.operations.getRoot.invoke(ctx));
  }

  @Put("/", {
    permission: "security.manage",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/security-config.ts#putRoot" },
    aspects: [adminHttpAspect],
  })
  putRoot(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => securityConfigRoutes.operations.putRoot.invoke(ctx, context => this.putRootAction.execute(context)));
  }

  @Get("/status", {
    permission: "security.read",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/security-config.ts#getStatus" },
    aspects: [adminHttpAspect],
  })
  getStatus(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => securityConfigRoutes.operations.getStatus.invoke(ctx));
  }

  @Get("/headers-policy", {
    permission: "security.read",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/security-config.ts#getHeadersPolicy" },
    aspects: [adminHttpAspect],
  })
  getHeadersPolicy(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => securityConfigRoutes.operations.getHeadersPolicy.invoke(ctx));
  }

  @Put("/headers-policy", {
    permission: "security.manage",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/security-config.ts#putHeadersPolicy" },
    aspects: [adminHttpAspect],
  })
  putHeadersPolicy(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => securityConfigRoutes.operations.putHeadersPolicy.invoke(ctx, context => this.putHeadersPolicyAction.execute(context)));
  }

}

export const SecurityConfigModule = defineModule({
  name: 'supauth-security-config',
  tags: ['type:feature', 'scope:supauth-security-config'],
  providers: [SecurityConfigPutRootAction, SecurityConfigPutHeadersPolicyAction],
  controllers: [SecurityConfigController],
});
