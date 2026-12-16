import { NextRequest, NextResponse } from 'next/server';
import { PUBLISH_PLATFORMS } from '@/lib/catalog';
import {
  buildPersonaContext,
  formatGeminiUserError,
  generateGroundedText,
} from '@/lib/gemini-server';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      sourceTitle?: string;
      sourceContent?: string;
      targetPlatformKey?: string;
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

    const sourceContent =
      typeof body.sourceContent === 'string' ? body.sourceContent.trim() : '';
    if (!sourceContent || sourceContent.length > 15000) {
      return NextResponse.json(
        { error: '请先输入要改写的母稿内容（1-15000字）' },
        { status: 400 }
      );
    }

    const platform = PUBLISH_PLATFORMS.find((p) => p.key === body.targetPlatformKey);
    if (!platform) {
      return NextResponse.json({ error: '请选择有效的目标发布平台' }, { status: 400 });
    }

    const personaCtx = buildPersonaContext(body.persona);
    const prompt = `请把下面的母稿严格忠实事实地改写为适配「${platform.label}」平台的发布成品。
平台约束：
- ${platform.titleLimit ? `标题严格 ≤ ${platform.titleLimit} 字` : '标题可选/简短'}
- 正文严格 ≤ ${platform.bodyLimit} 字
- 话题标签最多 ${platform.maxTags} 个
- 平台特征：${platform.hint}

母稿标题：${(body.sourceTitle || '未提供').slice(0, 200)}
母稿正文：
${sourceContent}

请严格按以下 JSON 格式返回（不要包裹 Markdown 代码块，仅输出纯 JSON）：
{"title":"适配后的标题","body":"适配后的正文","tags":["标签1","标签2"]}`;

    const result = await generateGroundedText({
      prompt,
      systemInstruction: `你是跨平台内容改编主编。严格保留母稿事实，不得虚构新增数据或案例，严格遵守字数上限。仅输出合法 JSON 对象。${personaCtx}`,
    });

    let parsed: { title?: string; body?: string; tags?: string[] } = {};
    try {
      const cleaned = result.text
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '')
        .trim();
      parsed = JSON.parse(cleaned) as { title?: string; body?: string; tags?: string[] };
    } catch {
      parsed = {
        title: (body.sourceTitle || '').slice(0, platform.titleLimit || 60),
        body: result.text.slice(0, platform.bodyLimit),
        tags: [],
      };
    }

    return NextResponse.json({
      platformKey: platform.key,
      title: String(parsed.title || '').slice(0, platform.titleLimit || 120),
      body: String(parsed.body || '').slice(0, platform.bodyLimit),
      tags: Array.isArray(parsed.tags)
        ? parsed.tags.map((t) => String(t).replace(/^#/, '').trim()).filter(Boolean).slice(0, platform.maxTags)
        : [],
    });
  } catch (err) {
    const formatted = formatGeminiUserError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status }
    );
  }
}
