import { NextRequest, NextResponse } from 'next/server';
import { discoverLiveKols } from '@/lib/kol-engine';
import type { KolPlatform } from '@/lib/types';

export const dynamic = 'force-dynamic';

const VALID_SEARCH_PLATFORMS = new Set<KolPlatform>([
  // 国内可达直搜平台
  'bilibili',
  'zcool',
  'juejin',
  'csdn',
  'gitee',
  // 海外可达直搜平台
  'youtube',
  'bluesky',
  'mastodon',
  'devto',
  'github',
]);

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      platform?: KolPlatform;
      query?: string;
      minFollowers?: number;
      maxFollowers?: number;
      hasContactOnly?: boolean;
      excludeKeys?: string[];
    };

    const platform = body.platform || 'bilibili';
    if (!VALID_SEARCH_PLATFORMS.has(platform)) {
      return NextResponse.json(
        {
          error:
            '该平台官方搜索接口强制校验登录态与反爬风控，不支持服务端免登直搜。请切换国内可达平台（B站、站酷 ZCOOL、稀土掘金、CSDN、Gitee）或海外平台（YouTube、Bluesky、Mastodon、DEV.to、GitHub），或先在官网搜索后粘贴主页链接到右侧一键背调。',
        },
        { status: 400 }
      );
    }

    const query = typeof body.query === 'string' ? body.query.trim().slice(0, 120) : '';
    if (!query) {
      return NextResponse.json({ error: '请输入要搜索的达人关键词或行业主题' }, { status: 400 });
    }

    const result = await discoverLiveKols({
      platform,
      query,
      minFollowers: typeof body.minFollowers === 'number' ? body.minFollowers : undefined,
      maxFollowers: typeof body.maxFollowers === 'number' ? body.maxFollowers : undefined,
      hasContactOnly: Boolean(body.hasContactOnly),
      excludeKeys: Array.isArray(body.excludeKeys) ? body.excludeKeys.slice(0, 300) : [],
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '达人检索失败，请稍后重试' },
      { status: 500 }
    );
  }
}
