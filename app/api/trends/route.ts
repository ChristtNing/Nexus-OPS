import { NextRequest, NextResponse } from 'next/server';
import { BUILTIN_TREND_PLATFORMS } from '@/lib/catalog';
import { fetchCustomRssFeed, fetchPlatformFeed } from '@/lib/trends-engine';
import type { CustomRssSource } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const rawPlatforms = searchParams.get('platforms');
  const force = searchParams.get('force') === '1';

  const validIds = new Set(BUILTIN_TREND_PLATFORMS.map((p) => p.id));
  const requestedIds = rawPlatforms
    ? rawPlatforms
        .split(',')
        .map((s) => s.trim())
        .filter((id) => validIds.has(id))
    : ['weibo', 'douyin', 'xiaohongshu', 'zhihu', 'bilibili', 'toutiao', 'bluesky', 'hackernews', 'gtrends_us', 'github', 'producthunt', 'huggingface'];

  const uniqueIds = Array.from(new Set(requestedIds)).slice(0, 26);

  const feeds = await Promise.all(
    uniqueIds.map((id) => fetchPlatformFeed(id, force))
  );

  return NextResponse.json({
    fetchedAt: new Date().toISOString(),
    feeds,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      platforms?: string[];
      customSources?: Array<Pick<CustomRssSource, 'id' | 'name' | 'url' | 'region'>>;
      force?: boolean;
    };

    const validIds = new Set(BUILTIN_TREND_PLATFORMS.map((p) => p.id));
    const platformIds = Array.isArray(body.platforms)
      ? Array.from(new Set(body.platforms.filter((id) => typeof id === 'string' && validIds.has(id)))).slice(0, 26)
      : [];

    const customSources = Array.isArray(body.customSources)
      ? body.customSources
          .filter(
            (s) =>
              s &&
              typeof s.id === 'string' &&
              typeof s.name === 'string' &&
              typeof s.url === 'string'
          )
          .slice(0, 12)
      : [];

    const [builtinFeeds, rssFeeds] = await Promise.all([
      Promise.all(platformIds.map((id) => fetchPlatformFeed(id, Boolean(body.force)))),
      Promise.all(
        customSources.map((s) =>
          fetchCustomRssFeed({
            id: s.id.slice(0, 64),
            name: s.name.slice(0, 100),
            url: s.url.slice(0, 1000),
            region: s.region === 'overseas' ? 'overseas' : 'domestic',
          })
        )
      ),
    ]);

    return NextResponse.json({
      fetchedAt: new Date().toISOString(),
      feeds: [...builtinFeeds, ...rssFeeds],
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '拉取热点失败' },
      { status: 400 }
    );
  }
}
