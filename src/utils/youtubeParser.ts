import type { AppSettings, VideoItem } from '../types';

export type ParsedYouTubeInput =
  | { kind: 'playlist'; value: string }
  | { kind: 'handle'; value: string }
  | { kind: 'channelId'; value: string }
  | { kind: 'username'; value: string }
  | { kind: 'customName'; value: string }
  | { kind: 'videoId'; value: string }
  | { kind: 'invalid' };

const PLAYLIST_ID_REGEX = /^(PL|UU|OLAK5uy_|FL)[A-Za-z0-9_-]{10,}$/;
const CHANNEL_ID_REGEX = /^UC[A-Za-z0-9_-]{20,}$/;
const HANDLE_REGEX = /^@[A-Za-z0-9._-]{2,}$/;
const VIDEO_ID_REGEX = /^[A-Za-z0-9_-]{11}$/;

const RESERVED_ROOT_PATHS = new Set([
  'watch',
  'playlist',
  'shorts',
  'embed',
  'live',
  'channel',
  'user',
  'c',
  'results',
  'feed',
  'gaming',
  'kids',
  'premium',
  'account',
]);

export function parseYouTubeInput(raw: string): ParsedYouTubeInput {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { kind: 'invalid' };
  }

  // Raw handle e.g. @SuperSimpleSongs or @SuperSimpleSongs/videos
  if (trimmed.startsWith('@') && !trimmed.includes(' ')) {
    const cleanHandle = trimmed.split('/')[0].split('?')[0];
    if (HANDLE_REGEX.test(cleanHandle)) {
      return { kind: 'handle', value: cleanHandle };
    }
  }

  // Raw playlist ID
  if (PLAYLIST_ID_REGEX.test(trimmed)) {
    return { kind: 'playlist', value: trimmed };
  }

  // Raw channel ID
  if (CHANNEL_ID_REGEX.test(trimmed)) {
    return { kind: 'channelId', value: trimmed };
  }

  // Try parsing as URL (prepend https:// if user pasted youtube.com/...)
  const candidate = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : trimmed.includes('.')
      ? `https://${trimmed}`
      : '';

  if (!candidate) {
    return { kind: 'invalid' };
  }

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return { kind: 'invalid' };
  }

  const hostname = url.hostname.toLowerCase().replace(/^www\./, '');
  const isYouTubeHost =
    hostname === 'youtube.com' ||
    hostname.endsWith('.youtube.com') ||
    hostname === 'youtu.be' ||
    hostname === 'youtube-nocookie.com';

  if (!isYouTubeHost) {
    return { kind: 'invalid' };
  }

  // Check list parameter first (unless it's a YouTube Mix RD... which isn't an API playlist)
  const listParam = url.searchParams.get('list')?.trim();
  if (listParam && !listParam.startsWith('RD') && /^[A-Za-z0-9_-]{8,}$/.test(listParam)) {
    return { kind: 'playlist', value: listParam };
  }

  const segments = url.pathname.split('/').filter(Boolean);

  // youtu.be/<videoId>
  if (hostname === 'youtu.be' && segments[0]) {
    const id = segments[0];
    if (VIDEO_ID_REGEX.test(id)) {
      return { kind: 'videoId', value: id };
    }
    return { kind: 'invalid' };
  }

  // /watch?v=<videoId>
  if (url.pathname === '/watch') {
    const v = url.searchParams.get('v')?.trim() ?? '';
    if (VIDEO_ID_REGEX.test(v)) {
      return { kind: 'videoId', value: v };
    }
    return { kind: 'invalid' };
  }

  // /shorts/<videoId> | /embed/<videoId> | /live/<videoId>
  if (
    segments.length >= 2 &&
    (segments[0] === 'shorts' || segments[0] === 'embed' || segments[0] === 'live')
  ) {
    if (VIDEO_ID_REGEX.test(segments[1])) {
      return { kind: 'videoId', value: segments[1] };
    }
  }

  // /@handle or /@handle/videos
  if (segments[0]?.startsWith('@')) {
    const decoded = decodeURIComponent(segments[0]);
    if (decoded.length > 2) {
      return { kind: 'handle', value: decoded };
    }
  }

  // /channel/UC...
  if (segments[0] === 'channel' && segments[1] && CHANNEL_ID_REGEX.test(segments[1])) {
    return { kind: 'channelId', value: segments[1] };
  }

  // /user/username
  if (segments[0] === 'user' && segments[1]) {
    return { kind: 'username', value: decodeURIComponent(segments[1]) };
  }

  // /c/customName
  if (segments[0] === 'c' && segments[1]) {
    return { kind: 'customName', value: decodeURIComponent(segments[1]) };
  }

  // Legacy custom root URL like youtube.com/SuperSimpleSongs
  if (segments[0] && !RESERVED_ROOT_PATHS.has(segments[0].toLowerCase())) {
    return { kind: 'customName', value: decodeURIComponent(segments[0]) };
  }

  return { kind: 'invalid' };
}

export function parseIsoDuration(iso: string): number {
  if (!iso || typeof iso !== 'string') return 0;
  const match = iso.trim().match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i);
  if (!match) return 0;

  const days = Number(match[1] ?? 0);
  const hours = Number(match[2] ?? 0);
  const minutes = Number(match[3] ?? 0);
  const seconds = Number(match[4] ?? 0);

  return days * 86400 + hours * 3600 + minutes * 60 + seconds;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return '0:00';
  }
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(secs)}`;
  }
  return `${mins}:${pad(secs)}`;
}

export function isLikelyShortVideo(video: {
  durationSeconds: number;
  title: string;
  description?: string;
}): boolean {
  if (video.durationSeconds > 0 && video.durationSeconds <= 61) {
    return true;
  }
  const tagRegex = /#shorts?\b/i;
  if (tagRegex.test(video.title)) {
    return true;
  }
  if (video.description && tagRegex.test(video.description)) {
    return true;
  }
  return false;
}

export function filterVisibleVideos(
  videos: VideoItem[],
  settings: Pick<AppSettings, 'blockedVideoIds' | 'filterShorts' | 'minDurationSeconds'>
): VideoItem[] {
  const blockedSet = new Set(settings.blockedVideoIds);
  return videos.filter((video) => {
    if (!video.embeddable) return false;
    if (blockedSet.has(video.videoId)) return false;
    if (settings.filterShorts) {
      if (video.isLikelyShort) return false;
      if (video.durationSeconds < settings.minDurationSeconds) return false;
    }
    return true;
  });
}
