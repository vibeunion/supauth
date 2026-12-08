import { errorRecord, requiredElement } from './dom.js';
import { readContract, sdkEndpoints } from './contracts.js';
import { createHostedTranslator, detectHostedLocale, HOSTED_LOCALE_STORAGE_KEY, normalizeHostedLocale } from './locale.js';
import { applyResolvedVisualTheme } from './theme-and-strength.js';

const INVITE_MESSAGES = {
  'zh-CN': {
    titleSuffix: '组织邀请',
    heading: '加入组织邀请',
    lead: '接受邀请后，您的账号将加入指定组织并获得相应角色权限。',
    orgLabel: '目标组织',
    invalidParams: '邀请链接缺少必需参数（org_id、invitation_id 或 token）。请检查链接是否完整。',
    signInPrompt: '请先登录或注册受邀邮箱账号，然后返回此页面完成加入。',
    signInBtn: '前往登录 / 注册并加入',
    acceptBtn: '接受邀请并加入组织',
    acceptingBtn: '正在处理...',
    acceptedSuccess: '已成功加入组织！现在可以关闭此页面或前往账户中心查看所属组织。',
    openAccountBtn: '前往账户中心',
    signedInAs: '当前登录账号：{email}',
    acceptFailed: '接受邀请失败：{detail}',
    sessionUnavailable: '当前无法读取登录会话状态，请先前往登录。',
    unknownError: '请确认链接未过期且当前账号与受邀邮箱一致。',
  },
  en: {
    titleSuffix: 'Organization Invitation',
    heading: 'Organization Invitation',
    lead: 'Accept this invitation to join the organization and activate your assigned role.',
    orgLabel: 'Organization',
    invalidParams: 'This invitation link is missing required parameters (org_id, invitation_id, or token).',
    signInPrompt: 'Please sign in or sign up with the invited email address, then return here to join.',
    signInBtn: 'Sign in / Sign up to join',
    acceptBtn: 'Accept invitation',
    acceptingBtn: 'Accepting...',
    acceptedSuccess: 'You have joined the organization. You can close this page or open Account Center.',
    openAccountBtn: 'Open Account Center',
    signedInAs: 'Signed in as: {email}',
    acceptFailed: 'Failed to accept invitation: {detail}',
    sessionUnavailable: 'Unable to read active session state. Please sign in first.',
    unknownError: 'Verify the invitation has not expired and matches your signed-in account.',
  },
} as const;

let currentLocale = detectHostedLocale('zh-CN');
let t = createHostedTranslator(INVITE_MESSAGES, currentLocale);

const apiBase = (window.__SUPAOAUTH_PUBLIC_API_BASE__ || '/v1/public').replace(/\/$/, '');
const managementApiBase = apiBase.replace(/\/public$/, '');
const params = new URLSearchParams(window.location.search);
const orgId = (params.get('org_id') || '').trim();
const invitationId = (params.get('invitation_id') || '').trim();
const token = (params.get('token') || '').trim();
const queryOrgName = (params.get('org_name') || '').trim();

const headingEl = requiredElement('#invite-heading', 'h1');
const leadEl = requiredElement('#invite-lead', 'p');
const orgWrapEl = requiredElement('#invite-org-wrap', 'div');
const orgLabelEl = requiredElement('#invite-org-label', 'span');
const orgNameEl = requiredElement('#invite-org-name', 'strong');
const statusEl = requiredElement('#invite-message', 'div');
const signedInEl = requiredElement('#invite-user', 'p');
const acceptBtn = requiredElement('#invite-accept', 'button');
const loginLink = requiredElement('#invite-login', 'a');
const accountLink = requiredElement('#invite-account', 'a');
const logoEl = requiredElement('#logo', 'img');
const brandMarkEl = requiredElement('#brand-mark', 'div');
const languageSelect = document.getElementById('language') as HTMLSelectElement | null;

let loadedBrandTitle = '';

function setInviteMessage(kind: 'info' | 'error' | 'success', text: string) {
  statusEl.className = `message ${kind}`;
  statusEl.textContent = text;
  statusEl.hidden = !text;
}

function applyInviteLocaleDom() {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.lang = currentLocale;
  }
  const brandTitle = loadedBrandTitle || 'SupaOAuth';
  document.title = `${brandTitle} - ${t('titleSuffix')}`;
  headingEl.textContent = t('heading');
  leadEl.textContent = t('lead');
  orgLabelEl.textContent = `${t('orgLabel')}: `;
  loginLink.textContent = t('signInBtn');
  acceptBtn.textContent = t('acceptBtn');
  accountLink.textContent = t('openAccountBtn');
  if (languageSelect) languageSelect.value = currentLocale;
}

if (languageSelect) {
  languageSelect.value = currentLocale;
  languageSelect.addEventListener('change', (event) => {
    const next = normalizeHostedLocale((event.currentTarget as HTMLSelectElement | null)?.value);
    currentLocale = next ?? 'zh-CN';
    try {
      localStorage.setItem(HOSTED_LOCALE_STORAGE_KEY, currentLocale);
    } catch {
      // Ignore storage error
    }
    t = createHostedTranslator(INVITE_MESSAGES, currentLocale);
    applyInviteLocaleDom();
  });
}

applyInviteLocaleDom();

async function loadOrganizationBranding() {
  if (!orgId) return;
  try {
    const url = `${apiBase}/sign-in-experience/resolve?organization_id=${encodeURIComponent(orgId)}`;
    const response = await fetch(url, { credentials: 'include' });
    if (!response.ok) return;
    const experience = await readContract(response, sdkEndpoints.resolvePublicSignInExperience.result);
    const resolved = applyResolvedVisualTheme(experience, ({ logoUrl, primaryColor }) => {
      if (primaryColor) {
        document.documentElement.style.setProperty('--brand', primaryColor);
        document.documentElement.style.setProperty('--brand-dark', primaryColor);
      }
      if (logoUrl) {
        logoEl.src = logoUrl;
        logoEl.style.display = 'block';
        brandMarkEl.style.display = 'none';
      }
    });
    void resolved;
    const titleCandidate = experience.organization_branding?.page_title
      || experience.organization_branding?.name
      || experience.branding?.page_title
      || '';
    if (titleCandidate) {
      loadedBrandTitle = titleCandidate;
      document.title = `${loadedBrandTitle} - ${t('titleSuffix')}`;
    }
    const orgDisplay = experience.organization_branding?.name || queryOrgName || orgId;
    orgNameEl.textContent = orgDisplay;
    orgWrapEl.hidden = false;
    if (experience.branding?.custom_css) {
      requiredElement('#custom-style', 'style').textContent = experience.branding.custom_css;
    }
  } catch {
    if (queryOrgName || orgId) {
      orgNameEl.textContent = queryOrgName || orgId;
      orgWrapEl.hidden = false;
    }
  }
}

async function initInvite() {
  await loadOrganizationBranding();

  if (!orgId || !invitationId || !token) {
    setInviteMessage('error', t('invalidParams'));
    acceptBtn.hidden = true;
    loginLink.hidden = true;
    return;
  }

  const returnTo = window.location.href;
  const loginUrl = new URL('/login', window.location.origin);
  loginUrl.searchParams.set('organization_id', orgId);
  loginUrl.searchParams.set('redirect_to', returnTo);
  loginLink.href = loginUrl.toString();

  const hostedAuth = window.SupaOAuthHostedAuth;
  if (!hostedAuth) {
    setInviteMessage('info', t('sessionUnavailable'));
    loginLink.hidden = false;
    return;
  }

  try {
    const { data, error } = await hostedAuth.getSession();
    if (error || !data?.session?.access_token) {
      setInviteMessage('info', t('signInPrompt'));
      loginLink.hidden = false;
      acceptBtn.hidden = true;
      return;
    }
    const session = data.session;
    const userEmail = session.user?.email || '';
    if (userEmail) {
      signedInEl.textContent = t('signedInAs', { email: userEmail });
      signedInEl.hidden = false;
    }
    acceptBtn.hidden = false;
    loginLink.hidden = true;

    acceptBtn.addEventListener('click', async () => {
      acceptBtn.disabled = true;
      acceptBtn.textContent = t('acceptingBtn');
      try {
        const res = await fetch(
          `${managementApiBase}/organizations/${encodeURIComponent(orgId)}/invitations/${encodeURIComponent(invitationId)}/accept`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${session.access_token}`,
            },
            body: JSON.stringify({ token }),
          },
        );
        if (!res.ok) {
          const errPayload: unknown = await res.json().catch(() => null);
          const errObj = errorRecord(errorRecord(errPayload)['error']);
          const detail = (typeof errObj['message'] === 'string' && errObj['message']) || t('unknownError');
          setInviteMessage('error', t('acceptFailed', { detail }));
          return;
        }
        await readContract(res, sdkEndpoints.acceptOrganizationInvitation.result);
        setInviteMessage('success', t('acceptedSuccess'));
        acceptBtn.hidden = true;
        accountLink.hidden = false;
      } catch {
        setInviteMessage('error', t('acceptFailed', { detail: t('unknownError') }));
      } finally {
        acceptBtn.disabled = false;
        acceptBtn.textContent = t('acceptBtn');
      }
    });
  } catch {
    setInviteMessage('info', t('signInPrompt'));
    loginLink.hidden = false;
  }
}

void initInvite();
