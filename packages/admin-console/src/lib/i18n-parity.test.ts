import { describe, expect, it } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { en } from "./i18n/en.js";
import { zhCN } from "./i18n/zh-CN.js";
import { ensureLocaleLoaded, t } from "./i18n.js";

const NAMESPACED_KEY_PATTERN = /^[a-z][a-zA-Z0-9]*\.[a-zA-Z0-9_.-]+$/;
const TRANSLATION_LITERAL_PATTERN =
  /\bt\(\s*["']([a-z][a-zA-Z0-9]*\.[a-zA-Z0-9_.-]+)["']\s*(?:,|\))/g;

function walkSourceFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkSourceFiles(fullPath));
      continue;
    }
    if (
      entry.isFile() &&
      /\.(svelte|ts|js)$/.test(entry.name) &&
      !/\.test\.(ts|js)$/.test(entry.name)
    ) {
      results.push(fullPath);
    }
  }
  return results;
}

describe("i18n full-dictionary parity", () => {
  it("keeps 100% of dictionary keys in parity with non-empty values in en and zh-CN", () => {
    const enRecord: Record<string, string> = en;
    const zhRecord: Record<string, string> = zhCN;
    const enKeys = Object.keys(enRecord);
    const zhKeys = Object.keys(zhRecord);

    const missingInZh = enKeys.filter((key) => !(key in zhRecord));
    const missingInEn = zhKeys.filter((key) => !(key in enRecord));

    expect(missingInZh).toEqual([]);
    expect(missingInEn).toEqual([]);

    const emptyInEn = enKeys.filter(
      (key) => typeof enRecord[key] !== "string" || enRecord[key].trim() === "",
    );
    const emptyInZh = zhKeys.filter(
      (key) => typeof zhRecord[key] !== "string" || zhRecord[key].trim() === "",
    );

    expect(emptyInEn).toEqual([]);
    expect(emptyInZh).toEqual([]);

    // Sanity check: namespaced keys remain covered too
    expect(enKeys.some((key) => NAMESPACED_KEY_PATTERN.test(key))).toBe(true);
  });

  it("defines every static namespaced t(...) key used in src in both dictionaries", () => {
    const srcRoot = fileURLToPath(new URL("../", import.meta.url));
    const enRecord = en as Record<string, string>;
    const zhRecord = zhCN as Record<string, string>;
    const usedKeys = new Set<string>();

    for (const filePath of walkSourceFiles(srcRoot)) {
      const content = readFileSync(filePath, "utf8");
      for (const match of content.matchAll(TRANSLATION_LITERAL_PATTERN)) {
        const key = match[1];
        if (key) usedKeys.add(key);
      }
    }

    const undefinedInEn = [...usedKeys].filter((key) => !(key in enRecord));
    const undefinedInZh = [...usedKeys].filter((key) => !(key in zhRecord));

    expect(undefinedInEn).toEqual([]);
    expect(undefinedInZh).toEqual([]);
  });

  it("loads zh-CN lazily via ensureLocaleLoaded before resolving Chinese copy", async () => {
    const resolved = await ensureLocaleLoaded("zh-CN");
    expect(resolved).toBe("zh-CN");
    expect(typeof zhCN["layout.quickJump"]).toBe("string");
    const originalStorage = Object.getOwnPropertyDescriptor(
      globalThis,
      "localStorage",
    );
    try {
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: {
          getItem(key: string) {
            return key === "supaoauth.locale" ? "zh-CN" : null;
          },
        },
      });
      expect<string | undefined>(t("layout.quickJump")).toBe(
        zhCN["layout.quickJump"],
      );
    } finally {
      if (originalStorage) {
        Object.defineProperty(globalThis, "localStorage", originalStorage);
      } else {
        Reflect.deleteProperty(globalThis, "localStorage");
      }
    }
  });
});
