import { readFileSync, writeFileSync } from 'node:fs';
import { SupaOAuthClient } from '../packages/sdks/typescript/src/index.js';
import {
  applyDeclarativeConfig,
  diffDeclarativeConfig,
  exportDeclarativeConfig,
  type SupaOAuthDeclarativeConfig,
} from './supaoauth-config-core.js';

function readArgValue(args: readonly string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index === -1) return undefined;
  return args[index + 1];
}

function readDesiredConfigFile(filePath: string): SupaOAuthDeclarativeConfig {
  const parsed: unknown = JSON.parse(readFileSync(filePath, 'utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Invalid declarative config file: ${filePath}`);
  }
  return parsed as SupaOAuthDeclarativeConfig;
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || !['export', 'diff', 'apply'].includes(command)) {
    console.error('Usage: bun run scripts/supaoauth-config.ts <export|diff|apply> [--file <path>] [--out <path>] [--dry-run]');
    process.exit(1);
  }

  const baseUrl = process.env['SUPAOAUTH_BASE_URL'] || process.env['SUPAOAUTH_API_URL'] || '';
  const accessToken = process.env['SUPAOAUTH_ADMIN_TOKEN'] || '';
  if (!baseUrl || !accessToken) {
    console.error('Missing required SUPAOAUTH_BASE_URL and SUPAOAUTH_ADMIN_TOKEN environment variables.');
    process.exit(1);
  }

  const client = new SupaOAuthClient({ baseUrl, accessToken });

  if (command === 'export') {
    const exported = await exportDeclarativeConfig(client);
    const outPath = readArgValue(rest, '--out');
    const serialized = `${JSON.stringify(exported, null, 2)}\n`;
    if (outPath) {
      writeFileSync(outPath, serialized, 'utf8');
      console.log(`Exported declarative configuration to ${outPath}`);
    } else {
      process.stdout.write(serialized);
    }
    return;
  }

  const filePath = readArgValue(rest, '--file');
  if (!filePath) {
    console.error(`Missing --file <path> for "${command}" command.`);
    process.exit(1);
  }
  const desired = readDesiredConfigFile(filePath);

  if (command === 'diff') {
    const current = await exportDeclarativeConfig(client);
    const changes = diffDeclarativeConfig(desired, current);
    console.log(JSON.stringify({ changes, count: changes.length }, null, 2));
    return;
  }

  const dryRun = rest.includes('--dry-run');
  const result = await applyDeclarativeConfig(client, desired, { dryRun });
  console.log(JSON.stringify(result, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
