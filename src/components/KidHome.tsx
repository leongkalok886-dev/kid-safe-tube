import { AlertCircle, Lock, Maximize, Minimize, Play, RefreshCw, Shuffle, Sparkles } from 'lucide-react';
import type { ContentSource, VideoItem } from '../types';
import { assetUrl } from '../utils/assetUrl';
import { formatDuration } from '../utils/youtubeParser';
import './KidHome.css';

interface KidHomeProps {
  appName: string;
  sources: ContentSource[];
  videos: VideoItem[];
  selectedSourceId: string;
  onSelectSource: (sourceId: string) => void;
  onReshuffle: () => void;
  onSelectVideo: (video: VideoItem) => void;
  onOpenParentGate: () => void;
  hideTitlesForKid: boolean;
  isDemoMode: boolean;
  isSyncing: boolean;
  syncError: string | null;
  isFullscreen: boolean;
  isNativeFullscreenPwa: boolean;
  canUseFullscreenApi: boolean;
  onToggleFullscreen: () => void;
}

export function KidHome({
  appName,
  sources,
  videos,
  selectedSourceId,
  onSelectSource,
  onReshuffle,
  onSelectVideo,
  onOpenParentGate,
  hideTitlesForKid,
  isDemoMode,
  isSyncing,
  syncError,
  isFullscreen,
  isNativeFullscreenPwa,
  canUseFullscreenApi,
  onToggleFullscreen,
}: KidHomeProps) {
  const displayedVideos = videos;

  return (
    <div className="kid-home">
      <header className="kid-header">
        <div className="kid-brand">
          <img
            src={assetUrl('icons/icon-192.png')}
            alt={`${appName} 圖示`}
            className="kid-brand-icon"
          />
          <div className="kid-brand-text">
            <h1 className="kid-brand-title">{appName}</h1>
            {isDemoMode && (
              <span className="demo-pill" title="目前顯示內置試玩影片，入家長模式可換成你嘅頻道">
                試玩片單
              </span>
            )}
          </div>
        </div>

        <div className="kid-header-actions">
          {isSyncing && (
            <span className="sync-indicator" aria-live="polite">
              <RefreshCw size={15} className="spin-icon" />
              <span>更新中</span>
            </span>
          )}
          {selectedSourceId === 'all' && displayedVideos.length > 1 && (
            <button
              id="btn-reshuffle-all"
              type="button"
              data-tv-focusable="true"
              className="home-reshuffle-btn"
              onClick={onReshuffle}
              aria-label="隨機換過啲影片次序"
              title="換排次序"
            >
              <Shuffle size={15} />
              <span className="home-reshuffle-label">換排</span>
            </button>
          )}
          {!isNativeFullscreenPwa && canUseFullscreenApi && (
            <button
              id="btn-home-fullscreen"
              type="button"
              data-tv-focusable="true"
              className={`home-fullscreen-btn ${isFullscreen ? 'is-active' : ''}`}
              onClick={onToggleFullscreen}
              aria-label={isFullscreen ? '退出全螢幕' : '全螢幕模式'}
              title={isFullscreen ? '退出全螢幕' : '切換全螢幕'}
            >
              {isFullscreen ? <Minimize size={15} /> : <Maximize size={15} />}
              <span className="home-fullscreen-label">
                {isFullscreen ? '退出全螢幕' : '全螢幕'}
              </span>
            </button>
          )}
          <button
            id="btn-open-parent-gate"
            type="button"
            data-tv-focusable="true"
            className="parent-gate-btn"
            onClick={onOpenParentGate}
            aria-label="家長模式設定"
          >
            <Lock size={15} />
            <span>家長</span>
          </button>
        </div>
      </header>

      {sources.length > 0 && (
        <nav className="source-strip" aria-label="選擇頻道或播放清單">
          <button
            id="source-tab-all"
            type="button"
            data-tv-focusable="true"
            className={`source-chip ${selectedSourceId === 'all' ? 'is-active' : ''}`}
            onClick={() => onSelectSource('all')}
            aria-pressed={selectedSourceId === 'all'}
          >
            <span className="source-avatar-ring source-avatar-ring--all">
              <Sparkles size={32} strokeWidth={2.4} />
            </span>
            <span className="source-chip-label">全部</span>
          </button>

          {sources.map((src) => {
            const active = selectedSourceId === src.id;
            return (
              <button
                key={src.id}
                id={`source-tab-${src.id}`}
                type="button"
                data-tv-focusable="true"
                className={`source-chip ${active ? 'is-active' : ''}`}
                style={{ '--source-accent': src.accentColor } as React.CSSProperties}
                onClick={() => onSelectSource(src.id)}
                aria-pressed={active}
              >
                <span className="source-avatar-ring">
                  <img
                    src={src.thumbnailUrl}
                    alt={src.title}
                    className="source-avatar-img"
                  />
                </span>
                <span className="source-chip-label">{src.title}</span>
              </button>
            );
          })}
        </nav>
      )}

      {syncError && (
        <div className="kid-sync-banner" role="status">
          <AlertCircle size={18} />
          <span>{syncError}</span>
        </div>
      )}

      <main>
        {displayedVideos.length === 0 ? (
          <div className="kid-empty-state">
            <img
              src={assetUrl('icons/icon-192.png')}
              alt="熊仔吉祥物"
              className="kid-empty-mascot"
            />
            <h2 className="kid-empty-title">呢度暫時未有影片</h2>
            <p className="kid-empty-desc">
              請爸爸媽媽入「家長模式」加入你揀好嘅 YouTube 頻道或播放清單，或者檢查係咪封鎖／過濾咗所有影片。
            </p>
            <button
              id="btn-empty-open-parent"
              type="button"
              data-tv-focusable="true"
              className="btn-tactile btn-sky"
              onClick={onOpenParentGate}
            >
              <Lock size={18} />
              <span>打開家長模式</span>
            </button>
          </div>
        ) : (
          <div className="kid-video-grid">
            {displayedVideos.map((video) => (
              <button
                key={`${video.sourceId}-${video.videoId}`}
                id={`video-card-${video.videoId}`}
                type="button"
                data-tv-focusable="true"
                className="video-card"
                onClick={() => onSelectVideo(video)}
                aria-label={`播放影片：${video.title}`}
              >
                <div className="video-thumb-frame">
                  <img
                    src={video.thumbnailUrl}
                    alt={video.title}
                    className="video-thumb-img"
                    loading="lazy"
                  />
                  <span className="video-play-orb" aria-hidden="true">
                    <Play size={28} fill="currentColor" style={{ marginLeft: 3 }} />
                  </span>
                  <span className="video-duration-pill">
                    {formatDuration(video.durationSeconds)}
                  </span>
                </div>

                {!hideTitlesForKid && (
                  <div className="video-card-body">
                    <h2 className="video-card-title">{video.title}</h2>
                    <p className="video-card-channel">{video.channelTitle}</p>
                  </div>
                )}
              </button>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
