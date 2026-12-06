import { decodeSchema, Type, JsonValueSchema, type SdkEndpoint, type Static, type TSchema } from '@supauth/shared';
import { SupaOAuthResponseContractError, SupaOAuthRequestContractError, type ResponseDecoder, type RequestContract } from './response-contracts.js';

export class SupaOAuthAPIError extends Error {
  status: number;
  body: string;
  path: string;

  constructor(status: number, body: string, path: string) {
    super(`SupaOAuth API ${status}: ${body}`);
    this.name = 'SupaOAuthAPIError';
    this.status = status;
    this.body = body;
    this.path = path;
  }
}

function pathSegment(value: string): string {
  if (value.length === 0 || value === '.' || value === '..') {
    throw new TypeError('Path segments must be non-empty and cannot be "." or "..".');
  }
  return encodeURIComponent(value);
}

function queryString(params: Record<string, string | number | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === '' || value === 0) continue;
    search.set(key, String(value));
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : '';
}

export type SupaOAuthFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;
export interface SupaOAuthClientOptions {
  baseUrl: string;
  accessToken?: string;
  fetch?: SupaOAuthFetch;
}

// Transport structure only. Every field is first checked against the concrete endpoint input.
const RequestEnvelopeSchema = Type.Object({
  params: Type.Optional(Type.Record(Type.String(), Type.String())),
  query: Type.Optional(Type.Record(Type.String(), Type.Union([Type.String(), Type.Number()]))),
  body: Type.Optional(JsonValueSchema),
  headers: Type.Optional(Type.Record(Type.String(), Type.String())),
});

export class SupaOAuthBaseClient {
  private baseUrl: string;
  private accessToken: string | null = null;
  private transport: SupaOAuthFetch;

  constructor(options: SupaOAuthClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    if (options.accessToken) this.accessToken = options.accessToken;
    this.transport = options.fetch ?? ((input, init) => globalThis.fetch(input, init));
  }

  /** Set or update the access token (e.g. after login) */
  setAccessToken(token: string | null) {
    this.accessToken = token;
  }

  private requestHeaders(options: RequestInit): Headers {
    const headers = new Headers(options.headers);
    if (!headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    if (this.accessToken) {
      headers.set('Authorization', `Bearer ${this.accessToken}`);
    }
    return headers;
  }

  private async response(path: string, options: RequestInit = {}): Promise<Response> {
    const res = await this.transport(`${this.baseUrl}${path}`, { ...options, headers: this.requestHeaders(options) });
    if (!res.ok) {
      const body = await res.text();
      throw new SupaOAuthAPIError(res.status, body, path);
    }
    return res;
  }

  private async jsonResponse(path: string, options: RequestInit): Promise<{ value: unknown; status: number }> {
    const res = await this.response(path, options);
    if (res.status === 204 || res.status === 205) {
      throw new SupaOAuthResponseContractError(path, res.status, 'unexpected_no_content');
    }
    try {
      const value: unknown = await res.json();
      options.signal?.throwIfAborted();
      return { value, status: res.status };
    } catch (error) {
      options.signal?.throwIfAborted();
      if (!(error instanceof SyntaxError)) throw error;
      throw new SupaOAuthResponseContractError(path, res.status, 'invalid_json');
    }
  }

  /** Result types are inferred from a decoder which must validate unknown input. */
  async requestDecoded<T>(path: string, decoder: ResponseDecoder<T>, options: RequestInit = {}): Promise<T> {
    const { value, status } = await this.jsonResponse(path, options);
    try {
      return decoder(value);
    } catch {
      throw new SupaOAuthResponseContractError(path, status, 'invalid_payload');
    }
  }

  /** 请求先校验，回执后校验；不更改会话，也不自动重放写请求。 */
  async execute<Input, Result>(contract: RequestContract<Input, Result>, input: NoInfer<Input>): Promise<Result> {
    let validated: Input;
    try {
      validated = contract.input(input);
    } catch {
      throw new SupaOAuthRequestContractError();
    }
    const request = contract.request(validated);
    return this.requestDecoded(request.path, contract.result, request.options);
  }

  private endpointRequest<I extends TSchema, R extends TSchema>(
    contract: SdkEndpoint<I, R>, input: NoInfer<Static<I>>,
  ): { path: string; options: RequestInit } {
    try {
      const validated = decodeSchema(RequestEnvelopeSchema, decodeSchema(contract.input, input));
      const path = contract.path.replace(/:([A-Za-z][A-Za-z0-9_]*)/g, (_match, name: string) => {
        const value = validated.params?.[name];
        if (value === undefined) throw new SupaOAuthRequestContractError();
        return pathSegment(value);
      }) + queryString(validated.query ?? {});
      return {
        path,
        options: {
          ...(contract.method === 'GET' ? {} : { method: contract.method }),
          ...(validated.body === undefined ? {} : { body: JSON.stringify(validated.body) }),
          ...(validated.headers === undefined ? {} : { headers: validated.headers }),
        },
      };
    } catch {
      throw new SupaOAuthRequestContractError();
    }
  }

  protected endpointJson<I extends TSchema, R extends TSchema>(
    contract: SdkEndpoint<I, R> & { responseKind: 'json' }, input: NoInfer<Static<I>>,
  ): Promise<Static<R>> {
    const { path, options } = this.endpointRequest(contract, input);
    return this.requestDecoded(path, value => decodeSchema(contract.result, value), options);
  }

  protected async endpointVoid<I extends TSchema, R extends TSchema>(
    contract: SdkEndpoint<I, R> & { responseKind: 'void' }, input: NoInfer<Static<I>>,
  ): Promise<void> {
    const { path, options } = this.endpointRequest(contract, input);
    const response = await this.response(path, options);
    await response.body?.cancel();
  }

  protected async endpointBlob<I extends TSchema, R extends TSchema>(
    contract: SdkEndpoint<I, R> & { responseKind: 'blob' }, input: NoInfer<Static<I>>,
  ): Promise<Blob> {
    const { path, options } = this.endpointRequest(contract, input);
    return (await this.response(path, options)).blob();
  }
}
