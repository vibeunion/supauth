const GOTRUE_TERMINAL_AUTHORIZATION_MESSAGES = new Set([
  'authorization request cannot be processed',
  'authorization request is no longer pending',
]);

export function isOAuthAuthorizationNotFound(status: number, payload: unknown): boolean {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const record = payload as Record<string, unknown>;
  if (status === 404) {
    return record['error_code'] === 'oauth_authorization_not_found'
      || record['code'] === 'oauth_authorization_not_found';
  }
  // GoTrue 对已批准/已拒绝的旧授权请求返回 400 validation_failed，而不是 404。
  // 这类请求已经不可继续，按「本次登录请求已失效」处理，避免误报查询失败。
  if (status === 400 && record['error_code'] === 'validation_failed') {
    const message = record['msg'] ?? record['message'];
    return typeof message === 'string' && GOTRUE_TERMINAL_AUTHORIZATION_MESSAGES.has(message);
  }
  return false;
}
