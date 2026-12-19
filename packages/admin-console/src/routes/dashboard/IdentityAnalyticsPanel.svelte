<script lang="ts">
  import { DataPanel, FeedbackNotice, MetricBlock, StatusPill } from "@svadmin/ui";
  import type { AdminEndpointResult } from "@supauth/shared";
  import { getIdentityAnalytics } from "#lib/api/client.js";
  import { t } from "#lib/i18n.js";
  import { errorMessage } from "#lib/resource-page.js";

  interface Props {
    capabilities: AdminEndpointResult<"getCapabilities">["capabilities"];
  }

  type SeriesKey = "active_users" | "sign_ins" | "sign_ups";

  interface SeriesMeta {
    key: SeriesKey;
    labelKey: string;
    cssVar: string;
  }

  interface ChartPoint {
    index: number;
    date: string;
    x: number;
    values: Record<SeriesKey, number>;
    ys: Record<SeriesKey, number>;
  }

  let { capabilities }: Props = $props();

  const SERIES_META: SeriesMeta[] = [
    { key: "active_users", labelKey: "dashboard.analytics.series.activeUsers", cssVar: "--primary" },
    { key: "sign_ins", labelKey: "dashboard.analytics.series.signIns", cssVar: "--success" },
    { key: "sign_ups", labelKey: "dashboard.analytics.series.signUps", cssVar: "--warning" },
  ];

  const RING_RADIUS = 40;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
  const CHART_WIDTH = 720;
  const CHART_HEIGHT = 240;
  const CHART_PADDING = { left: 44, right: 16, top: 16, bottom: 30 };
  const GRID_FRACTIONS = [0, 0.25, 0.5, 0.75, 1];

  let selectedDays = $state(30);
  let loading = $state(false);
  let error = $state<string | null>(null);
  let analytics = $state<AdminEndpointResult<"getIdentityAnalytics"> | null>(null);
  let enabledSeries = $state<Record<SeriesKey, boolean>>({
    active_users: true,
    sign_ins: true,
    sign_ups: true,
  });
  let hoveredIndex = $state<number | null>(null);

  let analyticsCapability = $derived(
    capabilities["supacloud_identity_analytics_v1"] ?? null,
  );
  let available = $derived(analyticsCapability?.available === true);

  function safeNumber(value: unknown): number {
    return typeof value === "number" && Number.isFinite(value) ? value : 0;
  }

  function clamp01(value: number): number {
    return Math.min(1, Math.max(0, value));
  }

  function formatNumber(value: number, compact = false): string {
    return new Intl.NumberFormat(undefined, compact
      ? { notation: "compact", maximumFractionDigits: 1 }
      : { maximumFractionDigits: 0 }).format(safeNumber(value));
  }

  let seriesPoints = $derived(analytics?.series ?? []);
  let visibleSeries = $derived(SERIES_META.filter((meta) => enabledSeries[meta.key]));
  let enabledSeriesCount = $derived(visibleSeries.length);

  let stickinessRate = $derived.by(() => {
    const dau = safeNumber(analytics?.dau);
    const mau = safeNumber(analytics?.mau);
    return mau > 0 ? clamp01(dau / mau) : 0;
  });
  let stickinessPercent = $derived(Math.round(stickinessRate * 100));
  let stickinessDashOffset = $derived(RING_CIRCUMFERENCE * (1 - stickinessRate));

  let mfaRate = $derived.by(() => {
    if (!analytics) return 0;
    const reported = Number(analytics.mfa_adoption_rate);
    if (Number.isFinite(reported)) return clamp01(reported);
    const total = safeNumber(analytics.total_users);
    const enrolled = safeNumber(analytics.mfa_enrolled_users);
    return total > 0 ? clamp01(enrolled / total) : 0;
  });
  let mfaPercent = $derived(Math.round(mfaRate * 100));
  let mfaDashOffset = $derived(RING_CIRCUMFERENCE * (1 - mfaRate));

  let chartMetrics = $derived.by(() => {
    const points = seriesPoints;
    const count = points.length;
    const plotWidth = CHART_WIDTH - CHART_PADDING.left - CHART_PADDING.right;
    const plotHeight = CHART_HEIGHT - CHART_PADDING.top - CHART_PADDING.bottom;
    const bottom = CHART_PADDING.top + plotHeight;
    const xFor = (index: number) =>
      count <= 1
        ? CHART_PADDING.left + plotWidth / 2
        : CHART_PADDING.left + (index / (count - 1)) * plotWidth;

    let rawMax = 0;
    for (const point of points) {
      for (const meta of visibleSeries) {
        rawMax = Math.max(rawMax, safeNumber(point[meta.key]));
      }
    }
    const scaleMax = rawMax > 0 ? rawMax : 1;
    const yFor = (value: number) =>
      CHART_PADDING.top + plotHeight * (1 - clamp01(safeNumber(value) / scaleMax));

    const mapped: ChartPoint[] = points.map((point, index) => {
      const values: Record<SeriesKey, number> = {
        active_users: safeNumber(point.active_users),
        sign_ins: safeNumber(point.sign_ins),
        sign_ups: safeNumber(point.sign_ups),
      };
      const ys: Record<SeriesKey, number> = {
        active_users: yFor(values.active_users),
        sign_ins: yFor(values.sign_ins),
        sign_ups: yFor(values.sign_ups),
      };
      return { index, date: point.date, x: xFor(index), values, ys };
    });

    const barWidth = Math.max(2, Math.min(12, (plotWidth / Math.max(count, 1)) * 0.28));
    const slotWidth = count > 1 ? plotWidth / (count - 1) : plotWidth;
    const labelStep = Math.max(1, Math.ceil(count / 6));
    const labelIndices = new Set<number>();
    for (let index = 0; index < count; index += labelStep) labelIndices.add(index);
    if (count > 0) labelIndices.add(count - 1);

    return {
      rawMax,
      scaleMax,
      count,
      plotWidth,
      plotHeight,
      bottom,
      points: mapped,
      barWidth,
      slotWidth,
      labelIndices,
    };
  });

  function buildLinePath(key: SeriesKey): string {
    const points = chartMetrics.points;
    if (points.length === 0) return "";
    return points
      .map((point, index) => `${index === 0 ? "M" : "L"} ${point.x.toFixed(1)} ${point.ys[key].toFixed(1)}`)
      .join(" ");
  }

  function buildAreaPath(key: SeriesKey): string {
    const points = chartMetrics.points;
    if (points.length < 2) return "";
    const first = points[0];
    const last = points[points.length - 1];
    if (!first || !last) return "";
    const line = buildLinePath(key);
    return `${line} L ${last.x.toFixed(1)} ${chartMetrics.bottom.toFixed(1)} L ${first.x.toFixed(1)} ${chartMetrics.bottom.toFixed(1)} Z`;
  }

  let activeUsersLinePath = $derived(buildLinePath("active_users"));
  let activeUsersAreaPath = $derived(buildAreaPath("active_users"));

  let inspectedPoint = $derived.by(() => {
    const points = chartMetrics.points;
    if (points.length === 0) return null;
    const index = hoveredIndex !== null && hoveredIndex < points.length
      ? hoveredIndex
      : points.length - 1;
    return points[index];
  });
  let hoveredPoint = $derived(
    hoveredIndex !== null ? chartMetrics.points[hoveredIndex] ?? null : null,
  );

  let periodSummary = $derived.by(() => {
    let signInsTotal = 0;
    let signUpsTotal = 0;
    let peakActiveUsers = 0;
    let peakSignIns = 0;
    let peakActiveDate = "";
    let peakSignInsDate = "";
    for (const point of seriesPoints) {
      const signIns = safeNumber(point.sign_ins);
      const signUps = safeNumber(point.sign_ups);
      const activeUsers = safeNumber(point.active_users);
      signInsTotal += signIns;
      signUpsTotal += signUps;
      if (activeUsers >= peakActiveUsers) {
        peakActiveUsers = activeUsers;
        peakActiveDate = point.date;
      }
      if (signIns >= peakSignIns) {
        peakSignIns = signIns;
        peakSignInsDate = point.date;
      }
    }
    return {
      signInsTotal,
      signUpsTotal,
      peakActiveUsers,
      peakActiveDate,
      peakSignIns,
      peakSignInsDate,
    };
  });

  function toggleSeries(key: SeriesKey) {
    if (enabledSeries[key] && enabledSeriesCount <= 1) return;
    enabledSeries = { ...enabledSeries, [key]: !enabledSeries[key] };
  }

  async function loadAnalytics(days: number) {
    if (!available) return;
    loading = true;
    error = null;
    try {
      analytics = await getIdentityAnalytics({ days });
    } catch (requestError) {
      error = errorMessage(requestError);
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    const days = selectedDays;
    hoveredIndex = null;
    if (available) {
      void loadAnalytics(days);
    } else {
      analytics = null;
    }
  });
</script>

<DataPanel
  title={t("dashboard.analytics.title")}
  description={t("dashboard.analytics.description")}
  headingLevel="h3"
>
  {#snippet actions()}
    {#if available}
      <div class="flex items-center gap-1">
        {#each [7, 14, 30] as daysOption (daysOption)}
          <button
            type="button"
            onclick={() => (selectedDays = daysOption)}
            class={selectedDays === daysOption
              ? "rounded-lg bg-brand-600 px-2.5 py-1 text-xs font-semibold text-white"
              : "rounded-lg bg-surface-100 px-2.5 py-1 text-xs font-medium text-surface-700 hover:bg-surface-200"}
          >
            {t("dashboard.analytics.daysOption", { days: String(daysOption) })}
          </button>
        {/each}
      </div>
    {:else}
      <StatusPill tone="warning" label={t("dashboard.analytics.capabilityWaiting")} />
    {/if}
  {/snippet}

  {#if !available}
    <FeedbackNotice
      tone="info"
      message={t("dashboard.analytics.unavailableNotice", {
        reason: analyticsCapability?.reason_code || "not_advertised_by_upstream",
      })}
    />
  {:else if error}
    <FeedbackNotice message={error} tone="danger" priority="blocking">
      {#snippet action()}
        <button
          type="button"
          onclick={() => loadAnalytics(selectedDays)}
          class="rounded-lg border border-red-300 px-3 py-1.5 text-xs font-medium text-red-800 hover:bg-red-100"
        >
          {t("Refresh")}
        </button>
      {/snippet}
    </FeedbackNotice>
  {:else if loading && !analytics}
    <div class="grid gap-3 md:grid-cols-4" aria-busy="true">
      {#each [1, 2, 3, 4] as skeleton (skeleton)}
        <div class="h-20 animate-pulse rounded-lg bg-surface-100"></div>
      {/each}
    </div>
  {:else if analytics}
    <div class="space-y-4">
      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricBlock label="DAU" value={analytics.dau} />
        <MetricBlock label="WAU" value={analytics.wau} />
        <MetricBlock label="MAU" value={analytics.mau} />
        <MetricBlock
          label={t("dashboard.analytics.mfaAdoption")}
          value={`${mfaPercent}%`}
          detail={`${analytics.mfa_enrolled_users} / ${analytics.total_users}`}
        />
      </div>

      <!-- Circular progress rings for DAU/MAU stickiness and MFA adoption -->
      <div class="grid gap-3 sm:grid-cols-2">
        <div class="flex items-center gap-4 rounded-lg border border-surface-200 bg-white p-4">
          <svg viewBox="0 0 100 100" class="h-20 w-20 shrink-0" role="img" aria-label={t("dashboard.analytics.stickiness")}>
            <circle
              cx="50"
              cy="50"
              r={RING_RADIUS}
              fill="none"
              stroke="var(--muted)"
              stroke-width="9"
            />
            <circle
              cx="50"
              cy="50"
              r={RING_RADIUS}
              fill="none"
              stroke="var(--primary)"
              stroke-width="9"
              stroke-linecap="round"
              stroke-dasharray={RING_CIRCUMFERENCE}
              stroke-dashoffset={stickinessDashOffset}
              transform="rotate(-90 50 50)"
              class="transition-[stroke-dashoffset] duration-500"
            />
            <text
              x="50"
              y="54"
              text-anchor="middle"
              class="fill-surface-900 text-[18px] font-semibold"
              style="fill: var(--foreground);"
            >
              {stickinessPercent}%
            </text>
          </svg>
          <div class="min-w-0">
            <p class="text-sm font-semibold text-surface-900">
              {t("dashboard.analytics.stickiness")}
            </p>
            <p class="mt-1 text-xs text-surface-500">
              {t("dashboard.analytics.stickinessHint", {
                dau: formatNumber(analytics.dau),
                mau: formatNumber(analytics.mau),
              })}
            </p>
          </div>
        </div>

        <div class="flex items-center gap-4 rounded-lg border border-surface-200 bg-white p-4">
          <svg viewBox="0 0 100 100" class="h-20 w-20 shrink-0" role="img" aria-label={t("dashboard.analytics.mfaAdoption")}>
            <circle
              cx="50"
              cy="50"
              r={RING_RADIUS}
              fill="none"
              stroke="var(--muted)"
              stroke-width="9"
            />
            <circle
              cx="50"
              cy="50"
              r={RING_RADIUS}
              fill="none"
              stroke="var(--success)"
              stroke-width="9"
              stroke-linecap="round"
              stroke-dasharray={RING_CIRCUMFERENCE}
              stroke-dashoffset={mfaDashOffset}
              transform="rotate(-90 50 50)"
              class="transition-[stroke-dashoffset] duration-500"
            />
            <text
              x="50"
              y="54"
              text-anchor="middle"
              class="text-[18px] font-semibold"
              style="fill: var(--foreground);"
            >
              {mfaPercent}%
            </text>
          </svg>
          <div class="min-w-0">
            <p class="text-sm font-semibold text-surface-900">
              {t("dashboard.analytics.mfaAdoption")}
            </p>
            <p class="mt-1 text-xs text-surface-500">
              {t("dashboard.analytics.mfaRingHint", {
                enrolled: formatNumber(analytics.mfa_enrolled_users),
                total: formatNumber(analytics.total_users),
              })}
            </p>
          </div>
        </div>
      </div>

      {#if seriesPoints.length > 0}
        <!-- Multi-series area and column trend chart derived from analytics.series -->
        <div class="rounded-lg border border-surface-200 bg-surface-50/60 p-4">
          <div class="mb-3 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <p class="text-xs font-semibold uppercase tracking-wide text-surface-500">
                {t("dashboard.analytics.seriesTitle", { days: String(analytics.window_days) })}
              </p>
              <p class="mt-1 text-xs text-surface-400">
                {t("dashboard.analytics.inspectHint")}
              </p>
            </div>
            <div
              role="group"
              aria-label={t("dashboard.analytics.filterLabel")}
              class="flex flex-wrap items-center gap-1.5"
            >
              {#each SERIES_META as meta (meta.key)}
                {@const active = enabledSeries[meta.key]}
                <button
                  type="button"
                  aria-pressed={active}
                  onclick={() => toggleSeries(meta.key)}
                  class={[
                    "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600",
                    active
                      ? "border-surface-300 bg-white text-surface-800 shadow-2xs"
                      : "border-transparent bg-surface-100 text-surface-400",
                  ].join(" ")}
                >
                  <span
                    class="inline-block h-2 w-2 rounded-full"
                    style={`background: var(${meta.cssVar})`}
                    aria-hidden="true"
                  ></span>
                  {t(meta.labelKey)}
                </button>
              {/each}
            </div>
          </div>

          <div class="mb-3 grid gap-2 sm:grid-cols-3">
            <div class="rounded-lg border border-surface-200 bg-white px-3 py-2">
              <p class="text-[11px] font-medium text-surface-500">
                {t("dashboard.analytics.periodTotal", { label: t("dashboard.analytics.series.signIns") })}
              </p>
              <p class="mt-0.5 text-base font-semibold text-surface-900">
                {formatNumber(periodSummary.signInsTotal)}
              </p>
            </div>
            <div class="rounded-lg border border-surface-200 bg-white px-3 py-2">
              <p class="text-[11px] font-medium text-surface-500">
                {t("dashboard.analytics.periodTotal", { label: t("dashboard.analytics.series.signUps") })}
              </p>
              <p class="mt-0.5 text-base font-semibold text-surface-900">
                {formatNumber(periodSummary.signUpsTotal)}
              </p>
            </div>
            <div class="rounded-lg border border-surface-200 bg-white px-3 py-2">
              <p class="text-[11px] font-medium text-surface-500">
                {t("dashboard.analytics.peakDay", { label: t("dashboard.analytics.series.activeUsers") })}
              </p>
              <p class="mt-0.5 text-base font-semibold text-surface-900">
                {formatNumber(periodSummary.peakActiveUsers)}
                <span class="ml-1 text-xs font-normal text-surface-500">
                  {periodSummary.peakActiveDate.slice(5)}
                </span>
              </p>
            </div>
          </div>

          {#if inspectedPoint}
            <div class="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-surface-200 bg-white px-3 py-2 text-xs">
              <span class="font-semibold text-surface-800">
                {t("dashboard.analytics.axisDate")}: {inspectedPoint.date}
              </span>
              {#each SERIES_META as meta (meta.key)}
                <span class="inline-flex items-center gap-1.5 text-surface-600">
                  <span
                    class="inline-block h-2 w-2 rounded-full"
                    style={`background: var(${meta.cssVar})`}
                    aria-hidden="true"
                  ></span>
                  {t(meta.labelKey)}:
                  <strong class="font-semibold text-surface-900">
                    {formatNumber(inspectedPoint.values[meta.key])}
                  </strong>
                </span>
              {/each}
            </div>
          {/if}

          <svg
            viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`}
            class="h-auto w-full overflow-visible rounded-md bg-white"
            role="img"
            aria-label={t("dashboard.analytics.chartLabel")}
          >
            <defs>
              <linearGradient id="analytics-active-gradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stop-color="var(--primary)" stop-opacity="0.28" />
                <stop offset="100%" stop-color="var(--primary)" stop-opacity="0.02" />
              </linearGradient>
            </defs>

            <!-- Dashed horizontal gridlines with derived scale labels -->
            {#each GRID_FRACTIONS as fraction (fraction)}
              {@const gridY = CHART_PADDING.top + chartMetrics.plotHeight * (1 - fraction)}
              <line
                x1={CHART_PADDING.left}
                y1={gridY}
                x2={CHART_WIDTH - CHART_PADDING.right}
                y2={gridY}
                stroke="var(--border)"
                stroke-width="1"
                stroke-dasharray={fraction === 0 ? "0" : "3 4"}
              />
              <text
                x={CHART_PADDING.left - 8}
                y={gridY + 3}
                text-anchor="end"
                class="text-[10px]"
                style="fill: var(--muted-foreground);"
              >
                {formatNumber(chartMetrics.rawMax * fraction, true)}
              </text>
            {/each}

            <!-- Column series for sign-ins and sign-ups -->
            {#each chartMetrics.points as point (point.date)}
              {#if enabledSeries.sign_ins}
                {@const barHeight = Math.max(0, chartMetrics.bottom - point.ys.sign_ins)}
                <rect
                  x={point.x - chartMetrics.barWidth - 0.75}
                  y={point.ys.sign_ins}
                  width={chartMetrics.barWidth}
                  height={barHeight}
                  rx="1.5"
                  fill="var(--success)"
                  fill-opacity="0.6"
                  pointer-events="none"
                />
              {/if}
              {#if enabledSeries.sign_ups}
                {@const barHeight = Math.max(0, chartMetrics.bottom - point.ys.sign_ups)}
                <rect
                  x={point.x + 0.75}
                  y={point.ys.sign_ups}
                  width={chartMetrics.barWidth}
                  height={barHeight}
                  rx="1.5"
                  fill="var(--warning)"
                  fill-opacity="0.65"
                  pointer-events="none"
                />
              {/if}
            {/each}

            <!-- Area and line series for active users -->
            {#if enabledSeries.active_users}
              {#if activeUsersAreaPath}
                <path d={activeUsersAreaPath} fill="url(#analytics-active-gradient)" pointer-events="none" />
              {/if}
              {#if activeUsersLinePath}
                <path
                  d={activeUsersLinePath}
                  fill="none"
                  stroke="var(--primary)"
                  stroke-width="2.25"
                  stroke-linejoin="round"
                  stroke-linecap="round"
                  pointer-events="none"
                />
              {/if}
              {#each chartMetrics.points as point (point.date)}
                <circle
                  cx={point.x}
                  cy={point.ys.active_users}
                  r={hoveredIndex === point.index ? 4.5 : 2.5}
                  fill="var(--card)"
                  stroke="var(--primary)"
                  stroke-width="2"
                  pointer-events="none"
                />
              {/each}
            {/if}

            <!-- Vertical inspection guide for the hovered or focused day -->
            {#if hoveredPoint}
              <line
                x1={hoveredPoint.x}
                y1={CHART_PADDING.top}
                x2={hoveredPoint.x}
                y2={chartMetrics.bottom}
                stroke="var(--muted-foreground)"
                stroke-width="1"
                stroke-dasharray="3 3"
                pointer-events="none"
              />
            {/if}

            <!-- X-axis date labels -->
            {#each chartMetrics.points as point (point.date)}
              {#if chartMetrics.labelIndices.has(point.index)}
                <text
                  x={point.x}
                  y={CHART_HEIGHT - 8}
                  text-anchor="middle"
                  class="text-[10px]"
                  style="fill: var(--muted-foreground);"
                  pointer-events="none"
                >
                  {point.date.slice(5)}
                </text>
              {/if}
            {/each}

            <!-- Invisible interactive hit targets for pointer and keyboard inspection -->
            {#each chartMetrics.points as point (point.date)}
              <rect
                x={Math.max(CHART_PADDING.left, point.x - chartMetrics.slotWidth / 2)}
                y={CHART_PADDING.top}
                width={chartMetrics.slotWidth}
                height={chartMetrics.plotHeight}
                fill="transparent"
                role="button"
                tabindex="0"
                aria-label={`${point.date}: ${formatNumber(point.values.active_users)} ${t("dashboard.analytics.series.activeUsers")}, ${formatNumber(point.values.sign_ins)} ${t("dashboard.analytics.series.signIns")}, ${formatNumber(point.values.sign_ups)} ${t("dashboard.analytics.series.signUps")}`}
                onpointerenter={() => (hoveredIndex = point.index)}
                onpointerleave={() => {
                  if (hoveredIndex === point.index) hoveredIndex = null;
                }}
                onfocus={() => (hoveredIndex = point.index)}
                onblur={() => {
                  if (hoveredIndex === point.index) hoveredIndex = null;
                }}
                onclick={() => (hoveredIndex = point.index)}
                onkeydown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    hoveredIndex = point.index;
                  }
                }}
              />
            {/each}
          </svg>
        </div>
      {:else}
        <div class="rounded-lg border border-dashed border-surface-200 bg-surface-50/60 px-4 py-8 text-center text-sm text-surface-500">
          {t("dashboard.analytics.emptySeries")}
        </div>
      {/if}
    </div>
  {/if}
</DataPanel>
