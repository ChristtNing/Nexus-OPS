import { NextRequest, NextResponse } from 'next/server';
import { callGeminiWithResilience, formatGeminiUserError } from '@/lib/gemini-server';
import type { KolCreator, PersonaProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: 'parse_brief' | 'match_review' | 'draft_outreach';
      brief?: string;
      creator?: Partial<KolCreator>;
      product?: string;
      offer?: string;
      language?: 'zh' | 'en';
      persona?: Partial<PersonaProfile>;
    };

    const action = body.action;
    if (!action) {
      return NextResponse.json({ error: '缺少 action 参数' }, { status: 400 });
    }

    if (action === 'parse_brief') {
      const brief = (body.brief || '').trim().slice(0, 3000);
      if (!brief) {
        return NextResponse.json({ error: '请先填写项目推广 Brief' }, { status: 400 });
      }
      const prompt = `你是 Nexus 资深国内与海外达人投放策略专家。请把下面的自然语言推广 Brief 拆解为结构化找达人方案。
严格要求：只基于用户提供的信息，不得编造具体达人名字或虚假报价。
如果 Brief 面向中国国内市场/中文受众，优先从国内可达平台中选择 suggestedPlatform（bilibili / zcool / juejin / csdn / gitee）；如面向海外市场则选择 youtube / bluesky / mastodon / devto / github。
必须只返回合法 JSON（不要 Markdown 代码块）：
{
  "suggestedPlatform": "bilibili" | "zcool" | "juejin" | "csdn" | "gitee" | "youtube" | "bluesky" | "mastodon" | "devto" | "github",
  "searchKeywords": ["3到5个精准中文或英文频道检索词"],
  "minFollowers": 1000,
  "maxFollowers": 500000,
  "targetAudience": "一句话概括核心受众",
  "evaluationChecklist": ["3到4条可验证的达人作品核查硬标准"]
}

项目 Brief：
${brief}`;

      const { text } = await callGeminiWithResilience({
        contents: prompt,
        systemInstruction: '你是严谨的 KOL 投放策略师，输出纯 JSON，不编造达人数据。',
        useSearch: false,
      });
      const raw = (text || '').trim().replace(/^```json\s*/i, '').replace(/```$/, '').trim();
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = { rawText: raw };
      }
      return NextResponse.json({ result: parsed });
    }

    if (action === 'match_review') {
      const creator = body.creator;
      const brief = (body.brief || '').trim().slice(0, 3000);
      if (!creator || !brief) {
        return NextResponse.json({ error: '需要同时提供推广 Brief 和达人档案数据' }, { status: 400 });
      }
      const recentList = (creator.recentWorks || [])
        .slice(0, 10)
        .map(
          (w, i) =>
            `${i + 1}. 《${w.title}》 (${w.publishedDate || '日期未知'}) | 播放:${w.views ?? '未知'} | 点赞:${w.likes ?? '未知'} | 链接:${w.url}`
        )
        .join('\n');

      const prompt = `请严格按照 Nexus 达人匹配度复核规范对以下达人做「证据驱动的匹配度复核」。
铁律：
1. 只能引用下面给出的真实简介、真实指标和真实近期作品标题，严禁编造任何未提供的受众年龄、国家分布或邮箱。
2. 缺失的数据必须明确标记为「样本缺失/待补充」。
3. 必须只返回合法 JSON（不要 Markdown 代码块）：
{
  "verdict": "recommended" | "pending" | "excluded",
  "verdictLabel": "推荐合作" | "待补充信息" | "暂不匹配",
  "score": 0到100整数,
  "summary": "120字以内的核心结论，必须引用具体作品标题或真实指标",
  "evidencePoints": ["基于真实作品/数据的证据点"],
  "missingFacts": ["当前缺少但建议合作前核实的事实"],
  "negotiationTip": "结合中位数播放/互动率的议价建议"
}

【推广 Brief】
${brief}

【达人真实档案】
- 平台：${creator.platform || '未知'}
- 昵称/Handle：${creator.nickname || ''} (${creator.handle || ''})
- 简介：${creator.bio || '无公开简介'}
- 粉丝数：${creator.followers ?? '未知'}
- 中位数播放：${creator.medianViews ?? '未知'} | 均播：${creator.avgViews ?? '未知'} | 中位数点赞：${creator.medianLikes ?? '未知'} | 互动率：${creator.engagementRatePct != null ? `${creator.engagementRatePct}%` : '未知'}
- 当前报价：${creator.quoteAmount ? `${creator.quoteAmount} ${creator.currency || 'CNY'}` : '未录入'}

【近期公开作品（最多10条）】
${recentList || '暂无已拉取的近期公开作品'}`;

      const { text } = await callGeminiWithResilience({
        contents: prompt,
        systemInstruction: '你是严格基于证据做 KOL 背调的审核专家，绝不虚构未给出的数据。输出纯 JSON。',
        useSearch: false,
      });
      const raw = (text || '').trim().replace(/^```json\s*/i, '').replace(/```$/, '').trim();
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = {
          verdict: 'pending',
          verdictLabel: '待补充信息',
          score: 60,
          summary: raw.slice(0, 300),
          evidencePoints: [],
          missingFacts: [],
          negotiationTip: '',
        };
      }
      return NextResponse.json({ review: parsed });
    }

    if (action === 'draft_outreach') {
      const creator = body.creator;
      if (!creator) {
        return NextResponse.json({ error: '请先选择要建联的达人' }, { status: 400 });
      }
      const lang = body.language === 'en' ? 'English' : '简体中文';
      const topWork = creator.recentWorks?.[0]?.title || '';
      const prompt = `请为以下真实达人撰写一封高回复率、克制真诚的合作建联邮件（使用 ${lang}）。
铁律：
- 如果提供了近期真实作品标题，自然提及该作品以体现诚意；若未提供，绝不编造作品名称。
- 不要使用夸张营销套话，控制在 160 字/词以内。
- 必须只返回合法 JSON（不要 Markdown 代码块）：
{
  "subject": "邮件标题",
  "body": "邮件正文"
}

达人昵称：${creator.nickname || creator.handle}
平台：${creator.platform}
简介：${creator.bio || '无'}
近期真实作品：${topWork || '未提供（请勿编造具体标题）'}
推广产品/项目：${body.product || body.brief || '品牌内容合作'}
合作权益/预算说明：${body.offer || '商单费用 + 免费体验权益'}
发件人品牌定位：${body.persona?.name || '品牌合作团队'}`;

      const { text } = await callGeminiWithResilience({
        contents: prompt,
        systemInstruction: '你是专业且真诚的品牌媒介经理，绝不编造达人作品。输出纯 JSON。',
        useSearch: false,
      });
      const raw = (text || '').trim().replace(/^```json\s*/i, '').replace(/```$/, '').trim();
      let parsed: { subject?: string; body?: string } = {};
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = { subject: '合作邀约', body: raw };
      }
      return NextResponse.json({
        subject: parsed.subject || '合作邀约',
        body: parsed.body || raw,
      });
    }

    return NextResponse.json({ error: '不支持的操作类型' }, { status: 400 });
  } catch (err) {
    const formatted = formatGeminiUserError(err);
    return NextResponse.json({ error: formatted.message }, { status: formatted.status });
  }
}
