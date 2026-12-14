import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KidHome } from './components/KidHome';
import { KidPlayer } from './components/KidPlayer';
import { ParentGate } from './components/ParentGate';
import { ParentPanel } from './components/ParentPanel';
import { DEMO_SOURCES, DEMO_VIDEOS_BY_SOURCE } from './data/demoData';
import { useAppFullscreen } from './hooks/useAppFullscreen';
import {
  loadSettings,
  loadSyncCache,
  saveSettings,
  saveSyncCache,
} from './services/storage';
import { fetchVideosForSource } from './services/youtubeApi';
import type {
  AppSettings,
  ContentSource,
  SourceSyncMeta,
  SyncCache,
  VideoItem,
} from './types';
import { shuffleVideos } from './utils/shuffle';
import { filterVisibleVideos } from './utils/youtubeParser';

const PLAYLIST_STALE_MS = 15 * 60 * 1000;
const CHANNEL_POPULAR_STALE_MS = 24 * 60 * 60 * 1000;
const CHANNEL_LATEST_STALE_MS = 30 * 60 * 1000;

function buildSourceMetaEntry(source: ContentSource, syncedAt: number): SourceSyncMeta {
  return {
    syncedAt,
    sortOrder: source.type === 'channel' ? (source.sortOrder ?? 'popular') : undefined,
    maxVideos: source.maxVideos,
  };
}

function doesSourceNeedSync(source: ContentSource, cache: SyncCache, now: number): boolean {
  if (source.isDemo) return false;
  if (!cache.videosBySource[source.id]) return true;

  const meta = cache.sourceMeta?.[source.id];
  if (!meta) return true; // Forces clean migration from legacy cache to Top 30 popular

  if (source.type === 'channel' && meta.sortOrder !== (source.sortOrder ?? 'popular')) {
    return true;
  }
  if (meta.maxVideos !== source.maxVideos) {
    return true;
  }

  const threshold =
    source.type === 'playlist'
      ? PLAYLIST_STALE_MS
      : (source.sortOrder ?? 'popular') === 'popular'
        ? CHANNEL_POPULAR_STALE_MS
        : CHANNEL_LATEST_STALE_MS;

  return now - meta.syncedAt > threshold;
}

export function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [syncCache, setSyncCache] = useState<SyncCache>(() => loadSyncCache());
  const [selectedSourceId, setSelectedSourceId] = useState<string>('all');
  const [shuffleSeed, setShuffleSeed] = useState<number>(() => Date.now());
  const [activeVideo, setActiveVideo] = useState<VideoItem | null>(null);
  const [showParentGate, setShowParentGate] = useState<boolean>(false);
  const [showParentPanel, setShowParentPanel] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const {
    isFullscreen,
    isNativeFullscreenPwa,
    canUseFullscreenApi,
    toggleFullscreen,
  } = useAppFullscreen({
    autoEnable: settings.autoFullscreen && !showParentPanel,
  });

  const settingsRef = useRef(settings);

  useEffect(() => {
    settingsRef.current = settings;
    saveSettings(settings);
    document.title = `${settings.appName} · 小朋友安全影片`;
  }, [settings]);

  useEffect(() => {
    saveSyncCache(syncCache);
  }, [syncCache]);

  const effectiveSources = useMemo<ContentSource[]>(() => {
    if (settings.useDemoData) {
      return [...settings.sources, ...DEMO_SOURCES];
    }
    return settings.sources;
  }, [settings.sources, settings.useDemoData]);

  const enabledSources = useMemo(
    () => effectiveSources.filter((src) => src.enabled),
    [effectiveSources]
  );

  const effectiveSelectedSourceId = useMemo(
    () =>
      selectedSourceId === 'all' || enabledSources.some((src) => src.id === selectedSourceId)
        ? selectedSourceId
        : 'all',
    [enabledSources, selectedSourceId]
  );

  const allSourceVideos = useMemo<Record<string, VideoItem[]>>(() => {
    if (settings.useDemoData) {
      return {
        ...DEMO_VIDEOS_BY_SOURCE,
        ...syncCache.videosBySource,
      };
    }
    return syncCache.videosBySource;
  }, [settings.useDemoData, syncCache.videosBySource]);

  const visibleVideos = useMemo<VideoItem[]>(() => {
    const raw: VideoItem[] = [];
    for (const src of enabledSources) {
      const list = allSourceVideos[src.id] ?? [];
      const filtered = filterVisibleVideos(list, settings).slice(0, src.maxVideos);
      raw.push(...filtered);
    }
    return raw;
  }, [allSourceVideos, enabledSources, settings]);

  const shuffledAllVideos = useMemo(
    () => shuffleVideos(visibleVideos, shuffleSeed),
    [visibleVideos, shuffleSeed]
  );

  const displayedVideos = useMemo(() => {
    if (effectiveSelectedSourceId === 'all') {
      return shuffledAllVideos;
    }
    return visibleVideos.filter((v) => v.sourceId === effectiveSelectedSourceId);
  }, [effectiveSelectedSourceId, shuffledAllVideos, visibleVideos]);

  const handleReshuffle = useCallback(() => {
    setShuffleSeed((prev) => {
      const next = (Date.now() ^ Math.floor(Math.random() * 0x7fffffff)) >>> 0;
      return next === prev ? prev + 1 : next;
    });
  }, []);

  const handleSelectSource = useCallback(
    (sourceId: string) => {
      if (sourceId === 'all' && effectiveSelectedSourceId === 'all') {
        handleReshuffle();
        return;
      }
      setSelectedSourceId(sourceId);
    },
    [effectiveSelectedSourceId, handleReshuffle]
  );

  const syncSingleSource = useCallback(async (source: ContentSource) => {
    const apiKey = settingsRef.current.apiKey.trim();
    if (!apiKey || source.isDemo) return;

    setIsSyncing(true);
    setSyncError(null);
    try {
      const videos = await fetchVideosForSource(apiKey, source);
      const now = Date.now();
      setSyncCache((prev) => ({
        videosBySource: {
          ...prev.videosBySource,
          [source.id]: videos,
        },
        sourceMeta: {
          ...(prev.sourceMeta ?? {}),
          [source.id]: buildSourceMetaEntry(source, now),
        },
        updatedAt: now,
      }));
      setSettings((prev) => ({
        ...prev,
        sources: prev.sources.map((s) =>
          s.id === source.id ? { ...s, lastSyncedAt: now } : s
        ),
      }));
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : '同步失敗');
    } finally {
      setIsSyncing(false);
    }
  }, []);

  const syncSourcesList = useCallback(async (sourcesToSync: ContentSource[]) => {
    const apiKey = settingsRef.current.apiKey.trim();
    const validSources = sourcesToSync.filter((s) => !s.isDemo);
    if (!apiKey || validSources.length === 0) return;

    setIsSyncing(true);
    setSyncError(null);

    const nextMap: Record<string, VideoItem[]> = {};
    const nextMeta: Record<string, SourceSyncMeta> = {};
    let firstError: string | null = null;
    const now = Date.now();

    for (const src of validSources) {
      try {
        nextMap[src.id] = await fetchVideosForSource(apiKey, src);
        nextMeta[src.id] = buildSourceMetaEntry(src, now);
      } catch (err) {
        if (!firstError) {
          firstError = err instanceof Error ? err.message : '部分頻道同步失敗';
        }
      }
    }

    if (Object.keys(nextMap).length > 0) {
      setSyncCache((prev) => ({
        videosBySource: {
          ...prev.videosBySource,
          ...nextMap,
        },
        sourceMeta: {
          ...(prev.sourceMeta ?? {}),
          ...nextMeta,
        },
        updatedAt: now,
      }));
      setSettings((prev) => ({
        ...prev,
        sources: prev.sources.map((s) =>
          nextMap[s.id] ? { ...s, lastSyncedAt: now } : s
        ),
      }));
    }

    if (firstError) {
      setSyncError(firstError);
    }
    setIsSyncing(false);
  }, []);

  const syncAllSources = useCallback(async () => {
    await syncSourcesList(settingsRef.current.sources);
  }, [syncSourcesList]);

  const handleAddSourceAndSync = useCallback(async (source: ContentSource) => {
    const apiKey = settingsRef.current.apiKey.trim();
    const videos = await fetchVideosForSource(apiKey, source);
    const now = Date.now();
    const syncedSource: ContentSource = { ...source, lastSyncedAt: now };

    setSettings((prev) => ({
      ...prev,
      sources: [...prev.sources, syncedSource],
    }));
    setSyncCache((prev) => ({
      videosBySource: {
        ...prev.videosBySource,
        [source.id]: videos,
      },
      sourceMeta: {
        ...(prev.sourceMeta ?? {}),
        [source.id]: buildSourceMetaEntry(syncedSource, now),
      },
      updatedAt: now,
    }));
  }, []);

  // Smart per-source auto-sync in background (including one-time migration to popular channel sorting)
  const autoSyncedSignatureRef = useRef<string>('');
  useEffect(() => {
    const apiKey = settings.apiKey.trim();
    const userSources = settings.sources.filter((s) => s.enabled && !s.isDemo);
    if (!apiKey || userSources.length === 0) return;

    const now = Date.now();
    const staleSources = userSources.filter((src) =>
      doesSourceNeedSync(src, syncCache, now)
    );
    if (staleSources.length === 0) return;

    const sig = `${apiKey.slice(-6)}:${staleSources
      .map((s) => `${s.id}:${s.sortOrder ?? 'popular'}:${s.maxVideos}`)
      .join(',')}:${Math.floor(now / 60000)}`;
    if (autoSyncedSignatureRef.current === sig) return;
    autoSyncedSignatureRef.current = sig;

    void syncSourcesList(staleSources);
  }, [settings.apiKey, settings.sources, syncCache, syncSourcesList]);

  const isDemoVisible =
    settings.useDemoData && DEMO_SOURCES.some((s) => s.enabled);

  return (
    <>
      {showParentPanel ? (
        <ParentPanel
          settings={settings}
          effectiveSources={effectiveSources}
          allSourceVideos={allSourceVideos}
          isSyncing={isSyncing}
          lastSyncedAt={syncCache.updatedAt}
          onUpdateSettings={setSettings}
          onAddSourceAndSync={handleAddSourceAndSync}
          onSyncSource={syncSingleSource}
          onSyncAll={syncAllSources}
          onClose={() => setShowParentPanel(false)}
        />
      ) : (
        <KidHome
          appName={settings.appName}
          sources={enabledSources}
          videos={displayedVideos}
          selectedSourceId={effectiveSelectedSourceId}
          onSelectSource={handleSelectSource}
          onReshuffle={handleReshuffle}
          onSelectVideo={setActiveVideo}
          onOpenParentGate={() => setShowParentGate(true)}
          hideTitlesForKid={settings.hideTitlesForKid}
          isDemoMode={isDemoVisible}
          isSyncing={isSyncing}
          syncError={syncError}
          isFullscreen={isFullscreen}
          isNativeFullscreenPwa={isNativeFullscreenPwa}
          canUseFullscreenApi={canUseFullscreenApi}
          onToggleFullscreen={toggleFullscreen}
        />
      )}

      {showParentGate && (
        <ParentGate
          lockConfig={settings.parentLock}
          onUnlock={() => {
            setShowParentGate(false);
            setShowParentPanel(true);
          }}
          onCancel={() => setShowParentGate(false)}
        />
      )}

      {activeVideo && (
        <KidPlayer
          key={activeVideo.videoId}
          video={activeVideo}
          onClose={() => setActiveVideo(null)}
          isFullscreen={isFullscreen}
          isNativeFullscreenPwa={isNativeFullscreenPwa}
          canUseFullscreenApi={canUseFullscreenApi}
          onToggleFullscreen={toggleFullscreen}
        />
      )}
    </>
  );
}

export default App;
