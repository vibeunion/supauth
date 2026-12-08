export interface LivePreviewParams {
  theme: 'light' | 'dark';
  pageTitle: string;
  description: string;
  buttonLabel: string;
  primaryColor: string;
  logoUrl: string;
  backgroundUrl: string;
  customCss: string;
  signUpEnabled: boolean;
  enabledMethods: string[];
  profileFields: string[];
  legal?: {
    termsOfUseUrl?: string;
    privacyPolicyUrl?: string;
    requireAgreement?: boolean;
  };
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeAssetUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) {
    return trimmed.startsWith('//') ? null : trimmed;
  }
  if (/^(https?:|blob:)/i.test(trimmed)) {
    return /[\r\n\0<>"]/.test(trimmed) ? null : trimmed;
  }
  return null;
}

function safeColor(raw: string, fallback = '#2563eb'): string {
  const trimmed = raw.trim();
  return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed)
    ? trimmed
    : fallback;
}

function safeCss(raw: string): string {
  return raw.replace(/<\/style/gi, '<\\/style').replace(/<\/?script/gi, '');
}

const METHOD_LABELS: Record<string, string> = {
  password: 'Password',
  magic_link: 'Email Code / Magic Link',
  phone_otp: 'Phone OTP',
};

/**
 * Renders a self-contained HTML preview document for a sandboxed `srcdoc` iframe
 * that mirrors SupaOAuth's hosted `authorize.html` split layout and theme tokens.
 */
export function buildSignInPreviewHtml(params: LivePreviewParams): string {
  const isDark = params.theme === 'dark';
  const accent = safeColor(params.primaryColor);
  const title = escapeHtml(params.pageTitle.trim() || 'SupaOAuth');
  const desc = escapeHtml(params.description.trim() || 'Sign in to continue to your workspace.');
  const buttonText = escapeHtml(params.buttonLabel.trim() || 'Sign In');
  const logoSrc = safeAssetUrl(params.logoUrl);
  const bgSrc = safeAssetUrl(params.backgroundUrl);
  const methodsHtml = params.enabledMethods
    .filter(Boolean)
    .map((m) => `<span class="chip">${escapeHtml(METHOD_LABELS[m] || m)}</span>`)
    .join('');
  const fieldsHtml = params.profileFields
    .filter((f) => f && f !== 'email' && f !== 'phone')
    .slice(0, 4)
    .map((f) => `<div class="field-box">${escapeHtml(f)}</div>`)
    .join('');
  const termsHref = params.legal?.termsOfUseUrl ? safeAssetUrl(params.legal.termsOfUseUrl) : null;
  const privacyHref = params.legal?.privacyPolicyUrl ? safeAssetUrl(params.legal.privacyPolicyUrl) : null;
  const legalHtml = termsHref || privacyHref
    ? `<div class="legal-note">${
      params.legal?.requireAgreement ? '<span class="checkbox-box"></span>' : ''
    }<span>${[termsHref ? 'Terms' : '', privacyHref ? 'Privacy' : ''].filter(Boolean).join(' &middot; ')}</span></div>`
    : '';
  const bodyBgStyle = bgSrc ? ` style="background-image:url('${escapeHtml(bgSrc)}');background-size:cover;background-position:center;"` : '';

  return `<!doctype html>
<html lang="en" data-theme="${isDark ? 'dark' : 'light'}">
<head>
<meta charset="utf-8">
<style>
*{box-sizing:border-box}
body{margin:0;min-height:100vh;font-family:ui-sans-serif,system-ui,-apple-system,sans-serif;background:${isDark ? '#020617' : '#f1f5f9'};color:${isDark ? '#f1f5f9' : '#111827'};display:flex;align-items:stretch}
.split{display:flex;width:100%;min-height:100vh}
.brand{flex:1 1 42%;padding:28px 24px;background:linear-gradient(150deg,#0b1220 0%,#1e1b4b 58%,#312e81 100%);color:#f8fafc;display:flex;flex-direction:column;justify-content:center}
.brand img{max-width:130px;max-height:42px;object-fit:contain;margin-bottom:14px}
.mark{width:40px;height:40px;border-radius:11px;background:rgba(129,140,248,.22);border:1px solid rgba(165,180,252,.35);display:grid;place-items:center;font-weight:800;margin-bottom:14px}
.brand h1{margin:0 0 8px;font-size:20px;line-height:1.2}
.brand p{margin:0;font-size:12px;line-height:1.5;color:#cbd5e1}
.panel{flex:1 1 58%;padding:26px 24px;background:${isDark ? '#0f172a' : '#ffffff'};display:flex;flex-direction:column;justify-content:center;gap:10px}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.chip{font-size:11px;padding:3px 8px;border-radius:6px;border:1px solid ${isDark ? '#334155' : '#e2e8f0'};background:${isDark ? '#1e293b' : '#f8fafc'};color:${isDark ? '#cbd5e1' : '#334155'}}
.field-box{border:1px solid ${isDark ? '#334155' : '#cbd5e1'};background:${isDark ? '#1e293b' : '#f8fafc'};border-radius:8px;padding:8px 10px;font-size:12px;color:${isDark ? '#94a3b8' : '#64748b'}}
.btn{background:${accent};color:#ffffff;border-radius:8px;padding:10px 12px;text-align:center;font-size:13px;font-weight:700;margin-top:4px}
.meta{display:flex;justify-content:space-between;align-items:center;font-size:11px;color:${isDark ? '#94a3b8' : '#64748b'}}
.legal-note{display:flex;align-items:center;gap:6px;font-size:11px;color:${isDark ? '#94a3b8' : '#64748b'}}
.checkbox-box{width:12px;height:12px;border:1px solid ${isDark ? '#64748b' : '#94a3b8'};border-radius:3px;display:inline-block}
@media (max-width:460px){.split{flex-direction:column}.brand{flex:0 0 auto;padding:18px 16px}.panel{padding:20px 16px}}
${safeCss(params.customCss)}
</style>
</head>
<body${bodyBgStyle}>
<div class="split">
  <aside class="brand">
    ${logoSrc ? `<img src="${escapeHtml(logoSrc)}" alt="${title}">` : '<div class="mark">S</div>'}
    <h1>${title}</h1>
    <p>${desc}</p>
  </aside>
  <main class="panel">
    <div class="meta">
      <span>${escapeHtml(isDark ? 'Dark' : 'Light')}</span>
      <span>${params.signUpEnabled ? 'Sign-Up ON' : 'Sign-Up OFF'}</span>
    </div>
    ${methodsHtml ? `<div class="chips">${methodsHtml}</div>` : ''}
    <div class="field-box">user@example.com</div>
    <div class="field-box">&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;</div>
    ${fieldsHtml}
    ${legalHtml}
    <div class="btn">${buttonText}</div>
  </main>
</div>
</body>
</html>`;
}
