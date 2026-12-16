import { Controller, defineModule, Injectable, Get, Put, Post, Delete } from '@supacloud/app';
import { sieRoutes } from '../../routes/sign-in-experience.js';
import type { HttpInvocation } from '../../http/operation.js';
import { adminHttpAspect, requireAdminAction } from '../admin-aspect.js';
import { Effect } from 'effect';
import { routeEffect, type RouteFailure } from '../route-effect.js';

@Injectable()
export class SiePutRootAction {
  execute(context: Parameters<typeof sieRoutes.operations.putRoot.execute>[0]) {
    requireAdminAction('security.manage');
    return sieRoutes.operations.putRoot.execute(context);
  }
}

@Injectable()
export class SiePostCustomUiAssetsAction {
  execute(context: Parameters<typeof sieRoutes.operations.postCustomUiAssets.execute>[0]) {
    requireAdminAction('security.manage');
    return sieRoutes.operations.postCustomUiAssets.execute(context);
  }
}

@Injectable()
export class SieDeleteCustomUiAssetsAction {
  execute(context: Parameters<typeof sieRoutes.operations.deleteCustomUiAssets.execute>[0]) {
    requireAdminAction('security.manage');
    return sieRoutes.operations.deleteCustomUiAssets.execute(context);
  }
}

@Injectable()
export class SiePutLegalAction {
  execute(context: Parameters<typeof sieRoutes.operations.putLegal.execute>[0]) {
    requireAdminAction('security.manage');
    return sieRoutes.operations.putLegal.execute(context);
  }
}

@Injectable()
export class SiePutThemeAction {
  execute(context: Parameters<typeof sieRoutes.operations.putTheme.execute>[0]) {
    requireAdminAction('security.manage');
    return sieRoutes.operations.putTheme.execute(context);
  }
}

@Injectable({ scope: 'application' })
@Controller("/v1/sign-in-experience")
export class SieController {
  constructor(
    private readonly putRootAction: SiePutRootAction,
    private readonly putLegalAction: SiePutLegalAction,
    private readonly putThemeAction: SiePutThemeAction,
    private readonly postCustomUiAssetsAction: SiePostCustomUiAssetsAction,
    private readonly deleteCustomUiAssetsAction: SieDeleteCustomUiAssetsAction,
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
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/sign-in-experience.ts#getRoot" },
    aspects: [adminHttpAspect],
  })
  getRoot(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => sieRoutes.operations.getRoot.invoke(ctx));
  }

  @Get("/resolve", {
    permission: "security.read",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/sign-in-experience.ts#getResolve" },
    aspects: [adminHttpAspect],
  })
  getResolve(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => sieRoutes.operations.getResolve.invoke(ctx));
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
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/sign-in-experience.ts#putRoot" },
    aspects: [adminHttpAspect],
  })
  putRoot(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => sieRoutes.operations.putRoot.invoke(ctx, context => this.putRootAction.execute(context)));
  }

  @Get("/legal", {
    permission: "security.read",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/sign-in-experience.ts#getLegal" },
    aspects: [adminHttpAspect],
  })
  getLegal(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => sieRoutes.operations.getLegal.invoke(ctx));
  }

  @Put("/legal", {
    permission: "security.manage",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/sign-in-experience.ts#putLegal" },
    aspects: [adminHttpAspect],
  })
  putLegal(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => sieRoutes.operations.putLegal.invoke(ctx, context => this.putLegalAction.execute(context)));
  }

  @Get("/theme", {
    permission: "security.read",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/sign-in-experience.ts#getTheme" },
    aspects: [adminHttpAspect],
  })
  getTheme(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => sieRoutes.operations.getTheme.invoke(ctx));
  }

  @Put("/theme", {
    permission: "security.manage",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/sign-in-experience.ts#putTheme" },
    aspects: [adminHttpAspect],
  })
  putTheme(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => sieRoutes.operations.putTheme.invoke(ctx, context => this.putThemeAction.execute(context)));
  }

  @Get("/custom-ui-assets", {
    permission: "security.read",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/sign-in-experience.ts#getCustomUiAssets" },
    aspects: [adminHttpAspect],
  })
  getCustomUiAssets(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => sieRoutes.operations.getCustomUiAssets.invoke(ctx));
  }

  @Post("/custom-ui-assets", {
    permission: "security.manage",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/sign-in-experience.ts#postCustomUiAssets" },
    aspects: [adminHttpAspect],
  })
  postCustomUiAssets(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => sieRoutes.operations.postCustomUiAssets.invoke(ctx, context => this.postCustomUiAssetsAction.execute(context)));
  }

  @Delete("/custom-ui-assets", {
    permission: "security.manage",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/sign-in-experience.ts#deleteCustomUiAssets" },
    aspects: [adminHttpAspect],
  })
  deleteCustomUiAssets(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => sieRoutes.operations.deleteCustomUiAssets.invoke(ctx, context => this.deleteCustomUiAssetsAction.execute(context)));
  }

}

export const SieModule = defineModule({
  name: 'supauth-sie',
  tags: ['type:feature', 'scope:supauth-sie'],
  providers: [SiePutRootAction, SiePutLegalAction, SiePutThemeAction, SiePostCustomUiAssetsAction, SieDeleteCustomUiAssetsAction],
  controllers: [SieController],
});
