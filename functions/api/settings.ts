import { jsonResponse, requireAdmin } from '../_lib/auth';
import { KV_KEYS, type Env } from '../_lib/types';
import { normalizeCloudSettings } from '../_lib/youtubeServer';
import type { AppSettings } from '../../src/types';

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const isAdmin = await requireAdmin(request, env);
  if (!isAdmin) {
    return jsonResponse({ ok: false, message: '需要家長管理權限先可以修改設定。' }, 403);
  }

  let body: { settings?: Partial<AppSettings> } = {};
  try {
    body = (await request.json()) as { settings?: Partial<AppSettings> };
  } catch {
    return jsonResponse({ ok: false, message: '設定資料格式錯誤。' }, 400);
  }

  if (!body.settings || typeof body.settings !== 'object') {
    return jsonResponse({ ok: false, message: '缺少設定物件。' }, 400);
  }

  let normalized: AppSettings;
  try {
    normalized = normalizeCloudSettings(body.settings);
  } catch (err) {
    return jsonResponse(
      { ok: false, message: err instanceof Error ? err.message : '設定驗證失敗' },
      400
    );
  }

  await env.KIDTUBE_KV.put(KV_KEYS.SETTINGS, JSON.stringify(normalized));
  return jsonResponse({ ok: true, settings: normalized });
};
