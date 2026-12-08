import type { UserView } from '#lib/management-view-types.js';

export interface ExportableUserRow {
  id: string;
  email: string;
  phone: string;
  display_name: string;
  status: 'suspended' | 'active';
  email_confirmed_at: string;
  created_at: string;
  last_sign_in_at: string;
  mfa_factors_count: number;
}

function readDisplayName(user: UserView): string {
  const meta = user.user_metadata && typeof user.user_metadata === 'object' ? user.user_metadata : null;
  if (!meta) return '';
  for (const key of ['name', 'full_name', 'display_name']) {
    const val = meta[key];
    if (typeof val === 'string' && val.trim()) return val.trim();
  }
  return '';
}

export function normalizeExportableUser(user: UserView): ExportableUserRow {
  const suspended = Boolean(user.banned_until && new Date(user.banned_until) > new Date());
  return {
    id: user.id,
    email: user.email || '',
    phone: user.phone || '',
    display_name: readDisplayName(user),
    status: suspended ? 'suspended' : 'active',
    email_confirmed_at: user.email_confirmed_at || '',
    created_at: user.created_at || '',
    last_sign_in_at: user.last_sign_in_at || '',
    mfa_factors_count: Array.isArray(user.factors) ? user.factors.length : 0,
  };
}

function escapeCsvCell(value: string | number): string {
  const raw = String(value);
  const formulaSafe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(formulaSafe)) {
    return `"${formulaSafe.replaceAll('"', '""')}"`;
  }
  return formulaSafe;
}

export function buildUsersCsv(users: readonly UserView[]): string {
  const headers = [
    'id',
    'email',
    'phone',
    'display_name',
    'status',
    'email_confirmed_at',
    'created_at',
    'last_sign_in_at',
    'mfa_factors_count',
  ];
  const lines = [headers.join(',')];
  for (const user of users) {
    const row = normalizeExportableUser(user);
    lines.push([
      escapeCsvCell(row.id),
      escapeCsvCell(row.email),
      escapeCsvCell(row.phone),
      escapeCsvCell(row.display_name),
      escapeCsvCell(row.status),
      escapeCsvCell(row.email_confirmed_at),
      escapeCsvCell(row.created_at),
      escapeCsvCell(row.last_sign_in_at),
      escapeCsvCell(row.mfa_factors_count),
    ].join(','));
  }
  return lines.join('\n');
}

export function buildUsersJson(users: readonly UserView[]): string {
  return JSON.stringify(users.map(normalizeExportableUser), null, 2);
}
