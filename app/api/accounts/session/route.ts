import { NextRequest, NextResponse } from 'next/server';
import {
  getOrCreateSessionId,
  listActiveCredentialAccountIds,
} from '@/lib/account-vault';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { sessionId, isNew } = getOrCreateSessionId(req);
  if (isNew) {
    return NextResponse.json({ activeAccountIds: [] });
  }
  return NextResponse.json({
    activeAccountIds: listActiveCredentialAccountIds(sessionId),
  });
}
