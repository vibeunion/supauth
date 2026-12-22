import { errorRecord, textValue } from './dom.js';

export const PASSWORD_POLICY_SYMBOLS = "!@#$%^&*()_+-=[]{};'\\:\"|<>?,./`~";

export const defaultMessages: Record<'en' | 'zh-CN', Record<string, string>> = {
  en: {
    documentTitle: 'SupaOAuth Sign In',
    title: 'SupaOAuth',
    subtitle: 'Sign in to continue',
    email: 'Email',
    password: 'Password',
    submit: 'Sign In',
    signingIn: 'Signing in...',
    footer: 'SupaOAuth User Center',
    loginFailed: 'Login failed',
    loginSuccess: 'Login successful.',
    redirecting: 'Login successful. Redirecting...',
    networkError: 'Network error',
    emailRequired: 'Enter your email address.',
    emailInvalid: 'Enter a valid email address.',
    passwordRequired: 'Enter your password.',
    invalidLoginCredentials: 'Account or password does not match. Please check and try again.',
    authorizationFailed: 'Authorization approval failed',
    authorizationExpired: 'This sign-in request has expired. Please return to the application and sign in again.',
    authorizationRestart: 'This sign-in request is no longer available. Return to the application and start sign-in again.',
    authorizationBack: 'Back to previous page',
    authorizationUnavailable: 'This sign-in request cannot be verified right now. Please return to the application and start sign-in again.',
    authorizationServiceUnavailable: 'The sign-in service is temporarily unavailable. Please try again later; if it still fails, contact your system administrator.',
    authorizationRetry: 'Retry',
    authorizationRetrying: 'Retrying...',
    authorizationContactAdmin: 'If the problem continues, contact your system administrator.',
    consentTitle: 'Authorize application',
    consentDescription: 'Review the requested access before continuing.',
    consentScopes: 'This application requests:',
    consentUnknownClient: 'OAuth application',
    consentNoScopes: 'Basic account access',
    approve: 'Approve',
    deny: 'Deny',
    signIn: 'Sign In',
    signUp: 'Sign Up',
    forgotPassword: 'Forgot Password',
    signUpSubmit: 'Sign Up',
    signingUp: 'Signing up...',
    signUpSuccess: 'Account created. You can now sign in.',
    signUpFailed: 'Sign up failed',
    passwordPolicyUnavailable: 'Password policy is temporarily unavailable. Sign up is disabled.',
    passwordMinimum: 'At least {min} characters',
    passwordUppercase: 'one uppercase letter',
    passwordLowercase: 'one lowercase letter',
    passwordNumber: 'one number',
    passwordSymbol: 'one symbol',
    forgotEmailLabel: 'Email',
    forgotSubmit: 'Send Reset Link',
    sendingReset: 'Sending...',
    forgotSuccess: 'Password reset email sent. Check your inbox.',
    forgotFailed: 'Failed to send reset email',
    or: 'or',
    forgotLink: 'Forgot password?',
    backToSignIn: 'Back to Sign In',
    hostedAuthUnavailable: 'Failed to load the sign-in module. Refresh the page and try again.',
    methodPassword: 'Password',
    methodMagicLink: 'Email Code / Link',
    methodPhoneOtp: 'Phone OTP',
    sendMagicLink: 'Send Code / Magic Link',
    sendingOtp: 'Sending...',
    magicLinkSent: 'Check your email for the sign-in link or 6-digit verification code.',
    otpCodeLabel: 'Verification Code',
    otpCodePlaceholder: '6-digit code',
    verifyOtpSubmit: 'Verify & Sign In',
    verifyingOtp: 'Verifying...',
    otpCodeRequired: 'Enter the 6-digit verification code.',
    phoneLabel: 'Phone Number',
    phonePlaceholder: '+8613800138000',
    phoneRequired: 'Enter your phone number.',
    sendSmsOtp: 'Send SMS Code',
    smsOtpSent: 'Verification code sent via SMS.',
    ssoDomainDetected: 'Enterprise SSO detected for {domain}',
    ssoDomainContinue: 'Continue with {name}',
    mfaTitle: 'Two-Factor Authentication',
    mfaDescription: 'Enter the 6-digit code from your authenticator app to continue.',
    mfaCodeLabel: 'Authenticator Code',
    mfaSubmit: 'Verify',
    mfaVerifying: 'Verifying...',
    mfaCancel: 'Use another account',
    mfaNoFactor: 'Two-factor authentication is required, but no verified TOTP factor is enrolled.',
    mfaFailed: 'Invalid verification code. Please try again.',
    mfaClockSyncHint: 'If codes keep failing, make sure your device clock is synced via NTP.',
    mfaCheckFailed: 'Unable to verify two-factor authentication status. Please try again.',
    mfaFactorSelectLabel: 'Authentication method',
    mfaEnrollTitle: 'Set up two-factor authentication',
    mfaEnrollDescription: 'Scan the QR code with your authenticator app, or open the otpauth link on this device to add the account.',
    mfaEnrollOpenApp: 'Open in authenticator app',
    mfaEnrollQrAlt: 'Authenticator QR code',
    mfaEnrollNameLabel: 'Authenticator name (optional)',
    mfaEnrollNamePlaceholder: 'Authenticator app',
    mfaEnrollSecretLabel: 'Setup key',
    mfaEnrollCopySecret: 'Copy setup key',
    mfaEnrollSecretCopied: 'Setup key copied',
    mfaEnrollCodeLabel: 'Authenticator Code',
    mfaEnrollSubmit: 'Verify & Continue',
    mfaEnrollPreparing: 'Preparing authenticator setup...',
    mfaEnrollFailed: 'Unable to start authenticator setup. Please try again.',
    mfaEnrollUnavailable: 'Two-factor authentication is required for this sign-in, but authenticator enrollment is disabled. Contact your administrator.',
    mfaPromptTitle: 'Add two-factor authentication',
    mfaPromptDescription: 'Protect your account with an authenticator app. You can set it up now or skip for now.',
    mfaPromptEnroll: 'Set up now',
    mfaPromptSkip: 'Skip for now',
    captchaRequired: 'Please complete the human verification check first.',
    captchaLoadFailed: 'Failed to load human verification widget.',
    customFieldRequired: 'Please enter {field}.',
    legalPrefix: 'By continuing, you agree to our',
    legalTerms: 'Terms of Service',
    legalPrivacy: 'Privacy Policy',
    legalAnd: 'and',
    legalAgreementRequired: 'Please accept the Terms of Service and Privacy Policy to sign up.',
    consentResourceLabel: 'Target Resource:',
    scopeOpenid: 'Verify your identity (openid)',
    scopeProfile: 'Read your basic profile (profile)',
    scopeEmail: 'Read your email address (email)',
    scopePhone: 'Read your phone number (phone)',
    scopeOfflineAccess: 'Maintain access when you are offline (offline_access)',
    strengthWeak: 'Weak password',
    strengthFair: 'Fair password',
    strengthGood: 'Good password',
    strengthStrong: 'Strong password',
    ruleNoPersonalInfo: 'Does not contain your email name',
    ruleNotCommonWeak: 'Not a common weak password',
    mfaOrgRequiredHint: 'This organization requires two-factor authentication (AAL2). Please enroll a TOTP authenticator in Account Center first, then return to sign in.',
  },
  'zh-CN': {
    documentTitle: 'SupaOAuth 登录',
    title: 'SupaOAuth',
    subtitle: '登录后继续',
    email: '邮箱',
    password: '密码',
    submit: '登录',
    signingIn: '正在登录...',
    footer: 'SupaOAuth 用户中心',
    loginFailed: '登录失败',
    loginSuccess: '登录成功。',
    redirecting: '登录成功，正在跳转...',
    networkError: '网络错误',
    emailRequired: '请输入邮箱。',
    emailInvalid: '请输入正确的邮箱格式。',
    passwordRequired: '请输入密码。',
    invalidLoginCredentials: '账号或密码不匹配，请检查后重试。',
    authorizationFailed: '授权确认失败',
    authorizationExpired: '本次登录请求已过期，请返回应用重新发起登录。',
    authorizationRestart: '本次登录请求已失效，请返回应用重新发起登录，不要在此页面重复提交。',
    authorizationBack: '返回上一页',
    authorizationUnavailable: '暂时无法校验本次登录请求，请返回应用重新发起登录。',
    authorizationServiceUnavailable: '登录服务暂时不可用，请稍后重试；若持续无法登录，请联系系统管理员。',
    authorizationRetry: '重试',
    authorizationRetrying: '正在重试...',
    authorizationContactAdmin: '若持续无法登录，请联系系统管理员协助处理。',
    consentTitle: '授权应用',
    consentDescription: '继续前请确认该应用请求的访问权限。',
    consentScopes: '该应用请求以下权限：',
    consentUnknownClient: 'OAuth 应用',
    consentNoScopes: '基础账号访问',
    approve: '允许',
    deny: '拒绝',
    signIn: '登录',
    signUp: '注册',
    forgotPassword: '忘记密码',
    signUpSubmit: '注册',
    signingUp: '正在注册...',
    signUpSuccess: '账号已创建，请登录。',
    signUpFailed: '注册失败',
    passwordPolicyUnavailable: '密码策略暂时不可用，当前无法注册。',
    passwordMinimum: '至少 {min} 个字符',
    passwordUppercase: '一个大写字母',
    passwordLowercase: '一个小写字母',
    passwordNumber: '一个数字',
    passwordSymbol: '一个符号',
    forgotEmailLabel: '邮箱',
    forgotSubmit: '发送重置链接',
    sendingReset: '正在发送...',
    forgotSuccess: '密码重置邮件已发送，请查看邮箱。',
    forgotFailed: '发送重置邮件失败',
    or: '或',
    forgotLink: '忘记密码？',
    backToSignIn: '返回登录',
    hostedAuthUnavailable: '登录组件加载失败，请刷新页面后重试。',
    methodPassword: '密码登录',
    methodMagicLink: '邮箱验证码 / 链接',
    methodPhoneOtp: '手机验证码',
    sendMagicLink: '发送登录链接 / 验证码',
    sendingOtp: '正在发送...',
    magicLinkSent: '已发送登录链接和 6 位验证码至您的邮箱，请查收。',
    otpCodeLabel: '验证码',
    otpCodePlaceholder: '6 位数字验证码',
    verifyOtpSubmit: '验证并登录',
    verifyingOtp: '正在验证...',
    otpCodeRequired: '请输入 6 位验证码。',
    phoneLabel: '手机号',
    phonePlaceholder: '+8613800138000',
    phoneRequired: '请输入手机号。',
    sendSmsOtp: '发送短信验证码',
    smsOtpSent: '短信验证码已发送，请注意查收。',
    ssoDomainDetected: '检测到 {domain} 企业单点登录',
    ssoDomainContinue: '使用 {name} 登录',
    mfaTitle: '双重身份验证',
    mfaDescription: '请输入身份验证器（Authenticator）中的 6 位动态码以完成登录。',
    mfaCodeLabel: '动态验证码',
    mfaSubmit: '确认验证',
    mfaVerifying: '正在验证...',
    mfaCancel: '切换其他账号',
    mfaNoFactor: '当前登录需要双重验证，但账号尚未绑定已验证的 TOTP 因子。',
    mfaFailed: '动态验证码无效或已过期，请重试。',
    mfaClockSyncHint: '若动态码持续失效，请确认设备已通过 NTP 同步时间。',
    mfaCheckFailed: '无法校验双重验证状态，请重试。',
    mfaFactorSelectLabel: '验证方式',
    mfaEnrollTitle: '绑定双重身份验证',
    mfaEnrollDescription: '请使用身份验证器（Authenticator）扫描二维码，或在当前设备上打开 otpauth 链接完成添加。',
    mfaEnrollOpenApp: '在身份验证器 App 中打开',
    mfaEnrollQrAlt: 'Authenticator 二维码',
    mfaEnrollNameLabel: '验证器名称（可选）',
    mfaEnrollNamePlaceholder: '身份验证器',
    mfaEnrollSecretLabel: '配置密钥',
    mfaEnrollCopySecret: '复制密钥',
    mfaEnrollSecretCopied: '密钥已复制',
    mfaEnrollCodeLabel: '动态验证码',
    mfaEnrollSubmit: '确认并继续',
    mfaEnrollPreparing: '正在准备绑定...',
    mfaEnrollFailed: '无法开始 Authenticator 绑定，请稍后重试。',
    mfaEnrollUnavailable: '本次登录要求双重身份验证，但 Authenticator 绑定功能未开启，请联系管理员。',
    mfaPromptTitle: '绑定双重身份验证',
    mfaPromptDescription: '建议绑定身份验证器以保护账号，你可以立即绑定或暂不设置继续登录。',
    mfaPromptEnroll: '立即绑定',
    mfaPromptSkip: '暂不设置，继续登录',
    captchaRequired: '请先完成人机安全验证。',
    captchaLoadFailed: '人机验证组件加载失败，请刷新页面重试。',
    customFieldRequired: '请填写 {field}。',
    legalPrefix: '继续即表示您同意我们的',
    legalTerms: '服务条款',
    legalPrivacy: '隐私政策',
    legalAnd: '和',
    legalAgreementRequired: '注册前请先勾选同意服务条款与隐私政策。',
    consentResourceLabel: '目标受保护资源：',
    scopeOpenid: '验证您的身份标识 (openid)',
    scopeProfile: '读取您的基础个人资料 (profile)',
    scopeEmail: '读取您的电子邮箱地址 (email)',
    scopePhone: '读取您的手机号码 (phone)',
    scopeOfflineAccess: '在您离线时保持授权访问 (offline_access)',
    strengthWeak: '弱密码',
    strengthFair: '一般强度',
    strengthGood: '较强密码',
    strengthStrong: '高强度密码',
    ruleNoPersonalInfo: '不包含邮箱用户名',
    ruleNotCommonWeak: '非常见弱口令',
    mfaOrgRequiredHint: '当前组织要求启用双重身份验证（AAL2）。请先前往账户中心绑定 TOTP 验证器后再继续登录。',
  },
};

export const featureIcons: Record<string, string> = {
  shield: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M12 2.5 L20 6 V11.5 C20 16.4 16.5 20.4 12 21.5 C7.5 20.4 4 16.4 4 11.5 V6 Z" stroke="currentColor" stroke-width="1.5"/><path d="M8.8 12 L11 14.2 L15.2 9.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  users: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><circle cx="9" cy="8" r="3.1" stroke="currentColor" stroke-width="1.5"/><circle cx="16.2" cy="10" r="2.3" stroke="currentColor" stroke-width="1.5" opacity="0.72"/><path d="M3.6 19 C3.6 15.6 6 13.7 9 13.7 C12 13.7 14.4 15.6 14.4 19" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M14.6 17.8 C14.6 15.3 16.4 13.9 18.6 13.9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" opacity="0.72"/></svg>',
  key: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><circle cx="8.5" cy="12" r="3.5" stroke="currentColor" stroke-width="1.5"/><path d="M12 12 H20 M17 12 V15 M14.8 12 V14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  audit: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><rect x="5" y="3.5" width="14" height="17" rx="2" stroke="currentColor" stroke-width="1.5"/><path d="M8 8 H16 M8 12 H15 M8 16 H12" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  lock: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><rect x="5" y="10.5" width="14" height="9.5" rx="2" stroke="currentColor" stroke-width="1.5"/><path d="M8 10.5 V7.5 C8 5.6 9.8 4 12 4 C14.2 4 16 5.6 16 7.5 V10.5" stroke="currentColor" stroke-width="1.5"/><circle cx="12" cy="15" r="1.4" fill="currentColor"/></svg>',
  globe: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.5"/><path d="M3.5 12 H20.5 M12 3.5 C14.8 6 14.8 18 12 20.5 C9.2 18 9.2 6 12 3.5 Z" stroke="currentColor" stroke-width="1.5"/></svg>',
  cloud: '<svg viewBox="0 0 420 260" fill="none" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="cl-body" x1="100" y1="60" x2="320" y2="200" gradientUnits="userSpaceOnUse"><stop stop-color="#312e81" stop-opacity="0.55"/><stop offset="1" stop-color="#0b1220" stop-opacity="0.65"/></linearGradient><linearGradient id="cl-box" x1="138" y1="126" x2="282" y2="172" gradientUnits="userSpaceOnUse"><stop stop-color="#6366f1" stop-opacity="0.4"/><stop offset="1" stop-color="#38bdf8" stop-opacity="0.3"/></linearGradient><radialGradient id="cl-glow1" cx="0.5" cy="0.5" r="0.5"><stop stop-color="#38bdf8" stop-opacity="0.5"/><stop offset="1" stop-color="#38bdf8" stop-opacity="0"/></radialGradient><radialGradient id="cl-glow2" cx="0.5" cy="0.5" r="0.5"><stop stop-color="#818cf8" stop-opacity="0.5"/><stop offset="1" stop-color="#818cf8" stop-opacity="0"/></radialGradient></defs><path d="M132 162 H298 C331 162 358 137 358 106 C358 78 337 55 309 51 C299 25 274 10 244 16 C218 21 199 40 191 64 C184 61 176 60 168 60 C132 60 103 89 103 125 C79 129 62 148 62 171 C62 197 84 218 112 218 H306" fill="url(#cl-body)" stroke="rgba(199,210,254,0.38)" stroke-width="2.5"/><circle cx="316" cy="124" r="40" fill="url(#cl-glow1)"/><circle cx="110" cy="86" r="28" fill="url(#cl-glow2)"/><rect x="138" y="126" width="144" height="46" rx="14" fill="url(#cl-box)" stroke="rgba(199,210,254,0.4)" stroke-width="1.5"/><path d="M162 142 V156 M178 142 V156 M194 142 V156" stroke="rgba(199,210,254,0.55)" stroke-width="3" stroke-linecap="round"/><rect x="216" y="140" width="52" height="6" rx="3" fill="rgba(199,210,254,0.6)"/><rect x="216" y="152" width="36" height="6" rx="3" fill="rgba(129,140,248,0.5)"/><path d="M142 198 H278" stroke="rgba(56,189,248,0.6)" stroke-width="8" stroke-linecap="round"/><circle cx="288" cy="198" r="5" fill="rgba(56,189,248,0.8)"/><path d="M322 100 L334 110 L322 120" stroke="rgba(165,180,252,0.7)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/><path d="M312 116 L300 106 L312 96" stroke="rgba(165,180,252,0.5)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  bolt: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M13 2.5 L5 13.5 H11 L10 21.5 L19 9.5 H13 Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  fingerprint: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M12 4.5 C7.8 4.5 4.5 7.8 4.5 12 V15" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M8 7.8 C9.1 7 10.5 6.5 12 6.5 C15.6 6.5 18.5 9.4 18.5 13 V17 C18.5 18.4 18.2 19.7 17.6 20.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M8 13 C8 10.8 9.8 9 12 9 C14.2 9 16 10.8 16 13 V16.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><path d="M12 13 V16 C12 17.8 11.6 19.4 11 20.8" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>',
  mail: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><rect x="3.5" y="5.5" width="17" height="13" rx="2" stroke="currentColor" stroke-width="1.5"/><path d="M4 7 L12 12.5 L20 7" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  device: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><rect x="5" y="5.5" width="14" height="9" rx="1.5" stroke="currentColor" stroke-width="1.5"/><path d="M3 17.5 H21 L19.5 15 H4.5 Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>',
  database: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><ellipse cx="12" cy="6" rx="7" ry="2.8" stroke="currentColor" stroke-width="1.5"/><path d="M5 6 V12 C5 13.5 8.1 14.8 12 14.8 C15.9 14.8 19 13.5 19 12 V6" stroke="currentColor" stroke-width="1.5"/><path d="M5 12 V18 C5 19.5 8.1 20.8 12 20.8 C15.9 20.8 19 19.5 19 18 V12" stroke="currentColor" stroke-width="1.5"/></svg>',
  chart: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none"><path d="M4 20 H20" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><rect x="6" y="12" width="3" height="6" rx="0.5" stroke="currentColor" stroke-width="1.5"/><rect x="10.5" y="8" width="3" height="10" rx="0.5" stroke="currentColor" stroke-width="1.5"/><rect x="15" y="5" width="3" height="13" rx="0.5" stroke="currentColor" stroke-width="1.5"/></svg>',
};

export const illustrationThemes: Record<string, string> = {
  identity: '<svg viewBox="0 0 420 260" fill="none" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="id-card" x1="62" y1="44" x2="358" y2="216" gradientUnits="userSpaceOnUse"><stop stop-color="#1e1b4b" stop-opacity="0.55"/><stop offset="1" stop-color="#0b1220" stop-opacity="0.7"/></linearGradient><linearGradient id="id-ava" x1="106" y1="80" x2="170" y2="144" gradientUnits="userSpaceOnUse"><stop stop-color="#c7d2fe"/><stop offset="1" stop-color="#6366f1"/></linearGradient><radialGradient id="id-glow1" cx="0.5" cy="0.5" r="0.5"><stop stop-color="#38bdf8" stop-opacity="0.55"/><stop offset="1" stop-color="#38bdf8" stop-opacity="0"/></radialGradient><radialGradient id="id-glow2" cx="0.5" cy="0.5" r="0.5"><stop stop-color="#818cf8" stop-opacity="0.55"/><stop offset="1" stop-color="#818cf8" stop-opacity="0"/></radialGradient></defs><rect x="62" y="44" width="296" height="172" rx="24" fill="url(#id-card)" stroke="rgba(199,210,254,0.22)" stroke-width="1.5"/><circle cx="332" cy="64" r="40" fill="url(#id-glow1)"/><circle cx="78" cy="192" r="32" fill="url(#id-glow2)"/><circle cx="136" cy="110" r="32" fill="url(#id-ava)"/><circle cx="136" cy="110" r="32" fill="none" stroke="rgba(224,231,255,0.6)" stroke-width="2"/><circle cx="136" cy="100" r="9.5" fill="#0b1220" opacity="0.4"/><path d="M118 142 C124 130 130 124 136 124 C142 124 148 130 154 142" fill="#0b1220" opacity="0.4"/><circle cx="160" cy="134" r="11.5" fill="#10b981"/><path d="M155 134 L159 138 L166 130" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><rect x="188" y="84" width="116" height="13" rx="6.5" fill="rgba(224,231,255,0.75)"/><rect x="188" y="106" width="142" height="9" rx="4.5" fill="rgba(129,140,248,0.5)"/><rect x="188" y="123" width="98" height="9" rx="4.5" fill="rgba(56,189,248,0.42)"/><rect x="188" y="140" width="70" height="9" rx="4.5" fill="rgba(165,180,252,0.38)"/><circle cx="298" cy="160" r="12" fill="none" stroke="rgba(165,180,252,0.65)" stroke-width="2.5"/><path d="M308 160 H332 M326 154 V168" stroke="rgba(165,180,252,0.65)" stroke-width="2.5" stroke-linecap="round"/><path d="M94 56 L80 70 L94 84" stroke="rgba(56,189,248,0.65)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/><path d="M326 188 L340 202 L326 216" stroke="rgba(56,189,248,0.5)" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  cloud: '<svg viewBox="0 0 420 260" fill="none"><path d="M132 164 H298 C331 164 358 139 358 108 C358 80 337 57 309 53 C299 27 274 12 244 18 C218 23 199 42 191 66 C184 63 176 62 168 62 C132 62 103 91 103 127 C79 131 62 150 62 173 C62 199 84 220 112 220 H306" fill="rgba(15,23,42,0.34)" stroke="rgba(199,210,254,0.34)" stroke-width="3"/><rect x="138" y="126" width="144" height="46" rx="14" fill="rgba(199,210,254,0.14)" stroke="rgba(199,210,254,0.34)"/><path d="M164 149 H218 M238 149 H258" stroke="rgba(199,210,254,0.68)" stroke-width="7" stroke-linecap="round"/><path d="M142 198 H278" stroke="rgba(56,189,248,0.58)" stroke-width="8" stroke-linecap="round"/><circle cx="308" cy="128" r="10" fill="rgba(56,189,248,0.68)"/><circle cx="120" cy="91" r="7" fill="rgba(129,140,248,0.78)"/></svg>',
  security: '<svg viewBox="0 0 420 260" fill="none" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="sec-shield" x1="94" y1="26" x2="326" y2="246" gradientUnits="userSpaceOnUse"><stop stop-color="#312e81" stop-opacity="0.55"/><stop offset="1" stop-color="#0b1220" stop-opacity="0.7"/></linearGradient><linearGradient id="sec-inner" x1="132" y1="58" x2="288" y2="217" gradientUnits="userSpaceOnUse"><stop stop-color="#6366f1" stop-opacity="0.25"/><stop offset="1" stop-color="#38bdf8" stop-opacity="0.18"/></linearGradient><radialGradient id="sec-glow" cx="0.5" cy="0.55" r="0.5"><stop stop-color="#818cf8" stop-opacity="0.4"/><stop offset="1" stop-color="#818cf8" stop-opacity="0"/></radialGradient></defs><circle cx="210" cy="136" r="92" fill="url(#sec-glow)"/><path d="M210 26 L326 72 V142 C326 194 278 232 210 246 C142 232 94 194 94 142 V72 Z" fill="url(#sec-shield)" stroke="rgba(199,210,254,0.45)" stroke-width="2.5"/><path d="M210 58 L288 90 V140 C288 176 257 205 210 217 C163 205 132 176 132 140 V90 Z" fill="url(#sec-inner)" stroke="rgba(129,140,248,0.4)" stroke-width="1.5"/><rect x="172" y="128" width="76" height="56" rx="14" fill="rgba(199,210,254,0.16)" stroke="rgba(199,210,254,0.6)" stroke-width="2.5"/><path d="M186 128 V110 C186 95 197 84 210 84 C223 84 234 95 234 110 V128" fill="none" stroke="rgba(199,210,254,0.75)" stroke-width="7" stroke-linecap="round"/><circle cx="210" cy="152" r="7.5" fill="#38bdf8"/><path d="M210 156 V170" stroke="rgba(56,189,248,0.85)" stroke-width="4" stroke-linecap="round"/><path d="M62 96 H104 M314 196 H356 M72 178 H110" stroke="rgba(56,189,248,0.5)" stroke-width="7" stroke-linecap="round"/><circle cx="344" cy="84" r="7" fill="rgba(129,140,248,0.85)"/><circle cx="68" cy="146" r="5" fill="rgba(56,189,248,0.7)"/></svg>',
};

export function normalizeLocale(locale: string | null | undefined) {
  if (!locale) return null;
  const normalized = locale.replace('_', '-').toLowerCase();
  if (normalized === 'zh' || normalized.startsWith('zh-')) return 'zh-CN';
  if (normalized === 'en' || normalized.startsWith('en-')) return 'en';
  return null;
}

export function responseMessage(value: unknown, fallback: string): string {
  const data = errorRecord(value);
  return textValue(data["msg"]) || textValue(data["error_description"]) || textValue(data["message"])
    || textValue(data["error"]) || fallback;
}

export function apiErrorCode(value: unknown) {
  const data = errorRecord(value);
  const code = data["error"] || data["error_code"] || data["code"];
  return typeof code === 'string' ? code : '';
}

export function createApiError(data: unknown, fallback: string, status?: number) {
  return Object.assign(new Error(responseMessage(data, fallback)), { code: apiErrorCode(data), status });
}

export function isServiceFailure(value: unknown) {
  const data = errorRecord(value);
  const status = data && typeof data['status'] === 'number' ? data['status'] : 0;
  const code = apiErrorCode(value);
  const name = data && typeof data['name'] === 'string' ? data['name'] : '';
  const message = responseMessage(value, '');
  return status >= 500
    || ['runtime_unavailable', 'runtime_timeout', 'refresh_retryable'].includes(code)
    || name === 'AuthRetryableFetchError'
    || /authentication runtime|service unavailable|bad gateway|gateway timeout|failed to fetch|fetch failed|networkerror/i.test(message);
}

export function normalizeEmailInput(value: string) {
  return String(value || '')
    .normalize('NFKC')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .trim();
}

export function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function isInvalidCredentials(candidate: unknown) {
  const data = errorRecord(candidate);
  const fields = [
    data && data["error"],
    data && data["error_code"],
    data && data["error_description"],
    data && data["msg"],
    data && data["message"],
  ]
    .filter(Boolean)
    .map((value) => String(value).toLowerCase());
  return fields.some((value) => (
    value.includes('invalid login credentials') ||
    value.includes('invalid_credentials') ||
    value.includes('invalid credentials')
  ));
}

export function safeRedirectUrl(value: unknown, allowExternal = false) {
  if (typeof value !== 'string' || !value) return '';
  try {
    const url = new URL(value, window.location.origin);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    if (!allowExternal && url.origin !== window.location.origin) return '';
    return allowExternal ? url.toString() : `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return '';
  }
}

export function normalizeIllustration(value: unknown) {
  const content = errorRecord(value);
  const illustration = String(content["illustration"] || '').trim();
  return illustrationThemes[illustration] ? illustrationThemes[illustration] : '';
}

export function normalizeContentItems(value: unknown): unknown[] {
  const content = errorRecord(value);
  if (Array.isArray(value)) return value;
  if (content && typeof content === 'object' && Array.isArray(content["items"])) return content["items"];
  if (content && typeof content === 'object' && Array.isArray(content["features"])) return content["features"];
  return [];
}

export function publicApiBase() {
  if (window.__SUPAOAUTH_PUBLIC_API_BASE__) {
    return window.__SUPAOAUTH_PUBLIC_API_BASE__;
  }
  const metaBase = document.querySelector<HTMLMetaElement>('meta[name="supaoauth-api-base"]');
  if (metaBase && metaBase.content) return metaBase.content;
  const { protocol, hostname, port, origin } = window.location;
  if (hostname === '127.0.0.1' || hostname === 'localhost') {
    return `${protocol}//${hostname}:4010/v1/public`;
  }
  if (hostname.startsWith('auth.')) {
    return `${origin}/v1/public`;
  }
  if (hostname.startsWith('api.')) {
    return `${protocol}//${hostname.replace(/^api\./, 'auth.')}${port ? `:${port}` : ''}/api/v1/public`;
  }
  return `${origin}/api/v1/public`;
}
