'use client';

import React, { useMemo, useState } from 'react';
import {
  Search,
  Users,
  Mail,
  TrendingUp,
  Sparkles,
  RefreshCw,
  Download,
  ExternalLink,
  Plus,
  Check,
  AlertTriangle,
  ShieldCheck,
  Info,
  Copy,
  Trash2,
  Link2,
  Send,
  FileSpreadsheet,
  CheckCircle2,
  Clock,
} from 'lucide-react';
import {
  KOL_PLATFORMS,
  KOL_STAGE_LABELS,
  buildKolCsvExport,
  computeKolPlacementSummary,
  dedupeKeyForKol,
  diagnoseEmptyKolDiscovery,
  evaluateKolMetrics,
  formatKolActionError,
  renderOutreachTemplate,
  type KolDiagnosticMessage,
} from '@/lib/kol-logic';
import { formatCompactNumber } from '@/lib/ops-logic';
import { sanitizeExternalHref } from '@/lib/security';
import { makeSafeId } from '@/lib/workspace-store';
import type { DiscoveredKolProfile } from '@/lib/kol-engine';
import type {
  KolCreator,
  KolMatchVerdict,
  KolOutreachRecord,
  KolOutreachTemplate,
  KolPlacement,
  KolPlatform,
  KolStage,
  PersonaProfile,
} from '@/lib/types';

type KolTab = 'discover' | 'pool' | 'outreach' | 'placements';

interface BriefParseResult {
  suggestedPlatform?: KolPlatform;
  searchKeywords?: string[];
  minFollowers?: number;
  maxFollowers?: number;
  targetAudience?: string;
  evaluationChecklist?: string[];
  rawText?: string;
}

interface MatchReviewResult {
  verdict?: KolMatchVerdict;
  verdictLabel?: string;
  score?: number;
  summary?: string;
  evidencePoints?: string[];
  missingFacts?: string[];
  negotiationTip?: string;
}

interface KolHubViewProps {
  creators: KolCreator[];
  templates: KolOutreachTemplate[];
  placements: KolPlacement[];
  kolBrief: string;
  activePersona: PersonaProfile;
  onChangeKolBrief: (brief: string) => void;
  onAddCreator: (creator: Omit<KolCreator, 'id' | 'createdAt' | 'updatedAt'>) => {
    added: boolean;
    creator: KolCreator;
  };
  onUpdateCreator: (creator: KolCreator) => void;
  onDeleteCreator: (id: string) => void;
  onSaveTemplates: (templates: KolOutreachTemplate[]) => void;
  onAddPlacement: (placement: Omit<KolPlacement, 'id' | 'updatedAt'>) => void;
  onUpdatePlacement: (placement: KolPlacement) => void;
  onDeletePlacement: (id: string) => void;
}

const DOMESTIC_LIVE_PLATFORMS = KOL_PLATFORMS.filter(
  (p) => p.supportsLiveSearch && p.region === 'domestic'
);
const OVERSEAS_LIVE_PLATFORMS = KOL_PLATFORMS.filter(
  (p) => p.supportsLiveSearch && p.region === 'overseas'
);
const LOGIN_GATED_DOMESTIC_PLATFORMS = KOL_PLATFORMS.filter(
  (p) => !p.supportsLiveSearch && p.region === 'domestic'
);
const LIVE_SEARCH_PLATFORMS = [...DOMESTIC_LIVE_PLATFORMS, ...OVERSEAS_LIVE_PLATFORMS];

const PLATFORM_LABEL_MAP: Record<KolPlatform, string> = Object.fromEntries(
  KOL_PLATFORMS.map((p) => [p.key, p.label])
) as Record<KolPlatform, string>;

const PLATFORM_META_MAP: Record<KolPlatform, (typeof KOL_PLATFORMS)[number]> = Object.fromEntries(
  KOL_PLATFORMS.map((p) => [p.key, p])
) as Record<KolPlatform, (typeof KOL_PLATFORMS)[number]>;

async function fetchKolJsonWithRetry<T>(
  url: string,
  payload: Record<string, unknown>,
  timeoutMs = 28000
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: ctrl.signal,
      });
      const text = await res.text();
      let data: Record<string, unknown> = {};
      try {
        data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
      } catch {
        data = {};
      }
      if (!res.ok) {
        const msg =
          typeof data.error === 'string' && data.error.trim()
            ? data.error
            : `服务返回异常状态 (HTTP ${res.status})`;
        if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt === 0) {
          lastErr = new Error(msg);
          await new Promise((r) => setTimeout(r, 900));
          continue;
        }
        throw new Error(msg);
      }
      return data as T;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message.toLowerCase() : '';
      const isTransient =
        msg.includes('failed to fetch') ||
        msg.includes('load failed') ||
        msg.includes('networkerror');
      if (isTransient && attempt === 0) {
        await new Promise((r) => setTimeout(r, 900));
        continue;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('请求失败，请稍后重试');
}

function DiagnosticBanner({
  diagnostic,
  tone = 'error',
  onRetry,
  extraAction,
}: {
  diagnostic: KolDiagnosticMessage;
  tone?: 'error' | 'warning';
  onRetry?: () => void;
  extraAction?: { label: string; onClick: () => void };
}) {
  const boxCls =
    tone === 'warning'
      ? 'bg-amber-50/90 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/60 text-amber-900 dark:text-amber-200'
      : 'bg-rose-50/90 dark:bg-rose-950/30 border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-200';
  return (
    <div className={`p-3.5 rounded-lg border text-xs space-y-2 ${boxCls}`}>
      <div className="flex items-start gap-2 font-semibold">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
        <span>{diagnostic.title}</span>
      </div>
      <div className="opacity-90 leading-relaxed">
        <span className="font-medium">原因说明：</span>
        {diagnostic.cause}
      </div>
      {diagnostic.solutions.length > 0 && (
        <div className="space-y-1 opacity-90">
          <div className="font-medium">建议解决方案：</div>
          <ul className="list-disc pl-4 space-y-0.5 leading-relaxed">
            {diagnostic.solutions.map((s, idx) => (
              <li key={idx}>{s}</li>
            ))}
          </ul>
        </div>
      )}
      {(onRetry || extraAction) && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          {extraAction && (
            <button
              type="button"
              onClick={extraAction.onClick}
              className="h-7 px-3 rounded-md bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium"
            >
              {extraAction.label}
            </button>
          )}
          {onRetry && diagnostic.retryable && (
            <button
              type="button"
              onClick={onRetry}
              className="h-7 px-3 rounded-md border border-current/25 bg-white/70 dark:bg-slate-900/50 hover:bg-white dark:hover:bg-slate-900 text-xs font-medium inline-flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              立即重试
            </button>
          )}
        </div>
      )}
    </div>
  );
}

const VERDICT_META: Record<
  KolMatchVerdict,
  { label: string; badgeClass: string }
> = {
  recommended: {
    label: '推荐合作',
    badgeClass:
      'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/60',
  },
  pending: {
    label: '待补充',
    badgeClass:
      'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800/60',
  },
  excluded: {
    label: '暂不匹配',
    badgeClass:
      'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800/60',
  },
};

function fmtNumOrMissing(n: number | null | undefined): string {
  if (typeof n !== 'number' || !Number.isFinite(n)) return '待补充';
  return formatCompactNumber(n);
}

function currencySymbol(c: 'CNY' | 'USD'): string {
  return c === 'USD' ? '$' : '¥';
}

function formatHandleDisplay(handle: string): string {
  const clean = handle.trim().replace(/^@+/, '');
  if (!clean) return '';
  return clean.toLowerCase().startsWith('uid:') ? clean : `@${clean}`;
}

export function KolHubView({
  creators,
  templates,
  placements,
  kolBrief,
  activePersona,
  onChangeKolBrief,
  onAddCreator,
  onUpdateCreator,
  onDeleteCreator,
  onSaveTemplates,
  onAddPlacement,
  onUpdatePlacement,
  onDeletePlacement,
}: KolHubViewProps) {
  const [tab, setTab] = useState<KolTab>('discover');
  const [notice, setNotice] = useState('');

  // --- Tab 1: Discovery & Profile Lookup state ---
  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<KolDiagnosticMessage | null>(null);
  const [briefParsed, setBriefParsed] = useState<BriefParseResult | null>(null);

  const [searchPlatform, setSearchPlatform] = useState<KolPlatform>('bilibili');
  const [searchQuery, setSearchQuery] = useState('');
  const [minFollowers, setMinFollowers] = useState('');
  const [maxFollowers, setMaxFollowers] = useState('');
  const [hasContactOnly, setHasContactOnly] = useState(false);
  const [excludeExisting, setExcludeExisting] = useState(true);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<KolDiagnosticMessage | null>(null);
  const [searchResults, setSearchResults] = useState<DiscoveredKolProfile[]>([]);
  const [searchMeta, setSearchMeta] = useState<{
    sourceLabel: string;
    query: string;
    platform: KolPlatform;
    rawCount: number;
    filteredByFollowersCount: number;
    filteredByContactCount: number;
    dedupedCount: number;
  } | null>(null);
  const [enrichingKey, setEnrichingKey] = useState('');

  const [lookupInput, setLookupInput] = useState('');
  const [lookupPlatformHint, setLookupPlatformHint] = useState<KolPlatform | ''>('');
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupError, setLookupError] = useState<KolDiagnosticMessage | null>(null);
  const [lookupResult, setLookupResult] = useState<DiscoveredKolProfile | null>(null);

  // --- Tab 2: KOL Pool & Evaluation state ---
  const [poolSearch, setPoolSearch] = useState('');
  const [poolPlatformFilter, setPoolPlatformFilter] = useState<KolPlatform | 'all'>('all');
  const [poolStageFilter, setPoolStageFilter] = useState<KolStage | 'all'>('all');
  const [selectedKolId, setSelectedKolId] = useState<string>('');
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualDraft, setManualDraft] = useState({
    platform: 'xiaohongshu' as KolPlatform,
    nickname: '',
    handle: '',
    profileUrl: '',
    followers: '',
    medianViews: '',
    medianLikes: '',
    email: '',
    quoteAmount: '',
    currency: 'CNY' as 'CNY' | 'USD',
    campaignTag: '',
    notes: '',
  });
  const [refreshingKolId, setRefreshingKolId] = useState('');
  const [reviewLoadingId, setReviewLoadingId] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [reviewDetailsByKol, setReviewDetailsByKol] = useState<
    Record<string, MatchReviewResult>
  >({});

  // --- Tab 3: Outreach Workflow state ---
  const [outreachKolId, setOutreachKolId] = useState<string>('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    templates[0]?.id || ''
  );
  const [outreachVars, setOutreachVars] = useState({
    product: '',
    offer: '固定商单费用 + 产品免费深度体验',
    sender: activePersona.name || '品牌合作团队',
  });
  const [draftSubjectOverride, setDraftSubjectOverride] = useState<string | null>(null);
  const [draftBodyOverride, setDraftBodyOverride] = useState<string | null>(null);
  const [draftAiLoading, setDraftAiLoading] = useState(false);
  const [draftAiError, setDraftAiError] = useState('');
  const [sendConfirmed, setSendConfirmed] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState(false);
  const [tplSubjectEdit, setTplSubjectEdit] = useState('');
  const [tplBodyEdit, setTplBodyEdit] = useState('');

  // --- Tab 4: Placements & ROI state ---
  const [placementForm, setPlacementForm] = useState({
    kolId: '',
    kolName: '',
    platform: 'youtube' as KolPlatform,
    campaignTag: '',
    title: '',
    postUrl: '',
    publishedDate: new Date().toISOString().slice(0, 10),
    fee: '',
    currency: 'CNY' as 'CNY' | 'USD',
    views: '',
    likes: '',
    comments: '',
    shares: '',
    conversions: '',
    revenue: '',
  });
  const [editingPlacementId, setEditingPlacementId] = useState<string | null>(null);
  const [editingPlacementMetrics, setEditingPlacementMetrics] = useState({
    views: 0,
    likes: 0,
    comments: 0,
    shares: 0,
    conversions: 0,
    revenue: 0,
  });

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((curr) => (curr === msg ? '' : curr)), 2800);
  };

  const existingKeySet = useMemo(
    () => new Set(creators.map((c) => dedupeKeyForKol(c.platform, c.handle))),
    [creators]
  );

  const filteredPool = useMemo(() => {
    const q = poolSearch.trim().toLowerCase();
    return creators.filter((c) => {
      if (poolPlatformFilter !== 'all' && c.platform !== poolPlatformFilter) return false;
      if (poolStageFilter !== 'all' && c.stage !== poolStageFilter) return false;
      if (!q) return true;
      return (
        c.nickname.toLowerCase().includes(q) ||
        c.handle.toLowerCase().includes(q) ||
        c.campaignTag.toLowerCase().includes(q) ||
        c.bio.toLowerCase().includes(q)
      );
    });
  }, [creators, poolPlatformFilter, poolStageFilter, poolSearch]);

  const selectedKol = useMemo(() => {
    if (selectedKolId) {
      const found = creators.find((c) => c.id === selectedKolId);
      if (found) return found;
    }
    return filteredPool[0] || creators[0] || null;
  }, [creators, filteredPool, selectedKolId]);

  const selectedKolEval = useMemo(() => {
    if (!selectedKol) return null;
    return evaluateKolMetrics({
      followers: selectedKol.followers,
      recentWorks: selectedKol.recentWorks,
      quoteAmount: selectedKol.quoteAmount,
      fallbackMedianViews: selectedKol.medianViews,
      fallbackMedianLikes: selectedKol.medianLikes,
    });
  }, [selectedKol]);

  const activeOutreachKol = useMemo(() => {
    if (outreachKolId) {
      const found = creators.find((c) => c.id === outreachKolId);
      if (found) return found;
    }
    return creators[0] || null;
  }, [creators, outreachKolId]);

  const activeTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) || templates[0] || null,
    [templates, selectedTemplateId]
  );

  const renderedOutreach = useMemo(() => {
    if (!activeTemplate) return { subject: '', body: '' };
    const kol = activeOutreachKol;
    const base = renderOutreachTemplate(activeTemplate, {
      nickname: kol?.nickname || '达人老师',
      platform: kol ? PLATFORM_LABEL_MAP[kol.platform] || kol.platform : '目标平台',
      recentPost: kol?.recentWorks?.[0]?.title || '近期分享内容',
      product:
        outreachVars.product.trim() ||
        (kolBrief.trim() ? kolBrief.trim().slice(0, 32) : '品牌合作项目'),
      offer: outreachVars.offer.trim() || '商单费用/产品体验',
      sender: outreachVars.sender.trim() || activePersona.name || '品牌合作团队',
    });
    return {
      subject: draftSubjectOverride !== null ? draftSubjectOverride : base.subject,
      body: draftBodyOverride !== null ? draftBodyOverride : base.body,
    };
  }, [
    activeTemplate,
    activeOutreachKol,
    outreachVars,
    kolBrief,
    activePersona.name,
    draftSubjectOverride,
    draftBodyOverride,
  ]);

  const placementSummary = useMemo(
    () => computeKolPlacementSummary(placements),
    [placements]
  );

  const activeOutreachCount = useMemo(
    () =>
      creators.filter(
        (c) =>
          c.stage === 'outreached' ||
          c.stage === 'negotiating' ||
          c.stage === 'contracted' ||
          c.stage === 'published'
      ).length,
    [creators]
  );

  // --- Handlers ---
  const handleParseBrief = async () => {
    if (!kolBrief.trim()) {
      setBriefError({
        title: '请先填写项目推广 Brief',
        cause: 'Brief 内容为空，AI 无法提取找达人关键词与核查清单。',
        solutions: ['输入产品卖点、目标市场（国内/海外）、受众人群或合作预算后，再点击「AI 拆解 Brief」。'],
        retryable: false,
      });
      return;
    }
    setBriefLoading(true);
    setBriefError(null);
    try {
      const data = await fetchKolJsonWithRetry<{ result?: BriefParseResult }>(
        '/api/kol/ai',
        {
          action: 'parse_brief',
          brief: kolBrief,
          persona: activePersona,
        },
        30000
      );
      const parsed = (data.result || {}) as BriefParseResult;
      setBriefParsed(parsed);
      if (
        parsed.suggestedPlatform &&
        LIVE_SEARCH_PLATFORMS.some((p) => p.key === parsed.suggestedPlatform)
      ) {
        setSearchPlatform(parsed.suggestedPlatform);
      }
      if (Array.isArray(parsed.searchKeywords) && parsed.searchKeywords[0] && !searchQuery) {
        setSearchQuery(parsed.searchKeywords[0]);
      }
    } catch (err) {
      setBriefError(formatKolActionError(err, 'ai_brief'));
    } finally {
      setBriefLoading(false);
    }
  };

  const handleDiscover = async (
    e?: React.FormEvent,
    override?: {
      query?: string;
      platform?: KolPlatform;
      relaxFilters?: boolean;
    }
  ) => {
    if (e) e.preventDefault();
    const q = (override?.query ?? searchQuery).trim();
    const targetPlatform = override?.platform ?? searchPlatform;
    if (!q) {
      setSearchError({
        title: '请先输入达人检索关键词',
        cause: '关键词输入框为空。',
        solutions: [
          `参考当前平台建议词：${PLATFORM_META_MAP[targetPlatform]?.searchHint || '如：AI工具、数码测评'}`,
          '也可以先在上方填写推广 Brief 并点击「AI 拆解 Brief」自动生成推荐检索词。',
        ],
        retryable: false,
      });
      return;
    }
    if (override?.relaxFilters) {
      setMinFollowers('');
      setMaxFollowers('');
      setHasContactOnly(false);
    }
    setSearchLoading(true);
    setSearchError(null);
    try {
      const data = await fetchKolJsonWithRetry<{
        creators?: DiscoveredKolProfile[];
        sourceLabel?: string;
        dedupedCount?: number;
        rawCount?: number;
        filteredByFollowersCount?: number;
        filteredByContactCount?: number;
      }>(
        '/api/kol/discover',
        {
          platform: targetPlatform,
          query: q,
          minFollowers: override?.relaxFilters
            ? undefined
            : minFollowers
              ? Number(minFollowers)
              : undefined,
          maxFollowers: override?.relaxFilters
            ? undefined
            : maxFollowers
              ? Number(maxFollowers)
              : undefined,
          hasContactOnly: override?.relaxFilters ? false : hasContactOnly,
          excludeKeys: excludeExisting ? Array.from(existingKeySet) : [],
        },
        28000
      );
      const list = Array.isArray(data.creators) ? data.creators : [];
      setSearchResults(list);
      setSearchMeta({
        sourceLabel: data.sourceLabel || PLATFORM_LABEL_MAP[targetPlatform],
        query: q,
        platform: targetPlatform,
        rawCount: typeof data.rawCount === 'number' ? data.rawCount : list.length,
        filteredByFollowersCount: Number(data.filteredByFollowersCount) || 0,
        filteredByContactCount: Number(data.filteredByContactCount) || 0,
        dedupedCount: Number(data.dedupedCount) || 0,
      });
    } catch (err) {
      setSearchError(formatKolActionError(err, 'discover'));
    } finally {
      setSearchLoading(false);
    }
  };

  const handleLookupProfile = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!lookupInput.trim()) {
      setLookupError({
        title: '请先输入达人主页链接或账号标识',
        cause: '主页链接/Handle 输入框为空。',
        solutions: ['粘贴 B站空间链接/UID、稀土掘金主页、YouTube @handle、Gitee 用户名，或点击下方快捷示例体验。'],
        retryable: false,
      });
      return;
    }
    setLookupLoading(true);
    setLookupError(null);
    setLookupResult(null);
    try {
      const data = await fetchKolJsonWithRetry<{ profile?: DiscoveredKolProfile }>(
        '/api/kol/profile',
        {
          input: lookupInput.trim(),
          platformHint: lookupPlatformHint || undefined,
        },
        24000
      );
      setLookupResult(data.profile || null);
    } catch (err) {
      setLookupError(formatKolActionError(err, 'lookup'));
    } finally {
      setLookupLoading(false);
    }
  };

  const handleEnrichDiscovered = async (item: DiscoveredKolProfile) => {
    const key = dedupeKeyForKol(item.platform, item.handle);
    setEnrichingKey(key);
    try {
      const res = await fetch('/api/kol/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: item.profileUrl || item.handle,
          platformHint: item.platform,
        }),
      });
      const data = await res.json();
      if (res.ok && data.profile) {
        const enriched = data.profile as DiscoveredKolProfile;
        setSearchResults((prev) =>
          prev.map((c) =>
            dedupeKeyForKol(c.platform, c.handle) === key
              ? { ...c, ...enriched }
              : c
          )
        );
        flashNotice(`已拉取 ${enriched.nickname} 的最新公开数据与近期作品`);
      }
    } finally {
      setEnrichingKey('');
    }
  };

  const handleSaveProfileToPool = (profile: DiscoveredKolProfile) => {
    const res = onAddCreator({
      platform: profile.platform,
      handle: profile.handle,
      channelId: profile.channelId,
      nickname: profile.nickname,
      profileUrl: profile.profileUrl,
      bio: profile.bio,
      region: profile.region,
      language: profile.language,
      category: '',
      followers: profile.followers,
      avgViews: profile.avgViews,
      medianViews: profile.medianViews,
      medianLikes: profile.medianLikes,
      engagementRatePct: profile.engagementRatePct,
      email: profile.email,
      hasDirectContact: profile.hasDirectContact || Boolean(profile.email),
      quoteAmount: 0,
      currency: profile.region === 'CN' || profile.language === 'zh' ? 'CNY' : 'USD',
      campaignTag: '',
      stage: 'shortlist',
      notes: '',
      sourceLabel: profile.sourceLabel,
      recentWorks: profile.recentWorks || [],
      outreachHistory: [],
      metricsUpdatedAt: profile.metricsUpdatedAt,
    });
    setSelectedKolId(res.creator.id);
    flashNotice(
      res.added
        ? `已将 ${profile.nickname} 收入达人库`
        : `${profile.nickname} 已在达人库中（已自动去重并更新最新数据）`
    );
  };

  const handleManualAddCreator = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualDraft.nickname.trim() && !manualDraft.handle.trim()) return;
    const handle = manualDraft.handle.trim() || manualDraft.nickname.trim();
    const followers = manualDraft.followers ? Number(manualDraft.followers) : null;
    const medianViews = manualDraft.medianViews ? Number(manualDraft.medianViews) : null;
    const medianLikes = manualDraft.medianLikes ? Number(manualDraft.medianLikes) : null;
    const evaluation = evaluateKolMetrics({
      followers,
      recentWorks: [],
      quoteAmount: Number(manualDraft.quoteAmount) || 0,
      fallbackMedianViews: medianViews,
      fallbackMedianLikes: medianLikes,
    });
    const res = onAddCreator({
      platform: manualDraft.platform,
      handle,
      nickname: manualDraft.nickname.trim() || handle,
      profileUrl: manualDraft.profileUrl.trim(),
      bio: '',
      region:
        manualDraft.platform === 'xiaohongshu' ||
        manualDraft.platform === 'douyin' ||
        manualDraft.platform === 'bilibili'
          ? 'CN'
          : 'Global',
      language:
        manualDraft.platform === 'xiaohongshu' ||
        manualDraft.platform === 'douyin' ||
        manualDraft.platform === 'bilibili'
          ? 'zh'
          : 'en',
      category: '',
      followers,
      avgViews: evaluation.avgViews,
      medianViews: evaluation.medianViews,
      medianLikes: evaluation.medianLikes,
      engagementRatePct: evaluation.engagementRatePct,
      email: manualDraft.email.trim(),
      hasDirectContact: Boolean(manualDraft.email.trim()),
      quoteAmount: Number(manualDraft.quoteAmount) || 0,
      currency: manualDraft.currency,
      campaignTag: manualDraft.campaignTag.trim(),
      stage: 'shortlist',
      notes: manualDraft.notes.trim(),
      sourceLabel: '人工录入',
      recentWorks: [],
      outreachHistory: [],
      metricsUpdatedAt: new Date().toISOString(),
    });
    setSelectedKolId(res.creator.id);
    setShowManualForm(false);
    setManualDraft({
      platform: 'xiaohongshu',
      nickname: '',
      handle: '',
      profileUrl: '',
      followers: '',
      medianViews: '',
      medianLikes: '',
      email: '',
      quoteAmount: '',
      currency: 'CNY',
      campaignTag: '',
      notes: '',
    });
    flashNotice(res.added ? '已手动录入达人' : '该账号已在达人库，已合并更新');
  };

  const handleRefreshSelectedKol = async (kol: KolCreator) => {
    setRefreshingKolId(kol.id);
    try {
      const res = await fetch('/api/kol/profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: kol.profileUrl || kol.handle,
          platformHint: kol.platform,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.profile) {
        throw new Error(data.error || '刷新公开数据失败');
      }
      const p = data.profile as DiscoveredKolProfile;
      onUpdateCreator({
        ...kol,
        nickname: p.nickname || kol.nickname,
        profileUrl: p.profileUrl || kol.profileUrl,
        bio: p.bio || kol.bio,
        followers: p.followers ?? kol.followers,
        avgViews: p.avgViews ?? kol.avgViews,
        medianViews: p.medianViews ?? kol.medianViews,
        medianLikes: p.medianLikes ?? kol.medianLikes,
        engagementRatePct: p.engagementRatePct ?? kol.engagementRatePct,
        email: kol.email || p.email,
        hasDirectContact: Boolean(kol.email || p.email),
        recentWorks: p.recentWorks.length > 0 ? p.recentWorks : kol.recentWorks,
        metricsUpdatedAt: p.metricsUpdatedAt || new Date().toISOString(),
      });
      flashNotice(`已刷新 ${kol.nickname} 的最新公开数据`);
    } catch (err) {
      flashNotice(err instanceof Error ? err.message : '刷新公开数据失败');
    } finally {
      setRefreshingKolId('');
    }
  };

  const handleRunMatchReview = async (kol: KolCreator) => {
    if (!kolBrief.trim()) {
      setReviewError('请先填写推广 Brief（可在下方输入框补充），以便 AI 基于证据复核匹配度。');
      return;
    }
    setReviewLoadingId(kol.id);
    setReviewError('');
    try {
      const data = await fetchKolJsonWithRetry<{ review?: MatchReviewResult }>(
        '/api/kol/ai',
        {
          action: 'match_review',
          brief: kolBrief,
          creator: kol,
          persona: activePersona,
        },
        30000
      );
      const review = (data.review || {}) as MatchReviewResult;
      setReviewDetailsByKol((prev) => ({ ...prev, [kol.id]: review }));
      const verdict: KolMatchVerdict =
        review.verdict === 'recommended' ||
        review.verdict === 'excluded' ||
        review.verdict === 'pending'
          ? review.verdict
          : 'pending';
      onUpdateCreator({
        ...kol,
        matchVerdict: verdict,
        matchSummary: review.summary || kol.matchSummary,
        stage: kol.stage === 'shortlist' ? 'evaluating' : kol.stage,
      });
      flashNotice(`已完成 ${kol.nickname} 的证据驱动匹配复核`);
    } catch (err) {
      const diag = formatKolActionError(err, 'ai_review');
      setReviewError(`${diag.title}：${diag.cause} 建议：${diag.solutions[0] || '稍后重试'}`);
    } finally {
      setReviewLoadingId('');
    }
  };

  const handleExportCsv = () => {
    if (creators.length === 0) {
      flashNotice('达人库暂无可导出记录');
      return;
    }
    const csv = buildKolCsvExport(creators);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `nexus-kol-pool-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    flashNotice(`已导出 ${creators.length} 位达人（兼容 Excel / 飞书多维表格）`);
  };

  const handleAiDraftOutreach = async () => {
    if (!activeOutreachKol) return;
    setDraftAiLoading(true);
    setDraftAiError('');
    try {
      const data = await fetchKolJsonWithRetry<{ subject?: string; body?: string }>(
        '/api/kol/ai',
        {
          action: 'draft_outreach',
          creator: activeOutreachKol,
          brief: kolBrief,
          product: outreachVars.product || kolBrief.slice(0, 80),
          offer: outreachVars.offer,
          language: activeTemplate?.language || 'zh',
          persona: activePersona,
        },
        30000
      );
      setDraftSubjectOverride(data.subject || '');
      setDraftBodyOverride(data.body || '');
      setSendConfirmed(false);
      flashNotice('已结合该达人真实作品生成定制邀约，请在预览区确认后发送');
    } catch (err) {
      const diag = formatKolActionError(err, 'ai_outreach');
      setDraftAiError(`${diag.title}：${diag.cause} 建议：${diag.solutions[0] || '稍后重试'}`);
    } finally {
      setDraftAiLoading(false);
    }
  };

  const handleCopyOutreach = async () => {
    const fullText = `主题：${renderedOutreach.subject}\n\n${renderedOutreach.body}`;
    try {
      await navigator.clipboard.writeText(fullText);
      flashNotice('已复制建联主题与正文');
    } catch {
      flashNotice('复制失败，请手动选中复制');
    }
  };

  const handleMarkOutreached = () => {
    if (!activeOutreachKol || !sendConfirmed) return;
    const record: KolOutreachRecord = {
      id: makeSafeId('outreach'),
      sentAt: new Date().toISOString(),
      channel: activeOutreachKol.email ? 'email' : 'dm',
      subject: renderedOutreach.subject,
      preview: renderedOutreach.body.slice(0, 180),
      status: 'sent',
    };
    const nextStage: KolStage =
      activeOutreachKol.stage === 'shortlist' || activeOutreachKol.stage === 'evaluating'
        ? 'outreached'
        : activeOutreachKol.stage;
    onUpdateCreator({
      ...activeOutreachKol,
      stage: nextStage,
      outreachHistory: [record, ...activeOutreachKol.outreachHistory],
    });
    setSendConfirmed(false);
    flashNotice(`已记录对 ${activeOutreachKol.nickname} 的建联并更新合作阶段`);
  };

  const handleUpdateOutreachStatus = (
    kol: KolCreator,
    recordId: string,
    status: KolOutreachRecord['status']
  ) => {
    const nextHistory = kol.outreachHistory.map((r) =>
      r.id === recordId ? { ...r, status } : r
    );
    let nextStage = kol.stage;
    if (status === 'replied' && kol.stage === 'outreached') nextStage = 'negotiating';
    if (status === 'confirmed' && (kol.stage === 'outreached' || kol.stage === 'negotiating')) {
      nextStage = 'contracted';
    }
    onUpdateCreator({ ...kol, stage: nextStage, outreachHistory: nextHistory });
  };

  const handleSaveTemplateEdit = () => {
    if (!activeTemplate) return;
    const updated = templates.map((t) =>
      t.id === activeTemplate.id
        ? { ...t, subject: tplSubjectEdit, body: tplBodyEdit }
        : t
    );
    onSaveTemplates(updated);
    setEditingTemplate(false);
    setDraftSubjectOverride(null);
    setDraftBodyOverride(null);
    flashNotice('建联模板已保存');
  };

  const handleSubmitPlacement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!placementForm.kolName.trim() || !placementForm.title.trim()) return;
    onAddPlacement({
      kolId: placementForm.kolId || undefined,
      kolName: placementForm.kolName.trim(),
      platform: placementForm.platform,
      campaignTag: placementForm.campaignTag.trim(),
      title: placementForm.title.trim(),
      postUrl: placementForm.postUrl.trim(),
      publishedDate: placementForm.publishedDate || new Date().toISOString().slice(0, 10),
      fee: Number(placementForm.fee) || 0,
      currency: placementForm.currency,
      views: Number(placementForm.views) || 0,
      likes: Number(placementForm.likes) || 0,
      comments: Number(placementForm.comments) || 0,
      shares: Number(placementForm.shares) || 0,
      conversions: Number(placementForm.conversions) || 0,
      revenue: Number(placementForm.revenue) || 0,
    });
    if (placementForm.kolId) {
      const linked = creators.find((c) => c.id === placementForm.kolId);
      if (linked && linked.stage !== 'published') {
        onUpdateCreator({ ...linked, stage: 'published' });
      }
    }
    setPlacementForm({
      kolId: '',
      kolName: '',
      platform: 'youtube',
      campaignTag: '',
      title: '',
      postUrl: '',
      publishedDate: new Date().toISOString().slice(0, 10),
      fee: '',
      currency: 'CNY',
      views: '',
      likes: '',
      comments: '',
      shares: '',
      conversions: '',
      revenue: '',
    });
    flashNotice('已录入投放作品并更新 ROI 汇总');
  };

  const jumpToOutreach = (kol: KolCreator) => {
    setOutreachKolId(kol.id);
    setDraftSubjectOverride(null);
    setDraftBodyOverride(null);
    setSendConfirmed(false);
    setTab('outreach');
  };

  const jumpToPlacement = (kol: KolCreator) => {
    setPlacementForm((prev) => ({
      ...prev,
      kolId: kol.id,
      kolName: kol.nickname,
      platform: kol.platform,
      campaignTag: kol.campaignTag,
      fee: kol.quoteAmount ? String(kol.quoteAmount) : '',
      currency: kol.currency,
    }));
    setTab('placements');
  };

  return (
    <div className="space-y-5">
      {/* Header Bar + 4-Tab Switcher */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 lg:p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Nexus 达人合作工作台
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              覆盖找达人跨轮去重、中位数背调与真粉诊断、证据驱动匹配复核、预览确认建联及投放作品 ROI 追踪，未知指标如实标注待补充。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <div className="px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
              达人库 {creators.length} · 推进中 {activeOutreachCount} · 投放 {placements.length}
            </div>
            <button
              type="button"
              onClick={handleExportCsv}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              导出 CSV
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div
          role="tablist"
          aria-label="KOL 工作流模块"
          className="flex items-center gap-1.5 mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 overflow-x-auto"
        >
          {(
            [
              { id: 'discover', label: '智能找达人 & 主页背调', icon: Search },
              {
                id: 'pool',
                label: `达人库与匹配复核 (${creators.length})`,
                icon: Users,
              },
              { id: 'outreach', label: '建联模板与跟进', icon: Mail },
              {
                id: 'placements',
                label: `投放作品追踪与 ROI (${placements.length})`,
                icon: TrendingUp,
              },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(id)}
                className={`h-9 px-3.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                {label}
              </button>
            );
          })}
        </div>

        {notice && (
          <div className="mt-3 px-3 py-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/60 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            {notice}
          </div>
        )}
      </section>

      {/* ==================== TAB 1: DISCOVER & LOOKUP ==================== */}
      {tab === 'discover' && (
        <div className="space-y-5">
          {/* Brief Parser */}
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  1. 推广 Brief 拆解（自动提取找达人关键词与核查清单）
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  填写产品定位、目标受众与合作目标，后续「AI 匹配度复核」也会自动读取此处 Brief。
                </p>
              </div>
              <button
                type="button"
                disabled={briefLoading}
                onClick={handleParseBrief}
                className="h-9 px-3.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {briefLoading ? '拆解中…' : 'AI 拆解 Brief'}
              </button>
            </div>
            <textarea
              rows={2}
              aria-label="项目推广 Brief"
              value={kolBrief}
              onChange={(e) => onChangeKolBrief(e.target.value)}
              placeholder="例如：我们是一款面向海外独立开发者和出海 SaaS 团队的 AI 效率工具，希望在 YouTube 找 1 万–50 万粉丝、经常做实测工作流演示的科技博主合作。"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            />
            {briefError && (
              <div className="mt-3">
                <DiagnosticBanner diagnostic={briefError} onRetry={handleParseBrief} />
              </div>
            )}
            {briefParsed && (
              <div className="mt-3 p-3.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
                {briefParsed.targetAudience && (
                  <div>
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      目标受众：
                    </span>
                    <span className="text-slate-600 dark:text-slate-300">
                      {briefParsed.targetAudience}
                    </span>
                  </div>
                )}
                {Array.isArray(briefParsed.searchKeywords) &&
                  briefParsed.searchKeywords.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        推荐检索词（点击直搜）：
                      </span>
                      {briefParsed.searchKeywords.map((kw) => (
                        <button
                          key={kw}
                          type="button"
                          onClick={() => {
                            setSearchQuery(kw);
                            handleDiscover(undefined, { query: kw });
                          }}
                          className="px-2.5 py-1 rounded-md border border-blue-200 dark:border-blue-800/70 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                        >
                          {kw}
                        </button>
                      ))}
                    </div>
                  )}
                {(briefParsed.minFollowers || briefParsed.maxFollowers) && (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                      建议粉丝区间：{briefParsed.minFollowers ?? 0} –{' '}
                      {briefParsed.maxFollowers ?? '不限'}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setMinFollowers(
                          briefParsed.minFollowers ? String(briefParsed.minFollowers) : ''
                        );
                        setMaxFollowers(
                          briefParsed.maxFollowers ? String(briefParsed.maxFollowers) : ''
                        );
                      }}
                      className="text-blue-700 dark:text-blue-400 hover:underline font-medium"
                    >
                      填入筛选条件
                    </button>
                  </div>
                )}
                {Array.isArray(briefParsed.evaluationChecklist) &&
                  briefParsed.evaluationChecklist.length > 0 && (
                    <div>
                      <div className="font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        作品核查清单：
                      </div>
                      <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                        {briefParsed.evaluationChecklist.map((item, idx) => (
                          <li key={idx}>{item}</li>
                        ))}
                      </ul>
                    </div>
                  )}
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Left 7 cols: Live Multi-Platform Discovery */}
            <section className="xl:col-span-7 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  2. 实时多平台找达人（国内 5 平台 + 海外 5 平台免登直搜）
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  国内直连 B站、站酷 ZCOOL、稀土掘金、CSDN、Gitee；海外直连 YouTube、Bluesky、Mastodon、DEV.to、GitHub。
                </p>
              </div>

              <form onSubmit={(e) => handleDiscover(e)} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <select
                    aria-label="选择检索平台"
                    value={searchPlatform}
                    onChange={(e) => setSearchPlatform(e.target.value as KolPlatform)}
                    className="sm:col-span-4 h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] px-3 text-sm text-slate-900 dark:text-slate-100"
                  >
                    <optgroup label="国内可达平台（免登直搜）">
                      {DOMESTIC_LIVE_PLATFORMS.map((p) => (
                        <option key={p.key} value={p.key}>
                          {p.label}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="海外可达平台（免登直搜）">
                      {OVERSEAS_LIVE_PLATFORMS.map((p) => (
                        <option key={p.key} value={p.key}>
                          {p.label}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                  <input
                    type="text"
                    aria-label="达人检索关键词"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={
                      PLATFORM_META_MAP[searchPlatform]?.searchHint ||
                      '输入垂类关键词，如 AI设计 / 数码测评 / AI workflow'
                    }
                    className="sm:col-span-5 h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] px-3 text-sm text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="submit"
                    disabled={searchLoading}
                    className="sm:col-span-3 h-10 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
                  >
                    <Search className="w-4 h-4" />
                    {searchLoading ? '检索中…' : '实时检索'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
                  <label className="inline-flex items-center gap-1.5">
                    <span>最少粉丝</span>
                    <input
                      type="number"
                      min={0}
                      value={minFollowers}
                      onChange={(e) => setMinFollowers(e.target.value)}
                      placeholder="不限"
                      className="w-24 h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] px-2 text-xs font-mono"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5">
                    <span>最多粉丝</span>
                    <input
                      type="number"
                      min={0}
                      value={maxFollowers}
                      onChange={(e) => setMaxFollowers(e.target.value)}
                      placeholder="不限"
                      className="w-24 h-8 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] px-2 text-xs font-mono"
                    />
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hasContactOnly}
                      onChange={(e) => setHasContactOnly(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>仅有公开邮箱</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={excludeExisting}
                      onChange={(e) => setExcludeExisting(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    <span>排除达人库已有账号（跨轮去重）</span>
                  </label>
                </div>

                {/* Quick external search shortcuts for login-gated domestic platforms */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                  <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 font-medium">
                    <Info className="w-3.5 h-3.5 text-slate-400" />
                    需登录态国内平台（官网直达查找 → 复制主页到右侧背调）：
                  </span>
                  {LOGIN_GATED_DOMESTIC_PLATFORMS.map((p) => {
                    const kw = searchQuery.trim() || 'AI';
                    const href = sanitizeExternalHref(p.externalSearchUrl?.(kw));
                    if (!href) return null;
                    return (
                      <a
                        key={p.key}
                        href={href}
                        target="_blank"
                        rel="noopener noreferrer"
                        title={p.limitationReason}
                        className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] hover:border-blue-600/50 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 transition-colors"
                      >
                        {p.label}
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    );
                  })}
                </div>
              </form>

              {searchError && (
                <DiagnosticBanner
                  diagnostic={searchError}
                  onRetry={() => handleDiscover()}
                />
              )}

              {searchMeta && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 pt-1">
                  <span>
                    来源：{searchMeta.sourceLabel} · 命中{' '}
                    <strong className="font-mono text-slate-800 dark:text-slate-200">
                      {searchResults.length}
                    </strong>{' '}
                    位达人
                    {searchMeta.rawCount > searchResults.length && (
                      <span className="ml-1 font-mono">
                        （原始抓取 {searchMeta.rawCount} 位）
                      </span>
                    )}
                  </span>
                  {searchMeta.dedupedCount > 0 && (
                    <span className="font-mono">
                      已自动去重排除 {searchMeta.dedupedCount} 位已有达人
                    </span>
                  )}
                </div>
              )}

              {searchResults.length === 0 && !searchLoading ? (
                searchMeta ? (
                  (() => {
                    const emptyDiag = diagnoseEmptyKolDiscovery({
                      platformLabel: PLATFORM_LABEL_MAP[searchMeta.platform],
                      query: searchMeta.query,
                      rawCount: searchMeta.rawCount,
                      filteredByFollowersCount: searchMeta.filteredByFollowersCount,
                      filteredByContactCount: searchMeta.filteredByContactCount,
                      dedupedCount: searchMeta.dedupedCount,
                      minFollowers: minFollowers ? Number(minFollowers) : undefined,
                      maxFollowers: maxFollowers ? Number(maxFollowers) : undefined,
                      hasContactOnly,
                    });
                    return (
                      <DiagnosticBanner
                        tone="warning"
                        diagnostic={{
                          title: emptyDiag.title,
                          cause: emptyDiag.cause,
                          solutions: emptyDiag.solutions,
                          retryable: true,
                        }}
                        onRetry={() => handleDiscover()}
                        extraAction={
                          emptyDiag.canRelaxFilters
                            ? {
                                label: '一键放宽筛选并重搜',
                                onClick: () =>
                                  handleDiscover(undefined, {
                                    query: searchMeta.query,
                                    platform: searchMeta.platform,
                                    relaxFilters: true,
                                  }),
                              }
                            : undefined
                        }
                      />
                    );
                  })()
                ) : (
                  <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-lg space-y-2">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      选择国内（B站 / 站酷 / 掘金 / CSDN / Gitee）或海外平台，输入行业关键词并点击「实时检索」。
                    </p>
                  </div>
                )
              ) : (
                <div className="space-y-3">
                  {searchResults.map((item) => {
                    const key = dedupeKeyForKol(item.platform, item.handle);
                    const saved = existingKeySet.has(key);
                    const href = sanitizeExternalHref(item.profileUrl);
                    return (
                      <article
                        key={key}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 hover:border-slate-300 dark:hover:border-slate-700 transition-colors"
                      >
                        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                                {item.nickname}
                              </h4>
                              <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                                {formatHandleDisplay(item.handle)}
                              </span>
                              <span className="px-1.5 py-0.5 text-[11px] rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                                {PLATFORM_LABEL_MAP[item.platform]}
                              </span>
                              {href && (
                                <a
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-xs text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5"
                                >
                                  主页
                                  <ExternalLink className="w-3 h-3" />
                                </a>
                              )}
                            </div>
                            {item.bio && (
                              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 line-clamp-2">
                                {item.bio}
                              </p>
                            )}
                            <div className="flex flex-wrap items-center gap-3 mt-2 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                              <span>粉丝 {fmtNumOrMissing(item.followers)}</span>
                              <span>中位数播放 {fmtNumOrMissing(item.medianViews)}</span>
                              <span>中位数点赞 {fmtNumOrMissing(item.medianLikes)}</span>
                              <span>
                                ER{' '}
                                {item.engagementRatePct != null
                                  ? `${item.engagementRatePct}%`
                                  : '待补充'}
                              </span>
                              {item.recentWorks.length > 0 && (
                                <span className="text-emerald-700 dark:text-emerald-400">
                                  已抓 {item.recentWorks.length} 条近期作品
                                </span>
                              )}
                            </div>
                            {item.email && (
                              <div className="mt-1.5 text-xs text-emerald-700 dark:text-emerald-400 font-mono">
                                公开邮箱：{item.email}
                              </div>
                            )}
                          </div>
                          <div className="flex sm:flex-col items-center sm:items-end gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleSaveProfileToPool(item)}
                              className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap ${
                                saved
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60'
                                  : 'bg-blue-700 hover:bg-blue-800 text-white'
                              }`}
                            >
                              {saved ? (
                                <>
                                  <Check className="w-3.5 h-3.5" />
                                  已在达人库
                                </>
                              ) : (
                                <>
                                  <Plus className="w-3.5 h-3.5" />
                                  收入达人库
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              disabled={enrichingKey === key}
                              onClick={() => handleEnrichDiscovered(item)}
                              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs text-slate-600 dark:text-slate-300 inline-flex items-center gap-1 whitespace-nowrap"
                            >
                              <RefreshCw
                                className={`w-3 h-3 ${
                                  enrichingKey === key ? 'animate-spin' : ''
                                }`}
                              />
                              深度背调
                            </button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Right 5 cols: 1-Click Profile Lookup */}
            <section className="xl:col-span-5 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  3. 达人主页一键背调
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  粘贴 YouTube `@handle`/频道链接、B站 UID/空间链接、Bluesky、Mastodon 或 TikTok/IG/小红书公开主页链接，自动抓取近期作品并按中位数核算指标。
                </p>
              </div>

              <form onSubmit={handleLookupProfile} className="space-y-2.5">
                <div className="relative">
                  <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    aria-label="达人主页链接或账号标识"
                    value={lookupInput}
                    onChange={(e) => setLookupInput(e.target.value)}
                    placeholder="如 https://www.youtube.com/@mkbhd 或 B站 UID 2"
                    className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div className="flex gap-2">
                  <select
                    aria-label="可选平台提示"
                    value={lookupPlatformHint}
                    onChange={(e) =>
                      setLookupPlatformHint(e.target.value as KolPlatform | '')
                    }
                    className="flex-1 h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] px-2.5 text-xs text-slate-700 dark:text-slate-200"
                  >
                    <option value="">自动识别平台</option>
                    {KOL_PLATFORMS.map((p) => (
                      <option key={p.key} value={p.key}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={lookupLoading}
                    className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap"
                  >
                    {lookupLoading ? '拉取中…' : '开始背调'}
                  </button>
                </div>
              </form>

              {lookupError && (
                <DiagnosticBanner
                  diagnostic={lookupError}
                  onRetry={() => handleLookupProfile()}
                />
              )}

              {lookupResult && (
                <LookupResultCard
                  profile={lookupResult}
                  isSaved={existingKeySet.has(
                    dedupeKeyForKol(lookupResult.platform, lookupResult.handle)
                  )}
                  onSave={() => handleSaveProfileToPool(lookupResult)}
                />
              )}

              {!lookupResult && !lookupLoading && (
                <div className="rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 p-3.5 text-xs text-slate-500 dark:text-slate-400 space-y-1.5">
                  <div className="font-medium text-slate-700 dark:text-slate-200">
                    快捷示例（点击填入）：
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: 'YouTube @mkbhd', value: 'https://www.youtube.com/@mkbhd', hint: 'youtube' as KolPlatform },
                      { label: 'B站 碧诗 (UID 2)', value: 'https://space.bilibili.com/2', hint: 'bilibili' as KolPlatform },
                      { label: 'Bluesky @bsky.app', value: 'bsky.app', hint: 'bluesky' as KolPlatform },
                    ].map((ex) => (
                      <button
                        key={ex.label}
                        type="button"
                        onClick={() => {
                          setLookupInput(ex.value);
                          setLookupPlatformHint(ex.hint);
                        }}
                        className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] text-slate-700 dark:text-slate-200 hover:border-blue-600/50"
                      >
                        {ex.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* ==================== TAB 2: KOL POOL & MATCH REVIEW ==================== */}
      {tab === 'pool' && (
        <div className="space-y-4">
          {/* Toolbar */}
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
                <input
                  type="text"
                  aria-label="筛选达人库"
                  value={poolSearch}
                  onChange={(e) => setPoolSearch(e.target.value)}
                  placeholder="按昵称、Handle、标签搜索…"
                  className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-900 dark:text-slate-100 w-52"
                />
                <select
                  aria-label="按平台筛选"
                  value={poolPlatformFilter}
                  onChange={(e) =>
                    setPoolPlatformFilter(e.target.value as KolPlatform | 'all')
                  }
                  className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
                >
                  <option value="all">全部平台</option>
                  {KOL_PLATFORMS.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="按合作阶段筛选"
                  value={poolStageFilter}
                  onChange={(e) =>
                    setPoolStageFilter(e.target.value as KolStage | 'all')
                  }
                  className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
                >
                  <option value="all">全部阶段</option>
                  {(Object.keys(KOL_STAGE_LABELS) as KolStage[]).map((st) => (
                    <option key={st} value={st}>
                      {KOL_STAGE_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowManualForm((v) => !v)}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  手动录入达人
                </button>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="h-9 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  导出 CSV（Excel / 飞书）
                </button>
              </div>
            </div>

            {showManualForm && (
              <form
                onSubmit={handleManualAddCreator}
                className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs"
              >
                <select
                  value={manualDraft.platform}
                  onChange={(e) =>
                    setManualDraft((d) => ({
                      ...d,
                      platform: e.target.value as KolPlatform,
                    }))
                  }
                  className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
                >
                  {KOL_PLATFORMS.map((p) => (
                    <option key={p.key} value={p.key}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <input
                  required
                  placeholder="达人昵称 *"
                  value={manualDraft.nickname}
                  onChange={(e) =>
                    setManualDraft((d) => ({ ...d, nickname: e.target.value }))
                  }
                  className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
                />
                <input
                  placeholder="账号 Handle / ID"
                  value={manualDraft.handle}
                  onChange={(e) =>
                    setManualDraft((d) => ({ ...d, handle: e.target.value }))
                  }
                  className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
                />
                <input
                  placeholder="主页链接（可选）"
                  value={manualDraft.profileUrl}
                  onChange={(e) =>
                    setManualDraft((d) => ({ ...d, profileUrl: e.target.value }))
                  }
                  className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
                />
                <input
                  type="number"
                  min={0}
                  placeholder="粉丝数"
                  value={manualDraft.followers}
                  onChange={(e) =>
                    setManualDraft((d) => ({ ...d, followers: e.target.value }))
                  }
                  className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] font-mono"
                />
                <input
                  type="number"
                  min={0}
                  placeholder="中位数播放/阅读"
                  value={manualDraft.medianViews}
                  onChange={(e) =>
                    setManualDraft((d) => ({ ...d, medianViews: e.target.value }))
                  }
                  className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] font-mono"
                />
                <input
                  type="number"
                  min={0}
                  placeholder="中位数点赞"
                  value={manualDraft.medianLikes}
                  onChange={(e) =>
                    setManualDraft((d) => ({ ...d, medianLikes: e.target.value }))
                  }
                  className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] font-mono"
                />
                <input
                  placeholder="联系邮箱"
                  value={manualDraft.email}
                  onChange={(e) =>
                    setManualDraft((d) => ({ ...d, email: e.target.value }))
                  }
                  className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
                />
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    min={0}
                    placeholder="报价"
                    value={manualDraft.quoteAmount}
                    onChange={(e) =>
                      setManualDraft((d) => ({ ...d, quoteAmount: e.target.value }))
                    }
                    className="flex-1 h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] font-mono"
                  />
                  <select
                    value={manualDraft.currency}
                    onChange={(e) =>
                      setManualDraft((d) => ({
                        ...d,
                        currency: e.target.value as 'CNY' | 'USD',
                      }))
                    }
                    className="w-20 h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
                  >
                    <option value="CNY">CNY</option>
                    <option value="USD">USD</option>
                  </select>
                </div>
                <input
                  placeholder="项目/活动标签"
                  value={manualDraft.campaignTag}
                  onChange={(e) =>
                    setManualDraft((d) => ({ ...d, campaignTag: e.target.value }))
                  }
                  className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
                />
                <input
                  placeholder="备注"
                  value={manualDraft.notes}
                  onChange={(e) =>
                    setManualDraft((d) => ({ ...d, notes: e.target.value }))
                  }
                  className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
                />
                <button
                  type="submit"
                  className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-medium"
                >
                  保存到备选达人库
                </button>
              </form>
            )}
          </section>

          {creators.length === 0 ? (
            <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                达人库目前为空。你可以先去「智能找达人 & 主页背调」搜索真实达人，或点击上方「手动录入达人」。
              </p>
              <button
                type="button"
                onClick={() => setTab('discover')}
                className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium"
              >
                前往找达人
              </button>
            </section>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left 5 cols: Creator List */}
              <section className="lg:col-span-5 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-2 max-h-[760px] overflow-y-auto">
                {filteredPool.map((c) => {
                  const active = selectedKol?.id === c.id;
                  const verdictMeta = c.matchVerdict
                    ? VERDICT_META[c.matchVerdict]
                    : null;
                  return (
                    <div
                      key={c.id}
                      onClick={() => setSelectedKolId(c.id)}
                      className={`p-3 rounded-lg border cursor-pointer transition-colors ${
                        active
                          ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {c.nickname}
                            </span>
                            <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                              {PLATFORM_LABEL_MAP[c.platform]}
                            </span>
                            {verdictMeta && (
                              <span
                                className={`text-[11px] px-1.5 py-0.5 rounded border ${verdictMeta.badgeClass}`}
                              >
                                {verdictMeta.label}
                              </span>
                            )}
                          </div>
                          <div className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                            {formatHandleDisplay(c.handle)}
                            {c.campaignTag ? ` · #${c.campaignTag}` : ''}
                          </div>
                        </div>
                        <span className="text-[11px] font-medium text-slate-600 dark:text-slate-300 shrink-0">
                          {KOL_STAGE_LABELS[c.stage]}
                        </span>
                      </div>
                      <div className="mt-2 flex items-center justify-between text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        <span>粉丝 {fmtNumOrMissing(c.followers)}</span>
                        <span>中位播 {fmtNumOrMissing(c.medianViews)}</span>
                        <span>
                          报价{' '}
                          {c.quoteAmount > 0
                            ? `${currencySymbol(c.currency)}${c.quoteAmount}`
                            : '未填'}
                        </span>
                      </div>
                    </div>
                  );
                })}
                {filteredPool.length === 0 && (
                  <p className="text-xs text-slate-500 text-center py-8">
                    没有符合当前筛选条件的达人。
                  </p>
                )}
              </section>

              {/* Right 7 cols: Selected Creator Deep Evaluation & Match Review */}
              {selectedKol && selectedKolEval && (
                <section className="lg:col-span-7 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
                  {/* Top Identity & Actions */}
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                          {selectedKol.nickname}
                        </h3>
                        <span className="text-xs font-mono text-slate-500">
                          {formatHandleDisplay(selectedKol.handle)}
                        </span>
                        <span className="px-2 py-0.5 text-[11px] rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                          {PLATFORM_LABEL_MAP[selectedKol.platform]}
                        </span>
                        {sanitizeExternalHref(selectedKol.profileUrl) && (
                          <a
                            href={sanitizeExternalHref(selectedKol.profileUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5"
                          >
                            访问主页
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                      {selectedKol.bio && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1.5">
                          {selectedKol.bio}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        disabled={refreshingKolId === selectedKol.id}
                        onClick={() => handleRefreshSelectedKol(selectedKol)}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs inline-flex items-center gap-1"
                      >
                        <RefreshCw
                          className={`w-3.5 h-3.5 ${
                            refreshingKolId === selectedKol.id ? 'animate-spin' : ''
                          }`}
                        />
                        刷新公开数据
                      </button>
                      <button
                        type="button"
                        onClick={() => jumpToOutreach(selectedKol)}
                        className="h-8 px-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium inline-flex items-center gap-1"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        去建联
                      </button>
                      <button
                        type="button"
                        onClick={() => jumpToPlacement(selectedKol)}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs inline-flex items-center gap-1"
                      >
                        <TrendingUp className="w-3.5 h-3.5" />
                        录入投放
                      </button>
                      <button
                        type="button"
                        aria-label="删除该达人"
                        onClick={() => {
                          onDeleteCreator(selectedKol.id);
                          setSelectedKolId('');
                        }}
                        className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-rose-50 dark:hover:bg-rose-950/30 text-slate-500 hover:text-rose-600"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Median Evaluation KPI Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                    <EvalStat
                      label="公开粉丝数"
                      value={fmtNumOrMissing(selectedKol.followers)}
                    />
                    <EvalStat
                      label={`中位数播放（样本 ${selectedKolEval.sampleSize}）`}
                      value={fmtNumOrMissing(selectedKolEval.medianViews)}
                      sub={
                        selectedKolEval.avgViews != null
                          ? `均播 ${fmtNumOrMissing(selectedKolEval.avgViews)}`
                          : undefined
                      }
                    />
                    <EvalStat
                      label="中位数点赞 / ER"
                      value={fmtNumOrMissing(selectedKolEval.medianLikes)}
                      sub={
                        selectedKolEval.engagementRatePct != null
                          ? `ER ${selectedKolEval.engagementRatePct}%`
                          : 'ER 待补充'
                      }
                    />
                    <EvalStat
                      label="播粉比 (V/F%)"
                      value={
                        selectedKolEval.viewToFollowerRatioPct != null
                          ? `${selectedKolEval.viewToFollowerRatioPct}%`
                          : '待补充'
                      }
                    />
                    <EvalStat
                      label="预估 CPM（按中位数）"
                      value={
                        selectedKolEval.estimatedCpm != null
                          ? `${currencySymbol(selectedKol.currency)}${selectedKolEval.estimatedCpm}`
                          : '填报价后计算'
                      }
                    />
                    <EvalStat
                      label="预估 CPE（单次点赞）"
                      value={
                        selectedKolEval.estimatedCpe != null
                          ? `${currencySymbol(selectedKol.currency)}${selectedKolEval.estimatedCpe}`
                          : '填报价后计算'
                      }
                    />
                  </div>

                  {/* Authenticity Diagnosis Banner */}
                  <AuthenticityBanner evaluation={selectedKolEval} />

                  {/* Editable CRM Fields */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs pt-1">
                    <label className="space-y-1">
                      <span className="text-slate-500 dark:text-slate-400">合作阶段</span>
                      <select
                        value={selectedKol.stage}
                        onChange={(e) =>
                          onUpdateCreator({
                            ...selectedKol,
                            stage: e.target.value as KolStage,
                          })
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
                      >
                        {(Object.keys(KOL_STAGE_LABELS) as KolStage[]).map((st) => (
                          <option key={st} value={st}>
                            {KOL_STAGE_LABELS[st]}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="space-y-1">
                      <span className="text-slate-500 dark:text-slate-400">联系邮箱</span>
                      <input
                        type="email"
                        value={selectedKol.email}
                        onChange={(e) =>
                          onUpdateCreator({
                            ...selectedKol,
                            email: e.target.value,
                            hasDirectContact: Boolean(e.target.value.trim()),
                          })
                        }
                        placeholder="可补充公开商务邮箱"
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] font-mono"
                      />
                    </label>
                    <div className="space-y-1">
                      <span className="text-slate-500 dark:text-slate-400">
                        商单报价（实时计算 CPM/CPE）
                      </span>
                      <div className="flex gap-1.5">
                        <input
                          type="number"
                          min={0}
                          aria-label="商单报价金额"
                          value={selectedKol.quoteAmount || ''}
                          onChange={(e) =>
                            onUpdateCreator({
                              ...selectedKol,
                              quoteAmount: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                          placeholder="如 1500"
                          className="flex-1 h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] font-mono"
                        />
                        <select
                          aria-label="报价币种"
                          value={selectedKol.currency}
                          onChange={(e) =>
                            onUpdateCreator({
                              ...selectedKol,
                              currency: e.target.value as 'CNY' | 'USD',
                            })
                          }
                          className="w-20 h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
                        >
                          <option value="CNY">CNY</option>
                          <option value="USD">USD</option>
                        </select>
                      </div>
                    </div>
                    <label className="space-y-1">
                      <span className="text-slate-500 dark:text-slate-400">活动 / 项目标签</span>
                      <input
                        type="text"
                        value={selectedKol.campaignTag}
                        onChange={(e) =>
                          onUpdateCreator({
                            ...selectedKol,
                            campaignTag: e.target.value,
                          })
                        }
                        placeholder="如 Q4_Launch"
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
                      />
                    </label>
                    <label className="sm:col-span-2 space-y-1">
                      <span className="text-slate-500 dark:text-slate-400">运营备注</span>
                      <input
                        type="text"
                        value={selectedKol.notes}
                        onChange={(e) =>
                          onUpdateCreator({ ...selectedKol, notes: e.target.value })
                        }
                        placeholder="记录沟通档期、历史商单价格或内容风格要点…"
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
                      />
                    </label>
                  </div>

                  {/* Evidence-Backed AI Match Review */}
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3 bg-slate-50/60 dark:bg-[#0B0F17]/60">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          AI 证据驱动匹配度复核（Creator Match Review）
                        </h4>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          严格引用下方真实近期作品与指标打分，明确列出缺失事实，绝不编造受众画像。
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={reviewLoadingId === selectedKol.id}
                        onClick={() => handleRunMatchReview(selectedKol)}
                        className="h-8 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {reviewLoadingId === selectedKol.id ? '复核中…' : '执行匹配复核'}
                      </button>
                    </div>

                    {!kolBrief.trim() && (
                      <input
                        type="text"
                        value={kolBrief}
                        onChange={(e) => onChangeKolBrief(e.target.value)}
                        placeholder="请先填写简短推广 Brief，例如：面向海外开发者的 AI 效率工具推广…"
                        className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131924] text-xs"
                      />
                    )}

                    {reviewError && (
                      <p className="text-xs text-rose-600 dark:text-rose-400">
                        {reviewError}
                      </p>
                    )}

                    {(selectedKol.matchSummary || reviewDetailsByKol[selectedKol.id]) && (
                      <div className="space-y-2 text-xs pt-1">
                        <div className="flex items-center gap-2">
                          {selectedKol.matchVerdict && (
                            <span
                              className={`px-2 py-0.5 rounded border font-medium ${
                                VERDICT_META[selectedKol.matchVerdict].badgeClass
                              }`}
                            >
                              {VERDICT_META[selectedKol.matchVerdict].label}
                            </span>
                          )}
                          {typeof reviewDetailsByKol[selectedKol.id]?.score === 'number' && (
                            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                              匹配度 {reviewDetailsByKol[selectedKol.id].score} / 100
                            </span>
                          )}
                        </div>
                        <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                          {reviewDetailsByKol[selectedKol.id]?.summary ||
                            selectedKol.matchSummary}
                        </p>
                        {Array.isArray(reviewDetailsByKol[selectedKol.id]?.evidencePoints) &&
                          reviewDetailsByKol[selectedKol.id]!.evidencePoints!.length > 0 && (
                            <div>
                              <div className="font-semibold text-slate-700 dark:text-slate-300">
                                真实证据点：
                              </div>
                              <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                                {reviewDetailsByKol[selectedKol.id]!.evidencePoints!.map(
                                  (pt, idx) => (
                                    <li key={idx}>{pt}</li>
                                  )
                                )}
                              </ul>
                            </div>
                          )}
                        {Array.isArray(reviewDetailsByKol[selectedKol.id]?.missingFacts) &&
                          reviewDetailsByKol[selectedKol.id]!.missingFacts!.length > 0 && (
                            <div>
                              <div className="font-semibold text-amber-700 dark:text-amber-300">
                                缺失事实（建议建联核实）：
                              </div>
                              <ul className="list-disc pl-4 space-y-0.5 text-slate-600 dark:text-slate-300">
                                {reviewDetailsByKol[selectedKol.id]!.missingFacts!.map(
                                  (pt, idx) => (
                                    <li key={idx}>{pt}</li>
                                  )
                                )}
                              </ul>
                            </div>
                          )}
                        {reviewDetailsByKol[selectedKol.id]?.negotiationTip && (
                          <div className="text-slate-600 dark:text-slate-300">
                            <span className="font-semibold text-slate-800 dark:text-slate-200">
                              议价参考：
                            </span>
                            {reviewDetailsByKol[selectedKol.id]!.negotiationTip}
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Recent Works Evidence List */}
                  <div className="space-y-2">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      近期公开作品样本（{selectedKol.recentWorks.length}）
                    </h4>
                    {selectedKol.recentWorks.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
                        暂无已抓取的近期作品，可点击上方「刷新公开数据」拉取公开内容样本。
                      </p>
                    ) : (
                      <ul className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                        {selectedKol.recentWorks.slice(0, 10).map((w) => {
                          const href = sanitizeExternalHref(w.url);
                          return (
                            <li
                              key={w.id}
                              className="px-3 py-2 flex items-center justify-between gap-3 text-xs"
                            >
                              <div className="min-w-0 flex-1">
                                {href ? (
                                  <a
                                    href={href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-slate-800 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-400 font-medium truncate block"
                                    title={w.title}
                                  >
                                    {w.title}
                                  </a>
                                ) : (
                                  <span className="text-slate-800 dark:text-slate-200 truncate block">
                                    {w.title}
                                  </span>
                                )}
                                <span className="text-[11px] font-mono text-slate-400">
                                  {w.publishedDate || '日期未知'}
                                </span>
                              </div>
                              <div className="flex items-center gap-3 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300 shrink-0">
                                <span>播放 {fmtNumOrMissing(w.views)}</span>
                                <span>赞 {fmtNumOrMissing(w.likes)}</span>
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      )}

      {/* ==================== TAB 3: OUTREACH WORKFLOW ==================== */}
      {tab === 'outreach' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left 5 cols: Target KOL + Template Editor */}
          <section className="lg:col-span-5 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              建联对象与模板配置
            </h3>

            <label className="block space-y-1 text-xs">
              <span className="text-slate-500 dark:text-slate-400">选择达人</span>
              <select
                value={activeOutreachKol?.id || ''}
                onChange={(e) => {
                  setOutreachKolId(e.target.value);
                  setDraftSubjectOverride(null);
                  setDraftBodyOverride(null);
                  setSendConfirmed(false);
                }}
                className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
              >
                {creators.length === 0 ? (
                  <option value="">请先添加达人到达人库</option>
                ) : (
                  creators.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nickname} ({PLATFORM_LABEL_MAP[c.platform]}) —{' '}
                      {KOL_STAGE_LABELS[c.stage]}
                    </option>
                  ))
                )}
              </select>
            </label>

            <div className="space-y-2.5 text-xs">
              <label className="block space-y-1">
                <span className="text-slate-500 dark:text-slate-400">
                  推广产品/项目名（替换 {'{{product}}'}）
                </span>
                <input
                  type="text"
                  value={outreachVars.product}
                  onChange={(e) => {
                    setOutreachVars((v) => ({ ...v, product: e.target.value }));
                    setDraftSubjectOverride(null);
                    setDraftBodyOverride(null);
                  }}
                  placeholder="如 Nexus 全域运营工作台"
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-500 dark:text-slate-400">
                  合作权益与预算（替换 {'{{offer}}'}）
                </span>
                <input
                  type="text"
                  value={outreachVars.offer}
                  onChange={(e) => {
                    setOutreachVars((v) => ({ ...v, offer: e.target.value }));
                    setDraftSubjectOverride(null);
                    setDraftBodyOverride(null);
                  }}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-500 dark:text-slate-400">
                  发件人署名（替换 {'{{sender}}'}）
                </span>
                <input
                  type="text"
                  value={outreachVars.sender}
                  onChange={(e) => {
                    setOutreachVars((v) => ({ ...v, sender: e.target.value }));
                    setDraftSubjectOverride(null);
                    setDraftBodyOverride(null);
                  }}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
                />
              </label>
            </div>

            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  中/英文建联模板
                </span>
                {activeTemplate && !editingTemplate && (
                  <button
                    type="button"
                    onClick={() => {
                      setTplSubjectEdit(activeTemplate.subject);
                      setTplBodyEdit(activeTemplate.body);
                      setEditingTemplate(true);
                    }}
                    className="text-xs text-blue-700 dark:text-blue-400 hover:underline"
                  >
                    编辑当前模板
                  </button>
                )}
              </div>

              <div className="space-y-1.5">
                {templates.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setSelectedTemplateId(t.id);
                      setEditingTemplate(false);
                      setDraftSubjectOverride(null);
                      setDraftBodyOverride(null);
                      setSendConfirmed(false);
                    }}
                    className={`w-full text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
                      activeTemplate?.id === t.id
                        ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30 text-blue-800 dark:text-blue-200'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <div className="font-medium">{t.name}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {t.stageLabel} · {t.language === 'en' ? 'English' : '简体中文'}
                    </div>
                  </button>
                ))}
              </div>

              {editingTemplate && activeTemplate && (
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                  <input
                    value={tplSubjectEdit}
                    onChange={(e) => setTplSubjectEdit(e.target.value)}
                    className="w-full h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131924]"
                  />
                  <textarea
                    rows={5}
                    value={tplBodyEdit}
                    onChange={(e) => setTplBodyEdit(e.target.value)}
                    className="w-full p-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131924]"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingTemplate(false)}
                      className="h-8 px-3 rounded border border-slate-200 dark:border-slate-700"
                    >
                      取消
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveTemplateEdit}
                      className="h-8 px-3 rounded bg-blue-700 text-white font-medium"
                    >
                      保存模板
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Right 7 cols: Preview-Before-Send + History */}
          <section className="lg:col-span-7 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  发送前预览与人工确认
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  遵循「先预览确认、再外发」机制，防止误发与错误称呼。
                </p>
              </div>
              <button
                type="button"
                disabled={!activeOutreachKol || draftAiLoading}
                onClick={handleAiDraftOutreach}
                className="h-8 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {draftAiLoading ? '定制中…' : 'AI 结合真实作品定制'}
              </button>
            </div>

            {draftAiError && (
              <p className="text-xs text-rose-600 dark:text-rose-400">{draftAiError}</p>
            )}

            {activeOutreachKol ? (
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-xs flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-slate-500">收件达人：</span>
                  <strong className="text-slate-900 dark:text-slate-100">
                    {activeOutreachKol.nickname}
                  </strong>{' '}
                  <span className="font-mono text-slate-500">
                    ({PLATFORM_LABEL_MAP[activeOutreachKol.platform]})
                  </span>
                </div>
                <div className="font-mono">
                  {activeOutreachKol.email ? (
                    <span className="text-emerald-700 dark:text-emerald-400">
                      邮箱：{activeOutreachKol.email}
                    </span>
                  ) : (
                    <span className="text-amber-700 dark:text-amber-300">
                      暂无公开邮箱（可复制私信或在达人库补充）
                    </span>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-xs text-amber-800 dark:text-amber-300">
                达人库暂无达人，当前为模板预览。请先在「智能找达人」收入达人后再记录建联。
              </div>
            )}

            <div className="space-y-2.5 text-xs">
              <label className="block space-y-1">
                <span className="text-slate-500 dark:text-slate-400">邀约主题</span>
                <input
                  type="text"
                  value={renderedOutreach.subject}
                  onChange={(e) => setDraftSubjectOverride(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-slate-500 dark:text-slate-400">邀约正文</span>
                <textarea
                  rows={8}
                  value={renderedOutreach.body}
                  onChange={(e) => setDraftBodyOverride(e.target.value)}
                  className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 leading-relaxed"
                />
              </label>
            </div>

            <label className="flex items-center gap-2 p-3 rounded-lg bg-blue-50/60 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 text-xs text-slate-800 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={sendConfirmed}
                onChange={(e) => setSendConfirmed(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>我已人工核对收件人昵称、作品引用与合作权益，确认执行外发并记录跟进</span>
            </label>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleCopyOutreach}
                className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Copy className="w-3.5 h-3.5" />
                复制主题与正文
              </button>
              {activeOutreachKol?.email && sendConfirmed && (
                <a
                  href={`mailto:${encodeURIComponent(
                    activeOutreachKol.email
                  )}?subject=${encodeURIComponent(
                    renderedOutreach.subject
                  )}&body=${encodeURIComponent(renderedOutreach.body)}`}
                  className="h-9 px-3.5 rounded-lg border border-blue-600 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40 text-xs font-medium inline-flex items-center gap-1.5"
                >
                  <Mail className="w-3.5 h-3.5" />
                  唤起邮件客户端
                </a>
              )}
              <button
                type="button"
                disabled={!activeOutreachKol || !sendConfirmed}
                onClick={handleMarkOutreached}
                className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-40 text-white text-xs font-medium inline-flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                标记已建联并推进阶段
              </button>
            </div>

            {/* Outreach Timeline */}
            {activeOutreachKol && (
              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
                <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-slate-400" />
                  {activeOutreachKol.nickname} 的建联跟进记录（
                  {activeOutreachKol.outreachHistory.length}）
                </h4>
                {activeOutreachKol.outreachHistory.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    尚未发起建联，勾选上方确认框并点击「标记已建联并推进阶段」即可记录。
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {activeOutreachKol.outreachHistory.map((rec) => (
                      <li
                        key={rec.id}
                        className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                            {rec.subject}
                          </div>
                          <div className="text-[11px] text-slate-500 font-mono mt-0.5">
                            {rec.sentAt.slice(0, 16).replace('T', ' ')} ·{' '}
                            {rec.channel === 'email' ? '邮件' : '站内私信'}
                          </div>
                        </div>
                        <select
                          aria-label="更新建联回复状态"
                          value={rec.status}
                          onChange={(e) =>
                            handleUpdateOutreachStatus(
                              activeOutreachKol,
                              rec.id,
                              e.target.value as KolOutreachRecord['status']
                            )
                          }
                          className="h-8 px-2 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs shrink-0"
                        >
                          <option value="sent">已发送待复</option>
                          <option value="followed_up">已二次跟进</option>
                          <option value="replied">达人已回复</option>
                          <option value="confirmed">已确认档期</option>
                        </select>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==================== TAB 4: PLACEMENTS & ROI ==================== */}
      {tab === 'placements' && (
        <div className="space-y-5">
          {/* Aggregate ROI KPIs */}
          <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            <EvalStat label="追踪投放作品" value={String(placementSummary.count)} />
            <EvalStat
              label="总投放费用"
              value={placementSummary.totalFee.toLocaleString()}
              sub={`总成交额 ${placementSummary.totalRevenue.toLocaleString()}`}
            />
            <EvalStat
              label="累计总曝光"
              value={formatCompactNumber(placementSummary.totalViews)}
              sub={`总互动 ${formatCompactNumber(placementSummary.totalEngagements)}`}
            />
            <EvalStat
              label="综合 CPM / CPE"
              value={String(placementSummary.blendedCpm)}
              sub={`CPE ${placementSummary.blendedCpe}`}
            />
            <EvalStat
              label="综合投放 ROI"
              value={
                placementSummary.roiPct != null
                  ? `${placementSummary.roiPct > 0 ? '+' : ''}${placementSummary.roiPct}%`
                  : '—'
              }
              sub={`转化 ${placementSummary.totalConversions} 单`}
            />
          </section>

          {/* Add Placement Form */}
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              录入合作投放作品与真实表现数据
            </h3>
            <form
              onSubmit={handleSubmitPlacement}
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs"
            >
              <select
                aria-label="关联达人库账号"
                value={placementForm.kolId}
                onChange={(e) => {
                  const kol = creators.find((c) => c.id === e.target.value);
                  if (kol) {
                    setPlacementForm((f) => ({
                      ...f,
                      kolId: kol.id,
                      kolName: kol.nickname,
                      platform: kol.platform,
                      campaignTag: kol.campaignTag || f.campaignTag,
                      fee: kol.quoteAmount ? String(kol.quoteAmount) : f.fee,
                      currency: kol.currency,
                    }));
                  } else {
                    setPlacementForm((f) => ({ ...f, kolId: '' }));
                  }
                }}
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
              >
                <option value="">关联达人库（可选）</option>
                {creators.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nickname} ({PLATFORM_LABEL_MAP[c.platform]})
                  </option>
                ))}
              </select>
              <input
                required
                placeholder="达人名称 *"
                value={placementForm.kolName}
                onChange={(e) =>
                  setPlacementForm((f) => ({ ...f, kolName: e.target.value }))
                }
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
              />
              <select
                value={placementForm.platform}
                onChange={(e) =>
                  setPlacementForm((f) => ({
                    ...f,
                    platform: e.target.value as KolPlatform,
                  }))
                }
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
              >
                {KOL_PLATFORMS.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
              </select>
              <input
                placeholder="活动标签（如 Q4_Launch）"
                value={placementForm.campaignTag}
                onChange={(e) =>
                  setPlacementForm((f) => ({ ...f, campaignTag: e.target.value }))
                }
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
              />
              <input
                required
                placeholder="投放作品标题 *"
                value={placementForm.title}
                onChange={(e) =>
                  setPlacementForm((f) => ({ ...f, title: e.target.value }))
                }
                className="sm:col-span-2 h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
              />
              <input
                placeholder="作品链接（可选）"
                value={placementForm.postUrl}
                onChange={(e) =>
                  setPlacementForm((f) => ({ ...f, postUrl: e.target.value }))
                }
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
              />
              <input
                type="date"
                value={placementForm.publishedDate}
                onChange={(e) =>
                  setPlacementForm((f) => ({ ...f, publishedDate: e.target.value }))
                }
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] font-mono"
              />
              <div className="flex gap-1.5">
                <input
                  type="number"
                  min={0}
                  placeholder="商单费用"
                  value={placementForm.fee}
                  onChange={(e) =>
                    setPlacementForm((f) => ({ ...f, fee: e.target.value }))
                  }
                  className="flex-1 h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] font-mono"
                />
                <select
                  value={placementForm.currency}
                  onChange={(e) =>
                    setPlacementForm((f) => ({
                      ...f,
                      currency: e.target.value as 'CNY' | 'USD',
                    }))
                  }
                  className="w-20 h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17]"
                >
                  <option value="CNY">CNY</option>
                  <option value="USD">USD</option>
                </select>
              </div>
              <input
                type="number"
                min={0}
                placeholder="播放/阅读量"
                value={placementForm.views}
                onChange={(e) =>
                  setPlacementForm((f) => ({ ...f, views: e.target.value }))
                }
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] font-mono"
              />
              <input
                type="number"
                min={0}
                placeholder="点赞数"
                value={placementForm.likes}
                onChange={(e) =>
                  setPlacementForm((f) => ({ ...f, likes: e.target.value }))
                }
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] font-mono"
              />
              <input
                type="number"
                min={0}
                placeholder="评论数"
                value={placementForm.comments}
                onChange={(e) =>
                  setPlacementForm((f) => ({ ...f, comments: e.target.value }))
                }
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] font-mono"
              />
              <input
                type="number"
                min={0}
                placeholder="转发/分享"
                value={placementForm.shares}
                onChange={(e) =>
                  setPlacementForm((f) => ({ ...f, shares: e.target.value }))
                }
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] font-mono"
              />
              <input
                type="number"
                min={0}
                placeholder="归因转化数"
                value={placementForm.conversions}
                onChange={(e) =>
                  setPlacementForm((f) => ({ ...f, conversions: e.target.value }))
                }
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] font-mono"
              />
              <input
                type="number"
                min={0}
                placeholder="归因成交额"
                value={placementForm.revenue}
                onChange={(e) =>
                  setPlacementForm((f) => ({ ...f, revenue: e.target.value }))
                }
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] font-mono"
              />
              <button
                type="submit"
                className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-medium"
              >
                录入投放记录
              </button>
            </form>
          </section>

          {/* Placements Table */}
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              已追踪投放作品明细
            </h3>
            {placements.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
                暂无投放作品记录，请在上方录入合作发布后的真实播放、互动与归因成交数据。
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2 pr-3 font-medium">达人 / 作品</th>
                      <th className="py-2 px-2 font-medium">费用</th>
                      <th className="py-2 px-2 font-medium">曝光</th>
                      <th className="py-2 px-2 font-medium">总互动</th>
                      <th className="py-2 px-2 font-medium">CPM / CPE</th>
                      <th className="py-2 px-2 font-medium">归因成交 / ROI</th>
                      <th className="py-2 pl-2 text-right font-medium">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {placements.map((p) => {
                      const eng = p.likes + p.comments + p.shares;
                      const cpm =
                        p.views > 0 ? ((p.fee / p.views) * 1000).toFixed(2) : '—';
                      const cpe = eng > 0 ? (p.fee / eng).toFixed(2) : '—';
                      const roi =
                        p.fee > 0
                          ? `${(((p.revenue - p.fee) / p.fee) * 100).toFixed(1)}%`
                          : '—';
                      const href = sanitizeExternalHref(p.postUrl);
                      const isEditing = editingPlacementId === p.id;
                      return (
                        <tr key={p.id}>
                          <td className="py-2.5 pr-3 max-w-[260px]">
                            <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                              {href ? (
                                <a
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="hover:text-blue-700 dark:hover:text-blue-400 inline-flex items-center gap-1"
                                >
                                  <span className="truncate">{p.title}</span>
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                </a>
                              ) : (
                                p.title
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {p.kolName} · {PLATFORM_LABEL_MAP[p.platform]} ·{' '}
                              {p.publishedDate}
                              {p.campaignTag ? ` · #${p.campaignTag}` : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-2 font-mono tabular-nums whitespace-nowrap">
                            {currencySymbol(p.currency)}
                            {p.fee.toLocaleString()}
                          </td>
                          <td className="py-2.5 px-2 font-mono tabular-nums">
                            {isEditing ? (
                              <input
                                type="number"
                                min={0}
                                value={editingPlacementMetrics.views}
                                onChange={(e) =>
                                  setEditingPlacementMetrics((m) => ({
                                    ...m,
                                    views: Number(e.target.value) || 0,
                                  }))
                                }
                                className="w-20 h-7 px-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                              />
                            ) : (
                              formatCompactNumber(p.views)
                            )}
                          </td>
                          <td className="py-2.5 px-2 font-mono tabular-nums">
                            {isEditing ? (
                              <input
                                type="number"
                                min={0}
                                value={editingPlacementMetrics.likes}
                                onChange={(e) =>
                                  setEditingPlacementMetrics((m) => ({
                                    ...m,
                                    likes: Number(e.target.value) || 0,
                                  }))
                                }
                                className="w-16 h-7 px-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                              />
                            ) : (
                              formatCompactNumber(eng)
                            )}
                          </td>
                          <td className="py-2.5 px-2 font-mono tabular-nums whitespace-nowrap">
                            {cpm} / {cpe}
                          </td>
                          <td className="py-2.5 px-2 font-mono tabular-nums whitespace-nowrap">
                            {isEditing ? (
                              <input
                                type="number"
                                min={0}
                                value={editingPlacementMetrics.revenue}
                                onChange={(e) =>
                                  setEditingPlacementMetrics((m) => ({
                                    ...m,
                                    revenue: Number(e.target.value) || 0,
                                  }))
                                }
                                className="w-20 h-7 px-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17]"
                              />
                            ) : (
                              <>
                                {currencySymbol(p.currency)}
                                {p.revenue.toLocaleString()} ({roi})
                              </>
                            )}
                          </td>
                          <td className="py-2.5 pl-2 text-right whitespace-nowrap space-x-1.5">
                            {isEditing ? (
                              <button
                                type="button"
                                onClick={() => {
                                  onUpdatePlacement({
                                    ...p,
                                    views: editingPlacementMetrics.views,
                                    likes: editingPlacementMetrics.likes,
                                    comments: editingPlacementMetrics.comments,
                                    shares: editingPlacementMetrics.shares,
                                    conversions: editingPlacementMetrics.conversions,
                                    revenue: editingPlacementMetrics.revenue,
                                  });
                                  setEditingPlacementId(null);
                                  flashNotice('投放数据已更新');
                                }}
                                className="text-blue-700 dark:text-blue-400 font-medium hover:underline"
                              >
                                保存
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingPlacementId(p.id);
                                  setEditingPlacementMetrics({
                                    views: p.views,
                                    likes: p.likes,
                                    comments: p.comments,
                                    shares: p.shares,
                                    conversions: p.conversions,
                                    revenue: p.revenue,
                                  });
                                }}
                                className="text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400"
                              >
                                更新数据
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onDeletePlacement(p.id)}
                              className="text-slate-400 hover:text-rose-600"
                            >
                              删除
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function EvalStat({
  label,
  value,
  sub,
}: {
  label: string;
  value: string;
  sub?: string;
}) {
  return (
    <div className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]/60">
      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{label}</div>
      <div className="text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
        {value}
      </div>
      {sub && (
        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate mt-0.5">
          {sub}
        </div>
      )}
    </div>
  );
}

function AuthenticityBanner({
  evaluation,
}: {
  evaluation: ReturnType<typeof evaluateKolMetrics>;
}) {
  const styles =
    evaluation.authenticityLevel === 'healthy'
      ? {
          box: 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300',
          title: '真粉与分发质量评估：健康',
          Icon: ShieldCheck,
        }
      : evaluation.authenticityLevel === 'caution'
      ? {
          box: 'bg-amber-50/70 dark:bg-amber-950/25 border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-300',
          title: '真粉与分发质量评估：需谨慎核价',
          Icon: AlertTriangle,
        }
      : evaluation.authenticityLevel === 'high_risk'
      ? {
          box: 'bg-rose-50/70 dark:bg-rose-950/25 border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-300',
          title: '真粉与分发质量评估：高风险预警',
          Icon: AlertTriangle,
        }
      : {
          box: 'bg-slate-50 dark:bg-[#0B0F17] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300',
          title: '真粉与分发质量评估：样本待补充',
          Icon: Info,
        };

  const Icon = styles.Icon;
  return (
    <div className={`p-3 rounded-lg border text-xs space-y-1 ${styles.box}`}>
      <div className="font-semibold flex items-center gap-1.5">
        <Icon className="w-3.5 h-3.5 shrink-0" />
        {styles.title}
      </div>
      <ul className="space-y-0.5 pl-5 list-disc">
        {evaluation.authenticityNotes.map((n, idx) => (
          <li key={idx}>{n}</li>
        ))}
      </ul>
    </div>
  );
}

function LookupResultCard({
  profile,
  isSaved,
  onSave,
}: {
  profile: DiscoveredKolProfile;
  isSaved: boolean;
  onSave: () => void;
}) {
  const evaluation = evaluateKolMetrics({
    followers: profile.followers,
    recentWorks: profile.recentWorks,
    fallbackMedianViews: profile.medianViews,
    fallbackMedianLikes: profile.medianLikes,
  });
  const href = sanitizeExternalHref(profile.profileUrl);
  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {profile.nickname}
            </h4>
            <span className="text-xs font-mono text-slate-500">
              {formatHandleDisplay(profile.handle)}
            </span>
            <span className="text-[11px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
              {PLATFORM_LABEL_MAP[profile.platform]}
            </span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            数据来源：{profile.sourceLabel}
            {href && (
              <>
                {' · '}
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-700 dark:text-blue-400 hover:underline"
                >
                  打开原主页
                </a>
              </>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onSave}
          className={`h-8 px-3 rounded-lg text-xs font-medium inline-flex items-center gap-1 shrink-0 ${
            isSaved
              ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/60'
              : 'bg-blue-700 hover:bg-blue-800 text-white'
          }`}
        >
          {isSaved ? (
            <>
              <Check className="w-3.5 h-3.5" />
              更新达人库
            </>
          ) : (
            <>
              <Plus className="w-3.5 h-3.5" />
              收入达人库
            </>
          )}
        </button>
      </div>

      {profile.bio && (
        <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-3">
          {profile.bio}
        </p>
      )}

      <div className="grid grid-cols-2 gap-2">
        <EvalStat label="粉丝数" value={fmtNumOrMissing(profile.followers)} />
        <EvalStat
          label={`中位数播放（${evaluation.sampleSize} 条）`}
          value={fmtNumOrMissing(evaluation.medianViews)}
        />
        <EvalStat label="中位数点赞" value={fmtNumOrMissing(evaluation.medianLikes)} />
        <EvalStat
          label="互动率 / 播粉比"
          value={
            evaluation.engagementRatePct != null
              ? `${evaluation.engagementRatePct}%`
              : '待补充'
          }
          sub={
            evaluation.viewToFollowerRatioPct != null
              ? `V/F ${evaluation.viewToFollowerRatioPct}%`
              : undefined
          }
        />
      </div>

      {profile.email && (
        <div className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
          提取到公开邮箱：{profile.email}
        </div>
      )}

      <AuthenticityBanner evaluation={evaluation} />

      {profile.recentWorks.length > 0 && (
        <div className="space-y-1">
          <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            近期公开作品（展示前 5 条，共 {profile.recentWorks.length} 条）
          </div>
          <ul className="space-y-1 text-xs">
            {profile.recentWorks.slice(0, 5).map((w) => {
              const wHref = sanitizeExternalHref(w.url);
              return (
                <li key={w.id} className="flex items-center justify-between gap-2">
                  {wHref ? (
                    <a
                      href={wHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="truncate text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-400"
                    >
                      {w.title}
                    </a>
                  ) : (
                    <span className="truncate text-slate-700 dark:text-slate-200">
                      {w.title}
                    </span>
                  )}
                  <span className="font-mono text-[11px] text-slate-500 shrink-0">
                    {fmtNumOrMissing(w.views)} 播
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
