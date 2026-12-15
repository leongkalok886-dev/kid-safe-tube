import {
  ADMIN_COOKIE_NAME,
  ADMIN_TTL_SECONDS,
  buildCookie,
  checkRateLimit,
  clearFailures,
  getClientIp,
  isHttpsRequest,
  jsonResponse,
  recordFailure,
  requireFamily,
  signToken,
  timingSafeEqual,
} from '../../_lib/auth';
import type { Env } from '../../_lib/types';

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const hasFamily = await requireFamily(request, env);
  if (!hasFamily) {
    return jsonResponse({ ok: false, message: '請先輸入家庭存取碼。' }, 401);
  }

  const expectedPassword = env.ADMIN_PASSWORD?.trim() ?? '';
  if (!expectedPassword || !env.SESSION_SECRET) {
    return jsonResponse({ ok: false, message: '伺服器尚未設定家長管理密碼。' }, 500);
  }

  const ip = getClientIp(request);
  const allowed = await checkRateLimit(env.KIDTUBE_KV, 'admin', ip);
  if (!allowed) {
    return jsonResponse(
      { ok: false, message: '家長密碼輸入錯太多次，請等 10 分鐘後再試。' },
      429
    );
  }

  let body: { password?: unknown } = {};
  try {
    body = (await request.json()) as { password?: unknown };
  } catch {
    return jsonResponse({ ok: false, message: '請輸入家長管理密碼。' }, 400);
  }

  const submitted = typeof body.password === 'string' ? body.password.trim() : '';
  if (!submitted) {
    return jsonResponse({ ok: false, message: '請輸入家長管理密碼。' }, 400);
  }

  const match = await timingSafeEqual(submitted, expectedPassword);
  if (!match) {
    await recordFailure(env.KIDTUBE_KV, 'admin', ip);
    return jsonResponse({ ok: false, message: '家長管理密碼唔啱。' }, 401);
  }

  await clearFailures(env.KIDTUBE_KV, 'admin', ip);
  const token = await signToken('admin', ADMIN_TTL_SECONDS, env.SESSION_SECRET);
  const cookie = buildCookie(
    ADMIN_COOKIE_NAME,
    token,
    ADMIN_TTL_SECONDS,
    isHttpsRequest(request),
    'Strict'
  );

  return jsonResponse({ ok: true }, 200, { 'Set-Cookie': cookie });
};
