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
import type { AppSettings, ContentSource, SyncCache, VideoItem } from './types';
import { filterVisibleVideos } from './utils/youtubeParser';

const STALE_SYNC_MS = 30 * 60 * 1000;

export function App() {
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [syncCache, setSyncCache] = useState<SyncCache>(() => loadSyncCache());
  const [selectedSourceId, setSelectedSourceId] = useState<string>('all');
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
      raw.push(...list);
    }
    return filterVisibleVideos(raw, settings);
  }, [allSourceVideos, enabledSources, settings]);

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

  const syncAllSources = useCallback(async () => {
    const current = settingsRef.current;
    const apiKey = current.apiKey.trim();
    const userSources = current.sources.filter((s) => !s.isDemo);
    if (!apiKey || userSources.length === 0) return;

    setIsSyncing(true);
    setSyncError(null);

    const nextMap: Record<string, VideoItem[]> = {};
    let firstError: string | null = null;

    for (const src of userSources) {
      try {
        nextMap[src.id] = await fetchVideosForSource(apiKey, src);
      } catch (err) {
        if (!firstError) {
          firstError = err instanceof Error ? err.message : '部分頻道同步失敗';
        }
      }
    }

    const now = Date.now();
    if (Object.keys(nextMap).length > 0) {
      setSyncCache((prev) => ({
        videosBySource: {
          ...prev.videosBySource,
          ...nextMap,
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
      updatedAt: now,
    }));
  }, []);

  // Auto-sync stale user sources in background on startup or when sources/key change
  const autoSyncedSignatureRef = useRef<string>('');
  useEffect(() => {
    const apiKey = settings.apiKey.trim();
    const userSources = settings.sources.filter((s) => s.enabled && !s.isDemo);
    if (!apiKey || userSources.length === 0) return;

    const missingCache = userSources.some((s) => !syncCache.videosBySource[s.id]);
    const isStale = Date.now() - syncCache.updatedAt > STALE_SYNC_MS;

    if (!missingCache && !isStale) return;

    const sig = `${apiKey.slice(-6)}:${userSources.map((s) => s.id).join(',')}:${Math.floor(
      Date.now() / 60000
    )}`;
    if (autoSyncedSignatureRef.current === sig) return;
    autoSyncedSignatureRef.current = sig;

    void syncAllSources();
  }, [settings.apiKey, settings.sources, syncCache.updatedAt, syncCache.videosBySource, syncAllSources]);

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
          videos={visibleVideos}
          selectedSourceId={effectiveSelectedSourceId}
          onSelectSource={setSelectedSourceId}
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
