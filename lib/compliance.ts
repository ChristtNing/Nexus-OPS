import type { ComplianceFinding, ComplianceReport } from './types';
import { validatePublishPayload } from './ops-logic';

interface RuleSpec {
  category: ComplianceFinding['category'];
  categoryLabel: string;
  severity: ComplianceFinding['severity'];
  pattern: RegExp;
  reason: string;
  suggestion: string;
  platforms?: string[]; // If set, applies primarily to these platforms
}

const COMPLIANCE_RULES: RuleSpec[] = [
  // 1. 《广告法》极限词 / 绝对化用语
  {
    category: 'ad_law',
    categoryLabel: '广告法极限词',
    severity: 'high',
    pattern:
      /(全网第一|世界第一|全国第一|行业第一|销量第一|销量冠军|国家级|世界级|顶级|最先进|最优秀|最佳|唯一|首选|极品|绝对有效|永久有效|万能|史上最|全网最低价|史无前例|独一无二)/g,
    reason: '包含《广告法》明确限制的绝对化/最高级宣传用语，极易触发平台机审限流或下架。',
    suggestion: '改为客观事实描述或限定条件表达（如“在我们实测的 5 款工具中表现突出”）。',
  },
  // 2. 医疗 / 功效 / 金融收益夸大承诺
  {
    category: 'exaggeration',
    categoryLabel: '夸大功效或收益承诺',
    severity: 'high',
    pattern:
      /(稳赚不赔|保本保息|日入过万|月入十万|躺赚|暴富|必涨|包过|100%有效|三天瘦|七天美白|根治|包治百病|药到病除|抗癌防癌|零风险高回报)/g,
    reason: '涉及无实证的收益保证或医疗功效承诺，在小红书、抖音、视频号、公众号均属高危违规项。',
    suggestion: '删除绝对承诺词，仅陈述有据可查的真实体验、样本条件与风险提示。',
  },
  // 3. 站外导流 / 私域引流高危词
  {
    category: 'traffic_diversion',
    categoryLabel: '站外导流敏感词',
    severity: 'high',
    pattern:
      /(加我微信|加微|加v|加V|vx[:：\s]*[a-zA-Z0-9_-]{3,}|薇信|威信|扫码加群|私信领资料|评论区扣1领|点击左下角加群|主页联系微信|去淘宝搜|去拼多多买)/gi,
    reason: '小红书、抖音、B站、知乎等平台对站外引流和变体微信词实施强风控，容易触发限流或禁言。',
    suggestion: '改为合规的站内互动方式（如“欢迎在评论区交流经验”或使用平台官方组件）。',
    platforms: ['xiaohongshu', 'douyin', 'kuaishou', 'weixin-channels', 'bilibili', 'zhihu', 'toutiao'],
  },
  // 4. 诱导互动 / 标题党限流词
  {
    category: 'bait',
    categoryLabel: '诱导互动/标题党风险',
    severity: 'medium',
    pattern:
      /(不转不是中国人|不看后悔一辈子|速看马上删|再不看就晚了|震惊全网|转发抽奖|点赞收藏必中|评论区抽|求三连抽)/g,
    reason: '属于平台反低质/反诱导互动规则重点打击的夸张表述，会降低自然推荐权重。',
    suggestion: '用具体信息价值替代情绪胁迫，客观说明文章解决什么具体问题。',
  },
  // 5. 隐私与联系方式泄露
  {
    category: 'privacy',
    categoryLabel: '疑似明文隐私信息',
    severity: 'medium',
    pattern: /(?<!\d)(1[3-9]\d{9})(?!\d)/g,
    reason: '正文或标题中包含疑似 11 位中国大陆手机号，公开平台发布可能导致隐私泄露或被判定违规导流。',
    suggestion: '如非官方客服公开号码，请删除或打码处理。',
  },
  // 6. 海外平台常见垃圾营销特征
  {
    category: 'bait',
    categoryLabel: '海外社媒反垃圾提醒',
    severity: 'medium',
    pattern: /(DM me for|guaranteed profit|100% free money|click bio link now|follow for follow|f4f)/gi,
    reason: '在 X / Bluesky / LinkedIn / Mastodon 等海外社区易被反垃圾算法降权或折叠。',
    suggestion: '以专业洞察和真实案例自然收尾，避免群发营销话术。',
    platforms: ['twitter-x', 'linkedin', 'instagram', 'youtube', 'bluesky', 'mastodon', 'devto'],
  },
];

export function runLocalComplianceCheck(params: {
  platformKey: string;
  title: string;
  body: string;
  tags: string[];
}): ComplianceReport {
  const findings: ComplianceFinding[] = [];
  const seen = new Set<string>();

  const targets: Array<{ location: 'title' | 'body' | 'tags'; text: string }> = [
    { location: 'title', text: params.title || '' },
    { location: 'body', text: params.body || '' },
    { location: 'tags', text: (params.tags || []).join(' ') },
  ];

  for (const rule of COMPLIANCE_RULES) {
    if (rule.platforms && !rule.platforms.includes(params.platformKey)) {
      continue;
    }
    for (const target of targets) {
      if (!target.text.trim()) continue;
      const re = new RegExp(rule.pattern.source, rule.pattern.flags);
      let m: RegExpExecArray | null;
      while ((m = re.exec(target.text)) !== null) {
        const matchedText = m[0].trim();
        const dedupeKey = `${rule.category}:${target.location}:${matchedText.toLowerCase()}`;
        if (seen.has(dedupeKey)) continue;
        seen.add(dedupeKey);
        findings.push({
          id: `cmp_${findings.length + 1}_${rule.category}`,
          category: rule.category,
          categoryLabel: rule.categoryLabel,
          severity: rule.severity,
          matchedText,
          location: target.location,
          reason: rule.reason,
          suggestion: rule.suggestion,
        });
        if (findings.length >= 30) break;
      }
    }
  }

  // Also include hard platform length/structure constraints
  const payloadCheck = validatePublishPayload(
    params.platformKey,
    params.title,
    params.body,
    params.tags
  );
  for (const warning of payloadCheck.warnings) {
    findings.push({
      id: `cmp_limit_${findings.length + 1}`,
      category: 'platform_limit',
      categoryLabel: '平台字数与结构规范',
      severity: warning.includes('超出') || warning.includes('不能为空') ? 'high' : 'low',
      matchedText: payloadCheck.platform.label,
      location: warning.includes('标题') ? 'title' : warning.includes('标签') ? 'tags' : 'body',
      reason: warning,
      suggestion: `请按 ${payloadCheck.platform.label} 规范调整长度，或点击「AI 按该平台规范改写」。`,
    });
  }

  let penalty = 0;
  for (const f of findings) {
    if (f.severity === 'high') penalty += 22;
    else if (f.severity === 'medium') penalty += 10;
    else penalty += 4;
  }
  const score = Math.max(0, 100 - penalty);
  const hasHigh = findings.some((f) => f.severity === 'high');
  const riskLevel: ComplianceReport['riskLevel'] = hasHigh
    ? 'high'
    : findings.length > 0
    ? 'warning'
    : 'safe';

  return {
    score,
    riskLevel,
    findings,
    checkedAt: new Date().toISOString(),
  };
}
