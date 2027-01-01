import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const hostedPageNames = ['authorize', 'claim', 'change-password', 'account', 'logout', 'invite'] as const;
export type HostedPageName = typeof hostedPageNames[number];
const entryNames = new Set<string>([...hostedPageNames, 'public-api-base', 'theme-preload']);
const sourceRoot = new URL('.', import.meta.url);
const repoRoot = fileURLToPath(new URL('../../../../', sourceRoot));
const staticRoot = new URL('../../static/', import.meta.url);

export function isHostedEntryName(name: string): boolean {
  return entryNames.has(name);
}

function normalizeBundlePathComments(source: string): string {
  return source.replace(/^([ \t]*)\/\/ ([^\n]+\.(?:[cm]?[jt]sx?))$/gm, (line, indent: string, sourcePath: string) => {
    const absolutePath = resolve(process.cwd(), sourcePath);
    if (!existsSync(absolutePath)) return line;
    const repoRelative = relative(repoRoot, absolutePath).split(sep).join('/');
    return `${indent}// ${repoRelative}`;
  });
}

interface InProcessBuildOutput {
  text(): Promise<string>;
}

interface InProcessBuildResult {
  success: boolean;
  outputs: InProcessBuildOutput[];
  logs: Array<{ message: string }>;
}

interface InProcessBunBuilder {
  build(options: {
    entrypoints: string[];
    root: string;
    target: 'browser';
    format: 'iife';
    minify: boolean;
    sourcemap: 'none';
  }): Promise<InProcessBuildResult>;
}

function getInProcessBunBuilder(): InProcessBunBuilder {
  const candidate: unknown = Reflect.get(globalThis, 'Bun');
  if (
    typeof candidate === 'object'
    && candidate !== null
    && 'build' in candidate
    && typeof candidate.build === 'function'
  ) {
    const buildFn = candidate.build;
    return {
      build(options) {
        return Promise.resolve(Reflect.apply(buildFn, candidate, [options])).then((raw: unknown) => {
          if (
            typeof raw !== 'object'
            || raw === null
            || !('success' in raw)
            || typeof raw.success !== 'boolean'
            || !('outputs' in raw)
            || !Array.isArray(raw.outputs)
            || !('logs' in raw)
            || !Array.isArray(raw.logs)
          ) {
            throw new Error('Unexpected Bun.build result shape');
          }
          const rawOutputs: unknown[] = raw.outputs;
          const outputs: InProcessBuildOutput[] = rawOutputs.flatMap((entry: unknown) => {
            if (typeof entry === 'object' && entry !== null && 'text' in entry && typeof entry.text === 'function') {
              const textFn = entry.text;
              return [{ text: async () => String(await Reflect.apply(textFn, entry, [])) }];
            }
            return [];
          });
          const rawLogs: unknown[] = raw.logs;
          const logs = rawLogs.map((entry: unknown) => ({
            message: typeof entry === 'object' && entry !== null && 'message' in entry ? String(entry.message) : String(entry),
          }));
          return { success: raw.success, outputs, logs };
        });
      },
    };
  }
  throw new Error('Bun.build runtime is required to compile hosted entries');
}

export async function buildHostedScript(name: string): Promise<string> {
  if (!isHostedEntryName(name)) throw new Error(`Unknown hosted entry: ${name}`);
  // 固定以仓库根目录为 root 编译，确保跨包目录调用生成一致的打包路径注释且无需嵌套子进程。
  const result = await getInProcessBunBuilder().build({
    entrypoints: [fileURLToPath(new URL(`${name}.ts`, sourceRoot))],
    root: repoRoot,
    target: 'browser',
    format: 'iife',
    minify: false,
    sourcemap: 'none',
  });
  const output = result.outputs[0];
  if (!result.success || result.outputs.length !== 1 || !output) {
    throw new Error(`Failed to compile hosted entry ${name}: ${result.logs.map((log) => log.message).join('\n')}`);
  }
  return normalizeBundlePathComments((await output.text()).replace(/<\/script/gi, '<\\/script'));
}

export async function materializeHostedHtml(html: string): Promise<string> {
  const entries = [...html.matchAll(/<script data-hosted-entry="([^"]+)"><\/script>/g)];
  if (!entries.length) throw new Error('Hosted HTML has no checked script entry');
  let rendered = html;
  for (const entry of entries) {
    const name = entry[1];
    if (!name) throw new Error('Missing hosted entry name');
    const script = await buildHostedScript(name);
    rendered = rendered.replace(entry[0], () => `<script>\n${script}</script>`);
  }
  return rendered;
}

export async function renderHostedPage(name: HostedPageName): Promise<string> {
  const html = await readFile(new URL(`${name}.html`, staticRoot), 'utf8');
  return materializeHostedHtml(html);
}

export function hostedStaticPath(name: HostedPageName, directory: string): string {
  return resolve(directory, `${name}.html`);
}

if (import.meta.main) {
  const entry = process.argv[2];
  if (!entry) throw new Error('Hosted script entry is required');
  process.stdout.write(await buildHostedScript(entry));
}
