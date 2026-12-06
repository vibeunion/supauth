import { requiredElement, errorRecord, textValue } from "./dom.js";
import { createHostedTranslator, detectHostedLocale, setElementTextIfPresent } from "./locale.js";

  const locale = detectHostedLocale('zh-CN');
  const t = createHostedTranslator({
    'zh-CN': {
      documentTitle: '正在退出 SupAuth',
      heading: '正在退出登录',
      signingOut: '正在撤销当前 SupAuth 会话，请稍候。',
      authUnavailable: '退出组件加载失败，请刷新页面后重试。',
      signOutFailed: '认证服务未能完成退出，请重试。',
      storageCleanupFailed: '浏览器中的旧登录状态未能清理，请检查站点存储权限后重试。',
    },
    en: {
      documentTitle: 'Signing out of SupAuth',
      heading: 'Signing out',
      signingOut: 'Revoking your current SupAuth session. Please wait.',
      authUnavailable: 'Failed to load the sign-out module. Refresh the page and try again.',
      signOutFailed: 'The authentication service could not complete sign-out. Please try again.',
      storageCleanupFailed: 'Could not clear previous browser session storage. Check site storage permissions and try again.',
    },
  }, locale);

  window.__SUPAOAUTH_POST_LOGOUT_REDIRECT__ = null;
  const status = requiredElement("#status", "p");
  if (typeof document !== 'undefined') {
    if (document.documentElement) document.documentElement.lang = locale;
    if (locale === 'en') {
      document.title = t('documentTitle');
      setElementTextIfPresent('main h1', t('heading'));
      status.textContent = t('signingOut');
    }
  }

  function clearHostedSessionStorage(): boolean {
    let cleared = true;
    for (const name of ['localStorage', 'sessionStorage'] as const) {
      try {
        const storage = window[name];
        storage.removeItem('supaoauth.hosted.auth.session');
        if (storage.getItem('supaoauth.hosted.auth.session')) cleared = false;
      } catch {
        // 无法确认旧会话已移除时不能跳转，以免登录页重新读取残留状态。
        cleared = false;
      }
    }
    return cleared;
  }

  async function signOut() {
    const hostedAuth = window.SupaOAuthHostedAuth;
    if (!hostedAuth) {
      clearHostedSessionStorage();
      status.className = 'error';
      status.textContent = t('authUnavailable');
      return;
    }
    let error: unknown;
    try {
      // 退出页承诺的是「撤销当前 SupAuth 会话」：local 只清浏览器令牌，服务端会话仍然有效，
      // 下一次授权会被直接带回账号中心，无法切换账号，因此这里使用 global。
      ({ error } = await hostedAuth.signOut({ scope: 'global' }));
    } catch (caughtError) {
      error = caughtError;
    }
    const storageCleared = clearHostedSessionStorage();
    const details = errorRecord(error);
    const sessionAlreadyMissing = error && (details["status"] === 401 || details["name"] === 'AuthSessionMissingError');
    if (error && !sessionAlreadyMissing) {
      status.className = 'error';
      status.textContent = textValue(details["message"], t('signOutFailed'));
      return;
    }
    if (!storageCleared) {
      status.className = 'error';
      status.textContent = t('storageCleanupFailed');
      return;
    }
    window.location.replace(window.__SUPAOAUTH_POST_LOGOUT_REDIRECT__ ?? '/oauth/authorize');
  }

  signOut();
