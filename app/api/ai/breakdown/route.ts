import { NextRequest, NextResponse } from 'next/server';
import {
  buildPersonaContext,
  formatGeminiUserError,
  generateGroundedText,
} from '@/lib/gemini-server';
import { validatePublicHttpUrl } from '@/lib/security';
import { stripHtmlTags } from '@/lib/ops-logic';

export const dynamic = 'force-dynamic';

async function fetchPublicPageExcerpt(url: string): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    let currentUrl = url;
    for (let hop = 0; hop < 3; hop++) {
      const res = await fetch(currentUrl, {
        signal: controller.signal,
        redirect: 'manual',
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; NexusBot/1.0)',
          Accept: 'text/html,text/plain;q=0.9,*/*;q=0.5',
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location');
        if (!loc) return '';
        const resolved = new URL(loc, currentUrl).toString();
        const check = validatePublicHttpUrl(resolved);
        if (!check.ok || !check.url) return '';
        currentUrl = check.url.toString();
        continue;
      }
      if (!res.ok) return '';
      const html = (await res.text()).slice(0, 120_000);
      const cleaned = html
        .replace(/<script\b[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style\b[\s\S]*?<\/style>/gi, ' ')
        .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, ' ');
      return stripHtmlTags(cleaned).slice(0, 8000);
    }
    return '';
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      content?: string;
      sourceUrl?: string;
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

    const content = typeof body.content === 'string' ? body.content.trim() : '';
    const sourceUrl = typeof body.sourceUrl === 'string' ? body.sourceUrl.trim() : '';

    if (!content && !sourceUrl) {
      return NextResponse.json(
        { error: '请粘贴待拆解的文案正文，或输入一个公开可访问的网页链接' },
        { status: 400 }
      );
    }

    let validatedUrl = '';
    let fetchedExcerpt = '';
    if (sourceUrl) {
      const check = validatePublicHttpUrl(sourceUrl);
      if (!check.ok || !check.url) {
        return NextResponse.json(
          { error: check.reason || '链接格式无效' },
          { status: 400 }
        );
      }
      validatedUrl = check.url.toString();
      if (!content) {
        fetchedExcerpt = await fetchPublicPageExcerpt(validatedUrl);
      }
    }

    const personaCtx = buildPersonaContext(body.persona);
    const prompt = [
      '请作为资深爆款内容拆解专家，严格基于以下真实内容进行结构化拆解（若链接正文无法读取，请明确告知并拒绝脑补正文）：',
      validatedUrl ? `公开参考链接：${validatedUrl}` : '',
      fetchedExcerpt ? `服务端抓取的网页正文摘录：\n${fetchedExcerpt}` : '',
      content ? `用户粘贴的待拆解正文：\n${content.slice(0, 12000)}` : '',
      '\n请用中文按以下 6 个模块输出：',
      '1. **一句话核心概括**',
      '2. **开头钩子拆解**（原文前3句为何能留人）',
      '3. **结构与信息节奏**（逐段还原论证/叙事骨架）',
      '4. **真实传播动因**（情绪、实用价值、信息差或争议点，仅基于原文证据）',
      '5. **可直接套用的结构模板**（用【】标出可替换槽位）',
      '6. **结合当前账号画像可落地的 3 个仿写选题**（给出标题草案与切入角）',
    ]
      .filter(Boolean)
      .join('\n\n');

    const result = await generateGroundedText({
      prompt,
      systemInstruction: `你是爆款内容结构分析师。严格忠于原文内容，绝不捏造原文未出现的观点或互动数据。${personaCtx}`,
      useUrlContext: Boolean(validatedUrl) && !fetchedExcerpt,
      useSearch: false,
    });

    const sources =
      result.sources.length > 0
        ? result.sources
        : validatedUrl
        ? [{ title: validatedUrl, url: validatedUrl }]
        : [];

    return NextResponse.json({
      text: result.text,
      sources,
    });
  } catch (err) {
    const formatted = formatGeminiUserError(err);
    return NextResponse.json(
      { error: formatted.message },
      { status: formatted.status }
    );
  }
}
