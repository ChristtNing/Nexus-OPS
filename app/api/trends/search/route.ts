import { NextRequest, NextResponse } from 'next/server';
import { BUILTIN_TREND_PLATFORMS } from '@/lib/catalog';
import { filterTrendsByKeyword } from '@/lib/ops-logic';
import { fetchPlatformFeed, searchLiveNetworkTrends } from '@/lib/trends-engine';
import { formatGeminiUserError, generateGroundedText } from '@/lib/gemini-server';
import type { TrendSearchResponse } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      query?: string;
      deepDive?: boolean;
      region?: 'all' | 'domestic' | 'overseas';
    };

    const query = typeof body.query === 'string' ? body.query.trim() : '';
    if (!query || query.length > 120) {
      return NextResponse.json(
        { error: '请输入 1-120 字的搜索关键词' },
        { status: 400 }
      );
    }

    const regionFilter = body.region || 'all';
    const targetPlatforms = BUILTIN_TREND_PLATFORMS.filter((p) =>
      regionFilter === 'all' ? true : p.region === regionFilter
    );

    const [allFeeds, liveSearch] = await Promise.all([
      Promise.all(targetPlatforms.map((p) => fetchPlatformFeed(p.id, false))),
      searchLiveNetworkTrends(query),
    ]);

    const boardMatches = filterTrendsByKeyword(allFeeds, query);
    const liveSearchResults =
      regionFilter === 'all'
        ? liveSearch.items
        : liveSearch.items.filter((i) => i.region === regionFilter);

    const responsePayload: TrendSearchResponse = {
      query,
      searchedAt: new Date().toISOString(),
      boardMatches,
      liveSearchResults,
      sourceSummary: {
        boardsChecked: allFeeds.filter((f) => f.status === 'ok').length,
        boardHits: boardMatches.length,
        liveSearchHits: liveSearchResults.length,
        sourcesUsed: liveSearch.sourcesUsed,
      },
    };

    if (body.deepDive) {
      const combinedEvidence = [...boardMatches.slice(0, 6), ...liveSearchResults.slice(0, 8)];
      const topContext = combinedEvidence
        .map((it) => `- [${it.platformName}] ${it.title} (${it.heat || '实时'}) ${it.url}`)
        .join('\n');

      const aiResult = await generateGroundedText({
        prompt: `请针对关键词「${query}」进行实时热点研判与运营切入分析。\n\n以下是刚刚抓取到的真实实时榜单与新闻检索线索：\n${
          topContext || '（榜单暂无精确字面命中，请通过联网搜索核验最新公开报道）'
        }\n\n请用中文输出：\n1. **当前真实热度与核心事件脉络**（仅陈述检索核验到的公开事实，严禁编造数据）\n2. **海内外平台舆论差异或关注焦点**\n3. **3个可立即落地的差异化运营选题**（标明推荐平台与切入角度）\n4. **风险与核验提醒**`,
        systemInstruction:
          '你是资深全媒体热点情报分析师。只依据实时检索到的公开信息做客观归纳，不臆测未经证实的传言。',
        useSearch: true,
        searchQueryHint: query,
        preFetchedSources: combinedEvidence.map((it) => ({
          title: it.title,
          url: it.url,
          platformName: it.platformName,
          heat: it.heat,
        })),
      });

      responsePayload.aiBrief = {
        text: aiResult.text,
        sources: aiResult.sources,
      };
    }

    return NextResponse.json(responsePayload);
  } catch (err) {
    const formatted = formatGeminiUserError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status }
    );
  }
}
