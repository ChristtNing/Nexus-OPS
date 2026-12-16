import {
  dedupeKeyForKol,
  evaluateKolMetrics,
  extractPublicEmails,
  normalizeKolHandle,
  parseHumanCount,
} from './kol-logic';
import { stripHtmlTags } from './ops-logic';
import { sanitizeExternalHref, validatePublicHttpUrl } from './security';
import type { KolPlatform, KolRecentWork } from './types';

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
const FETCH_TIMEOUT = 7500;
const MAX_HTML_BYTES = 1024 * 1024;

export interface DiscoveredKolProfile {
  platform: KolPlatform;
  handle: string;
  channelId?: string;
  nickname: string;
  profileUrl: string;
  bio: string;
  region: string;
  language: string;
  followers: number | null;
  avgViews: number | null;
  medianViews: number | null;
  medianLikes: number | null;
  engagementRatePct: number | null;
  email: string;
  hasDirectContact: boolean;
  sourceLabel: string;
  recentWorks: KolRecentWork[];
  metricsUpdatedAt: string;
}

async function fetchBounded(
  url: string,
  opts?: {
    method?: 'GET' | 'POST';
    body?: string;
    headers?: Record<string, string>;
    timeoutMs?: number;
    maxBytes?: number;
  }
): Promise<{ status: number; ok: boolean; text: string }> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts?.timeoutMs ?? FETCH_TIMEOUT);
  try {
    const res = await fetch(url, {
      method: opts?.method || 'GET',
      body: opts?.body,
      signal: ctrl.signal,
      cache: 'no-store',
      headers: {
        'User-Agent': UA,
        'Accept-Language': 'zh-CN,zh;q=0.9,en-US;q=0.8,en;q=0.7',
        ...(opts?.headers || {}),
      },
    });
    const maxBytes = opts?.maxBytes ?? MAX_HTML_BYTES;
    const reader = res.body?.getReader();
    if (!reader) {
      return { status: res.status, ok: res.ok, text: (await res.text()).slice(0, maxBytes) };
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          chunks.push(value.subarray(0, Math.max(0, value.byteLength - (total - maxBytes))));
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    }
    const combined = new Uint8Array(Math.min(total, maxBytes));
    let offset = 0;
    for (const c of chunks) {
      combined.set(c, offset);
      offset += c.byteLength;
    }
    return {
      status: res.status,
      ok: res.ok,
      text: new TextDecoder('utf-8').decode(combined),
    };
  } finally {
    clearTimeout(timer);
  }
}

function unescapeJsonString(raw: string): string {
  try {
    return JSON.parse(`"${raw.replace(/"/g, '\\"')}"`);
  } catch {
    return raw.replace(/\\u0026/g, '&').replace(/\\n/g, ' ');
  }
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim();
}

async function fetchYoutubeRssWorks(channelId: string): Promise<KolRecentWork[]> {
  if (!/^UC[a-zA-Z0-9_-]{10,}$/.test(channelId)) return [];
  try {
    const res = await fetchBounded(
      `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`,
      { maxBytes: 256 * 1024 }
    );
    if (!res.ok) return [];
    const works: KolRecentWork[] = [];
    const entries = res.text.matchAll(/<entry>([\s\S]*?)<\/entry>/g);
    for (const m of entries) {
      if (works.length >= 15) break;
      const block = m[1];
      const videoId = block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1] || `yt_${works.length + 1}`;
      const title = decodeXmlEntities(block.match(/<title>([\s\S]*?)<\/title>/)?.[1] || '');
      const url = block.match(/<link[^>]*rel="alternate"[^>]*href="([^"]+)"/)?.[1] || '';
      const published = block.match(/<published>([^<]+)<\/published>/)?.[1]?.slice(0, 10) || '';
      const viewsRaw = block.match(/views="(\d+)"/)?.[1];
      const likesRaw = block.match(/count="(\d+)"/)?.[1];
      if (!title) continue;
      works.push({
        id: videoId,
        title: title.slice(0, 180),
        url: sanitizeExternalHref(url) || `https://www.youtube.com/watch?v=${videoId}`,
        publishedDate: published,
        views: viewsRaw != null ? Number(viewsRaw) : undefined,
        likes: likesRaw != null ? Number(likesRaw) : undefined,
      });
    }
    return works;
  } catch {
    return [];
  }
}

export async function lookupYoutubeChannel(input: string): Promise<DiscoveredKolProfile> {
  let url = input.trim();
  if (/^UC[a-zA-Z0-9_-]{18,}$/.test(url)) {
    url = `https://www.youtube.com/channel/${url}`;
  } else if (!/^https?:\/\//i.test(url)) {
    const clean = url.replace(/^@+/, '');
    url = `https://www.youtube.com/@${encodeURIComponent(clean)}`;
  }

  const check = validatePublicHttpUrl(url);
  if (!check.ok || !check.url || !/youtube\.com$/i.test(check.url.hostname.replace(/^www\./, ''))) {
    throw new Error('请输入有效的 YouTube 频道链接、@handle 或 Channel ID');
  }

  const page = await fetchBounded(check.url.toString());
  if (!page.ok) {
    throw new Error(`YouTube 公开主页拉取失败 (HTTP ${page.status})`);
  }

  const channelId =
    page.text.match(/"externalId":"(UC[a-zA-Z0-9_-]+)"/)?.[1] ||
    page.text.match(/channel_id=(UC[a-zA-Z0-9_-]+)/)?.[1] ||
    check.url.pathname.match(/\/channel\/(UC[a-zA-Z0-9_-]+)/)?.[1];

  const rawTitle =
    page.text.match(/<meta property="og:title" content="([^"]+)"/)?.[1] ||
    page.text.match(/<title>([^<]+)<\/title>/)?.[1]?.replace(/\s*-\s*YouTube$/i, '') ||
    '';
  const rawDesc =
    page.text.match(/"description":"([^"]{0,1200})"/)?.[1] ||
    page.text.match(/<meta property="og:description" content="([^"]+)"/)?.[1] ||
    '';
  const bio = unescapeJsonString(rawDesc).slice(0, 600);
  const subsText =
    page.text.match(/"subscriberCountText":\{"simpleText":"([^"]+)"/)?.[1] ||
    page.text.match(/(\d+(?:\.\d+)?[KMB]?\s*subscribers)/i)?.[1] ||
    '';
  const handleMatch =
    page.text.match(/"canonicalBaseUrl":"\/(@[^"]+)"/)?.[1] ||
    check.url.pathname.match(/\/(@[^/]+)/)?.[1] ||
    channelId ||
    input.trim();

  const followers = parseHumanCount(subsText);
  const emails = extractPublicEmails(bio);
  const recentWorks = channelId ? await fetchYoutubeRssWorks(channelId) : [];
  const evalRes = evaluateKolMetrics({ followers, recentWorks });

  return {
    platform: 'youtube',
    handle: handleMatch.startsWith('@') ? handleMatch : `@${handleMatch}`,
    channelId,
    nickname: decodeXmlEntities(rawTitle) || handleMatch,
    profileUrl: channelId
      ? `https://www.youtube.com/channel/${channelId}`
      : check.url.toString(),
    bio,
    region: 'Global',
    language: /[\u4e00-\u9fa5]/.test(rawTitle + bio) ? 'zh' : 'en',
    followers,
    avgViews: evalRes.avgViews,
    medianViews: evalRes.medianViews,
    medianLikes: evalRes.medianLikes,
    engagementRatePct: evalRes.engagementRatePct,
    email: emails[0] || '',
    hasDirectContact: emails.length > 0,
    sourceLabel: 'YouTube 公开频道 + RSS 近期作品',
    recentWorks,
    metricsUpdatedAt: new Date().toISOString(),
  };
}

export async function lookupBlueskyCreator(input: string): Promise<DiscoveredKolProfile> {
  const actor = input
    .trim()
    .replace(/^https?:\/\/bsky\.app\/profile\//i, '')
    .split('/')[0]
    .replace(/^@+/, '');
  if (!actor) throw new Error('请输入 Bluesky 用户名或主页链接');

  const profRes = await fetchBounded(
    `https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(actor)}`,
    { maxBytes: 128 * 1024 }
  );
  if (!profRes.ok) throw new Error(`Bluesky 达人未找到 (HTTP ${profRes.status})`);
  const prof = JSON.parse(profRes.text) as {
    did?: string;
    handle: string;
    displayName?: string;
    description?: string;
    followersCount?: number;
  };

  const feedRes = await fetchBounded(
    `https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(
      prof.handle
    )}&limit=12&filter=posts_no_replies`,
    { maxBytes: 256 * 1024 }
  );
  const recentWorks: KolRecentWork[] = [];
  if (feedRes.ok) {
    const feed = JSON.parse(feedRes.text) as {
      feed?: Array<{
        post?: {
          uri?: string;
          likeCount?: number;
          replyCount?: number;
          repostCount?: number;
          record?: { text?: string; createdAt?: string };
        };
      }>;
    };
    for (const item of feed.feed || []) {
      const p = item.post;
      if (!p?.uri) continue;
      const rkey = p.uri.split('/').pop() || '';
      const text = (p.record?.text || '').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      recentWorks.push({
        id: rkey || `bsky_${recentWorks.length + 1}`,
        title: text.slice(0, 140),
        url: `https://bsky.app/profile/${encodeURIComponent(prof.handle)}/post/${rkey}`,
        publishedDate: (p.record?.createdAt || '').slice(0, 10),
        likes: Number(p.likeCount) || 0,
        comments: Number(p.replyCount) || 0,
        shares: Number(p.repostCount) || 0,
      });
    }
  }

  const bio = (prof.description || '').trim();
  const emails = extractPublicEmails(bio);
  const followers = typeof prof.followersCount === 'number' ? prof.followersCount : null;
  const evalRes = evaluateKolMetrics({ followers, recentWorks });

  return {
    platform: 'bluesky',
    handle: prof.handle,
    channelId: prof.did,
    nickname: prof.displayName || prof.handle,
    profileUrl: `https://bsky.app/profile/${encodeURIComponent(prof.handle)}`,
    bio,
    region: 'Global',
    language: /[\u4e00-\u9fa5]/.test(bio) ? 'zh' : 'en',
    followers,
    avgViews: evalRes.avgViews,
    medianViews: evalRes.medianViews,
    medianLikes: evalRes.medianLikes,
    engagementRatePct: evalRes.engagementRatePct,
    email: emails[0] || '',
    hasDirectContact: emails.length > 0,
    sourceLabel: 'Bluesky ATProto 公开档案与近期动态',
    recentWorks,
    metricsUpdatedAt: new Date().toISOString(),
  };
}

export async function lookupBilibiliCreator(input: string): Promise<DiscoveredKolProfile> {
  const uidMatch = input.trim().match(/(\d{1,16})/);
  if (!uidMatch) throw new Error('请输入有效的 B站空间链接或数字 UID');
  const mid = uidMatch[1];

  const cardRes = await fetchBounded(
    `https://api.bilibili.com/x/web-interface/card?mid=${encodeURIComponent(mid)}`,
    { maxBytes: 128 * 1024 }
  );
  if (!cardRes.ok) throw new Error(`B站公开资料接口暂不可达 (HTTP ${cardRes.status})`);
  const data = JSON.parse(cardRes.text) as {
    code: number;
    message?: string;
    data?: {
      follower?: number;
      archive_count?: number;
      card?: { name?: string; sign?: string; mid?: string };
    };
  };
  if (data.code !== 0 || !data.data?.card) {
    throw new Error(data.message || '未找到对应的 B站 UP 主');
  }

  const bio = (data.data.card.sign || '').trim();
  const emails = extractPublicEmails(bio);
  const followers = typeof data.data.follower === 'number' ? data.data.follower : null;

  return {
    platform: 'bilibili',
    handle: `uid:${mid}`,
    channelId: mid,
    nickname: data.data.card.name || `UP主 ${mid}`,
    profileUrl: `https://space.bilibili.com/${mid}`,
    bio,
    region: 'CN',
    language: 'zh',
    followers,
    avgViews: null,
    medianViews: null,
    medianLikes: null,
    engagementRatePct: null,
    email: emails[0] || '',
    hasDirectContact: emails.length > 0,
    sourceLabel: 'B站公开名片接口',
    recentWorks: [],
    metricsUpdatedAt: new Date().toISOString(),
  };
}

export async function lookupMastodonCreator(input: string): Promise<DiscoveredKolProfile> {
  let host = 'https://mastodon.social';
  let acct = input.trim().replace(/^@+/, '');

  if (/^https?:\/\//i.test(input.trim())) {
    const check = validatePublicHttpUrl(input.trim());
    if (!check.ok || !check.url) throw new Error('无效的 Mastodon 主页链接');
    host = `${check.url.protocol}//${check.url.host}`;
    acct = check.url.pathname.replace(/^\/+@?/, '').split('/')[0];
  } else if (acct.includes('@')) {
    const [u, h] = acct.split('@');
    const check = validatePublicHttpUrl(`https://${h}`);
    if (check.ok && check.url) {
      host = `${check.url.protocol}//${check.url.host}`;
      acct = u;
    }
  }

  const lookupRes = await fetchBounded(
    `${host}/api/v1/accounts/lookup?acct=${encodeURIComponent(acct)}`,
    { maxBytes: 128 * 1024 }
  );
  if (!lookupRes.ok) throw new Error(`Mastodon 达人未找到 (HTTP ${lookupRes.status})`);
  const acc = JSON.parse(lookupRes.text) as {
    id: string;
    acct: string;
    display_name?: string;
    url: string;
    note?: string;
    followers_count?: number;
  };

  const recentWorks: KolRecentWork[] = [];
  const stRes = await fetchBounded(
    `${host}/api/v1/accounts/${encodeURIComponent(acc.id)}/statuses?limit=10&exclude_reblogs=true&exclude_replies=true`,
    { maxBytes: 256 * 1024 }
  );
  if (stRes.ok) {
    const statuses = JSON.parse(stRes.text) as Array<{
      id: string;
      url?: string;
      content?: string;
      created_at?: string;
      favourites_count?: number;
      replies_count?: number;
      reblogs_count?: number;
    }>;
    for (const s of statuses) {
      const title = stripHtmlTags(s.content || '').slice(0, 140);
      if (!title) continue;
      recentWorks.push({
        id: s.id,
        title,
        url: sanitizeExternalHref(s.url) || acc.url,
        publishedDate: (s.created_at || '').slice(0, 10),
        likes: Number(s.favourites_count) || 0,
        comments: Number(s.replies_count) || 0,
        shares: Number(s.reblogs_count) || 0,
      });
    }
  }

  const bio = stripHtmlTags(acc.note || '').slice(0, 500);
  const emails = extractPublicEmails(bio);
  const followers = typeof acc.followers_count === 'number' ? acc.followers_count : null;
  const evalRes = evaluateKolMetrics({ followers, recentWorks });

  return {
    platform: 'mastodon',
    handle: acc.acct,
    channelId: acc.id,
    nickname: acc.display_name || acc.acct,
    profileUrl: sanitizeExternalHref(acc.url) || `${host}/@${acct}`,
    bio,
    region: 'Global',
    language: /[\u4e00-\u9fa5]/.test(bio) ? 'zh' : 'en',
    followers,
    avgViews: evalRes.avgViews,
    medianViews: evalRes.medianViews,
    medianLikes: evalRes.medianLikes,
    engagementRatePct: evalRes.engagementRatePct,
    email: emails[0] || '',
    hasDirectContact: emails.length > 0,
    sourceLabel: 'Mastodon 公开档案与近期动态',
    recentWorks,
    metricsUpdatedAt: new Date().toISOString(),
  };
}

export async function lookupGenericProfileUrl(
  url: string,
  platform: KolPlatform
): Promise<DiscoveredKolProfile> {
  const check = validatePublicHttpUrl(url);
  if (!check.ok || !check.url) {
    throw new Error(check.reason || '请输入有效的公网 http/https 主页链接');
  }

  const page = await fetchBounded(check.url.toString(), { maxBytes: 384 * 1024 });
  const rawTitle =
    page.text.match(/<meta property="og:title" content="([^"]+)"/i)?.[1] ||
    page.text.match(/<title>([^<]+)<\/title>/i)?.[1] ||
    '';
  const rawDesc =
    page.text.match(/<meta property="og:description" content="([^"]+)"/i)?.[1] ||
    page.text.match(/<meta name="description" content="([^"]+)"/i)?.[1] ||
    '';
  const nickname = decodeXmlEntities(rawTitle).slice(0, 80) || check.url.pathname.replace(/^\/+/, '');
  const bio = decodeXmlEntities(rawDesc).slice(0, 500);
  const emails = extractPublicEmails(`${bio} ${nickname}`);

  // Attempt conservative follower extraction from standard og:description patterns only (never guess!)
  const folMatch = bio.match(/([\d.,]+\s*[KMBw万亿]?)\s*(?:Followers|粉丝|Subscribers)/i);
  const followers = folMatch ? parseHumanCount(folMatch[1]) : null;
  const pathHandle =
    check.url.pathname
      .split('/')
      .filter(Boolean)
      .pop() || nickname;

  const domesticPlatforms = new Set<KolPlatform>([
    'xiaohongshu',
    'douyin',
    'bilibili',
    'zcool',
    'juejin',
    'csdn',
    'gitee',
    'zhihu',
    'weibo',
  ]);

  return {
    platform,
    handle: pathHandle,
    nickname,
    profileUrl: check.url.toString(),
    bio,
    region: domesticPlatforms.has(platform) ? 'CN' : 'Global',
    language: /[\u4e00-\u9fa5]/.test(nickname + bio) ? 'zh' : 'en',
    followers,
    avgViews: null,
    medianViews: null,
    medianLikes: null,
    engagementRatePct: null,
    email: emails[0] || '',
    hasDirectContact: emails.length > 0,
    sourceLabel: '公开主页元数据解析（闭源指标标注为待补充）',
    recentWorks: [],
    metricsUpdatedAt: new Date().toISOString(),
  };
}

let cachedBiliCookie: { value: string; expiresAt: number } | null = null;

async function getBilibiliSessionCookie(): Promise<string> {
  if (cachedBiliCookie && cachedBiliCookie.expiresAt > Date.now()) {
    return cachedBiliCookie.value;
  }
  try {
    const res = await fetchBounded('https://api.bilibili.com/x/frontend/finger/spi', {
      headers: { Referer: 'https://www.bilibili.com/' },
      maxBytes: 32 * 1024,
      timeoutMs: 6000,
    });
    if (res.ok) {
      const data = JSON.parse(res.text) as { data?: { b_3?: string; b_4?: string } };
      if (data.data?.b_3) {
        const cookie = `buvid3=${data.data.b_3}; buvid4=${data.data.b_4 || ''}`;
        cachedBiliCookie = { value: cookie, expiresAt: Date.now() + 10 * 60 * 1000 };
        return cookie;
      }
    }
  } catch {
    // Fallback to empty cookie
  }
  return '';
}

export async function lookupJuejinCreator(input: string): Promise<DiscoveredKolProfile> {
  const uidMatch = input.match(/juejin\.cn\/user\/(\d+)/i) || input.match(/^(\d{6,20})$/);
  if (!uidMatch) {
    throw new Error('请输入有效的稀土掘金用户主页链接（如 https://juejin.cn/user/123456）或纯数字 UID');
  }
  const uid = uidMatch[1];
  const res = await fetchBounded(
    `https://api.juejin.cn/user_api/v1/user/get?user_id=${encodeURIComponent(uid)}`,
    {
      headers: { Origin: 'https://juejin.cn', Referer: 'https://juejin.cn/' },
      maxBytes: 64 * 1024,
    }
  );
  if (!res.ok) throw new Error(`稀土掘金主页拉取失败 (HTTP ${res.status})`);
  const json = JSON.parse(res.text) as {
    err_no?: number;
    data?: {
      user_id?: string;
      user_name?: string;
      description?: string;
      company?: string;
      job_title?: string;
      follower_count?: number;
      got_digg_count?: number;
      got_view_count?: number;
      post_article_count?: number;
    };
  };
  const d = json.data;
  if (json.err_no !== 0 || !d?.user_name) {
    throw new Error('未找到该稀土掘金创作者，请核对主页链接或 UID');
  }
  const roleStr = [d.job_title, d.company].filter(Boolean).join(' @ ');
  const bio = [roleStr, d.description].filter(Boolean).join(' · ').slice(0, 500);
  const emails = extractPublicEmails(bio);
  const posts = Math.max(1, Number(d.post_article_count) || 0);
  const avgViews =
    typeof d.got_view_count === 'number' && d.post_article_count && d.post_article_count > 0
      ? Math.round(d.got_view_count / posts)
      : null;
  const avgLikes =
    typeof d.got_digg_count === 'number' && d.post_article_count && d.post_article_count > 0
      ? Math.round(d.got_digg_count / posts)
      : null;

  return {
    platform: 'juejin',
    handle: `uid:${uid}`,
    channelId: uid,
    nickname: d.user_name,
    profileUrl: `https://juejin.cn/user/${uid}`,
    bio,
    region: 'CN',
    language: 'zh',
    followers: typeof d.follower_count === 'number' ? d.follower_count : null,
    avgViews,
    medianViews: avgViews,
    medianLikes: avgLikes,
    engagementRatePct:
      avgViews && avgViews > 0 && avgLikes != null
        ? Number(((avgLikes / avgViews) * 100).toFixed(2))
        : null,
    email: emails[0] || '',
    hasDirectContact: emails.length > 0,
    sourceLabel: '稀土掘金公开创作者 API',
    recentWorks: [],
    metricsUpdatedAt: new Date().toISOString(),
  };
}

export async function lookupGiteeCreator(input: string): Promise<DiscoveredKolProfile> {
  const login = input
    .trim()
    .replace(/^https?:\/\/gitee\.com\//i, '')
    .split('/')[0]
    .replace(/^@+/, '');
  if (!login) throw new Error('请输入有效的 Gitee 用户名或主页链接');
  const res = await fetchBounded(`https://gitee.com/api/v5/users/${encodeURIComponent(login)}`, {
    maxBytes: 64 * 1024,
  });
  if (!res.ok) throw new Error(`Gitee 开发者主页未找到 (HTTP ${res.status})`);
  const d = JSON.parse(res.text) as {
    login?: string;
    name?: string;
    bio?: string;
    followers?: number;
    email?: string;
    html_url?: string;
  };
  const bio = (d.bio || '').trim().slice(0, 500);
  const emails = d.email ? [d.email] : extractPublicEmails(bio);
  return {
    platform: 'gitee',
    handle: d.login || login,
    nickname: d.name || d.login || login,
    profileUrl: sanitizeExternalHref(d.html_url) || `https://gitee.com/${encodeURIComponent(login)}`,
    bio,
    region: 'CN',
    language: 'zh',
    followers: typeof d.followers === 'number' ? d.followers : null,
    avgViews: null,
    medianViews: null,
    medianLikes: null,
    engagementRatePct: null,
    email: emails[0] || '',
    hasDirectContact: emails.length > 0,
    sourceLabel: 'Gitee 公开开发者档案 API',
    recentWorks: [],
    metricsUpdatedAt: new Date().toISOString(),
  };
}

export async function lookupLiveKolProfile(params: {
  input: string;
  platformHint?: KolPlatform;
}): Promise<DiscoveredKolProfile> {
  const raw = params.input.trim();
  if (!raw) throw new Error('请输入达人主页链接或账号名');

  const lower = raw.toLowerCase();
  if (lower.includes('youtube.com') || lower.includes('youtu.be') || params.platformHint === 'youtube') {
    return lookupYoutubeChannel(raw);
  }
  if (lower.includes('bsky.app') || params.platformHint === 'bluesky') {
    return lookupBlueskyCreator(raw);
  }
  if (lower.includes('bilibili.com') || params.platformHint === 'bilibili') {
    return lookupBilibiliCreator(raw);
  }
  if (lower.includes('juejin.cn') || params.platformHint === 'juejin') {
    return lookupJuejinCreator(raw);
  }
  if (lower.includes('gitee.com') || params.platformHint === 'gitee') {
    return lookupGiteeCreator(raw);
  }
  if (lower.includes('mastodon.') || params.platformHint === 'mastodon') {
    return lookupMastodonCreator(raw);
  }

  let detected: KolPlatform = params.platformHint || 'tiktok';
  if (lower.includes('tiktok.com')) detected = 'tiktok';
  else if (lower.includes('instagram.com')) detected = 'instagram';
  else if (lower.includes('xiaohongshu.com') || lower.includes('xhslink.com')) detected = 'xiaohongshu';
  else if (lower.includes('douyin.com')) detected = 'douyin';
  else if (lower.includes('zcool.com.cn')) detected = 'zcool';
  else if (lower.includes('csdn.net')) detected = 'csdn';
  else if (lower.includes('zhihu.com')) detected = 'zhihu';
  else if (lower.includes('weibo.com') || lower.includes('weibo.cn')) detected = 'weibo';
  else if (lower.includes('dev.to')) detected = 'devto';
  else if (lower.includes('github.com')) detected = 'github';

  return lookupGenericProfileUrl(raw, detected);
}

export async function discoverLiveKols(params: {
  platform: KolPlatform;
  query: string;
  minFollowers?: number;
  maxFollowers?: number;
  hasContactOnly?: boolean;
  excludeKeys?: string[];
}): Promise<{
  creators: DiscoveredKolProfile[];
  dedupedCount: number;
  rawCount: number;
  filteredByFollowersCount: number;
  filteredByContactCount: number;
  sourceLabel: string;
  warning?: string;
}> {
  const q = params.query.trim();
  if (!q) throw new Error('请输入达人检索关键词或主题');

  const excludeSet = new Set((params.excludeKeys || []).map((k) => k.toLowerCase()));
  const rawList: DiscoveredKolProfile[] = [];
  let sourceLabel = '';
  const nowIso = new Date().toISOString();

  if (params.platform === 'youtube') {
    sourceLabel = 'YouTube 实时频道搜索（Channel Search + 公开 RSS）';
    const sr = await fetchBounded(
      `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&sp=EgIQAg%3D%3D`
    );
    if (!sr.ok) throw new Error(`YouTube 频道搜索暂不可达 (HTTP ${sr.status})`);

    const chunks = sr.text.split('"channelRenderer":').slice(1, 18);
    const parsed: Array<{
      channelId: string;
      nickname: string;
      handle: string;
      followers: number | null;
      bio: string;
    }> = [];
    const seenIds = new Set<string>();

    for (const ch of chunks) {
      const slice = ch.slice(0, 3200);
      const cid = slice.match(/"channelId":"(UC[a-zA-Z0-9_-]+)"/)?.[1];
      const title = slice.match(/"title":\{"simpleText":"([^"]+)"\}/)?.[1];
      if (!cid || !title || seenIds.has(cid)) continue;
      seenIds.add(cid);

      const handle =
        slice.match(/"canonicalBaseUrl":"\/(@[^"]+)"/)?.[1] ||
        slice.match(/"subscriberCountText":\{"accessibility":[\s\S]{0,120}?"simpleText":"(@[^"]+)"/)?.[1] ||
        cid;
      const subsRaw =
        slice.match(/"videoCountText":\{"accessibility":[\s\S]{0,180}?"simpleText":"([^"]+subscribers?[^"]*)"/i)?.[1] ||
        slice.match(/"subscriberCountText":\{"simpleText":"([^"]+)"/)?.[1] ||
        slice.match(/"simpleText":"(\d+(?:\.\d+)?[KMB]?\s*subscribers?)"/i)?.[1] ||
        '';
      const descRuns = [...slice.matchAll(/"descriptionSnippet":\{"runs":\[([\s\S]*?)\]\}/g)][0]?.[1] || '';
      const bio = [...descRuns.matchAll(/"text":"([^"]*)"/g)]
        .map((m) => unescapeJsonString(m[1]))
        .join('')
        .trim();

      parsed.push({
        channelId: cid,
        nickname: unescapeJsonString(title),
        handle: handle.startsWith('@') ? handle : cid,
        followers: parseHumanCount(subsRaw),
        bio,
      });
    }

    // Fetch live recent 15 videos RSS in parallel for top 6 channels to compute real median views/likes!
    const topWithRss = await Promise.all(
      parsed.slice(0, 10).map(async (item, idx) => {
        const works = idx < 6 ? await fetchYoutubeRssWorks(item.channelId) : [];
        const evalRes = evaluateKolMetrics({ followers: item.followers, recentWorks: works });
        const emails = extractPublicEmails(item.bio);
        return {
          platform: 'youtube' as const,
          handle: item.handle,
          channelId: item.channelId,
          nickname: item.nickname,
          profileUrl: `https://www.youtube.com/channel/${item.channelId}`,
          bio: item.bio,
          region: 'Global',
          language: /[\u4e00-\u9fa5]/.test(item.nickname + item.bio) ? 'zh' : 'en',
          followers: item.followers,
          avgViews: evalRes.avgViews,
          medianViews: evalRes.medianViews,
          medianLikes: evalRes.medianLikes,
          engagementRatePct: evalRes.engagementRatePct,
          email: emails[0] || '',
          hasDirectContact: emails.length > 0,
          sourceLabel,
          recentWorks: works,
          metricsUpdatedAt: nowIso,
        };
      })
    );
    rawList.push(...topWithRss);
  } else if (params.platform === 'bluesky') {
    sourceLabel = 'Bluesky ATProto 公开达人检索';
    const res = await fetchBounded(
      `https://public.api.bsky.app/xrpc/app.bsky.actor.searchActors?q=${encodeURIComponent(q)}&limit=12`,
      { maxBytes: 256 * 1024 }
    );
    if (!res.ok) throw new Error(`Bluesky 搜索失败 (HTTP ${res.status})`);
    const data = JSON.parse(res.text) as {
      actors?: Array<{ did: string; handle: string; displayName?: string; description?: string }>;
    };
    const actors = (data.actors || []).slice(0, 8);
    const enriched = await Promise.all(
      actors.map(async (a) => {
        try {
          const p = await fetchBounded(
            `https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(a.handle)}`,
            { maxBytes: 64 * 1024 }
          );
          const prof = p.ok ? (JSON.parse(p.text) as { followersCount?: number; description?: string }) : {};
          const bio = (prof.description || a.description || '').trim();
          const emails = extractPublicEmails(bio);
          return {
            platform: 'bluesky' as const,
            handle: a.handle,
            channelId: a.did,
            nickname: a.displayName || a.handle,
            profileUrl: `https://bsky.app/profile/${encodeURIComponent(a.handle)}`,
            bio,
            region: 'Global',
            language: /[\u4e00-\u9fa5]/.test(bio) ? 'zh' : 'en',
            followers: typeof prof.followersCount === 'number' ? prof.followersCount : null,
            avgViews: null,
            medianViews: null,
            medianLikes: null,
            engagementRatePct: null,
            email: emails[0] || '',
            hasDirectContact: emails.length > 0,
            sourceLabel,
            recentWorks: [],
            metricsUpdatedAt: nowIso,
          };
        } catch {
          return null;
        }
      })
    );
    rawList.push(...enriched.filter((x): x is NonNullable<typeof x> => x !== null));
  } else if (params.platform === 'mastodon') {
    sourceLabel = 'Mastodon 公开创作者检索';
    const res = await fetchBounded(
      `https://mastodon.social/api/v2/search?q=${encodeURIComponent(q)}&type=accounts&limit=12`,
      { maxBytes: 256 * 1024 }
    );
    if (!res.ok) throw new Error(`Mastodon 搜索失败 (HTTP ${res.status})`);
    const data = JSON.parse(res.text) as {
      accounts?: Array<{
        id: string;
        acct: string;
        display_name?: string;
        url: string;
        note?: string;
        followers_count?: number;
      }>;
    };
    for (const acc of data.accounts || []) {
      const bio = stripHtmlTags(acc.note || '').slice(0, 400);
      const emails = extractPublicEmails(bio);
      rawList.push({
        platform: 'mastodon',
        handle: acc.acct,
        channelId: acc.id,
        nickname: acc.display_name || acc.acct,
        profileUrl: sanitizeExternalHref(acc.url) || `https://mastodon.social/@${acc.acct}`,
        bio,
        region: 'Global',
        language: /[\u4e00-\u9fa5]/.test(bio) ? 'zh' : 'en',
        followers: typeof acc.followers_count === 'number' ? acc.followers_count : null,
        avgViews: null,
        medianViews: null,
        medianLikes: null,
        engagementRatePct: null,
        email: emails[0] || '',
        hasDirectContact: emails.length > 0,
        sourceLabel,
        recentWorks: [],
        metricsUpdatedAt: nowIso,
      });
    }
  } else if (params.platform === 'devto') {
    sourceLabel = 'DEV.to 技术创作者与文章热度检索';
    const tag = q.toLowerCase().replace(/[^a-z0-9]/g, '') || 'ai';
    const res = await fetchBounded(
      `https://dev.to/api/articles?tag=${encodeURIComponent(tag)}&per_page=25`,
      { maxBytes: 256 * 1024 }
    );
    if (!res.ok) throw new Error(`DEV.to 检索失败 (HTTP ${res.status})`);
    const articles = JSON.parse(res.text) as Array<{
      id: number;
      title: string;
      url: string;
      published_at?: string;
      public_reactions_count?: number;
      comments_count?: number;
      user?: { name?: string; username?: string };
    }>;
    const byUser = new Map<string, { name: string; username: string; works: KolRecentWork[] }>();
    for (const a of articles) {
      const uname = a.user?.username;
      if (!uname) continue;
      const entry = byUser.get(uname) || { name: a.user?.name || uname, username: uname, works: [] };
      entry.works.push({
        id: String(a.id),
        title: a.title,
        url: sanitizeExternalHref(a.url) || `https://dev.to/${uname}`,
        publishedDate: (a.published_at || '').slice(0, 10),
        likes: Number(a.public_reactions_count) || 0,
        comments: Number(a.comments_count) || 0,
      });
      byUser.set(uname, entry);
    }
    for (const u of Array.from(byUser.values()).slice(0, 12)) {
      const evalRes = evaluateKolMetrics({ followers: null, recentWorks: u.works });
      rawList.push({
        platform: 'devto',
        handle: u.username,
        nickname: u.name,
        profileUrl: `https://dev.to/${encodeURIComponent(u.username)}`,
        bio: `DEV.to #${tag} 活跃技术作者（近期收录 ${u.works.length} 篇）`,
        region: 'Global',
        language: 'en',
        followers: null,
        avgViews: null,
        medianViews: null,
        medianLikes: evalRes.medianLikes,
        engagementRatePct: null,
        email: '',
        hasDirectContact: false,
        sourceLabel,
        recentWorks: u.works,
        metricsUpdatedAt: nowIso,
      });
    }
  } else if (params.platform === 'github') {
    sourceLabel = 'GitHub 开源开发者 KOL 检索';
    const res = await fetchBounded(
      `https://api.github.com/search/users?q=${encodeURIComponent(q)}&per_page=8`,
      { maxBytes: 128 * 1024 }
    );
    if (!res.ok) throw new Error(`GitHub 检索失败 (HTTP ${res.status})`);
    const data = JSON.parse(res.text) as { items?: Array<{ login: string; html_url: string }> };
    const enriched = await Promise.all(
      (data.items || []).slice(0, 6).map(async (u) => {
        try {
          const pr = await fetchBounded(`https://api.github.com/users/${encodeURIComponent(u.login)}`, {
            maxBytes: 64 * 1024,
          });
          const p = pr.ok
            ? (JSON.parse(pr.text) as {
                name?: string;
                bio?: string;
                followers?: number;
                email?: string;
                location?: string;
              })
            : {};
          const bio = (p.bio || '').trim();
          const emails = p.email ? [p.email] : extractPublicEmails(bio);
          return {
            platform: 'github' as const,
            handle: u.login,
            nickname: p.name || u.login,
            profileUrl: sanitizeExternalHref(u.html_url) || `https://github.com/${u.login}`,
            bio,
            region: p.location || 'Global',
            language: /[\u4e00-\u9fa5]/.test(bio) ? 'zh' : 'en',
            followers: typeof p.followers === 'number' ? p.followers : null,
            avgViews: null,
            medianViews: null,
            medianLikes: null,
            engagementRatePct: null,
            email: emails[0] || '',
            hasDirectContact: emails.length > 0,
            sourceLabel,
            recentWorks: [],
            metricsUpdatedAt: nowIso,
          };
        } catch {
          return null;
        }
      })
    );
    rawList.push(...enriched.filter((x): x is NonNullable<typeof x> => x !== null));
  } else if (params.platform === 'bilibili') {
    sourceLabel = 'B站 UP主搜索 + 热门主题视频作者双通道';
    const cookie = await getBilibiliSessionCookie();
    const biliHeaders: Record<string, string> = {
      Referer: 'https://search.bilibili.com/',
      ...(cookie ? { Cookie: cookie } : {}),
    };

    const [userRes, videoRes] = await Promise.allSettled([
      fetchBounded(
        `https://api.bilibili.com/x/web-interface/search/type?search_type=bili_user&keyword=${encodeURIComponent(
          q
        )}&order=fans&page=1`,
        { headers: biliHeaders, maxBytes: 512 * 1024, timeoutMs: 8500 }
      ),
      fetchBounded(
        `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(
          q
        )}&order=click&page=1`,
        { headers: biliHeaders, maxBytes: 512 * 1024, timeoutMs: 8500 }
      ),
    ]);

    const seenMids = new Set<string>();
    const biliOk =
      (userRes.status === 'fulfilled' && userRes.value.ok) ||
      (videoRes.status === 'fulfilled' && videoRes.value.ok);
    if (!biliOk) {
      const code =
        userRes.status === 'fulfilled' ? userRes.value.status : videoRes.status === 'fulfilled' ? videoRes.value.status : 0;
      throw new Error(`B站搜索接口暂不可达${code ? ` (HTTP ${code})` : ''}，可能触发临时风控`);
    }

    // 1) Direct UP主 matches
    if (userRes.status === 'fulfilled' && userRes.value.ok) {
      try {
        const uJson = JSON.parse(userRes.value.text) as {
          code?: number;
          data?: {
            result?: Array<{
              mid?: number;
              uname?: string;
              fans?: number;
              usign?: string;
              res?: Array<{ title?: string; bvid?: string; play?: string | number; pubdate?: number }>;
            }>;
          };
        };
        for (const u of (uJson.data?.result || []).slice(0, 8)) {
          if (!u.mid || !u.uname) continue;
          const mid = String(u.mid);
          if (seenMids.has(mid)) continue;
          seenMids.add(mid);
          const bio = stripHtmlTags(u.usign || '').slice(0, 400);
          const emails = extractPublicEmails(bio);
          const works: KolRecentWork[] = (u.res || [])
            .filter((v) => v.title && v.bvid)
            .slice(0, 6)
            .map((v) => ({
              id: v.bvid!,
              title: stripHtmlTags(v.title || '').slice(0, 160),
              url: `https://www.bilibili.com/video/${v.bvid}`,
              publishedDate: v.pubdate ? new Date(v.pubdate * 1000).toISOString().slice(0, 10) : '',
              views: parseHumanCount(String(v.play ?? '')) ?? undefined,
            }));
          const followers = typeof u.fans === 'number' ? u.fans : null;
          const evalRes = evaluateKolMetrics({ followers, recentWorks: works });
          rawList.push({
            platform: 'bilibili',
            handle: `UID:${mid}`,
            channelId: mid,
            nickname: stripHtmlTags(u.uname),
            profileUrl: `https://space.bilibili.com/${mid}`,
            bio,
            region: 'CN',
            language: 'zh',
            followers,
            avgViews: evalRes.avgViews,
            medianViews: evalRes.medianViews,
            medianLikes: evalRes.medianLikes,
            engagementRatePct: evalRes.engagementRatePct,
            email: emails[0] || '',
            hasDirectContact: emails.length > 0,
            sourceLabel,
            recentWorks: works,
            metricsUpdatedAt: nowIso,
          });
        }
      } catch {
        // Ignore parse issues on partial channel
      }
    }

    // 2) Active topic video creators (group by mid & enrich follower count via /x/relation/stat)
    if (videoRes.status === 'fulfilled' && videoRes.value.ok) {
      try {
        const vJson = JSON.parse(videoRes.value.text) as {
          data?: {
            result?: Array<{
              mid?: number;
              author?: string;
              title?: string;
              bvid?: string;
              play?: number | string;
              like?: number;
              pubdate?: number;
            }>;
          };
        };
        const byMid = new Map<string, { mid: string; author: string; works: KolRecentWork[] }>();
        for (const v of vJson.data?.result || []) {
          if (!v.mid || !v.author) continue;
          const mid = String(v.mid);
          if (seenMids.has(mid)) continue;
          const entry = byMid.get(mid) || { mid, author: stripHtmlTags(v.author), works: [] };
          if (v.title && v.bvid && entry.works.length < 5) {
            entry.works.push({
              id: v.bvid,
              title: stripHtmlTags(v.title).slice(0, 160),
              url: `https://www.bilibili.com/video/${v.bvid}`,
              publishedDate: v.pubdate ? new Date(v.pubdate * 1000).toISOString().slice(0, 10) : '',
              views: typeof v.play === 'number' ? v.play : parseHumanCount(String(v.play ?? '')) ?? undefined,
              likes: typeof v.like === 'number' ? v.like : undefined,
            });
          }
          byMid.set(mid, entry);
        }
        const topVideoAuthors = Array.from(byMid.values()).slice(0, 6);
        const enrichedAuthors = await Promise.all(
          topVideoAuthors.map(async (item) => {
            let followers: number | null = null;
            try {
              const stat = await fetchBounded(
                `https://api.bilibili.com/x/relation/stat?vmid=${encodeURIComponent(item.mid)}`,
                { headers: biliHeaders, maxBytes: 16 * 1024, timeoutMs: 4500 }
              );
              if (stat.ok) {
                const sj = JSON.parse(stat.text) as { data?: { follower?: number } };
                if (typeof sj.data?.follower === 'number') followers = sj.data.follower;
              }
            } catch {
              // Keep followers null if stat times out
            }
            const evalRes = evaluateKolMetrics({ followers, recentWorks: item.works });
            return {
              platform: 'bilibili' as const,
              handle: `UID:${item.mid}`,
              channelId: item.mid,
              nickname: item.author,
              profileUrl: `https://space.bilibili.com/${item.mid}`,
              bio: `「${q}」高播放量 B站活跃 UP主（近期命中 ${item.works.length} 条相关视频）`,
              region: 'CN',
              language: 'zh',
              followers,
              avgViews: evalRes.avgViews,
              medianViews: evalRes.medianViews,
              medianLikes: evalRes.medianLikes,
              engagementRatePct: evalRes.engagementRatePct,
              email: '',
              hasDirectContact: false,
              sourceLabel,
              recentWorks: item.works,
              metricsUpdatedAt: nowIso,
            };
          })
        );
        rawList.push(...enrichedAuthors);
      } catch {
        // Ignore parse issues on partial channel
      }
    }
  } else if (params.platform === 'zcool') {
    sourceLabel = '站酷 ZCOOL 设计师与原创作品创作者实时检索';
    const zHeaders = {
      'Content-Type': 'application/json',
      Origin: 'https://www.zcool.com.cn',
      Referer: 'https://www.zcool.com.cn/',
    };
    const [designerRes, contentRes] = await Promise.allSettled([
      fetchBounded('https://www.zcool.com.cn/p1/search/designer', {
        method: 'POST',
        headers: zHeaders,
        body: JSON.stringify({ word: q, page: 1, pageSize: 10 }),
        maxBytes: 512 * 1024,
        timeoutMs: 8500,
      }),
      fetchBounded('https://www.zcool.com.cn/p1/search/content', {
        method: 'POST',
        headers: zHeaders,
        body: JSON.stringify({ word: q, page: 1, pageSize: 12 }),
        maxBytes: 512 * 1024,
        timeoutMs: 8500,
      }),
    ]);

    const seenIds = new Set<string>();
    const zOk =
      (designerRes.status === 'fulfilled' && designerRes.value.ok) ||
      (contentRes.status === 'fulfilled' && contentRes.value.ok);
    if (!zOk) {
      throw new Error('站酷 ZCOOL 检索接口暂不可达，请稍后重试');
    }

    type ZcoolCreatorObj = {
      id?: number;
      username?: string;
      pageUrl?: string;
      cityName?: string;
      professionName?: string;
      fansCount?: number;
      popularityCount?: number;
      contentCount?: number;
      memberHonors?: Array<{ name?: string }>;
    };

    if (designerRes.status === 'fulfilled' && designerRes.value.ok) {
      try {
        const dj = JSON.parse(designerRes.value.text) as {
          datas?: Array<
            ZcoolCreatorObj & {
              contentList?: Array<{
                id?: number;
                title?: string;
                pageUrl?: string;
                viewCount?: number;
                recommendCount?: number;
                favoriteCount?: number;
                commentCount?: number;
                publishTime?: number;
              }>;
            }
          >;
        };
        for (const d of dj.datas || []) {
          if (!d.id || !d.username) continue;
          const uid = String(d.id);
          if (seenIds.has(uid)) continue;
          seenIds.add(uid);
          const honors = (d.memberHonors || [])
            .map((h) => h.name)
            .filter(Boolean)
            .slice(0, 3)
            .join(' / ');
          const bio = [
            d.professionName,
            d.cityName,
            honors,
            d.popularityCount ? `总人气 ${d.popularityCount}` : '',
          ]
            .filter(Boolean)
            .join(' · ');
          const works: KolRecentWork[] = (d.contentList || [])
            .filter((w) => w.title)
            .slice(0, 6)
            .map((w, idx) => ({
              id: String(w.id || idx),
              title: stripHtmlTags(w.title || '').slice(0, 160),
              url: sanitizeExternalHref(w.pageUrl) || sanitizeExternalHref(d.pageUrl) || 'https://www.zcool.com.cn',
              publishedDate: w.publishTime ? new Date(w.publishTime).toISOString().slice(0, 10) : '',
              views: typeof w.viewCount === 'number' ? w.viewCount : undefined,
              likes: typeof w.recommendCount === 'number' ? w.recommendCount : undefined,
              comments: typeof w.commentCount === 'number' ? w.commentCount : undefined,
            }));
          const followers = typeof d.fansCount === 'number' ? d.fansCount : null;
          const evalRes = evaluateKolMetrics({ followers, recentWorks: works });
          rawList.push({
            platform: 'zcool',
            handle: `zcool_${uid}`,
            channelId: uid,
            nickname: stripHtmlTags(d.username),
            profileUrl: sanitizeExternalHref(d.pageUrl) || `https://www.zcool.com.cn/u/${uid}`,
            bio,
            region: d.cityName || 'CN',
            language: 'zh',
            followers,
            avgViews: evalRes.avgViews,
            medianViews: evalRes.medianViews,
            medianLikes: evalRes.medianLikes,
            engagementRatePct: evalRes.engagementRatePct,
            email: '',
            hasDirectContact: false,
            sourceLabel,
            recentWorks: works,
            metricsUpdatedAt: nowIso,
          });
        }
      } catch {
        // Ignore partial parse failure
      }
    }

    if (contentRes.status === 'fulfilled' && contentRes.value.ok) {
      try {
        const cj = JSON.parse(contentRes.value.text) as {
          datas?: Array<{
            content?: {
              id?: number;
              title?: string;
              pageUrl?: string;
              viewCount?: number;
              recommendCount?: number;
              commentCount?: number;
              publishTime?: number;
              creatorObj?: ZcoolCreatorObj;
            };
          }>;
        };
        const byCreator = new Map<string, { creator: ZcoolCreatorObj; works: KolRecentWork[] }>();
        for (const item of cj.datas || []) {
          const c = item.content;
          const cr = c?.creatorObj;
          if (!c || !cr?.id || !cr.username) continue;
          const uid = String(cr.id);
          if (seenIds.has(uid)) continue;
          const entry = byCreator.get(uid) || { creator: cr, works: [] };
          if (c.title && entry.works.length < 5) {
            entry.works.push({
              id: String(c.id || entry.works.length),
              title: stripHtmlTags(c.title).slice(0, 160),
              url: sanitizeExternalHref(c.pageUrl) || sanitizeExternalHref(cr.pageUrl) || 'https://www.zcool.com.cn',
              publishedDate: c.publishTime ? new Date(c.publishTime).toISOString().slice(0, 10) : '',
              views: typeof c.viewCount === 'number' ? c.viewCount : undefined,
              likes: typeof c.recommendCount === 'number' ? c.recommendCount : undefined,
              comments: typeof c.commentCount === 'number' ? c.commentCount : undefined,
            });
          }
          byCreator.set(uid, entry);
        }
        for (const [uid, entry] of Array.from(byCreator.entries()).slice(0, 8)) {
          const d = entry.creator;
          const honors = (d.memberHonors || [])
            .map((h) => h.name)
            .filter(Boolean)
            .slice(0, 3)
            .join(' / ');
          const bio = [
            d.professionName,
            d.cityName,
            honors,
            d.popularityCount ? `总人气 ${d.popularityCount}` : '',
          ]
            .filter(Boolean)
            .join(' · ');
          const followers = typeof d.fansCount === 'number' ? d.fansCount : null;
          const evalRes = evaluateKolMetrics({ followers, recentWorks: entry.works });
          rawList.push({
            platform: 'zcool',
            handle: `zcool_${uid}`,
            channelId: uid,
            nickname: stripHtmlTags(d.username || uid),
            profileUrl: sanitizeExternalHref(d.pageUrl) || `https://www.zcool.com.cn/u/${uid}`,
            bio,
            region: d.cityName || 'CN',
            language: 'zh',
            followers,
            avgViews: evalRes.avgViews,
            medianViews: evalRes.medianViews,
            medianLikes: evalRes.medianLikes,
            engagementRatePct: evalRes.engagementRatePct,
            email: '',
            hasDirectContact: false,
            sourceLabel,
            recentWorks: entry.works,
            metricsUpdatedAt: nowIso,
          });
        }
      } catch {
        // Ignore partial parse failure
      }
    }
  } else if (params.platform === 'juejin') {
    sourceLabel = '稀土掘金技术/产品创作者与高热文章作者检索';
    const jjHeaders = {
      'Content-Type': 'application/json',
      Origin: 'https://juejin.cn',
      Referer: 'https://juejin.cn/',
    };
    const [artRes, userRes] = await Promise.allSettled([
      fetchBounded('https://api.juejin.cn/search_api/v1/search', {
        method: 'POST',
        headers: jjHeaders,
        body: JSON.stringify({
          key_word: q,
          id_type: 2,
          cursor: '0',
          limit: 16,
          search_type: 0,
          sort_type: 0,
          version: 1,
        }),
        maxBytes: 512 * 1024,
        timeoutMs: 8500,
      }),
      fetchBounded('https://api.juejin.cn/search_api/v1/search', {
        method: 'POST',
        headers: jjHeaders,
        body: JSON.stringify({
          key_word: q,
          id_type: 1,
          cursor: '0',
          limit: 8,
          search_type: 0,
          sort_type: 0,
          version: 1,
        }),
        maxBytes: 256 * 1024,
        timeoutMs: 8500,
      }),
    ]);

    const jjOk =
      (artRes.status === 'fulfilled' && artRes.value.ok) ||
      (userRes.status === 'fulfilled' && userRes.value.ok);
    if (!jjOk) {
      throw new Error('稀土掘金检索接口暂不可达，请稍后重试');
    }

    const byUid = new Map<
      string,
      {
        uid: string;
        name: string;
        bio: string;
        followers: number | null;
        works: KolRecentWork[];
      }
    >();

    if (artRes.status === 'fulfilled' && artRes.value.ok) {
      try {
        const aj = JSON.parse(artRes.value.text) as {
          data?: Array<{
            result_model?: {
              article_id?: string;
              article_info?: {
                article_id?: string;
                title?: string;
                view_count?: number;
                digg_count?: number;
                comment_count?: number;
                ctime?: string;
              };
              author_user_info?: {
                user_id?: string;
                user_name?: string;
                description?: string;
                company?: string;
                job_title?: string;
                follower_count?: number;
              };
            };
          }>;
        };
        for (const item of aj.data || []) {
          const rm = item.result_model;
          const au = rm?.author_user_info;
          const ai = rm?.article_info;
          if (!au?.user_id || !au.user_name) continue;
          const uid = String(au.user_id);
          const role = [au.job_title, au.company].filter(Boolean).join(' @ ');
          const entry = byUid.get(uid) || {
            uid,
            name: au.user_name,
            bio: [role, au.description].filter(Boolean).join(' · ').slice(0, 400),
            followers:
              typeof au.follower_count === 'number' && au.follower_count > 0 ? au.follower_count : null,
            works: [],
          };
          if (ai?.title && ai.article_id && entry.works.length < 5) {
            const ts = Number(ai.ctime);
            entry.works.push({
              id: ai.article_id,
              title: stripHtmlTags(ai.title).slice(0, 160),
              url: `https://juejin.cn/post/${ai.article_id}`,
              publishedDate: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000).toISOString().slice(0, 10) : '',
              views: typeof ai.view_count === 'number' ? ai.view_count : undefined,
              likes: typeof ai.digg_count === 'number' ? ai.digg_count : undefined,
              comments: typeof ai.comment_count === 'number' ? ai.comment_count : undefined,
            });
          }
          byUid.set(uid, entry);
        }
      } catch {
        // Ignore partial parse failure
      }
    }

    if (userRes.status === 'fulfilled' && userRes.value.ok) {
      try {
        const uj = JSON.parse(userRes.value.text) as {
          data?: Array<{
            result_model?: {
              user_id?: string;
              user_name?: string;
              description?: string;
              company?: string;
              job_title?: string;
              follower_count?: number;
              post_article_count?: number;
            };
          }>;
        };
        for (const item of uj.data || []) {
          const u = item.result_model;
          if (!u?.user_id || !u.user_name) continue;
          const uid = String(u.user_id);
          if (byUid.has(uid)) continue;
          if ((u.follower_count || 0) < 5 && (u.post_article_count || 0) === 0) continue;
          const role = [u.job_title, u.company].filter(Boolean).join(' @ ');
          byUid.set(uid, {
            uid,
            name: u.user_name,
            bio: [role, u.description].filter(Boolean).join(' · ').slice(0, 400),
            followers: typeof u.follower_count === 'number' ? u.follower_count : null,
            works: [],
          });
        }
      } catch {
        // Ignore partial parse failure
      }
    }

    // Enrich top 8 unique authors' live follower counts from /user_api/v1/user/get
    const topAuthors = Array.from(byUid.values()).slice(0, 8);
    const enrichedJuejin = await Promise.all(
      topAuthors.map(async (entry) => {
        let followers = entry.followers;
        let bio = entry.bio;
        try {
          const pr = await fetchBounded(
            `https://api.juejin.cn/user_api/v1/user/get?user_id=${encodeURIComponent(entry.uid)}`,
            { headers: { Origin: 'https://juejin.cn', Referer: 'https://juejin.cn/' }, maxBytes: 48 * 1024, timeoutMs: 4500 }
          );
          if (pr.ok) {
            const pj = JSON.parse(pr.text) as {
              data?: { follower_count?: number; description?: string; company?: string; job_title?: string };
            };
            if (typeof pj.data?.follower_count === 'number') followers = pj.data.follower_count;
            if (!bio && pj.data) {
              bio = [[pj.data.job_title, pj.data.company].filter(Boolean).join(' @ '), pj.data.description]
                .filter(Boolean)
                .join(' · ')
                .slice(0, 400);
            }
          }
        } catch {
          // Keep existing data
        }
        const emails = extractPublicEmails(bio);
        const evalRes = evaluateKolMetrics({ followers, recentWorks: entry.works });
        return {
          platform: 'juejin' as const,
          handle: `uid:${entry.uid}`,
          channelId: entry.uid,
          nickname: entry.name,
          profileUrl: `https://juejin.cn/user/${entry.uid}`,
          bio,
          region: 'CN',
          language: 'zh',
          followers,
          avgViews: evalRes.avgViews,
          medianViews: evalRes.medianViews,
          medianLikes: evalRes.medianLikes,
          engagementRatePct: evalRes.engagementRatePct,
          email: emails[0] || '',
          hasDirectContact: emails.length > 0,
          sourceLabel,
          recentWorks: entry.works,
          metricsUpdatedAt: nowIso,
        };
      })
    );
    rawList.push(...enrichedJuejin);
  } else if (params.platform === 'csdn') {
    sourceLabel = 'CSDN 技术博主与高阅专栏实时检索';
    const cHeaders = { Referer: 'https://so.csdn.net/' };
    const [blogRes, userRes] = await Promise.allSettled([
      fetchBounded(
        `https://so.csdn.net/api/v3/search?q=${encodeURIComponent(q)}&t=blog&p=1&s=0&platform=pc`,
        { headers: cHeaders, maxBytes: 512 * 1024, timeoutMs: 9000 }
      ),
      fetchBounded(
        `https://so.csdn.net/api/v3/search?q=${encodeURIComponent(q)}&t=userinfo&p=1&s=0&platform=pc`,
        { headers: cHeaders, maxBytes: 256 * 1024, timeoutMs: 9000 }
      ),
    ]);

    const cOk =
      (blogRes.status === 'fulfilled' && blogRes.value.ok) ||
      (userRes.status === 'fulfilled' && userRes.value.ok);
    if (!cOk) {
      throw new Error('CSDN 检索接口跨境回源超时或暂不可达，建议稍候重试或切换 B站 / 稀土掘金');
    }

    const byUser = new Map<
      string,
      { username: string; nickname: string; bio: string; followers: number | null; profileUrl: string; works: KolRecentWork[] }
    >();

    if (userRes.status === 'fulfilled' && userRes.value.ok) {
      try {
        const uj = JSON.parse(userRes.value.text) as {
          result_vos?: Array<{
            username?: string;
            nickname?: string;
            description?: string;
            fans?: string | number;
            url?: string;
          }>;
        };
        for (const u of (uj.result_vos || []).slice(0, 8)) {
          if (!u.username) continue;
          const uname = u.username.trim();
          byUser.set(uname, {
            username: uname,
            nickname: stripHtmlTags(u.nickname || uname),
            bio: stripHtmlTags(u.description || '').slice(0, 400),
            followers: u.fans != null ? parseHumanCount(String(u.fans)) : null,
            profileUrl: sanitizeExternalHref(u.url) || `https://blog.csdn.net/${encodeURIComponent(uname)}`,
            works: [],
          });
        }
      } catch {
        // Ignore partial parse failure
      }
    }

    if (blogRes.status === 'fulfilled' && blogRes.value.ok) {
      try {
        const bj = JSON.parse(blogRes.value.text) as {
          result_vos?: Array<{
            articleid?: string;
            id?: string;
            username?: string;
            author?: string;
            nickname?: string;
            title?: string;
            description?: string;
            url?: string;
            author_space?: string;
            viewcount?: string | number;
            diggcount?: string | number;
            commentcount?: string | number;
            create_time_str?: string;
          }>;
        };
        for (const b of bj.result_vos || []) {
          const uname = (b.username || b.author || '').trim();
          if (!uname) continue;
          const entry = byUser.get(uname) || {
            username: uname,
            nickname: stripHtmlTags(b.nickname || uname),
            bio: stripHtmlTags(b.description || '').slice(0, 260),
            followers: null,
            profileUrl:
              sanitizeExternalHref(b.author_space?.replace(/^http:/i, 'https:')) ||
              `https://blog.csdn.net/${encodeURIComponent(uname)}`,
            works: [],
          };
          if (b.title && entry.works.length < 5) {
            entry.works.push({
              id: String(b.articleid || b.id || entry.works.length),
              title: stripHtmlTags(b.title).slice(0, 160),
              url: sanitizeExternalHref(b.url) || entry.profileUrl,
              publishedDate: (b.create_time_str || '').slice(0, 10),
              views: parseHumanCount(String(b.viewcount ?? '')) ?? undefined,
              likes: parseHumanCount(String(b.diggcount ?? '')) ?? undefined,
              comments: parseHumanCount(String(b.commentcount ?? '')) ?? undefined,
            });
          }
          byUser.set(uname, entry);
        }
      } catch {
        // Ignore partial parse failure
      }
    }

    for (const u of Array.from(byUser.values()).slice(0, 12)) {
      const emails = extractPublicEmails(u.bio);
      const evalRes = evaluateKolMetrics({ followers: u.followers, recentWorks: u.works });
      rawList.push({
        platform: 'csdn',
        handle: u.username,
        nickname: u.nickname,
        profileUrl: u.profileUrl,
        bio: u.bio || `CSDN「${q}」活跃技术博主`,
        region: 'CN',
        language: 'zh',
        followers: u.followers,
        avgViews: evalRes.avgViews,
        medianViews: evalRes.medianViews,
        medianLikes: evalRes.medianLikes,
        engagementRatePct: evalRes.engagementRatePct,
        email: emails[0] || '',
        hasDirectContact: emails.length > 0,
        sourceLabel,
        recentWorks: u.works,
        metricsUpdatedAt: nowIso,
      });
    }
  } else if (params.platform === 'gitee') {
    sourceLabel = 'Gitee 码云国内开源开发者 KOL 检索';
    const res = await fetchBounded(
      `https://gitee.com/api/v5/search/users?q=${encodeURIComponent(q)}&per_page=10`,
      { maxBytes: 128 * 1024, timeoutMs: 8000 }
    );
    if (!res.ok) throw new Error(`Gitee 检索失败 (HTTP ${res.status})`);
    const items = JSON.parse(res.text) as Array<{ login?: string; name?: string; html_url?: string }>;
    const enriched = await Promise.all(
      (Array.isArray(items) ? items : []).slice(0, 8).map(async (u) => {
        if (!u.login) return null;
        try {
          const pr = await fetchBounded(
            `https://gitee.com/api/v5/users/${encodeURIComponent(u.login)}`,
            { maxBytes: 64 * 1024, timeoutMs: 5000 }
          );
          const p = pr.ok
            ? (JSON.parse(pr.text) as {
                name?: string;
                bio?: string;
                followers?: number;
                email?: string;
                html_url?: string;
              })
            : {};
          const bio = (p.bio || '').trim();
          const emails = p.email ? [p.email] : extractPublicEmails(bio);
          return {
            platform: 'gitee' as const,
            handle: u.login,
            nickname: p.name || u.name || u.login,
            profileUrl: sanitizeExternalHref(p.html_url || u.html_url) || `https://gitee.com/${u.login}`,
            bio,
            region: 'CN',
            language: 'zh',
            followers: typeof p.followers === 'number' ? p.followers : null,
            avgViews: null,
            medianViews: null,
            medianLikes: null,
            engagementRatePct: null,
            email: emails[0] || '',
            hasDirectContact: emails.length > 0,
            sourceLabel,
            recentWorks: [],
            metricsUpdatedAt: nowIso,
          };
        } catch {
          return null;
        }
      })
    );
    rawList.push(...enriched.filter((x): x is NonNullable<typeof x> => x !== null));
  } else {
    throw new Error('该平台不支持免登关键词直搜，请切换到可达平台或使用「主页链接背调」粘贴达人主页。');
  }

  // Apply hard filters & cross-round deduplication while recording exact drop reasons
  let dedupedCount = 0;
  let filteredByFollowersCount = 0;
  let filteredByContactCount = 0;
  const filtered: DiscoveredKolProfile[] = [];
  const seenInBatch = new Set<string>();

  for (const c of rawList) {
    const key = dedupeKeyForKol(c.platform, normalizeKolHandle(c.handle));
    if (seenInBatch.has(key) || excludeSet.has(key)) {
      dedupedCount += 1;
      continue;
    }
    seenInBatch.add(key);

    if (
      typeof params.minFollowers === 'number' &&
      params.minFollowers > 0 &&
      (c.followers == null || c.followers < params.minFollowers)
    ) {
      filteredByFollowersCount += 1;
      continue;
    }
    if (
      typeof params.maxFollowers === 'number' &&
      params.maxFollowers > 0 &&
      (c.followers == null || c.followers > params.maxFollowers)
    ) {
      filteredByFollowersCount += 1;
      continue;
    }
    if (params.hasContactOnly && !c.hasDirectContact) {
      filteredByContactCount += 1;
      continue;
    }

    filtered.push(c);
  }

  // Sort by followers/medianViews descending so highest-signal KOLs surface first
  filtered.sort((a, b) => {
    const scoreA = (a.followers || 0) + (a.medianViews || 0);
    const scoreB = (b.followers || 0) + (b.medianViews || 0);
    return scoreB - scoreA;
  });

  return {
    creators: filtered,
    dedupedCount,
    rawCount: rawList.length,
    filteredByFollowersCount,
    filteredByContactCount,
    sourceLabel,
  };
}
