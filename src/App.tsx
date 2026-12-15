import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FamilyGate } from './components/FamilyGate';
import { KidHome } from './components/KidHome';
import { KidPlayer } from './components/KidPlayer';
import { ParentGate } from './components/ParentGate';
import { ParentPanel } from './components/ParentPanel';
import { DEMO_SOURCES, DEMO_VIDEOS_BY_SOURCE } from './data/demoData';
import { useAppFullscreen } from './hooks/useAppFullscreen';
import { useTvNavigation } from './hooks/useTvNavigation';
import {
  addCloudSource,
  fetchCloudAuthStatus,
  fetchCloudBootstrap,
  loginAdmin,
  loginFamily,
  logoutAdmin,
  logoutFamily,
  saveCloudSettings,
  testCloudYouTubeKey,
  triggerCloudSync,
  type CloudAuthStatus,
} from './services/cloudApi';
import {
  DEFAULT_SETTINGS,
  EMPTY_SYNC_CACHE,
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
  useTvNavigation();

  const [cloudChecking, setCloudChecking] = useState<boolean>(true);
  const [cloudStatus, setCloudStatus] = useState<CloudAuthStatus>({
    cloudMode: false,
    familyAuthenticated: false,
    adminAuthenticated: false,
    youtubeKeyConfigured: false,
  });

  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [syncCache, setSyncCache] = useState<SyncCache>(() => loadSyncCache());
  const [selectedSourceId, setSelectedSourceId] = useState<string>('all');
  const [shuffleSeed, setShuffleSeed] = useState<number>(() => Date.now());
  const [activeVideo, setActiveVideo] = useState<VideoItem | null>(null);
  const [showParentGate, setShowParentGate] = useState<boolean>(false);
  const [showParentPanel, setShowParentPanel] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);

  const cloudWriteQueueRef = useRef<Promise<unknown>>(Promise.resolve());
  const cloudSettingsSeqRef = useRef<number>(0);
  const lastBootstrapAtRef = useRef<number>(0);

  const enqueueCloudWrite = useCallback(<T,>(task: () => Promise<T>): Promise<T> => {
    const run = cloudWriteQueueRef.current.then(task, task);
    cloudWriteQueueRef.current = run.catch(() => undefined);
    return run;
  }, []);

  const canRunKidFullscreen =
    !cloudChecking &&
    (!cloudStatus.cloudMode || cloudStatus.familyAuthenticated) &&
    !showParentPanel;

  const {
    isFullscreen,
    isNativeFullscreenPwa,
    canUseFullscreenApi,
    toggleFullscreen,
  } = useAppFullscreen({
    autoEnable: settings.autoFullscreen && canRunKidFullscreen,
  });

  const settingsRef = useRef(settings);
  const cloudModeRef = useRef(cloudStatus.cloudMode);

  useEffect(() => {
    cloudModeRef.current = cloudStatus.cloudMode;
  }, [cloudStatus.cloudMode]);

  useEffect(() => {
    settingsRef.current = settings;
    if (!cloudChecking && !cloudStatus.cloudMode) {
      saveSettings(settings);
    }
    document.title = `${settings.appName} · 小朋友安全影片`;
  }, [cloudChecking, cloudStatus.cloudMode, settings]);

  useEffect(() => {
    if (!cloudChecking && !cloudStatus.cloudMode) {
      saveSyncCache(syncCache);
    }
  }, [cloudChecking, cloudStatus.cloudMode, syncCache]);

  const loadCloudBootstrapState = useCallback(async () => {
    const boot = await fetchCloudBootstrap();
    settingsRef.current = boot.settings;
    setSettings(boot.settings);
    setSyncCache(boot.cache);
    setSyncError(boot.syncError);
    lastBootstrapAtRef.current = Date.now();
    setCloudStatus((prev) => ({
      ...prev,
      cloudMode: true,
      familyAuthenticated: true,
      youtubeKeyConfigured: boot.youtubeKeyConfigured,
    }));
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const status = await fetchCloudAuthStatus();
        if (cancelled) return;
        setCloudStatus(status);
        if (status.cloudMode && status.familyAuthenticated) {
          try {
            const boot = await fetchCloudBootstrap();
            if (cancelled) return;
            settingsRef.current = boot.settings;
            setSettings(boot.settings);
            setSyncCache(boot.cache);
            setSyncError(boot.syncError);
            lastBootstrapAtRef.current = Date.now();
            setCloudStatus({
              ...status,
              youtubeKeyConfigured: boot.youtubeKeyConfigured,
            });
          } catch {
            if (cancelled) return;
            settingsRef.current = DEFAULT_SETTINGS;
            setSettings(DEFAULT_SETTINGS);
            setSyncCache(EMPTY_SYNC_CACHE);
            setCloudStatus({
              ...status,
              familyAuthenticated: false,
              adminAuthenticated: false,
            });
          }
        } else if (status.cloudMode) {
          settingsRef.current = DEFAULT_SETTINGS;
          setSettings(DEFAULT_SETTINGS);
          setSyncCache(EMPTY_SYNC_CACHE);
        }
      } catch {
        if (!cancelled) {
          setCloudStatus({
            cloudMode: false,
            familyAuthenticated: false,
            adminAuthenticated: false,
            youtubeKeyConfigured: false,
          });
        }
      } finally {
        if (!cancelled) {
          setCloudChecking(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (
      cloudChecking ||
      !cloudStatus.cloudMode ||
      !cloudStatus.familyAuthenticated ||
      showParentPanel ||
      activeVideo
    ) {
      return;
    }

    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastBootstrapAtRef.current < 10_000) return;
      void loadCloudBootstrapState().catch(() => {
        // Ignore transient background refresh failures
      });
    };

    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [
    activeVideo,
    cloudChecking,
    cloudStatus.cloudMode,
    cloudStatus.familyAuthenticated,
    loadCloudBootstrapState,
    showParentPanel,
  ]);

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

  const handleUpdateSettings = useCallback<
    React.Dispatch<React.SetStateAction<AppSettings>>
  >(
    (action) => {
      const nextSettings =
        typeof action === 'function' ? action(settingsRef.current) : action;
      settingsRef.current = nextSettings;
      setSettings(nextSettings);

      if (cloudModeRef.current) {
        cloudSettingsSeqRef.current += 1;
        const seq = cloudSettingsSeqRef.current;
        void enqueueCloudWrite(async () => {
          try {
            const res = await saveCloudSettings(nextSettings);
            if (cloudSettingsSeqRef.current === seq) {
              settingsRef.current = res.settings;
              setSettings(res.settings);
            }
            setSyncError(null);
          } catch (err) {
            setSyncError(err instanceof Error ? err.message : '雲端儲存設定失敗');
          }
        });
      }
    },
    [enqueueCloudWrite]
  );

  const syncSingleSource = useCallback(
    async (source: ContentSource) => {
      if (source.isDemo) return;

      if (cloudModeRef.current) {
        setIsSyncing(true);
        setSyncError(null);
        try {
          const res = await enqueueCloudWrite(() => triggerCloudSync(source.id));
          settingsRef.current = res.settings;
          setSettings(res.settings);
          setSyncCache(res.cache);
          setSyncError(res.error);
          lastBootstrapAtRef.current = Date.now();
        } catch (err) {
          setSyncError(err instanceof Error ? err.message : '雲端同步失敗');
        } finally {
          setIsSyncing(false);
        }
        return;
      }

      const apiKey = settingsRef.current.apiKey.trim();
      if (!apiKey) return;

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
    },
    [enqueueCloudWrite]
  );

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
    if (cloudModeRef.current) {
      setIsSyncing(true);
      setSyncError(null);
      try {
        const res = await enqueueCloudWrite(() => triggerCloudSync());
        settingsRef.current = res.settings;
        setSettings(res.settings);
        setSyncCache(res.cache);
        setSyncError(res.error);
        lastBootstrapAtRef.current = Date.now();
      } catch (err) {
        setSyncError(err instanceof Error ? err.message : '雲端同步失敗');
      } finally {
        setIsSyncing(false);
      }
      return;
    }

    await syncSourcesList(settingsRef.current.sources);
  }, [enqueueCloudWrite, syncSourcesList]);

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

  const handleCloudAddSource = useCallback(
    async (input: string): Promise<{ title: string }> => {
      setIsSyncing(true);
      setSyncError(null);
      try {
        const res = await enqueueCloudWrite(() => addCloudSource(input));
        settingsRef.current = res.settings;
        setSettings(res.settings);
        setSyncCache(res.cache);
        lastBootstrapAtRef.current = Date.now();
        return { title: res.source.title };
      } catch (err) {
        const msg = err instanceof Error ? err.message : '新增頻道失敗';
        setSyncError(msg);
        throw err;
      } finally {
        setIsSyncing(false);
      }
    },
    [enqueueCloudWrite]
  );

  const handleFamilyAuthSuccess = useCallback(async () => {
    const status = await fetchCloudAuthStatus();
    const boot = await fetchCloudBootstrap();
    settingsRef.current = boot.settings;
    setSettings(boot.settings);
    setSyncCache(boot.cache);
    setSyncError(boot.syncError);
    lastBootstrapAtRef.current = Date.now();
    setCloudStatus({
      ...status,
      cloudMode: true,
      familyAuthenticated: true,
      youtubeKeyConfigured: boot.youtubeKeyConfigured,
    });
  }, []);

  const handleCloudAdminLogin = useCallback(async (password: string) => {
    const res = await loginAdmin(password);
    if (res.ok) {
      setCloudStatus((prev) => ({ ...prev, adminAuthenticated: true }));
    }
    return res;
  }, []);

  const handleCloudLogoutAdmin = useCallback(async () => {
    try {
      await logoutAdmin();
    } finally {
      setCloudStatus((prev) => ({ ...prev, adminAuthenticated: false }));
      setShowParentPanel(false);
    }
  }, []);

  const handleCloudLogoutDevice = useCallback(async () => {
    try {
      await logoutFamily();
    } finally {
      setShowParentPanel(false);
      setShowParentGate(false);
      setActiveVideo(null);
      settingsRef.current = DEFAULT_SETTINGS;
      setSettings(DEFAULT_SETTINGS);
      setSyncCache(EMPTY_SYNC_CACHE);
      setSyncError(null);
      setCloudStatus((prev) => ({
        ...prev,
        familyAuthenticated: false,
        adminAuthenticated: false,
      }));
    }
  }, []);

  const handleOpenParentGate = useCallback(() => {
    setShowParentGate(true);
    if (cloudModeRef.current) {
      void fetchCloudAuthStatus()
        .then((status) => {
          setCloudStatus((prev) => ({
            ...prev,
            adminAuthenticated: status.adminAuthenticated,
            familyAuthenticated: status.familyAuthenticated,
            youtubeKeyConfigured: status.youtubeKeyConfigured,
          }));
        })
        .catch(() => {
          // Ignore transient status refresh failures
        });
    }
  }, []);

  // Smart per-source auto-sync in background for localStorage mode
  const autoSyncedSignatureRef = useRef<string>('');
  useEffect(() => {
    if (cloudChecking || cloudStatus.cloudMode) return;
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
  }, [
    cloudChecking,
    cloudStatus.cloudMode,
    settings.apiKey,
    settings.sources,
    syncCache,
    syncSourcesList,
  ]);

  if (cloudChecking) {
    return (
      <div className="app-boot-splash" role="status" aria-live="polite">
        <span style={{ fontSize: '2.6rem' }} aria-hidden="true">📺</span>
        <p>正在安全連線…</p>
      </div>
    );
  }

  if (cloudStatus.cloudMode && !cloudStatus.familyAuthenticated) {
    return (
      <FamilyGate
        onVerifyCode={loginFamily}
        onSuccess={handleFamilyAuthSuccess}
      />
    );
  }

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
          cloudMode={cloudStatus.cloudMode}
          youtubeKeyConfigured={cloudStatus.youtubeKeyConfigured}
          onUpdateSettings={handleUpdateSettings}
          onAddSourceAndSync={handleAddSourceAndSync}
          onCloudAddSource={cloudStatus.cloudMode ? handleCloudAddSource : undefined}
          onCloudTestKey={cloudStatus.cloudMode ? testCloudYouTubeKey : undefined}
          onCloudLogoutAdmin={cloudStatus.cloudMode ? handleCloudLogoutAdmin : undefined}
          onCloudLogoutDevice={cloudStatus.cloudMode ? handleCloudLogoutDevice : undefined}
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
          onOpenParentGate={handleOpenParentGate}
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
          cloudMode={cloudStatus.cloudMode}
          adminAuthenticated={cloudStatus.adminAuthenticated}
          onCloudAdminLogin={cloudStatus.cloudMode ? handleCloudAdminLogin : undefined}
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
