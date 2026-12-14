import type { AppSettings, ContentSource, SourceSyncMeta, SyncCache, VideoItem } from '../types';
import { assetUrl } from '../utils/assetUrl';

const SETTINGS_STORAGE_KEY = 'kid_safe_tube_settings_v1';
const CACHE_STORAGE_KEY = 'kid_safe_tube_cache_v1';

export const SOURCE_ACCENT_COLORS = [
  '#22A7D6', // Sky Teal
  '#F2795A', // Coral Peach
  '#F7B529', // Sunny Amber
  '#2DB67D', // Mint Sage
  '#E05A8D', // Berry Rose
  '#7B89E6', // Periwinkle
];

export const DEFAULT_SETTINGS: AppSettings = {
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

export const EMPTY_SYNC_CACHE: SyncCache = {
  videosBySource: {},
  sourceMeta: {},
  updatedAt: 0,
};

function hasLocalStorage(): boolean {
  try {
    return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
  } catch {
    return false;
  }
}

export function loadSettings(): AppSettings {
  if (!hasLocalStorage()) {
    return { ...DEFAULT_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    return normalizeSettings(parsed);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: AppSettings): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadSyncCache(): SyncCache {
  if (!hasLocalStorage()) {
    return { ...EMPTY_SYNC_CACHE };
  }
  try {
    const raw = window.localStorage.getItem(CACHE_STORAGE_KEY);
    if (!raw) return { ...EMPTY_SYNC_CACHE };
    const parsed = JSON.parse(raw) as Partial<SyncCache>;
    if (!parsed || typeof parsed.videosBySource !== 'object' || parsed.videosBySource === null) {
      return { ...EMPTY_SYNC_CACHE };
    }
    const rawMeta =
      parsed.sourceMeta && typeof parsed.sourceMeta === 'object'
        ? (parsed.sourceMeta as Record<string, SourceSyncMeta>)
        : {};
    return {
      videosBySource: parsed.videosBySource as Record<string, VideoItem[]>,
      sourceMeta: rawMeta,
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    };
  } catch {
    return { ...EMPTY_SYNC_CACHE };
  }
}

export function saveSyncCache(cache: SyncCache): void {
  if (!hasLocalStorage()) return;
  try {
    window.localStorage.setItem(CACHE_STORAGE_KEY, JSON.stringify(cache));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function normalizeSource(raw: unknown, idx: number): ContentSource {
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
    thumbnailUrl: typeof s.thumbnailUrl === 'string' ? s.thumbnailUrl : assetUrl('icons/icon-192.png'),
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

function normalizeSettings(raw: Partial<AppSettings>): AppSettings {
  const sources = Array.isArray(raw.sources)
    ? raw.sources.map((src, idx) => normalizeSource(src, idx))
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
        : DEFAULT_SETTINGS.appName,
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey.trim() : '',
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

export function exportSettingsJson(settings: AppSettings, includeApiKey: boolean): string {
  const payload: AppSettings = {
    ...settings,
    apiKey: includeApiKey ? settings.apiKey : '',
  };
  return JSON.stringify(payload, null, 2);
}

export function parseImportedSettings(jsonText: string): AppSettings {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error('匯入失敗：檔案唔係有效嘅 JSON 格式');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('匯入失敗：設定檔格式唔正確');
  }

  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== 1) {
    throw new Error('匯入失敗：唔支援呢個版本嘅設定檔');
  }

  if (!Array.isArray(obj.sources)) {
    throw new Error('匯入失敗：設定檔缺少頻道／清單項目');
  }

  return normalizeSettings(obj as Partial<AppSettings>);
}
