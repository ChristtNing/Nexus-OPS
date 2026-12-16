import type {
  PerformanceLog,
  PublishPlatformSpec,
  TrendFeedResult,
  TrendItem,
  TrendRegion,
} from './types';
import { escapeHtml, sanitizeExternalHref } from './security';
import { PUBLISH_PLATFORMS } from './catalog';

export function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&amp;/g, '&');
}

export function stripHtmlTags(input: string): string {
  return decodeXmlEntities(input)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractXmlTag(block: string, tagName: string): string {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = block.match(re);
  return match ? match[1].trim() : '';
}

function extractAtomLink(block: string): string {
  const altMatch = block.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (altMatch) return decodeXmlEntities(altMatch[1].trim());
  const hrefMatch = block.match(/<link[^>]*href=["']([^"']+)["'][^>]*\/?>/i);
  if (hrefMatch) return decodeXmlEntities(hrefMatch[1].trim());
  return stripHtmlTags(extractXmlTag(block, 'link'));
}

export function parseRssOrAtomXml(
  xml: string,
  meta: {
    platformId: string;
    platformName: string;
    region: TrendRegion;
  },
  limit = 20
): TrendItem[] {
  const items: TrendItem[] = [];
  const isAtom = /<entry[\s>]/i.test(xml) && !/<item[\s>]/i.test(xml);
  const blockRegex = isAtom ? /<entry\b[\s\S]*?<\/entry>/gi : /<item\b[\s\S]*?<\/item>/gi;
  const blocks = xml.match(blockRegex) || [];

  for (let i = 0; i < blocks.length && items.length < limit; i++) {
    const block = blocks[i];
    const title = stripHtmlTags(extractXmlTag(block, 'title'));
    if (!title) continue;

    const rawUrl = isAtom
      ? extractAtomLink(block)
      : stripHtmlTags(extractXmlTag(block, 'link')) ||
        stripHtmlTags(extractXmlTag(block, 'ht:news_item_url')) ||
        stripHtmlTags(extractXmlTag(block, 'guid'));

    const safeUrl = sanitizeExternalHref(rawUrl) || '';
    const traffic = stripHtmlTags(extractXmlTag(block, 'ht:approx_traffic'));
    const pubDate =
      stripHtmlTags(extractXmlTag(block, 'pubDate')) ||
      stripHtmlTags(extractXmlTag(block, 'published')) ||
      stripHtmlTags(extractXmlTag(block, 'updated'));
    const rawDesc =
      extractXmlTag(block, 'ht:news_item_title') ||
      extractXmlTag(block, 'description') ||
      extractXmlTag(block, 'summary');
    const summary = stripHtmlTags(rawDesc).slice(0, 140);

    items.push({
      id: `${meta.platformId}-${items.length + 1}-${title.slice(0, 24)}`,
      platformId: meta.platformId,
      platformName: meta.platformName,
      region: meta.region,
      rank: items.length + 1,
      title,
      url: safeUrl,
      heat: traffic ? `${traffic} 搜索` : pubDate ? formatShortDate(pubDate) : '',
      summary: summary && summary !== title ? summary : undefined,
      publishedAt: pubDate || undefined,
    });
  }

  return items;
}

export function formatShortDate(dateStr: string): string {
  const ts = Date.parse(dateStr);
  if (Number.isNaN(ts)) return '';
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

export function formatCompactNumber(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const abs = Math.abs(value);
  if (abs >= 100000000) return `${(value / 100000000).toFixed(1)}亿`;
  if (abs >= 10000) return `${(value / 10000).toFixed(abs >= 100000 ? 0 : 1)}万`;
  return value.toLocaleString('zh-CN');
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchesToken(text: string, token: string): boolean {
  if (/^[a-z0-9]{1,4}$/i.test(token)) {
    const re = new RegExp(`(?<![a-z0-9])${escapeRegExp(token)}(?![a-z0-9])`, 'i');
    return re.test(text);
  }
  return text.toLowerCase().includes(token.toLowerCase());
}

export function filterTrendsByKeyword(
  feeds: TrendFeedResult[],
  keyword: string
): TrendItem[] {
  const q = keyword.trim().toLowerCase();
  if (!q) return [];
  const tokens = q.split(/\s+/).filter(Boolean);
  const matches: { item: TrendItem; matchWeight: number }[] = [];

  for (const feed of feeds) {
    if (feed.status !== 'ok') continue;
    for (const item of feed.items) {
      const hay = `${item.title} ${item.summary ?? ''} ${item.platformName}`;
      const titleMatch =
        tokens.length === 1
          ? matchesToken(item.title, tokens[0])
          : tokens.every((t) => matchesToken(item.title, t));
      const allTokens = tokens.every((t) => matchesToken(hay, t));
      if (titleMatch || allTokens) {
        matches.push({
          item,
          matchWeight: (titleMatch ? 100 : 50) - Math.min(item.rank, 40),
        });
      }
    }
  }

  matches.sort((a, b) => b.matchWeight - a.matchWeight);
  return matches.map((m) => m.item);
}

export interface PublishValidationResult {
  platform: PublishPlatformSpec;
  titleLength: number;
  bodyLength: number;
  tagsCount: number;
  titleValid: boolean;
  bodyValid: boolean;
  tagsValid: boolean;
  warnings: string[];
  ready: boolean;
}

export function validatePublishPayload(
  platformKey: string,
  title: string,
  body: string,
  tags: string[]
): PublishValidationResult {
  const platform =
    PUBLISH_PLATFORMS.find((p) => p.key === platformKey) ?? PUBLISH_PLATFORMS[0];
  const cleanTitle = title.trim();
  const cleanBody = body.trim();
  const cleanTags = tags.map((t) => t.trim()).filter(Boolean);

  const titleLength = cleanTitle.length;
  const bodyLength = cleanBody.length;
  const tagsCount = cleanTags.length;

  const warnings: string[] = [];
  const titleValid = platform.titleLimit ? titleLength <= platform.titleLimit : true;
  const bodyValid = bodyLength > 0 && bodyLength <= platform.bodyLimit;
  const tagsValid = tagsCount <= platform.maxTags;

  if (platform.titleLimit && titleLength === 0) {
    warnings.push(`${platform.label} 建议填写标题（上限 ${platform.titleLimit} 字）`);
  }
  if (platform.titleLimit && titleLength > platform.titleLimit) {
    warnings.push(`标题超出 ${platform.label} 上限 ${titleLength - platform.titleLimit} 字`);
  }
  if (bodyLength === 0) {
    warnings.push('正文内容不能为空');
  } else if (bodyLength > platform.bodyLimit) {
    warnings.push(`正文超出 ${platform.label} 上限 ${bodyLength - platform.bodyLimit} 字`);
  }
  if (!tagsValid) {
    warnings.push(`话题标签数量超过建议上限（${tagsCount}/${platform.maxTags}）`);
  }

  const ready = bodyValid && titleValid && (platform.titleLimit ? titleLength > 0 : true);

  return {
    platform,
    titleLength,
    bodyLength,
    tagsCount,
    titleValid,
    bodyValid,
    tagsValid,
    warnings,
    ready,
  };
}

export interface PerformanceSummary {
  postCount: number;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  totalSaves: number;
  totalShares: number;
  totalEngagements: number;
  totalConversions: number;
  totalSpend: number;
  totalRevenue: number;
  engagementRatePct: number;
  conversionRatePct: number;
  roiPct: number | null;
  byPlatform: Array<{
    platform: string;
    posts: number;
    views: number;
    engagements: number;
    engagementRatePct: number;
    conversions: number;
  }>;
}

export function computePerformanceSummary(logs: PerformanceLog[]): PerformanceSummary {
  let totalViews = 0;
  let totalLikes = 0;
  let totalComments = 0;
  let totalSaves = 0;
  let totalShares = 0;
  let totalConversions = 0;
  let totalSpend = 0;
  let totalRevenue = 0;

  const map = new Map<
    string,
    { posts: number; views: number; engagements: number; conversions: number }
  >();

  for (const log of logs) {
    const views = Math.max(0, Number(log.views) || 0);
    const likes = Math.max(0, Number(log.likes) || 0);
    const comments = Math.max(0, Number(log.comments) || 0);
    const saves = Math.max(0, Number(log.saves) || 0);
    const shares = Math.max(0, Number(log.shares) || 0);
    const conversions = Math.max(0, Number(log.conversions) || 0);
    const spend = Math.max(0, Number(log.spend) || 0);
    const revenue = Math.max(0, Number(log.revenue) || 0);
    const eng = likes + comments + saves + shares;

    totalViews += views;
    totalLikes += likes;
    totalComments += comments;
    totalSaves += saves;
    totalShares += shares;
    totalConversions += conversions;
    totalSpend += spend;
    totalRevenue += revenue;

    const entry = map.get(log.platform) ?? {
      posts: 0,
      views: 0,
      engagements: 0,
      conversions: 0,
    };
    entry.posts += 1;
    entry.views += views;
    entry.engagements += eng;
    entry.conversions += conversions;
    map.set(log.platform, entry);
  }

  const totalEngagements = totalLikes + totalComments + totalSaves + totalShares;
  const engagementRatePct =
    totalViews > 0 ? Number(((totalEngagements / totalViews) * 100).toFixed(2)) : 0;
  const conversionRatePct =
    totalViews > 0 ? Number(((totalConversions / totalViews) * 100).toFixed(2)) : 0;
  const roiPct =
    totalSpend > 0 ? Number((((totalRevenue - totalSpend) / totalSpend) * 100).toFixed(1)) : null;

  const byPlatform = Array.from(map.entries())
    .map(([platform, data]) => ({
      platform,
      posts: data.posts,
      views: data.views,
      engagements: data.engagements,
      engagementRatePct:
        data.views > 0 ? Number(((data.engagements / data.views) * 100).toFixed(2)) : 0,
      conversions: data.conversions,
    }))
    .sort((a, b) => b.views - a.views);

  return {
    postCount: logs.length,
    totalViews,
    totalLikes,
    totalComments,
    totalSaves,
    totalShares,
    totalEngagements,
    totalConversions,
    totalSpend,
    totalRevenue,
    engagementRatePct,
    conversionRatePct,
    roiPct,
    byPlatform,
  };
}

export function buildUtmUrl(
  baseUrl: string,
  params: { source?: string; medium?: string; campaign?: string; content?: string }
): { ok: boolean; url?: string; error?: string } {
  const safe = sanitizeExternalHref(baseUrl);
  if (!safe) {
    return { ok: false, error: '请输入有效的 http:// 或 https:// 落地页链接' };
  }
  const u = new URL(safe);
  if (params.source?.trim()) u.searchParams.set('utm_source', params.source.trim());
  if (params.medium?.trim()) u.searchParams.set('utm_medium', params.medium.trim());
  if (params.campaign?.trim()) u.searchParams.set('utm_campaign', params.campaign.trim());
  if (params.content?.trim()) u.searchParams.set('utm_content', params.content.trim());
  return { ok: true, url: u.toString() };
}

export function formatWechatHtml(
  title: string,
  markdown: string,
  theme: 'editorial' | 'cobalt' | 'minimal' = 'editorial'
): string {
  const palette =
    theme === 'cobalt'
      ? { accent: '#1D4ED8', bg: '#F8FAFC', text: '#1E293B', quoteBg: '#EFF6FF' }
      : theme === 'minimal'
      ? { accent: '#18181B', bg: '#FFFFFF', text: '#27272A', quoteBg: '#F4F4F5' }
      : { accent: '#0F766E', bg: '#FFFFFF', text: '#1F2937', quoteBg: '#F0FDFA' };

  const lines = markdown.split(/\r?\n/);
  const htmlParts: string[] = [];

  if (title.trim()) {
    htmlParts.push(
      `<h1 style="font-size:22px;font-weight:700;color:${palette.text};line-height:1.4;margin:0 0 18px;">${escapeHtml(
        title.trim()
      )}</h1>`
    );
  }

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('### ')) {
      htmlParts.push(
        `<h3 style="font-size:16px;font-weight:700;color:${palette.accent};margin:20px 0 8px;">${escapeHtml(
          line.slice(4)
        )}</h3>`
      );
    } else if (line.startsWith('## ')) {
      htmlParts.push(
        `<h2 style="font-size:18px;font-weight:700;color:${palette.text};border-bottom:2px solid ${palette.accent};padding-bottom:6px;margin:24px 0 12px;">${escapeHtml(
          line.slice(3)
        )}</h2>`
      );
    } else if (line.startsWith('> ')) {
      htmlParts.push(
        `<blockquote style="margin:14px 0;padding:12px 16px;background:${palette.quoteBg};color:${palette.text};font-size:14px;line-height:1.7;border-radius:6px;">${escapeHtml(
          line.slice(2)
        )}</blockquote>`
      );
    } else if (line.startsWith('- ') || line.startsWith('* ')) {
      htmlParts.push(
        `<p style="margin:6px 0;padding-left:14px;font-size:15px;line-height:1.75;color:${palette.text};">• ${escapeHtml(
          line.slice(2)
        )}</p>`
      );
    } else {
      const formatted = escapeHtml(line).replace(
        /\*\*(.+?)\*\*/g,
        `<strong style="color:${palette.accent};font-weight:600;">$1</strong>`
      );
      htmlParts.push(
        `<p style="margin:10px 0;font-size:15px;line-height:1.8;color:${palette.text};">${formatted}</p>`
      );
    }
  }

  return `<section style="background:${palette.bg};padding:20px 16px;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;">${htmlParts.join(
    '\n'
  )}</section>`;
}

export type MarketingDimension =
  | 'domestic_holiday'
  | 'ecommerce_promo'
  | 'solar_term'
  | 'overseas_holiday'
  | 'tech_industry'
  | 'social_theme'
  | 'business_cycle';

export interface MarketingDimensionMeta {
  key: MarketingDimension;
  label: string;
  shortLabel: string;
  description: string;
}

export const MARKETING_DIMENSIONS: MarketingDimensionMeta[] = [
  {
    key: 'domestic_holiday',
    label: '国内节日节庆',
    shortLabel: '国内节日',
    description: '法定假日与传统民俗大节点，适合情感共鸣、出行与礼赠内容',
  },
  {
    key: 'ecommerce_promo',
    label: '电商大促节点',
    shortLabel: '电商大促',
    description: '海内外核心促销预热、开门红与爆发峰值，适合种草转化与攻略',
  },
  {
    key: 'solar_term',
    label: '二十四节气',
    shortLabel: '节气生活',
    description: '应季生活方式、健康饮食、穿搭与地域视觉内容的高频抓手',
  },
  {
    key: 'overseas_holiday',
    label: '海外出海节点',
    shortLabel: '海外节点',
    description: '欧美与全球消费旺季，适合 YouTube/TikTok/X/IG 跨境内容布局',
  },
  {
    key: 'tech_industry',
    label: '科技与行业大会',
    shortLabel: '科技行业',
    description: '全球消费电子、AI 与开发者峰会，适合热点借势与深度测评',
  },
  {
    key: 'social_theme',
    label: '社媒情感与热点日',
    shortLabel: '社媒热点',
    description: '职场、阅读、环保、心理与咖啡等垂类高互动话题日',
  },
  {
    key: 'business_cycle',
    label: '商业与运营周期',
    shortLabel: '商业节奏',
    description: '季度规划、开工开学、年中复盘与年终盘点等必做专题节奏',
  },
];

export interface MarketingHoliday {
  id: string;
  date: string;
  title: string;
  category: string;
  dimension: MarketingDimension;
  leadDays: number;
  contentTip: string;
  recommendedPlatforms: string[];
}

function nthWeekdayOfMonth(year: number, monthIndex: number, weekday: number, nth: number): string {
  // monthIndex: 0-11, weekday: 0=Sun..6=Sat, nth: 1..5
  const first = new Date(year, monthIndex, 1);
  const offset = (weekday - first.getDay() + 7) % 7;
  const day = 1 + offset + (nth - 1) * 7;
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function getMarketingHolidays(year: number): MarketingHoliday[] {
  const lunarByYear: Record<
    number,
    {
      laba: string;
      eve: string;
      spring: string;
      lantern: string;
      dragonBoat: string;
      qixi: string;
      midAutumn: string;
      doubleNinth: string;
    }
  > = {
    2025: {
      laba: '2025-01-07',
      eve: '2025-01-28',
      spring: '2025-01-29',
      lantern: '2025-02-12',
      dragonBoat: '2025-05-31',
      qixi: '2025-08-29',
      midAutumn: '2025-10-06',
      doubleNinth: '2025-10-29',
    },
    2026: {
      laba: '2026-01-26',
      eve: '2026-02-16',
      spring: '2026-02-17',
      lantern: '2026-03-03',
      dragonBoat: '2026-06-19',
      qixi: '2026-08-19',
      midAutumn: '2026-09-25',
      doubleNinth: '2026-10-18',
    },
    2027: {
      laba: '2027-01-15',
      eve: '2027-02-05',
      spring: '2027-02-06',
      lantern: '2027-02-20',
      dragonBoat: '2027-06-09',
      qixi: '2027-08-08',
      midAutumn: '2027-09-15',
      doubleNinth: '2027-10-08',
    },
  };
  const lunar = lunarByYear[year] || {
    laba: `${year}-01-20`,
    eve: `${year}-02-10`,
    spring: `${year}-02-11`,
    lantern: `${year}-02-25`,
    dragonBoat: `${year}-06-15`,
    qixi: `${year}-08-20`,
    midAutumn: `${year}-09-22`,
    doubleNinth: `${year}-10-18`,
  };

  const mothersDay = nthWeekdayOfMonth(year, 4, 0, 2); // 2nd Sun in May
  const fathersDay = nthWeekdayOfMonth(year, 5, 0, 3); // 3rd Sun in June
  const thanksgiving = nthWeekdayOfMonth(year, 10, 4, 4); // 4th Thu in Nov
  const tgDate = new Date(`${thanksgiving}T00:00:00Z`);
  const blackFridayDate = new Date(tgDate.getTime() + 86_400_000).toISOString().slice(0, 10);
  const cyberMondayDate = new Date(tgDate.getTime() + 4 * 86_400_000).toISOString().slice(0, 10);

  const dimLabel: Record<MarketingDimension, string> = {
    domestic_holiday: '国内节日',
    ecommerce_promo: '电商大促',
    solar_term: '节气生活',
    overseas_holiday: '海外节点',
    tech_industry: '科技行业',
    social_theme: '社媒热点',
    business_cycle: '商业节奏',
  };

  const raw: Array<Omit<MarketingHoliday, 'id' | 'category'>> = [
    // 1. Domestic Holidays
    { date: `${year}-01-01`, title: '元旦 / 新年立 Flag', dimension: 'domestic_holiday', leadDays: 7, contentTip: '年度清单、新年重启与目标模板最易触发收藏转发', recommendedPlatforms: ['小红书', '微信公众号', '抖音'] },
    { date: lunar.laba, title: '腊八节 / 年味开启', dimension: 'domestic_holiday', leadDays: 5, contentTip: '年货清单预热、暖冬饮食与回家倒计时情绪切入', recommendedPlatforms: ['小红书', '微博'] },
    { date: lunar.eve, title: '除夕 / 年夜饭与拜年海报', dimension: 'domestic_holiday', leadDays: 14, contentTip: '品牌拜年视觉、新年祝福互动与红包封面裂变', recommendedPlatforms: ['微信公众号', '抖音', '小红书'] },
    { date: lunar.spring, title: '春节 / 拜年与假期特辑', dimension: 'domestic_holiday', leadDays: 14, contentTip: '春节档盘点、返乡观察与假期休闲内容流量高', recommendedPlatforms: ['抖音', '小红书', 'B站'] },
    { date: lunar.lantern, title: '元宵节 / 节后返工收心', dimension: 'domestic_holiday', leadDays: 5, contentTip: '猜灯谜互动 + 节后效率恢复指南双线切入', recommendedPlatforms: ['小红书', '微信公众号'] },
    { date: `${year}-04-05`, title: '清明踏青与春季出行', dimension: 'domestic_holiday', leadDays: 7, contentTip: '露营攻略、春日摄影与周边游清单收藏率高', recommendedPlatforms: ['小红书', '抖音'] },
    { date: `${year}-05-01`, title: '五一黄金周旅游消费', dimension: 'domestic_holiday', leadDays: 14, contentTip: '提前 2 周发布避坑/出行装备清单抢占搜索长尾', recommendedPlatforms: ['小红书', '抖音', 'B站'] },
    { date: lunar.dragonBoat, title: '端午节 / 初夏民俗与礼赠', dimension: 'domestic_holiday', leadDays: 10, contentTip: '端午礼盒测评、小长假短途游与初夏好物推荐', recommendedPlatforms: ['小红书', '微信公众号'] },
    { date: `${year}-06-01`, title: '六一儿童节 / 怀旧童趣营销', dimension: 'domestic_holiday', leadDays: 7, contentTip: '大朋友怀旧杀、童年记忆互动与趣味联名传播强', recommendedPlatforms: ['小红书', '微博', '抖音'] },
    { date: lunar.qixi, title: '七夕节 / 浪漫礼赠节点', dimension: 'domestic_holiday', leadDays: 14, contentTip: '送礼不踩雷清单、情侣约会企划与情感故事种草', recommendedPlatforms: ['小红书', '抖音', '微信公众号'] },
    { date: lunar.midAutumn, title: '中秋节 / 团圆礼盒与赏月', dimension: 'domestic_holiday', leadDays: 14, contentTip: '商务/家庭礼赠指南、城市赏月机位与团圆话题', recommendedPlatforms: ['小红书', '微信公众号', '抖音'] },
    { date: `${year}-10-01`, title: '国庆黄金周内容周期', dimension: 'domestic_holiday', leadDays: 15, contentTip: '长假旅行路线、宅家片单书单与返程实用贴', recommendedPlatforms: ['小红书', '抖音', 'B站'] },
    { date: lunar.doubleNinth, title: '重阳节 / 银发关怀与秋游', dimension: 'domestic_holiday', leadDays: 7, contentTip: '健康好物、父母陪伴指南与登高赏秋攻略', recommendedPlatforms: ['微信公众号', '小红书'] },

    // 2. E-commerce Promos
    { date: `${year}-01-15`, title: '年货节大促高峰', dimension: 'ecommerce_promo', leadDays: 10, contentTip: '性价比年货清单、送长辈礼盒实测与抄作业合集', recommendedPlatforms: ['小红书', '抖音'] },
    { date: `${year}-03-08`, title: '3·8 焕新节 / 她经济大促', dimension: 'ecommerce_promo', leadDays: 10, contentTip: '女性成长故事 + 悦己好物清单，避免刻板说教', recommendedPlatforms: ['小红书', '微信公众号', '抖音'] },
    { date: `${year}-05-20`, title: '520 告白季电商营销', dimension: 'ecommerce_promo', leadDays: 10, contentTip: '高颜值仪式感好物、限时福利与互动抽奖拉新', recommendedPlatforms: ['小红书', '抖音'] },
    { date: `${year}-05-25`, title: '618 预售与种草蓄水期', dimension: 'ecommerce_promo', leadDays: 14, contentTip: '深度横向测评、避坑对比与达人集中种草铺量', recommendedPlatforms: ['小红书', 'B站', '知乎'] },
    { date: `${year}-06-18`, title: '618 年中大促爆发峰值', dimension: 'ecommerce_promo', leadDays: 7, contentTip: '最终底价抄作业、限时凑单攻略与直播间引流', recommendedPlatforms: ['抖音', '小红书', '微博'] },
    { date: `${year}-08-18`, title: '818 消费电子与家装节', dimension: 'ecommerce_promo', leadDays: 7, contentTip: '数码家电换新、开学装备对比与实用补贴攻略', recommendedPlatforms: ['B站', '知乎', '小红书'] },
    { date: `${year}-10-20`, title: '双11 预售开启 / 种草冲刺', dimension: 'ecommerce_promo', leadDays: 14, contentTip: '全网口碑爆品榜单、达人深度评测与券后价测算', recommendedPlatforms: ['小红书', '知乎', 'B站'] },
    { date: `${year}-11-11`, title: '双11 全域大促终极爆发', dimension: 'ecommerce_promo', leadDays: 7, contentTip: '最后 24 小时必买清单、实时库存播报与转化收口', recommendedPlatforms: ['抖音', '小红书', '微信公众号'] },
    { date: `${year}-12-12`, title: '双12 年终返场与清仓', dimension: 'ecommerce_promo', leadDays: 7, contentTip: '冬日刚需补货、年度爱用物清单与年终福利', recommendedPlatforms: ['小红书', '抖音'] },

    // 3. Overseas Holidays & Global Commerce
    { date: `${year}-02-14`, title: "Valentine's Day 情人节", dimension: 'overseas_holiday', leadDays: 14, contentTip: '海外礼赠 Gift Guide、情侣短视频挑战与限时折扣', recommendedPlatforms: ['Instagram', 'TikTok', '小红书'] },
    { date: `${year}-03-17`, title: "St. Patrick's Day 圣帕特里克节", dimension: 'overseas_holiday', leadDays: 7, contentTip: '欧美社区绿色主题视觉、趣味促销与品牌互动', recommendedPlatforms: ['X / Twitter', 'Instagram'] },
    { date: `${year}-04-12`, title: 'Spring & Easter 春季复活节促销', dimension: 'overseas_holiday', leadDays: 14, contentTip: '欧美家庭春季焕新、家居与户外品类推广窗口', recommendedPlatforms: ['YouTube', 'Instagram', 'TikTok'] },
    { date: mothersDay, title: "Mother's Day 母亲节", dimension: 'overseas_holiday', leadDays: 14, contentTip: '海内外通用情感大节点，礼赠清单与真实母爱故事', recommendedPlatforms: ['YouTube', 'Instagram', '小红书'] },
    { date: fathersDay, title: "Father's Day 父亲节", dimension: 'overseas_holiday', leadDays: 14, contentTip: '科技数码、户外露营与实用礼赠类目转化佳', recommendedPlatforms: ['YouTube', 'TikTok', '知乎'] },
    { date: `${year}-07-04`, title: 'US Independence Day 独立日促销', dimension: 'overseas_holiday', leadDays: 10, contentTip: '北美暑期大促与户外烧烤/露营主题内容', recommendedPlatforms: ['X / Twitter', 'Instagram', 'TikTok'] },
    { date: `${year}-07-15`, title: 'Amazon Prime Day 跨境大促', dimension: 'overseas_holiday', leadDays: 14, contentTip: '海外 KOL 测评带货高峰，提前布置 YouTube 折扣链接', recommendedPlatforms: ['YouTube', 'TikTok', 'Reddit'] },
    { date: `${year}-08-15`, title: 'Back to School 海外返校季', dimension: 'overseas_holiday', leadDays: 14, contentTip: '学生党效率工具、桌面搭配与 SaaS 教育优惠推广', recommendedPlatforms: ['YouTube', 'TikTok', 'Instagram'] },
    { date: `${year}-10-31`, title: 'Halloween 万圣节创意营销', dimension: 'overseas_holiday', leadDays: 10, contentTip: '创意变装、主题贴纸与高互动短视频挑战赛', recommendedPlatforms: ['TikTok', 'Instagram', '小红书'] },
    { date: thanksgiving, title: 'Thanksgiving 感恩节与黑五预热', dimension: 'overseas_holiday', leadDays: 10, contentTip: '用户感谢信、早鸟折扣码与黑五预告落地页', recommendedPlatforms: ['X / Twitter', 'YouTube', 'LinkedIn'] },
    { date: blackFridayDate, title: 'Black Friday 黑五出海大促', dimension: 'overseas_holiday', leadDays: 21, contentTip: '全年海外最高转化峰值，需提前 3 周锁定 KOL 排期', recommendedPlatforms: ['YouTube', 'TikTok', 'X / Twitter'] },
    { date: cyberMondayDate, title: 'Cyber Monday 网络星期一', dimension: 'overseas_holiday', leadDays: 7, contentTip: 'SaaS 软件、AI 工具与数码硬件年度最低价冲刺', recommendedPlatforms: ['X / Twitter', 'Product Hunt', 'Reddit'] },
    { date: `${year}-12-25`, title: 'Christmas 圣诞节与圣诞季', dimension: 'overseas_holiday', leadDays: 21, contentTip: 'Holiday Gift Guide、节日开箱与年度回馈活动', recommendedPlatforms: ['YouTube', 'Instagram', '小红书'] },

    // 4. 24 Solar Terms (key seasonal anchors across all 12 months)
    { date: `${year}-01-05`, title: '小寒 · 寒冬暖身与室内好物', dimension: 'solar_term', leadDays: 3, contentTip: '保暖穿搭、热饮食谱与居家取暖美学', recommendedPlatforms: ['小红书', '微信公众号'] },
    { date: `${year}-01-20`, title: '大寒 · 岁末迎新与年度收尾', dimension: 'solar_term', leadDays: 3, contentTip: '冬日仪式感、年前大扫除与收尾清单', recommendedPlatforms: ['小红书', '抖音'] },
    { date: `${year}-02-04`, title: '立春 · 春日焕新第一弹', dimension: 'solar_term', leadDays: 4, contentTip: '咬春美食、春季配色视觉与轻盈焕新企划', recommendedPlatforms: ['小红书', '微信公众号'] },
    { date: `${year}-02-19`, title: '雨水 · 春日护肤与出行防雨', dimension: 'solar_term', leadDays: 3, contentTip: '换季保湿护理、春日居家氛围感内容', recommendedPlatforms: ['小红书'] },
    { date: `${year}-03-05`, title: '惊蛰 · 万物复苏与春日重启', dimension: 'solar_term', leadDays: 3, contentTip: '春日运动打卡、焕新计划与户外徒步', recommendedPlatforms: ['小红书', '抖音'] },
    { date: `${year}-03-20`, title: '春分 · 赏花季与春日摄影', dimension: 'solar_term', leadDays: 4, contentTip: '城市赏花地图、春装 OOTD 与野餐装备', recommendedPlatforms: ['小红书', '抖音'] },
    { date: `${year}-04-20`, title: '谷雨 · 春茶美学与轻养生', dimension: 'solar_term', leadDays: 3, contentTip: '春茶品鉴、慢生活 Vlog 与清新视觉海报', recommendedPlatforms: ['小红书', '微信公众号'] },
    { date: `${year}-05-05`, title: '立夏 · 夏日减脂与清爽焕新', dimension: 'solar_term', leadDays: 5, contentTip: '防晒测评、夏日穿搭与低卡轻食食谱', recommendedPlatforms: ['小红书', '抖音'] },
    { date: `${year}-05-21`, title: '小满 · 刚刚好的生活哲学', dimension: 'solar_term', leadDays: 3, contentTip: '小满胜万全文案共鸣强，适合品牌态度海报', recommendedPlatforms: ['微信公众号', '小红书'] },
    { date: `${year}-06-06`, title: '芒种 · 毕业季与年中冲刺', dimension: 'solar_term', leadDays: 3, contentTip: '耕耘收获情绪、毕业旅行与职场进阶话题', recommendedPlatforms: ['微信公众号', 'B站'] },
    { date: `${year}-06-21`, title: '夏至 · 仲夏夜与消暑攻略', dimension: 'solar_term', leadDays: 3, contentTip: '冰饮特调、夏日纳凉好物与夜游攻略', recommendedPlatforms: ['小红书', '抖音'] },
    { date: `${year}-07-07`, title: '小暑 · 暑期档与避暑指南', dimension: 'solar_term', leadDays: 3, contentTip: '亲子出游、防暑降温神器与暑期成长清单', recommendedPlatforms: ['小红书', '抖音'] },
    { date: `${year}-07-23`, title: '大暑 · 极热消暑与宅家娱乐', dimension: 'solar_term', leadDays: 3, contentTip: '空调房好物、清凉桌面改造与暑期剧单', recommendedPlatforms: ['B站', '小红书'] },
    { date: `${year}-08-07`, title: '立秋 · 秋天第一杯奶茶与早秋穿搭', dimension: 'solar_term', leadDays: 5, contentTip: '极高自然搜索流量，适合饮品联名、早秋种草与互动', recommendedPlatforms: ['小红书', '抖音', '微博'] },
    { date: `${year}-08-23`, title: '处暑 · 暑退秋凉与换季清单', dimension: 'solar_term', leadDays: 3, contentTip: '换季收纳、入秋护肤与城市漫步 Citywalk', recommendedPlatforms: ['小红书'] },
    { date: `${year}-09-07`, title: '白露 · 秋日氛围与暖意好物', dimension: 'solar_term', leadDays: 3, contentTip: '秋日配色视觉、早晚保暖与茶饮养生', recommendedPlatforms: ['小红书', '微信公众号'] },
    { date: `${year}-09-23`, title: '秋分 · 丰收季与赏秋预告', dimension: 'solar_term', leadDays: 3, contentTip: '秋色旅行路线、时令美食与节前预热', recommendedPlatforms: ['小红书', '抖音'] },
    { date: `${year}-10-08`, title: '寒露 · 深秋养生与节后复盘', dimension: 'solar_term', leadDays: 3, contentTip: '暖身好物、节后效率回归与深秋穿搭', recommendedPlatforms: ['小红书', '微信公众号'] },
    { date: `${year}-10-23`, title: '霜降 · 赏枫露营与冬日预备', dimension: 'solar_term', leadDays: 3, contentTip: '红叶打卡攻略、冬季大衣/家电预热测评', recommendedPlatforms: ['小红书', 'B站'] },
    { date: `${year}-11-07`, title: '立冬 · 冬日仪式感与保暖大促', dimension: 'solar_term', leadDays: 4, contentTip: '立冬吃饺子/火锅热点 + 冬季保暖好物收口', recommendedPlatforms: ['小红书', '抖音'] },
    { date: `${year}-11-22`, title: '小雪 · 初雪美学与居家治愈', dimension: 'solar_term', leadDays: 3, contentTip: '雪景视觉、居家香薰暖灯与冬日书单', recommendedPlatforms: ['小红书', '微信公众号'] },
    { date: `${year}-12-07`, title: '大雪 · 滑雪季与年末氛围', dimension: 'solar_term', leadDays: 4, contentTip: '冰雪旅行装备、岁末聚会与暖冬食谱', recommendedPlatforms: ['小红书', '抖音'] },
    { date: `${year}-12-21`, title: '冬至 · 团圆民俗与跨年倒计时', dimension: 'solar_term', leadDays: 5, contentTip: '南北习俗互动（饺子 vs 汤圆）+ 年末温暖故事', recommendedPlatforms: ['微信公众号', '小红书', '微博'] },

    // 5. Tech & Industry Milestones
    { date: `${year}-01-07`, title: 'CES 国际消费电子展', dimension: 'tech_industry', leadDays: 7, contentTip: 'AI 硬件、机器人与前沿新品盘点，科技垂类必追热点', recommendedPlatforms: ['B站', '知乎', 'X / Twitter'] },
    { date: `${year}-03-02`, title: 'MWC 世界移动通信大会', dimension: 'tech_industry', leadDays: 5, contentTip: '旗舰手机、端侧 AI 与通信黑科技深度解读', recommendedPlatforms: ['知乎', 'B站', '微博'] },
    { date: `${year}-03-14`, title: 'AWE 中国家电及消费电子博览会', dimension: 'tech_industry', leadDays: 5, contentTip: '智能家居趋势、新品实探与家装家电避坑', recommendedPlatforms: ['小红书', 'B站', '抖音'] },
    { date: `${year}-06-09`, title: 'Apple WWDC 全球开发者大会', dimension: 'tech_industry', leadDays: 5, contentTip: '系统新特性实测、生态 AI 演进与生产力工具解读', recommendedPlatforms: ['B站', 'YouTube', '知乎'] },
    { date: `${year}-07-04`, title: 'WAIC 世界人工智能大会', dimension: 'tech_industry', leadDays: 7, contentTip: '大模型落地案例、Agent 工作流与产业趋势洞察', recommendedPlatforms: ['微信公众号', '知乎', 'X / Twitter'] },
    { date: `${year}-07-31`, title: 'ChinaJoy 数字娱乐互动展', dimension: 'tech_industry', leadDays: 7, contentTip: '游戏二次元、电竞外设与年轻群体现场 Vlog', recommendedPlatforms: ['B站', '抖音', '小红书'] },
    { date: `${year}-09-10`, title: '秋季旗舰科技发布会窗口', dimension: 'tech_industry', leadDays: 7, contentTip: '发布会熬夜速评、参数对比图与真实上手体验', recommendedPlatforms: ['B站', 'YouTube', '小红书'] },
    { date: `${year}-10-24`, title: '1024 程序员节 / 开发者日', dimension: 'tech_industry', leadDays: 5, contentTip: '极客工具清单、开源项目推荐与科技品牌玩梗互动', recommendedPlatforms: ['知乎', 'GitHub / DEV.to', 'X / Twitter'] },

    // 6. Social & Lifestyle Themes
    { date: `${year}-03-21`, title: '世界睡眠日 · 助眠与健康选题', dimension: 'social_theme', leadDays: 5, contentTip: '改善熬夜习惯、助眠好物实测与职场解压内容', recommendedPlatforms: ['小红书', '微信公众号'] },
    { date: `${year}-04-22`, title: '世界地球日 · 可持续与环保行动', dimension: 'social_theme', leadDays: 5, contentTip: 'ESG 品牌故事、低碳生活小习惯与环保包装展示', recommendedPlatforms: ['微信公众号', 'Instagram', '小红书'] },
    { date: `${year}-04-23`, title: '世界读书日 · 书单与知识干货', dimension: 'social_theme', leadDays: 5, contentTip: '行业必读书单、高效阅读法与笔记工作流分享', recommendedPlatforms: ['小红书', '知乎', '微信公众号'] },
    { date: `${year}-05-25`, title: '525 心理健康日 · 悦己与反内耗', dimension: 'social_theme', leadDays: 5, contentTip: '反焦虑干货、自我关怀清单极易引发深度评论共鸣', recommendedPlatforms: ['小红书', '微信公众号'] },
    { date: `${year}-08-08`, title: '全民健身日 · 居家运动与体态', dimension: 'social_theme', leadDays: 5, contentTip: '跟练计划、运动装备测评与打卡挑战', recommendedPlatforms: ['抖音', '小红书', 'B站'] },
    { date: `${year}-09-10`, title: '教师节 · 感恩与职场导师话题', dimension: 'social_theme', leadDays: 5, contentTip: '知识分享致敬、实用工具福利与温暖故事', recommendedPlatforms: ['微信公众号', '小红书'] },
    { date: `${year}-10-01`, title: '国际咖啡日 · 咖啡与效率美学', dimension: 'social_theme', leadDays: 4, contentTip: '居家手冲攻略、探店地图与办公桌效率搭配', recommendedPlatforms: ['小红书', 'Instagram'] },

    // 7. Business & Operations Cycles
    { date: `${year}-02-24`, title: 'Q1 节后开工与年度效率工具专题', dimension: 'business_cycle', leadDays: 7, contentTip: '职场开工收心模板、AI 提效工作流与目标拆解', recommendedPlatforms: ['微信公众号', '知乎', 'LinkedIn'] },
    { date: `${year}-04-01`, title: 'Q2 季度启航与春季复盘', dimension: 'business_cycle', leadDays: 5, contentTip: 'Q1 数据复盘框架、Q2 增长策略与行业趋势简报', recommendedPlatforms: ['微信公众号', 'LinkedIn'] },
    { date: `${year}-06-30`, title: '年中半年度复盘与下半场规划', dimension: 'business_cycle', leadDays: 7, contentTip: '半年成长复盘模板、行业半年度洞察报告收藏高', recommendedPlatforms: ['微信公众号', '知乎', '小红书'] },
    { date: `${year}-09-01`, title: '开学季 / 金九银十求职专题', dimension: 'business_cycle', leadDays: 10, contentTip: '简历作品集指南、学习效率神器与新生装备榜单', recommendedPlatforms: ['小红书', 'B站', '知乎'] },
    { date: `${year}-10-15`, title: 'Q4 冲刺与双11/黑五全域备战', dimension: 'business_cycle', leadDays: 10, contentTip: '达人池锁定、广告素材测试与大促 SOP 检查表', recommendedPlatforms: ['微信公众号', 'LinkedIn'] },
    { date: `${year}-12-28`, title: '年度盘点 / 年度十大趋势总结', dimension: 'business_cycle', leadDays: 10, contentTip: '年度复盘长文、行业年度 Top10 榜单与新年预测', recommendedPlatforms: ['微信公众号', 'B站', 'YouTube'] },
  ];

  return raw
    .map((item, idx) => ({
      ...item,
      id: `mkt_${year}_${idx + 1}`,
      category: dimLabel[item.dimension],
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

export const DEFAULT_ANOMALY_THRESHOLDS: import('./types').AnomalyThresholdConfig = {
  growthPctThreshold: 50,
  minLikesDelta: 20,
  minCommentsDelta: 10,
  minSharesDelta: 10,
  minViewsDelta: 500,
  breakoutMultiplier: 2.5,
};

export interface MetricDeltaInput {
  logId: string;
  accountId?: string;
  platform: string;
  title: string;
  postUrl: string;
  previous: {
    views: number;
    likes: number;
    comments: number;
    saves: number;
    shares: number;
  };
  current: {
    views: number;
    likes: number;
    comments: number;
    saves: number;
    shares: number;
  };
}

export function detectMetricAnomaliesForPost(
  input: MetricDeltaInput,
  thresholds: import('./types').AnomalyThresholdConfig = DEFAULT_ANOMALY_THRESHOLDS,
  accountAvgEngagement = 0,
  nowIso = new Date().toISOString()
): import('./types').ContentAnomalyAlert[] {
  const alerts: import('./types').ContentAnomalyAlert[] = [];

  const checkSurge = (
    metric: 'views' | 'likes' | 'comments' | 'shares',
    label: string,
    prevVal: number,
    currVal: number,
    minDelta: number
  ) => {
    const delta = currVal - prevVal;
    if (delta < minDelta) return;
    const growthPct =
      prevVal > 0 ? Math.round((delta / prevVal) * 100) : 100;
    const isMajorAbsolute = delta >= minDelta * 4;
    if (growthPct < thresholds.growthPctThreshold && !isMajorAbsolute) return;

    const severity: 'high' | 'medium' =
      growthPct >= thresholds.growthPctThreshold * 2 || delta >= minDelta * 3
        ? 'high'
        : 'medium';

    alerts.push({
      id: `alert_${input.logId}_${metric}_${Date.parse(nowIso) || Date.now()}`,
      logId: input.logId,
      accountId: input.accountId,
      platform: input.platform,
      postTitle: input.title,
      postUrl: input.postUrl,
      metric,
      severity,
      previousValue: prevVal,
      currentValue: currVal,
      delta,
      growthPct,
      summary: `${label}暴涨 +${formatCompactNumber(delta)}（${formatCompactNumber(
        prevVal
      )} → ${formatCompactNumber(currVal)}，增幅 +${growthPct}%）`,
      detectedAt: nowIso,
      acknowledged: false,
    });
  };

  checkSurge('likes', '点赞', input.previous.likes, input.current.likes, thresholds.minLikesDelta);
  checkSurge(
    'comments',
    '评论',
    input.previous.comments,
    input.current.comments,
    thresholds.minCommentsDelta
  );
  checkSurge(
    'shares',
    '转发/分享',
    input.previous.shares,
    input.current.shares,
    thresholds.minSharesDelta
  );
  checkSurge('views', '曝光/阅读', input.previous.views, input.current.views, thresholds.minViewsDelta);

  // High comment-to-like discussion/controversy warning
  if (
    input.current.comments >= 15 &&
    input.current.likes > 0 &&
    input.current.comments >= input.current.likes * 0.5 &&
    input.current.comments > input.previous.comments
  ) {
    const ratioPct = Math.round((input.current.comments / input.current.likes) * 100);
    alerts.push({
      id: `alert_${input.logId}_ratio_${Date.parse(nowIso) || Date.now()}`,
      logId: input.logId,
      accountId: input.accountId,
      platform: input.platform,
      postTitle: input.title,
      postUrl: input.postUrl,
      metric: 'engagement_ratio',
      severity: 'high',
      previousValue: input.previous.comments,
      currentValue: input.current.comments,
      delta: input.current.comments - input.previous.comments,
      growthPct: ratioPct,
      summary: `评论占比异常偏高（评赞比 ${ratioPct}%，评论 ${input.current.comments} 条），建议立即巡检评论区舆情或置顶承接`,
      detectedAt: nowIso,
      acknowledged: false,
    });
  }

  // Breakout outlier relative to account's historical average engagement
  const currEng =
    input.current.likes + input.current.comments + input.current.saves + input.current.shares;
  const prevEng =
    input.previous.likes + input.previous.comments + input.previous.saves + input.previous.shares;
  if (
    accountAvgEngagement >= 10 &&
    currEng >= accountAvgEngagement * thresholds.breakoutMultiplier &&
    currEng >= 30 &&
    currEng > prevEng
  ) {
    const multiple = Number((currEng / accountAvgEngagement).toFixed(1));
    alerts.push({
      id: `alert_${input.logId}_breakout_${Date.parse(nowIso) || Date.now()}`,
      logId: input.logId,
      accountId: input.accountId,
      platform: input.platform,
      postTitle: input.title,
      postUrl: input.postUrl,
      metric: 'breakout',
      severity: 'high',
      previousValue: Math.round(accountAvgEngagement),
      currentValue: currEng,
      delta: currEng - Math.round(accountAvgEngagement),
      growthPct: Math.round(((currEng - accountAvgEngagement) / accountAvgEngagement) * 100),
      summary: `潜力爆款跑赢账号均值 ${multiple} 倍（当前互动 ${formatCompactNumber(
        currEng
      )} vs 均值 ${formatCompactNumber(Math.round(accountAvgEngagement))}）`,
      detectedAt: nowIso,
      acknowledged: false,
    });
  }

  return alerts;
}

