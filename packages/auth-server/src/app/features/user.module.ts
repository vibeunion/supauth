import { Controller, defineModule, Injectable, Get, Post, Put, Delete } from '@supacloud/app';
import { userRoutes } from '../../routes/users.js';
import type { HttpInvocation } from '../../http/operation.js';
import { adminHttpAspect, requireAdminAction } from '../admin-aspect.js';
import { Effect } from 'effect';
import { routeEffect, type RouteFailure } from '../route-effect.js';

@Injectable()
export class UserPostRootAction {
  execute(context: Parameters<typeof userRoutes.operations.postRoot.execute>[0]) {
    requireAdminAction('users:manage');
    return userRoutes.operations.postRoot.execute(context);
  }
}

@Injectable()
export class UserPutByUserIdAction {
  execute(context: Parameters<typeof userRoutes.operations.putByUserId.execute>[0]) {
    requireAdminAction('users:manage');
    return userRoutes.operations.putByUserId.execute(context);
  }
}

@Injectable()
export class UserPostByUserIdSuspendAction {
  execute(context: Parameters<typeof userRoutes.operations.postByUserIdSuspend.execute>[0]) {
    requireAdminAction('users:manage');
    return userRoutes.operations.postByUserIdSuspend.execute(context);
  }
}

@Injectable()
export class UserPostByUserIdUnsuspendAction {
  execute(context: Parameters<typeof userRoutes.operations.postByUserIdUnsuspend.execute>[0]) {
    requireAdminAction('users:manage');
    return userRoutes.operations.postByUserIdUnsuspend.execute(context);
  }
}

@Injectable()
export class UserDeleteByUserIdAction {
  execute(context: Parameters<typeof userRoutes.operations.deleteByUserId.execute>[0]) {
    requireAdminAction('users:manage');
    return userRoutes.operations.deleteByUserId.execute(context);
  }
}

@Injectable()
export class UserPostByUserIdSessionsAction {
  execute(context: Parameters<typeof userRoutes.operations.postByUserIdSessions.execute>[0]) {
    requireAdminAction('users:manage');
    return userRoutes.operations.postByUserIdSessions.execute(context);
  }
}

@Injectable()
export class UserPostByUserIdSessionsBySessionIdRevokeAction {
  execute(context: Parameters<typeof userRoutes.operations.postByUserIdSessionsBySessionIdRevoke.execute>[0]) {
    requireAdminAction('users:manage');
    return userRoutes.operations.postByUserIdSessionsBySessionIdRevoke.execute(context);
  }
}

@Injectable()
export class UserDeleteByUserIdIdentitiesByIdentityIdAction {
  execute(context: Parameters<typeof userRoutes.operations.deleteByUserIdIdentitiesByIdentityId.execute>[0]) {
    requireAdminAction('users:manage');
    return userRoutes.operations.deleteByUserIdIdentitiesByIdentityId.execute(context);
  }
}

@Injectable()
export class UserPostByUserIdMfaByFactorIdResetAction {
  execute(context: Parameters<typeof userRoutes.operations.postByUserIdMfaByFactorIdReset.execute>[0]) {
    requireAdminAction('users:manage');
    return userRoutes.operations.postByUserIdMfaByFactorIdReset.execute(context);
  }
}

@Injectable()
export class UserDeleteByUserIdGrantsByClientIdAction {
  execute(context: Parameters<typeof userRoutes.operations.deleteByUserIdGrantsByClientId.execute>[0]) {
    requireAdminAction('users:manage');
    return userRoutes.operations.deleteByUserIdGrantsByClientId.execute(context);
  }
}

@Injectable()
export class UserPostByUserIdActionLinkAction {
  execute(context: Parameters<typeof userRoutes.operations.postByUserIdActionLink.execute>[0]) {
    requireAdminAction('users:manage');
    return userRoutes.operations.postByUserIdActionLink.execute(context);
  }
}

@Injectable({ scope: 'application' })
@Controller("/v1/users")
export class UserController {
  constructor(
    private readonly postRootAction: UserPostRootAction,
    private readonly putByUserIdAction: UserPutByUserIdAction,
    private readonly postByUserIdSuspendAction: UserPostByUserIdSuspendAction,
    private readonly postByUserIdUnsuspendAction: UserPostByUserIdUnsuspendAction,
    private readonly deleteByUserIdAction: UserDeleteByUserIdAction,
    private readonly postByUserIdSessionsAction: UserPostByUserIdSessionsAction,
    private readonly postByUserIdSessionsBySessionIdRevokeAction: UserPostByUserIdSessionsBySessionIdRevokeAction,
    private readonly deleteByUserIdIdentitiesByIdentityIdAction: UserDeleteByUserIdIdentitiesByIdentityIdAction,
    private readonly postByUserIdMfaByFactorIdResetAction: UserPostByUserIdMfaByFactorIdResetAction,
    private readonly deleteByUserIdGrantsByClientIdAction: UserDeleteByUserIdGrantsByClientIdAction,
    private readonly postByUserIdActionLinkAction: UserPostByUserIdActionLinkAction,
  ) {}

  @Get("/", {
    permission: "users:read",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#getRoot" },
    aspects: [adminHttpAspect],
  })
  getRoot(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.getRoot.invoke(ctx));
  }

  @Post("/", {
    permission: "users:manage",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#postRoot" },
    aspects: [adminHttpAspect],
  })
  postRoot(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.postRoot.invoke(ctx, context => this.postRootAction.execute(context)));
  }

  @Get("/:userId", {
    permission: "users:read",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#getByUserId" },
    aspects: [adminHttpAspect],
  })
  getByUserId(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.getByUserId.invoke(ctx));
  }

  @Put("/:userId", {
    permission: "users:manage",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#putByUserId" },
    aspects: [adminHttpAspect],
  })
  putByUserId(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.putByUserId.invoke(ctx, context => this.putByUserIdAction.execute(context)));
  }

  @Post("/:userId/suspend", {
    permission: "users:manage",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#postByUserIdSuspend" },
    aspects: [adminHttpAspect],
  })
  postByUserIdSuspend(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.postByUserIdSuspend.invoke(ctx, context => this.postByUserIdSuspendAction.execute(context)));
  }

  @Post("/:userId/unsuspend", {
    permission: "users:manage",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#postByUserIdUnsuspend" },
    aspects: [adminHttpAspect],
  })
  postByUserIdUnsuspend(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.postByUserIdUnsuspend.invoke(ctx, context => this.postByUserIdUnsuspendAction.execute(context)));
  }

  @Delete("/:userId", {
    permission: "users:manage",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#deleteByUserId" },
    aspects: [adminHttpAspect],
  })
  deleteByUserId(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.deleteByUserId.invoke(ctx, context => this.deleteByUserIdAction.execute(context)));
  }

  @Get("/:userId/sessions", {
    permission: "users:read",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#getByUserIdSessions" },
    aspects: [adminHttpAspect],
  })
  getByUserIdSessions(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.getByUserIdSessions.invoke(ctx));
  }

  @Post("/:userId/sessions", {
    permission: "users:manage",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#postByUserIdSessions" },
    aspects: [adminHttpAspect],
  })
  postByUserIdSessions(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.postByUserIdSessions.invoke(ctx, context => this.postByUserIdSessionsAction.execute(context)));
  }

  @Post("/:userId/sessions/:sessionId/revoke", {
    permission: "users:manage",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#postByUserIdSessionsBySessionIdRevoke" },
    aspects: [adminHttpAspect],
  })
  postByUserIdSessionsBySessionIdRevoke(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.postByUserIdSessionsBySessionIdRevoke.invoke(ctx, context => this.postByUserIdSessionsBySessionIdRevokeAction.execute(context)));
  }

  @Delete("/:userId/identities/:identityId", {
    permission: "users:manage",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#deleteByUserIdIdentitiesByIdentityId" },
    aspects: [adminHttpAspect],
  })
  deleteByUserIdIdentitiesByIdentityId(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.deleteByUserIdIdentitiesByIdentityId.invoke(ctx, context => this.deleteByUserIdIdentitiesByIdentityIdAction.execute(context)));
  }

  @Post("/:userId/mfa/:factorId/reset", {
    permission: "users:manage",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#postByUserIdMfaByFactorIdReset" },
    aspects: [adminHttpAspect],
  })
  postByUserIdMfaByFactorIdReset(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.postByUserIdMfaByFactorIdReset.invoke(ctx, context => this.postByUserIdMfaByFactorIdResetAction.execute(context)));
  }

  @Get("/:userId/permissions", {
    permission: "users:read",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#getByUserIdPermissions" },
    aspects: [adminHttpAspect],
  })
  getByUserIdPermissions(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.getByUserIdPermissions.invoke(ctx));
  }

  @Get("/:userId/roles", {
    permission: "users:read",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#getByUserIdRoles" },
    aspects: [adminHttpAspect],
  })
  getByUserIdRoles(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.getByUserIdRoles.invoke(ctx));
  }

  @Get("/:userId/logs", {
    permission: "users:read",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#getByUserIdLogs" },
    aspects: [adminHttpAspect],
  })
  getByUserIdLogs(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.getByUserIdLogs.invoke(ctx));
  }

  @Get("/:userId/organizations", {
    permission: "users:read",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#getByUserIdOrganizations" },
    aspects: [adminHttpAspect],
  })
  getByUserIdOrganizations(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.getByUserIdOrganizations.invoke(ctx));
  }

  @Get("/:userId/grants", {
    permission: "users:read",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#getByUserIdGrants" },
    aspects: [adminHttpAspect],
  })
  getByUserIdGrants(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.getByUserIdGrants.invoke(ctx));
  }

  @Delete("/:userId/grants/:clientId", {
    permission: "users:manage",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#deleteByUserIdGrantsByClientId" },
    aspects: [adminHttpAspect],
  })
  deleteByUserIdGrantsByClientId(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.deleteByUserIdGrantsByClientId.invoke(ctx, context => this.deleteByUserIdGrantsByClientIdAction.execute(context)));
  }

  @Post("/:userId/action-link", {
    permission: "users:manage",
    parse: 'none',
    effect: {
      required: true,
      errors: [{ tag: 'RouteFailure', status: 500, code: 'internal_error' }],
      dependencies: [],
      retry: 'none',
    },
    contract: { body: 'domain', response: 'native-json', evidence: "src/routes/users.ts#postByUserIdActionLink" },
    aspects: [adminHttpAspect],
  })
  postByUserIdActionLink(ctx: HttpInvocation): Effect.Effect<Response, RouteFailure, never> {
    return routeEffect(() => userRoutes.operations.postByUserIdActionLink.invoke(ctx, context => this.postByUserIdActionLinkAction.execute(context)));
  }

}

export const UserModule = defineModule({
  name: 'supauth-user',
  tags: ['type:feature', 'scope:supauth-user'],
  providers: [UserPostRootAction, UserPutByUserIdAction, UserPostByUserIdSuspendAction, UserPostByUserIdUnsuspendAction, UserDeleteByUserIdAction, UserPostByUserIdSessionsAction, UserPostByUserIdSessionsBySessionIdRevokeAction, UserDeleteByUserIdIdentitiesByIdentityIdAction, UserPostByUserIdMfaByFactorIdResetAction, UserDeleteByUserIdGrantsByClientIdAction, UserPostByUserIdActionLinkAction],
  controllers: [UserController],
});
