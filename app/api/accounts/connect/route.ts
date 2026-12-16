import { NextRequest, NextResponse } from 'next/server';
import {
  attachSessionCookie,
  deleteCredentialFromVault,
  getOrCreateSessionId,
  saveCredentialToVault,
  verifyAndBindAccount,
  verifyMutationOrigin,
} from '@/lib/account-vault';
import type { AccountConnectorType } from '@/lib/types';

export const dynamic = 'force-dynamic';

const ALLOWED_CONNECTORS: AccountConnectorType[] = [
  'bluesky',
  'mastodon',
  'devto',
  'wechat_oa',
  'bilibili_public',
  'webhook',
];

export async function POST(req: NextRequest) {
  if (!verifyMutationOrigin(req)) {
    return NextResponse.json({ error: '非法请求来源' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as {
      accountId?: string;
      connectorType?: AccountConnectorType;
      handle?: string;
      secretToken?: string;
      secondarySecret?: string;
      instanceUrl?: string;
    };

    const connectorType = body.connectorType;
    if (!connectorType || !ALLOWED_CONNECTORS.includes(connectorType)) {
      return NextResponse.json({ error: '请选择有效的平台连接方式' }, { status: 400 });
    }

    const handle = typeof body.handle === 'string' ? body.handle.trim() : '';
    if (!handle && connectorType !== 'devto' && connectorType !== 'webhook') {
      return NextResponse.json({ error: '请填写账号 Handle、UID 或 AppID' }, { status: 400 });
    }

    const verified = await verifyAndBindAccount({
      connectorType,
      handle,
      secretToken: typeof body.secretToken === 'string' ? body.secretToken : undefined,
      secondarySecret: typeof body.secondarySecret === 'string' ? body.secondarySecret : undefined,
      instanceUrl: typeof body.instanceUrl === 'string' ? body.instanceUrl : undefined,
    });

    const { sessionId } = getOrCreateSessionId(req);
    const accountId =
      typeof body.accountId === 'string' && /^[a-zA-Z0-9_-]{3,80}$/.test(body.accountId)
        ? body.accountId
        : `acc_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

    if (verified.canDirectPublish || verified.secretToStore) {
      saveCredentialToVault(sessionId, {
        accountId,
        connectorType,
        handle: verified.handle,
        externalId: verified.externalId,
        instanceUrl: verified.instanceUrl,
        secretToken: verified.secretToStore,
        secondarySecret: verified.secondaryToStore,
        verifiedAt: new Date().toISOString(),
      });
    }

    const res = NextResponse.json({
      accountId,
      connectorType,
      handle: verified.handle,
      externalId: verified.externalId,
      profileUrl: verified.profileUrl,
      instanceUrl: verified.instanceUrl,
      followers: verified.followers,
      postsCount: verified.postsCount,
      canDirectPublish: verified.canDirectPublish,
      canAutoSync: verified.canAutoSync,
      credentialActive: Boolean(verified.canDirectPublish || verified.secretToStore),
      posts: verified.posts,
      syncedAt: new Date().toISOString(),
    });
    attachSessionCookie(res, sessionId);
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '账号登录验证失败，请核对填写信息' },
      { status: 400 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  if (!verifyMutationOrigin(req)) {
    return NextResponse.json({ error: '非法请求来源' }, { status: 403 });
  }
  try {
    const body = (await req.json()) as { accountId?: string };
    const { sessionId } = getOrCreateSessionId(req);
    if (body.accountId) {
      deleteCredentialFromVault(sessionId, body.accountId);
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: '解除授权失败' }, { status: 400 });
  }
}
