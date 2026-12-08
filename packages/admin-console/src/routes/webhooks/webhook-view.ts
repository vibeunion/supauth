import type { AdminEndpointResult } from "@supauth/shared";
import { t } from "#lib/i18n.js";
import type { WebhookDeliveryView, WebhookView } from "#lib/management-view-types.js";

export interface DiagnosticState {
  logs: WebhookDeliveryView[];
  last: WebhookDeliveryView | null;
  failures: number;
  metrics?: AdminEndpointResult<"getWebhookMetrics"> | null;
  loading: boolean;
  loaded: boolean;
  pending: boolean;
  status: string;
}

export function getField(record: unknown, ...keys: string[]): unknown {
  for (const key of keys) {
    const value: unknown =
      record && typeof record === "object" ? Reflect.get(record, key) : null;
    if (value !== undefined && value !== null) return value;
  }
  return null;
}

export function deliverySucceeded(log: WebhookDeliveryView): boolean {
  const explicit = getField(log, "success", "ok", "delivered");
  if (typeof explicit === "boolean") return explicit;
  const rawStatus = getField(
    log,
    "status_code",
    "statusCode",
    "http_status",
    "httpStatus",
    "status",
  );
  if (typeof rawStatus === "string" && /fail|error|timeout/i.test(rawStatus)) {
    return false;
  }
  if (typeof rawStatus === "string" && /success|delivered|ok/i.test(rawStatus)) {
    return true;
  }
  const status = Number(rawStatus);
  if (Number.isFinite(status)) return status >= 200 && status < 400;
  return !getField(log, "error", "error_message", "errorMessage");
}

export function deliveryStatus(log: WebhookDeliveryView | null): string {
  if (!log) return t("No deliveries");
  const status = getField(
    log,
    "status_code",
    "statusCode",
    "http_status",
    "httpStatus",
    "status",
  );
  if (status !== null) return String(status);
  return deliverySucceeded(log) ? t("delivered") : t("failed");
}

export function formatTime(value: unknown): string {
  return value && (typeof value === "string" || typeof value === "number")
    ? new Date(value).toLocaleString()
    : t("Never delivered");
}

export function logSignatureState(log: WebhookDeliveryView | null): string {
  if (!log) return t("Not reported");
  const state = getField(
    log,
    "signature_status",
    "signatureStatus",
    "signature_verification",
    "signatureVerification",
  );
  if (state) return String(state);
  const verified = getField(
    log,
    "signature_verified",
    "signatureVerified",
    "signature_valid",
    "signatureValid",
  );
  if (verified === true) return t("Verified");
  if (verified === false) return t("Failed");
  const signed = getField(log, "signed", "has_signature", "hasSignature");
  if (signed === true) return t("Signed");
  if (signed === false) return t("Unsigned");
  return t("Not reported");
}

export function summarizeDiagnostics(logs: WebhookDeliveryView[]): {
  logs: WebhookDeliveryView[];
  last: WebhookDeliveryView | null;
  failures: number;
} {
  const items = Array.isArray(logs) ? logs : [];
  const last = items[0] || null;
  const failures = items.filter((log) => !deliverySucceeded(log)).length;
  return { logs: items, last, failures };
}

export function signingState(wh: WebhookView): string {
  if (
    wh.has_secret === true ||
    wh.hasSecret === true ||
    wh.secret_configured === true ||
    wh.signing_key_id ||
    wh.signingKeyId
  ) {
    return t("Signing configured");
  }
  return t("Signing not reported");
}

export function emptyDiagnosticState(): DiagnosticState {
  return {
    logs: [],
    last: null,
    failures: 0,
    loading: false,
    loaded: false,
    pending: false,
    status: "",
  };
}

export function deliveryIdentity(delivery: unknown): string {
  const identity = getField(delivery, "id", "delivery_id", "deliveryId");
  return typeof identity === "string" ? identity : "";
}

export function filterWebhooksList(
  webhooks: WebhookView[],
  search: string,
  statusFilter: "all" | "active" | "disabled",
): WebhookView[] {
  const term = search.trim().toLowerCase();
  return webhooks.filter((wh) => {
    if (statusFilter === "active" && !wh.enabled) return false;
    if (statusFilter === "disabled" && wh.enabled) return false;
    if (!term) return true;
    const haystack = [wh.url, wh.id, ...(wh.events || [])]
      .filter(Boolean)
      .join(" ")
      .toLowerCase();
    return haystack.includes(term);
  });
}
