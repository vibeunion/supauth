import { t } from "#lib/i18n.js";
import type {
  ApplicationBindingView,
  ApplicationBrandingView,
  ApplicationConsentView,
  ApplicationView,
  CollectionPayload,
} from "#lib/management-view-types.js";
import { supportedOAuthGrantTypes } from "#lib/oauth-grant-types.js";
import { completeCollectionItems } from "#lib/resource-page.js";

export type ApplicationAction =
  | "clear-sign-in"
  | "create"
  | "delete"
  | "rotate"
  | "unbind";

export interface ApplicationSettingsForm {
  client_name: string;
  redirect_uris: string;
  grant_types: string[];
  token_endpoint_auth_method: string;
}

export type BrandingForm = ApplicationBrandingView["branding"] & {
  enabled: boolean;
} & Required<
    Pick<
      ApplicationBrandingView["branding"],
      | "page_title"
      | "primary_color"
      | "logo_url"
      | "favicon_url"
      | "background_url"
      | "button_label"
      | "custom_css"
    >
  >;

export interface ConsentForm {
  user_scopes: string;
  organization_scopes: string;
  allowed_organization_ids: string;
  require_explicit_consent: boolean;
}

export interface AccessControlForm {
  enabled: boolean;
  organization_required: boolean;
  allowed_organization_ids: string[];
}

export interface NewBindingDraft {
  resource_id: string;
  scope_id: string;
}

export function timestamp(value: string | null | undefined): string {
  return value ? new Date(value).toLocaleString() : t("common.notAvailable");
}

export function applicationIdentity(applicationResponse: ApplicationView | null): string {
  const identity = applicationResponse?.client_id || applicationResponse?.id;
  return typeof identity === "string" ? identity : "";
}

export function completeApplicationList(response: CollectionPayload<ApplicationView>) {
  const listedApplications = completeCollectionItems(response);
  if (listedApplications.every((entry) => applicationIdentity(entry))) {
    return listedApplications;
  }
  throw new Error("Management API returned an application without an identity");
}

export function completeBindingList(response: CollectionPayload<ApplicationBindingView>) {
  const listedBindings = completeCollectionItems(response);
  if (listedBindings.every((binding) => typeof binding?.id === "string")) {
    return listedBindings;
  }
  throw new Error("Management API returned a binding without an identity");
}

export function signInOverrideCleared(response: ApplicationBrandingView | null, ownerId: string): boolean {
  if (
    response?.application_id !== ownerId ||
    response?.enabled !== false ||
    response?._meta
  ) {
    return false;
  }
  const brandingValues = Object.values(response.branding || {});
  return brandingValues.length >= 7 && brandingValues.every((entry) => entry == null);
}

export function stringList(rawValues: string): string[] {
  return rawValues
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function createApplicationForm(applicationResponse: ApplicationView): ApplicationSettingsForm {
  return {
    client_name: applicationResponse.client_name || "",
    redirect_uris: (applicationResponse.redirect_uris || []).join(", "),
    grant_types: supportedOAuthGrantTypes(applicationResponse.grant_types),
    token_endpoint_auth_method:
      applicationResponse.token_endpoint_auth_method || "client_secret_basic",
  };
}

export function cloneApplicationForm(form: ApplicationSettingsForm): ApplicationSettingsForm {
  return {
    ...form,
    grant_types: [...form.grant_types],
  };
}

export function createConsentForm(consentResponse: ApplicationConsentView): ConsentForm {
  return {
    user_scopes: (consentResponse.userScopes || consentResponse.user_scopes || []).join(", "),
    organization_scopes: (consentResponse.organizationScopes || consentResponse.organization_scopes || []).join(", "),
    allowed_organization_ids: (consentResponse.allowedOrganizationIds || consentResponse.allowed_organization_ids || []).join(", "),
    require_explicit_consent:
      consentResponse.requireExplicitConsent ??
      consentResponse.require_explicit_consent ??
      true,
  };
}

export function createBrandingForm(
  current: BrandingForm,
  brandingResponse: ApplicationBrandingView,
): BrandingForm {
  return {
    ...current,
    enabled: brandingResponse.enabled ?? false,
    ...(brandingResponse.branding || {}),
  };
}

export function isApplicationSettingsDirty(
  current: ApplicationSettingsForm,
  baseline: ApplicationSettingsForm,
): boolean {
  return (
    current.client_name !== baseline.client_name ||
    current.redirect_uris !== baseline.redirect_uris ||
    current.token_endpoint_auth_method !== baseline.token_endpoint_auth_method ||
    JSON.stringify(current.grant_types) !== JSON.stringify(baseline.grant_types)
  );
}

export function isApplicationBrandingDirty(current: BrandingForm, baseline: BrandingForm): boolean {
  return (
    current.enabled !== baseline.enabled ||
    (current.page_title || "") !== (baseline.page_title || "") ||
    (current.primary_color || "") !== (baseline.primary_color || "") ||
    (current.logo_url || "") !== (baseline.logo_url || "") ||
    (current.background_url || "") !== (baseline.background_url || "")
  );
}

export function isApplicationPermissionsDirty(current: ConsentForm, baseline: ConsentForm): boolean {
  return (
    current.user_scopes !== baseline.user_scopes ||
    current.organization_scopes !== baseline.organization_scopes ||
    current.allowed_organization_ids !== baseline.allowed_organization_ids ||
    current.require_explicit_consent !== baseline.require_explicit_consent
  );
}
