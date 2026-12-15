import type { AppSettings, ContentSource, SyncCache } from '../types';

export interface CloudAuthStatus {
  cloudMode: boolean;
  familyAuthenticated: boolean;
  adminAuthenticated: boolean;
  youtubeKeyConfigured: boolean;
}

export interface CloudBootstrapResponse {
  settings: AppSettings;
  cache: SyncCache;
  youtubeKeyConfigured: boolean;
  syncError: string | null;
}

const DEFAULT_LOCAL_STATUS: CloudAuthStatus = {
  cloudMode: false,
  familyAuthenticated: false,
  adminAuthenticated: false,
  youtubeKeyConfigured: false,
};

async function readJsonSafe<T>(response: Response): Promise<T | null> {
  const ct = response.headers.get('content-type') || '';
  if (!ct.toLowerCase().includes('application/json')) {
    return null;
  }
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export async function fetchCloudAuthStatus(): Promise<CloudAuthStatus> {
  try {
    const res = await fetch('/api/auth/status', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    if (!res.ok) return DEFAULT_LOCAL_STATUS;
    const data = await readJsonSafe<Partial<CloudAuthStatus>>(res);
    if (!data || data.cloudMode !== true) {
      return DEFAULT_LOCAL_STATUS;
    }
    return {
      cloudMode: true,
      familyAuthenticated: Boolean(data.familyAuthenticated),
      adminAuthenticated: Boolean(data.adminAuthenticated),
      youtubeKeyConfigured: Boolean(data.youtubeKeyConfigured),
    };
  } catch {
    return DEFAULT_LOCAL_STATUS;
  }
}

export async function loginFamily(
  code: string
): Promise<{ ok: boolean; message?: string }> {
  try {
    const res = await fetch('/api/auth/family', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    });
    const data = await readJsonSafe<{ ok?: boolean; message?: string }>(res);
    if (res.ok && data?.ok) {
      return { ok: true };
    }
    return { ok: false, message: data?.message || '家庭存取碼驗證失敗' };
  } catch {
    return { ok: false, message: '無法連線至伺服器，請檢查上網狀態。' };
  }
}

export async function logoutFamily(): Promise<void> {
  try {
    await fetch('/api/auth/family-logout', {
      method: 'POST',
      credentials: 'same-origin',
    });
  } catch {
    // ignore
  }
}

export async function loginAdmin(
  password: string
): Promise<{ ok: boolean; message?: string }> {
  try {
    const res = await fetch('/api/auth/admin', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    const data = await readJsonSafe<{ ok?: boolean; message?: string }>(res);
    if (res.ok && data?.ok) {
      return { ok: true };
    }
    return { ok: false, message: data?.message || '家長管理密碼唔啱' };
  } catch {
    return { ok: false, message: '無法連線至伺服器，請檢查上網狀態。' };
  }
}

export async function logoutAdmin(): Promise<void> {
  try {
    await fetch('/api/auth/admin-logout', {
      method: 'POST',
      credentials: 'same-origin',
    });
  } catch {
    // ignore
  }
}

export async function fetchCloudBootstrap(): Promise<CloudBootstrapResponse> {
  const res = await fetch('/api/bootstrap', {
    method: 'GET',
    credentials: 'same-origin',
    cache: 'no-store',
  });
  const data = await readJsonSafe<CloudBootstrapResponse & { message?: string }>(res);
  if (!res.ok || !data || !data.settings || !data.cache) {
    throw new Error(data?.message || `載入雲端資料失敗（HTTP ${res.status}）`);
  }
  return data;
}

export async function saveCloudSettings(
  settings: AppSettings
): Promise<{ settings: AppSettings }> {
  const res = await fetch('/api/settings', {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ settings }),
  });
  const data = await readJsonSafe<{ ok?: boolean; settings?: AppSettings; message?: string }>(res);
  if (!res.ok || !data?.settings) {
    throw new Error(data?.message || `儲存雲端設定失敗（HTTP ${res.status}）`);
  }
  return { settings: data.settings };
}

export async function addCloudSource(input: string): Promise<{
  source: ContentSource;
  settings: AppSettings;
  cache: SyncCache;
}> {
  const res = await fetch('/api/sources/add', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ input }),
  });
  const data = await readJsonSafe<{
    ok?: boolean;
    source?: ContentSource;
    settings?: AppSettings;
    cache?: SyncCache;
    message?: string;
  }>(res);
  if (!res.ok || !data?.source || !data?.settings || !data?.cache) {
    throw new Error(data?.message || `新增雲端來源失敗（HTTP ${res.status}）`);
  }
  return { source: data.source, settings: data.settings, cache: data.cache };
}

export async function triggerCloudSync(sourceId?: string): Promise<{
  settings: AppSettings;
  cache: SyncCache;
  error: string | null;
}> {
  const res = await fetch('/api/sync', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sourceId ? { sourceId } : {}),
  });
  const data = await readJsonSafe<{
    settings?: AppSettings;
    cache?: SyncCache;
    error?: string | null;
    message?: string;
  }>(res);
  if (!res.ok || !data?.settings || !data?.cache) {
    throw new Error(data?.message || `雲端同步失敗（HTTP ${res.status}）`);
  }
  return { settings: data.settings, cache: data.cache, error: data.error ?? null };
}

export async function testCloudYouTubeKey(): Promise<
  { ok: true } | { ok: false; message: string }
> {
  try {
    const res = await fetch('/api/youtube/test', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    const data = await readJsonSafe<{ ok?: boolean; message?: string }>(res);
    if (res.ok && data?.ok) {
      return { ok: true };
    }
    return { ok: false, message: data?.message || '驗證失敗' };
  } catch {
    return { ok: false, message: '網絡連線失敗，請稍後再試。' };
  }
}
