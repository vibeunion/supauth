<script lang="ts">
  import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
  import { base } from '#lib/sveltekit-paths.js';
  import { page } from '$app/state';
  import { onMount, tick, type Snippet } from 'svelte';
  import { getAuthProvider, type Identity } from '@svadmin/core';
  import { useAccess } from '@svadmin/core/access';
  import Breadcrumbs from '@svadmin/ui/components/Breadcrumbs.svelte';
  import NotificationHost from '@svadmin/ui/components/NotificationHost.svelte';
  import StatusPill from '@svadmin/ui/components/content/StatusPill.svelte';
  import { Button } from '@svadmin/ui/components/ui/button/index.js';
  import { createNotificationController, provideNotificationController } from '@svadmin/ui';
  import { t } from '#lib/i18n.js';
  import { createAdminLogoutController } from '#lib/admin-logout.js';
  import { brand, loadBrand } from '#lib/brand.svelte.js';
  import { localeState, syncInitialLocale, toggleConsoleLocale } from '#lib/locale.svelte.js';
  import {
    CONSOLE_PERSPECTIVES,
    perspectiveCollapsedNavSections,
    type ConsolePerspective,
  } from '#lib/console-perspective.js';
  import {
    initConsolePerspective,
    perspectiveState,
    setConsolePerspective,
  } from '#lib/perspective.svelte.js';
  import {
    cancelConfirmDialog,
    confirmDialogState,
    registerConfirmDialogHost,
    resolveConfirmDialog,
  } from '#lib/confirm-dialog.svelte.js';
  import {
    buildConsoleCommandActions,
    buildConsoleQuickJumpItems,
    filterAuthorizedConsoleActions,
    isConsoleActionAuthorized,
    isNavigationEntryActive,
    navigationSections,
    resolveConsoleBreadcrumbs,
    resolveConsolePath,
  } from '#lib/navigation.js';
  import type { KeyboardShortcutEntry } from '@svadmin/ui/components/KeyboardShortcutsModal.svelte';
  import QuickJumpPalette from '#lib/components/QuickJumpPalette.svelte';
  import { searchConsoleEntities } from '#lib/quick-jump-search.js';
  import { initializeAdminAuthProvider, supaoauthAuthProvider } from '#lib/providers/auth.js';
  import type { AdminAccessMap } from '#lib/providers/svadmin.js';

  const NAV_COLLAPSED_STORAGE_KEY = 'supaoauth.admin.nav-collapsed.v1';

  let {
    children,
    accessMap = null,
  }: { children: Snippet; accessMap?: AdminAccessMap | null } = $props();
  const syncedAccess = useAccess();
  let loggingOut = $state(false);
  let logoutError = $state('');
  let mobileNavigationOpen = $state(false);
  let quickJumpOpen = $state(false);
  let shortcutsOpen = $state(false);
  let collapsedSections = $state<Record<string, boolean>>({});
  let currentIdentity = $state<Identity | null>(null);
  let identityRoles = $state<string[]>([]);
  let hasStoredCollapsedSections = false;
  let mobileNavigationTrigger = $state<HTMLButtonElement>();
  let mobileNavigationCloseButton = $state<HTMLButtonElement>();
  let restoreFocusAfterNavigation = false;

  // 启动时拉取系统品牌名（sign-in-experience.page_title）
  loadBrand();
  provideNotificationController(createNotificationController());

  const breadcrumbs = $derived.by(() => {
    void localeState.current;
    return resolveConsoleBreadcrumbs(page.url.pathname, base, t);
  });
  const quickJumpActions = $derived.by(() => {
    void localeState.current;
    const effectiveAccess = accessMap === null ? null : syncedAccess;
    return [
      ...buildConsoleQuickJumpItems(base, t),
      ...filterAuthorizedConsoleActions(buildConsoleCommandActions(base, t), effectiveAccess),
    ];
  });
  const consoleShortcuts = $derived.by<KeyboardShortcutEntry[]>(() => {
    void localeState.current;
    return [
      {
        id: 'quick-jump',
        category: t('shortcuts.category.navigation'),
        label: t('shortcuts.quickJump'),
        description: t('shortcuts.quickJumpDesc'),
        keys: ['⌘', 'K'],
        action: () => {
          shortcutsOpen = false;
          quickJumpOpen = true;
        },
      },
      {
        id: 'focus-search',
        category: t('shortcuts.category.navigation'),
        label: t('shortcuts.focusSearch'),
        description: t('shortcuts.focusSearchDesc'),
        keys: ['/'],
      },
      {
        id: 'save-form',
        category: t('shortcuts.category.actions'),
        label: t('shortcuts.saveForm'),
        description: t('shortcuts.saveFormDesc'),
        keys: ['⌘', 'S'],
      },
      {
        id: 'menu-navigation',
        category: t('shortcuts.category.actions'),
        label: t('shortcuts.menuNavigation'),
        description: t('shortcuts.menuNavigationDesc'),
        keys: ['↑', '↓'],
      },
      {
        id: 'close-overlay',
        category: t('shortcuts.category.actions'),
        label: t('shortcuts.closeOverlay'),
        description: t('shortcuts.closeOverlayDesc'),
        keys: ['Esc'],
      },
      {
        id: 'open-shortcuts',
        category: t('shortcuts.category.navigation'),
        label: t('shortcuts.openHelp'),
        description: t('shortcuts.openHelpDesc'),
        keys: ['?'],
      },
    ];
  });

  const logoutController = createAdminLogoutController({
    initializeProvider: initializeAdminAuthProvider,
    logout: () => supaoauthAuthProvider.logout({}),
    browserOrigin: () => window.location.origin,
    navigate: (url) => window.location.assign(url),
    failureMessage: () => t('auth.logoutFailed'),
    unsafeRedirectMessage: () => t('auth.logoutUnsafeRedirect'),
    onStateChange: (state) => {
      loggingOut = state.pending;
      logoutError = state.error;
    },
  });

  function handleLogout() {
    return logoutController.run();
  }

  function loadCollapsedSections() {
    try {
      const raw = window.localStorage.getItem(NAV_COLLAPSED_STORAGE_KEY);
      if (!raw) {
        hasStoredCollapsedSections = false;
        return;
      }
      const parsed: unknown = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const next: Record<string, boolean> = {};
        for (const [key, value] of Object.entries(parsed)) {
          if (typeof value === 'boolean') next[key] = value;
        }
        collapsedSections = next;
        hasStoredCollapsedSections = true;
      }
    } catch {
      // Ignore storage read errors.
    }
  }

  function persistCollapsedSections(next: Record<string, boolean>) {
    try {
      window.localStorage.setItem(NAV_COLLAPSED_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage write errors.
    }
  }

  function sectionHasActiveEntry(section: (typeof navigationSections)[number]) {
    return section.entries.some((entry) =>
      isNavigationEntryActive(page.url.pathname, base, entry.path),
    );
  }

  function isSectionCollapsed(section: (typeof navigationSections)[number]) {
    if (sectionHasActiveEntry(section)) return false;
    return collapsedSections[section.labelKey] === true;
  }

  function toggleSection(labelKey: string) {
    const next = {
      ...collapsedSections,
      [labelKey]: !(collapsedSections[labelKey] === true),
    };
    collapsedSections = next;
    persistCollapsedSections(next);
  }

  function selectGlobalPerspective(next: ConsolePerspective) {
    setConsolePerspective(next, true);
    const defaults = perspectiveCollapsedNavSections(next);
    collapsedSections = defaults;
    hasStoredCollapsedSections = true;
    persistCollapsedSections(defaults);
  }

  async function loadCurrentIdentity() {
    let identityPermissions: string[] = [];
    try {
      const authProvider = getAuthProvider({ optional: true }) ?? supaoauthAuthProvider;
      const [identityResult, permissionResult] = await Promise.allSettled([
        authProvider.getIdentity?.(),
        authProvider.getPermissions?.(),
      ]);
      if (identityResult.status === 'fulfilled' && identityResult.value) {
        currentIdentity = identityResult.value;
      }
      if (
        permissionResult.status === 'fulfilled' &&
        permissionResult.value &&
        typeof permissionResult.value === 'object'
      ) {
        if (
          'roles' in permissionResult.value &&
          Array.isArray(permissionResult.value.roles)
        ) {
          identityRoles = permissionResult.value.roles.filter(
            (role): role is string => typeof role === 'string' && role.length > 0,
          );
        }
        if (
          'permissions' in permissionResult.value &&
          Array.isArray(permissionResult.value.permissions)
        ) {
          identityPermissions = permissionResult.value.permissions.filter(
            (perm): perm is string => typeof perm === 'string' && perm.length > 0,
          );
        }
      }
    } catch {
      // Graceful fallback when identity probe fails.
    } finally {
      const resolved = initConsolePerspective(identityRoles, identityPermissions);
      if (!hasStoredCollapsedSections) {
        collapsedSections = perspectiveCollapsedNavSections(resolved);
      }
    }
  }

  function handleQuickJumpExecute(actionId: string) {
    quickJumpOpen = false;
    if (!isConsoleActionAuthorized(actionId, accessMap === null ? null : syncedAccess)) {
      return;
    }
    if (actionId === 'action:new-application') {
      void goto(resolveConsolePath('/applications?create=1', base));
      return;
    }
    if (actionId === 'action:new-user') {
      void goto(resolveConsolePath('/users?create=1', base));
      return;
    }
    if (actionId === 'action:new-role') {
      void goto(resolveConsolePath('/roles?create=1', base));
      return;
    }
    if (actionId === 'action:toggle-locale') {
      void toggleConsoleLocale();
      return;
    }
    if (actionId === 'action:shortcuts') {
      shortcutsOpen = true;
      return;
    }
    void goto(resolveConsolePath(actionId, base));
  }

  async function openMobileNavigation() {
    mobileNavigationOpen = true;
    await tick();
    mobileNavigationCloseButton?.focus();
  }

  async function closeMobileNavigation() {
    if (!mobileNavigationOpen) return;
    mobileNavigationOpen = false;
    await tick();
    mobileNavigationTrigger?.focus();
  }

  function mobileNavigationFocusTargets() {
    const navigation = document.getElementById('mobile-admin-navigation');
    if (!navigation) return [];
    return Array.from(navigation.querySelectorAll('a[href], button:not([disabled])'))
      .filter((target) => target instanceof HTMLElement);
  }

  function isEditableTarget(target: EventTarget | null) {
    if (!(target instanceof HTMLElement)) return false;
    if (target.isContentEditable) return true;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
  }

  function focusMainSearchInput() {
    const main = document.getElementById('admin-main-content');
    if (!main) return;
    const candidates = Array.from(
      main.querySelectorAll('input[type="search"], input[placeholder]'),
    );
    for (const candidate of candidates) {
      if (
        candidate instanceof HTMLInputElement &&
        !candidate.disabled &&
        candidate.offsetParent !== null
      ) {
        candidate.focus();
        candidate.select();
        return;
      }
    }
  }

  function handleWindowKeydown(event: KeyboardEvent) {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      quickJumpOpen = !quickJumpOpen;
      return;
    }

    if (
      event.key === '/' &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !quickJumpOpen &&
      !shortcutsOpen &&
      !confirmDialogState.open &&
      !mobileNavigationOpen &&
      !isEditableTarget(event.target)
    ) {
      event.preventDefault();
      focusMainSearchInput();
      return;
    }

    if (
      event.key === '?' &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !quickJumpOpen &&
      !confirmDialogState.open &&
      !mobileNavigationOpen &&
      !isEditableTarget(event.target)
    ) {
      event.preventDefault();
      shortcutsOpen = !shortcutsOpen;
      return;
    }

    if (!mobileNavigationOpen) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      void closeMobileNavigation();
      return;
    }
    if (event.key !== 'Tab') return;
    const focusTargets = mobileNavigationFocusTargets();
    const firstTarget = focusTargets[0];
    const lastTarget = focusTargets.at(-1);
    if (!firstTarget || !lastTarget) return;
    if (!(document.activeElement instanceof HTMLElement) || !focusTargets.includes(document.activeElement)) {
      event.preventDefault();
      (event.shiftKey ? lastTarget : firstTarget).focus();
      return;
    }
    if (event.shiftKey && document.activeElement === firstTarget) {
      event.preventDefault();
      lastTarget.focus();
    } else if (!event.shiftKey && document.activeElement === lastTarget) {
      event.preventDefault();
      firstTarget.focus();
    }
  }

  async function closeMobileNavigationForDesktop() {
    if (!mobileNavigationOpen) return;
    mobileNavigationOpen = false;
    restoreFocusAfterNavigation = false;
    await tick();
    document.getElementById('admin-main-content')?.focus();
  }

  beforeNavigate(() => {
    if (!mobileNavigationOpen) return;
    mobileNavigationOpen = false;
    restoreFocusAfterNavigation = true;
  });

  afterNavigate(async () => {
    if (!restoreFocusAfterNavigation) return;
    restoreFocusAfterNavigation = false;
    await tick();
    mobileNavigationTrigger?.focus();
  });

  onMount(() => {
    syncInitialLocale();
    registerConfirmDialogHost(true);
    loadCollapsedSections();
    void loadCurrentIdentity();
    const desktopQuery = window.matchMedia('(min-width: 768px)');
    const handleBreakpointChange = (event: MediaQueryListEvent) => {
      if (event.matches) void closeMobileNavigationForDesktop();
    };
    desktopQuery.addEventListener('change', handleBreakpointChange);
    return () => {
      registerConfirmDialogHost(false);
      desktopQuery.removeEventListener('change', handleBreakpointChange);
    };
  });
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#key localeState.current}

{#snippet navigationPanel(sectionIdPrefix: string)}
  <div class="flex h-[70px] shrink-0 flex-col justify-center border-b border-surface-100 px-6">
    <div class="flex items-center gap-2">
      <span aria-hidden="true" class="select-none text-xl font-bold leading-none text-brand-600">✦</span>
      <h1 class="text-lg font-bold leading-none tracking-tight text-surface-900">{brand.systemName}</h1>
    </div>
    <p class="mt-1.5 pl-4 text-[11px] font-semibold uppercase tracking-wider text-surface-400">
      {t('layout.subtitle')}
    </p>
  </div>

  {#if sectionIdPrefix === 'mobile-navigation'}
    <div class="border-b border-surface-100 px-3 py-2.5">
      <div
        role="group"
        data-mobile-perspective
        aria-label={t('layout.perspective.label')}
        class="grid grid-cols-3 gap-1 rounded-lg border border-surface-200 bg-white p-0.5 shadow-2xs"
      >
        {#each CONSOLE_PERSPECTIVES as item (item.id)}
          <button
            type="button"
            data-mobile-perspective-option={item.id}
            aria-pressed={perspectiveState.current === item.id}
            onclick={() => selectGlobalPerspective(item.id)}
            class={[
              'truncate rounded-md px-1.5 py-1 text-[11px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
              perspectiveState.current === item.id
                ? 'bg-brand-600 text-white'
                : 'text-surface-600 hover:bg-surface-50 hover:text-surface-900',
            ].join(' ')}
          >
            {t(item.labelKey)}
          </button>
        {/each}
      </div>
    </div>
  {/if}

  <div class="flex-1 space-y-4 overflow-y-auto px-3 py-4">
    {#each navigationSections as navigationSection (navigationSection.labelKey)}
      {@const sectionLabelId = `${sectionIdPrefix}-${navigationSection.labelKey}`}
      {@const collapsed = isSectionCollapsed(navigationSection)}
      <section aria-labelledby={sectionLabelId}>
        <button
          id={sectionLabelId}
          type="button"
          aria-expanded={!collapsed}
          aria-label={t('layout.toggleSection', { section: t(navigationSection.labelKey) })}
          onclick={() => toggleSection(navigationSection.labelKey)}
          class="flex w-full items-center justify-between rounded-md px-3 pb-1.5 pt-1 text-[10px] font-bold uppercase tracking-[0.16em] text-surface-400 transition-colors hover:text-surface-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
        >
          <span>{t(navigationSection.labelKey)}</span>
          <span aria-hidden="true" class="text-[11px] font-normal text-surface-400">
            {collapsed ? '+' : '−'}
          </span>
        </button>
        {#if !collapsed}
          <div class="space-y-1">
            {#each navigationSection.entries as navigationEntry (navigationEntry.path)}
              {@const isActive = isNavigationEntryActive(page.url.pathname, base, navigationEntry.path)}
              <a
                href={resolveConsolePath(navigationEntry.path, base)}
                aria-current={isActive ? 'page' : undefined}
                class={[
                  'group flex items-center gap-3 rounded-lg px-3 py-2 text-[14px] font-medium transition-colors duration-150',
                  isActive
                    ? 'bg-brand-50 font-semibold text-brand-700 shadow-sm ring-1 ring-brand-100'
                    : 'text-surface-600 hover:bg-surface-100/70 hover:text-surface-900',
                ].join(' ')}
              >
                <span
                  aria-hidden="true"
                  class={[
                    'text-[16px] transition-colors duration-150',
                    isActive ? 'text-brand-700' : 'text-surface-400 group-hover:text-surface-600',
                  ].join(' ')}
                >
                  {navigationEntry.icon}
                </span>
                {t(navigationEntry.labelKey)}
              </a>
            {/each}
          </div>
        {/if}
      </section>
    {/each}
  </div>

  <div class="border-t border-surface-100 px-4 py-3.5">
    {#if currentIdentity}
      <div class="mb-2.5 rounded-lg border border-surface-200/80 bg-white px-3 py-2">
        <div class="flex items-center justify-between gap-2">
          <span class="truncate text-xs font-semibold text-surface-800" title={currentIdentity.email || currentIdentity.name}>
            {currentIdentity.name || currentIdentity.email || t('layout.signedInAs')}
          </span>
          {#if identityRoles[0]}
            <StatusPill tone="info" label={identityRoles[0]} class="shrink-0 text-[10px]" />
          {/if}
        </div>
        {#if currentIdentity.email && currentIdentity.email !== currentIdentity.name}
          <p class="mt-0.5 truncate text-[11px] text-surface-500" title={currentIdentity.email}>
            {currentIdentity.email}
          </p>
        {/if}
      </div>
    {:else}
      <p class="px-2 text-xs font-medium text-surface-400">{brand.systemName}</p>
    {/if}
    <Button
      type="button"
      onclick={handleLogout}
      disabled={loggingOut}
      aria-busy={loggingOut}
      variant="outline"
      class="mt-1 flex w-full items-center justify-center gap-2 rounded-lg border border-surface-200 bg-white px-3 py-2 text-sm font-semibold text-surface-600 shadow-xs transition-colors hover:border-surface-300 hover:bg-surface-50 hover:text-surface-900 disabled:cursor-not-allowed disabled:opacity-60"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" class="h-4 w-4">
        <path stroke-linecap="round" stroke-linejoin="round" d="M10 7V5.75A1.75 1.75 0 0 1 11.75 4h6.5A1.75 1.75 0 0 1 20 5.75v12.5A1.75 1.75 0 0 1 18.25 20h-6.5A1.75 1.75 0 0 1 10 18.25V17M14 12H3m0 0 3.5-3.5M3 12l3.5 3.5" />
      </svg>
      {loggingOut ? t('auth.loggingOut') : t('auth.logout')}
    </Button>
    {#if logoutError}
      <p class="mt-2 px-2 text-xs leading-5 text-red-600" role="alert">{logoutError}</p>
    {/if}
  </div>
{/snippet}

<div class="flex h-screen bg-surface-50 font-sans">
  <div
    class="flex min-w-0 flex-1"
    aria-hidden={mobileNavigationOpen ? 'true' : undefined}
    inert={mobileNavigationOpen}
  >
    <a
      href="#admin-main-content"
      class="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[70] focus:rounded-lg focus:bg-white focus:px-4 focus:py-3 focus:text-sm focus:font-semibold focus:text-brand-700 focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-brand-600"
    >
      {t('layout.skipToContent')}
    </a>

    <header class="fixed inset-x-0 top-0 z-30 flex h-[70px] items-center justify-between border-b border-surface-100 bg-white px-4 md:hidden">
      <div class="flex min-w-0 items-center gap-2">
        <span aria-hidden="true" class="text-xl font-bold leading-none text-brand-600">✦</span>
        <span class="truncate text-base font-bold text-surface-900">{brand.systemName}</span>
      </div>
      <div class="flex items-center gap-1">
        <button
          type="button"
          data-mobile-quick-jump-trigger
          aria-label={t('layout.quickJump')}
          onclick={() => (quickJumpOpen = true)}
          class="inline-flex h-10 items-center gap-1 rounded-lg border border-surface-200 px-2.5 text-xs font-medium text-surface-600 hover:bg-surface-50"
        >
          ⌘K
        </button>
        <button
          bind:this={mobileNavigationTrigger}
          type="button"
          aria-label={t('layout.openNavigation')}
          aria-expanded={mobileNavigationOpen}
          aria-controls="mobile-admin-navigation"
          onclick={openMobileNavigation}
          class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-surface-700 transition-colors hover:bg-surface-100 focus:outline-none focus:ring-2 focus:ring-brand-600"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="h-6 w-6">
            <path stroke-linecap="round" d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
      </div>
    </header>

    <nav
      aria-label={t('common.sectionNavigation')}
      class="hidden w-[252px] shrink-0 flex-col border-r border-surface-100 bg-surface-50 md:flex"
    >
      {@render navigationPanel('desktop-navigation')}
    </nav>

    <main id="admin-main-content" tabindex="-1" class="min-w-0 flex-1 overflow-auto bg-surface-50 pt-[70px] md:pt-0">
      <div class="mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8 lg:py-6">
        <div class="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-surface-200/80 pb-3">
          <Breadcrumbs items={breadcrumbs} class="mb-0" />
          <div class="flex items-center gap-2">
            <div
              role="group"
              data-global-perspective
              aria-label={t('layout.perspective.label')}
              class="hidden rounded-lg border border-surface-200 bg-white p-0.5 shadow-2xs sm:inline-flex"
            >
              {#each CONSOLE_PERSPECTIVES as item (item.id)}
                <button
                  type="button"
                  data-global-perspective-option={item.id}
                  aria-pressed={perspectiveState.current === item.id}
                  onclick={() => selectGlobalPerspective(item.id)}
                  class={[
                    'rounded-md px-2 py-1 text-[11px] font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600',
                    perspectiveState.current === item.id
                      ? 'bg-brand-600 text-white'
                      : 'text-surface-600 hover:bg-surface-50 hover:text-surface-900',
                  ].join(' ')}
                >
                  {t(item.labelKey)}
                </button>
              {/each}
            </div>
            <button
              type="button"
              data-locale-toggle
              aria-label={t('layout.action.toggleLocale')}
              onclick={() => void toggleConsoleLocale()}
              class="inline-flex items-center rounded-lg border border-surface-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-surface-600 shadow-2xs transition-colors hover:border-surface-300 hover:text-surface-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              {localeState.current === 'zh-CN' ? 'EN' : '中文'}
            </button>
            <button
              type="button"
              data-quick-jump-trigger
              onclick={() => (quickJumpOpen = true)}
              class="hidden md:inline-flex items-center gap-2 rounded-lg border border-surface-200 bg-white px-3 py-1.5 text-xs font-medium text-surface-600 shadow-2xs transition-colors hover:border-surface-300 hover:text-surface-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
            >
              <span>{t('layout.quickJump')}</span>
              <kbd class="rounded border border-surface-200 bg-surface-50 px-1.5 py-0.5 font-mono text-[10px] text-surface-500">⌘K</kbd>
            </button>
          </div>
        </div>
        {@render children()}
      </div>
    </main>
  </div>

  {#if mobileNavigationOpen}
    <button
      type="button"
      tabindex="-1"
      aria-hidden="true"
      onclick={closeMobileNavigation}
      class="fixed inset-0 z-40 bg-surface-900/45 md:hidden"
    ></button>
    <div
      id="mobile-admin-navigation"
      role="dialog"
      aria-modal="true"
      aria-label={t('layout.mobileNavigation')}
      class="fixed inset-y-0 left-0 z-50 flex w-[252px] max-w-[calc(100vw-3rem)] flex-col bg-surface-50 shadow-xl md:hidden"
    >
      <button
        bind:this={mobileNavigationCloseButton}
        type="button"
        aria-label={t('layout.closeNavigation')}
        onclick={closeMobileNavigation}
        class="absolute right-2 top-2 inline-flex h-11 w-11 items-center justify-center rounded-lg text-surface-500 transition-colors hover:bg-surface-100 hover:text-surface-800 focus:outline-none focus:ring-2 focus:ring-brand-600"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="h-6 w-6">
          <path stroke-linecap="round" d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
      <nav aria-label={t('common.sectionNavigation')} class="flex min-h-0 flex-1 flex-col">
        {@render navigationPanel('mobile-navigation')}
      </nav>
    </div>
  {/if}
</div>

{#if quickJumpOpen}
  <QuickJumpPalette
    bind:open={quickJumpOpen}
    items={quickJumpActions}
    placeholder={t('layout.quickJumpPlaceholder')}
    label={t('layout.quickJump')}
    onExecuteAction={handleQuickJumpExecute}
    onSearch={(query, signal) => searchConsoleEntities(query, t, signal)}
  />
{/if}

{#if shortcutsOpen}
  {#await import('@svadmin/ui/components/KeyboardShortcutsModal.svelte') then shortcutsModule}
    {@const KeyboardShortcutsModal = shortcutsModule.default}
    <KeyboardShortcutsModal
      bind:open={shortcutsOpen}
      shortcuts={consoleShortcuts}
      includeBuiltins={false}
      includeRegistered={false}
      enableGlobalTrigger={false}
      title={t('shortcuts.title')}
      subtitle={t('shortcuts.subtitle')}
    />
  {/await}
{/if}

{#if confirmDialogState.open}
  {#await import('@svadmin/ui/components/ConfirmDialog.svelte') then confirmDialogModule}
    {@const ConfirmDialog = confirmDialogModule.default}
    <ConfirmDialog
      open={confirmDialogState.open}
      title={confirmDialogState.title}
      message={confirmDialogState.message}
      confirmText={confirmDialogState.confirmText}
      cancelText={confirmDialogState.cancelText}
      variant={confirmDialogState.variant}
      onconfirm={resolveConfirmDialog}
      oncancel={cancelConfirmDialog}
    />
  {/await}
{/if}
{/key}

<NotificationHost />
