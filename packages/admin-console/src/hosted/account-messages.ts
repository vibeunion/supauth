import {
  createHostedTranslator,
  setElementAttributeIfPresent,
  setElementTextIfPresent,
  type HostedLocale,
} from './locale.js';

export const ACCOUNT_MESSAGES = {
  'zh-CN': {
    titlePrefixSuffix: '账户中心',
    centerDisabled: '账号中心当前未启用。',
    configLoadFailed: '无法加载账户中心功能配置。',
    configConnectFailed: '无法连接账户中心配置服务。',
    signedOutNote: '未检测到登录状态。请先登录，登录完成后会自动回到账户中心。',
    signInPrompt: '请先登录后再管理账号。',
    loadingNote: '正在加载账号资料。',
    loadedNote: '已加载当前账号，可在下方查看和管理资料。',
    partialLoadedNote: '账号资料已加载，但部分账号项目暂时不可用。',
    bannedCleanupFailed: '账号已停用；本地登录状态清理失败，请清除站点数据后重新打开。',
    bannedSignedOut: '账号已停用，当前设备已退出登录。',
    sessionExpired: '登录状态已失效，请重新登录。',
    serviceUnavailable: '账号服务暂时不可用，请稍后重试。',
    requestFailed: '账号请求失败，请检查后重试。',
    networkError: '账号认证请求失败，请稍后重试。',
    invalidRequest: '账号请求无法安全发送，请刷新页面后重试。',
    invalidResponse: '账号项目响应无效，请稍后重试。',
    hostedAuthUnavailable: '登录组件加载失败，请刷新页面后重试。',
    partialLoadError: '账号资料已加载，但部分账号项目加载失败，请重试。',
    accountLoaded: '账号资料已加载。',
    connectAccountFailed: '无法连接账号中心，请稍后重试。',
    enterDisplayName: '请输入显示名称。',
    profileUpdated: '资料已更新。',
    saveProfileFailed: '无法保存资料，请稍后重试。',
    moduleGrantsName: '应用授权',
    moduleGrantsEmpty: '没有应用授权记录。',
    moduleIdentitiesName: '登录身份',
    moduleIdentitiesEmpty: '没有可管理身份。',
    moduleMfaName: 'MFA 因子',
    moduleMfaEmpty: '没有 MFA 因子。',
    removalNotConfirmed: '服务器尚未确认账号项目已移除，请重试。',
    identityLinkUnavailable: '身份绑定功能当前不可用。',
    identityLinkInvalidRedirect: '认证运行时返回了无效的身份绑定地址。',
    identityLinkFailed: '无法启动身份绑定，请稍后重试。',
    mfaEnrollmentMissing: '认证服务未返回 MFA 绑定信息，请稍后重试。',
    mfaScanPrompt: '请使用 Authenticator 扫描二维码，然后输入动态码完成绑定。',
    mfaStartFailed: '无法创建 MFA 绑定，请稍后重试。',
    mfaEnterCodePrompt: '请先扫码并输入动态码。',
    mfaMissingSession: '认证服务未返回已升级的 MFA 会话，请重新登录后再试。',
    mfaSessionFallback: '请重新登录后再试。',
    mfaSaveSessionError: '无法保存 MFA 登录状态：{detail}',
    mfaBoundPartialRefresh: 'Authenticator 已绑定，但部分账号项目刷新失败，请重新加载。',
    mfaBoundUpgraded: 'Authenticator 已绑定，当前登录状态已升级。',
    mfaVerifyFailed: '动态码验证失败，请重试。',
    moduleItemUpdated: '账号项目已更新。',
    moduleItemUpdateFailed: '无法更新账号项目，请稍后重试。',
    enterNewEmail: '请输入新邮箱。',
    emailChangeSubmitted: '邮箱变更请求已提交，请完成验证。',
    emailChangeFailed: '无法提交邮箱变更，请稍后重试。',
    enterNewPhone: '请输入新手机号。',
    phoneChangeSubmitted: '手机号变更请求已提交，请完成验证。',
    phoneChangeFailed: '无法提交手机号变更，请稍后重试。',
    confirmDeletePrompt: '请输入 DELETE 确认注销账号。',
    deleteServerRevokeFallback: '本地已退出，但服务端撤销失败。',
    deletedPartialSignOut: '账号已注销；{detail}',
    deletedSignedOut: '账号已注销并退出登录。',
    deleteAccountFailed: '无法注销账号，请稍后重试。',
    signOutIncompleteFallback: '认证服务未能完成退出。',
    signedOutOtherDevices: '已退出其他设备，当前设备保持登录。',
    signedOutOk: '已安全退出登录。',
    signOutFailed: '退出登录失败：{detail}',
    sessionRefreshedNote: '登录状态已自动续期，可继续管理账号。',
    restoreSessionFailed: '无法恢复登录状态：{detail}',
    unknownError: '未知错误',
  },
  en: {
    titlePrefixSuffix: 'Account Center',
    centerDisabled: 'Account Center is currently disabled.',
    configLoadFailed: 'Unable to load Account Center configuration.',
    configConnectFailed: 'Unable to connect to Account Center configuration service.',
    signedOutNote: 'No active sign-in session detected. Sign in first and you will return to the Account Center.',
    signInPrompt: 'Please sign in before managing your account.',
    loadingNote: 'Loading account profile...',
    loadedNote: 'Account loaded. Review and manage your details below.',
    partialLoadedNote: 'Account profile loaded, but some account modules are temporarily unavailable.',
    bannedCleanupFailed: 'Account suspended; local session cleanup failed. Clear site data and reopen.',
    bannedSignedOut: 'Account suspended. This device has been signed out.',
    sessionExpired: 'Your session has expired. Please sign in again.',
    serviceUnavailable: 'Account service is temporarily unavailable. Please try again later.',
    requestFailed: 'Account request failed. Check your input and try again.',
    networkError: 'Authentication request failed. Please try again later.',
    invalidRequest: 'Account request could not be sent safely. Refresh the page and try again.',
    invalidResponse: 'Invalid response from account service. Please try again later.',
    hostedAuthUnavailable: 'Failed to load authentication module. Refresh the page and try again.',
    partialLoadError: 'Account profile loaded, but some modules failed to load. Please retry.',
    accountLoaded: 'Account profile loaded.',
    connectAccountFailed: 'Unable to reach Account Center. Please try again later.',
    enterDisplayName: 'Enter a display name.',
    profileUpdated: 'Profile updated.',
    saveProfileFailed: 'Unable to save profile. Please try again later.',
    moduleGrantsName: 'App grants',
    moduleGrantsEmpty: 'No authorized applications.',
    moduleIdentitiesName: 'Sign-in identities',
    moduleIdentitiesEmpty: 'No linked identities.',
    moduleMfaName: 'MFA factors',
    moduleMfaEmpty: 'No MFA factors.',
    removalNotConfirmed: 'Server has not confirmed item removal. Please try again.',
    identityLinkUnavailable: 'Identity linking is currently unavailable.',
    identityLinkInvalidRedirect: 'Authentication runtime returned an invalid identity-linking URL.',
    identityLinkFailed: 'Unable to start identity linking. Please try again later.',
    mfaEnrollmentMissing: 'Authentication service did not return MFA enrollment details. Please try again.',
    mfaScanPrompt: 'Scan the QR code with Authenticator, then enter the verification code.',
    mfaStartFailed: 'Unable to start MFA enrollment. Please try again later.',
    mfaEnterCodePrompt: 'Scan the QR code and enter the verification code first.',
    mfaMissingSession: 'Authentication service did not return an upgraded MFA session. Sign in again and retry.',
    mfaSessionFallback: 'Please sign in again and retry.',
    mfaSaveSessionError: 'Unable to save MFA session: {detail}',
    mfaBoundPartialRefresh: 'Authenticator enrolled, but refreshing some account items failed. Please reload.',
    mfaBoundUpgraded: 'Authenticator enrolled and your current session has been upgraded.',
    mfaVerifyFailed: 'Verification code check failed. Please try again.',
    moduleItemUpdated: 'Account item updated.',
    moduleItemUpdateFailed: 'Unable to update account item. Please try again later.',
    enterNewEmail: 'Enter a new email address.',
    emailChangeSubmitted: 'Email change request submitted. Complete verification to apply it.',
    emailChangeFailed: 'Unable to submit email change. Please try again later.',
    enterNewPhone: 'Enter a new phone number.',
    phoneChangeSubmitted: 'Phone change request submitted. Complete verification to apply it.',
    phoneChangeFailed: 'Unable to submit phone change. Please try again later.',
    confirmDeletePrompt: 'Enter DELETE to confirm account deletion.',
    deleteServerRevokeFallback: 'Signed out locally, but server revocation failed.',
    deletedPartialSignOut: 'Account deleted; {detail}',
    deletedSignedOut: 'Account deleted and signed out.',
    deleteAccountFailed: 'Unable to delete account. Please try again later.',
    signOutIncompleteFallback: 'Authentication service could not complete sign-out.',
    signedOutOtherDevices: 'Signed out of other devices. This device stays signed in.',
    signedOutOk: 'Signed out safely.',
    signOutFailed: 'Sign-out failed: {detail}',
    sessionRefreshedNote: 'Session refreshed automatically. You may continue managing your account.',
    restoreSessionFailed: 'Unable to restore sign-in session: {detail}',
    unknownError: 'Unknown error',
  },
} as const;

export type AccountMessageKey = keyof (typeof ACCOUNT_MESSAGES)['zh-CN'];

export function createAccountTranslator(locale: HostedLocale) {
  return createHostedTranslator<AccountMessageKey>(ACCOUNT_MESSAGES, locale);
}

export function applyInitialAccountLocaleDom(locale: HostedLocale): void {
  if (typeof document === 'undefined') return;
  if (document.documentElement) document.documentElement.lang = locale;
  if (locale !== 'en') return;

  document.title = 'SupaOAuth Account Center';
  setElementTextIfPresent('#account-title', 'Account Center');
  setElementTextIfPresent('#account-lead', 'Manage your SupaOAuth profile, security settings, app grants, and sign-in identities.');
  setElementTextIfPresent('#account-panel > h2', 'Current Account');
  setElementTextIfPresent(
    '#account-panel > p',
    'Profile details and manageable items load automatically when signed in. Sign in again or refresh if needed.',
  );
  setElementTextIfPresent('#login-link', 'Sign in / Switch account');
  setElementTextIfPresent('#load-account', 'Refresh profile');
  setElementTextIfPresent('#sign-out', 'Sign out this device');
  setElementTextIfPresent('[data-logout-scope="others"]', 'Sign out other devices');
  setElementTextIfPresent('[data-logout-scope="global"]', 'Sign out all devices');
  setElementTextIfPresent('#account-status-note', 'Checking browser sign-in status.');
  setElementAttributeIfPresent('#profile-name-input', 'placeholder', 'Display name');
  setElementTextIfPresent('#save-profile', 'Save profile');
  setElementAttributeIfPresent('#identity-link-provider', 'aria-label', 'Choose an identity provider to link');
  setElementTextIfPresent('#identity-link-form button', 'Link identity');
  setElementAttributeIfPresent('#email-input', 'placeholder', 'New email');
  setElementTextIfPresent('#email-form button', 'Verify email');
  setElementAttributeIfPresent('#phone-input', 'placeholder', 'New phone');
  setElementTextIfPresent('#phone-form button', 'Verify phone');
  setElementTextIfPresent('#start-totp-enroll', 'Add Authenticator');
  setElementAttributeIfPresent('#totp-qr', 'alt', 'QR code for Authenticator');
  setElementAttributeIfPresent('#totp-code', 'placeholder', '6-digit code');
  setElementTextIfPresent('#totp-verify-form button', 'Verify & link');
  setElementTextIfPresent('#delete-account-form button', 'Delete account');
  setElementTextIfPresent('#delete-account-link', 'Continue deletion flow');
  setElementAttributeIfPresent('.account-section-grid', 'aria-label', 'Account Center sections');
  setElementTextIfPresent('[data-profile-field="email"] .profile-label', 'Email');
  setElementTextIfPresent('[data-profile-field="phone"] .profile-label', 'Phone');
  setElementTextIfPresent('[data-profile-field="id"] .profile-label', 'User ID');
  setElementTextIfPresent('[data-profile-field="name"] .profile-label', 'Display name');
  setElementAttributeIfPresent('[data-module="grants"]', 'aria-label', 'App grants');
  setElementAttributeIfPresent('[data-module="identities"]', 'aria-label', 'Sign-in identities');
  setElementAttributeIfPresent('[data-module="contact"]', 'aria-label', 'Contact details');
  setElementAttributeIfPresent('[data-module="delete-account"]', 'aria-label', 'Delete account');
  setElementTextIfPresent('[data-module="delete-account"] p', 'Enter DELETE to permanently delete this account.');
  setElementTextIfPresent('[data-module="mfa"] h3', 'MFA Verification');
}
