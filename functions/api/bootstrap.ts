import { jsonResponse, requireFamily } from '../_lib/auth';
import type { Env } from '../_lib/types';
import {
  doesSourceNeedSyncServer,
  getOrDefaultCache,
  getOrDefaultSettings,
  syncSourcesOnServer,
} from '../_lib/youtubeServer';

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const hasFamily = await requireFamily(request, env);
  if (!hasFamily) {
    return jsonResponse({ ok: false, message: '未授權存取，請輸入家庭存取碼。' }, 401);
  }

  let settings = await getOrDefaultSettings(env.KIDTUBE_KV);
  let cache = await getOrDefaultCache(env.KIDTUBE_KV);
  let syncError: string | null = null;

  const hasYoutubeKey = Boolean(env.YOUTUBE_API_KEY?.trim());
  const userSources = settings.sources.filter((s) => s.enabled && !s.isDemo);

  if (hasYoutubeKey && userSources.length > 0) {
    const now = Date.now();
    const missingSources = userSources.filter((s) => !cache.videosBySource[s.id]);
    const staleSources = userSources.filter(
      (s) => Boolean(cache.videosBySource[s.id]) && doesSourceNeedSyncServer(s, cache, now)
    );

    if (missingSources.length > 0) {
      const synced = await syncSourcesOnServer(env, settings, cache, missingSources);
      settings = synced.settings;
      cache = synced.cache;
      syncError = synced.error;
    }

    if (staleSources.length > 0) {
      context.waitUntil(
        syncSourcesOnServer(env, settings, cache, staleSources).catch(() => undefined)
      );
    }
  }

  return jsonResponse({
    settings,
    cache,
    youtubeKeyConfigured: hasYoutubeKey,
    syncError,
  });
};
