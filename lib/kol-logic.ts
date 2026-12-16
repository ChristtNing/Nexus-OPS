import type {
  KolCreator,
  KolOutreachTemplate,
  KolPlacement,
  KolPlatform,
  KolRecentWork,
  KolStage,
} from './types';

export interface KolPlatformMeta {
  key: KolPlatform;
  label: string;
  region: 'domestic' | 'overseas';
  supportsLiveSearch: boolean;
  supportsLiveLookup: boolean;
  searchHint?: string;
  externalSearchUrl?: (keyword: string) => string;
  limitationReason?: string;
}

export const KOL_PLATFORMS: KolPlatformMeta[] = [
  // 国内可达直搜平台（已实测公网免登可达）
  {
    key: 'bilibili',
    label: 'B站',
    region: 'domestic',
    supportsLiveSearch: true,
    supportsLiveLookup: true,
    searchHint: '如：AI工具、数码测评、露营、美妆教程',
  },
  {
    key: 'zcool',
    label: '站酷 ZCOOL',
    region: 'domestic',
    supportsLiveSearch: true,
    supportsLiveLookup: true,
    searchHint: '如：AI设计、品牌视觉、包装设计、三维渲染',
  },
  {
    key: 'juejin',
    label: '稀土掘金',
    region: 'domestic',
    supportsLiveSearch: true,
    supportsLiveLookup: true,
    searchHint: '如：AI Agent、前端架构、独立开发、SaaS',
  },
  {
    key: 'csdn',
    label: 'CSDN',
    region: 'domestic',
    supportsLiveSearch: true,
    supportsLiveLookup: true,
    searchHint: '如：大模型、Python自动化、数据分析',
  },
  {
    key: 'gitee',
    label: 'Gitee 码云',
    region: 'domestic',
    supportsLiveSearch: true,
    supportsLiveLookup: true,
    searchHint: '如：ai、llm、lowcode、uniapp',
  },
  // 海外可达直搜平台
  {
    key: 'youtube',
    label: 'YouTube',
    region: 'overseas',
    supportsLiveSearch: true,
    supportsLiveLookup: true,
    searchHint: '如：AI workflow, tech review, indie SaaS',
  },
  {
    key: 'bluesky',
    label: 'Bluesky',
    region: 'overseas',
    supportsLiveSearch: true,
    supportsLiveLookup: true,
    searchHint: '如：ai tools, design systems, founder',
  },
  {
    key: 'mastodon',
    label: 'Mastodon',
    region: 'overseas',
    supportsLiveSearch: true,
    supportsLiveLookup: true,
    searchHint: '如：opensource, ux design, productivity',
  },
  {
    key: 'devto',
    label: 'DEV.to',
    region: 'overseas',
    supportsLiveSearch: true,
    supportsLiveLookup: true,
    searchHint: '如：ai, react, webdev, productivity',
  },
  {
    key: 'github',
    label: 'GitHub',
    region: 'overseas',
    supportsLiveSearch: true,
    supportsLiveLookup: true,
    searchHint: '如：ai agent, nextjs, design',
  },
  // 需登录态平台（支持官网一键直达 + 主页链接背调 + 手动录入）
  {
    key: 'xiaohongshu',
    label: '小红书',
    region: 'domestic',
    supportsLiveSearch: false,
    supportsLiveLookup: true,
    externalSearchUrl: (kw) =>
      `https://www.xiaohongshu.com/search_result?keyword=${encodeURIComponent(kw)}&source=web_search_result_notes`,
    limitationReason: '小红书官方搜索接口强制校验 App/网页登录态与滑动风控，无法免登直搜。',
  },
  {
    key: 'douyin',
    label: '抖音',
    region: 'domestic',
    supportsLiveSearch: false,
    supportsLiveLookup: true,
    externalSearchUrl: (kw) =>
      `https://www.douyin.com/search/${encodeURIComponent(kw)}?type=user`,
    limitationReason: '抖音官方搜索接口启用强制登录与签名验证，无法从服务端免登直搜。',
  },
  {
    key: 'zhihu',
    label: '知乎',
    region: 'domestic',
    supportsLiveSearch: false,
    supportsLiveLookup: true,
    externalSearchUrl: (kw) =>
      `https://www.zhihu.com/search?type=people&q=${encodeURIComponent(kw)}`,
    limitationReason: '知乎搜索接口对非登录云端请求返回反爬人机校验（HTTP 403 / 40352）。',
  },
  {
    key: 'weibo',
    label: '微博',
    region: 'domestic',
    supportsLiveSearch: false,
    supportsLiveLookup: true,
    externalSearchUrl: (kw) =>
      `https://s.weibo.com/user?q=${encodeURIComponent(kw)}`,
    limitationReason: '微博用户搜索接口强制重定向至 SSO 登录页，无法免登直连。',
  },
  {
    key: 'tiktok',
    label: 'TikTok',
    region: 'overseas',
    supportsLiveSearch: false,
    supportsLiveLookup: true,
    externalSearchUrl: (kw) =>
      `https://www.tiktok.com/search/user?q=${encodeURIComponent(kw)}`,
    limitationReason: 'TikTok 搜索接口启用反爬风控，建议使用官网搜索后粘贴主页链接背调。',
  },
  {
    key: 'instagram',
    label: 'Instagram',
    region: 'overseas',
    supportsLiveSearch: false,
    supportsLiveLookup: true,
    externalSearchUrl: (kw) =>
      `https://www.instagram.com/explore/search/keyword/?q=${encodeURIComponent(kw)}`,
    limitationReason: 'Instagram 官方要求登录态才能搜索账号，建议复制主页链接进行背调或手动录入。',
  },
];

export interface KolDiagnosticMessage {
  title: string;
  cause: string;
  solutions: string[];
  retryable: boolean;
}

export function formatKolActionError(
  rawError: unknown,
  context: 'discover' | 'ai_brief' | 'ai_review' | 'ai_outreach' | 'lookup'
): KolDiagnosticMessage {
  const raw =
    rawError instanceof Error
      ? rawError.message
      : typeof rawError === 'string'
        ? rawError
        : '未知错误';
  const lower = raw.toLowerCase();

  const contextNameMap: Record<typeof context, string> = {
    discover: '实时达人搜索',
    ai_brief: 'AI 拆解 Brief',
    ai_review: 'AI 匹配度复核',
    ai_outreach: 'AI 生成建联邮件',
    lookup: '达人主页背调',
  };
  const label = contextNameMap[context];

  if (
    lower.includes('failed to fetch') ||
    lower.includes('load failed') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('err_connection') ||
    lower.includes('fetch failed')
  ) {
    return {
      title: `${label}失败：浏览器无法连接到后端服务`,
      cause:
        '当前浏览器到云端应用接口的请求被中断（常见于：中国公网访问海外托管节点时代理/VPN 瞬断、页面闲置后服务休眠冷启动，或跨境请求耗时偏长导致连接重置）。',
      solutions: [
        '确认当前网络/代理连通稳定后，直接点击「立即重试」（系统已内置自动重连）。',
        context === 'ai_brief'
          ? '若仅需找达人，可跳过 AI 拆解，直接在下方「实时多平台找达人」输入行业关键词检索。'
          : '如目标平台响应较慢，可先切换至 B站、站酷 ZCOOL、稀土掘金或 YouTube 再试。',
        '若持续提示连接中断，刷新浏览器页面确认应用服务已恢复在线。',
      ],
      retryable: true,
    };
  }

  if (lower.includes('abort') || lower.includes('timeout') || lower.includes('504')) {
    return {
      title: `${label}超时：上游接口响应过慢`,
      cause:
        '目标平台或 AI 模型在规定时间内未返回结果（海外服务器回源部分国内站点偶发延迟抖动，或大模型高峰期排队）。',
      solutions: [
        '稍候 3–5 秒点击「立即重试」。',
        '尝试精简关键词（例如用 1–2 个核心行业词）或切换至响应更快的平台（B站 / 站酷 / 稀土掘金 / YouTube）。',
      ],
      retryable: true,
    };
  }

  if (
    lower.includes('429') ||
    lower.includes('配额') ||
    lower.includes('quota') ||
    lower.includes('rate')
  ) {
    return {
      title: `${label}受限：触发调用频率或配额上限`,
      cause: raw,
      solutions: [
        '等待 15–30 秒后重试。',
        '如高频使用 AI 拆解/复核，可在 AI Studio 的 Settings > Secrets 中更换已开通计费的 GEMINI_API_KEY。',
      ],
      retryable: true,
    };
  }

  if (lower.includes('412') || lower.includes('403') || lower.includes('反爬') || lower.includes('风控')) {
    return {
      title: `${label}被目标平台临时风控拦截`,
      cause: raw,
      solutions: [
        '点击「立即重试」刷新会话签名，或更换更常见的行业关键词。',
        '也可直接点击平台官网搜索入口查找达人，再复制主页链接到右侧「达人主页一键背调」解析。',
      ],
      retryable: true,
    };
  }

  return {
    title: `${label}未成功完成`,
    cause: raw || '服务端返回了异常响应。',
    solutions: [
      '检查输入关键词或主页链接格式是否正确后重试。',
      context === 'discover'
        ? '若该平台当前波动，可切换 B站 / 站酷 ZCOOL / 稀土掘金 / YouTube 等其他可达平台。'
        : '如涉及小红书/抖音等闭源主页，可在「达人库」点击手动录入并继续完成报价测算与跟进。',
    ],
    retryable: true,
  };
}

export function diagnoseEmptyKolDiscovery(params: {
  platformLabel: string;
  query: string;
  rawCount: number;
  filteredByFollowersCount: number;
  filteredByContactCount: number;
  dedupedCount: number;
  minFollowers?: number;
  maxFollowers?: number;
  hasContactOnly?: boolean;
}): {
  title: string;
  cause: string;
  solutions: string[];
  canRelaxFilters: boolean;
} {
  if (params.rawCount > 0) {
    const reasons: string[] = [];
    if (params.filteredByFollowersCount > 0) {
      reasons.push(
        `粉丝区间筛选（${params.minFollowers ? `>=${params.minFollowers}` : ''}${params.minFollowers && params.maxFollowers ? ' 且 ' : ''}${params.maxFollowers ? `<=${params.maxFollowers}` : ''}）过滤了 ${params.filteredByFollowersCount} 位（含未公开粉丝数的创作者）`
      );
    }
    if (params.filteredByContactCount > 0) {
      reasons.push(`「仅有公开邮箱」过滤了 ${params.filteredByContactCount} 位未在简介写邮箱的达人`);
    }
    if (params.dedupedCount > 0) {
      reasons.push(`「跨轮去重」跳过了 ${params.dedupedCount} 位已在达人库中的账号`);
    }
    return {
      title: `在 ${params.platformLabel} 已检索到 ${params.rawCount} 位候选达人，但全部被当前筛选条件过滤`,
      cause: reasons.join('；') || '当前过滤条件较严格，暂无同时满足全部条件的账号。',
      solutions: [
        '点击下方「一键放宽筛选并重搜」（清空粉丝区间与仅公开邮箱限制），即可立即查看这批达人。',
        '若需重新查看已入库账号，可取消勾选「排除达人库已有账号」。',
      ],
      canRelaxFilters: true,
    };
  }

  return {
    title: `在 ${params.platformLabel} 暂未搜到与「${params.query}」匹配的公开创作者`,
    cause:
      '该关键词过长、过窄，或该平台创作者简介/标题主要使用另一种语言（例如在 YouTube / GitHub 搜中文词，或在 B站 / 站酷 搜长句）。',
    solutions: [
      '缩短为 1–2 个核心词重试（国内平台建议中文词如「AI设计」「数码测评」，海外平台建议英文词如「AI workflow」）。',
      '切换至其他可达平台（国内：B站 / 站酷 ZCOOL / 稀土掘金 / CSDN / Gitee；海外：YouTube / Bluesky / GitHub）。',
      '若目标达人在小红书/抖音/知乎/微博，可直接点击平台直达搜索后粘贴主页链接到右侧背调。',
    ],
    canRelaxFilters: false,
  };
}

export const KOL_STAGE_LABELS: Record<KolStage, string> = {
  shortlist: '待筛选',
  evaluating: '背调复核中',
  outreached: '已建联',
  negotiating: '议价沟通中',
  contracted: '已签约待发',
  published: '已发布追踪',
  rejected: '暂不匹配',
};

export function createDefaultKolTemplates(): KolOutreachTemplate[] {
  return [
    {
      id: 'tpl_zh_first',
      name: '中文首次合作建联',
      stageLabel: '首次建联',
      language: 'zh',
      subject: '【品牌合作邀约】{{product}} × {{nickname}} 内容共创',
      body:
        'Hi {{nickname}}，\n\n' +
        '关注你在 {{platform}} 的内容很久了，特别喜欢你近期发布的《{{recent_post}}》，风格真实且受众匹配度非常高。\n\n' +
        '我们正在推进 {{product}} 的新一轮推广，想邀请你以真实体验或评测角度进行内容共创。我们准备了 {{offer}}，创作自由度高。\n\n' +
        '如果你近期有排期，方便告知下合作报价单与档期吗？期待回复！\n\n' +
        '{{sender}}',
    },
    {
      id: 'tpl_zh_followup',
      name: '中文二次温和跟进',
      stageLabel: '跟进催复',
      language: 'zh',
      subject: 'Re: {{product}} × {{nickname}} 合作排期确认',
      body:
        'Hi {{nickname}}，\n\n' +
        '前几天有发送关于 {{product}} 的合作邀约，担心消息被淹没再轻轻跟进一下。\n\n' +
        '目前我们本月还有合作名额，支持 {{offer}}，如果近期档期合适，随时回复报价和合作形式即可，谢谢！\n\n' +
        '{{sender}}',
    },
    {
      id: 'tpl_en_first',
      name: 'Overseas YouTube/IG First Outreach',
      stageLabel: 'First Outreach',
      language: 'en',
      subject: 'Partnership Inquiry: {{product}} × {{nickname}}',
      body:
        'Hi {{nickname}},\n\n' +
        'I really enjoyed your recent piece "{{recent_post}}" on {{platform}}—your breakdown style aligns closely with the audience we serve.\n\n' +
        'We are launching a creator campaign for {{product}} and would love to explore a dedicated integration or review. We can offer {{offer}} with full creative control.\n\n' +
        'Could you share your current rate card and availability for the next 2–3 weeks?\n\n' +
        'Best regards,\n{{sender}}',
    },
    {
      id: 'tpl_en_followup',
      name: 'Overseas Polite Follow-up',
      stageLabel: 'Follow-up',
      language: 'en',
      subject: 'Quick follow-up: {{product}} × {{nickname}}',
      body:
        'Hi {{nickname}},\n\n' +
        'Just floating my previous note about collaborating on {{product}} back to the top of your inbox.\n\n' +
        'We still have open spots this month ({{offer}}). Let me know if you are open to a quick discussion or have a media kit to share.\n\n' +
        'Best,\n{{sender}}',
    },
  ];
}

export function normalizeKolHandle(handle: string): string {
  return handle.trim().replace(/^@+/, '').toLowerCase();
}

export function dedupeKeyForKol(platform: KolPlatform, handle: string): string {
  return `${platform}:${normalizeKolHandle(handle)}`;
}

export function computeMedian(values: number[]): number | null {
  const clean = values.filter((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0);
  if (clean.length === 0) return null;
  const sorted = [...clean].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return Math.round(sorted[mid]);
  return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

export function parseHumanCount(raw: string): number | null {
  if (!raw) return null;
  const text = raw.replace(/,/g, '').trim();
  const match = text.match(/(\d+(?:\.\d+)?)\s*(k|m|b|w|万|亿)?/i);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isFinite(num)) return null;
  const unit = (match[2] || '').toLowerCase();
  if (unit === 'k') return Math.round(num * 1_000);
  if (unit === 'm') return Math.round(num * 1_000_000);
  if (unit === 'b') return Math.round(num * 1_000_000_000);
  if (unit === 'w' || unit === '万') return Math.round(num * 10_000);
  if (unit === '亿') return Math.round(num * 100_000_000);
  return Math.round(num);
}

export function extractPublicEmails(text: string): string[] {
  if (!text) return [];
  const matches = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || [];
  const filtered = matches
    .map((m) => m.trim().toLowerCase())
    .filter(
      (email) =>
        !email.endsWith('.png') &&
        !email.endsWith('.jpg') &&
        !email.endsWith('.webp') &&
        !email.includes('example.com') &&
        !email.includes('sentry.io')
    );
  return Array.from(new Set(filtered)).slice(0, 3);
}

export interface KolEvaluationResult {
  sampleSize: number;
  medianViews: number | null;
  avgViews: number | null;
  medianLikes: number | null;
  engagementRatePct: number | null;
  viewToFollowerRatioPct: number | null;
  estimatedCpm: number | null;
  estimatedCpe: number | null;
  authenticityLevel: 'healthy' | 'caution' | 'high_risk' | 'insufficient_data';
  authenticityNotes: string[];
}

export function evaluateKolMetrics(input: {
  followers: number | null;
  recentWorks: KolRecentWork[];
  quoteAmount?: number;
  fallbackMedianViews?: number | null;
  fallbackMedianLikes?: number | null;
}): KolEvaluationResult {
  const sample = input.recentWorks.slice(0, 10);
  const viewSamples = sample
    .map((w) => w.views)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0);
  const likeSamples = sample
    .map((w) => w.likes)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0);

  const medianViews =
    computeMedian(viewSamples) ??
    (typeof input.fallbackMedianViews === 'number' ? input.fallbackMedianViews : null);
  const avgViews =
    viewSamples.length > 0
      ? Math.round(viewSamples.reduce((a, b) => a + b, 0) / viewSamples.length)
      : medianViews;
  const medianLikes =
    computeMedian(likeSamples) ??
    (typeof input.fallbackMedianLikes === 'number' ? input.fallbackMedianLikes : null);

  let engagementRatePct: number | null = null;
  if (medianViews && medianViews > 0 && medianLikes != null) {
    engagementRatePct = Number(((medianLikes / medianViews) * 100).toFixed(2));
  } else if (input.followers && input.followers > 0 && medianLikes != null) {
    engagementRatePct = Number(((medianLikes / input.followers) * 100).toFixed(2));
  }

  const viewToFollowerRatioPct =
    input.followers && input.followers > 0 && medianViews != null
      ? Number(((medianViews / input.followers) * 100).toFixed(2))
      : null;

  const quote = Math.max(0, Number(input.quoteAmount) || 0);
  const estimatedCpm =
    quote > 0 && medianViews && medianViews > 0
      ? Number(((quote / medianViews) * 1000).toFixed(2))
      : null;
  const estimatedCpe =
    quote > 0 && medianLikes && medianLikes > 0
      ? Number((quote / medianLikes).toFixed(2))
      : null;

  const notes: string[] = [];
  let authenticityLevel: KolEvaluationResult['authenticityLevel'] = 'insufficient_data';

  if (input.followers == null && viewSamples.length === 0 && likeSamples.length === 0) {
    notes.push('当前缺少公开粉丝数与近期作品样本，暂不做真粉质量判断，请先背调或补充数据。');
  } else {
    authenticityLevel = 'healthy';
    if (viewToFollowerRatioPct != null && input.followers && input.followers >= 10000) {
      if (viewToFollowerRatioPct < 2) {
        authenticityLevel = 'high_risk';
        notes.push(
          `播粉比仅 ${viewToFollowerRatioPct}%（中位数播放显著低于粉丝基数），存在较高沉睡粉或刷粉风险，建议谨慎议价。`
        );
      } else if (viewToFollowerRatioPct < 6) {
        authenticityLevel = 'caution';
        notes.push(
          `播粉比为 ${viewToFollowerRatioPct}%，自然分发偏弱，建议按实际中位数播放（而非粉丝数）核价。`
        );
      } else {
        notes.push(`播粉比 ${viewToFollowerRatioPct}%，近期内容自然分发健康。`);
      }
    }

    if (medianViews && medianViews >= 1000 && medianLikes != null) {
      const likeRate = Number(((medianLikes / medianViews) * 100).toFixed(2));
      if (likeRate < 0.4) {
        if (authenticityLevel !== 'high_risk') authenticityLevel = 'caution';
        notes.push(`赞播比偏低（${likeRate}%），需核查视频完播质量或是否存在异常流量灌水。`);
      } else if (likeRate >= 2.5) {
        notes.push(`赞播比达 ${likeRate}%，粉丝粘性与互动反馈较强。`);
      }
    }

    if (avgViews && medianViews && medianViews > 0 && avgViews / medianViews >= 2.5) {
      if (authenticityLevel === 'healthy') authenticityLevel = 'caution';
      notes.push(
        `均播（${avgViews}）显著高于中位数播放（${medianViews}），说明受单条爆款拉高，核价应以中位数为准。`
      );
    }

    if (notes.length === 0) {
      notes.push('已基于当前公开样本完成基础核验，建议结合近期作品内容与 Brief 做人工复核。');
    }
  }

  return {
    sampleSize: sample.length,
    medianViews,
    avgViews,
    medianLikes,
    engagementRatePct,
    viewToFollowerRatioPct,
    estimatedCpm,
    estimatedCpe,
    authenticityLevel,
    authenticityNotes: notes,
  };
}

export function renderOutreachTemplate(
  template: { subject: string; body: string },
  vars: {
    nickname: string;
    platform: string;
    recentPost: string;
    product: string;
    offer: string;
    sender: string;
  }
): { subject: string; body: string } {
  const replaceAll = (text: string) =>
    text
      .replace(/\{\{\s*nickname\s*\}\}/g, vars.nickname || 'Creator')
      .replace(/\{\{\s*platform\s*\}\}/g, vars.platform || '')
      .replace(/\{\{\s*recent_post\s*\}\}/g, vars.recentPost || '最新作品')
      .replace(/\{\{\s*product\s*\}\}/g, vars.product || '我们的产品')
      .replace(/\{\{\s*offer\s*\}\}/g, vars.offer || '商单费用/产品置换')
      .replace(/\{\{\s*sender\s*\}\}/g, vars.sender || '品牌合作团队');

  return {
    subject: replaceAll(template.subject),
    body: replaceAll(template.body),
  };
}

function escapeCsvCell(val: string | number | null | undefined): string {
  const raw = val == null ? '' : String(val);
  // Prevent CSV formula injection in Excel / Feishu Bitable / Google Sheets
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildKolCsvExport(creators: KolCreator[]): string {
  const headers = [
    '平台',
    '达人昵称',
    '账号Handle',
    '主页链接',
    '粉丝数',
    '中位数播放',
    '中位数点赞',
    '互动率(%)',
    '联系邮箱',
    '报价',
    '币种',
    '合作阶段',
    '匹配结论',
    '项目标签',
    '备注',
  ];
  const rows = creators.map((c) => [
    c.platform,
    c.nickname,
    c.handle,
    c.profileUrl,
    c.followers ?? '',
    c.medianViews ?? '',
    c.medianLikes ?? '',
    c.engagementRatePct ?? '',
    c.email,
    c.quoteAmount || '',
    c.currency,
    KOL_STAGE_LABELS[c.stage] || c.stage,
    c.matchVerdict || '',
    c.campaignTag,
    c.notes,
  ]);
  const lines = [headers, ...rows].map((r) => r.map(escapeCsvCell).join(','));
  return '\uFEFF' + lines.join('\r\n');
}

export function computeKolPlacementSummary(placements: KolPlacement[]) {
  const totalFee = placements.reduce((s, p) => s + (p.fee || 0), 0);
  const totalViews = placements.reduce((s, p) => s + (p.views || 0), 0);
  const totalEngagements = placements.reduce(
    (s, p) => s + (p.likes || 0) + (p.comments || 0) + (p.shares || 0),
    0
  );
  const totalConversions = placements.reduce((s, p) => s + (p.conversions || 0), 0);
  const totalRevenue = placements.reduce((s, p) => s + (p.revenue || 0), 0);
  const blendedCpm =
    totalViews > 0 ? Number(((totalFee / totalViews) * 1000).toFixed(2)) : 0;
  const blendedCpe =
    totalEngagements > 0 ? Number((totalFee / totalEngagements).toFixed(2)) : 0;
  const roiPct =
    totalFee > 0 ? Number((((totalRevenue - totalFee) / totalFee) * 100).toFixed(1)) : null;

  return {
    count: placements.length,
    totalFee,
    totalViews,
    totalEngagements,
    totalConversions,
    totalRevenue,
    blendedCpm,
    blendedCpe,
    roiPct,
  };
}
