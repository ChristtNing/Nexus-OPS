import { BUILTIN_TREND_PLATFORMS } from './catalog';
import {
  formatCompactNumber,
  formatShortDate,
  parseRssOrAtomXml,
  stripHtmlTags,
} from './ops-logic';
import { sanitizeExternalHref, validatePublicHttpUrl } from './security';
import type { CustomRssSource, TrendFeedResult, TrendItem } from './types';

const FETCH_TIMEOUT_MS = 6500;
const MAX_RESPONSE_BYTES = 512 * 1024;
const CACHE_TTL_MS = 5 * 60 * 1000;

interface CacheEntry {
  expiresAt: number;
  result: TrendFeedResult;
}

const feedCache = new Map<string, CacheEntry>();

const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
  Accept: 'application/json, application/xml, text/xml, text/plain, */*',
};

async function fetchTextBounded(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: DEFAULT_HEADERS,
      cache: 'no-store',
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const reader = res.body?.getReader();
    if (!reader) {
      return await res.text();
    }
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > MAX_RESPONSE_BYTES) {
          chunks.push(value.subarray(0, Math.max(0, value.byteLength - (total - MAX_RESPONSE_BYTES))));
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    }
    const combined = new Uint8Array(Math.min(total, MAX_RESPONSE_BYTES));
    let offset = 0;
    for (const c of chunks) {
      combined.set(c, offset);
      offset += c.byteLength;
    }
    return new TextDecoder('utf-8').decode(combined);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchJsonBounded<T = unknown>(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<T> {
  const text = await fetchTextBounded(url, timeoutMs);
  return JSON.parse(text) as T;
}

function pickStr(obj: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const v = obj[k];
    if (typeof v === 'number' && Number.isFinite(v)) return formatCompactNumber(v);
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
}

function parseGenericHotList(
  payload: unknown,
  platformId: string,
  platformName: string,
  region: 'domestic' | 'overseas',
  fallbackSearchPrefix?: string
): TrendItem[] {
  const root = payload as Record<string, unknown>;
  let arr: unknown = root?.data ?? payload;
  if (arr && typeof arr === 'object' && !Array.isArray(arr)) {
    const nested = arr as Record<string, unknown>;
    arr = nested.data ?? nested.list ?? [];
  }
  if (!Array.isArray(arr)) return [];

  const items: TrendItem[] = [];
  for (const raw of arr) {
    if (items.length >= 25) break;
    if (typeof raw === 'string' && raw.trim()) {
      const title = raw.trim();
      items.push({
        id: `${platformId}-${items.length + 1}`,
        platformId,
        platformName,
        region,
        rank: items.length + 1,
        title,
        url: fallbackSearchPrefix ? `${fallbackSearchPrefix}${encodeURIComponent(title)}` : '',
        heat: '',
      });
      continue;
    }
    if (!raw || typeof raw !== 'object') continue;
    const rec = raw as Record<string, unknown>;
    const target =
      rec.target && typeof rec.target === 'object'
        ? (rec.target as Record<string, unknown>)
        : {};
    const title =
      pickStr(rec, ['title', 'Title', 'word', 'name', 'keyword', 'query']) ||
      pickStr(target, ['title']);
    if (!title) continue;

    const metricsArea =
      target.metrics_area && typeof target.metrics_area === 'object'
        ? (target.metrics_area as Record<string, unknown>)
        : {};
    const heat =
      pickStr(rec, ['hot_value', 'hot', 'HotValue', 'hotValue', 'score', 'heat', 'detail_text', 'num']) ||
      pickStr(metricsArea, ['text']);

    let url =
      pickStr(rec, ['link', 'url', 'Url', 'mobil_url']) || pickStr(target, ['url']);
    const zhihuApiMatch = url.match(/^https?:\/\/api\.zhihu\.com\/questions\/(\d+)/);
    if (zhihuApiMatch) {
      url = `https://www.zhihu.com/question/${zhihuApiMatch[1]}`;
    }
    if (!url && fallbackSearchPrefix) {
      url = `${fallbackSearchPrefix}${encodeURIComponent(title)}`;
    }

    const summary = pickStr(rec, ['desc', 'excerpt', 'abstract']) || pickStr(target, ['excerpt']);

    items.push({
      id: `${platformId}-${items.length + 1}-${title.slice(0, 18)}`,
      platformId,
      platformName,
      region,
      rank: items.length + 1,
      title,
      url: sanitizeExternalHref(url) || '',
      heat,
      summary: summary ? summary.slice(0, 140) : undefined,
    });
  }
  return items;
}

async function fetchWithFallbacks(
  urls: string[],
  parser: (raw: unknown) => TrendItem[]
): Promise<{ items: TrendItem[]; sourceUrl: string }> {
  let lastErr = '上游暂无数据';
  for (const url of urls) {
    try {
      const json = await fetchJsonBounded(url);
      const items = parser(json);
      if (items.length > 0) {
        return { items, sourceUrl: url };
      }
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
    }
  }
  throw new Error(lastErr);
}

function parseTophubTableHtml(
  html: string,
  platformId: string,
  platformName: string,
  region: 'domestic' | 'overseas',
  fallbackSearchPrefix: string
): TrendItem[] {
  const tableStart = html.indexOf('<table');
  if (tableStart < 0) return [];
  const tableEnd = html.indexOf('</table>', tableStart);
  const tableHtml = tableEnd > tableStart ? html.slice(tableStart, tableEnd) : html.slice(tableStart, tableStart + 60000);
  const rowRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  const items: TrendItem[] = [];
  let rowMatch: RegExpExecArray | null;
  while ((rowMatch = rowRegex.exec(tableHtml)) !== null && items.length < 25) {
    const row = rowMatch[1];
    const linkMatch = row.match(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
    if (!linkMatch) continue;
    const rawHref = linkMatch[1].trim();
    const title = stripHtmlTags(linkMatch[2]).trim();
    if (!title || title === '查看详细') continue;
    const heatCell = row.match(/<td[^>]*class="[^"]*ws[^"]*"[^>]*>([\s\S]*?)<\/td>/i);
    const heat = heatCell ? stripHtmlTags(heatCell[1]).trim() : '';
    const resolvedUrl =
      sanitizeExternalHref(rawHref) ||
      `${fallbackSearchPrefix}${encodeURIComponent(title)}`;
    items.push({
      id: `${platformId}-${items.length + 1}-${title.slice(0, 18)}`,
      platformId,
      platformName,
      region,
      rank: items.length + 1,
      title,
      url: resolvedUrl,
      heat,
    });
  }
  return items;
}

async function fetchBuiltinPlatformRaw(platformId: string): Promise<{
  items: TrendItem[];
  sourceUrl: string;
}> {
  const meta = BUILTIN_TREND_PLATFORMS.find((p) => p.id === platformId);
  if (!meta) throw new Error(`未知平台: ${platformId}`);

  switch (platformId) {
    case 'weibo':
      return fetchWithFallbacks(
        ['https://60s.viki.moe/v2/weibo', 'https://v2.xxapi.cn/api/weibohot'],
        (d) =>
          parseGenericHotList(
            d,
            meta.id,
            meta.name,
            meta.region,
            'https://s.weibo.com/weibo?q='
          )
      );

    case 'douyin':
      return fetchWithFallbacks(
        ['https://60s.viki.moe/v2/douyin', 'https://v2.xxapi.cn/api/douyinhot'],
        (d) =>
          parseGenericHotList(
            d,
            meta.id,
            meta.name,
            meta.region,
            'https://www.douyin.com/search/'
          )
      );

    case 'xiaohongshu': {
      const searchPrefix = 'https://www.xiaohongshu.com/search_result?keyword=';
      try {
        return await fetchWithFallbacks(
          [
            'https://uapis.cn/api/v1/misc/hotboard?type=xiaohongshu',
            'https://60s.viki.moe/v2/rednote',
          ],
          (d) =>
            parseGenericHotList(
              d,
              meta.id,
              meta.name,
              meta.region,
              searchPrefix
            )
        );
      } catch (primaryErr) {
        const tophubUrl = 'https://tophub.today/n/L4MdA5ldxD';
        const html = await fetchTextBounded(tophubUrl);
        const items = parseTophubTableHtml(
          html,
          meta.id,
          meta.name,
          meta.region,
          searchPrefix
        );
        if (items.length > 0) {
          return { items, sourceUrl: tophubUrl };
        }
        throw primaryErr;
      }
    }

    case 'zhihu':
      return fetchWithFallbacks(
        ['https://api.zhihu.com/topstory/hot-list?limit=25', 'https://60s.viki.moe/v2/zhihu'],
        (d) =>
          parseGenericHotList(
            d,
            meta.id,
            meta.name,
            meta.region,
            'https://www.zhihu.com/search?type=content&q='
          )
      );

    case 'bilibili': {
      try {
        const url = 'https://api.bilibili.com/x/web-interface/popular?ps=20&pn=1';
        const data = await fetchJsonBounded<{
          data?: {
            list?: Array<{
              bvid?: string;
              title?: string;
              desc?: string;
              tname?: string;
              stat?: { view?: number; like?: number };
            }>;
          };
        }>(url);
        const list = data?.data?.list || [];
        const items: TrendItem[] = list.slice(0, 20).map((v, idx) => ({
          id: `bilibili-${idx + 1}`,
          platformId: meta.id,
          platformName: meta.name,
          region: meta.region,
          rank: idx + 1,
          title: (v.title || '').trim(),
          url: v.bvid ? `https://www.bilibili.com/video/${v.bvid}` : meta.homepage,
          heat: v.stat?.view ? `${formatCompactNumber(v.stat.view)} 播放` : '',
          summary: [v.tname, v.desc].filter(Boolean).join(' · ').slice(0, 120) || undefined,
        })).filter((x) => x.title);
        if (items.length > 0) return { items, sourceUrl: url };
      } catch {
        // fall through to backup
      }
      return fetchWithFallbacks(['https://v2.xxapi.cn/api/bilibilihot'], (d) =>
        parseGenericHotList(
          d,
          meta.id,
          meta.name,
          meta.region,
          'https://search.bilibili.com/all?keyword='
        )
      );
    }

    case 'toutiao':
      return fetchWithFallbacks(
        [
          'https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc',
          'https://60s.viki.moe/v2/toutiao',
        ],
        (d) =>
          parseGenericHotList(
            d,
            meta.id,
            meta.name,
            meta.region,
            'https://so.toutiao.com/search?keyword='
          )
      );

    case 'baidu':
      return fetchWithFallbacks(
        ['https://60s.viki.moe/v2/baidu/hot', 'https://v2.xxapi.cn/api/baiduhot'],
        (d) =>
          parseGenericHotList(
            d,
            meta.id,
            meta.name,
            meta.region,
            'https://www.baidu.com/s?wd='
          )
      );

    case 'tieba':
      return fetchWithFallbacks(
        [
          'https://60s.viki.moe/v2/baidu/tieba',
          'https://uapis.cn/api/v1/misc/hotboard?type=tieba',
        ],
        (d) =>
          parseGenericHotList(
            d,
            meta.id,
            meta.name,
            meta.region,
            'https://tieba.baidu.com/hottopic/browse/hottopic?topic_name='
          )
      );

    case 'juejin': {
      const url = 'https://api.juejin.cn/content_api/v1/content/article_rank?category_id=1&type=hot';
      const data = await fetchJsonBounded<{
        data?: Array<{
          content?: { content_id?: string; title?: string; brief?: string };
          content_counter?: { hot_rank?: number; view?: number; digg?: number };
        }>;
      }>(url);
      const list = data?.data || [];
      const items: TrendItem[] = list.slice(0, 20).map((row, idx) => ({
        id: `juejin-${idx + 1}`,
        platformId: meta.id,
        platformName: meta.name,
        region: meta.region,
        rank: idx + 1,
        title: row.content?.title?.trim() || '',
        url: row.content?.content_id
          ? `https://juejin.cn/post/${row.content.content_id}`
          : meta.homepage,
        heat: row.content_counter?.hot_rank
          ? `${formatCompactNumber(row.content_counter.hot_rank)} 热度`
          : row.content_counter?.view
          ? `${formatCompactNumber(row.content_counter.view)} 阅读`
          : '',
        summary: row.content?.brief?.slice(0, 120) || undefined,
      })).filter((x) => x.title);
      return { items, sourceUrl: url };
    }

    case 'v2ex': {
      const url = 'https://www.v2ex.com/api/topics/hot.json';
      const list = await fetchJsonBounded<
        Array<{ id: number; title: string; url: string; replies: number; node?: { title?: string } }>
      >(url);
      const items: TrendItem[] = (Array.isArray(list) ? list : []).slice(0, 20).map((t, idx) => ({
        id: `v2ex-${t.id || idx + 1}`,
        platformId: meta.id,
        platformName: meta.name,
        region: meta.region,
        rank: idx + 1,
        title: (t.title || '').trim(),
        url: sanitizeExternalHref(t.url) || meta.homepage,
        heat: `${t.replies ?? 0} 回复`,
        summary: t.node?.title ? `节点：${t.node.title}` : undefined,
      })).filter((x) => x.title);
      return { items, sourceUrl: url };
    }

    case 'sspai': {
      const url = 'https://sspai.com/feed';
      const xml = await fetchTextBounded(url);
      return {
        items: parseRssOrAtomXml(xml, { platformId: meta.id, platformName: meta.name, region: meta.region }, 18),
        sourceUrl: url,
      };
    }

    case 'ithome': {
      const url = 'https://www.ithome.com/rss/';
      const xml = await fetchTextBounded(url);
      return {
        items: parseRssOrAtomXml(xml, { platformId: meta.id, platformName: meta.name, region: meta.region }, 20),
        sourceUrl: url,
      };
    }

    case 'bluesky': {
      const url = 'https://public.api.bsky.app/xrpc/app.bsky.unspecced.getTrends?limit=20';
      const data = await fetchJsonBounded<{
        trends?: Array<{
          topic?: string;
          displayName?: string;
          link?: string;
          postCount?: number;
          category?: string;
        }>;
      }>(url);
      const trends = data?.trends || [];
      const items: TrendItem[] = trends.slice(0, 20).map((t, idx) => {
        const title = (t.displayName || t.topic || '').trim();
        const linkPath = t.link?.startsWith('/') ? `https://bsky.app${t.link}` : t.link;
        return {
          id: `bluesky-${idx + 1}`,
          platformId: meta.id,
          platformName: meta.name,
          region: meta.region,
          rank: idx + 1,
          title,
          url:
            sanitizeExternalHref(linkPath) ||
            `https://bsky.app/search?q=${encodeURIComponent(title)}`,
          heat: t.postCount ? `${formatCompactNumber(t.postCount)} 帖` : '',
          summary: t.category ? `分类：${t.category}` : undefined,
        };
      }).filter((x) => x.title);
      return { items, sourceUrl: url };
    }

    case 'mastodon': {
      const url = 'https://mastodon.social/api/v1/trends/statuses?limit=20';
      const list = await fetchJsonBounded<
        Array<{
          id: string;
          url?: string;
          content?: string;
          reblogs_count?: number;
          favourites_count?: number;
          account?: { display_name?: string; acct?: string };
        }>
      >(url);
      const items: TrendItem[] = (Array.isArray(list) ? list : []).slice(0, 18).map((s, idx) => {
        const plain = stripHtmlTags(s.content || '');
        const title = plain.slice(0, 110) + (plain.length > 110 ? '…' : '');
        const eng = (s.reblogs_count ?? 0) + (s.favourites_count ?? 0);
        return {
          id: `mastodon-${s.id || idx + 1}`,
          platformId: meta.id,
          platformName: meta.name,
          region: meta.region,
          rank: idx + 1,
          title,
          url: sanitizeExternalHref(s.url) || meta.homepage,
          heat: `${formatCompactNumber(eng)} 互动`,
          summary: s.account?.acct ? `@${s.account.acct}` : undefined,
        };
      }).filter((x) => x.title);
      return { items, sourceUrl: url };
    }

    case 'gtrends_us':
    case 'gtrends_jp':
    case 'gtrends_tw': {
      const geo = platformId === 'gtrends_us' ? 'US' : platformId === 'gtrends_jp' ? 'JP' : 'TW';
      const url = `https://trends.google.com/trending/rss?geo=${geo}`;
      const xml = await fetchTextBounded(url);
      return {
        items: parseRssOrAtomXml(xml, { platformId: meta.id, platformName: meta.name, region: meta.region }, 20),
        sourceUrl: url,
      };
    }

    case 'hackernews':
      return fetchWithFallbacks(['https://60s.viki.moe/v2/hacker-news/top'], (d) =>
        parseGenericHotList(d, meta.id, meta.name, meta.region, 'https://news.ycombinator.com/item?id=')
      );

    case 'producthunt': {
      const url = 'https://www.producthunt.com/feed';
      const xml = await fetchTextBounded(url);
      return {
        items: parseRssOrAtomXml(xml, { platformId: meta.id, platformName: meta.name, region: meta.region }, 18),
        sourceUrl: url,
      };
    }

    case 'github': {
      const since = new Date(Date.now() - 14 * 24 * 3600 * 1000).toISOString().slice(0, 10);
      const url = `https://api.github.com/search/repositories?q=created:>${since}&sort=stars&order=desc&per_page=18`;
      const data = await fetchJsonBounded<{
        items?: Array<{
          id: number;
          full_name: string;
          html_url: string;
          description?: string;
          stargazers_count: number;
          language?: string;
        }>;
      }>(url);
      const items: TrendItem[] = (data?.items || []).map((r, idx) => ({
        id: `github-${r.id}`,
        platformId: meta.id,
        platformName: meta.name,
        region: meta.region,
        rank: idx + 1,
        title: `${r.full_name}${r.description ? ` — ${r.description.slice(0, 75)}` : ''}`,
        url: sanitizeExternalHref(r.html_url) || meta.homepage,
        heat: `${formatCompactNumber(r.stargazers_count)} Stars`,
        summary: r.language ? `语言：${r.language}` : undefined,
      }));
      return { items, sourceUrl: url };
    }

    case 'devto': {
      const url = 'https://dev.to/api/articles?top=1&per_page=18';
      const list = await fetchJsonBounded<
        Array<{
          id: number;
          title: string;
          url: string;
          public_reactions_count?: number;
          description?: string;
        }>
      >(url);
      const items: TrendItem[] = (Array.isArray(list) ? list : []).map((a, idx) => ({
        id: `devto-${a.id}`,
        platformId: meta.id,
        platformName: meta.name,
        region: meta.region,
        rank: idx + 1,
        title: a.title,
        url: sanitizeExternalHref(a.url) || meta.homepage,
        heat: a.public_reactions_count ? `${formatCompactNumber(a.public_reactions_count)} 赞` : '',
        summary: a.description?.slice(0, 120) || undefined,
      }));
      return { items, sourceUrl: url };
    }

    case 'qiita': {
      const url = 'https://qiita.com/api/v2/items?page=1&per_page=18';
      const list = await fetchJsonBounded<
        Array<{ id: string; title: string; url: string; likes_count?: number; created_at?: string }>
      >(url);
      const items: TrendItem[] = (Array.isArray(list) ? list : []).map((a, idx) => ({
        id: `qiita-${a.id}`,
        platformId: meta.id,
        platformName: meta.name,
        region: meta.region,
        rank: idx + 1,
        title: a.title,
        url: sanitizeExternalHref(a.url) || meta.homepage,
        heat: a.likes_count ? `${a.likes_count} LGTM` : formatShortDate(a.created_at || ''),
      }));
      return { items, sourceUrl: url };
    }

    case 'huggingface': {
      const url = 'https://huggingface.co/api/daily_papers?limit=16';
      const list = await fetchJsonBounded<
        Array<{
          paper?: { id?: string; title?: string; summary?: string; upvotes?: number };
          title?: string;
        }>
      >(url);
      const items: TrendItem[] = (Array.isArray(list) ? list : []).map((row, idx) => {
        const pid = row.paper?.id || '';
        const title = (row.paper?.title || row.title || '').trim();
        return {
          id: `hf-${pid || idx + 1}`,
          platformId: meta.id,
          platformName: meta.name,
          region: meta.region,
          rank: idx + 1,
          title,
          url: pid ? `https://huggingface.co/papers/${pid}` : meta.homepage,
          heat: row.paper?.upvotes != null ? `${row.paper.upvotes} Upvotes` : '',
          summary: row.paper?.summary?.slice(0, 140) || undefined,
        };
      }).filter((x) => x.title);
      return { items, sourceUrl: url };
    }

    case 'techcrunch':
    case 'theverge':
    case 'bbc_world': {
      const rssMap: Record<string, string> = {
        techcrunch: 'https://techcrunch.com/feed/',
        theverge: 'https://www.theverge.com/rss/index.xml',
        bbc_world: 'https://feeds.bbci.co.uk/news/world/rss.xml',
      };
      const url = rssMap[platformId];
      const xml = await fetchTextBounded(url);
      return {
        items: parseRssOrAtomXml(xml, { platformId: meta.id, platformName: meta.name, region: meta.region }, 18),
        sourceUrl: url,
      };
    }

    default:
      throw new Error(`未配置的平台抓取器: ${platformId}`);
  }
}

export async function fetchPlatformFeed(
  platformId: string,
  forceRefresh = false
): Promise<TrendFeedResult> {
  const meta = BUILTIN_TREND_PLATFORMS.find((p) => p.id === platformId);
  if (!meta) {
    return {
      platformId,
      platformName: platformId,
      region: 'domestic',
      category: 'news',
      status: 'error',
      fetchedAt: new Date().toISOString(),
      items: [],
      error: '未知平台标识',
    };
  }

  const now = Date.now();
  const cached = feedCache.get(platformId);
  if (!forceRefresh && cached && cached.expiresAt > now) {
    return cached.result;
  }

  try {
    const { items, sourceUrl } = await fetchBuiltinPlatformRaw(platformId);
    const result: TrendFeedResult = {
      platformId: meta.id,
      platformName: meta.name,
      region: meta.region,
      category: meta.category,
      status: items.length > 0 ? 'ok' : 'error',
      fetchedAt: new Date().toISOString(),
      items,
      sourceUrl,
      error: items.length === 0 ? '该数据源当前返回空列表' : undefined,
    };
    if (result.status === 'ok') {
      feedCache.set(platformId, { expiresAt: now + CACHE_TTL_MS, result });
    }
    return result;
  } catch (err) {
    return {
      platformId: meta.id,
      platformName: meta.name,
      region: meta.region,
      category: meta.category,
      status: 'error',
      fetchedAt: new Date().toISOString(),
      items: [],
      error: err instanceof Error ? `上游暂不可达 (${err.message})` : '上游暂不可达',
    };
  }
}

export async function fetchCustomRssFeed(
  source: Pick<CustomRssSource, 'id' | 'name' | 'url' | 'region'>
): Promise<TrendFeedResult> {
  const check = validatePublicHttpUrl(source.url);
  if (!check.ok || !check.url) {
    return {
      platformId: `rss_${source.id}`,
      platformName: source.name,
      region: source.region,
      category: 'news',
      status: 'error',
      fetchedAt: new Date().toISOString(),
      items: [],
      error: check.reason || 'RSS URL 校验失败',
    };
  }

  try {
    const xml = await fetchTextBounded(check.url.toString());
    const items = parseRssOrAtomXml(
      xml,
      {
        platformId: `rss_${source.id}`,
        platformName: source.name,
        region: source.region,
      },
      18
    );
    return {
      platformId: `rss_${source.id}`,
      platformName: source.name,
      region: source.region,
      category: 'news',
      status: items.length > 0 ? 'ok' : 'error',
      fetchedAt: new Date().toISOString(),
      items,
      sourceUrl: check.url.toString(),
      error: items.length === 0 ? '未解析到 RSS/Atom 条目，请确认地址是否为标准订阅源' : undefined,
    };
  } catch (err) {
    return {
      platformId: `rss_${source.id}`,
      platformName: source.name,
      region: source.region,
      category: 'news',
      status: 'error',
      fetchedAt: new Date().toISOString(),
      items: [],
      error: err instanceof Error ? `订阅源拉取失败 (${err.message})` : '订阅源拉取失败',
    };
  }
}

export async function searchLiveNetworkTrends(query: string): Promise<{
  items: TrendItem[];
  sourcesUsed: string[];
}> {
  const encoded = encodeURIComponent(query.trim());
  const sourcesUsed: string[] = [];

  const tasks: Promise<TrendItem[]>[] = [
    // 1. Google News 中文实时搜索
    fetchTextBounded(
      `https://news.google.com/rss/search?q=${encoded}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`,
      6000
    )
      .then((xml) => {
        const res = parseRssOrAtomXml(
          xml,
          { platformId: 'gnews_cn', platformName: 'Google News 中文', region: 'domestic' },
          10
        );
        if (res.length) sourcesUsed.push('Google News 中文');
        return res;
      })
      .catch(() => []),

    // 2. Google News 英文/海外实时搜索
    fetchTextBounded(
      `https://news.google.com/rss/search?q=${encoded}&hl=en-US&gl=US&ceid=US:en`,
      6000
    )
      .then((xml) => {
        const res = parseRssOrAtomXml(
          xml,
          { platformId: 'gnews_en', platformName: 'Google News 全球', region: 'overseas' },
          8
        );
        if (res.length) sourcesUsed.push('Google News 全球');
        return res;
      })
      .catch(() => []),

    // 3. Hacker News Algolia 实时关键词搜索
    fetchJsonBounded<{
      hits?: Array<{
        objectID: string;
        title?: string;
        url?: string;
        points?: number;
        num_comments?: number;
        created_at?: string;
      }>;
    }>(
      `https://hn.algolia.com/api/v1/search?query=${encoded}&tags=story&hitsPerPage=8`,
      5500
    )
      .then((d) => {
        const hits = (d.hits || [])
          .filter((h) => h.title)
          .map((h, idx) => ({
            id: `hn-search-${h.objectID}`,
            platformId: 'hackernews',
            platformName: 'Hacker News 搜索',
            region: 'overseas' as const,
            rank: idx + 1,
            title: h.title!,
            url:
              sanitizeExternalHref(h.url) ||
              `https://news.ycombinator.com/item?id=${h.objectID}`,
            heat: `${h.points ?? 0} pts · ${h.num_comments ?? 0} 评`,
            publishedAt: h.created_at,
          }));
        if (hits.length) sourcesUsed.push('Hacker News Algolia');
        return hits;
      })
      .catch(() => []),

    // 4. GitHub 热门项目关键词搜索
    fetchJsonBounded<{
      items?: Array<{
        id: number;
        full_name: string;
        html_url: string;
        description?: string;
        stargazers_count: number;
      }>;
    }>(
      `https://api.github.com/search/repositories?q=${encoded}&sort=stars&order=desc&per_page=6`,
      5500
    )
      .then((d) => {
        const hits = (d.items || []).map((r, idx) => ({
          id: `gh-search-${r.id}`,
          platformId: 'github',
          platformName: 'GitHub 搜索',
          region: 'overseas' as const,
          rank: idx + 1,
          title: `${r.full_name}${r.description ? ` — ${r.description.slice(0, 70)}` : ''}`,
          url: sanitizeExternalHref(r.html_url) || 'https://github.com',
          heat: `${formatCompactNumber(r.stargazers_count)} Stars`,
        }));
        if (hits.length) sourcesUsed.push('GitHub Repositories');
        return hits;
      })
      .catch(() => []),
  ];

  const settled = await Promise.all(tasks);
  return {
    items: settled.flat(),
    sourcesUsed,
  };
}
