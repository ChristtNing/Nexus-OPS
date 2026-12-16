import crypto from 'crypto';
import type { NextRequest, NextResponse } from 'next/server';
import { validatePublicHttpUrl, sanitizeExternalHref } from './security';
import { formatWechatHtml } from './ops-logic';
import type { AccountConnectorType } from './types';

export const ACCOUNT_SESSION_COOKIE = 'easel_acct_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours
const MAX_SESSIONS = 500;

export interface StoredAccountCredential {
  accountId: string;
  connectorType: AccountConnectorType;
  handle: string;
  externalId: string;
  instanceUrl?: string;
  // Secrets stay strictly in server-side memory, never serialized to client/localStorage/Firestore
  secretToken?: string;
  secondarySecret?: string;
  verifiedAt: string;
}

interface SessionBucket {
  expiresAt: number;
  credentials: Map<string, StoredAccountCredential>;
}

const globalForVault = globalThis as typeof globalThis & {
  __easelAccountVault?: Map<string, SessionBucket>;
};

function getVault(): Map<string, SessionBucket> {
  if (!globalForVault.__easelAccountVault) {
    globalForVault.__easelAccountVault = new Map();
  }
  return globalForVault.__easelAccountVault;
}

function pruneVault(vault: Map<string, SessionBucket>): void {
  const now = Date.now();
  for (const [sid, bucket] of vault.entries()) {
    if (bucket.expiresAt <= now) {
      vault.delete(sid);
    }
  }
  while (vault.size > MAX_SESSIONS) {
    const oldestKey = vault.keys().next().value;
    if (!oldestKey) break;
    vault.delete(oldestKey);
  }
}

export function getOrCreateSessionId(req: NextRequest): {
  sessionId: string;
  isNew: boolean;
} {
  const existing = req.cookies.get(ACCOUNT_SESSION_COOKIE)?.value;
  if (existing && /^[a-f0-9]{32,64}$/.test(existing)) {
    return { sessionId: existing, isNew: false };
  }
  return { sessionId: crypto.randomBytes(24).toString('hex'), isNew: true };
}

export function attachSessionCookie(res: NextResponse, sessionId: string): void {
  // Unpartitioned HttpOnly; Secure; SameSite=None for AI Studio cross-origin iframe compatibility
  const isLocalHttp =
    !process.env.APP_URL || process.env.APP_URL.startsWith('http://localhost');
  res.cookies.set(ACCOUNT_SESSION_COOKIE, sessionId, {
    httpOnly: true,
    secure: !isLocalHttp,
    sameSite: isLocalHttp ? 'lax' : 'none',
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  });
}

export function verifyMutationOrigin(req: NextRequest): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true; // Same-origin non-CORS or server test requests
  let originUrl: URL;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }

  const allowedOrigins = new Set<string>();
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl && appUrl !== 'MY_APP_URL') {
    try {
      allowedOrigins.add(new URL(appUrl).origin);
    } catch {
      // Ignore invalid env
    }
  }
  const forwardedHost = req.headers.get('x-forwarded-host') || req.headers.get('host');
  const forwardedProto = req.headers.get('x-forwarded-proto') || 'https';
  if (forwardedHost) {
    allowedOrigins.add(`${forwardedProto}://${forwardedHost}`);
    allowedOrigins.add(`http://${forwardedHost}`);
    allowedOrigins.add(`https://${forwardedHost}`);
  }
  if (allowedOrigins.size === 0) return true;
  return allowedOrigins.has(originUrl.origin);
}

export function saveCredentialToVault(
  sessionId: string,
  cred: StoredAccountCredential
): void {
  const vault = getVault();
  pruneVault(vault);
  let bucket = vault.get(sessionId);
  if (!bucket) {
    bucket = {
      expiresAt: Date.now() + SESSION_TTL_MS,
      credentials: new Map(),
    };
    vault.set(sessionId, bucket);
  } else {
    bucket.expiresAt = Date.now() + SESSION_TTL_MS;
  }
  bucket.credentials.set(cred.accountId, cred);
}

export function getCredentialFromVault(
  sessionId: string,
  accountId: string
): StoredAccountCredential | undefined {
  const vault = getVault();
  const bucket = vault.get(sessionId);
  if (!bucket) return undefined;
  if (bucket.expiresAt <= Date.now()) {
    vault.delete(sessionId);
    return undefined;
  }
  return bucket.credentials.get(accountId);
}

export function deleteCredentialFromVault(
  sessionId: string,
  accountId: string
): void {
  const vault = getVault();
  vault.get(sessionId)?.credentials.delete(accountId);
}

export function listActiveCredentialAccountIds(sessionId: string): string[] {
  const vault = getVault();
  const bucket = vault.get(sessionId);
  if (!bucket || bucket.expiresAt <= Date.now()) return [];
  return Array.from(bucket.credentials.keys());
}

export interface SyncedPostRecord {
  externalPostId: string;
  title: string;
  publishedDate: string;
  views: number;
  likes: number;
  comments: number;
  saves: number;
  shares: number;
  postUrl: string;
}

export interface AccountSyncResult {
  followers: number;
  postsCount: number;
  displayName?: string;
  profileUrl?: string;
  externalId?: string;
  posts: SyncedPostRecord[];
  sourceLabel: string;
}

async function fetchJsonSafe<T>(
  url: string,
  init?: RequestInit,
  timeoutMs = 9000
): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; Nexus/1.0)',
        Accept: 'application/json',
        ...(init?.headers || {}),
      },
    });
    const text = await res.text();
    let json: unknown = null;
    try {
      json = JSON.parse(text);
    } catch {
      // Non-JSON response
    }
    if (!res.ok) {
      const detail =
        (json as { message?: string; error?: string; errmsg?: string })?.message ||
        (json as { error?: string })?.error ||
        (json as { errmsg?: string })?.errmsg ||
        text.slice(0, 140);
      throw new Error(`上游平台返回 HTTP ${res.status}${detail ? `：${detail}` : ''}`);
    }
    return json as T;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeIsoDate(raw?: string): string {
  if (!raw) return new Date().toISOString().slice(0, 10);
  const ts = Date.parse(raw);
  if (Number.isNaN(ts)) return new Date().toISOString().slice(0, 10);
  return new Date(ts).toISOString().slice(0, 10);
}

// --- Real Platform Verification & Binding ---

export async function verifyAndBindAccount(params: {
  connectorType: AccountConnectorType;
  handle: string;
  secretToken?: string;
  secondarySecret?: string;
  instanceUrl?: string;
}): Promise<{
  handle: string;
  externalId: string;
  profileUrl: string;
  instanceUrl?: string;
  followers: number;
  postsCount: number;
  canDirectPublish: boolean;
  canAutoSync: boolean;
  secretToStore?: string;
  secondaryToStore?: string;
  posts: SyncedPostRecord[];
}> {
  const handle = params.handle.trim().replace(/^@/, '');

  switch (params.connectorType) {
    case 'bluesky': {
      const serviceOrigin = 'https://bsky.social';
      let did = '';
      let resolvedHandle = handle;
      let accessJwt = '';
      let canDirectPublish = false;

      if (params.secretToken?.trim()) {
        const session = await fetchJsonSafe<{
          did: string;
          handle: string;
          accessJwt: string;
        }>(`${serviceOrigin}/xrpc/com.atproto.server.createSession`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            identifier: handle,
            password: params.secretToken.trim(),
          }),
        });
        did = session.did;
        resolvedHandle = session.handle;
        accessJwt = session.accessJwt;
        canDirectPublish = true;
      }

      const synced = await syncBlueskyAccount(resolvedHandle, accessJwt || undefined);
      return {
        handle: `@${resolvedHandle}`,
        externalId: did || synced.externalId || resolvedHandle,
        profileUrl: `https://bsky.app/profile/${resolvedHandle}`,
        instanceUrl: serviceOrigin,
        followers: synced.followers,
        postsCount: synced.postsCount,
        canDirectPublish,
        canAutoSync: true,
        secretToStore: params.secretToken?.trim() || undefined,
        posts: synced.posts,
      };
    }

    case 'mastodon': {
      const rawInstance = (params.instanceUrl || 'https://mastodon.social').trim();
      const check = validatePublicHttpUrl(rawInstance);
      if (!check.ok || !check.url || check.url.protocol !== 'https:') {
        throw new Error('请输入有效的 https:// Mastodon 实例地址（如 https://mastodon.social）');
      }
      const origin = check.url.origin;

      if (params.secretToken?.trim()) {
        const me = await fetchJsonSafe<{
          id: string;
          acct: string;
          username: string;
          url: string;
          followers_count: number;
          statuses_count: number;
        }>(`${origin}/api/v1/accounts/verify_credentials`, {
          headers: { Authorization: `Bearer ${params.secretToken.trim()}` },
        });
        const posts = await fetchMastodonStatuses(origin, me.id, params.secretToken.trim());
        return {
          handle: `@${me.acct || me.username}`,
          externalId: me.id,
          profileUrl: sanitizeExternalHref(me.url) || `${origin}/@${me.username}`,
          instanceUrl: origin,
          followers: Number(me.followers_count || 0),
          postsCount: Number(me.statuses_count || 0),
          canDirectPublish: true,
          canAutoSync: true,
          secretToStore: params.secretToken.trim(),
          posts,
        };
      }

      // Public read-only sync without access token
      const synced = await syncMastodonPublic(origin, handle);
      return {
        handle: `@${handle}`,
        externalId: synced.externalId || handle,
        profileUrl: synced.profileUrl || `${origin}/@${handle}`,
        instanceUrl: origin,
        followers: synced.followers,
        postsCount: synced.postsCount,
        canDirectPublish: false,
        canAutoSync: true,
        posts: synced.posts,
      };
    }

    case 'devto': {
      if (params.secretToken?.trim()) {
        const me = await fetchJsonSafe<{
          id: number;
          username: string;
          name: string;
        }>('https://dev.to/api/users/me', {
          headers: { 'api-key': params.secretToken.trim() },
        });
        const synced = await syncDevtoAccount(me.username, params.secretToken.trim());
        return {
          handle: `@${me.username}`,
          externalId: String(me.id),
          profileUrl: `https://dev.to/${me.username}`,
          followers: synced.followers,
          postsCount: synced.postsCount,
          canDirectPublish: true,
          canAutoSync: true,
          secretToStore: params.secretToken.trim(),
          posts: synced.posts,
        };
      }

      const synced = await syncDevtoAccount(handle);
      return {
        handle: `@${handle}`,
        externalId: handle,
        profileUrl: `https://dev.to/${handle}`,
        followers: synced.followers,
        postsCount: synced.postsCount,
        canDirectPublish: false,
        canAutoSync: true,
        posts: synced.posts,
      };
    }

    case 'wechat_oa': {
      const appId = handle;
      const appSecret = params.secretToken?.trim();
      if (!appId || !appSecret) {
        throw new Error('绑定微信公众号直发需要填写 AppID 与 AppSecret');
      }
      const tokenRes = await fetchJsonSafe<{
        access_token?: string;
        errcode?: number;
        errmsg?: string;
      }>(
        `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(
          appId
        )}&secret=${encodeURIComponent(appSecret)}`
      );
      if (!tokenRes.access_token) {
        throw new Error(
          `微信接口校验未通过（errcode ${tokenRes.errcode ?? 'unknown'}）：${
            tokenRes.errmsg || '请确认 AppID/AppSecret 及服务器 IP 白名单'
          }`
        );
      }
      return {
        handle: `公众号 (${appId.slice(0, 6)}…)`,
        externalId: appId,
        profileUrl: 'https://mp.weixin.qq.com',
        followers: 0,
        postsCount: 0,
        canDirectPublish: true,
        canAutoSync: true,
        secretToStore: appSecret,
        secondaryToStore: appId,
        posts: [],
      };
    }

    case 'bilibili_public': {
      const uidMatch = handle.match(/(\d{1,16})/);
      const uid = uidMatch?.[1];
      if (!uid) {
        throw new Error('请输入 B站数字 UID（或包含 UID 的主页链接，如 space.bilibili.com/12345）');
      }
      const synced = await syncBilibiliPublic(uid);
      return {
        handle: synced.displayName || `B站 UID:${uid}`,
        externalId: uid,
        profileUrl: `https://space.bilibili.com/${uid}`,
        followers: synced.followers,
        postsCount: synced.postsCount,
        canDirectPublish: false,
        canAutoSync: true,
        posts: synced.posts,
      };
    }

    case 'webhook': {
      const rawUrl = (params.instanceUrl || '').trim();
      const check = validatePublicHttpUrl(rawUrl);
      if (!check.ok || !check.url || check.url.protocol !== 'https:') {
        throw new Error('自定义发布网关/Webhook 必须是公网可访问的 https:// 地址');
      }
      return {
        handle: handle || check.url.hostname,
        externalId: check.url.hostname,
        profileUrl: check.url.origin,
        instanceUrl: check.url.toString(),
        followers: 0,
        postsCount: 0,
        canDirectPublish: true,
        canAutoSync: true,
        secretToStore: params.secretToken?.trim() || undefined,
        posts: [],
      };
    }

    default:
      throw new Error('该连接方式无需在线登录，请直接填写账号基础信息保存');
  }
}

// --- Real Live Backend Data Sync Engines ---

async function syncBlueskyAccount(
  actor: string,
  accessJwt?: string
): Promise<AccountSyncResult> {
  const cleanActor = actor.replace(/^@/, '');
  const base = accessJwt ? 'https://bsky.social' : 'https://public.api.bsky.app';
  const headers: Record<string, string> = accessJwt
    ? { Authorization: `Bearer ${accessJwt}` }
    : {};

  const [profile, feed] = await Promise.all([
    fetchJsonSafe<{
      did?: string;
      handle?: string;
      displayName?: string;
      followersCount?: number;
      postsCount?: number;
    }>(`${base}/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(cleanActor)}`, {
      headers,
    }),
    fetchJsonSafe<{
      feed?: Array<{
        post?: {
          uri?: string;
          cid?: string;
          record?: { text?: string; createdAt?: string };
          likeCount?: number;
          replyCount?: number;
          repostCount?: number;
          quoteCount?: number;
          indexedAt?: string;
        };
      }>;
    }>(
      `${base}/xrpc/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(
        cleanActor
      )}&limit=15&filter=posts_no_replies`,
      { headers }
    ),
  ]);

  const posts: SyncedPostRecord[] = (feed.feed || [])
    .map((entry) => entry.post)
    .filter((p): p is NonNullable<typeof p> => Boolean(p?.uri))
    .map((p) => {
      const rkey = p.uri!.split('/').pop() || p.cid || '';
      const rawText = (p.record?.text || '').replace(/\s+/g, ' ').trim();
      return {
        externalPostId: p.uri!,
        title: rawText.slice(0, 72) || 'Bluesky 动态',
        publishedDate: normalizeIsoDate(p.record?.createdAt || p.indexedAt),
        views: 0,
        likes: Number(p.likeCount || 0),
        comments: Number(p.replyCount || 0),
        saves: Number(p.quoteCount || 0),
        shares: Number(p.repostCount || 0),
        postUrl: `https://bsky.app/profile/${profile.handle || cleanActor}/post/${rkey}`,
      };
    });

  return {
    followers: Number(profile.followersCount || 0),
    postsCount: Number(profile.postsCount || posts.length),
    displayName: profile.displayName || profile.handle,
    externalId: profile.did || cleanActor,
    profileUrl: `https://bsky.app/profile/${profile.handle || cleanActor}`,
    posts,
    sourceLabel: 'Bluesky ATProto 实时接口',
  };
}

async function fetchMastodonStatuses(
  origin: string,
  accountId: string,
  token?: string
): Promise<SyncedPostRecord[]> {
  const headers: Record<string, string> = token
    ? { Authorization: `Bearer ${token}` }
    : {};
  const list = await fetchJsonSafe<
    Array<{
      id: string;
      url?: string;
      content?: string;
      created_at?: string;
      favourites_count?: number;
      replies_count?: number;
      reblogs_count?: number;
    }>
  >(
    `${origin}/api/v1/accounts/${encodeURIComponent(
      accountId
    )}/statuses?limit=15&exclude_reblogs=true`,
    { headers }
  );

  return (Array.isArray(list) ? list : []).map((st) => {
    const plain = (st.content || '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    return {
      externalPostId: st.id,
      title: plain.slice(0, 72) || 'Mastodon 动态',
      publishedDate: normalizeIsoDate(st.created_at),
      views: 0,
      likes: Number(st.favourites_count || 0),
      comments: Number(st.replies_count || 0),
      saves: 0,
      shares: Number(st.reblogs_count || 0),
      postUrl: sanitizeExternalHref(st.url) || origin,
    };
  });
}

async function syncMastodonPublic(
  origin: string,
  acct: string,
  token?: string
): Promise<AccountSyncResult> {
  const clean = acct.replace(/^@/, '');
  const headers: Record<string, string> = token
    ? { Authorization: `Bearer ${token}` }
    : {};
  const profile = await fetchJsonSafe<{
    id: string;
    username: string;
    display_name?: string;
    url?: string;
    followers_count?: number;
    statuses_count?: number;
  }>(`${origin}/api/v1/accounts/lookup?acct=${encodeURIComponent(clean)}`, {
    headers,
  });

  const posts = await fetchMastodonStatuses(origin, profile.id, token);
  return {
    followers: Number(profile.followers_count || 0),
    postsCount: Number(profile.statuses_count || posts.length),
    displayName: profile.display_name || profile.username,
    externalId: profile.id,
    profileUrl: sanitizeExternalHref(profile.url) || `${origin}/@${profile.username}`,
    posts,
    sourceLabel: `Mastodon (${new URL(origin).hostname}) 实时接口`,
  };
}

async function syncDevtoAccount(
  username: string,
  apiKey?: string
): Promise<AccountSyncResult> {
  const cleanUser = username.replace(/^@/, '');
  const articles = apiKey
    ? await fetchJsonSafe<
        Array<{
          id: number;
          title: string;
          url: string;
          published_at?: string;
          page_views_count?: number;
          positive_reactions_count?: number;
          comments_count?: number;
        }>
      >('https://dev.to/api/articles/me/published?per_page=15', {
        headers: { 'api-key': apiKey },
      })
    : await fetchJsonSafe<
        Array<{
          id: number;
          title: string;
          url: string;
          published_at?: string;
          positive_reactions_count?: number;
          comments_count?: number;
        }>
      >(
        `https://dev.to/api/articles?username=${encodeURIComponent(
          cleanUser
        )}&per_page=15`
      );

  const posts: SyncedPostRecord[] = (Array.isArray(articles) ? articles : []).map(
    (art) => ({
      externalPostId: String(art.id),
      title: art.title.slice(0, 100),
      publishedDate: normalizeIsoDate(art.published_at),
      views: Number(('page_views_count' in art ? art.page_views_count : 0) || 0),
      likes: Number(art.positive_reactions_count || 0),
      comments: Number(art.comments_count || 0),
      saves: 0,
      shares: 0,
      postUrl: sanitizeExternalHref(art.url) || `https://dev.to/${cleanUser}`,
    })
  );

  return {
    followers: 0,
    postsCount: posts.length,
    externalId: cleanUser,
    profileUrl: `https://dev.to/${cleanUser}`,
    posts,
    sourceLabel: apiKey ? 'DEV.to 认证后台 API' : 'DEV.to 公开主页 API',
  };
}

async function syncBilibiliPublic(uid: string): Promise<AccountSyncResult> {
  const [statRes, cardRes] = await Promise.all([
    fetchJsonSafe<{
      code: number;
      data?: { follower?: number };
    }>(`https://api.bilibili.com/x/relation/stat?vmid=${encodeURIComponent(uid)}`),
    fetchJsonSafe<{
      code: number;
      data?: {
        card?: { name?: string; fans?: number };
        archive_count?: number;
      };
    }>(`https://api.bilibili.com/x/web-interface/card?mid=${encodeURIComponent(uid)}`).catch(
      () => ({ code: -1, data: undefined })
    ),
  ]);

  const followers = Number(statRes.data?.follower ?? cardRes.data?.card?.fans ?? 0);
  const postsCount = Number(cardRes.data?.archive_count ?? 0);
  const displayName = cardRes.data?.card?.name;

  return {
    followers,
    postsCount,
    displayName,
    externalId: uid,
    profileUrl: `https://space.bilibili.com/${uid}`,
    posts: [],
    sourceLabel: 'Bilibili 实时统计接口',
  };
}

export async function syncManagedAccountLive(params: {
  connectorType: AccountConnectorType;
  handle: string;
  externalId?: string;
  instanceUrl?: string;
  credential?: StoredAccountCredential;
}): Promise<AccountSyncResult> {
  switch (params.connectorType) {
    case 'bluesky': {
      const actor = params.externalId || params.handle.replace(/^@/, '');
      let accessJwt: string | undefined;
      if (params.credential?.secretToken) {
        const s = await fetchJsonSafe<{ accessJwt: string }>(
          'https://bsky.social/xrpc/com.atproto.server.createSession',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              identifier: params.handle.replace(/^@/, ''),
              password: params.credential.secretToken,
            }),
          }
        ).catch(() => null);
        accessJwt = s?.accessJwt;
      }
      return syncBlueskyAccount(actor, accessJwt);
    }

    case 'mastodon': {
      const raw = params.instanceUrl || params.credential?.instanceUrl || 'https://mastodon.social';
      const check = validatePublicHttpUrl(raw);
      if (!check.ok || !check.url) throw new Error('无效的 Mastodon 实例地址');
      return syncMastodonPublic(
        check.url.origin,
        params.handle,
        params.credential?.secretToken
      );
    }

    case 'devto': {
      return syncDevtoAccount(params.handle, params.credential?.secretToken);
    }

    case 'bilibili_public': {
      const uid = (params.externalId || params.handle).match(/(\d{1,16})/)?.[1];
      if (!uid) throw new Error('缺少有效的 B站 UID');
      return syncBilibiliPublic(uid);
    }

    case 'webhook': {
      const raw = params.instanceUrl || params.credential?.instanceUrl || '';
      const check = validatePublicHttpUrl(raw);
      if (!check.ok || !check.url || check.url.protocol !== 'https:') {
        throw new Error('Webhook 地址无效');
      }
      const headers: Record<string, string> = {};
      if (params.credential?.secretToken) {
        headers.Authorization = `Bearer ${params.credential.secretToken}`;
      }
      const data = await fetchJsonSafe<{
        followers?: number;
        postsCount?: number;
        posts?: Array<{
          id?: string;
          title?: string;
          publishedDate?: string;
          views?: number;
          likes?: number;
          comments?: number;
          saves?: number;
          shares?: number;
          url?: string;
        }>;
      }>(check.url.toString(), { method: 'GET', headers });

      const posts: SyncedPostRecord[] = (Array.isArray(data.posts) ? data.posts : []).map(
        (p, idx) => ({
          externalPostId: String(p.id || `wh_${idx}`),
          title: String(p.title || 'Webhook 同步作品').slice(0, 120),
          publishedDate: normalizeIsoDate(p.publishedDate),
          views: Math.max(0, Number(p.views || 0)),
          likes: Math.max(0, Number(p.likes || 0)),
          comments: Math.max(0, Number(p.comments || 0)),
          saves: Math.max(0, Number(p.saves || 0)),
          shares: Math.max(0, Number(p.shares || 0)),
          postUrl: sanitizeExternalHref(p.url) || '',
        })
      );

      return {
        followers: Math.max(0, Number(data.followers || 0)),
        postsCount: Math.max(0, Number(data.postsCount || posts.length)),
        posts,
        sourceLabel: `自建网关 (${check.url.hostname})`,
      };
    }

    default:
      throw new Error(
        '该平台未开放个人免审核直连读取接口，可通过「自定义发布/同步网关」或下方的真实后台数据批量导入同步。'
      );
  }
}

// --- Real Direct Publishing Engine ---

export async function publishDirectToAccount(params: {
  credential: StoredAccountCredential;
  title: string;
  body: string;
  tags: string[];
  wechatTheme?: 'editorial' | 'cobalt' | 'minimal';
}): Promise<{
  publishedUrl: string;
  externalPostId: string;
  platformMessage: string;
}> {
  const { credential, title, body, tags } = params;
  const tagLine = tags.length > 0 ? tags.map((t) => `#${t.replace(/^#/, '')}`).join(' ') : '';
  const combinedText = [title.trim(), body.trim(), tagLine].filter(Boolean).join('\n\n');

  switch (credential.connectorType) {
    case 'bluesky': {
      if (!credential.secretToken) {
        throw new Error('该 Bluesky 账号未验证 App Password，请在账号库重新登录绑定');
      }
      const session = await fetchJsonSafe<{ did: string; handle: string; accessJwt: string }>(
        'https://bsky.social/xrpc/com.atproto.server.createSession',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            identifier: credential.handle.replace(/^@/, ''),
            password: credential.secretToken,
          }),
        }
      );

      const postText = combinedText.slice(0, 300);
      const created = await fetchJsonSafe<{ uri: string; cid: string }>(
        'https://bsky.social/xrpc/com.atproto.repo.createRecord',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.accessJwt}`,
          },
          body: JSON.stringify({
            repo: session.did,
            collection: 'app.bsky.feed.post',
            record: {
              $type: 'app.bsky.feed.post',
              text: postText,
              createdAt: new Date().toISOString(),
            },
          }),
        }
      );
      const rkey = created.uri.split('/').pop() || '';
      return {
        externalPostId: created.uri,
        publishedUrl: `https://bsky.app/profile/${session.handle}/post/${rkey}`,
        platformMessage: `已直接发布至 Bluesky (@${session.handle})`,
      };
    }

    case 'mastodon': {
      if (!credential.secretToken || !credential.instanceUrl) {
        throw new Error('Mastodon 授权凭证缺失，请在账号库重新绑定');
      }
      const check = validatePublicHttpUrl(credential.instanceUrl);
      if (!check.ok || !check.url) throw new Error('无效的 Mastodon 实例地址');
      const created = await fetchJsonSafe<{ id: string; url?: string }>(
        `${check.url.origin}/api/v1/statuses`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${credential.secretToken}`,
          },
          body: JSON.stringify({
            status: combinedText.slice(0, 500),
            visibility: 'public',
          }),
        }
      );
      return {
        externalPostId: created.id,
        publishedUrl: sanitizeExternalHref(created.url) || check.url.origin,
        platformMessage: `已直接发布至 Mastodon (${credential.handle})`,
      };
    }

    case 'devto': {
      if (!credential.secretToken) {
        throw new Error('DEV.to API Key 缺失，请在账号库重新绑定');
      }
      const created = await fetchJsonSafe<{ id: number; url: string }>(
        'https://dev.to/api/articles',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'api-key': credential.secretToken,
          },
          body: JSON.stringify({
            article: {
              title: title.trim() || body.trim().slice(0, 60),
              body_markdown: body.trim(),
              published: true,
              tags: tags
                .map((t) => t.replace(/[^a-zA-Z0-9]/g, '').toLowerCase())
                .filter(Boolean)
                .slice(0, 4),
            },
          }),
        }
      );
      return {
        externalPostId: String(created.id),
        publishedUrl: sanitizeExternalHref(created.url) || 'https://dev.to',
        platformMessage: `已直接发布至 DEV.to (${credential.handle})`,
      };
    }

    case 'wechat_oa': {
      if (!credential.secretToken || !credential.secondarySecret) {
        throw new Error('微信公众号 AppID/AppSecret 会话已过期，请重新绑定');
      }
      const tokenRes = await fetchJsonSafe<{ access_token?: string; errmsg?: string }>(
        `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(
          credential.secondarySecret
        )}&secret=${encodeURIComponent(credential.secretToken)}`
      );
      if (!tokenRes.access_token) {
        throw new Error(`获取微信 access_token 失败：${tokenRes.errmsg || '请检查配置'}`);
      }
      const htmlContent = formatWechatHtml(title, body, params.wechatTheme || 'cobalt');
      const draftRes = await fetchJsonSafe<{ media_id?: string; errmsg?: string }>(
        `https://api.weixin.qq.com/cgi-bin/draft/add?access_token=${encodeURIComponent(
          tokenRes.access_token
        )}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            articles: [
              {
                title: (title.trim() || '未命名图文').slice(0, 64),
                content: htmlContent,
                digest: body.trim().slice(0, 100),
              },
            ],
          }),
        }
      );
      if (!draftRes.media_id) {
        throw new Error(
          `推送公众号草稿箱失败：${
            draftRes.errmsg || '请确认已配置封面素材权限（thumb_media_id）与接口权限'
          }`
        );
      }
      return {
        externalPostId: draftRes.media_id,
        publishedUrl: 'https://mp.weixin.qq.com',
        platformMessage: `已直推至微信公众号草稿箱（media_id: ${draftRes.media_id}）`,
      };
    }

    case 'webhook': {
      if (!credential.instanceUrl) {
        throw new Error('自定义网关 URL 缺失');
      }
      const check = validatePublicHttpUrl(credential.instanceUrl);
      if (!check.ok || !check.url || check.url.protocol !== 'https:') {
        throw new Error('自定义发布网关地址无效');
      }
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (credential.secretToken) {
        headers.Authorization = `Bearer ${credential.secretToken}`;
      }
      const res = await fetchJsonSafe<{ id?: string; url?: string; message?: string }>(
        check.url.toString(),
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            source: 'nexus',
            accountHandle: credential.handle,
            title: title.trim(),
            body: body.trim(),
            tags,
            publishedAt: new Date().toISOString(),
          }),
        }
      );
      return {
        externalPostId: String(res?.id || `wh_${Date.now()}`),
        publishedUrl: sanitizeExternalHref(res?.url) || check.url.origin,
        platformMessage: res?.message || `已通过自建网关推送至 ${credential.handle}`,
      };
    }

    default:
      throw new Error('当前绑定方式暂不支持 API 直发，请使用「复制成品 + 打开创作后台」发布');
  }
}
