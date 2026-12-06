import { isRecord } from '../tooling-values.js';
import type { FetchImpl, SleepImpl } from './types.js';

export function redact(text: string, secrets: string[]) {
  let output = text;
  for (const secret of secrets) {
    if (secret) output = output.split(secret).join('[REDACTED]');
  }
  return output;
}

export function csvEntries(csv: string) {
  return csv.split(',').map((entry) => entry.trim()).filter(Boolean);
}

export function allowlistRedactionSecrets(allowlistCsv: Array<string | undefined>) {
  const secrets = allowlistCsv.flatMap((csv) => csv?.trim() ? [csv, ...csvEntries(csv)] : []);
  return [...new Set(secrets)].sort((left, right) => right.length - left.length);
}

export function recordFromEnvelope(payload: unknown, errorMessage: string): Record<string, unknown> {
  if (!isRecord(payload)) {
    throw new Error(errorMessage);
  }
  const envelope = payload;
  const candidate = Object.hasOwn(envelope, 'data') ? envelope["data"] : envelope;
  if (!isRecord(candidate)) {
    throw new Error(errorMessage);
  }
  return candidate;
}

export async function responseRecord(response: Response, errorMessage: string) {
  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error(`${errorMessage}: invalid JSON`);
    throw error;
  }
  return recordFromEnvelope(payload, errorMessage);
}

// 管理平台写限流（默认 120 写/分钟）：迁移会拆成逐语句写请求，
// 遇到 429 时必须等窗口重置后重试，而不是把整批安装中断在半截。
const RATE_LIMIT_MAX_RETRIES = 6;

export class SupacloudClient {
  constructor(
    private readonly baseUrl: string,
    private readonly token: string,
    private readonly fetchImpl: FetchImpl,
    private readonly redactedSecrets: string[],
    private readonly sleep: SleepImpl = (ms) => new Promise(resolve => setTimeout(resolve, ms)),
  ) {}

  private rateLimitDelayMs(response: Response, attempt: number): number {
    const retryAfter = Number(response.headers.get('retry-after'));
    if (Number.isFinite(retryAfter) && retryAfter > 0) return Math.min(retryAfter * 1000, 90_000);
    const resetAt = Number(response.headers.get('x-ratelimit-reset'));
    if (Number.isFinite(resetAt) && resetAt > 0) {
      const waitMs = resetAt * 1000 - Date.now() + 250;
      if (waitMs > 0) return Math.min(waitMs, 90_000);
    }
    return Math.min(1000 * 2 ** attempt, 15_000);
  }

  async request(path: string, init: RequestInit & { okStatuses?: number[] } = {}) {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${this.token}`);
    if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');

    const { okStatuses, ...requestInit } = init;
    for (let attempt = 0; ; attempt += 1) {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, { ...requestInit, headers });
      if (response.status === 429 && attempt < RATE_LIMIT_MAX_RETRIES) {
        const delayMs = this.rateLimitDelayMs(response, attempt);
        await response.text().catch(() => '');
        await this.sleep(delayMs);
        continue;
      }
      if (!response.ok && !okStatuses?.includes(response.status)) {
        const text = await response.text().catch(() => '');
        throw new Error(`SupaCloud API ${init.method || 'GET'} ${path} failed with ${response.status}: ${redact(text, this.redactedSecrets)}`);
      }
      return response;
    }
  }
}
