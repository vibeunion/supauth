import {
  createHostedTranslator,
  setElementAttributeIfPresent,
  setElementTextIfPresent,
  type HostedLocale,
} from './locale.js';

export const ACCOUNT_MESSAGES = {
  'zh-CN': {
    titlePrefixSuffix: '账户中心',
    copy: '复制',
    copied: '已复制',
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
    mfaClockSyncHint: '若动态码持续失效，请确认设备已通过 NTP 同步时间。',
    mfaEnrollDisabledHint: '当前未开启 TOTP 绑定功能，请联系管理员。',
    mfaFriendlyNameLabel: '身份验证器名称（可选）',
    mfaFriendlyNamePlaceholder: '例如：我的手机',
    mfaSecretLabel: '配置密钥',
    mfaCopySecret: '复制密钥',
    mfaCancelEnrollment: '取消绑定',
    mfaEnrollmentCancelled: '已取消 MFA 绑定。',
    mfaUnenrollConfirm: '确认解绑该 MFA 因子？',
    mfaUnenrollLastFactorConfirm: '确认解绑该 MFA 因子？这是你最后一个已验证的 MFA 因子，解绑后将无法使用双重验证。',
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
    copy: 'Copy',
    copied: 'Copied',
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
    mfaClockSyncHint: 'If codes keep failing, make sure your device clock is synced via NTP.',
    mfaEnrollDisabledHint: 'TOTP enrollment is currently disabled. Contact your administrator.',
    mfaFriendlyNameLabel: 'Authenticator name (optional)',
    mfaFriendlyNamePlaceholder: 'e.g. My phone',
    mfaSecretLabel: 'Setup key',
    mfaCopySecret: 'Copy setup key',
    mfaCancelEnrollment: 'Cancel enrollment',
    mfaEnrollmentCancelled: 'MFA enrollment cancelled.',
    mfaUnenrollConfirm: 'Remove this MFA factor?',
    mfaUnenrollLastFactorConfirm: 'Remove this MFA factor? This is your last verified factor; you will no longer have two-factor authentication.',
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

const SECTION_CARD_COPY: Record<
  HostedLocale,
  Record<string, { title: string; desc: string; tag: string }>
> = {
  'zh-CN': {
    profile: { title: '个人资料', desc: '查看邮箱、手机号、用户 ID 和显示名称。', tag: '查看资料' },
    security: { title: '安全设置', desc: '使用当前密码验证身份并更新登录密码。', tag: '修改密码' },
    grants: { title: '应用授权', desc: '查看已授权应用、权限范围和访问时间。', tag: '管理授权' },
    identities: { title: '登录身份', desc: '查看邮箱、社交账号和企业 SSO 身份，并解绑不再使用的身份。', tag: '管理身份' },
    mfa: { title: 'TOTP MFA', desc: '查看和管理由 GoTrue 保存的 TOTP 认证因子。', tag: '管理安全因子' },
    contact: { title: '邮箱和手机号', desc: '发起邮箱或手机号变更，并交由认证运行时完成验证。', tag: '变更验证' },
    'delete-account': { title: '注销账号', desc: '确认后删除当前登录账号。', tag: '危险操作' },
  },
  en: {
    profile: { title: 'Profile', desc: 'Review your email, phone, user ID, and display name.', tag: 'View profile' },
    security: { title: 'Security', desc: 'Verify your current password to update your sign-in password.', tag: 'Change password' },
    grants: { title: 'App Grants', desc: 'Review authorized applications, granted scopes, and access timestamps.', tag: 'Manage grants' },
    identities: { title: 'Sign-in Identities', desc: 'Inspect linked email, social, and enterprise SSO identities, and unlink unused ones.', tag: 'Manage identities' },
    mfa: { title: 'TOTP MFA', desc: 'View and manage TOTP authenticators stored in GoTrue.', tag: 'Manage factors' },
    contact: { title: 'Email & Phone', desc: 'Request email or phone updates verified by the authentication runtime.', tag: 'Update contact' },
    'delete-account': { title: 'Delete Account', desc: 'Permanently delete the currently signed-in account after confirmation.', tag: 'Danger zone' },
  },
};

function updateHeadingLabelPreservingSvg(heading: Element | null, text: string): void {
  if (!heading) return;
  const childNodes = (heading as { childNodes?: ArrayLike<{ nodeType?: number; textContent: string | null }> }).childNodes;
  if (childNodes && childNodes.length > 0) {
    for (let index = childNodes.length - 1; index >= 0; index -= 1) {
      const node = childNodes[index];
      if (node && node.nodeType === 3) {
        node.textContent = text;
        return;
      }
    }
  }
  heading.textContent = text;
}

export function applyInitialAccountLocaleDom(locale: HostedLocale): void {
  if (typeof document === 'undefined') return;
  if (document.documentElement) document.documentElement.lang = locale;

  const isEn = locale === 'en';
  document.title = isEn ? 'SupaOAuth Account Center' : 'SupaOAuth 账户中心';
  setElementTextIfPresent('#account-title', isEn ? 'Account Center' : '账户中心');
  setElementTextIfPresent(
    '#account-lead',
    isEn
      ? 'Manage your SupaOAuth profile, security settings, app grants, and sign-in identities.'
      : '管理你的 SupaOAuth 账号资料、安全设置、应用授权和登录身份。',
  );
  setElementTextIfPresent('#account-panel > h2', isEn ? 'Current Account' : '当前账号');
  setElementTextIfPresent(
    '#account-panel > p',
    isEn
      ? 'Profile details and manageable items load automatically when signed in. Sign in again or refresh if needed.'
      : '登录成功后会自动显示账号资料和可管理项目；如果页面没有自动加载，请重新登录或刷新资料。',
  );
  setElementTextIfPresent('#login-link', isEn ? 'Sign in / Switch account' : '登录 / 重新登录');
  setElementTextIfPresent('#load-account', isEn ? 'Refresh profile' : '刷新资料');
  setElementTextIfPresent('#sign-out', isEn ? 'Sign out this device' : '退出当前设备');
  setElementTextIfPresent('[data-logout-scope="others"]', isEn ? 'Sign out other devices' : '退出其他设备');
  setElementTextIfPresent('[data-logout-scope="global"]', isEn ? 'Sign out all devices' : '退出全部设备');
  setElementTextIfPresent(
    '#account-status-note',
    isEn ? 'Checking browser sign-in status.' : '正在检查当前浏览器的登录状态。',
  );
  setElementAttributeIfPresent('#profile-name-input', 'placeholder', isEn ? 'Display name' : '显示名称');
  setElementTextIfPresent('#save-profile', isEn ? 'Save profile' : '保存资料');
  setElementAttributeIfPresent('#identity-link-provider', 'aria-label', isEn ? 'Choose an identity provider to link' : '选择要绑定的登录身份');
  setElementTextIfPresent('#identity-link-form button', isEn ? 'Link identity' : '绑定身份');
  setElementAttributeIfPresent('#email-input', 'placeholder', isEn ? 'New email' : '新邮箱');
  setElementTextIfPresent('#email-form button', isEn ? 'Verify email' : '验证邮箱');
  setElementAttributeIfPresent('#phone-input', 'placeholder', isEn ? 'New phone' : '新手机号');
  setElementTextIfPresent('#phone-form button', isEn ? 'Verify phone' : '验证手机号');
  setElementTextIfPresent('#start-totp-enroll', isEn ? 'Add Authenticator' : '绑定 Authenticator');
  setElementTextIfPresent('#totp-friendly-name-label', isEn ? 'Authenticator name (optional)' : '身份验证器名称（可选）');
  setElementAttributeIfPresent('#totp-friendly-name', 'placeholder', isEn ? 'e.g. My phone' : '例如：我的手机');
  setElementAttributeIfPresent('#totp-qr', 'alt', isEn ? 'QR code for Authenticator' : 'Authenticator 二维码');
  setElementTextIfPresent('#totp-secret-label', isEn ? 'Setup key' : '配置密钥');
  setElementTextIfPresent('#totp-copy-secret', isEn ? 'Copy' : '复制');
  setElementTextIfPresent('#totp-otpauth', isEn ? 'Open in authenticator app' : '在验证器 App 中打开');
  setElementTextIfPresent('#totp-cancel-enroll', isEn ? 'Cancel enrollment' : '取消绑定');
  setElementAttributeIfPresent('#totp-code', 'placeholder', isEn ? '6-digit code' : '6 位动态码');
  setElementTextIfPresent('#totp-verify-form button', isEn ? 'Verify & link' : '确认绑定');
  setElementTextIfPresent('#delete-account-form button', isEn ? 'Delete account' : '注销');
  setElementTextIfPresent('#delete-account-link', isEn ? 'Continue deletion flow' : '前往注销流程');
  setElementAttributeIfPresent('.account-section-grid', 'aria-label', isEn ? 'Account Center sections' : '账户中心功能区');
  setElementTextIfPresent('[data-profile-field="email"] .profile-label', isEn ? 'Email' : '邮箱');
  setElementTextIfPresent('[data-profile-field="phone"] .profile-label', isEn ? 'Phone' : '手机号');
  setElementTextIfPresent('[data-profile-field="id"] .profile-label', isEn ? 'User ID' : '用户 ID');
  setElementTextIfPresent('[data-profile-field="name"] .profile-label', isEn ? 'Display name' : '显示名称');
  setElementAttributeIfPresent('[data-module="grants"]', 'aria-label', isEn ? 'App grants' : '应用授权');
  setElementAttributeIfPresent('[data-module="identities"]', 'aria-label', isEn ? 'Sign-in identities' : '登录身份');
  setElementAttributeIfPresent('[data-module="contact"]', 'aria-label', isEn ? 'Contact details' : '联系信息');
  setElementAttributeIfPresent('[data-module="delete-account"]', 'aria-label', isEn ? 'Delete account' : '注销账号');
  setElementTextIfPresent(
    '[data-module="delete-account"] p',
    isEn ? 'Enter DELETE to permanently delete this account.' : '输入 DELETE 后注销当前账号。',
  );
  updateHeadingLabelPreservingSvg(
    typeof document.querySelector === 'function' ? document.querySelector('[data-module="grants"] h3') : null,
    isEn ? 'App grants' : '应用授权',
  );
  updateHeadingLabelPreservingSvg(
    typeof document.querySelector === 'function' ? document.querySelector('[data-module="identities"] h3') : null,
    isEn ? 'Sign-in identities' : '登录身份',
  );
  updateHeadingLabelPreservingSvg(
    typeof document.querySelector === 'function' ? document.querySelector('[data-module="contact"] h3') : null,
    isEn ? 'Contact details' : '联系信息',
  );
  updateHeadingLabelPreservingSvg(
    typeof document.querySelector === 'function' ? document.querySelector('[data-module="mfa"] h3') : null,
    isEn ? 'MFA Verification' : 'MFA 验证',
  );
  updateHeadingLabelPreservingSvg(
    typeof document.querySelector === 'function' ? document.querySelector('[data-module="delete-account"] h3') : null,
    isEn ? 'Delete account' : '注销账号',
  );

  if (typeof document.querySelectorAll === 'function') {
    document.querySelectorAll('.copy-btn').forEach((button) => {
      button.textContent = isEn ? 'Copy' : '复制';
    });
    const sectionCopy = SECTION_CARD_COPY[locale];
    document.querySelectorAll('.account-section-card').forEach((card) => {
      const sectionKey = card.getAttribute('data-section') || '';
      const entry = sectionCopy[sectionKey];
      if (!entry || typeof card.querySelector !== 'function') return;
      updateHeadingLabelPreservingSvg(card.querySelector('h2'), entry.title);
      const desc = card.querySelector('p');
      if (desc) desc.textContent = entry.desc;
      const tag = card.querySelector('.tag');
      if (tag) tag.textContent = entry.tag;
    });
  }

  const footer = typeof document.querySelector === 'function' ? document.querySelector('main > .footer') : null;
  if (footer && typeof footer.querySelector === 'function' && typeof document.createTextNode === 'function' && typeof footer.replaceChildren === 'function') {
    const link = footer.querySelector('a');
    if (link) link.textContent = isEn ? 'sign-in page' : '登录页';
    footer.replaceChildren(
      document.createTextNode(isEn ? 'Need to sign in or reset your password? Return to the ' : '需要登录或找回密码时，请返回 '),
      ...(link ? [link] : []),
      document.createTextNode(isEn ? '.' : '。'),
    );
  }
}
