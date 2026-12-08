import { createInterface } from 'node:readline';
import { SupaOAuthClient } from '../packages/sdks/typescript/src/index.js';
import { handleMcpRequest } from './supaoauth-mcp-core.js';

function parseReadOnlyFlag(args: readonly string[]): boolean {
  if (args.includes('--read-only')) return true;
  if (args.includes('--allow-writes')) return false;
  return true;
}

async function main() {
  const args = process.argv.slice(2);
  const readOnly = parseReadOnlyFlag(args);
  const baseUrl = process.env['SUPAOAUTH_API_URL'] || process.env['SUPAOAUTH_BASE_URL'] || '';
  const accessToken = process.env['SUPAOAUTH_ADMIN_TOKEN'] || '';

  if (!baseUrl || !accessToken) {
    console.error('Missing required SUPAOAUTH_API_URL (or SUPAOAUTH_BASE_URL) and SUPAOAUTH_ADMIN_TOKEN environment variables.');
    process.exit(1);
  }

  const client = new SupaOAuthClient({ baseUrl, accessToken });
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });

  for await (const rawLine of rl) {
    const line = rawLine.trim();
    if (!line) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: 'Parse error: invalid JSON.' },
        })}\n`,
      );
      continue;
    }

    const response = await handleMcpRequest(client, parsed, { readOnly });
    if (response !== null) {
      process.stdout.write(`${JSON.stringify(response)}\n`);
    }
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
