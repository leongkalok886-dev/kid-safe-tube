import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SETTINGS,
  exportSettingsJson,
  parseImportedSettings,
} from '../../services/storage';
import { fetchVideosForSource } from '../../services/youtubeApi';
import type { AppSettings, ContentSource, VideoItem } from '../../types';
import { generateMathChallenge } from '../mathLock';
import { formatViewCount, shuffleVideos } from '../shuffle';
import {
  filterVisibleVideos,
  formatDuration,
  isLikelyShortVideo,
  parseIsoDuration,
  parseYouTubeInput,
} from '../youtubeParser';
import { disableYouTubeCaptions, type YTPlayerInstance } from '../ytIframeApi';

describe('parseYouTubeInput', () => {
  it('parses channel @handle URLs and raw handles', () => {
    expect(parseYouTubeInput('https://www.youtube.com/@SuperSimpleSongs')).toEqual({
      kind: 'handle',
      value: '@SuperSimpleSongs',
    });
    expect(parseYouTubeInput('youtube.com/@SuperSimpleSongs/videos?si=abc')).toEqual({
      kind: 'handle',
      value: '@SuperSimpleSongs',
    });
    expect(parseYouTubeInput('@MissKaFoo')).toEqual({
      kind: 'handle',
      value: '@MissKaFoo',
    });
  });

  it('parses playlist URLs and raw playlist IDs', () => {
    expect(
      parseYouTubeInput('https://www.youtube.com/playlist?list=PL1234567890ABCDEF')
    ).toEqual({
      kind: 'playlist',
      value: 'PL1234567890ABCDEF',
    });
    expect(
      parseYouTubeInput('https://www.youtube.com/watch?v=wk4KHNJjpjQ&list=PLabcdef123456')
    ).toEqual({
      kind: 'playlist',
      value: 'PLabcdef123456',
    });
    expect(parseYouTubeInput('PLabcdef123456789')).toEqual({
      kind: 'playlist',
      value: 'PLabcdef123456789',
    });
  });

  it('parses channel IDs, legacy usernames, custom names, and single videos', () => {
    expect(
      parseYouTubeInput('https://www.youtube.com/channel/UCUCLqQ9kM3h9h4fP1zA11AA')
    ).toEqual({
      kind: 'channelId',
      value: 'UCUCLqQ9kM3h9h4fP1zA11AA',
    });
    expect(parseYouTubeInput('https://www.youtube.com/user/supersimplesongs')).toEqual({
      kind: 'username',
      value: 'supersimplesongs',
    });
    expect(parseYouTubeInput('https://www.youtube.com/c/MyKidsChannel')).toEqual({
      kind: 'customName',
      value: 'MyKidsChannel',
    });
    expect(parseYouTubeInput('https://www.youtube.com/watch?v=wk4KHNJjpjQ')).toEqual({
      kind: 'videoId',
      value: 'wk4KHNJjpjQ',
    });
    expect(parseYouTubeInput('https://youtu.be/9UasekNr8KI?si=test')).toEqual({
      kind: 'videoId',
      value: '9UasekNr8KI',
    });
    expect(parseYouTubeInput('https://www.youtube.com/shorts/5oYKonYBujg')).toEqual({
      kind: 'videoId',
      value: '5oYKonYBujg',
    });
  });

  it('rejects empty or non-YouTube inputs', () => {
    expect(parseYouTubeInput('')).toEqual({ kind: 'invalid' });
    expect(parseYouTubeInput('https://example.com/watch?v=wk4KHNJjpjQ')).toEqual({
      kind: 'invalid',
    });
    expect(parseYouTubeInput('just some random text')).toEqual({ kind: 'invalid' });
  });
});

describe('ISO duration and Short detection', () => {
  it('parses ISO 8601 durations accurately', () => {
    expect(parseIsoDuration('PT3M5S')).toBe(185);
    expect(parseIsoDuration('PT1H2M9S')).toBe(3729);
    expect(parseIsoDuration('PT45S')).toBe(45);
    expect(parseIsoDuration('P0D')).toBe(0);
    expect(parseIsoDuration('invalid')).toBe(0);
  });

  it('formats seconds into readable mm:ss or h:mm:ss', () => {
    expect(formatDuration(0)).toBe('0:00');
    expect(formatDuration(185)).toBe('3:05');
    expect(formatDuration(3729)).toBe('1:02:09');
  });

  it('detects likely YouTube Shorts by duration or #shorts tag', () => {
    expect(
      isLikelyShortVideo({ durationSeconds: 45, title: 'Cute Cat' })
    ).toBe(true);
    expect(
      isLikelyShortVideo({ durationSeconds: 61, title: 'Quick Song' })
    ).toBe(true);
    expect(
      isLikelyShortVideo({ durationSeconds: 180, title: 'ABC Song #Shorts' })
    ).toBe(true);
    expect(
      isLikelyShortVideo({
        durationSeconds: 150,
        title: 'Twinkle Star',
        description: 'Fun #short video',
      })
    ).toBe(true);
    expect(
      isLikelyShortVideo({ durationSeconds: 150, title: 'Twinkle Star Full Song' })
    ).toBe(false);
  });

  it('filters unembeddable, blocked, and short videos properly', () => {
    const sample: VideoItem[] = [
      {
        videoId: 'good1',
        sourceId: 's1',
        title: 'Good Long Song',
        channelTitle: 'Kids',
        thumbnailUrl: '',
        durationSeconds: 150,
        publishedAt: '',
        embeddable: true,
        isLikelyShort: false,
      },
      {
        videoId: 'short1',
        sourceId: 's1',
        title: 'Short Clip',
        channelTitle: 'Kids',
        thumbnailUrl: '',
        durationSeconds: 30,
        publishedAt: '',
        embeddable: true,
        isLikelyShort: true,
      },
      {
        videoId: 'blocked1',
        sourceId: 's1',
        title: 'Parent Blocked',
        channelTitle: 'Kids',
        thumbnailUrl: '',
        durationSeconds: 180,
        publishedAt: '',
        embeddable: true,
        isLikelyShort: false,
      },
      {
        videoId: 'noembed1',
        sourceId: 's1',
        title: 'Not Embeddable',
        channelTitle: 'Kids',
        thumbnailUrl: '',
        durationSeconds: 200,
        publishedAt: '',
        embeddable: false,
        isLikelyShort: false,
      },
    ];

    const filtered = filterVisibleVideos(sample, {
      blockedVideoIds: ['blocked1'],
      filterShorts: true,
      minDurationSeconds: 61,
    });
    expect(filtered.map((v) => v.videoId)).toEqual(['good1']);

    const withoutShortFilter = filterVisibleVideos(sample, {
      blockedVideoIds: ['blocked1'],
      filterShorts: false,
      minDurationSeconds: 61,
    });
    expect(withoutShortFilter.map((v) => v.videoId)).toEqual(['good1', 'short1']);
  });
});

describe('generateMathChallenge', () => {
  it('generates consistent arithmetic prompts and answers', () => {
    for (let i = 0; i < 50; i++) {
      const ch = generateMathChallenge();
      const multMatch = ch.prompt.match(/^(\d+) × (\d+) = \?$/);
      const addMatch = ch.prompt.match(/^(\d+) \+ (\d+) = \?$/);
      expect(Boolean(multMatch || addMatch)).toBe(true);
      if (multMatch) {
        expect(ch.answer).toBe(Number(multMatch[1]) * Number(multMatch[2]));
      }
      if (addMatch) {
        expect(ch.answer).toBe(Number(addMatch[1]) + Number(addMatch[2]));
      }
    }
  });
});

describe('settings export and import', () => {
  it('exports with and without API key and re-imports cleanly', () => {
    const custom: AppSettings = {
      ...DEFAULT_SETTINGS,
      appName: 'BB 睇片',
      apiKey: 'AIzaSySecretTestKey123',
      blockedVideoIds: ['vid123'],
      sources: [
        {
          id: 'ch_1',
          type: 'channel',
          sourceId: 'UC1234567890123456789012',
          uploadsPlaylistId: 'UU1234567890123456789012',
          title: 'Test Channel',
          thumbnailUrl: '/icons/icon-192.png',
          accentColor: '#22A7D6',
          maxVideos: 30,
          enabled: true,
          addedAt: 1730000000000,
        },
      ],
    };

    const withoutKey = parseImportedSettings(exportSettingsJson(custom, false));
    expect(withoutKey.apiKey).toBe('');
    expect(withoutKey.appName).toBe('BB 睇片');
    expect(withoutKey.sources).toHaveLength(1);
    expect(withoutKey.blockedVideoIds).toEqual(['vid123']);

    const withKey = parseImportedSettings(exportSettingsJson(custom, true));
    expect(withKey.apiKey).toBe('AIzaSySecretTestKey123');
  });

  it('rejects malformed JSON or unsupported schema version', () => {
    expect(() => parseImportedSettings('not json')).toThrow();
    expect(() =>
      parseImportedSettings(JSON.stringify({ schemaVersion: 99, sources: [] }))
    ).toThrow();
  });

  it('defaults autoFullscreen to true and stays backward-compatible on older backups', () => {
    expect(DEFAULT_SETTINGS.autoFullscreen).toBe(true);
    const legacyBackup = JSON.stringify({
      schemaVersion: 1,
      appName: '乖乖睇',
      sources: [],
      blockedVideoIds: [],
    });
    const imported = parseImportedSettings(legacyBackup);
    expect(imported.autoFullscreen).toBe(true);
  });
});

describe('disableYouTubeCaptions', () => {
  it('clears caption track and unloads both captions and cc modules safely', () => {
    const setOption = vi.fn();
    const unloadModule = vi.fn();
    const mockPlayer = {
      playVideo: vi.fn(),
      pauseVideo: vi.fn(),
      seekTo: vi.fn(),
      getCurrentTime: vi.fn(),
      getDuration: vi.fn(),
      getPlayerState: vi.fn(),
      destroy: vi.fn(),
      setOption,
      unloadModule,
    } as unknown as YTPlayerInstance;

    disableYouTubeCaptions(mockPlayer);

    expect(setOption).toHaveBeenCalledWith('captions', 'track', {});
    expect(setOption).toHaveBeenCalledWith('cc', 'track', {});
    expect(unloadModule).toHaveBeenCalledWith('captions');
    expect(unloadModule).toHaveBeenCalledWith('cc');
  });

  it('handles null player and throwing YT API methods without crashing', () => {
    expect(() => disableYouTubeCaptions(null)).not.toThrow();
    const throwingPlayer = {
      playVideo: vi.fn(),
      pauseVideo: vi.fn(),
      seekTo: vi.fn(),
      getCurrentTime: vi.fn(),
      getDuration: vi.fn(),
      getPlayerState: vi.fn(),
      destroy: vi.fn(),
      setOption: () => {
        throw new Error('module not ready');
      },
      unloadModule: () => {
        throw new Error('cannot unload');
      },
    } as unknown as YTPlayerInstance;

    expect(() => disableYouTubeCaptions(throwingPlayer)).not.toThrow();
  });
});

describe('shuffleVideos and formatViewCount', () => {
  it('shuffles items deterministically per seed without mutating input and varies across seeds', () => {
    const items = ['v1', 'v2', 'v3', 'v4', 'v5', 'v6', 'v7', 'v8'];
    const snapshot = [...items];

    const runA1 = shuffleVideos(items, 12345);
    const runA2 = shuffleVideos(items, 12345);
    const runB = shuffleVideos(items, 987654);

    expect(items).toEqual(snapshot);
    expect(runA1).toEqual(runA2);
    expect(runA1.slice().sort()).toEqual(items.slice().sort());
    expect(runA1).not.toEqual(runB);
  });

  it('formats view counts in Traditional Chinese cleanly', () => {
    expect(formatViewCount(undefined)).toBe('');
    expect(formatViewCount(0)).toBe('');
    expect(formatViewCount(980)).toBe('980次觀看');
    expect(formatViewCount(42_500)).toBe('4.3萬次觀看');
    expect(formatViewCount(3_580_000)).toBe('358萬次觀看');
    expect(formatViewCount(245_000_000)).toBe('2.5億次觀看');
  });

  it('defaults legacy channel backup without sortOrder to popular', () => {
    const legacy = JSON.stringify({
      schemaVersion: 1,
      appName: '乖乖睇',
      sources: [
        {
          id: 'ch_legacy',
          type: 'channel',
          sourceId: 'UCUCLqQ9kM3h9h4fP1zA11AA',
          uploadsPlaylistId: 'UUUCLqQ9kM3h9h4fP1zA11AA',
          title: 'Legacy Channel',
          thumbnailUrl: '/icons/icon-192.png',
          accentColor: '#22A7D6',
          maxVideos: 30,
          enabled: true,
          addedAt: 1730000000000,
        },
      ],
    });
    const parsed = parseImportedSettings(legacy);
    expect(parsed.sources[0]?.sortOrder).toBe('popular');
  });
});

describe('fetchVideosForSource popular channel mode', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses search.list order=viewCount and sorts resolved videos by viewCount descending', async () => {
    const calledUrls: string[] = [];
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      calledUrls.push(url);

      if (url.includes('/search?')) {
        return new Response(
          JSON.stringify({
            items: [
              { id: { videoId: 'vidLow' } },
              { id: { videoId: 'vidHigh' } },
              { id: { videoId: 'vidShort' } },
              { id: { videoId: 'vidMid' } },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('/videos?')) {
        return new Response(
          JSON.stringify({
            items: [
              {
                id: 'vidLow',
                snippet: {
                  title: 'Low Views Song',
                  channelTitle: 'Kids Channel',
                  publishedAt: '2024-01-01T00:00:00Z',
                  liveBroadcastContent: 'none',
                  thumbnails: { high: { url: 'https://i.ytimg.com/vi/vidLow/hqdefault.jpg' } },
                },
                contentDetails: { duration: 'PT3M10S' },
                status: { embeddable: true, privacyStatus: 'public' },
                statistics: { viewCount: '50000' },
              },
              {
                id: 'vidHigh',
                snippet: {
                  title: 'Top Hit Song',
                  channelTitle: 'Kids Channel',
                  publishedAt: '2021-01-01T00:00:00Z',
                  liveBroadcastContent: 'none',
                  thumbnails: { high: { url: 'https://i.ytimg.com/vi/vidHigh/hqdefault.jpg' } },
                },
                contentDetails: { duration: 'PT2M45S' },
                status: { embeddable: true, privacyStatus: 'public' },
                statistics: { viewCount: '95000000' },
              },
              {
                id: 'vidShort',
                snippet: {
                  title: 'Short Clip #shorts',
                  channelTitle: 'Kids Channel',
                  publishedAt: '2025-01-01T00:00:00Z',
                  liveBroadcastContent: 'none',
                  thumbnails: { high: { url: 'https://i.ytimg.com/vi/vidShort/hqdefault.jpg' } },
                },
                contentDetails: { duration: 'PT40S' },
                status: { embeddable: true, privacyStatus: 'public' },
                statistics: { viewCount: '120000000' },
              },
              {
                id: 'vidMid',
                snippet: {
                  title: 'Medium Views Song',
                  channelTitle: 'Kids Channel',
                  publishedAt: '2023-01-01T00:00:00Z',
                  liveBroadcastContent: 'none',
                  thumbnails: { high: { url: 'https://i.ytimg.com/vi/vidMid/hqdefault.jpg' } },
                },
                contentDetails: { duration: 'PT4M00S' },
                status: { embeddable: true, privacyStatus: 'public' },
                statistics: { viewCount: '1200000' },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      throw new Error(`Unexpected URL: ${url}`);
    });

    vi.stubGlobal('fetch', fetchMock);

    const channelSource: ContentSource = {
      id: 'ch_test',
      type: 'channel',
      sourceId: 'UCTEST123456789012345678',
      uploadsPlaylistId: 'UUTEST123456789012345678',
      title: 'Kids Channel',
      thumbnailUrl: '/icons/icon-192.png',
      accentColor: '#22A7D6',
      maxVideos: 30,
      sortOrder: 'popular',
      enabled: true,
      addedAt: 1730000000000,
    };

    const result = await fetchVideosForSource('AIzaTestKey', channelSource);

    expect(calledUrls.some((u) => u.includes('/search?') && u.includes('order=viewCount') && u.includes('videoEmbeddable=true'))).toBe(true);
    expect(calledUrls.some((u) => u.includes('/videos?') && u.includes('statistics'))).toBe(true);
    expect(result.map((v) => v.videoId)).toEqual(['vidShort', 'vidHigh', 'vidMid', 'vidLow']);
    expect(result.find((v) => v.videoId === 'vidHigh')?.viewCount).toBe(95000000);
  });
});

describe('cloud auth & KV rate limiting', () => {
  it('verifies timingSafeEqual for equal and unequal strings', async () => {
    const { timingSafeEqual } = await import('../../../functions/_lib/auth');

    expect(await timingSafeEqual('12345678', '12345678')).toBe(true);
    expect(await timingSafeEqual('12345678', '12345679')).toBe(false);
    expect(await timingSafeEqual('1234', '12345678')).toBe(false);
  });

  it('signs and verifies HMAC tokens and rejects tampered, expired, or wrong-role tokens', async () => {
    const { signToken, verifyToken } = await import('../../../functions/_lib/auth');
    const secret = 'test-session-secret-0123456789abcdef0123456789abcdef';

    const familyToken = await signToken('family', 3600, secret);
    const adminToken = await signToken('admin', 3600, secret);

    expect(await verifyToken(familyToken, 'family', secret)).toBe(true);
    expect(await verifyToken(familyToken, 'admin', secret)).toBe(false);
    expect(await verifyToken(adminToken, 'admin', secret)).toBe(true);
    expect(await verifyToken(adminToken, 'family', secret)).toBe(false);
    expect(await verifyToken(familyToken, 'family', 'wrong-secret')).toBe(false);

    const [payloadPart, sigPart] = familyToken.split('.');
    const flippedChar = sigPart[0] === 'A' ? 'B' : 'A';
    const tamperedSig = `${flippedChar}${sigPart.slice(1)}`;
    expect(await verifyToken(`${payloadPart}.${tamperedSig}`, 'family', secret)).toBe(false);

    const expiredToken = await signToken('family', -10, secret);
    expect(await verifyToken(expiredToken, 'family', secret)).toBe(false);
  });

  it('tracks failures per IP/scope, blocks at max failures, and resets on clearFailures', async () => {
    const { checkRateLimit, recordFailure, clearFailures } = await import(
      '../../../functions/_lib/auth'
    );

    const store = new Map<string, string>();
    const mockKv = {
      async get(key: string) {
        return store.get(key) ?? null;
      },
      async put(key: string, value: string) {
        store.set(key, value);
      },
      async delete(key: string) {
        store.delete(key);
      },
    } as unknown as Parameters<typeof checkRateLimit>[0];

    const ip = '203.0.113.42';
    expect(await checkRateLimit(mockKv, 'family', ip)).toBe(true);

    for (let i = 1; i <= 5; i += 1) {
      expect(await recordFailure(mockKv, 'family', ip)).toBe(i);
      expect(await checkRateLimit(mockKv, 'family', ip)).toBe(true);
    }

    // 6th failure crosses RATE_LIMIT_MAX_FAILURES (6) and locks subsequent checks
    expect(await recordFailure(mockKv, 'family', ip)).toBe(6);
    expect(await checkRateLimit(mockKv, 'family', ip)).toBe(false);
    // Admin scope for the same IP remains isolated
    expect(await checkRateLimit(mockKv, 'admin', ip)).toBe(true);

    await clearFailures(mockKv, 'family', ip);
    expect(await checkRateLimit(mockKv, 'family', ip)).toBe(true);
  });
});

