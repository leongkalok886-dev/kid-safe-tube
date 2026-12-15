import type { KVNamespace } from '@cloudflare/workers-types';
import type { Env } from './types';

export const FAMILY_COOKIE_NAME = 'kidtube_family';
export const ADMIN_COOKIE_NAME = 'kidtube_admin';
export const FAMILY_TTL_SECONDS = 180 * 24 * 60 * 60; // 180 days
export const ADMIN_TTL_SECONDS = 12 * 60 * 60; // 12 hours

const RATE_LIMIT_MAX_FAILURES = 6;
const RATE_LIMIT_TTL_SECONDS = 600; // 10 minutes

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(value: string): Uint8Array | null {
  try {
    const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch {
    return null;
  }
}

export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const hashA = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(a)));
  const hashB = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(b)));
  let diff = 0;
  for (let i = 0; i < hashA.length; i++) {
    diff |= hashA[i] ^ hashB[i];
  }
  return diff === 0;
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  );
}

export async function signToken(
  role: 'family' | 'admin',
  ttlSeconds: number,
  secret: string
): Promise<string> {
  const nonceBytes = new Uint8Array(8);
  crypto.getRandomValues(nonceBytes);
  const payload = {
    role,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    nonce: toBase64Url(nonceBytes),
  };
  const encodedPayload = toBase64Url(encoder.encode(JSON.stringify(payload)));
  const key = await importHmacKey(secret);
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(encodedPayload));
  return `${encodedPayload}.${toBase64Url(new Uint8Array(sig))}`;
}

export async function verifyToken(
  token: string,
  expectedRole: 'family' | 'admin',
  secret: string
): Promise<boolean> {
  if (!token || !secret) return false;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx === token.length - 1) return false;

  const encodedPayload = token.slice(0, dotIdx);
  const encodedSig = token.slice(dotIdx + 1);
  if (encodedSig.includes('.')) return false;

  const sigBytes = fromBase64Url(encodedSig);
  const payloadBytes = fromBase64Url(encodedPayload);
  if (!sigBytes || !payloadBytes) return false;

  try {
    const key = await importHmacKey(secret);
    const sigCopy = new Uint8Array(sigBytes.length);
    sigCopy.set(sigBytes);
    const ok = await crypto.subtle.verify(
      'HMAC',
      key,
      sigCopy,
      encoder.encode(encodedPayload)
    );
    if (!ok) return false;

    const payload = JSON.parse(decoder.decode(payloadBytes)) as {
      role?: unknown;
      exp?: unknown;
    };
    if (payload.role !== expectedRole) return false;
    if (typeof payload.exp !== 'number') return false;
    return payload.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

export function parseCookies(request: Request): Record<string, string> {
  const header = request.headers.get('Cookie') || '';
  const cookies: Record<string, string> = {};
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const name = part.slice(0, eq).trim();
    const val = part.slice(eq + 1).trim();
    if (name) {
      cookies[name] = decodeURIComponent(val);
    }
  }
  return cookies;
}

export function isHttpsRequest(request: Request): boolean {
  const url = new URL(request.url);
  if (url.protocol === 'https:') return true;
  return request.headers.get('X-Forwarded-Proto') === 'https';
}

export function buildCookie(
  name: string,
  value: string,
  maxAgeSeconds: number,
  isHttps: boolean,
  sameSite: 'Lax' | 'Strict'
): string {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    `SameSite=${sameSite}`,
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

export function clearCookie(
  name: string,
  isHttps: boolean,
  sameSite: 'Lax' | 'Strict'
): string {
  return buildCookie(name, '', 0, isHttps, sameSite);
}

export async function requireFamily(request: Request, env: Env): Promise<boolean> {
  if (!env.SESSION_SECRET) return false;
  const cookies = parseCookies(request);
  const token = cookies[FAMILY_COOKIE_NAME];
  if (!token) return false;
  return verifyToken(token, 'family', env.SESSION_SECRET);
}

export async function requireAdmin(request: Request, env: Env): Promise<boolean> {
  if (!env.SESSION_SECRET) return false;
  const hasFamily = await requireFamily(request, env);
  if (!hasFamily) return false;
  const cookies = parseCookies(request);
  const token = cookies[ADMIN_COOKIE_NAME];
  if (!token) return false;
  return verifyToken(token, 'admin', env.SESSION_SECRET);
}

export function getClientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP')?.trim() || 'local';
}

export async function checkRateLimit(
  kv: KVNamespace,
  scope: 'family' | 'admin',
  ip: string
): Promise<boolean> {
  const key = `rl:${scope}:${ip}`;
  const raw = await kv.get(key);
  if (!raw) return true;
  try {
    const parsed = JSON.parse(raw) as { count?: number };
    return (parsed.count ?? 0) < RATE_LIMIT_MAX_FAILURES;
  } catch {
    return true;
  }
}

export async function recordFailure(
  kv: KVNamespace,
  scope: 'family' | 'admin',
  ip: string
): Promise<number> {
  const key = `rl:${scope}:${ip}`;
  let count = 0;
  const raw = await kv.get(key);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as { count?: number };
      count = typeof parsed.count === 'number' ? parsed.count : 0;
    } catch {
      count = 0;
    }
  }
  const nextCount = count + 1;
  await kv.put(key, JSON.stringify({ count: nextCount }), {
    expirationTtl: RATE_LIMIT_TTL_SECONDS,
  });
  return nextCount;
}

export async function clearFailures(
  kv: KVNamespace,
  scope: 'family' | 'admin',
  ip: string
): Promise<void> {
  await kv.delete(`rl:${scope}:${ip}`);
}

export function jsonResponse(
  data: unknown,
  status = 200,
  extraHeaders?: HeadersInit
): Response {
  const headers = new Headers(extraHeaders);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(data), { status, headers });
}
