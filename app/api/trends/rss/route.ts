import { NextRequest, NextResponse } from 'next/server';
import { fetchCustomRssFeed } from '@/lib/trends-engine';
import { validatePublicHttpUrl } from '@/lib/security';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      name?: string;
      url?: string;
      region?: 'domestic' | 'overseas';
    };

    const url = typeof body.url === 'string' ? body.url.trim() : '';
    const check = validatePublicHttpUrl(url);
    if (!check.ok || !check.url) {
      return NextResponse.json(
        { error: check.reason || 'RSS 地址不合法' },
        { status: 400 }
      );
    }

    const feed = await fetchCustomRssFeed({
      id: 'preview',
      name: (body.name || check.url.hostname).trim().slice(0, 100),
      url: check.url.toString(),
      region: body.region === 'overseas' ? 'overseas' : 'domestic',
    });

    if (feed.status !== 'ok') {
      return NextResponse.json(
        { error: feed.error || '无法从该链接解析出有效 RSS/Atom 条目' },
        { status: 422 }
      );
    }

    return NextResponse.json({ feed });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '测试 RSS 失败' },
      { status: 500 }
    );
  }
}
