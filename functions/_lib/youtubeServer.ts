import type {
  AppSettings,
  ContentSource,
  SourceSyncMeta,
  SyncCache,
  VideoItem,
} from '../../src/types';
import {
  isLikelyShortVideo,
  parseIsoDuration,
  parseYouTubeInput,
} from '../../src/utils/youtubeParser';
import { KV_KEYS, type Env } from './types';

const YT_API_BASE = 'https://www.googleapis.com/youtube/v3';

const PLAYLIST_STALE_MS = 15 * 60 * 1000;
const CHANNEL_POPULAR_STALE_MS = 24 * 60 * 60 * 1000;
const CHANNEL_LATEST_STALE_MS = 30 * 60 * 1000;

export const SOURCE_ACCENT_COLORS = [
  '#22A7D6',
  '#F2795A',
  '#F7B529',
  '#2DB67D',
  '#E05A8D',
  '#7B89E6',
];

export const DEFAULT_CLOUD_SETTINGS: AppSettings = {
  schemaVersion: 1,
  appName: '乖乖睇',
  apiKey: '',
  useDemoData: true,
  sources: [],
  blockedVideoIds: [],
  blockedVideoMeta: {},
  filterShorts: true,
  minDurationSeconds: 61,
  hideTitlesForKid: false,
  autoFullscreen: true,
  parentLock: {
    mode: 'math',
    pin: '1234',
  },
};

export const EMPTY_CLOUD_CACHE: SyncCache = {
  videosBySource: {},
  sourceMeta: {},
  updatedAt: 0,
};

interface YouTubeApiErrorBody {
  error?: {
    code?: number;
    message?: string;
    errors?: Array<{
      reason?: string;
      message?: string;
    }>;
  };
}

interface ThumbnailSet {
  default?: { url: string };
  medium?: { url: string };
  high?: { url: string };
  standard?: { url: string };
  maxres?: { url: string };
}

function pickThumbnail(thumbnails: ThumbnailSet | undefined, fallbackVideoId?: string): string {
  if (thumbnails) {
    return (
      thumbnails.high?.url ||
      thumbnails.medium?.url ||
      thumbnails.standard?.url ||
      thumbnails.default?.url ||
      (fallbackVideoId
        ? `https://i.ytimg.com/vi/${fallbackVideoId}/hqdefault.jpg`
        : '/icons/icon-192.png')
    );
  }
  return fallbackVideoId
    ? `https://i.ytimg.com/vi/${fallbackVideoId}/hqdefault.jpg`
    : '/icons/icon-192.png';
}

function formatApiError(status: number, body: YouTubeApiErrorBody | null): string {
  const reason = body?.error?.errors?.[0]?.reason ?? '';
  const msg = body?.error?.message ?? '';

  if (reason === 'keyInvalid' || msg.toLowerCase().includes('api key not valid')) {
    return 'Cloudflare 後端嘅 YouTube API Key 無效，請檢查環境變數 YOUTUBE_API_KEY。';
  }
  if (reason === 'accessNotConfigured' || msg.toLowerCase().includes('has not been used in project')) {
    return 'Google Cloud 專案仲未啟用「YouTube Data API v3」。';
  }
  if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
    return '今日嘅免費 YouTube API 配額已經用完，聽日香港時間下午會自動重置。';
  }
  if (status === 403) {
    return 'YouTube API 拒絕存取（403），請確認後端 API Key 權限。';
  }
  if (status === 404) {
    return '搵唔到呢個頻道或播放清單，請確認網址正確，同埋播放清單唔係「私人（Private）」。';
  }
  return msg ? `YouTube API 錯誤（${status}）：${msg}` : `YouTube API 請求失敗（HTTP ${status}）`;
}

async function fetchYouTubeJson<T>(
  endpoint: string,
  params: Record<string, string>,
  apiKey: string
): Promise<T> {
  const trimmedKey = apiKey.trim();
  if (!trimmedKey) {
    throw new Error('Cloudflare 後端尚未設定 YOUTUBE_API_KEY。');
  }

  const search = new URLSearchParams({ ...params, key: trimmedKey });
  const url = `${YT_API_BASE}/${endpoint}?${search.toString()}`;

  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error('無法連線至 YouTube API，請稍後再試。');
  }

  if (!response.ok) {
    let errorBody: YouTubeApiErrorBody | null = null;
    try {
      errorBody = (await response.json()) as YouTubeApiErrorBody;
    } catch {
      errorBody = null;
    }
    throw new Error(formatApiError(response.status, errorBody));
  }

  return (await response.json()) as T;
}

export async function testYouTubeKeyServer(
  apiKey: string
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    await fetchYouTubeJson<{ items?: unknown[] }>(
      'videos',
      { part: 'id', id: 'wk4KHNJjpjQ' },
      apiKey
    );
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : '驗證失敗，請稍後再試。',
    };
  }
}

interface ChannelApiResponse {
  items?: Array<{
    id: string;
    snippet?: {
      title?: string;
      thumbnails?: ThumbnailSet;
    };
    contentDetails?: {
      relatedPlaylists?: {
        uploads?: string;
      };
    };
  }>;
}

interface PlaylistApiResponse {
  items?: Array<{
    id: string;
    snippet?: {
      title?: string;
      thumbnails?: ThumbnailSet;
    };
  }>;
}

export async function resolveSourceServer(
  apiKey: string,
  rawInput: string,
  existingCount = 0
): Promise<ContentSource> {
  const parsed = parseYouTubeInput(rawInput);

  if (parsed.kind === 'invalid') {
    throw new Error(
      '認唔到呢條連結。請貼 YouTube 頻道網址（例如 youtube.com/@SuperSimpleSongs）、播放清單網址（含 ?list=），或者單條影片連結。'
    );
  }

  const accentColor = SOURCE_ACCENT_COLORS[existingCount % SOURCE_ACCENT_COLORS.length];

  if (parsed.kind === 'playlist') {
    const res = await fetchYouTubeJson<PlaylistApiResponse>(
      'playlists',
      { part: 'snippet', id: parsed.value },
      apiKey
    );
    const playlist = res.items?.[0];
    if (!playlist) {
      throw new Error(
        '讀唔到呢個播放清單！如果你自己整嘅清單，記得喺 YouTube 將私隱設定改為「不公開（Unlisted）」或「公開（Public）」，私人（Private）清單係讀唔到㗎。'
      );
    }
    return {
      id: `pl_${playlist.id}`,
      type: 'playlist',
      sourceId: playlist.id,
      title: playlist.snippet?.title?.trim() || '家長精選清單',
      thumbnailUrl: pickThumbnail(playlist.snippet?.thumbnails),
      accentColor,
      maxVideos: 40,
      enabled: true,
      addedAt: Date.now(),
    };
  }

  let channelRes: ChannelApiResponse | undefined;

  if (parsed.kind === 'handle') {
    channelRes = await fetchYouTubeJson<ChannelApiResponse>(
      'channels',
      { part: 'snippet,contentDetails', forHandle: parsed.value },
      apiKey
    );
  } else if (parsed.kind === 'channelId') {
    channelRes = await fetchYouTubeJson<ChannelApiResponse>(
      'channels',
      { part: 'snippet,contentDetails', id: parsed.value },
      apiKey
    );
  } else if (parsed.kind === 'username') {
    channelRes = await fetchYouTubeJson<ChannelApiResponse>(
      'channels',
      { part: 'snippet,contentDetails', forUsername: parsed.value },
      apiKey
    );
  } else if (parsed.kind === 'videoId') {
    const videoRes = await fetchYouTubeJson<{
      items?: Array<{ snippet?: { channelId?: string } }>;
    }>('videos', { part: 'snippet', id: parsed.value }, apiKey);
    const channelId = videoRes.items?.[0]?.snippet?.channelId;
    if (!channelId) {
      throw new Error('搵唔到呢條影片所屬嘅頻道。');
    }
    channelRes = await fetchYouTubeJson<ChannelApiResponse>(
      'channels',
      { part: 'snippet,contentDetails', id: channelId },
      apiKey
    );
  } else if (parsed.kind === 'customName') {
    const handleAttempt = await fetchYouTubeJson<ChannelApiResponse>(
      'channels',
      { part: 'snippet,contentDetails', forHandle: `@${parsed.value}` },
      apiKey
    );
    if (handleAttempt.items && handleAttempt.items.length > 0) {
      channelRes = handleAttempt;
    } else {
      const searchRes = await fetchYouTubeJson<{
        items?: Array<{ id?: { channelId?: string } }>;
      }>(
        'search',
        { part: 'snippet', type: 'channel', q: parsed.value, maxResults: '1' },
        apiKey
      );
      const foundId = searchRes.items?.[0]?.id?.channelId;
      if (foundId) {
        channelRes = await fetchYouTubeJson<ChannelApiResponse>(
          'channels',
          { part: 'snippet,contentDetails', id: foundId },
          apiKey
        );
      }
    }
  }

  const channel = channelRes?.items?.[0];
  if (!channel) {
    throw new Error('搵唔到對應嘅 YouTube 頻道，請試下複製頻道主頁完整網址或 @代號。');
  }

  const uploadsPlaylistId = channel.contentDetails?.relatedPlaylists?.uploads;
  if (!uploadsPlaylistId) {
    throw new Error('呢個頻道暫時無公開上載影片清單。');
  }

  return {
    id: `ch_${channel.id}`,
    type: 'channel',
    sourceId: channel.id,
    uploadsPlaylistId,
    title: channel.snippet?.title?.trim() || '精選頻道',
    thumbnailUrl: pickThumbnail(channel.snippet?.thumbnails),
    accentColor,
    maxVideos: 30,
    sortOrder: 'popular',
    enabled: true,
    addedAt: Date.now(),
  };
}

interface PlaylistItemsResponse {
  nextPageToken?: string;
  items?: Array<{
    contentDetails?: { videoId?: string };
    snippet?: { resourceId?: { videoId?: string } };
  }>;
}

interface SearchVideosResponse {
  nextPageToken?: string;
  items?: Array<{
    id?: { videoId?: string };
  }>;
}

interface VideosDetailsResponse {
  items?: Array<{
    id: string;
    snippet?: {
      title?: string;
      description?: string;
      channelTitle?: string;
      publishedAt?: string;
      liveBroadcastContent?: string;
      thumbnails?: ThumbnailSet;
    };
    contentDetails?: { duration?: string };
    status?: { embeddable?: boolean; privacyStatus?: string };
    statistics?: { viewCount?: string };
  }>;
}

async function fetchVideoDetailsMap(
  apiKey: string,
  videoIds: string[],
  source: ContentSource
): Promise<Map<string, VideoItem>> {
  const resultMap = new Map<string, VideoItem>();

  for (let i = 0; i < videoIds.length; i += 50) {
    const chunk = videoIds.slice(i, i + 50);
    const details = await fetchYouTubeJson<VideosDetailsResponse>(
      'videos',
      {
        part: 'snippet,contentDetails,status,statistics',
        id: chunk.join(','),
      },
      apiKey
    );

    for (const v of details.items ?? []) {
      const embeddable = v.status?.embeddable !== false;
      const privacyStatus = v.status?.privacyStatus;
      const liveBroadcastContent = v.snippet?.liveBroadcastContent ?? 'none';
      const durationSeconds = parseIsoDuration(v.contentDetails?.duration ?? '');

      if (!embeddable || privacyStatus === 'private') continue;
      if (liveBroadcastContent !== 'none') continue;
      if (durationSeconds <= 0) continue;

      const title = v.snippet?.title?.trim() || '無標題影片';
      const description = v.snippet?.description ?? '';
      const rawViews = Number(v.statistics?.viewCount ?? 0);
      const viewCount = Number.isFinite(rawViews) && rawViews > 0 ? rawViews : 0;

      resultMap.set(v.id, {
        videoId: v.id,
        sourceId: source.id,
        title,
        channelTitle: v.snippet?.channelTitle?.trim() || source.title,
        thumbnailUrl: pickThumbnail(v.snippet?.thumbnails, v.id),
        durationSeconds,
        publishedAt: v.snippet?.publishedAt ?? '',
        embeddable,
        isLikelyShort: isLikelyShortVideo({ durationSeconds, title, description }),
        viewCount,
      });
    }
  }

  return resultMap;
}

function selectWithShortAllowance(items: VideoItem[], targetCount: number): VideoItem[] {
  const selected: VideoItem[] = [];
  let nonShortAdded = 0;

  for (const item of items) {
    if (!item.isLikelyShort) {
      if (nonShortAdded >= targetCount) break;
      nonShortAdded++;
      selected.push(item);
    } else if (selected.length < targetCount + 20) {
      selected.push(item);
    }
  }

  return selected;
}

export async function fetchVideosServer(
  apiKey: string,
  source: ContentSource
): Promise<VideoItem[]> {
  if (source.isDemo) return [];

  const effectiveSort =
    source.type === 'channel' ? (source.sortOrder ?? 'popular') : 'latest';

  if (source.type === 'channel' && effectiveSort === 'popular') {
    const collectedIds: string[] = [];
    const mergedMap = new Map<string, VideoItem>();
    let pageToken = '';
    const maxPages = source.maxVideos > 50 ? 3 : 2;

    for (let pageIndex = 0; pageIndex < maxPages; pageIndex++) {
      const params: Record<string, string> = {
        part: 'id',
        channelId: source.sourceId,
        type: 'video',
        order: 'viewCount',
        videoEmbeddable: 'true',
        maxResults: '50',
      };
      if (pageToken) {
        params.pageToken = pageToken;
      }

      const searchRes = await fetchYouTubeJson<SearchVideosResponse>('search', params, apiKey);
      const pageIds: string[] = [];

      for (const item of searchRes.items ?? []) {
        const vid = item.id?.videoId;
        if (vid && !collectedIds.includes(vid)) {
          collectedIds.push(vid);
          pageIds.push(vid);
        }
      }

      if (pageIds.length > 0) {
        const pageMap = await fetchVideoDetailsMap(apiKey, pageIds, source);
        for (const [id, video] of pageMap.entries()) {
          mergedMap.set(id, video);
        }
      }

      const nonShortCount = Array.from(mergedMap.values()).filter(
        (v) => !v.isLikelyShort
      ).length;

      if (!searchRes.nextPageToken || nonShortCount >= source.maxVideos) {
        break;
      }
      pageToken = searchRes.nextPageToken;
    }

    const sortedPopular = Array.from(mergedMap.values()).sort(
      (a, b) => (b.viewCount ?? 0) - (a.viewCount ?? 0)
    );
    return selectWithShortAllowance(sortedPopular, source.maxVideos);
  }

  const targetPlaylistId =
    source.type === 'channel' ? source.uploadsPlaylistId : source.sourceId;

  if (!targetPlaylistId) {
    throw new Error(`「${source.title}」缺少播放清單識別碼。`);
  }

  const fetchLimit = Math.min(Math.max(source.maxVideos, 30) + 30, 150);
  const collectedIds: string[] = [];
  let pageToken = '';

  while (collectedIds.length < fetchLimit) {
    const params: Record<string, string> = {
      part: 'snippet,contentDetails',
      playlistId: targetPlaylistId,
      maxResults: '50',
    };
    if (pageToken) {
      params.pageToken = pageToken;
    }

    const page = await fetchYouTubeJson<PlaylistItemsResponse>('playlistItems', params, apiKey);
    const items = page.items ?? [];
    for (const item of items) {
      const vid = item.contentDetails?.videoId || item.snippet?.resourceId?.videoId;
      if (vid && !collectedIds.includes(vid)) {
        collectedIds.push(vid);
      }
      if (collectedIds.length >= fetchLimit) break;
    }

    if (!page.nextPageToken || items.length === 0) {
      break;
    }
    pageToken = page.nextPageToken;
  }

  if (collectedIds.length === 0) return [];

  const resultMap = await fetchVideoDetailsMap(apiKey, collectedIds, source);
  const ordered: VideoItem[] = [];
  for (const id of collectedIds) {
    const item = resultMap.get(id);
    if (item) ordered.push(item);
  }
  return selectWithShortAllowance(ordered, source.maxVideos);
}

function normalizeCloudSource(raw: unknown, idx: number): ContentSource {
  if (!raw || typeof raw !== 'object') {
    throw new Error('設定檔內嘅頻道或清單資料格式唔正確');
  }
  const s = raw as Record<string, unknown>;
  if (
    typeof s.id !== 'string' ||
    !s.id.trim() ||
    (s.type !== 'channel' && s.type !== 'playlist') ||
    typeof s.sourceId !== 'string' ||
    !s.sourceId.trim() ||
    typeof s.title !== 'string' ||
    !s.title.trim()
  ) {
    throw new Error('設定檔內有頻道／播放清單缺少必要欄位');
  }

  return {
    id: s.id.trim(),
    type: s.type,
    sourceId: s.sourceId.trim(),
    uploadsPlaylistId:
      typeof s.uploadsPlaylistId === 'string' && s.uploadsPlaylistId.trim()
        ? s.uploadsPlaylistId.trim()
        : undefined,
    title: s.title.trim(),
    thumbnailUrl: typeof s.thumbnailUrl === 'string' ? s.thumbnailUrl : '/icons/icon-192.png',
    accentColor:
      typeof s.accentColor === 'string' && /^#[0-9A-Fa-f]{6}$/.test(s.accentColor)
        ? s.accentColor
        : SOURCE_ACCENT_COLORS[idx % SOURCE_ACCENT_COLORS.length],
    maxVideos: typeof s.maxVideos === 'number' && s.maxVideos > 0 ? Math.min(s.maxVideos, 100) : 30,
    sortOrder:
      s.type === 'channel'
        ? s.sortOrder === 'latest'
          ? 'latest'
          : 'popular'
        : undefined,
    enabled: typeof s.enabled === 'boolean' ? s.enabled : true,
    addedAt: typeof s.addedAt === 'number' ? s.addedAt : Date.now(),
    lastSyncedAt: typeof s.lastSyncedAt === 'number' ? s.lastSyncedAt : undefined,
    isDemo: typeof s.isDemo === 'boolean' ? s.isDemo : false,
  };
}

export function normalizeCloudSettings(raw: Partial<AppSettings>): AppSettings {
  const sources = Array.isArray(raw.sources)
    ? raw.sources.map((src, idx) => normalizeCloudSource(src, idx))
    : [];

  const blockedVideoIds = Array.isArray(raw.blockedVideoIds)
    ? raw.blockedVideoIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
    : [];

  const blockedVideoMeta =
    raw.blockedVideoMeta && typeof raw.blockedVideoMeta === 'object'
      ? raw.blockedVideoMeta
      : {};

  const lockMode = raw.parentLock?.mode === 'pin' ? 'pin' : 'math';
  const lockPin =
    typeof raw.parentLock?.pin === 'string' && /^\d{4}$/.test(raw.parentLock.pin)
      ? raw.parentLock.pin
      : '1234';

  return {
    schemaVersion: 1,
    appName:
      typeof raw.appName === 'string' && raw.appName.trim()
        ? raw.appName.trim().slice(0, 20)
        : DEFAULT_CLOUD_SETTINGS.appName,
    apiKey: '', // Never store API key in KV or leak to browser
    useDemoData: typeof raw.useDemoData === 'boolean' ? raw.useDemoData : true,
    sources,
    blockedVideoIds: Array.from(new Set(blockedVideoIds)),
    blockedVideoMeta,
    filterShorts: typeof raw.filterShorts === 'boolean' ? raw.filterShorts : true,
    minDurationSeconds:
      typeof raw.minDurationSeconds === 'number' && raw.minDurationSeconds >= 0
        ? raw.minDurationSeconds
        : 61,
    hideTitlesForKid: typeof raw.hideTitlesForKid === 'boolean' ? raw.hideTitlesForKid : false,
    autoFullscreen: typeof raw.autoFullscreen === 'boolean' ? raw.autoFullscreen : true,
    parentLock: {
      mode: lockMode,
      pin: lockPin,
    },
  };
}

export async function getOrDefaultSettings(kv: KVNamespace): Promise<AppSettings> {
  const raw = await kv.get(KV_KEYS.SETTINGS);
  if (!raw) return { ...DEFAULT_CLOUD_SETTINGS };
  try {
    return normalizeCloudSettings(JSON.parse(raw) as Partial<AppSettings>);
  } catch {
    return { ...DEFAULT_CLOUD_SETTINGS };
  }
}

export async function getOrDefaultCache(kv: KVNamespace): Promise<SyncCache> {
  const raw = await kv.get(KV_KEYS.CACHE);
  if (!raw) return { ...EMPTY_CLOUD_CACHE };
  try {
    const parsed = JSON.parse(raw) as Partial<SyncCache>;
    if (!parsed || typeof parsed.videosBySource !== 'object' || parsed.videosBySource === null) {
      return { ...EMPTY_CLOUD_CACHE };
    }
    return {
      videosBySource: parsed.videosBySource as Record<string, VideoItem[]>,
      sourceMeta:
        parsed.sourceMeta && typeof parsed.sourceMeta === 'object'
          ? (parsed.sourceMeta as Record<string, SourceSyncMeta>)
          : {},
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    };
  } catch {
    return { ...EMPTY_CLOUD_CACHE };
  }
}

export function buildServerSourceMeta(source: ContentSource, syncedAt: number): SourceSyncMeta {
  return {
    syncedAt,
    sortOrder: source.type === 'channel' ? (source.sortOrder ?? 'popular') : undefined,
    maxVideos: source.maxVideos,
  };
}

export function doesSourceNeedSyncServer(
  source: ContentSource,
  cache: SyncCache,
  now: number
): boolean {
  if (source.isDemo) return false;
  if (!cache.videosBySource[source.id]) return true;

  const meta = cache.sourceMeta?.[source.id];
  if (!meta) return true;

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

export async function syncSourcesOnServer(
  env: Env,
  settings: AppSettings,
  cache: SyncCache,
  targetSources: ContentSource[]
): Promise<{ settings: AppSettings; cache: SyncCache; error: string | null }> {
  const apiKey = env.YOUTUBE_API_KEY?.trim() ?? '';
  const validTargets = targetSources.filter((s) => !s.isDemo);
  if (!apiKey || validTargets.length === 0) {
    return { settings, cache, error: null };
  }

  const nextVideos = { ...cache.videosBySource };
  const nextMeta = { ...(cache.sourceMeta ?? {}) };
  const syncedTimestamps: Record<string, number> = {};
  let firstError: string | null = null;
  const now = Date.now();

  for (const src of validTargets) {
    try {
      nextVideos[src.id] = await fetchVideosServer(apiKey, src);
      nextMeta[src.id] = buildServerSourceMeta(src, now);
      syncedTimestamps[src.id] = now;
    } catch (err) {
      if (!firstError) {
        firstError = err instanceof Error ? err.message : '部分頻道同步失敗';
      }
    }
  }

  if (Object.keys(syncedTimestamps).length > 0) {
    const nextSettings: AppSettings = {
      ...settings,
      apiKey: '',
      sources: settings.sources.map((s) =>
        syncedTimestamps[s.id] ? { ...s, lastSyncedAt: syncedTimestamps[s.id] } : s
      ),
    };
    const nextCache: SyncCache = {
      videosBySource: nextVideos,
      sourceMeta: nextMeta,
      updatedAt: now,
    };
    await Promise.all([
      env.KIDTUBE_KV.put(KV_KEYS.SETTINGS, JSON.stringify(nextSettings)),
      env.KIDTUBE_KV.put(KV_KEYS.CACHE, JSON.stringify(nextCache)),
    ]);
    return { settings: nextSettings, cache: nextCache, error: firstError };
  }

  return { settings, cache, error: firstError };
}
