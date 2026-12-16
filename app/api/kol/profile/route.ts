import { NextRequest, NextResponse } from 'next/server';
import { lookupLiveKolProfile } from '@/lib/kol-engine';
import type { KolPlatform } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      input?: string;
      platformHint?: KolPlatform;
    };

    const input = typeof body.input === 'string' ? body.input.trim().slice(0, 500) : '';
    if (!input) {
      return NextResponse.json({ error: '请输入达人主页链接或账号 Handle' }, { status: 400 });
    }

    const profile = await lookupLiveKolProfile({
      input,
      platformHint: body.platformHint,
    });

    return NextResponse.json({ profile });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '达人主页背调失败，请检查链接或稍后重试' },
      { status: 400 }
    );
  }
}
