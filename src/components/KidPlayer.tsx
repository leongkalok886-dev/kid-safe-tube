import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  LoaderCircle,
  Lock,
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Unlock,
} from 'lucide-react';
import type { VideoItem } from '../types';
import { formatDuration } from '../utils/youtubeParser';
import {
  disableYouTubeCaptions,
  loadYouTubeIframeApi,
  YTPlayerState,
  type YTPlayerInstance,
} from '../utils/ytIframeApi';
import './KidPlayer.css';

interface KidPlayerProps {
  video: VideoItem;
  onClose: () => void;
  isFullscreen: boolean;
  isNativeFullscreenPwa: boolean;
  canUseFullscreenApi: boolean;
  onToggleFullscreen: () => void;
}

type PlayerUiMode = 'loading' | 'needsTap' | 'playing' | 'paused' | 'ended' | 'error';

const HOLD_UNLOCK_MS = 3000;
const RING_RADIUS = 16;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function KidPlayer({
  video,
  onClose,
  isFullscreen,
  isNativeFullscreenPwa,
  canUseFullscreenApi,
  onToggleFullscreen,
}: KidPlayerProps) {
  const iframeHostRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);

  const [uiMode, setUiMode] = useState<PlayerUiMode>('loading');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [showHud, setShowHud] = useState<boolean>(false);
  const [isTouchLocked, setIsTouchLocked] = useState<boolean>(false);
  const [showLockHint, setShowLockHint] = useState<boolean>(false);
  const [unlockProgress, setUnlockProgress] = useState<number>(0);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(video.durationSeconds);

  const hudTimerRef = useRef<number | null>(null);
  const lockHintTimerRef = useRef<number | null>(null);
  const captionTimersRef = useRef<number[]>([]);
  const holdRafRef = useRef<number | null>(null);
  const holdStartRef = useRef<number>(0);
  const isTouchLockedRef = useRef<boolean>(false);
  const uiModeRef = useRef<PlayerUiMode>('loading');

  useEffect(() => {
    isTouchLockedRef.current = isTouchLocked;
  }, [isTouchLocked]);

  useEffect(() => {
    uiModeRef.current = uiMode;
  }, [uiMode]);

  const clearCaptionTimers = useCallback(() => {
    for (const tid of captionTimersRef.current) {
      window.clearTimeout(tid);
    }
    captionTimersRef.current = [];
  }, []);

  const scheduleCaptionSweep = useCallback(
    (player: YTPlayerInstance | null) => {
      clearCaptionTimers();
      disableYouTubeCaptions(player);
      const t1 = window.setTimeout(() => disableYouTubeCaptions(player), 400);
      const t2 = window.setTimeout(() => disableYouTubeCaptions(player), 1500);
      captionTimersRef.current.push(t1, t2);
    },
    [clearCaptionTimers]
  );

  const showHudBriefly = useCallback(() => {
    setShowHud(true);
    if (hudTimerRef.current !== null) {
      window.clearTimeout(hudTimerRef.current);
    }
    hudTimerRef.current = window.setTimeout(() => {
      setShowHud(false);
    }, 4000);
  }, []);

  const showLockHintBriefly = useCallback(() => {
    setShowLockHint(true);
    if (lockHintTimerRef.current !== null) {
      window.clearTimeout(lockHintTimerRef.current);
    }
    lockHintTimerRef.current = window.setTimeout(() => {
      setShowLockHint(false);
    }, 2800);
  }, []);

  const triggerEndedState = useCallback(() => {
    setUiMode('ended');
    setIsTouchLocked(false);
    setShowLockHint(false);
    setShowHud(false);
  }, []);

  // Lock background scroll & handle Android Back button safely
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    window.history.pushState({ kidPlayer: true }, '');
    const handlePopState = () => {
      if (isTouchLockedRef.current) {
        window.history.pushState({ kidPlayer: true }, '');
        showLockHintBriefly();
        return;
      }
      onClose();
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('popstate', handlePopState);
      if (hudTimerRef.current !== null) window.clearTimeout(hudTimerRef.current);
      if (lockHintTimerRef.current !== null) window.clearTimeout(lockHintTimerRef.current);
      clearCaptionTimers();
      if (holdRafRef.current !== null) window.cancelAnimationFrame(holdRafRef.current);
    };
  }, [onClose, showLockHintBriefly, clearCaptionTimers]);

  // Initialize YouTube IFrame Player
  useEffect(() => {
    const hostEl = iframeHostRef.current;
    if (!hostEl) return;

    let cancelled = false;
    let autoplayCheckTimer: number | null = null;
    let progressTimer: number | null = null;

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled) return;

        hostEl.innerHTML = '';
        const mountDiv = document.createElement('div');
        hostEl.appendChild(mountDiv);

        const player = new YT.Player(mountDiv, {
          host: 'https://www.youtube-nocookie.com',
          videoId: video.videoId,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 1,
            controls: 0,
            rel: 0,
            fs: 0,
            disablekb: 1,
            iv_load_policy: 3,
            cc_load_policy: 0,
            modestbranding: 1,
            playsinline: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: (event) => {
              if (cancelled) return;
              disableYouTubeCaptions(event.target);
              try {
                event.target.playVideo();
              } catch {
                // Autoplay may require user tap on mobile
              }
              autoplayCheckTimer = window.setTimeout(() => {
                if (cancelled) return;
                if (uiModeRef.current === 'loading') {
                  setUiMode('needsTap');
                }
              }, 2200);
            },
            onApiChange: (event) => {
              if (cancelled) return;
              disableYouTubeCaptions(event.target);
            },
            onStateChange: (event) => {
              if (cancelled) return;
              const state = event.data;
              if (state === YTPlayerState.BUFFERING) {
                disableYouTubeCaptions(event.target);
              } else if (state === YTPlayerState.PLAYING) {
                setUiMode('playing');
                scheduleCaptionSweep(event.target);
                try {
                  const total = event.target.getDuration();
                  if (Number.isFinite(total) && total > 0) {
                    setDuration(total);
                  }
                } catch {
                  // ignore
                }
              } else if (state === YTPlayerState.PAUSED) {
                if (uiModeRef.current !== 'ended') {
                  setUiMode('paused');
                }
              } else if (state === YTPlayerState.ENDED) {
                triggerEndedState();
              }
            },
            onError: () => {
              if (cancelled) return;
              setErrorMessage('呢條影片暫時未能播放（可能作者關閉咗嵌入權限或網絡中斷）。');
              setUiMode('error');
              setIsTouchLocked(false);
            },
          },
        });

        playerRef.current = player;

        // Poll current time to smoothly update progress & pre-emptively cover end-screen 0.35s before end
        progressTimer = window.setInterval(() => {
          if (cancelled || !playerRef.current) return;
          if (uiModeRef.current !== 'playing') return;
          try {
            const cur = playerRef.current.getCurrentTime();
            const dur = playerRef.current.getDuration();
            if (Number.isFinite(cur) && cur >= 0) {
              setCurrentTime(cur);
            }
            if (Number.isFinite(dur) && dur > 0) {
              setDuration(dur);
              if (dur > 5 && cur >= dur - 0.35) {
                playerRef.current.pauseVideo();
                triggerEndedState();
              }
            }
          } catch {
            // ignore transient bridge errors
          }
        }, 250);
      })
      .catch((err) => {
        if (cancelled) return;
        setErrorMessage(err instanceof Error ? err.message : '播放器載入失敗');
        setUiMode('error');
      });

    return () => {
      cancelled = true;
      if (autoplayCheckTimer !== null) window.clearTimeout(autoplayCheckTimer);
      if (progressTimer !== null) window.clearInterval(progressTimer);
      clearCaptionTimers();
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
      hostEl.innerHTML = '';
    };
  }, [video.videoId, triggerEndedState, clearCaptionTimers, scheduleCaptionSweep]);

  const handleExitPlayer = useCallback(() => {
    // Keep app-wide fullscreen active when returning to KidHome
    onClose();
  }, [onClose]);

  const handleShieldTap = () => {
    if (isTouchLocked) {
      showLockHintBriefly();
      return;
    }
    if (uiMode === 'playing') {
      if (showHud) {
        setShowHud(false);
      } else {
        showHudBriefly();
      }
    }
  };

  const handlePlay = useCallback(() => {
    try {
      disableYouTubeCaptions(playerRef.current);
      playerRef.current?.playVideo();
      setUiMode('playing');
      showHudBriefly();
    } catch {
      // ignore
    }
  }, [showHudBriefly]);

  const handlePause = useCallback(() => {
    try {
      playerRef.current?.pauseVideo();
      setUiMode('paused');
      setShowHud(false);
    } catch {
      // ignore
    }
  }, []);

  const handleReplay = useCallback(() => {
    try {
      disableYouTubeCaptions(playerRef.current);
      playerRef.current?.seekTo(0, true);
      playerRef.current?.playVideo();
      setCurrentTime(0);
      setUiMode('playing');
      showHudBriefly();
    } catch {
      // ignore
    }
  }, [showHudBriefly]);

  const handleEnableTouchLock = () => {
    setIsTouchLocked(true);
    setShowHud(false);
    showLockHintBriefly();
  };

  const handleToggleFullscreen = () => {
    onToggleFullscreen();
    showHudBriefly();
  };

  // Chromecast / Google TV remote keyboard support
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' || event.key === 'Backspace') {
        event.preventDefault();
        if (isTouchLockedRef.current) {
          showLockHintBriefly();
        } else {
          handleExitPlayer();
        }
        return;
      }

      if (isTouchLockedRef.current) {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          showLockHintBriefly();
        }
        return;
      }

      if (event.key === 'MediaPlayPause') {
        event.preventDefault();
        if (uiModeRef.current === 'playing') {
          handlePause();
        } else if (uiModeRef.current === 'paused' || uiModeRef.current === 'needsTap') {
          handlePlay();
        } else if (uiModeRef.current === 'ended') {
          handleReplay();
        }
        return;
      }

      if (event.key === 'MediaPlay') {
        event.preventDefault();
        handlePlay();
        return;
      }

      if (event.key === 'MediaPause') {
        event.preventDefault();
        if (uiModeRef.current === 'playing') {
          handlePause();
        }
        return;
      }

      if (
        (event.key === 'Enter' || event.key === ' ') &&
        uiModeRef.current === 'playing' &&
        !(document.activeElement instanceof HTMLButtonElement)
      ) {
        event.preventDefault();
        handlePause();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleExitPlayer, handlePause, handlePlay, handleReplay, showLockHintBriefly]);

  // Auto-focus primary action button on overlay covers for TV remote D-Pad
  useEffect(() => {
    const targetIdMap: Partial<Record<PlayerUiMode, string>> = {
      needsTap: 'btn-manual-start',
      paused: 'btn-resume-video',
      ended: 'btn-replay-video',
      error: 'btn-back-home-error',
    };
    const targetId = targetIdMap[uiMode];
    if (!targetId) return;

    const rafId = window.requestAnimationFrame(() => {
      document.getElementById(targetId)?.focus();
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [uiMode]);

  // 3-second hold-to-unlock logic
  const cancelUnlockHold = useCallback(() => {
    if (holdRafRef.current !== null) {
      window.cancelAnimationFrame(holdRafRef.current);
      holdRafRef.current = null;
    }
    setUnlockProgress(0);
  }, []);

  const startUnlockHold = () => {
    cancelUnlockHold();
    holdStartRef.current = performance.now();

    const step = (now: number) => {
      const elapsed = now - holdStartRef.current;
      const pct = Math.min(100, (elapsed / HOLD_UNLOCK_MS) * 100);
      setUnlockProgress(pct);

      if (pct >= 100) {
        holdRafRef.current = null;
        setUnlockProgress(0);
        setIsTouchLocked(false);
        setShowLockHint(false);
        showHudBriefly();
        return;
      }

      holdRafRef.current = window.requestAnimationFrame(step);
    };

    holdRafRef.current = window.requestAnimationFrame(step);
  };

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - unlockProgress / 100);

  return (
    <div
      className="kid-player-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`正在播放：${video.title}`}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="player-stage">
        <div ref={iframeHostRef} className="youtube-iframe-host" />

        {/* Full-screen transparent shield: blocks EVERY tap from touching YouTube iframe */}
        <div
          id="player-touch-shield"
          className="touch-shield"
          onClick={handleShieldTap}
          aria-label={isTouchLocked ? '畫面已鎖定，防止誤觸' : '顯示或隱藏播放控制'}
        />

        {/* Custom HUD when unlocked & playing */}
        {!isTouchLocked && uiMode === 'playing' && (
          <div className={`player-hud ${showHud ? 'is-visible' : ''}`}>
            <div className="hud-top-bar">
              <button
                id="btn-player-back"
                type="button"
                data-tv-focusable="true"
                className="hud-pill-btn hud-pill-btn--back hud-interactive"
                onClick={handleExitPlayer}
              >
                <ArrowLeft size={22} />
                <span>返主頁</span>
              </button>

              <div className="hud-right-group">
                <button
                  id="btn-toggle-touch-lock"
                  type="button"
                  data-tv-focusable="true"
                  className="hud-pill-btn hud-interactive"
                  onClick={handleEnableTouchLock}
                  title="鎖住畫面，防止小朋友拍打誤觸"
                >
                  <Lock size={20} />
                  <span>鎖住畫面</span>
                </button>

                {!isNativeFullscreenPwa && canUseFullscreenApi && (
                  <button
                    id="btn-toggle-fullscreen"
                    type="button"
                    data-tv-focusable="true"
                    className="hud-pill-btn hud-interactive"
                    onClick={handleToggleFullscreen}
                    aria-label={isFullscreen ? '退出全螢幕' : '全螢幕播放'}
                  >
                    {isFullscreen ? <Minimize size={20} /> : <Maximize size={20} />}
                  </button>
                )}
              </div>
            </div>

            <div className="hud-center-controls">
              <button
                id="btn-player-pause"
                type="button"
                data-tv-focusable="true"
                className="hud-big-play-btn hud-interactive"
                onClick={handlePause}
                aria-label="暫停影片"
              >
                <Pause size={38} fill="currentColor" />
              </button>
            </div>

            <div className="hud-bottom-bar">
              <p className="hud-video-title">{video.title}</p>
              <div className="hud-progress-row">
                <span className="hud-time">{formatDuration(currentTime)}</span>
                <div className="hud-progress-track">
                  <div className="hud-progress-fill" style={{ width: `${progressPct}%` }} />
                </div>
                <span className="hud-time">{formatDuration(duration)}</span>
              </div>
            </div>
          </div>
        )}

        {/* Anti-Touch Lock Corner Unlock Button */}
        {isTouchLocked && (
          <div className={`touch-lock-corner ${showLockHint || unlockProgress > 0 ? 'is-visible' : ''}`}>
            <button
              id="btn-unlock-touch-lock"
              type="button"
              className="touch-unlock-btn"
              onPointerDown={startUnlockHold}
              onPointerUp={cancelUnlockHold}
              onPointerCancel={cancelUnlockHold}
              onPointerLeave={cancelUnlockHold}
              onContextMenu={(e) => e.preventDefault()}
            >
              <span className="unlock-ring-wrap">
                <svg className="unlock-ring-svg" width="38" height="38" viewBox="0 0 38 38">
                  <circle className="unlock-ring-bg" cx="19" cy="19" r={RING_RADIUS} />
                  <circle
                    className="unlock-ring-fg"
                    cx="19"
                    cy="19"
                    r={RING_RADIUS}
                    strokeDasharray={RING_CIRCUMFERENCE}
                    strokeDashoffset={strokeDashoffset}
                  />
                </svg>
                {unlockProgress > 0 ? <Unlock size={17} /> : <Lock size={17} />}
              </span>
              <span>{unlockProgress > 0 ? '繼續按住解鎖...' : '長按 3 秒解鎖'}</span>
            </button>
          </div>
        )}

        {/* Loading Cover */}
        {uiMode === 'loading' && (
          <div className="player-state-cover">
            <div className="cover-card">
              <div className="loading-pulse-circle">
                <LoaderCircle size={40} className="spin-icon" />
              </div>
              <h2 className="cover-heading">準備緊影片...</h2>
              <p className="cover-subtext">{video.title}</p>
              <div className="cover-actions">
                <button
                  id="btn-back-home-loading"
                  type="button"
                  data-tv-focusable="true"
                  className="cover-big-btn cover-big-btn--soft"
                  onClick={handleExitPlayer}
                >
                  <ArrowLeft size={22} />
                  <span>返主頁揀片</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Tap-to-Start Cover (when browser blocks unmuted autoplay) */}
        {uiMode === 'needsTap' && (
          <div className="player-state-cover">
            <div className="cover-card">
              <img src={video.thumbnailUrl} alt={video.title} className="cover-thumb" />
              <h2 className="cover-heading">撳下面大掣開始睇！</h2>
              <p className="cover-subtext">{video.title}</p>
              <div className="cover-actions">
                <button
                  id="btn-manual-start"
                  type="button"
                  data-tv-focusable="true"
                  className="cover-big-btn cover-big-btn--play"
                  onClick={handlePlay}
                >
                  <Play size={28} fill="currentColor" />
                  <span>開始播放</span>
                </button>
                <button
                  id="btn-back-home-needstap"
                  type="button"
                  data-tv-focusable="true"
                  className="cover-big-btn cover-big-btn--soft"
                  onClick={handleExitPlayer}
                >
                  <ArrowLeft size={22} />
                  <span>返主頁揀片</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Paused Cover — completely hides YouTube native "More Videos" shelf */}
        {uiMode === 'paused' && (
          <div className="player-state-cover">
            <div className="cover-card">
              <img src={video.thumbnailUrl} alt={video.title} className="cover-thumb" />
              <h2 className="cover-heading">影片暫停咗</h2>
              <p className="cover-subtext">{video.title}</p>
              <div className="cover-actions">
                <button
                  id="btn-resume-video"
                  type="button"
                  data-tv-focusable="true"
                  className="cover-big-btn cover-big-btn--play"
                  onClick={handlePlay}
                >
                  <Play size={28} fill="currentColor" />
                  <span>繼續睇</span>
                </button>
                <button
                  id="btn-restart-video"
                  type="button"
                  data-tv-focusable="true"
                  className="cover-big-btn cover-big-btn--soft"
                  onClick={handleReplay}
                >
                  <RotateCcw size={22} />
                  <span>由頭再睇</span>
                </button>
                <button
                  id="btn-back-home-paused"
                  type="button"
                  data-tv-focusable="true"
                  className="cover-big-btn cover-big-btn--home"
                  onClick={handleExitPlayer}
                >
                  <ArrowLeft size={24} />
                  <span>返主頁揀其他片</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Anti-Binge Ended Cover — NO autoplay next, NO related videos */}
        {uiMode === 'ended' && (
          <div className="player-state-cover">
            <div className="cover-card">
              <img src={video.thumbnailUrl} alt={video.title} className="cover-thumb" />
              <h2 className="cover-heading">
                <Sparkles
                  size={24}
                  style={{ verticalAlign: 'middle', marginRight: 6, color: 'var(--accent-sun-dark)' }}
                />
                呢條片睇完喇！
              </h2>
              <p className="cover-subtext">想再睇多一次，定係返去揀另一條片？</p>
              <div className="cover-actions">
                <button
                  id="btn-replay-video"
                  type="button"
                  data-tv-focusable="true"
                  className="cover-big-btn cover-big-btn--play"
                  onClick={handleReplay}
                >
                  <RotateCcw size={26} />
                  <span>再睇一次</span>
                </button>
                <button
                  id="btn-back-home-ended"
                  type="button"
                  data-tv-focusable="true"
                  className="cover-big-btn cover-big-btn--home"
                  onClick={handleExitPlayer}
                >
                  <ArrowLeft size={26} />
                  <span>返主頁揀其他片</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Error Cover */}
        {uiMode === 'error' && (
          <div className="player-state-cover">
            <div className="cover-card">
              <h2 className="cover-heading">暫時播放唔到</h2>
              <p className="cover-subtext">{errorMessage}</p>
              <div className="cover-actions">
                <button
                  id="btn-back-home-error"
                  type="button"
                  data-tv-focusable="true"
                  className="cover-big-btn cover-big-btn--home"
                  onClick={handleExitPlayer}
                >
                  <ArrowLeft size={24} />
                  <span>返主頁揀其他片</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
