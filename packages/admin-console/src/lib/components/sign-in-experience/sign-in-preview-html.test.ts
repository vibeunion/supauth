import { describe, expect, test } from 'bun:test';
import { buildSignInPreviewHtml } from './sign-in-preview-html.js';

describe('buildSignInPreviewHtml', () => {
  test('escapes text content and neutralizes </style injection in custom CSS', () => {
    const html = buildSignInPreviewHtml({
      theme: 'dark',
      pageTitle: '<Acme & Co>',
      description: 'Welcome <script>alert(1)</script>',
      buttonLabel: 'Continue',
      primaryColor: '#38bdf8',
      logoUrl: 'https://cdn.example.test/dark.svg',
      backgroundUrl: 'javascript:alert(1)',
      customCss: 'body { color: red; }</style><script>alert(1)</script>',
      signUpEnabled: true,
      enabledMethods: ['password', 'magic_link'],
      profileFields: ['department', 'email'],
      legal: { termsOfUseUrl: 'https://example.test/terms', requireAgreement: true },
    });

    expect(html).toContain('data-theme="dark"');
    expect(html).toContain('&lt;Acme &amp; Co&gt;');
    expect(html).not.toContain('javascript:alert(1)');
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(html).toContain('<\\/style>');
    expect(html).toContain('department');
    expect(html).not.toContain('>email<');
  });
});
