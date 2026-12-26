import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

type Semver = readonly [number, number, number];

function parseVersion(value: string): Semver | null {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:[-+].*)?$/.exec(value.trim());
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compare(left: Semver, right: Semver): number {
  for (const index of [0, 1, 2] as const) {
    if (left[index] !== right[index])
      return left[index] < right[index] ? -1 : 1;
  }
  return 0;
}

function lowerBound(range: string): Semver | null {
  const base = parseVersion(range.replace(/^[\^~]/, ''));
  return base ?? null;
}

function upperBound(range: string): Semver | null {
  const base = parseVersion(range.replace(/^[\^~]/, ''));
  if (!base) return null;
  if (range.startsWith('~')) return [base[0], base[1] + 1, 0];
  // Caret semantics: cap major > 0 at next major, 0.minor at next minor, and 0.0.patch at next patch.
  if (base[0] > 0) return [base[0] + 1, 0, 0];
  if (base[1] > 0) return [0, base[1] + 1, 0];
  return [0, 0, base[2] + 1];
}

function satisfies(version: string, range: string): boolean {
  const parsed = parseVersion(version);
  if (!parsed) return false;
  return range.split('||').some((alternative) => {
    const trimmed = alternative.trim();
    if (!trimmed || trimmed === '*') return true;
    return trimmed.split(/\s+/).every((comparator) => {
      if (comparator.startsWith('>=')) {
        const bound = parseVersion(comparator.slice(2));
        return bound ? compare(parsed, bound) >= 0 : false;
      }
      if (comparator.startsWith('>')) {
        const bound = parseVersion(comparator.slice(1));
        return bound ? compare(parsed, bound) > 0 : false;
      }
      if (comparator.startsWith('<=')) {
        const bound = parseVersion(comparator.slice(2));
        return bound ? compare(parsed, bound) <= 0 : false;
      }
      if (comparator.startsWith('<')) {
        const bound = parseVersion(comparator.slice(1));
        return bound ? compare(parsed, bound) < 0 : false;
      }
      if (comparator.startsWith('^') || comparator.startsWith('~')) {
        const lower = lowerBound(comparator);
        const upper = upperBound(comparator);
        if (!lower || !upper) return false;
        return compare(parsed, lower) >= 0 && compare(parsed, upper) < 0;
      }
      const exact = parseVersion(comparator);
      return exact ? compare(parsed, exact) === 0 : false;
    });
  });
}

interface PackageManifest {
  name?: string;
  version: string;
  peerDependencies?: Record<string, string>;
}

function installedManifest(name: string): PackageManifest {
  // Some SVAdmin packages restrict package.json exports; locate the installed manifest directly under node_modules.
  const packageDirectory = join(
    import.meta.dir,
    '..',
    'node_modules',
    ...name.split('/'),
  );
  const manifest = JSON.parse(
    readFileSync(join(packageDirectory, 'package.json'), 'utf8'),
  ) as PackageManifest;
  if (manifest.name !== name)
    throw new Error(
      `Unexpected installed manifest for ${name}: ${manifest.name}`,
    );
  return manifest;
}

const svadminPackages = [
  '@svadmin/core',
  '@svadmin/ui',
  '@svadmin/sso',
  '@svadmin/sveltekit',
] as const;

describe('SVAdmin installed peer consistency', () => {
  test('every installed SVAdmin package peer range accepts the resolved versions', () => {
    const versions = new Map<string, string>();
    const manifests = new Map<string, PackageManifest>();
    for (const name of svadminPackages) {
      const manifest = installedManifest(name);
      manifests.set(name, manifest);
      versions.set(name, manifest.version);
    }
    for (const peer of [
      'svelte',
      '@sveltejs/kit',
      '@tanstack/svelte-query',
    ] as const) {
      versions.set(peer, installedManifest(peer).version);
    }

    const violations: string[] = [];
    for (const [name, manifest] of manifests) {
      for (const [peer, range] of Object.entries(
        manifest.peerDependencies ?? {},
      )) {
        const resolved = versions.get(peer);
        // Validate only peers actually installed and bundled in this workspace; optional editor/media peers are excluded.
        if (
          !resolved ||
          peer.startsWith('@codemirror') ||
          peer === 'codemirror'
        )
          continue;
        if (/^[a-z]+:/.test(range)) continue;
        if (!satisfies(resolved, range))
          violations.push(
            `${name}@${manifest.version} peer ${peer}@${resolved} not in ${range}`,
          );
      }
    }
    expect(violations).toEqual([]);
  });

  test('rejects the range forms this guard must not silently accept', () => {
    expect(satisfies('0.84.6', '^0.84.5')).toBe(true);
    expect(satisfies('0.84.6', '^0.85.0')).toBe(false);
    expect(satisfies('0.85.0', '^0.84.6')).toBe(false);
    expect(satisfies('0.141.1', '^0.141.0')).toBe(true);
    expect(satisfies('0.142.0', '^0.141.1')).toBe(false);
    expect(satisfies('5.60.2', '^5.59.1')).toBe(true);
    expect(satisfies('0.84.6', '>=0.32.2 <0.86.0')).toBe(true);
    expect(satisfies('0.86.0', '>=0.32.2 <0.86.0')).toBe(false);
    // Regression guard: @svadmin/ui 0.142.0 and @svadmin/sso 0.13.44 require core ^0.85.0.
    expect(satisfies('0.84.6', '^0.85.0')).toBe(false);
    expect(satisfies('0.84.6', '^0.84.6')).toBe(true);
    expect(satisfies('0.85.0', '^0.85.0')).toBe(true);
    expect(satisfies('0.142.0', '^0.142.0')).toBe(true);
    expect(satisfies('0.13.44', '0.13.44')).toBe(true);
    // Historical 0.88.1 / 0.148.0 / 0.14.0 / 0.14.2 upgrade matrix boundary assertions.
    expect(satisfies('0.85.0', '^0.88.0')).toBe(false);
    expect(satisfies('0.88.1', '^0.88.0')).toBe(true);
    expect(satisfies('0.88.1', '^0.88.1')).toBe(true);
    expect(satisfies('0.88.1', '>=0.32.2 <0.89.0')).toBe(true);
    expect(satisfies('0.89.0', '>=0.32.2 <0.89.0')).toBe(false);
    expect(satisfies('0.148.0', '^0.148.0')).toBe(true);
    expect(satisfies('0.14.0', '0.14.0')).toBe(true);
    expect(satisfies('0.14.2', '^0.14.2')).toBe(true);
    // Historical 0.89.0 / 0.148.1 / 0.14.1 / 0.14.3 upgrade matrix boundary assertions.
    expect(satisfies('0.88.1', '^0.89.0')).toBe(false);
    expect(satisfies('0.89.0', '^0.89.0')).toBe(true);
    expect(satisfies('0.89.0', '>=0.32.2 <0.90.0')).toBe(true);
    expect(satisfies('0.90.0', '>=0.32.2 <0.90.0')).toBe(false);
    expect(satisfies('0.148.1', '^0.148.1')).toBe(true);
    expect(satisfies('0.14.1', '0.14.1')).toBe(true);
    expect(satisfies('0.14.3', '^0.14.3')).toBe(true);
    // Historical 0.92.0 / 0.150.0 / 0.14.4 / 0.15.2 Tailwind v4 single-entry matrix boundary assertions.
    expect(satisfies('0.89.0', '^0.92.0')).toBe(false);
    expect(satisfies('0.92.0', '^0.92.0')).toBe(true);
    expect(satisfies('0.92.0', '>=0.32.2 <0.93.0')).toBe(true);
    expect(satisfies('0.93.0', '>=0.32.2 <0.93.0')).toBe(false);
    expect(satisfies('0.150.0', '^0.150.0')).toBe(true);
    expect(satisfies('0.14.4', '0.14.4')).toBe(true);
    expect(satisfies('0.15.2', '^0.15.2')).toBe(true);
    // Historical 0.92.2 / 0.152.0 / 0.14.6 / 0.15.4 upgrade matrix boundary assertions.
    expect(satisfies('0.92.0', '^0.92.2')).toBe(false);
    expect(satisfies('0.92.2', '^0.92.2')).toBe(true);
    expect(satisfies('0.92.2', '>=0.32.2 <0.93.0')).toBe(true);
    expect(satisfies('0.93.0', '>=0.32.2 <0.93.0')).toBe(false);
    expect(satisfies('0.152.0', '^0.152.0')).toBe(true);
    expect(satisfies('0.14.6', '0.14.6')).toBe(true);
    expect(satisfies('0.15.4', '^0.15.4')).toBe(true);
    // Active 0.95.0 / 0.166.0 / 0.14.9 / 0.16.2 upgrade matrix boundary assertions.
    expect(satisfies('0.94.0', '^0.95.0')).toBe(false);
    expect(satisfies('0.95.0', '^0.95.0')).toBe(true);
    expect(satisfies('0.32.1', '>=0.32.2 <0.96.0')).toBe(false);
    expect(satisfies('0.32.2', '>=0.32.2 <0.96.0')).toBe(true);
    expect(satisfies('0.95.0', '>=0.32.2 <0.96.0')).toBe(true);
    expect(satisfies('0.96.0', '>=0.32.2 <0.96.0')).toBe(false);
    expect(satisfies('0.166.0', '^0.166.0')).toBe(true);
    expect(satisfies('0.14.9', '0.14.9')).toBe(true);
    expect(satisfies('0.16.2', '^0.16.2')).toBe(true);
  });
});
