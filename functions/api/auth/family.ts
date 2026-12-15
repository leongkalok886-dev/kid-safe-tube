import {
  buildCookie,
  checkRateLimit,
  clearFailures,
  FAMILY_COOKIE_NAME,
  FAMILY_TTL_SECONDS,
  getClientIp,
  isHttpsRequest,
  jsonResponse,
  recordFailure,
  signToken,
  timingSafeEqual,
} from '../../_lib/auth';
import type { Env } from '../../_lib/types';

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const expectedCode = env.FAMILY_ACCESS_CODE?.trim() ?? '';
  if (!expectedCode || !env.SESSION_SECRET) {
    return jsonResponse({ ok: false, message: '伺服器尚未完成家庭存取碼設定。' }, 500);
  }

  const ip = getClientIp(request);
  const allowed = await checkRateLimit(env.KIDTUBE_KV, 'family', ip);
  if (!allowed) {
    return jsonResponse(
      { ok: false, message: '輸入錯太多次，請等 10 分鐘後再試。' },
      429
    );
  }

  let body: { code?: unknown } = {};
  try {
    body = (await request.json()) as { code?: unknown };
  } catch {
    return jsonResponse({ ok: false, message: '請輸入家庭存取碼。' }, 400);
  }

  const submitted = typeof body.code === 'string' ? body.code.trim() : '';
  if (!submitted) {
    return jsonResponse({ ok: false, message: '請輸入家庭存取碼。' }, 400);
  }

  const match = await timingSafeEqual(submitted, expectedCode);
  if (!match) {
    await recordFailure(env.KIDTUBE_KV, 'family', ip);
    return jsonResponse({ ok: false, message: '家庭存取碼唔啱，請再檢查。' }, 401);
  }

  await clearFailures(env.KIDTUBE_KV, 'family', ip);
  const token = await signToken('family', FAMILY_TTL_SECONDS, env.SESSION_SECRET);
  const cookie = buildCookie(
    FAMILY_COOKIE_NAME,
    token,
    FAMILY_TTL_SECONDS,
    isHttpsRequest(request),
    'Lax'
  );

  return jsonResponse({ ok: true }, 200, { 'Set-Cookie': cookie });
};
