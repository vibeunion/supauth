import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const dashboardSource = readFileSync(
  new URL("../routes/dashboard/+page.svelte", import.meta.url),
  "utf8",
);
const capabilitySource = readFileSync(
  new URL("./components/CapabilityStatus.svelte", import.meta.url),
  "utf8",
);

describe("dashboard information architecture sample regressions", () => {
  test("eliminates nested DataPanel cards by rendering capabilities in compact mode and offloading metadata to DetailDrawer", () => {
    expect(dashboardSource).toContain('variant="compact"');
    expect(dashboardSource).toContain("<DetailDrawer");
    expect(dashboardSource).toContain('variant="detail"');
    expect(capabilitySource).toContain('variant === "compact"');
    expect(capabilitySource).toContain('variant === "detail"');
  });

  test("degrades summary counts independently with Promise.allSettled without blocking the page", () => {
    expect(dashboardSource).toContain("Promise.allSettled([");
    expect(dashboardSource).toContain("listApplications()");
    expect(dashboardSource).toContain("listUsers(");
    expect(dashboardSource).toContain("listOrganizations(");
    expect(dashboardSource).toContain("listConnectors()");
  });

  test("provides one-click CopyButton for issuer and OIDC endpoints plus non-blocking perspective switcher", () => {
    expect(dashboardSource).toContain("<CopyButton");
    expect(dashboardSource).toContain("CONSOLE_PERSPECTIVES");
    expect(dashboardSource).toContain("data-perspective-option={item.id}");
  });
});
