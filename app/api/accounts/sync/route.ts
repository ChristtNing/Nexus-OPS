import { NextRequest, NextResponse } from 'next/server';
import {
  getCredentialFromVault,
  getOrCreateSessionId,
  syncManagedAccountLive,
  verifyMutationOrigin,
} from '@/lib/account-vault';
import type { AccountConnectorType } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  if (!verifyMutationOrigin(req)) {
    return NextResponse.json({ error: '非法请求来源' }, { status: 403 });
  }

  try {
    const body = (await req.json()) as {
      accountId?: string;
      connectorType?: AccountConnectorType;
      handle?: string;
      externalId?: string;
      instanceUrl?: string;
    };

    if (!body.connectorType || !body.handle) {
      return NextResponse.json({ error: '缺少账号连接参数' }, { status: 400 });
    }

    const { sessionId } = getOrCreateSessionId(req);
    const credential = body.accountId
      ? getCredentialFromVault(sessionId, body.accountId)
      : undefined;

    const synced = await syncManagedAccountLive({
      connectorType: body.connectorType,
      handle: body.handle,
      externalId: body.externalId,
      instanceUrl: body.instanceUrl,
      credential,
    });

    return NextResponse.json({
      ...synced,
      syncedAt: new Date().toISOString(),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : '后台数据自动获取失败' },
      { status: 400 }
    );
  }
}
