import type { KVNamespace } from '@cloudflare/workers-types';

export interface Env {
  KIDTUBE_KV: KVNamespace;
  YOUTUBE_API_KEY?: string;
  FAMILY_ACCESS_CODE: string;
  ADMIN_PASSWORD: string;
  SESSION_SECRET: string;
  ALLOWED_HOST?: string;
}

export const KV_KEYS = {
  SETTINGS: 'app:settings:v1',
  CACHE: 'app:cache:v1',
} as const;
