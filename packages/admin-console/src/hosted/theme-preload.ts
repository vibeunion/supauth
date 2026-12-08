(() => {
  try {
    const root = typeof document !== 'undefined' ? document.documentElement : null;
    if (!root) return;
    const mode = root.getAttribute('data-theme-mode') || 'light';
    const prefersDark = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-color-scheme: dark)').matches;
    const isDark = mode === 'dark' || (mode === 'system' && prefersDark);
    root.dataset['theme'] = isDark ? 'dark' : 'light';
  } catch {
    // Best-effort pre-paint theme resolution.
  }
})();
