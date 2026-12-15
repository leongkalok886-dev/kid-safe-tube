import { jsonResponse, requireAdmin } from '../../_lib/auth';
import type { Env } from '../../_lib/types';
import { testYouTubeKeyServer } from '../../_lib/youtubeServer';

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const isAdmin = await requireAdmin(request, env);
  if (!isAdmin) {
    return jsonResponse({ ok: false, message: '需要家長管理權限。' }, 403);
  }

  const apiKey = env.YOUTUBE_API_KEY?.trim() ?? '';
  if (!apiKey) {
    return jsonResponse({ ok: false, message: 'Cloudflare 後端尚未設定 YOUTUBE_API_KEY。' }, 400);
  }

  const result = await testYouTubeKeyServer(apiKey);
  if (result.ok) {
    return jsonResponse({ ok: true });
  }
  return jsonResponse({ ok: false, message: result.message }, 400);
};
