import { createHash, createHmac, randomUUID } from 'node:crypto';
import { currentAdminRequestContext, getCurrentRequestId } from '../auth/request-context.js';
import { getConfig, validateBffSigningSecret } from '../config/index.js';

export const DELEGATED_HEADER_NAMES = [
  'x-request-id',
  'x-supaoauth-actor-id',
  'x-supaoauth-actor-type',
  'x-supaoauth-actor-timestamp',
  'x-supaoauth-body-sha256',
  'x-supaoauth-actor-nonce',
  'x-supaoauth-actor-signature',
  'x-supaoauth-authorization-source',
] as const;

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:/+-]{1,200}$/;
const ACTOR_ID_PATTERN = /^[A-Za-z0-9@._:+/-]{1,200}$/;

export type BffActorType = 'admin' | 'user' | 'system';

export interface BffActorContext {
  requestId: string;
  actorId: string;
  actorType: BffActorType;
  authorizationSource: string;
}

export interface BffProofInput extends BffActorContext {
  method: string;
  outboundUrl: string;
  body: BodyInit | null | undefined;
}

interface BffSignatureInput extends BffProofInput {
  timestamp: string;
  bodySha256: string;
  nonce: string;
}

export interface SupaCloudAuditEvent {
  event_type: string;
  actor_id?: string | null;
  actor_type: BffActorType;
  resource_type: string;
  resource_id: string;
  details?: Record<string, unknown>;
}

function canonicalBffProof(input: {
  method: string;
  url: URL;
  timestamp: string;
  requestId: string;
  actorId: string;
  actorType: string;
  bodySha256: string;
  nonce: string;
}) {
  return [
    input.method.toUpperCase(),
    `${input.url.pathname}${input.url.search}`,
    input.timestamp,
    input.requestId,
    input.actorId,
    input.actorType,
    input.bodySha256,
    input.nonce,
  ].join('\n');
}

function requireBffSigningSecret(): string {
  const config = getConfig();
  const validationError = validateBffSigningSecret(config);
  if (validationError) throw new Error(validationError);
  return config.supaoauthBffSigningSecret;
}

function assertProofField(name: string, value: string, pattern: RegExp): void {
  if (!pattern.test(value)) throw new Error(`Invalid ${name} for SupaCloud BFF proof`);
}

function proofBodySha256(body: BodyInit | null | undefined, method: string): string {
  if (method.toUpperCase() === 'GET' || method.toUpperCase() === 'HEAD' || body == null) {
    return createHash('sha256').update(Buffer.alloc(0)).digest('hex');
  }
  if (typeof body === 'string') return createHash('sha256').update(Buffer.from(body)).digest('hex');
  if (body instanceof ArrayBuffer) return createHash('sha256').update(Buffer.from(body)).digest('hex');
  if (ArrayBuffer.isView(body)) {
    return createHash('sha256')
      .update(Buffer.from(body.buffer, body.byteOffset, body.byteLength))
      .digest('hex');
  }
  if (body instanceof URLSearchParams) {
    return createHash('sha256').update(Buffer.from(body.toString())).digest('hex');
  }
  throw new TypeError('SupaCloud BFF proof requires a replayable non-stream body');
}

function bffProofSignature(input: BffSignatureInput): string {
  const canonical = canonicalBffProof({
    method: input.method,
    url: new URL(input.outboundUrl),
    timestamp: input.timestamp,
    requestId: input.requestId,
    actorId: input.actorId,
    actorType: input.actorType,
    bodySha256: input.bodySha256,
    nonce: input.nonce,
  });
  return `v2=${createHmac('sha256', requireBffSigningSecret()).update(canonical).digest('hex')}`;
}

export function bffProofHeaders(input: BffProofInput): Record<string, string> {
  assertProofField('request ID', input.requestId, REQUEST_ID_PATTERN);
  assertProofField('actor ID', input.actorId, ACTOR_ID_PATTERN);
  const timestamp = String(Math.floor(Date.now() / 1000));
  const bodySha256 = proofBodySha256(input.body, input.method);
  const nonce = randomUUID();
  return {
    'x-request-id': input.requestId,
    'x-supaoauth-actor-id': input.actorId,
    'x-supaoauth-actor-type': input.actorType,
    'x-supaoauth-actor-timestamp': timestamp,
    'x-supaoauth-body-sha256': bodySha256,
    'x-supaoauth-actor-nonce': nonce,
    'x-supaoauth-actor-signature': bffProofSignature({
      ...input,
      timestamp,
      bodySha256,
      nonce,
    }),
    'x-supaoauth-authorization-source': input.authorizationSource,
  };
}

export function adminProofActor(): BffActorContext | undefined {
  const context = currentAdminRequestContext();
  if (!context) return undefined;
  return {
    requestId: context.requestId,
    actorId: context.principal.id,
    actorType: 'admin',
    authorizationSource: context.principal.authorization_source,
  };
}

export function auditProofActor(event: SupaCloudAuditEvent): BffActorContext {
  const adminActor = adminProofActor();
  if (adminActor) return adminActor;
  if (event.actor_type === 'admin') {
    throw new Error('A trusted admin request context is required for admin audit events');
  }
  if (!event.actor_id?.trim()) {
    throw new Error(`actorId is required for ${event.actor_type} audit events`);
  }
  return {
    requestId: getCurrentRequestId() || randomUUID(),
    actorId: event.actor_id,
    actorType: event.actor_type,
    authorizationSource: `supaoauth_audit_${event.actor_type}`,
  };
}
