import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildUtmUrl,
  computePerformanceSummary,
  filterTrendsByKeyword,
  formatCompactNumber,
  formatWechatHtml,
  parseRssOrAtomXml,
  validatePublishPayload,
} from './ops-logic';
import { sanitizeExternalHref, validatePublicHttpUrl } from './security';
import type { PerformanceLog, TrendFeedResult } from './types';

test('validatePublicHttpUrl blocks loopback, private IPs, and non-http schemes', () => {
  assert.equal(validatePublicHttpUrl('https://sspai.com/feed').ok, true);
  assert.equal(validatePublicHttpUrl('http://127.0.0.1/admin').ok, false);
  assert.equal(validatePublicHttpUrl('http://localhost:3000/api').ok, false);
  assert.equal(validatePublicHttpUrl('http://169.254.169.254/latest/meta-data/').ok, false);
  assert.equal(validatePublicHttpUrl('http://192.168.1.1/rss').ok, false);
  assert.equal(validatePublicHttpUrl('http://10.0.0.5/feed').ok, false);
  assert.equal(validatePublicHttpUrl('http://[::1]/feed').ok, false);
  assert.equal(validatePublicHttpUrl('javascript:alert(1)').ok, false);
  assert.equal(validatePublicHttpUrl('file:///etc/passwd').ok, false);
  assert.equal(validatePublicHttpUrl('https://user:pass@example.com/feed').ok, false);
});

test('sanitizeExternalHref rejects unsafe schemes', () => {
  assert.equal(sanitizeExternalHref('https://github.com/ZJU-REAL/Easel'), 'https://github.com/ZJU-REAL/Easel');
  assert.equal(sanitizeExternalHref('javascript:alert(1)'), undefined);
  assert.equal(sanitizeExternalHref('data:text/html,<h1>hi</h1>'), undefined);
});

test('parseRssOrAtomXml parses RSS 2.0 with Google Trends approx_traffic and Atom feeds', () => {
  const rss = `<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0" xmlns:ht="https://trends.google.com/trending/rss">
      <channel>
        <item>
          <title><![CDATA[AI Agent Workflow]]></title>
          <link>https://example.com/ai-agent</link>
          <ht:approx_traffic>50,000+</ht:approx_traffic>
          <description>Real &amp; verified news</description>
        </item>
      </channel>
    </rss>`;
  const parsedRss = parseRssOrAtomXml(rss, {
    platformId: 'gtrends_us',
    platformName: 'Google Trends 美国',
    region: 'overseas',
  });
  assert.equal(parsedRss.length, 1);
  assert.equal(parsedRss[0].title, 'AI Agent Workflow');
  assert.equal(parsedRss[0].url, 'https://example.com/ai-agent');
  assert.equal(parsedRss[0].heat, '50,000+ 搜索');
  assert.equal(parsedRss[0].summary, 'Real & verified news');

  const atom = `<feed xmlns="http://www.w3.org/2005/Atom">
    <entry>
      <title>New Open Source Release</title>
      <link rel="alternate" href="https://producthunt.com/posts/easel" />
      <summary>Launch summary</summary>
    </entry>
  </feed>`;
  const parsedAtom = parseRssOrAtomXml(atom, {
    platformId: 'producthunt',
    platformName: 'Product Hunt',
    region: 'overseas',
  });
  assert.equal(parsedAtom.length, 1);
  assert.equal(parsedAtom[0].url, 'https://producthunt.com/posts/easel');
});

test('filterTrendsByKeyword ranks exact title matches and skips error feeds', () => {
  const feeds: TrendFeedResult[] = [
    {
      platformId: 'weibo',
      platformName: '微博热搜',
      region: 'domestic',
      category: 'social',
      status: 'ok',
      fetchedAt: '2026-12-10T00:00:00Z',
      items: [
        {
          id: 'w1',
          platformId: 'weibo',
          platformName: '微博热搜',
          region: 'domestic',
          rank: 5,
          title: '新能源汽车出海新纪录',
          url: 'https://s.weibo.com/weibo?q=ev',
          heat: '120万',
        },
        {
          id: 'w2',
          platformId: 'weibo',
          platformName: '微博热搜',
          region: 'domestic',
          rank: 2,
          title: 'AI Agent 开源运营工具实测',
          url: 'https://s.weibo.com/weibo?q=ai',
          heat: '89万',
        },
      ],
    },
    {
      platformId: 'broken',
      platformName: 'Broken',
      region: 'overseas',
      category: 'tech',
      status: 'error',
      fetchedAt: '2026-12-10T00:00:00Z',
      items: [
        {
          id: 'b1',
          platformId: 'broken',
          platformName: 'Broken',
          region: 'overseas',
          rank: 1,
          title: 'AI should be ignored',
          url: '',
          heat: '',
        },
      ],
    },
  ];
  const hits = filterTrendsByKeyword(feeds, 'AI Agent');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].id, 'w2');

  const boundaryFeeds: TrendFeedResult[] = [
    {
      platformId: 'bbc',
      platformName: 'BBC World',
      region: 'overseas',
      category: 'news',
      status: 'ok',
      fetchedAt: '2026-12-10T00:00:00Z',
      items: [
        {
          id: 'false1',
          platformId: 'bbc',
          platformName: 'BBC World',
          region: 'overseas',
          rank: 1,
          title: 'Founders raise $24.5M as PM chairs cabinet meeting',
          url: 'https://example.com/1',
          heat: '',
        },
        {
          id: 'true1',
          platformId: 'bbc',
          platformName: 'BBC World',
          region: 'overseas',
          rank: 2,
          title: 'AI时代的新媒体运营效率工具发布',
          url: 'https://example.com/2',
          heat: '',
        },
        {
          id: 'true2',
          platformId: 'bbc',
          platformName: 'BBC World',
          region: 'overseas',
          rank: 3,
          title: 'New AI-powered studio launches globally',
          url: 'https://example.com/3',
          heat: '',
        },
      ],
    },
  ];
  const aiHits = filterTrendsByKeyword(boundaryFeeds, 'AI');
  assert.deepEqual(
    aiHits.map((h) => h.id),
    ['true1', 'true2']
  );
});

test('validatePublishPayload enforces real platform character limits', () => {
  const xhsOver = validatePublishPayload(
    'xiaohongshu',
    '这是一个绝对超过二十个字上限的小红书爆款标题测试字符串',
    '真实体验正文内容',
    ['效率工具', '运营']
  );
  assert.equal(xhsOver.titleValid, false);
  assert.equal(xhsOver.ready, false);

  const xOk = validatePublishPayload('twitter-x', '', 'Concise launch post on X.', ['AI', 'Ops']);
  assert.equal(xOk.ready, true);
  assert.equal(xOk.warnings.length, 0);
});

test('computePerformanceSummary computes exact engagement, conversion, and ROI math', () => {
  const logs: PerformanceLog[] = [
    {
      id: '1',
      title: 'Note A',
      platform: '小红书',
      publishedDate: '2026-12-08',
      views: 10000,
      likes: 400,
      comments: 50,
      saves: 200,
      shares: 50,
      conversions: 25,
      spend: 500,
      revenue: 2000,
      postUrl: '',
      createdAt: '',
      updatedAt: '',
    },
    {
      id: '2',
      title: 'Video B',
      platform: '抖音',
      publishedDate: '2026-12-09',
      views: 20000,
      likes: 600,
      comments: 100,
      saves: 100,
      shares: 100,
      conversions: 35,
      spend: 500,
      revenue: 1500,
      postUrl: '',
      createdAt: '',
      updatedAt: '',
    },
  ];
  const summary = computePerformanceSummary(logs);
  assert.equal(summary.totalViews, 30000);
  assert.equal(summary.totalEngagements, 1600);
  assert.equal(summary.engagementRatePct, 5.33);
  assert.equal(summary.conversionRatePct, 0.2);
  assert.equal(summary.roiPct, 250);
  assert.equal(summary.byPlatform.length, 2);
  assert.equal(summary.byPlatform[0].platform, '抖音');
});

test('buildUtmUrl builds valid UTM query string and rejects invalid URLs', () => {
  const res = buildUtmUrl('https://easel.example.com/launch', {
    source: 'xiaohongshu',
    medium: 'social',
    campaign: 'dec_ops',
  });
  assert.equal(res.ok, true);
  assert.match(res.url!, /utm_source=xiaohongshu/);
  assert.match(res.url!, /utm_campaign=dec_ops/);

  const bad = buildUtmUrl('javascript:void(0)', { source: 'x' });
  assert.equal(bad.ok, false);
});

test('formatWechatHtml escapes raw HTML to prevent XSS and formats headings', () => {
  const html = formatWechatHtml('测试 <script>alert(1)</script>', '## 小节标题\n正文 **加粗**', 'cobalt');
  assert.equal(html.includes('<script>'), false);
  assert.equal(html.includes('&lt;script&gt;'), true);
  assert.equal(html.includes('小节标题'), true);
  assert.equal(formatCompactNumber(125000), '13万');
});

test('Gemini error formatting and search query extraction handle 429 cleanly', async () => {
  const { extractSearchQueryFromPrompt, formatGeminiUserError } = await import('./gemini-server');
  assert.equal(
    extractSearchQueryFromPrompt('请基于真实热点「AI Agent 开源工具」，结合账号画像生成选题'),
    'AI Agent 开源工具'
  );
  const formatted = formatGeminiUserError(
    new Error('{"error":{"code":429,"status":"RESOURCE_EXHAUSTED","message":"You exceeded your current quota"}}')
  );
  assert.equal(formatted.status, 429);
  assert.equal(formatted.message.includes('RESOURCE_EXHAUSTED'), false);
  assert.match(formatted.message, /配额/);
});

test('runLocalComplianceCheck flags Ad Law, traffic diversion, and privacy leaks while passing clean copy', async () => {
  const { runLocalComplianceCheck } = await import('./compliance');

  const risky = runLocalComplianceCheck({
    platformKey: 'xiaohongshu',
    title: '全网第一效率神器！100%有效',
    body: '想领取资料请加我微信 vx:ops_helper 或拨打 13812345678。',
    tags: ['效率工具'],
  });
  assert.equal(risky.riskLevel, 'high');
  assert.ok(risky.score < 50);
  const categories = new Set(risky.findings.map((f) => f.category));
  assert.equal(categories.has('ad_law'), true);
  assert.equal(categories.has('exaggeration'), true);
  assert.equal(categories.has('traffic_diversion'), true);
  assert.equal(categories.has('privacy'), true);

  const clean = runLocalComplianceCheck({
    platformKey: 'xiaohongshu',
    title: '一周实测 3 款运营工具的真实对比',
    body: '本文基于我们团队过去 7 天的真实使用记录，整理了热点追踪与复盘流程中的效率变化，欢迎在评论区交流经验。',
    tags: ['运营工具', '真实测评'],
  });
  assert.equal(clean.riskLevel, 'safe');
  assert.equal(clean.score, 100);
  assert.equal(clean.findings.length, 0);
});

test('detectMetricAnomaliesForPost detects surges, high comment-to-like ratios, and breakout outliers', async () => {
  const { DEFAULT_ANOMALY_THRESHOLDS, detectMetricAnomaliesForPost } = await import('./ops-logic');

  // 1. Small normal increment -> zero alerts
  const normal = detectMetricAnomaliesForPost(
    {
      logId: 'p1',
      platform: 'Bluesky',
      title: 'Regular update',
      postUrl: 'https://bsky.app/profile/test/post/1',
      previous: { views: 100, likes: 10, comments: 2, saves: 1, shares: 1 },
      current: { views: 130, likes: 13, comments: 3, saves: 1, shares: 2 },
    },
    DEFAULT_ANOMALY_THRESHOLDS,
    25,
    '2026-12-13T10:00:00Z'
  );
  assert.equal(normal.length, 0);

  // 2. Sudden surge in likes, comments, shares + high comment-to-like ratio + breakout outlier
  const surge = detectMetricAnomaliesForPost(
    {
      logId: 'p2',
      accountId: 'acc_1',
      platform: '小红书',
      title: '开源效率工作流实测',
      postUrl: 'https://www.xiaohongshu.com/explore/demo',
      previous: { views: 1000, likes: 30, comments: 5, saves: 10, shares: 4 },
      current: { views: 5200, likes: 120, comments: 75, saves: 40, shares: 38 },
    },
    DEFAULT_ANOMALY_THRESHOLDS,
    60,
    '2026-12-13T11:00:00Z'
  );
  const metrics = new Set(surge.map((a) => a.metric));
  assert.equal(metrics.has('likes'), true);
  assert.equal(metrics.has('comments'), true);
  assert.equal(metrics.has('shares'), true);
  assert.equal(metrics.has('views'), true);
  assert.equal(metrics.has('engagement_ratio'), true);
  assert.equal(metrics.has('breakout'), true);
});

test('KOL logic computes medians, parses human counts, extracts emails, and deduplicates keys', async () => {
  const {
    computeMedian,
    dedupeKeyForKol,
    extractPublicEmails,
    parseHumanCount,
  } = await import('./kol-logic');

  assert.equal(computeMedian([100, 120, 110, 95, 50000]), 110);
  assert.equal(computeMedian([100, 200, 300, 400]), 250);
  assert.equal(computeMedian([]), null);

  assert.equal(parseHumanCount('21.5M subscribers'), 21_500_000);
  assert.equal(parseHumanCount('12.4万'), 124_000);
  assert.equal(parseHumanCount('8.5K'), 8_500);
  assert.equal(parseHumanCount('not a number'), null);

  assert.deepEqual(
    extractPublicEmails('Business: hello@creator.io, backup@agency.co, ignore@example.com, img@2x.png'),
    ['hello@creator.io', 'backup@agency.co']
  );

  assert.equal(dedupeKeyForKol('youtube', ' @MKBHD '), 'youtube:mkbhd');
});

test('evaluateKolMetrics flags low V/F high-risk, viral outlier caution, and computes CPM/CPE', async () => {
  const { evaluateKolMetrics } = await import('./kol-logic');

  // High-risk low V/F (<2% on >=10k followers)
  const lowVf = evaluateKolMetrics({
    followers: 100_000,
    quoteAmount: 2000,
    recentWorks: [
      { id: '1', title: 'v1', url: '', publishedDate: '2026-12-01', views: 1000, likes: 20 },
      { id: '2', title: 'v2', url: '', publishedDate: '2026-12-02', views: 1200, likes: 25 },
      { id: '3', title: 'v3', url: '', publishedDate: '2026-12-03', views: 900, likes: 18 },
    ],
  });
  assert.equal(lowVf.medianViews, 1000);
  assert.equal(lowVf.viewToFollowerRatioPct, 1);
  assert.equal(lowVf.authenticityLevel, 'high_risk');
  assert.equal(lowVf.estimatedCpm, 2000);
  assert.equal(lowVf.estimatedCpe, 100);

  // Viral outlier skews average vs median -> caution
  const outlier = evaluateKolMetrics({
    followers: 50_000,
    quoteAmount: 1000,
    recentWorks: [
      { id: '1', title: 'v1', url: '', publishedDate: '2026-12-01', views: 5000, likes: 200 },
      { id: '2', title: 'v2', url: '', publishedDate: '2026-12-02', views: 5500, likes: 220 },
      { id: '3', title: 'v3', url: '', publishedDate: '2026-12-03', views: 4800, likes: 190 },
      { id: '4', title: 'v4', url: '', publishedDate: '2026-12-04', views: 5200, likes: 210 },
      { id: '5', title: 'viral', url: '', publishedDate: '2026-12-05', views: 150000, likes: 6000 },
    ],
  });
  assert.equal(outlier.medianViews, 5200);
  assert.equal(outlier.authenticityLevel, 'caution');
  assert.ok(outlier.authenticityNotes.some((n) => n.includes('中位数')));
});

test('renderOutreachTemplate, buildKolCsvExport formula sanitization, and placement ROI math work accurately', async () => {
  const {
    buildKolCsvExport,
    computeKolPlacementSummary,
    renderOutreachTemplate,
  } = await import('./kol-logic');

  const rendered = renderOutreachTemplate(
    {
      subject: '{{product}} × {{nickname}}',
      body: 'Loved {{recent_post}} on {{platform}}. Offer: {{offer}} — {{sender}}',
    },
    {
      nickname: 'MKBHD',
      platform: 'YouTube',
      recentPost: 'Smartphone Awards',
      product: 'Easel Ops',
      offer: '$3000 flat fee',
      sender: 'Ops Team',
    }
  );
  assert.equal(rendered.subject, 'Easel Ops × MKBHD');
  assert.match(rendered.body, /Smartphone Awards/);

  const csv = buildKolCsvExport([
    {
      id: 'k1',
      platform: 'youtube',
      handle: 'badhandle',
      nickname: '=CMD("calc")',
      profileUrl: 'https://youtube.com/@badhandle',
      bio: '',
      region: 'US',
      language: 'en',
      category: '',
      followers: 50000,
      avgViews: 10000,
      medianViews: 8000,
      medianLikes: 400,
      engagementRatePct: 5,
      email: 'hi@creator.io',
      hasDirectContact: true,
      quoteAmount: 1000,
      currency: 'USD',
      campaignTag: '+SUM(A1:A2)',
      stage: 'shortlist',
      notes: 'ok',
      recentWorks: [],
      outreachHistory: [],
      createdAt: '',
      updatedAt: '',
    },
  ]);
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.equal(csv.includes(`"'=CMD(""calc"")"`), true);
  assert.equal(csv.includes(`"'+SUM(A1:A2)"`), true);

  const roi = computeKolPlacementSummary([
    {
      id: 'p1',
      kolName: 'Creator A',
      platform: 'youtube',
      campaignTag: 'Q4',
      title: 'Review 1',
      postUrl: '',
      publishedDate: '2026-12-10',
      fee: 2000,
      currency: 'CNY',
      views: 50000,
      likes: 1800,
      comments: 120,
      shares: 80,
      conversions: 40,
      revenue: 8000,
      updatedAt: '',
    },
  ]);
  assert.equal(roi.blendedCpm, 40);
  assert.equal(roi.blendedCpe, 1);
  assert.equal(roi.roiPct, 300);
});

test('getMarketingHolidays returns 60+ multi-dimensional marketing nodes across all 7 dimensions', async () => {
  const { MARKETING_DIMENSIONS, getMarketingHolidays } = await import('./ops-logic');
  const nodes2026 = getMarketingHolidays(2026);
  assert.ok(nodes2026.length >= 60);

  const coveredDims = new Set(nodes2026.map((n) => n.dimension));
  for (const dim of MARKETING_DIMENSIONS) {
    assert.equal(coveredDims.has(dim.key), true, `Missing dimension: ${dim.key}`);
  }

  // Verify 2026 accurate lunar festival mapping & actionable fields
  const spring2026 = nodes2026.find((n) => n.date === '2026-02-17' && n.title.includes('春节'));
  assert.ok(spring2026);
  assert.ok(spring2026.leadDays > 0);
  assert.ok(spring2026.contentTip.length > 5);
  assert.ok(spring2026.recommendedPlatforms.length > 0);
});

test('KOL_PLATFORMS exposes all 5 domestic live-search platforms and 4 login-gated domestic shortcuts', async () => {
  const { KOL_PLATFORMS } = await import('./kol-logic');
  const domesticLive = KOL_PLATFORMS.filter(
    (p) => p.region === 'domestic' && p.supportsLiveSearch
  ).map((p) => p.key);
  assert.deepEqual(domesticLive, ['bilibili', 'zcool', 'juejin', 'csdn', 'gitee']);

  const domesticGated = KOL_PLATFORMS.filter(
    (p) => p.region === 'domestic' && !p.supportsLiveSearch
  );
  assert.deepEqual(
    domesticGated.map((p) => p.key),
    ['xiaohongshu', 'douyin', 'zhihu', 'weibo']
  );
  for (const p of domesticGated) {
    assert.ok(typeof p.externalSearchUrl === 'function');
    assert.match(p.externalSearchUrl('AI设计'), /^https:\/\//);
    assert.ok((p.limitationReason ?? '').length > 10);
  }
});

test('formatKolActionError translates Failed to fetch, timeout, 429, and 412 into structured cause + solutions', async () => {
  const { formatKolActionError } = await import('./kol-logic');

  const netErr = formatKolActionError(new TypeError('Failed to fetch'), 'discover');
  assert.match(netErr.title, /无法连接到后端服务/);
  assert.match(netErr.cause, /代理\/VPN|冷启动/);
  assert.ok(netErr.solutions.length >= 2);
  assert.equal(netErr.retryable, true);

  const timeoutErr = formatKolActionError(new Error('The operation was aborted due to timeout'), 'ai_brief');
  assert.match(timeoutErr.title, /超时/);
  assert.equal(timeoutErr.retryable, true);

  const quotaErr = formatKolActionError('HTTP 429 quota exceeded', 'ai_review');
  assert.match(quotaErr.title, /配额/);
  assert.ok(quotaErr.solutions.some((s) => s.includes('GEMINI_API_KEY')));

  const antiBotErr = formatKolActionError('B站接口返回 412 风控拦截', 'discover');
  assert.match(antiBotErr.title, /风控/);
  assert.ok(antiBotErr.solutions.length >= 2);
});

test('diagnoseEmptyKolDiscovery distinguishes filter-dropped results from zero-raw-candidate queries', async () => {
  const { diagnoseEmptyKolDiscovery } = await import('./kol-logic');

  const filteredOut = diagnoseEmptyKolDiscovery({
    platformLabel: 'B站',
    query: 'AI工具',
    rawCount: 15,
    filteredByFollowersCount: 10,
    filteredByContactCount: 4,
    dedupedCount: 1,
    minFollowers: 50000,
    hasContactOnly: true,
  });
  assert.equal(filteredOut.canRelaxFilters, true);
  assert.match(filteredOut.title, /15 位候选达人/);
  assert.match(filteredOut.cause, /粉丝区间筛选/);
  assert.match(filteredOut.cause, /仅有公开邮箱/);
  assert.match(filteredOut.cause, /跨轮去重/);

  const zeroRaw = diagnoseEmptyKolDiscovery({
    platformLabel: '站酷 ZCOOL',
    query: 'extremely_obscure_xyz_query_12345',
    rawCount: 0,
    filteredByFollowersCount: 0,
    filteredByContactCount: 0,
    dedupedCount: 0,
  });
  assert.equal(zeroRaw.canRelaxFilters, false);
  assert.match(zeroRaw.title, /暂未搜到/);
  assert.ok(zeroRaw.solutions.length >= 2);
});

test('verifyExportBinaryHeader accepts valid PPTX/MP4 headers and rejects HTML or truncated data', async () => {
  const { verifyExportBinaryHeader } = await import('./export-download');

  // Valid PPTX ZIP header (PK\x03\x04...)
  const validPptx = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(verifyExportBinaryHeader('pptx', validPptx).ok, true);

  // Valid MP4 header (...ftypisom)
  const validMp4 = new Uint8Array([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d]);
  assert.equal(verifyExportBinaryHeader('video', validMp4).ok, true);

  // HTML error page disguised as PPTX or MP4 must be rejected
  const htmlErr = new TextEncoder().encode('<!DOCTYPE html><html>404</html>');
  assert.equal(verifyExportBinaryHeader('pptx', htmlErr).ok, false);
  assert.equal(verifyExportBinaryHeader('video', htmlErr).ok, false);

  // Truncated buffer rejected
  assert.equal(verifyExportBinaryHeader('pptx', new Uint8Array([0x50, 0x4b])).ok, false);
});



