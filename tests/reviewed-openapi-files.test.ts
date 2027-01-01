import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { findOpenApiBreakingChanges } from '../scripts/openapi-additive-contract.js';
import {
  parseOpenApiDocument,
  sha256,
} from '../scripts/openapi-document-corrections.js';
import { inspectReviewedOpenApiFiles } from '../scripts/reviewed-openapi-files.js';

const root = resolve(import.meta.dir, '..');
function reviewedDocument() {
  return parseOpenApiDocument(
    gunzipSync(
      readFileSync(
        resolve(root, 'tests/fixtures/openapi-typed-baseline.json.gz'),
      ),
    ).toString('utf8'),
  );
}

describe('checked-in reviewed OpenAPI baseline', () => {
  test('preserves historical bytes and validates both complete baseline and bounded corrections', async () => {
    expect(
      sha256(
        readFileSync(
          resolve(root, 'tests/fixtures/openapi-gotrue-only-baseline.json'),
          'utf8',
        ),
      ),
    ).toBe('c473ad0dda0c83d2f527a26fb4147c631537d286ac64ca883826494e42dbcc01');
    const result = await inspectReviewedOpenApiFiles(root, reviewedDocument());
    expect(result.rawChanges.length).toBeGreaterThan(0);
    expect(result.corrections).toBeGreaterThan(0);
    expect(result.residualChanges).toEqual([]);
    expect(result.reviewedChanges).toEqual([]);
  });

  test('the complete snapshot detects future path deletion and newly added authentication', () => {
    const before = reviewedDocument();
    const current = structuredClone(before);
    if (!current.paths || !Object.hasOwn(current.paths, '/v1/users/{userId}'))
      throw new Error('Missing reviewed user route');
    delete current.paths['/v1/users/{userId}'];
    current['security'] = [{ bearerAuth: [] }];
    const changes = findOpenApiBreakingChanges(before, current);
    expect(
      changes.some((change) => change.includes('/v1/users/{userId}')),
    ).toBe(true);
    expect(changes.some((change) => change.includes('security'))).toBe(true);
  });

  test('missing frozen files fail closed instead of accepting current export as a baseline', async () => {
    await expect(
      inspectReviewedOpenApiFiles(
        resolve(root, 'tests/fixtures/missing-review'),
        reviewedDocument(),
      ),
    ).rejects.toThrow();
  });
});

describe('reviewed tenant-config contract change', () => {
  const escape = (value: string) =>
    value.replace(/~/g, '~0').replace(/\//g, '~1');
  const configPath = escape('/v1/tenant-config/{type}/{key}');
  const json = escape('application/json');

  function schemaAt(pointer: string): unknown {
    let value: unknown = reviewedDocument();
    for (const part of pointer.split('/').slice(1)) {
      const key = part.replace(/~1/g, '/').replace(/~0/g, '~');
      if (
        value === null ||
        typeof value !== 'object' ||
        !Object.hasOwn(value, key)
      ) {
        throw new Error(`Missing reviewed OpenAPI node: ${pointer}`);
      }
      value = (value as Record<string, unknown>)[key];
    }
    return value;
  }

  function alternatives(pointer: string): unknown[] {
    const node = schemaAt(pointer);
    if (!Array.isArray(node))
      throw new Error(`Reviewed OpenAPI union is missing: ${pointer}`);
    return node;
  }

  test('records the sign_in and mfa_policy types in every reviewed tenant-config parameter union', () => {
    const typeUnion = alternatives(
      `/paths/${configPath}/put/parameters/0/schema/anyOf`,
    );
    expect(typeUnion).toHaveLength(12);
    expect(typeUnion).toContainEqual({ type: 'string', enum: ['sign_in'] });
    expect(typeUnion).toContainEqual({ type: 'string', enum: ['mfa_policy'] });
    // key 参数是每个 type 分支各自的 string 域，联合体只体现分支数量。
    const keyUnion = alternatives(
      `/paths/${configPath}/put/parameters/1/schema/anyOf`,
    );
    expect(keyUnion).toHaveLength(12);
    expect(
      keyUnion.every((item) => JSON.stringify(item) === '{"type":"string"}'),
    ).toBe(true);
  });

  test('records the domain and mfa_policy value shapes once in the reviewed tenant-config input and output unions', () => {
    const input = alternatives(
      `/paths/${configPath}/put/requestBody/content/${json}/schema/anyOf`,
    );
    const listed = alternatives(
      `/paths/${escape('/v1/tenant-config/')}/get/responses/200/content/${json}/schema/properties/items/items/anyOf`,
    );
    const read = alternatives(
      `/paths/${configPath}/get/responses/200/content/${json}/schema/anyOf`,
    );
    const updated = alternatives(
      `/paths/${configPath}/put/responses/200/content/${json}/schema/anyOf`,
    );
    const deleted = alternatives(
      `/paths/${configPath}/delete/responses/200/content/${json}/schema/anyOf`,
    );
    expect(input).toHaveLength(12);
    expect(
      input.filter((item) =>
        JSON.stringify(item).includes('"required":["domain"]'),
      ),
    ).toHaveLength(1);
    expect(
      input.filter((item) =>
        JSON.stringify(item).includes('"prompt_cooldown_days"'),
      ),
    ).toHaveLength(1);
    for (const union of [listed, read, updated, deleted]) {
      expect(union).toHaveLength(13);
      expect(
        union.filter((item) =>
          JSON.stringify(item).includes('"enum":["sign_in"]'),
        ),
      ).toHaveLength(1);
      expect(
        union.filter((item) =>
          JSON.stringify(item).includes('"enum":["mfa_policy"]'),
        ),
      ).toHaveLength(1);
    }
  });

  test('records single-track ferriskey runtime_mode in reviewed health and capabilities responses', () => {
    expect(
      schemaAt(
        `/paths/${escape('/v1/health')}/get/responses/200/content/${json}/schema/properties/runtime_mode`,
      ),
    ).toMatchObject({ type: 'string', enum: ['ferriskey'] });
    expect(
      schemaAt(
        `/paths/${escape('/v1/capabilities')}/get/responses/200/content/${json}/schema/properties/runtime_mode`,
      ),
    ).toMatchObject({ type: 'string', enum: ['ferriskey'] });
  });
});
