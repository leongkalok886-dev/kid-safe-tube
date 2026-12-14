export type SourceType = 'channel' | 'playlist';

export interface ContentSource {
  id: string;
  type: SourceType;
  sourceId: string;
  uploadsPlaylistId?: string;
  title: string;
  thumbnailUrl: string;
  accentColor: string;
  maxVideos: number;
  enabled: boolean;
  addedAt: number;
  lastSyncedAt?: number;
  isDemo?: boolean;
}

export interface VideoItem {
  videoId: string;
  sourceId: string;
  title: string;
  channelTitle: string;
  thumbnailUrl: string;
  durationSeconds: number;
  publishedAt: string;
  embeddable: boolean;
  isLikelyShort: boolean;
}

export interface BlockedVideoMeta {
  videoId: string;
  title: string;
  thumbnailUrl: string;
  channelTitle: string;
  blockedAt: number;
}

export interface ParentLockConfig {
  mode: 'math' | 'pin';
  pin: string;
}

export interface AppSettings {
  schemaVersion: 1;
  appName: string;
  apiKey: string;
  useDemoData: boolean;
  sources: ContentSource[];
  blockedVideoIds: string[];
  blockedVideoMeta: Record<string, BlockedVideoMeta>;
  filterShorts: boolean;
  minDurationSeconds: number;
  hideTitlesForKid: boolean;
  autoFullscreen: boolean;
  parentLock: ParentLockConfig;
}

export interface SyncCache {
  videosBySource: Record<string, VideoItem[]>;
  updatedAt: number;
}
