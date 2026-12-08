// Webhook management routes with OpenAPI annotations


import { getSupaCloudAdapter } from '../supacloud/adapter.js';
import { SUPPORTED_WEBHOOK_EVENTS, WEBHOOK_EVENT_CATALOG } from '../repositories/webhook-delivery.js';
import * as auditRepo from '../repositories/audit.js';
import { ApiContractError, cursorResponse, pagedResponse, isRecord } from '../utils/api-contract.js';
import { withoutSecrets } from '../utils/secrets.js';
import { operationContract, operationInput, operationOutput } from '../utils/operation-contract.js';
import { defineHttpOperation, defineHttpOperations } from '../http/operation.js';

const adapter = getSupaCloudAdapter();
const supportedWebhookEventSet = new Set<string>(SUPPORTED_WEBHOOK_EVENTS);
const RAW_HTTPS_AUTHORITY = /^https:\/\/([^/?#]*)(?:[/?#]|$)/i;
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/;
const IPV4_ADDRESS_PATTERN = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

function isBlockedIpv4Octets(first: number, second: number): boolean {
  return first === 0
    || first === 10
    || (first === 100 && second >= 64 && second <= 127)
    || first === 127
    || (first === 169 && second === 254)
    || (first === 172 && second >= 16 && second <= 31)
    || (first === 192 && second === 168)
    || first >= 224;
}

function parseIpv6Segment(segment: string): number[] | null {
  if (!segment) return [];
  const parts = segment.split(':');
  const groups: number[] = [];
  for (let index = 0; index < parts.length; index += 1) {
    const part = parts[index] ?? '';
    if (part.includes('.')) {
      if (index !== parts.length - 1) return null;
      const ipv4 = IPV4_ADDRESS_PATTERN.exec(part);
      if (!ipv4) return null;
      const octets = ipv4.slice(1).map(Number);
      if (octets.some(octet => !Number.isInteger(octet) || octet > 255)) return null;
      groups.push(((octets[0] ?? 0) << 8) | (octets[1] ?? 0));
      groups.push(((octets[2] ?? 0) << 8) | (octets[3] ?? 0));
      continue;
    }
    if (!/^[0-9a-f]{1,4}$/i.test(part)) return null;
    groups.push(Number.parseInt(part, 16));
  }
  return groups;
}

function parseIpv6Groups(address: string): number[] | null {
  const doubleColonParts = address.split('::');
  if (doubleColonParts.length > 2) return null;
  if (doubleColonParts.length === 1) {
    const groups = parseIpv6Segment(doubleColonParts[0] ?? '');
    return groups && groups.length === 8 ? groups : null;
  }
  const left = parseIpv6Segment(doubleColonParts[0] ?? '');
  const right = parseIpv6Segment(doubleColonParts[1] ?? '');
  if (!left || !right) return null;
  const missing = 8 - left.length - right.length;
  if (missing < 1) return null;
  return [...left, ...Array<number>(missing).fill(0), ...right];
}

function isBlockedWebhookHost(rawHostname: string): boolean {
  const hostname = rawHostname.replace(/\.+$/, '').toLowerCase();
  if (!hostname) return true;
  if (
    hostname === 'localhost'
    || hostname.endsWith('.localhost')
    || hostname.endsWith('.local')
    || hostname.endsWith('.internal')
  ) {
    return true;
  }
  const ipv4 = IPV4_ADDRESS_PATTERN.exec(hostname);
  if (ipv4) {
    const octets = ipv4.slice(1).map(Number);
    if (octets.some(octet => !Number.isInteger(octet) || octet > 255)) return true;
    return isBlockedIpv4Octets(octets[0] ?? 0, octets[1] ?? 0);
  }
  if (!hostname.startsWith('[') || !hostname.endsWith(']')) return false;
  const address = hostname.slice(1, -1);
  if (address.includes('%')) return true;
  const groups = parseIpv6Groups(address);
  if (!groups) return true;
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = groups;
  const allZeroPrefix = g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0;
  if (allZeroPrefix && g5 === 0 && g6 === 0 && (g7 === 0 || g7 === 1)) return true;
  if ((g0 & 0xfe00) === 0xfc00) return true;
  if ((g0 & 0xffc0) === 0xfe80) return true;
  if ((g0 & 0xff00) === 0xff00) return true;
  // WHATWG URL 将 [::ffff:127.0.0.1] 规范化为 [::ffff:7f00:1]；统一按 IPv4 规则校验。
  if (allZeroPrefix && (g5 === 0xffff || g5 === 0)) {
    return isBlockedIpv4Octets((g6 >> 8) & 0xff, g6 & 0xff);
  }
  return false;
}

function validateWebhookUrl(rawUrl: unknown): void {
  if (typeof rawUrl !== 'string') throw invalidWebhookUrl();
  if (CONTROL_CHAR_PATTERN.test(rawUrl) || rawUrl.includes('\\') || rawUrl.includes('#')) {
    throw invalidWebhookUrl();
  }
  const rawAuthority = RAW_HTTPS_AUTHORITY.exec(rawUrl)?.[1];
  // 在 new URL() 吞掉空凭据（如 https://@host）前先检查原始 authority。
  if (!rawAuthority || rawAuthority.includes('@')) throw invalidWebhookUrl();
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw invalidWebhookUrl();
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hash) {
    throw invalidWebhookUrl();
  }
  if (isBlockedWebhookHost(parsed.hostname)) throw invalidWebhookUrl();
}

function validateOptionalWebhookUrl(webhook: Record<string, unknown>): void {
  if (webhook["url"] !== undefined) validateWebhookUrl(webhook["url"]);
}

function webhookInput(body: unknown): Record<string, unknown> {
  if (!isRecord(body)) {
    throw new ApiContractError(400, 'invalid_request_body', 'Webhook request body must be a JSON object');
  }
  return body;
}

function invalidWebhookUrl() {
  return new ApiContractError(
    400,
    'invalid_webhook_url',
    'Webhook URL must be an absolute HTTPS URL without credentials',
  );
}

async function audit(eventType: string, resourceType: string, resourceId: string, details?: Record<string, unknown>) {
  await auditRepo.logAudit({ eventType, resourceType, resourceId, actorType: 'admin', details });
}

export const webhookRoutes = defineHttpOperations({ prefix: '/v1/webhooks' }, {
  getRoot: defineHttpOperation('GET', '/', async ({ query }) => {
    return operationOutput('listWebhooks', withoutSecrets(pagedResponse(await adapter.listWebhooks(), { page: query["page"], limit: query["limit"] })));
  }, operationContract('listWebhooks', {
    detail: { summary: 'List webhooks', tags: ['Webhooks'] },
  })),
  postRoot: defineHttpOperation('POST', '/', async ({ body }) => {
    const input = operationInput('createWebhook', { body }).body;
    const created = await adapter.createWebhook(input);
    const record = operationOutput('createWebhook', withoutSecrets(created));
    await audit('webhook.create', 'webhook', record.id, { url: record.url });
    return record;
  }, operationContract('createWebhook', {
    detail: { summary: 'Create webhook', tags: ['Webhooks'] },
  }, ({ body }) => {
    const input = webhookInput(body);
    validateWebhookUrl(input["url"]);
    return unsupportedWebhookEventsResponse(input["events"]) ?? undefined;
  })),
  getEvents: defineHttpOperation('GET', '/events', () => ({ events: SUPPORTED_WEBHOOK_EVENTS, catalog: WEBHOOK_EVENT_CATALOG }), operationContract('listWebhookEvents', {
    detail: { summary: 'List supported webhook events', tags: ['Webhooks'] },
  })),
  getByWebhookId: defineHttpOperation('GET', '/:webhookId', async ({ params }) => {
    return operationOutput('getWebhook', withoutSecrets(await adapter.getWebhook(params.webhookId)));
  }, operationContract('getWebhook', {
    detail: { summary: 'Get webhook by ID', tags: ['Webhooks'] },
  })),
  getByWebhookIdMetrics: defineHttpOperation('GET', '/:webhookId/metrics', async ({ params, query }) => {
    const windowHours = webhookMetricsWindowHours(query["window_hours"]);
    return operationOutput('getWebhookMetrics', await adapter.getWebhookMetrics(params.webhookId, { window_hours: windowHours }));
  }, operationContract('getWebhookMetrics', {
    detail: { summary: 'Get webhook delivery health metrics', tags: ['Webhooks'] },
  }, ({ query }) => {
    if (query && typeof query === 'object' && 'window_hours' in query) {
      webhookMetricsWindowHours(query.window_hours);
    }
  })),
  getByWebhookIdLogs: defineHttpOperation('GET', '/:webhookId/logs', async ({ params, query }) => {
    return operationOutput('listWebhookLogs', withoutSecrets(cursorResponse(
      await adapter.listWebhookLogs(params.webhookId, { limit: query["limit"] || 50, cursor: query["cursor"] }),
      { limit: query["limit"] },
    )));
  }, operationContract('listWebhookLogs', {
    detail: { summary: 'List webhook delivery and diagnostic logs', tags: ['Webhooks'] },
  })),
  putByWebhookId: defineHttpOperation('PUT', '/:webhookId', async ({ params, body }) => {
    const input = operationInput('updateWebhook', { params, body }).body;
    const updated = await adapter.updateWebhook(params.webhookId, input);
    await audit('webhook.update', 'webhook', params.webhookId);
    return operationOutput('updateWebhook', withoutSecrets(updated));
  }, operationContract('updateWebhook', {
    detail: { summary: 'Update webhook', tags: ['Webhooks'] },
  }, ({ body }) => {
    const input = webhookInput(body);
    validateOptionalWebhookUrl(input);
    return input["events"] === undefined ? undefined : unsupportedWebhookEventsResponse(input["events"]) ?? undefined;
  })),
  deleteByWebhookId: defineHttpOperation('DELETE', '/:webhookId', async ({ params }) => {
    await adapter.deleteWebhook(params.webhookId);
    await audit('webhook.delete', 'webhook', params.webhookId);
  }, operationContract('deleteWebhook', {
    detail: { summary: 'Delete webhook', tags: ['Webhooks'] },
  })),
  postByWebhookIdRotateSecret: defineHttpOperation('POST', '/:webhookId/rotate-secret', async ({ params }) => {
    const updated = await adapter.rotateWebhookSecret(params.webhookId);
    await audit('webhook.rotate_secret', 'webhook', params.webhookId);
    return operationOutput('rotateWebhookSecret', withoutSecrets(updated));
  }, operationContract('rotateWebhookSecret', {
    detail: { summary: 'Rotate webhook signing secret', tags: ['Webhooks'] },
  })),
  postByWebhookIdTest: defineHttpOperation('POST', '/:webhookId/test', async ({ params, body, set }) => {
    rejectCustomWebhookTestPayload(body);
    const queuedDelivery = await adapter.testWebhook(params.webhookId);
    set.status = 202;
    return operationOutput('testWebhook', queuedDelivery);
  }, operationContract('testWebhook', {
    detail: {
      summary: 'Send diagnostic webhook delivery',
      description: 'SupaCloud generates the webhook.test payload; callers cannot supply event data.',
      tags: ['Webhooks'],
    },
  }, ({ body }) => rejectCustomWebhookTestPayload(body))),
  getByWebhookIdDeliveries: defineHttpOperation('GET', '/:webhookId/deliveries', async ({ params, query }) => {
    const deliveries = await adapter.listWebhookDeliveries(params.webhookId, {
      limit: query["limit"],
      cursor: query["cursor"],
      status: query["status"],
    });
    return operationOutput('listWebhookDeliveries', withoutSecrets(cursorResponse(deliveries, { limit: query["limit"] })));
  }, operationContract('listWebhookDeliveries', {
    detail: { summary: 'List durable webhook deliveries', tags: ['Webhooks'] },
  })),
  getByWebhookIdDeliveriesByDeliveryId: defineHttpOperation('GET', '/:webhookId/deliveries/:deliveryId', async ({ params }) => {
    return operationOutput('getWebhookDelivery', withoutSecrets(await adapter.getWebhookDelivery(params.webhookId, params.deliveryId)));
  }, operationContract('getWebhookDelivery', {
    detail: { summary: 'Get webhook delivery detail', tags: ['Webhooks'] },
  })),
  postByWebhookIdDeliveriesByDeliveryIdReplay: defineHttpOperation('POST', '/:webhookId/deliveries/:deliveryId/replay', async ({ params, set }) => {
    const replay = await adapter.replayWebhookDelivery(params.webhookId, params.deliveryId);
    await audit('webhook.delivery.replay', 'webhook', params.webhookId, { delivery_id: params.deliveryId });
    set.status = 202;
    return operationOutput('replayWebhookDelivery', withoutSecrets(replay));
  }, operationContract('replayWebhookDelivery', {
    detail: { summary: 'Replay the exact durable webhook delivery', tags: ['Webhooks'] },
  })),
});

function webhookMetricsWindowHours(rawHours: unknown): number {
  if (rawHours === undefined || rawHours === null || rawHours === '') return 24;
  const hours = typeof rawHours === 'number' ? rawHours : Number(rawHours);
  if (!Number.isInteger(hours) || hours < 1 || hours > 720) {
    throw new ApiContractError(400, 'invalid_webhook_metrics_window', 'window_hours must be an integer between 1 and 720');
  }
  return hours;
}

function rejectCustomWebhookTestPayload(body: unknown): void {
  if (body === undefined || body === null) return;
  if (typeof body !== 'object' || Array.isArray(body) || Object.keys(body).length > 0) {
    throw new ApiContractError(400, 'invalid_webhook_test_payload', 'Webhook test payload is generated by SupaCloud');
  }
}

function unsupportedWebhookEventsResponse(events: unknown): Response | null {
  if (!Array.isArray(events)) return new Response('events must be an array', { status: 400 });
  const invalid = events
    .filter((event: unknown) => typeof event !== 'string' || (!supportedWebhookEventSet.has(event) && event !== '*'))
    .map(String);
  if (invalid.length === 0) return null;
  return new Response(`Invalid event types: ${invalid.join(', ')}. Supported: ${SUPPORTED_WEBHOOK_EVENTS.join(', ')}, *`, { status: 400 });
}
