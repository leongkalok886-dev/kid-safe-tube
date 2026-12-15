import { useRef, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Cloud,
  Download,
  Eye,
  EyeOff,
  Filter,
  FolderPlus,
  KeyRound,
  ListVideo,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldBan,
  Trash2,
  Tv,
  Upload,
} from 'lucide-react';
import type { AppSettings, ChannelSortOrder, ContentSource, VideoItem } from '../types';
import {
  exportSettingsJson,
  parseImportedSettings,
  SOURCE_ACCENT_COLORS,
} from '../services/storage';
import { resolveSourceFromInput, testApiKey } from '../services/youtubeApi';
import { formatViewCount } from '../utils/shuffle';
import { formatDuration } from '../utils/youtubeParser';
import './ParentPanel.css';

type ParentTab = 'sources' | 'videos' | 'settings' | 'guide';

interface ParentPanelProps {
  settings: AppSettings;
  effectiveSources: ContentSource[];
  allSourceVideos: Record<string, VideoItem[]>;
  isSyncing: boolean;
  lastSyncedAt: number;
  cloudMode?: boolean;
  youtubeKeyConfigured?: boolean;
  onUpdateSettings: (updater: (prev: AppSettings) => AppSettings) => void;
  onAddSourceAndSync: (source: ContentSource) => Promise<void>;
  onCloudAddSource?: (input: string) => Promise<{ title: string }>;
  onCloudTestKey?: () => Promise<{ ok: true } | { ok: false; message: string }>;
  onCloudLogoutAdmin?: () => Promise<void>;
  onCloudLogoutDevice?: () => Promise<void>;
  onSyncSource: (source: ContentSource) => Promise<void>;
  onSyncAll: () => Promise<void>;
  onClose: () => void;
}

export function ParentPanel({
  settings,
  effectiveSources,
  allSourceVideos,
  isSyncing,
  lastSyncedAt,
  cloudMode = false,
  youtubeKeyConfigured = false,
  onUpdateSettings,
  onAddSourceAndSync,
  onCloudAddSource,
  onCloudTestKey,
  onCloudLogoutAdmin,
  onCloudLogoutDevice,
  onSyncSource,
  onSyncAll,
  onClose,
}: ParentPanelProps) {
  const [activeTab, setActiveTab] = useState<ParentTab>('sources');

  // Sources tab state
  const [sourceInput, setSourceInput] = useState('');
  const [addingSource, setAddingSource] = useState(false);
  const [sourceMsg, setSourceMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Videos moderation tab state
  const [videoFilterSource, setVideoFilterSource] = useState<string>('all');
  const [videoListMode, setVideoListMode] = useState<'visible' | 'blocked'>('visible');
  const [videoSearch, setVideoSearch] = useState('');

  // Settings tab state
  const [apiKeyDraft, setApiKeyDraft] = useState(settings.apiKey);
  const [showApiKey, setShowApiKey] = useState(false);
  const [testingApi, setTestingApi] = useState(false);
  const [apiFeedback, setApiFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [pinDraft, setPinDraft] = useState(settings.parentLock.pin);
  const [pinFeedback, setPinFeedback] = useState<string | null>(null);
  const [exportIncludeKey, setExportIncludeKey] = useState(false);
  const [backupFeedback, setBackupFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleAddSource = async (e: React.FormEvent) => {
    e.preventDefault();
    setSourceMsg(null);

    const trimmed = sourceInput.trim();
    if (!trimmed) {
      setSourceMsg({ ok: false, text: '請貼上 YouTube 頻道網址、@代號或播放清單連結。' });
      return;
    }

    if (cloudMode) {
      if (!youtubeKeyConfigured) {
        setSourceMsg({
          ok: false,
          text: 'Cloudflare 後端尚未設定 YOUTUBE_API_KEY，請先於 Cloudflare Pages 環境變數加入。',
        });
        return;
      }
      if (!onCloudAddSource) return;

      setAddingSource(true);
      try {
        const added = await onCloudAddSource(trimmed);
        setSourceInput('');
        setSourceMsg({
          ok: true,
          text: `已成功加入「${added.title}」並同步至雲端，所有裝置都會自動更新！`,
        });
      } catch (err) {
        setSourceMsg({
          ok: false,
          text: err instanceof Error ? err.message : '加入失敗，請檢查連結格式。',
        });
      } finally {
        setAddingSource(false);
      }
      return;
    }

    if (!settings.apiKey.trim()) {
      setSourceMsg({
        ok: false,
        text: '請先喺「安全與設定」分頁輸入你嘅免費 YouTube Data API v3 Key。',
      });
      return;
    }

    setAddingSource(true);
    try {
      const resolved = await resolveSourceFromInput(
        settings.apiKey,
        trimmed,
        settings.sources.length
      );
      const duplicate = settings.sources.some(
        (s) => s.type === resolved.type && s.sourceId === resolved.sourceId
      );
      if (duplicate) {
        setSourceMsg({ ok: false, text: `「${resolved.title}」已經喺你嘅清單入面喇。` });
        setAddingSource(false);
        return;
      }

      await onAddSourceAndSync(resolved);
      setSourceInput('');
      setSourceMsg({
        ok: true,
        text: `已成功加入「${resolved.title}」並同步影片！`,
      });
    } catch (err) {
      setSourceMsg({
        ok: false,
        text: err instanceof Error ? err.message : '加入失敗，請檢查連結格式。',
      });
    } finally {
      setAddingSource(false);
    }
  };

  const handleTestAndSaveKey = async () => {
    if (cloudMode) {
      if (!onCloudTestKey) return;
      setTestingApi(true);
      setApiFeedback(null);
      const res = await onCloudTestKey();
      setTestingApi(false);
      if (res.ok) {
        setApiFeedback({
          ok: true,
          text: 'Cloudflare 後端 YouTube API 連線正常！',
        });
      } else {
        setApiFeedback({ ok: false, text: res.message });
      }
      return;
    }

    const trimmed = apiKeyDraft.trim();
    onUpdateSettings((prev) => ({ ...prev, apiKey: trimmed }));

    if (!trimmed) {
      setApiFeedback({ ok: false, text: '已清除 API Key。目前會維持使用試玩片單。' });
      return;
    }

    setTestingApi(true);
    setApiFeedback(null);
    const res = await testApiKey(trimmed);
    setTestingApi(false);

    if (res.ok) {
      setApiFeedback({
        ok: true,
        text: '連線成功！API Key 有效，可以去「頻道與清單」加入你嘅 YouTube 頻道同清單喇。',
      });
    } else {
      setApiFeedback({ ok: false, text: res.message });
    }
  };

  const handleSavePin = () => {
    if (!/^\d{4}$/.test(pinDraft)) {
      setPinFeedback('PIN 碼必須為 4 位數字（0–9）');
      return;
    }
    onUpdateSettings((prev) => ({
      ...prev,
      parentLock: { ...prev.parentLock, pin: pinDraft },
    }));
    setPinFeedback('已更新 4 位數 PIN 碼');
    window.setTimeout(() => setPinFeedback(null), 3000);
  };

  const handleExportJson = () => {
    const json = exportSettingsJson(settings, cloudMode ? false : exportIncludeKey);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kidsafetube-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupFeedback({ ok: true, text: '已匯出設定檔 JSON！' });
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const imported = parseImportedSettings(text);
      onUpdateSettings((prev) => ({
        ...imported,
        apiKey: cloudMode ? '' : imported.apiKey || prev.apiKey,
      }));
      if (!cloudMode && imported.apiKey) {
        setApiKeyDraft(imported.apiKey);
      }
      setPinDraft(imported.parentLock.pin);
      if (cloudMode && imported.sources.length > 0 && youtubeKeyConfigured) {
        void onSyncAll();
      }
      setBackupFeedback({
        ok: true,
        text: cloudMode
          ? `成功還原 ${imported.sources.length} 個頻道／清單並自動同步至雲端！`
          : `成功還原 ${imported.sources.length} 個頻道／清單及設定！`,
      });
    } catch (err) {
      setBackupFeedback({
        ok: false,
        text: err instanceof Error ? err.message : '匯入失敗',
      });
    }
  };

  const blockVideo = (video: VideoItem) => {
    onUpdateSettings((prev) => {
      if (prev.blockedVideoIds.includes(video.videoId)) return prev;
      return {
        ...prev,
        blockedVideoIds: [...prev.blockedVideoIds, video.videoId],
        blockedVideoMeta: {
          ...prev.blockedVideoMeta,
          [video.videoId]: {
            videoId: video.videoId,
            title: video.title,
            thumbnailUrl: video.thumbnailUrl,
            channelTitle: video.channelTitle,
            blockedAt: Date.now(),
          },
        },
      };
    });
  };

  const unblockVideo = (videoId: string) => {
    onUpdateSettings((prev) => {
      const nextMeta = { ...prev.blockedVideoMeta };
      delete nextMeta[videoId];
      return {
        ...prev,
        blockedVideoIds: prev.blockedVideoIds.filter((id) => id !== videoId),
        blockedVideoMeta: nextMeta,
      };
    });
  };

  // Build video list for Tab 2
  const blockedSet = new Set(settings.blockedVideoIds);
  const combinedModerationVideos: VideoItem[] = effectiveSources.flatMap((src) =>
    videoFilterSource === 'all' || videoFilterSource === src.id
      ? (allSourceVideos[src.id] ?? [])
      : []
  );

  const searchLower = videoSearch.trim().toLowerCase();
  const visibleModList = combinedModerationVideos.filter((v) => {
    if (blockedSet.has(v.videoId)) return false;
    if (!searchLower) return true;
    return (
      v.title.toLowerCase().includes(searchLower) ||
      v.channelTitle.toLowerCase().includes(searchLower)
    );
  });

  const blockedModList = settings.blockedVideoIds
    .map((id) => {
      const meta = settings.blockedVideoMeta[id];
      const live = combinedModerationVideos.find((v) => v.videoId === id);
      return {
        videoId: id,
        title: live?.title || meta?.title || `YouTube 影片 (${id})`,
        channelTitle: live?.channelTitle || meta?.channelTitle || '已封鎖影片',
        thumbnailUrl:
          live?.thumbnailUrl ||
          meta?.thumbnailUrl ||
          `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
        durationSeconds: live?.durationSeconds ?? 0,
      };
    })
    .filter((v) => {
      if (!searchLower) return true;
      return (
        v.title.toLowerCase().includes(searchLower) ||
        v.channelTitle.toLowerCase().includes(searchLower)
      );
    });

  return (
    <div className="parent-shell">
      <header className="parent-topbar">
        <div className="parent-topbar-inner">
          <div className="parent-heading-wrap">
            <div className="parent-heading-badge">
              <Settings size={22} />
            </div>
            <div>
              <h1 className="parent-heading">家長管理模式</h1>
              {cloudMode && (
                <div className="parent-cloud-pill">
                  <Cloud size={13} />
                  <span>雲端同步中（Cloudflare KV）· 所有裝置自動同步</span>
                </div>
              )}
            </div>
          </div>

          <button
            id="btn-exit-parent"
            type="button"
            className="btn-tactile btn-mint"
            onClick={onClose}
          >
            <ArrowLeft size={18} />
            <span>返去小朋友畫面</span>
          </button>
        </div>

        <nav className="parent-tabs-wrap" aria-label="家長設定分頁">
          <button
            id="tab-parent-sources"
            type="button"
            className={`parent-tab-btn ${activeTab === 'sources' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('sources')}
          >
            <ListVideo size={17} />
            <span>頻道與清單</span>
          </button>
          <button
            id="tab-parent-videos"
            type="button"
            className={`parent-tab-btn ${activeTab === 'videos' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('videos')}
          >
            <ShieldBan size={17} />
            <span>影片審核 ({settings.blockedVideoIds.length} 已封鎖)</span>
          </button>
          <button
            id="tab-parent-settings"
            type="button"
            className={`parent-tab-btn ${activeTab === 'settings' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('settings')}
          >
            <KeyRound size={17} />
            <span>安全與設定</span>
          </button>
          <button
            id="tab-parent-guide"
            type="button"
            className={`parent-tab-btn ${activeTab === 'guide' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('guide')}
          >
            <BookOpen size={17} />
            <span>安裝與教學</span>
          </button>
        </nav>
      </header>

      <main className="parent-main">
        {activeTab === 'sources' && (
          <>
            {((!cloudMode && !settings.apiKey) || (cloudMode && !youtubeKeyConfigured)) && (
              <div className="callout-banner">
                <p className="callout-banner-text">
                  {cloudMode ? (
                    <>
                      <strong>後端未設定 YouTube API Key：</strong>目前正使用內置「試玩兒歌片單」。
                      請於 Cloudflare Pages 環境變數設定 <code>YOUTUBE_API_KEY</code>。
                    </>
                  ) : (
                    <>
                      <strong>未設定 YouTube API Key：</strong>目前正使用內置「試玩兒歌片單」。
                      設定好免費 API Key 後，即可自由加入任何 YouTube 頻道同你嘅「不公開播放清單」！
                    </>
                  )}
                </p>
                <button
                  id="btn-go-settings-api"
                  type="button"
                  className="btn-tactile btn-sun"
                  onClick={() => setActiveTab('settings')}
                >
                  {cloudMode ? '檢查連線狀態' : '去設定 API Key'}
                </button>
              </div>
            )}

            <section className="parent-card">
              <h2 className="parent-card-title">
                <FolderPlus size={20} />
                <span>加入允許嘅頻道或播放清單</span>
              </h2>
              <p className="parent-card-desc">
                貼上 YouTube 頻道網址（如 <code>youtube.com/@SuperSimpleSongs</code>）、播放清單網址（如{' '}
                <code>youtube.com/playlist?list=PL...</code>），或者單條影片連結（會自動認出該頻道）。
                <br />
                小貼士：自己喺手機建立嘅同步清單記得設為「<strong>不公開 (Unlisted)</strong>」，先至同步到！
              </p>

              <form className="form-row" onSubmit={handleAddSource}>
                <input
                  id="input-youtube-source"
                  type="text"
                  className="text-input"
                  placeholder="貼上頻道網址、@代號 或 播放清單連結..."
                  value={sourceInput}
                  onChange={(e) => setSourceInput(e.target.value)}
                />
                <button
                  id="btn-add-source"
                  type="submit"
                  className="btn-tactile btn-sky"
                  disabled={addingSource}
                >
                  {addingSource ? <RefreshCw size={18} className="spin-icon" /> : <Plus size={18} />}
                  <span>{addingSource ? '解析中...' : '新增來源'}</span>
                </button>
              </form>

              {sourceMsg && (
                <div
                  className={`feedback-msg ${sourceMsg.ok ? 'feedback-msg--ok' : 'feedback-msg--err'}`}
                  role="status"
                >
                  {sourceMsg.text}
                </div>
              )}
            </section>

            <section className="parent-card">
              <div className="sources-header-row">
                <div>
                  <h2 className="parent-card-title">已加入嘅內容來源 ({effectiveSources.length})</h2>
                  <p className="parent-card-desc">
                    {lastSyncedAt > 0
                      ? `上次同步：${new Date(lastSyncedAt).toLocaleString('zh-HK')}`
                      : '開啟 APP 時會自動背景檢查更新'}
                  </p>
                </div>

                {settings.sources.length > 0 && (cloudMode ? youtubeKeyConfigured : Boolean(settings.apiKey)) && (
                  <button
                    id="btn-sync-all"
                    type="button"
                    className="btn-tactile btn-outline"
                    disabled={isSyncing}
                    onClick={onSyncAll}
                  >
                    <RefreshCw size={17} className={isSyncing ? 'spin-icon' : ''} />
                    <span>{isSyncing ? '同步緊...' : '立即全部同步'}</span>
                  </button>
                )}
              </div>

              {effectiveSources.length === 0 ? (
                <p className="parent-card-desc">
                  仲未有任何頻道或清單。你可以喺上面貼上 YouTube 連結，或者去「安全與設定」開啟試玩片單。
                </p>
              ) : (
                <div className="source-list">
                  {effectiveSources.map((src) => {
                    const count = (allSourceVideos[src.id] ?? []).length;
                    return (
                      <div key={src.id} className="source-item">
                        <div className="source-item-top">
                          <img
                            src={src.thumbnailUrl}
                            alt={src.title}
                            className="source-item-avatar"
                            style={{ borderColor: src.accentColor }}
                          />
                          <div className="source-item-info">
                            <div className="source-item-title-row">
                              <h3 className="source-item-title">{src.title}</h3>
                              <span
                                className={`source-type-tag ${
                                  src.type === 'playlist' ? 'source-type-tag--playlist' : ''
                                }`}
                              >
                                {src.type === 'channel' ? 'YouTube 頻道' : '播放清單'}
                              </span>
                              {src.isDemo && (
                                <span className="source-type-tag source-type-tag--demo">試玩範例</span>
                              )}
                            </div>
                            <p className="source-item-meta">
                              {src.type === 'channel'
                                ? `${
                                    (src.sortOrder ?? 'popular') === 'popular'
                                      ? '最熱門'
                                      : '最新'
                                  }頭 ${src.maxVideos} 條 · 已載入 ${count} 條影片`
                                : `播放清單 · 已載入 ${count} 條影片`}
                              {!src.enabled && ' · 已暫停顯示'}
                            </p>
                          </div>
                        </div>

                        {!src.isDemo ? (
                          <div className="source-item-controls">
                            <div className="color-dots" aria-label="選擇小朋友頭像框顏色">
                              {SOURCE_ACCENT_COLORS.map((hex) => (
                                <button
                                  key={hex}
                                  type="button"
                                  className={`color-dot-btn ${
                                    src.accentColor === hex ? 'is-selected' : ''
                                  }`}
                                  style={{ backgroundColor: hex }}
                                  aria-label={`設定顏色 ${hex}`}
                                  onClick={() =>
                                    onUpdateSettings((prev) => ({
                                      ...prev,
                                      sources: prev.sources.map((item) =>
                                        item.id === src.id ? { ...item, accentColor: hex } : item
                                      ),
                                    }))
                                  }
                                />
                              ))}
                            </div>

                            <div className="source-actions-group">
                              {src.type === 'channel' && (
                                <select
                                  className="mini-select"
                                  aria-label="頻道影片排序方式"
                                  value={src.sortOrder ?? 'popular'}
                                  onChange={(e) => {
                                    const nextOrder = e.target.value as ChannelSortOrder;
                                    const updated: ContentSource = {
                                      ...src,
                                      sortOrder: nextOrder,
                                    };
                                    onUpdateSettings((prev) => ({
                                      ...prev,
                                      sources: prev.sources.map((item) =>
                                        item.id === src.id ? updated : item
                                      ),
                                    }));
                                    if (cloudMode ? youtubeKeyConfigured : Boolean(settings.apiKey.trim())) {
                                      void onSyncSource(updated);
                                    }
                                  }}
                                >
                                  <option value="popular">最熱門</option>
                                  <option value="latest">最新發布</option>
                                </select>
                              )}

                              <select
                                className="mini-select"
                                aria-label="最多載入影片數量"
                                value={src.maxVideos}
                                onChange={(e) => {
                                  const nextMax = Number(e.target.value);
                                  const updated: ContentSource = {
                                    ...src,
                                    maxVideos: nextMax,
                                  };
                                  onUpdateSettings((prev) => ({
                                    ...prev,
                                    sources: prev.sources.map((item) =>
                                      item.id === src.id ? updated : item
                                    ),
                                  }));
                                  if (cloudMode ? youtubeKeyConfigured : Boolean(settings.apiKey.trim())) {
                                    void onSyncSource(updated);
                                  }
                                }}
                              >
                                <option value={15}>頭 15 條</option>
                                <option value={30}>頭 30 條</option>
                                <option value={50}>頭 50 條</option>
                                <option value={80}>頭 80 條</option>
                              </select>

                              <button
                                type="button"
                                className="mini-btn"
                                onClick={() =>
                                  onUpdateSettings((prev) => ({
                                    ...prev,
                                    sources: prev.sources.map((item) =>
                                      item.id === src.id ? { ...item, enabled: !item.enabled } : item
                                    ),
                                  }))
                                }
                              >
                                {src.enabled ? '顯示中' : '已隱藏'}
                              </button>

                              <button
                                type="button"
                                className="mini-btn"
                                disabled={isSyncing}
                                onClick={() => onSyncSource(src)}
                              >
                                <RefreshCw size={14} />
                                <span>同步</span>
                              </button>

                              <button
                                type="button"
                                className="mini-btn mini-btn--danger"
                                onClick={() =>
                                  onUpdateSettings((prev) => ({
                                    ...prev,
                                    sources: prev.sources.filter((item) => item.id !== src.id),
                                  }))
                                }
                              >
                                <Trash2 size={14} />
                                <span>移除</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="source-item-controls">
                            <span className="setting-hint">
                              試玩範例只作預覽，可於「安全與設定」關閉。
                            </span>
                            <button
                              type="button"
                              className="mini-btn"
                              onClick={() =>
                                onUpdateSettings((prev) => ({ ...prev, useDemoData: false }))
                              }
                            >
                              隱藏試玩片單
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}

        {activeTab === 'videos' && (
          <section className="parent-card">
            <h2 className="parent-card-title">
              <Filter size={20} />
              <span>單片審核與封鎖名單</span>
            </h2>
            <p className="parent-card-desc">
              如果頻道入面有個別影片唔適合小朋友，可以一鍵「隱藏／封鎖」，小朋友主頁就唔會再見到佢。
            </p>

            <div className="moderation-toolbar">
              <div className="segmented-pills">
                <button
                  id="btn-mod-tab-visible"
                  type="button"
                  className={`segmented-pill-btn ${videoListMode === 'visible' ? 'is-active' : ''}`}
                  onClick={() => setVideoListMode('visible')}
                >
                  頻道／清單影片 ({visibleModList.length})
                </button>
                <button
                  id="btn-mod-tab-blocked"
                  type="button"
                  className={`segmented-pill-btn ${videoListMode === 'blocked' ? 'is-active' : ''}`}
                  onClick={() => setVideoListMode('blocked')}
                >
                  已封鎖影片 ({blockedModList.length})
                </button>
              </div>

              <div className="form-row">
                {videoListMode === 'visible' && (
                  <select
                    className="select-input"
                    aria-label="篩選來源"
                    value={videoFilterSource}
                    onChange={(e) => setVideoFilterSource(e.target.value)}
                  >
                    <option value="all">全部來源</option>
                    {effectiveSources.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.title}
                      </option>
                    ))}
                  </select>
                )}
                <input
                  id="input-parent-video-search"
                  type="search"
                  className="text-input"
                  placeholder="搜尋影片標題（只限家長模式）..."
                  value={videoSearch}
                  onChange={(e) => setVideoSearch(e.target.value)}
                />
              </div>
            </div>

            {videoListMode === 'visible' ? (
              visibleModList.length === 0 ? (
                <p className="parent-card-desc">無符合條件嘅影片。</p>
              ) : (
                <div className="video-mod-list">
                  {visibleModList.map((video) => {
                    const viewText = formatViewCount(video.viewCount);
                    return (
                    <div key={`${video.sourceId}-${video.videoId}`} className="video-mod-row">
                      <div className="video-mod-thumb-wrap">
                        <img
                          src={video.thumbnailUrl}
                          alt={video.title}
                          className="video-mod-thumb"
                          loading="lazy"
                        />
                        <span className="video-mod-dur">
                          {formatDuration(video.durationSeconds)}
                        </span>
                      </div>

                      <div className="video-mod-info">
                        <h3 className="video-mod-title">{video.title}</h3>
                        <p className="video-mod-sub">
                          <span>{video.channelTitle}</span>
                          {viewText && <span>· {viewText}</span>}
                          {video.isLikelyShort && (
                            <span className="short-tag">Short / 短片（已自動過濾）</span>
                          )}
                        </p>
                      </div>

                      <button
                        id={`btn-block-${video.videoId}`}
                        type="button"
                        className="btn-tactile btn-danger-soft"
                        onClick={() => blockVideo(video)}
                      >
                        <ShieldBan size={16} />
                        <span>隱藏／封鎖</span>
                      </button>
                    </div>
                  );
                  })}
                </div>
              )
            ) : blockedModList.length === 0 ? (
              <p className="parent-card-desc">目前無封鎖任何個別影片。</p>
            ) : (
              <div className="video-mod-list">
                {blockedModList.map((video) => (
                  <div key={video.videoId} className="video-mod-row">
                    <div className="video-mod-thumb-wrap">
                      <img
                        src={video.thumbnailUrl}
                        alt={video.title}
                        className="video-mod-thumb"
                        loading="lazy"
                      />
                    </div>
                    <div className="video-mod-info">
                      <h3 className="video-mod-title">{video.title}</h3>
                      <p className="video-mod-sub">{video.channelTitle}</p>
                    </div>
                    <button
                      id={`btn-unblock-${video.videoId}`}
                      type="button"
                      className="btn-tactile btn-outline"
                      onClick={() => unblockVideo(video.videoId)}
                    >
                      <RotateCcw size={16} />
                      <span>恢復顯示</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {activeTab === 'settings' && (
          <>
            <section className="parent-card">
              <h2 className="parent-card-title">
                <KeyRound size={20} />
                <span>YouTube Data API v3 Key</span>
              </h2>
              {cloudMode ? (
                <>
                  <p className="parent-card-desc">
                    API Key 已經加密儲存在 <strong>Cloudflare 後端環境變數</strong>，唔會暴露喺手機或電視瀏覽器，全屋裝置安全共用同一份免費配額。
                  </p>
                  <div className="form-row">
                    <button
                      id="btn-test-cloud-key"
                      type="button"
                      className="btn-tactile btn-sky"
                      disabled={testingApi}
                      onClick={handleTestAndSaveKey}
                    >
                      {testingApi ? (
                        <RefreshCw size={18} className="spin-icon" />
                      ) : (
                        <CheckCircle2 size={18} />
                      )}
                      <span>{testingApi ? '測試中...' : '測試後端 YouTube 連線'}</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="parent-card-desc">
                    API Key 只會儲存在呢部裝置嘅瀏覽器內，唔會上傳去任何第三方伺服器。
                  </p>

                  <div className="form-row">
                    <div style={{ display: 'flex', flex: 1, minWidth: 220, gap: 8 }}>
                      <input
                        id="input-api-key"
                        type={showApiKey ? 'text' : 'password'}
                        className="text-input"
                        placeholder="貼上 AIzaSy... 開頭嘅 API Key"
                        value={apiKeyDraft}
                        onChange={(e) => setApiKeyDraft(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn-tactile btn-outline"
                        onClick={() => setShowApiKey((v) => !v)}
                        aria-label={showApiKey ? '隱藏 API Key' : '顯示 API Key'}
                      >
                        {showApiKey ? <EyeOff size={18} /> : <Eye size={18} />}
                      </button>
                    </div>

                    <button
                      id="btn-test-api-key"
                      type="button"
                      className="btn-tactile btn-sky"
                      disabled={testingApi}
                      onClick={handleTestAndSaveKey}
                    >
                      {testingApi ? (
                        <RefreshCw size={18} className="spin-icon" />
                      ) : (
                        <CheckCircle2 size={18} />
                      )}
                      <span>{testingApi ? '測試中...' : '儲存並測試連線'}</span>
                    </button>
                  </div>
                </>
              )}

              {apiFeedback && (
                <div
                  className={`feedback-msg ${
                    apiFeedback.ok ? 'feedback-msg--ok' : 'feedback-msg--err'
                  }`}
                >
                  {apiFeedback.text}
                </div>
              )}
            </section>

            <section className="parent-card">
              <h2 className="parent-card-title">影片過濾與小朋友介面</h2>

              <div className="setting-row">
                <div>
                  <div className="setting-label">自動過濾 YouTube Shorts（短片）</div>
                  <p className="setting-hint">
                    自動隱藏直度短片、#shorts 標籤及低於指定秒數嘅超短片段
                  </p>
                </div>
                <button
                  id="toggle-filter-shorts"
                  type="button"
                  role="switch"
                  aria-checked={settings.filterShorts}
                  className={`toggle-switch ${settings.filterShorts ? 'is-on' : ''}`}
                  onClick={() =>
                    onUpdateSettings((prev) => ({ ...prev, filterShorts: !prev.filterShorts }))
                  }
                >
                  <span className="toggle-knob" />
                </button>
              </div>

              {settings.filterShorts && (
                <div className="setting-row">
                  <div>
                    <div className="setting-label">最短影片時長門檻</div>
                    <p className="setting-hint">低於呢個秒數會被視為 Shorts 並隱藏</p>
                  </div>
                  <select
                    id="select-min-duration"
                    className="mini-select"
                    value={settings.minDurationSeconds}
                    onChange={(e) =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        minDurationSeconds: Number(e.target.value),
                      }))
                    }
                  >
                    <option value={61}>61 秒（推薦）</option>
                    <option value={90}>90 秒（過濾短片預告）</option>
                    <option value={180}>3 分鐘以上</option>
                  </select>
                </div>
              )}

              <div className="setting-row">
                <div>
                  <div className="setting-label">純大圖模式（隱藏影片標題文字）</div>
                  <p className="setting-hint">適合 2 歲未識字幼兒，畫面淨係顯示特大縮圖</p>
                </div>
                <button
                  id="toggle-hide-titles"
                  type="button"
                  role="switch"
                  aria-checked={settings.hideTitlesForKid}
                  className={`toggle-switch ${settings.hideTitlesForKid ? 'is-on' : ''}`}
                  onClick={() =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      hideTitlesForKid: !prev.hideTitlesForKid,
                    }))
                  }
                >
                  <span className="toggle-knob" />
                </button>
              </div>

              <div className="setting-row">
                <div>
                  <div className="setting-label">全應用程式自動全螢幕模式</div>
                  <p className="setting-hint">
                    開啟後，小朋友喺主頁同播片期間都會自動隱藏系統上下狀態列，睇完返主頁亦唔會退出全螢幕
                  </p>
                </div>
                <button
                  id="toggle-auto-fullscreen"
                  type="button"
                  role="switch"
                  aria-checked={settings.autoFullscreen}
                  className={`toggle-switch ${settings.autoFullscreen ? 'is-on' : ''}`}
                  onClick={() =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      autoFullscreen: !prev.autoFullscreen,
                    }))
                  }
                >
                  <span className="toggle-knob" />
                </button>
              </div>

              <div className="setting-row">
                <div>
                  <div className="setting-label">顯示內置「試玩兒歌片單」</div>
                  <p className="setting-hint">當你加好自己頻道之後，可以熄咗試玩片單</p>
                </div>
                <button
                  id="toggle-demo-mode"
                  type="button"
                  role="switch"
                  aria-checked={settings.useDemoData}
                  className={`toggle-switch ${settings.useDemoData ? 'is-on' : ''}`}
                  onClick={() =>
                    onUpdateSettings((prev) => ({ ...prev, useDemoData: !prev.useDemoData }))
                  }
                >
                  <span className="toggle-knob" />
                </button>
              </div>

              <div className="setting-row">
                <div>
                  <div className="setting-label">APP 頂部名稱</div>
                  <p className="setting-hint">例如改做小朋友花名「BB 睇片區」</p>
                </div>
                <input
                  id="input-app-name"
                  type="text"
                  className="text-input"
                  style={{ maxWidth: 190, minWidth: 140 }}
                  value={settings.appName}
                  maxLength={20}
                  onChange={(e) =>
                    onUpdateSettings((prev) => ({ ...prev, appName: e.target.value || '乖乖睇' }))
                  }
                />
              </div>
            </section>

            <section className="parent-card">
              <h2 className="parent-card-title">家長鎖設定</h2>

              <div className="segmented-pills">
                <button
                  id="btn-lock-mode-math"
                  type="button"
                  className={`segmented-pill-btn ${
                    settings.parentLock.mode === 'math' ? 'is-active' : ''
                  }`}
                  onClick={() =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      parentLock: { ...prev.parentLock, mode: 'math' },
                    }))
                  }
                >
                  隨機算術題（唔使記密碼）
                </button>
                <button
                  id="btn-lock-mode-pin"
                  type="button"
                  className={`segmented-pill-btn ${
                    settings.parentLock.mode === 'pin' ? 'is-active' : ''
                  }`}
                  onClick={() =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      parentLock: { ...prev.parentLock, mode: 'pin' },
                    }))
                  }
                >
                  4 位數 PIN 碼
                </button>
              </div>

              {settings.parentLock.mode === 'pin' && (
                <div className="form-row">
                  <input
                    id="input-new-pin"
                    type="tel"
                    inputMode="numeric"
                    maxLength={4}
                    className="text-input"
                    style={{ maxWidth: 180, minWidth: 140 }}
                    placeholder="4 位數字 PIN"
                    value={pinDraft}
                    onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  />
                  <button
                    id="btn-save-pin"
                    type="button"
                    className="btn-tactile btn-outline"
                    onClick={handleSavePin}
                  >
                    更新 PIN 碼
                  </button>
                </div>
              )}

              {pinFeedback && <div className="feedback-msg feedback-msg--ok">{pinFeedback}</div>}
            </section>

            <section className="parent-card">
              <h2 className="parent-card-title">設定檔備份與還原</h2>
              <p className="parent-card-desc">
                {cloudMode
                  ? '你可以將雲端片單匯出成 JSON 備份，或者將舊裝置匯出嘅 JSON 檔案一鍵匯入同步去所有設備。'
                  : '設定儲存在本機瀏覽器。換新平板或清瀏覽器資料前，建議匯出 JSON 備份。'}
              </p>

              {!cloudMode && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: '0.9rem' }}>
                  <input
                    id="chk-export-include-key"
                    type="checkbox"
                    checked={exportIncludeKey}
                    onChange={(e) => setExportIncludeKey(e.target.checked)}
                  />
                  <span>匯出時一併包含我嘅 YouTube API Key（只限自己保存）</span>
                </label>
              )}

              <div className="form-row">
                <button
                  id="btn-export-settings"
                  type="button"
                  className="btn-tactile btn-outline"
                  onClick={handleExportJson}
                >
                  <Download size={17} />
                  <span>匯出設定檔 (.json)</span>
                </button>
                <button
                  id="btn-import-settings"
                  type="button"
                  className="btn-tactile btn-outline"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={17} />
                  <span>從檔案匯入還原</span>
                </button>
                <input
                  ref={fileInputRef}
                  id="input-import-settings"
                  type="file"
                  accept="application/json,.json"
                  style={{ display: 'none' }}
                  onChange={handleImportJson}
                />
              </div>

              {backupFeedback && (
                <div
                  className={`feedback-msg ${
                    backupFeedback.ok ? 'feedback-msg--ok' : 'feedback-msg--err'
                  }`}
                >
                  {backupFeedback.text}
                </div>
              )}
            </section>

            {cloudMode && (
              <section className="parent-card">
                <h2 className="parent-card-title">
                  <LogOut size={20} />
                  <span>雲端安全性與裝置授權</span>
                </h2>
                <p className="parent-card-desc">
                  如果部機預備交畀小朋友長用，可以登出家長管理權限（唔影響睇片，但之後改設定需要再輸入家長管理密碼）。
                </p>
                <div className="form-row">
                  {onCloudLogoutAdmin && (
                    <button
                      id="btn-logout-admin"
                      type="button"
                      className="btn-tactile btn-outline"
                      onClick={() => void onCloudLogoutAdmin()}
                    >
                      <LogOut size={16} />
                      <span>鎖定／登出家長管理權限</span>
                    </button>
                  )}
                  {onCloudLogoutDevice && (
                    <button
                      id="btn-logout-device"
                      type="button"
                      className="btn-tactile btn-danger-soft"
                      onClick={() => void onCloudLogoutDevice()}
                    >
                      <LogOut size={16} />
                      <span>解除呢部裝置嘅家庭授權</span>
                    </button>
                  )}
                </div>
              </section>
            )}
          </>
        )}

        {activeTab === 'guide' && (
          <>
            <section className="parent-card">
              <h2 className="parent-card-title">1. 點樣免費申請 YouTube Data API v3 Key（約 3 分鐘）</h2>
              <ol className="guide-steps">
                <li>
                  用電腦或手機打開 <strong>Google Cloud Console</strong>（console.cloud.google.com）並登入 Google 帳戶。
                </li>
                <li>
                  撳頂部建立一個新專案（例如改名做 <span className="guide-code">KidSafeTube</span>）。
                </li>
                <li>
                  喺左邊選單揀 <strong>API 和服務 → 資料庫</strong>，搜尋並啟用{' '}
                  <strong>YouTube Data API v3</strong>。
                </li>
                <li>
                  再入 <strong>憑證 → + 建立憑證 → API 金鑰</strong>，複製條{' '}
                  <span className="guide-code">AIzaSy...</span> 開頭嘅金鑰。
                </li>
                <li>
                  番嚟呢個 APP 嘅「安全與設定」貼上並測試連線就搞掂！每日免費 10,000 配額，屋企睇片極少用超過 50 配額。
                </li>
              </ol>
            </section>

            <section className="parent-card">
              <h2 className="parent-card-title">2. 喺自己手機「遙距」加片畀小朋友睇</h2>
              <ol className="guide-steps">
                <li>
                  喺你自己部手機開 YouTube，建立一個播放清單（例如「BB 每日精選」）。
                </li>
                <li>
                  將播放清單嘅私隱權設為「<strong>不公開（Unlisted）</strong>」—— 街外人搜尋唔到，但呢個 APP 讀得到！
                </li>
                <li>
                  複製呢條播放清單連結，喺你自己手機打開呢個網站入「家長模式 → 頻道與清單」加入一次。
                </li>
                <li>
                  以後你平時喺自己手機碌到好睇嘅兒歌／故事片，只要撳「儲存」落呢條清單，小朋友部平板同 Chromecast 打開就會自動同步出現！
                </li>
              </ol>
            </section>

            <section className="parent-card">
              <h2 className="parent-card-title">3. 加去 Android 主畫面變成獨立全螢幕 APP</h2>
              <ol className="guide-steps">
                <li>
                  喺小朋友部 Android 手機／平板用 <strong>Google Chrome</strong> 打開你嘅私人網址。
                </li>
                <li>
                  撳右上角 <strong>⋮ 選單 → 加到主畫面（Add to Home screen）／ 安裝應用程式</strong>。
                </li>
                <li>
                  以後從桌面撳小熊圖示打開，就會係隱藏上下狀態列嘅全螢幕獨立 APP！（如果你之前已裝過舊版圖示，建議先長按刪除舊捷徑，再重新用 Chrome 安裝一次，等 Android 套用原生全螢幕設定；如只匯出設定檔 JSON 再匯入即可保留片單。）
                </li>
              </ol>
            </section>

            <section className="parent-card">
              <h2 className="parent-card-title">4. 防小朋友撳系統 Home 掣走去開原版 YouTube</h2>
              <ol className="guide-steps">
                <li>
                  喺 Android 系統「設定 → 安全性（或私隱）→ <strong>固定應用程式（App Pinning）</strong>」開啟功能，並剔選「取消固定前先要求輸入密碼／PIN」。
                </li>
                <li>
                  開好「乖乖睇」交畀小朋友之前，喺 Android 最近使用程式畫面撳頂部圖示揀「<strong>固定</strong>」。
                </li>
                <li>
                  咁樣小朋友點撳 Home 掣、返回掣、甚至重啟通知列都走唔出呢個安全 APP，真正做到滴水不漏！
                </li>
              </ol>
            </section>

            <section className="parent-card">
              <h2 className="parent-card-title">
                <Tv size={20} />
                <span>5. 喺 Chromecast with Google TV 電視安裝與使用</span>
              </h2>
              <ol className="guide-steps">
                <li>
                  喺 Chromecast with Google TV 嘅 Google Play 搜尋並安裝電視瀏覽器（推薦免費嘅 <strong>TV Bro</strong> 或 <strong>BrowseHere</strong>）。
                </li>
                <li>
                  打開瀏覽器輸入你嘅私人網址（例如 <span className="guide-code">https://tv88.youtubepremiumn.com</span>），並將佢加做書籤／首頁，設為全螢幕瀏覽。
                </li>
                <li>
                  第一次打開時用遙控器輸入一次「<strong>8 位數家庭存取碼</strong>」，之後部電視就會記住授權。
                </li>
                <li>
                  日常用遙控器：<strong>上／下／左／右方向鍵</strong> 揀頻道或影片、按 <strong>OK 掣</strong> 播片或暫停、按 <strong>返回鍵</strong> 返主頁揀下一條片！
                </li>
              </ol>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
