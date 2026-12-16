import { NextRequest, NextResponse } from 'next/server';
import { ThinkingLevel } from '@google/genai';
import {
  buildPersonaContext,
  callGeminiWithResilience,
  formatGeminiUserError,
  ZERO_HALLUCINATION_DIRECTIVE,
} from '@/lib/gemini-server';
import { EASEL_SKILLS } from '@/lib/catalog';

export const dynamic = 'force-dynamic';

interface HistoryMsg {
  role: 'user' | 'assistant';
  content: string;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      message?: string;
      history?: HistoryMsg[];
      useSearch?: boolean;
      skillKey?: string;
      persona?: {
        name?: string;
        identity?: string;
        audience?: string;
        style?: string;
        platforms?: string;
        preferences?: string;
        memory?: string;
      };
    };

    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > 12000) {
      return NextResponse.json(
        { error: '请输入有效内容（1-12000字）' },
        { status: 400 }
      );
    }

    const skill = body.skillKey
      ? EASEL_SKILLS.find((s) => s.key === body.skillKey)
      : undefined;

    const enableSearch = Boolean(body.useSearch || skill?.useSearchGrounding);
    const personaText = buildPersonaContext(body.persona);

    const systemInstruction = [
      ZERO_HALLUCINATION_DIRECTIVE,
      '你是 Nexus 全域社媒运营智能体，服务于专业内容与增长运营团队，擅长热点选题、爆款拆解、内容生产、多平台适配、排期与数据复盘。',
      skill ? `当前激活专业技能【${skill.label}】：${skill.systemGuidance}` : '',
      personaText,
    ]
      .filter(Boolean)
      .join('\n\n');

    const safeHistory = Array.isArray(body.history)
      ? body.history
          .filter(
            (m) =>
              m &&
              (m.role === 'user' || m.role === 'assistant') &&
              typeof m.content === 'string' &&
              m.content.trim().length > 0
          )
          .slice(-10)
      : [];

    const contents = [
      ...safeHistory.map((m) => ({
        role: m.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: m.content.slice(0, 6000) }],
      })),
      { role: 'user', parts: [{ text: message }] },
    ];

    const result = await callGeminiWithResilience({
      contents,
      systemInstruction,
      useSearch: enableSearch,
      thinkingLevel: ThinkingLevel.LOW,
      searchQueryHint: message,
    });

    return NextResponse.json({
      text: result.text || '未生成有效内容，请补充上下文后重试。',
      sources: result.sources,
      grounded: result.grounded,
    });
  } catch (err) {
    const formatted = formatGeminiUserError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status }
    );
  }
}
