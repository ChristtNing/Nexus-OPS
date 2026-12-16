import { NextRequest, NextResponse } from 'next/server';
import { PUBLISH_PLATFORMS } from '@/lib/catalog';
import { runLocalComplianceCheck } from '@/lib/compliance';
import { formatGeminiUserError, generateGroundedText } from '@/lib/gemini-server';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      platformKey?: string;
      title?: string;
      content?: string;
      tags?: string[];
      deepAudit?: boolean;
    };

    const platformKey = body.platformKey || 'xiaohongshu';
    const title = typeof body.title === 'string' ? body.title : '';
    const content = typeof body.content === 'string' ? body.content : '';
    const tags = Array.isArray(body.tags)
      ? body.tags.map((t) => String(t).trim()).filter(Boolean)
      : [];

    if (!title.trim() && !content.trim()) {
      return NextResponse.json({ error: '请输入待检测的标题或正文内容' }, { status: 400 });
    }

    const report = runLocalComplianceCheck({
      platformKey,
      title,
      body: content,
      tags,
    });

    if (!body.deepAudit) {
      return NextResponse.json(report);
    }

    const platform =
      PUBLISH_PLATFORMS.find((p) => p.key === platformKey) ?? PUBLISH_PLATFORMS[0];
    const localSummary =
      report.findings.length > 0
        ? report.findings
            .map((f) => `- [${f.severity}/${f.categoryLabel}] 命中「${f.matchedText}」：${f.reason}`)
            .join('\n')
        : '规则库未命中明显硬性违规词。';

    const aiRes = await generateGroundedText({
      prompt: `请作为「${platform.label}」平台内容审核与合规风控专家，对以下拟发布内容做深度违规检测与安全改写（严格保留原意与真实事实，绝不编造新数据）：

目标平台：${platform.label}（${platform.hint}）
本地规则初检结果（当前分 ${report.score}/100）：
${localSummary}

拟发布标题：${title.slice(0, 300)}
拟发布正文：
${content.slice(0, 8000)}
拟发布标签：${tags.join(' ')}

请严格输出纯 JSON（不要包裹代码块）：
{
  "review": "简明扼要的平台审核风险判断与修改要点（3-5条）",
  "safeTitle": "替换违规词后的安全标题（遵循平台字数限制）",
  "safeBody": "替换违规词与限流词后的安全正文（保留事实与结构，遵循字数限制）"
}`,
      systemInstruction:
        '你是严格客观的中国《广告法》与海内外社媒社区公约合规审核专家。只输出合法 JSON 对象。',
      useSearch: false,
    });

    let parsed: { review?: string; safeTitle?: string; safeBody?: string } = {};
    try {
      const cleaned = aiRes.text
        .replace(/^```(?:json)?\s*/i, '')
        .replace(/\s*```$/, '')
        .trim();
      parsed = JSON.parse(cleaned) as { review?: string; safeTitle?: string; safeBody?: string };
    } catch {
      parsed = { review: aiRes.text };
    }

    return NextResponse.json({
      ...report,
      aiReview: parsed.review || aiRes.text,
      aiSafeTitle: typeof parsed.safeTitle === 'string' ? parsed.safeTitle : undefined,
      aiSafeBody: typeof parsed.safeBody === 'string' ? parsed.safeBody : undefined,
    });
  } catch (err) {
    const formatted = formatGeminiUserError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status }
    );
  }
}
