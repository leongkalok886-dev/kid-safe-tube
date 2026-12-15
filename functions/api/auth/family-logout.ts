import {
  ADMIN_COOKIE_NAME,
  clearCookie,
  FAMILY_COOKIE_NAME,
  isHttpsRequest,
  jsonResponse,
} from '../../_lib/auth';
import type { Env } from '../../_lib/types';

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const isHttps = isHttpsRequest(context.request);
  const headers = new Headers();
  headers.append('Set-Cookie', clearCookie(FAMILY_COOKIE_NAME, isHttps, 'Lax'));
  headers.append('Set-Cookie', clearCookie(ADMIN_COOKIE_NAME, isHttps, 'Strict'));

  return jsonResponse({ ok: true }, 200, headers);
};
