import { t } from "#lib/i18n.js";
import type { ApplicationBrandingView } from "#lib/management-view-types.js";

export type ApplicationAction =
  | "clear-sign-in"
  | "create"
  | "delete"
  | "rotate"
  | "unbind";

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
