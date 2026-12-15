import { jsonResponse, requireAdmin } from '../../_lib/auth';
import { KV_KEYS, type Env } from '../../_lib/types';
import {
  buildServerSourceMeta,
  fetchVideosServer,
  getOrDefaultCache,
  getOrDefaultSettings,
  resolveSourceServer,
} from '../../_lib/youtubeServer';

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const isAdmin = await requireAdmin(request, env);
  if (!isAdmin) {
    return jsonResponse({ ok: false, message: '需要家長管理權限先可以新增來源。' }, 403);
  }

  const apiKey = env.YOUTUBE_API_KEY?.trim() ?? '';
  if (!apiKey) {
    return jsonResponse({ ok: false, message: '後端尚未設定 YOUTUBE_API_KEY。' }, 400);
  }

  let body: { input?: unknown } = {};
  try {
    body = (await request.json()) as { input?: unknown };
  } catch {
    return jsonResponse({ ok: false, message: '請提供 YouTube 網址或代號。' }, 400);
  }

  const input = typeof body.input === 'string' ? body.input.trim() : '';
  if (!input) {
    return jsonResponse({ ok: false, message: '請貼上 YouTube 頻道網址、@代號或播放清單連結。' }, 400);
  }

  const settings = await getOrDefaultSettings(env.KIDTUBE_KV);
  const cache = await getOrDefaultCache(env.KIDTUBE_KV);

  try {
    const resolved = await resolveSourceServer(apiKey, input, settings.sources.length);
    const duplicate = settings.sources.some(
      (s) => s.type === resolved.type && s.sourceId === resolved.sourceId
    );
    if (duplicate) {
      return jsonResponse(
        { ok: false, message: `「${resolved.title}」已經喺你嘅清單入面喇。` },
        409
      );
    }

    const videos = await fetchVideosServer(apiKey, resolved);
    const now = Date.now();
    const syncedSource = { ...resolved, lastSyncedAt: now };

    const nextSettings = {
      ...settings,
      apiKey: '',
      sources: [...settings.sources, syncedSource],
    };
    const nextCache = {
      videosBySource: {
        ...cache.videosBySource,
        [syncedSource.id]: videos,
      },
      sourceMeta: {
        ...(cache.sourceMeta ?? {}),
        [syncedSource.id]: buildServerSourceMeta(syncedSource, now),
      },
      updatedAt: now,
    };

    await Promise.all([
      env.KIDTUBE_KV.put(KV_KEYS.SETTINGS, JSON.stringify(nextSettings)),
      env.KIDTUBE_KV.put(KV_KEYS.CACHE, JSON.stringify(nextCache)),
    ]);

    return jsonResponse({
      ok: true,
      source: syncedSource,
      settings: nextSettings,
      cache: nextCache,
    });
  } catch (err) {
    return jsonResponse(
      { ok: false, message: err instanceof Error ? err.message : '加入來源失敗' },
      400
    );
  }
};
