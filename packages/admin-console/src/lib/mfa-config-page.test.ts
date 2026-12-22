import { readFile } from "node:fs/promises";
import { describe, expect, test } from "bun:test";

/** @param {string} relativePath */
async function source(relativePath: string) {
  return readFile(new URL(relativePath, import.meta.url), "utf8");
}

describe("MFA configuration page contract", () => {
  test("exposes MFA config endpoints through the admin API client", async () => {
    const platform = await source("./api/platform.js");
    expect(platform).toContain("export function getMfaConfig");
    expect(platform).toContain("adminEndpoints.getMfaConfig");
    expect(platform).toContain("export function updateMfaConfig");
    expect(platform).toContain("adminEndpoints.updateMfaConfig");
    expect(platform).toContain('{ body: data }');
  });

  test("renders Logto-style factors, policy, account center and limit sections", async () => {
    const page = await source("../routes/mfa/+page.svelte");

    for (const expected of [
      "getMfaConfig",
      "updateMfaConfig",
      'id="mfa-totp-enroll"',
      'id="mfa-totp-verify"',
      'id="mfa-phone-enroll"',
      'id="mfa-phone-verify"',
      'id="mfa-factor-limit"',
      'id="mfa-account-center-module"',
      'id="mfa-prompt-trigger"',
      'id="mfa-prompt-cooldown-days"',
      'form.policy_mode === "prompt_only"',
      "runtime_status.organizations_requiring_mfa_count",
      "runtime_status.admin_sso_require_aal2",
      't("mfa.runtime.title")',
      "loadedVerifiedFactors",
      "loadedUsersWithVerifiedMfa",
      'factor.factor_type === "phone"',
      't("mfa.factors.title")',
      't("mfa.policy.title")',
      't("mfa.policy.boundaryTitle")',
      't("mfa.accountCenter.title")',
      't("mfa.capability.deviceAuthenticator.title")',
      't("mfa.capability.offlineCodes.title")',
      "UnsavedChangesBar",
      "onSave={saveFactorLimit}",
      "onDiscard={discardChanges}",
      '?from=mfa`',
      't("mfa.method")',
      't("mfa.description")',
    ]) {
      expect(page).toContain(expected);
    }

    // The existing inline save button must stay after the factor limit input.
    expect(page.indexOf('id="mfa-factor-limit"')).toBeLessThan(
      page.indexOf("onclick={saveFactorLimit}"),
    );

    // Unsupported capabilities stay read-only and must never be submitted.
    expect(page).toContain("reason_code");
    expect(page).not.toContain("device_authenticator: {");
    expect(page).not.toContain("offline_codes: {");
    expect(page).not.toContain("import * as");
    expect(page).not.toMatch(/import\s+\*\s+as\s+\w+\s+from\s+["']@svadmin\/ui["']/);
  });

  test("defines the new MFA copy in both locales with default-off wording", async () => {
    const en = await source("./i18n/en.js");
    const zh = await source("./i18n/zh-CN.js");

    for (const key of [
      "mfa.factors.title",
      "mfa.factors.enroll",
      "mfa.factors.verify",
      "mfa.factors.verifyRequiresEnroll",
      "mfa.factors.phone.requiresSms",
      "mfa.loadedVerifiedFactors",
      "mfa.loadedUsersWithVerifiedMfa",
      "mfa.policy.promptTrigger",
      "mfa.policy.promptTrigger.sign_in_only",
      "mfa.policy.promptTrigger.sign_in_and_sign_up",
      "mfa.policy.promptCooldownDays",
      "mfa.policy.promptCooldownDaysHint",
      "mfa.runtime.title",
      "mfa.runtime.orgsRequiringMfa",
      "mfa.runtime.adminSsoRequireAal2",
      "mfa.runtime.enabled",
      "mfa.runtime.disabled",
      "mfa.capability.unavailable",
      "mfa.capability.reasonCode",
      "mfa.capability.deviceAuthenticator.description",
      "mfa.capability.offlineCodes.description",
      "mfa.policy.off",
      "mfa.policy.off.description",
      "mfa.policy.user_controlled",
      "mfa.policy.prompt_only",
      "mfa.policy.organization_required",
      "mfa.policy.boundary",
      "mfa.policy.manageOrganizations",
      "mfa.accountCenter.mfaModule",
      "mfa.accountCenter.mfaModuleHint",
    ]) {
      expect(en).toContain(`"${key}":`);
      expect(zh).toContain(`"${key}":`);
    }
    expect(en).toContain("JWT aal claim");
    expect(zh).toContain("JWT 的 aal claim");
    expect(en).toContain("Use 0 to prompt on every sign-in");
    expect(zh).toContain("设置为 0");
    expect(en).toContain("SMS MFA requires an SMS provider configured in GoTrue.");
    expect(zh).toContain("GoTrue");
  });
});
