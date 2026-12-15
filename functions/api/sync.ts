import { jsonResponse, requireAdmin } from '../_lib/auth';
import type { Env } from '../_lib/types';
import {
  getOrDefaultCache,
  getOrDefaultSettings,
  syncSourcesOnServer,
} from '../_lib/youtubeServer';

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const isAdmin = await requireAdmin(request, env);
  if (!isAdmin) {
    return jsonResponse({ ok: false, message: '需要家長管理權限先可以手動同步。' }, 403);
  }

  let body: { sourceId?: unknown } = {};
  try {
    body = (await request.json()) as { sourceId?: unknown };
  } catch {
    body = {};
  }

  const settings = await getOrDefaultSettings(env.KIDTUBE_KV);
  const cache = await getOrDefaultCache(env.KIDTUBE_KV);

  const sourceId = typeof body.sourceId === 'string' ? body.sourceId.trim() : '';
  const targets = sourceId
    ? settings.sources.filter((s) => s.id === sourceId && !s.isDemo)
    : settings.sources.filter((s) => !s.isDemo);

  const synced = await syncSourcesOnServer(env, settings, cache, targets);
  return jsonResponse({
    ok: synced.error === null,
    settings: synced.settings,
    cache: synced.cache,
    error: synced.error,
  });
};
