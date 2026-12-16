import { NextRequest, NextResponse } from 'next/server';
import {
  getCredentialFromVault,
  getOrCreateSessionId,
  publishDirectToAccount,
  verifyMutationOrigin,
} from '@/lib/account-vault';
import { runLocalComplianceCheck } from '@/lib/compliance';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!verifyMutationOrigin(req)) {
    return NextResponse.json({ error: '非法请求来源' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as {
      accountId?: string;
      platformKey?: string;
      title?: string;
      content?: string;
      tags?: string[];
      wechatTheme?: 'editorial' | 'cobalt' | 'minimal';
      forcePublish?: boolean;
    };

    const accountId = typeof body.accountId === 'string' ? body.accountId.trim() : '';
    const title = typeof body.title === 'string' ? body.title.trim() : '';
    const content = typeof body.content === 'string' ? body.content.trim() : '';
    const tags = Array.isArray(body.tags)
      ? body.tags.map((t) => String(t).trim()).filter(Boolean)
      : [];

    if (!accountId) {
      return NextResponse.json({ error: '请先选择已登录绑定的目标账号' }, { status: 400 });
    }
    if (!content) {
      return NextResponse.json({ error: '发布正文不能为空' }, { status: 400 });
    }

    // Server-side compliance gate before live publishing
    const compliance = runLocalComplianceCheck({
      platformKey: body.platformKey || 'bluesky',
      title,
      body: content,
      tags,
    });
    if (compliance.riskLevel === 'high' && !body.forcePublish) {
      return NextResponse.json(
        {
          error: '检测到高危违规项，已拦截直发。请先修正违规词，或确认风险后勾选「忽略警告强行发布」。',
          compliance,
          blockedByCompliance: true,
        },
        { status: 422 }
      );
    }

    const { sessionId } = getOrCreateSessionId(req);
    const credential = getCredentialFromVault(sessionId, accountId);
    if (!credential) {
      return NextResponse.json(
        {
          error:
            '该账号的登录发布授权已过期或未在当前会话激活，请前往「矩阵与复盘 → 账号库」重新验证绑定凭证。',
          needsReauth: true,
        },
        { status: 401 }
      );
    }

    const published = await publishDirectToAccount({
      credential,
      title,
      body: content,
      tags,
      wechatTheme: body.wechatTheme,
    });

    return NextResponse.json({
      ...published,
      publishedAt: new Date().toISOString(),
      complianceScore: compliance.score,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '直发失败，请稍后重试' },
      { status: 400 }
    );
  }
}
