import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { GenerateContentResponse } from '@google/genai';
import type { GroundingSource } from './types';
import { sanitizeExternalHref } from './security';
import { searchLiveNetworkTrends } from './trends-engine';

export const ZERO_HALLUCINATION_DIRECTIVE = `你必须严格遵守「真实性、可核验、零幻觉」铁律：
1. 绝对禁止编造不存在的统计数据、粉丝数、爆款案例、论文指标、人物引言或网址链接。
2. 如用户未提供某项事实或数据，明确标注「【待运营补充真实数据】」，不得自行臆测填充。
3. 当启用实时联网搜索或网页读取时，仅陈述有来源支撑的真实信息，并区分「公开事实」与「运营策略建议」。
4. 语言干练专业，避免空洞套话与 AI 腔（禁止“综上所述”“毋庸置疑”“赋能生态”等废话）。`;

export function createGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('服务端未配置有效的 GEMINI_API_KEY，请在 Settings > Secrets 中检查。');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export function extractGroundingSources(
  response: GenerateContentResponse
): GroundingSource[] {
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks;
  if (!Array.isArray(chunks)) return [];
  const seen = new Set<string>();
  const out: GroundingSource[] = [];
  for (const chunk of chunks) {
    const uri = chunk?.web?.uri;
    const safeUrl = sanitizeExternalHref(uri);
    if (!safeUrl || seen.has(safeUrl)) continue;
    seen.add(safeUrl);
    out.push({
      title: (chunk?.web?.title || safeUrl).trim(),
      url: safeUrl,
    });
  }
  return out;
}

export function isQuotaOrRateLimitError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  if (status === 429) return true;
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('"code":429') ||
    msg.includes('quota') ||
    msg.includes('rate-limit') ||
    msg.includes('Rate limit')
  );
}

export function isTransientServerError(err: unknown): boolean {
  const status = (err as { status?: number })?.status;
  if (status === 500 || status === 503 || status === 504) return true;
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return msg.includes('UNAVAILABLE') || msg.includes('overloaded') || msg.includes('503');
}

export function formatGeminiUserError(err: unknown): { message: string; status: number } {
  const raw = err instanceof Error ? err.message : String(err ?? '');
  if (isQuotaOrRateLimitError(err)) {
    return {
      status: 429,
      message:
        '当前 Gemini API 调用配额或频率已达上限。请稍候片刻重试；如需更高并发或 Google Search 原生联网额度，可在 Settings > Secrets 面板切换已开通计费的 API Key。',
    };
  }
  if (
    raw.includes('PERMISSION_DENIED') ||
    raw.includes('API_KEY_INVALID') ||
    raw.includes('未配置有效的 GEMINI_API_KEY')
  ) {
    return {
      status: 403,
      message:
        '当前 Gemini API Key 无效或缺少调用权限，请在 Settings > Secrets 面板中检查并更新配置。',
    };
  }
  if (raw.includes('NOT_FOUND') || raw.includes('"code":404')) {
    return {
      status: 502,
      message: '所请求的模型接口暂不可用，请稍后重试。',
    };
  }
  return {
    status: 500,
    message: raw.startsWith('{') ? 'AI 服务暂时不可用，请稍后重试。' : raw || 'AI 请求失败，请稍后重试。',
  };
}

export function extractSearchQueryFromPrompt(prompt: string): string {
  const quoted = prompt.match(/[「《"“]([^」》"”]{2,48})[」》"”]/);
  if (quoted?.[1]) {
    return quoted[1].trim();
  }
  const cleaned = prompt
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(
      /(请帮我|帮我|请问|请围绕|请基于|真实热点|用实时联网搜索|查一下|搜索一下|结合当前账号画像|结合我的账号画像|整理可验证的|行业情报|并给出|写一篇|生成一份)/g,
      ' '
    )
    .replace(/[，。！？、；：（）()\[\]\n\r]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned.slice(0, 48) || prompt.trim().slice(0, 48);
}

export function buildPersonaContext(persona?: {
  name?: string;
  identity?: string;
  audience?: string;
  style?: string;
  platforms?: string;
  preferences?: string;
  memory?: string;
}): string {
  if (!persona) return '';
  const parts = [
    persona.name ? `当前账号画像：${persona.name}` : '',
    persona.identity ? `【身份定位】\n${persona.identity.slice(0, 1200)}` : '',
    persona.audience ? `【受众画像】\n${persona.audience.slice(0, 1200)}` : '',
    persona.style ? `【语言风格】\n${persona.style.slice(0, 1200)}` : '',
    persona.platforms ? `【矩阵平台】\n${persona.platforms.slice(0, 800)}` : '',
    persona.preferences ? `【创作偏好】\n${persona.preferences.slice(0, 800)}` : '',
    persona.memory ? `【复盘记忆】\n${persona.memory.slice(0, 1200)}` : '',
  ].filter(Boolean);
  if (parts.length === 0) return '';
  return `\n\n以下是运营者当前的真实账号画像档案，请在策略和口吻上与之保持一致：\n${parts.join('\n\n')}`;
}

export interface PreFetchedSource {
  title: string;
  url: string;
  platformName?: string;
  heat?: string;
}

type ContentPayload =
  | string
  | Array<{ role: string; parts: Array<{ text: string }> }>;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function generateCoreWithModelFallback(
  ai: GoogleGenAI,
  params: {
    contents: ContentPayload;
    systemInstruction: string;
    thinkingLevel?: ThinkingLevel;
    tools?: Array<Record<string, unknown>>;
  }
): Promise<GenerateContentResponse> {
  const baseConfig = {
    systemInstruction: params.systemInstruction,
    ...(params.tools && params.tools.length > 0 ? { tools: params.tools } : {}),
  };

  try {
    return await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: params.contents,
      config: {
        ...baseConfig,
        thinkingConfig: {
          thinkingLevel: params.thinkingLevel ?? ThinkingLevel.LOW,
        },
      },
    });
  } catch (err) {
    // If googleSearch tool caused 429, let caller handle live-search fallback immediately
    const hasSearchTool = params.tools?.some((t) => 'googleSearch' in t);
    if (hasSearchTool && isQuotaOrRateLimitError(err)) {
      throw err;
    }

    // Retry transient errors or rate limits with backoff, then fall back to gemini-3.5-flash-lite
    if (isQuotaOrRateLimitError(err) || isTransientServerError(err)) {
      await sleep(800);
      try {
        return await ai.models.generateContent({
          model: 'gemini-3.5-flash-lite',
          contents: params.contents,
          config: baseConfig,
        });
      } catch (fallbackErr) {
        if (isTransientServerError(fallbackErr)) {
          await sleep(1200);
          return await ai.models.generateContent({
            model: 'gemini-3.5-flash-lite',
            contents: params.contents,
            config: baseConfig,
          });
        }
        throw fallbackErr;
      }
    }

    throw err;
  }
}

function appendContextToContents(
  contents: ContentPayload,
  extraContext: string
): ContentPayload {
  if (typeof contents === 'string') {
    return `${contents}\n\n${extraContext}`;
  }
  const cloned = contents.map((c) => ({
    role: c.role,
    parts: c.parts.map((p) => ({ text: p.text })),
  }));
  const lastIdx = cloned.length - 1;
  if (lastIdx >= 0 && cloned[lastIdx].parts.length > 0) {
    cloned[lastIdx].parts[cloned[lastIdx].parts.length - 1].text += `\n\n${extraContext}`;
  }
  return cloned;
}

export async function callGeminiWithResilience(options: {
  contents: ContentPayload;
  systemInstruction: string;
  useSearch?: boolean;
  useUrlContext?: boolean;
  thinkingLevel?: ThinkingLevel;
  searchQueryHint?: string;
  preFetchedSources?: PreFetchedSource[];
}): Promise<{
  text: string;
  sources: GroundingSource[];
  grounded: boolean;
}> {
  const ai = createGeminiClient();
  const fullSystemInstruction = options.systemInstruction.includes(
    ZERO_HALLUCINATION_DIRECTIVE.slice(0, 20)
  )
    ? options.systemInstruction
    : `${ZERO_HALLUCINATION_DIRECTIVE}\n\n${options.systemInstruction}`;

  const tools: Array<Record<string, unknown>> = [];
  if (options.useSearch) tools.push({ googleSearch: {} });
  if (options.useUrlContext) tools.push({ urlContext: {} });

  try {
    const response = await generateCoreWithModelFallback(ai, {
      contents: options.contents,
      systemInstruction: fullSystemInstruction,
      thinkingLevel: options.thinkingLevel,
      tools,
    });

    return {
      text: (response.text ?? '').trim(),
      sources: extractGroundingSources(response),
      grounded: Boolean(options.useSearch),
    };
  } catch (err) {
    // Graceful zero-hallucination fallback when Google Search Grounding hits free-tier 429 quota:
    // fetch real live public news/community results via our server-side search engine & synthesize with verified links.
    if (options.useSearch && isQuotaOrRateLimitError(err)) {
      let realSources: PreFetchedSource[] = (options.preFetchedSources ?? []).filter(
        (s) => Boolean(sanitizeExternalHref(s.url))
      );

      if (realSources.length === 0) {
        const rawPromptText =
          options.searchQueryHint ||
          (typeof options.contents === 'string'
            ? options.contents
            : options.contents[options.contents.length - 1]?.parts?.[0]?.text || '');
        const query = extractSearchQueryFromPrompt(rawPromptText);
        if (query) {
          const live = await searchLiveNetworkTrends(query);
          realSources = live.items
            .filter((it) => Boolean(sanitizeExternalHref(it.url)))
            .slice(0, 10)
            .map((it) => ({
              title: it.title,
              url: it.url,
              platformName: it.platformName,
              heat: it.heat,
            }));
        }
      }

      const uniqueSources: GroundingSource[] = [];
      const seen = new Set<string>();
      for (const s of realSources) {
        const safeUrl = sanitizeExternalHref(s.url);
        if (!safeUrl || seen.has(safeUrl)) continue;
        seen.add(safeUrl);
        uniqueSources.push({
          title: s.platformName ? `[${s.platformName}] ${s.title}` : s.title,
          url: safeUrl,
        });
        if (uniqueSources.length >= 10) break;
      }

      const evidenceBlock =
        uniqueSources.length > 0
          ? `【服务端实时公开检索证据（请仅依据下列真实条目与用户已提供信息作答，严禁编造额外数据或链接）】：\n${uniqueSources
              .map((s, i) => `[${i + 1}] ${s.title} (${s.url})`)
              .join('\n')}`
          : '【联网检索提示】：本次实时资讯检索未命中直接对应的公开新闻条目。请明确告知用户哪些实时事实暂未核验，仅基于用户提供的素材给出可执行的方法论与待核验清单，绝对不得编造新闻或数据。';

      const fallbackContents = appendContextToContents(options.contents, evidenceBlock);
      const fallbackTools = options.useUrlContext ? [{ urlContext: {} }] : [];

      const response = await generateCoreWithModelFallback(ai, {
        contents: fallbackContents,
        systemInstruction: fullSystemInstruction,
        thinkingLevel: options.thinkingLevel,
        tools: fallbackTools,
      });

      return {
        text: (response.text ?? '').trim(),
        sources: uniqueSources,
        grounded: uniqueSources.length > 0,
      };
    }

    throw err;
  }
}

export async function generateGroundedText(options: {
  prompt: string;
  systemInstruction: string;
  useSearch?: boolean;
  useUrlContext?: boolean;
  thinkingLevel?: ThinkingLevel;
  searchQueryHint?: string;
  preFetchedSources?: PreFetchedSource[];
}): Promise<{ text: string; sources: GroundingSource[]; grounded: boolean }> {
  return callGeminiWithResilience({
    contents: options.prompt,
    systemInstruction: options.systemInstruction,
    useSearch: options.useSearch,
    useUrlContext: options.useUrlContext,
    thinkingLevel: options.thinkingLevel,
    searchQueryHint: options.searchQueryHint,
    preFetchedSources: options.preFetchedSources,
  });
}
