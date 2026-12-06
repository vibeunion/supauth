import { createDetailTabGuard } from '#lib/detail-route.js';

export const ssr = false;
export const load = createDetailTabGuard(['settings', 'guide', 'roles', 'logs', 'branding', 'permissions', 'rules', 'organizations']);
