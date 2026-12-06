import type { BffActorContext } from './bff-proof.js';

export interface SupaCloudAdapterTransport {
  readonly projectRef: string;
  readonly runtimeUrl: string;
  readonly storageUrl: string;
  readonly storageToken: string;
  request(path: string, options?: RequestInit): Promise<unknown>;
  requestCapability(path: string, capability: string, options?: RequestInit): Promise<unknown>;
  requestAsGoTrueUser(path: string, authorization: string, options: RequestInit): Promise<unknown>;
  requestWithAuditActor(path: string, options: RequestInit, actor: BffActorContext): Promise<unknown>;
  fetchResponse(
    path: string,
    options?: RequestInit,
    userAuthorization?: string,
    auditActor?: BffActorContext,
  ): Promise<Response>;
}
