import type { ContentSource, VideoItem } from '../types';
import { assetUrl } from '../utils/assetUrl';
import { isLikelyShortVideo, parseIsoDuration, parseYouTubeInput } from '../utils/youtubeParser';
import { SOURCE_ACCENT_COLORS } from './storage';

const YT_API_BASE = 'https://www.googleapis.com/youtube/v3';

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
        : assetUrl('icons/icon-192.png'))
    );
  }
  return fallbackVideoId
    ? `https://i.ytimg.com/vi/${fallbackVideoId}/hqdefault.jpg`
    : assetUrl('icons/icon-192.png');
}

function formatApiError(status: number, body: YouTubeApiErrorBody | null): string {
  const reason = body?.error?.errors?.[0]?.reason ?? '';
  const msg = body?.error?.message ?? '';

  if (reason === 'keyInvalid' || msg.toLowerCase().includes('api key not valid')) {
    return 'YouTube API Key 無效，請檢查有冇複製錯字元或漏咗開頭/結尾。';
  }
  if (reason === 'accessNotConfigured' || msg.toLowerCase().includes('has not been used in project')) {
    return '你個 Google Cloud 專案仲未啟用「YouTube Data API v3」，請入 Google Cloud Console 啟用佢。';
  }
  if (reason === 'quotaExceeded' || reason === 'dailyLimitExceeded') {
    return '今日嘅免費 YouTube API 配額已經用完，聽日香港時間下午會自動重置。';
  }
  if (reason === 'ipRefererBlocked' || reason === 'API_KEY_HTTP_REFERRER_BLOCKED') {
    return '呢條 API Key 設咗網域限制，唔允許目前網址呼叫；請檢查 Key 嘅 HTTP Referrer 設定。';
  }
  if (status === 403) {
    return 'YouTube API 拒絕存取（403），請確認 API Key 權限同有冇啟用 YouTube Data API v3。';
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
    throw new Error('請先喺「安全與設定」輸入你嘅 YouTube Data API v3 Key。');
  }

  const search = new URLSearchParams({ ...params, key: trimmedKey });
  const url = `${YT_API_BASE}/${endpoint}?${search.toString()}`;

  let response: Response;
  try {
    response = await fetch(url);
  } catch {
    throw new Error('網絡連線失敗，請檢查裝置上網狀態。');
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

export async function testApiKey(apiKey: string): Promise<{ ok: true } | { ok: false; message: string }> {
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
      channelTitle?: string;
      thumbnails?: ThumbnailSet;
    };
  }>;
}

export async function resolveSourceFromInput(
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
    // Try forHandle first (most modern channels have matching handle), then fallback to channel search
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
    contentDetails?: {
      videoId?: string;
    };
    snippet?: {
      resourceId?: {
        videoId?: string;
      };
    };
  }>;
}

interface SearchVideosResponse {
  nextPageToken?: string;
  items?: Array<{
    id?: {
      videoId?: string;
    };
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
    contentDetails?: {
      duration?: string;
    };
    status?: {
      embeddable?: boolean;
      privacyStatus?: string;
    };
    statistics?: {
      viewCount?: string;
    };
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
        isLikelyShort: isLikelyShortVideo({
          durationSeconds,
          title,
          description,
        }),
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

export async function fetchVideosForSource(
  apiKey: string,
  source: ContentSource
): Promise<VideoItem[]> {
  if (source.isDemo) {
    return [];
  }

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

  // Fetch extra items so filtering out Shorts still leaves enough full videos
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

  if (collectedIds.length === 0) {
    return [];
  }

  const resultMap = await fetchVideoDetailsMap(apiKey, collectedIds, source);

  // Preserve playlist / channel chronological order
  const ordered: VideoItem[] = [];
  for (const id of collectedIds) {
    const item = resultMap.get(id);
    if (item) {
      ordered.push(item);
    }
  }

  return selectWithShortAllowance(ordered, source.maxVideos);
}
