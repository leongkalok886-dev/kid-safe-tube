import {
  ADMIN_COOKIE_NAME,
  clearCookie,
  isHttpsRequest,
  jsonResponse,
} from '../../_lib/auth';
import type { Env } from '../../_lib/types';

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const isHttps = isHttpsRequest(context.request);
  return jsonResponse({ ok: true }, 200, {
    'Set-Cookie': clearCookie(ADMIN_COOKIE_NAME, isHttps, 'Strict'),
  });
};
