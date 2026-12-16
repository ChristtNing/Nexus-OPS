'use client';

import React, { useState, useEffect, useMemo } from 'react';
import {
  Wand2,
  Copy,
  Check,
  ExternalLink,
  AlertTriangle,
  CheckCircle2,
  Link2,
  Loader2,
  CalendarPlus,
  Code2,
  ShieldAlert,
  ShieldCheck,
  Send,
  UserCheck,
  Sparkles,
} from 'lucide-react';
import { PUBLISH_PLATFORMS } from '@/lib/catalog';
import { runLocalComplianceCheck } from '@/lib/compliance';
import {
  buildUtmUrl,
  formatWechatHtml,
  validatePublishPayload,
} from '@/lib/ops-logic';
import { sanitizeExternalHref } from '@/lib/security';
import type {
  ComplianceReport,
  ManagedAccount,
  OutputArtifact,
  PersonaProfile,
} from '@/lib/types';

interface PublishViewProps {
  outputs: OutputArtifact[];
  accounts: ManagedAccount[];
  activeCredentialIds: string[];
  activePersona: PersonaProfile;
  initialDraft?: { title: string; body: string } | null;
  initialTargetAccountId?: string;
  initialPlatformKey?: string;
  onConsumeInitialDraft?: () => void;
  onConsumeInitialTarget?: () => void;
  onSchedulePublished: (title: string, platformLabel: string) => void;
  onRecordDirectPublish: (record: {
    accountId?: string;
    externalPostId?: string;
    title: string;
    platformLabel: string;
    postUrl: string;
  }) => void;
  onNavigateAccounts: () => void;
}

export function PublishView({
  outputs,
  accounts,
  activeCredentialIds,
  activePersona,
  initialDraft,
  initialTargetAccountId,
  initialPlatformKey,
  onConsumeInitialDraft,
  onConsumeInitialTarget,
  onSchedulePublished,
  onRecordDirectPublish,
  onNavigateAccounts,
}: PublishViewProps) {
  const [platformKey, setPlatformKey] = useState('xiaohongshu');
  const [selectedAccountId, setSelectedAccountId] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [adapting, setAdapting] = useState(false);
  const [adaptError, setAdaptError] = useState('');
  const [copiedText, setCopiedText] = useState(false);
  const [copiedHtml, setCopiedHtml] = useState(false);
  const [wechatTheme, setWechatTheme] = useState<'editorial' | 'cobalt' | 'minimal'>('cobalt');
  const [loggedMsg, setLoggedMsg] = useState('');

  // Compliance AI deep audit state
  const [auditing, setAuditing] = useState(false);
  const [aiCompliance, setAiCompliance] = useState<{
    review?: string;
    safeTitle?: string;
    safeBody?: string;
  } | null>(null);
  const [auditError, setAuditError] = useState('');

  // Direct Publish state
  const [publishing, setPublishing] = useState(false);
  const [forcePublish, setForcePublish] = useState(false);
  const [publishError, setPublishError] = useState('');
  const [publishSuccess, setPublishSuccess] = useState<{
    message: string;
    url: string;
  } | null>(null);

  // UTM Builder state
  const [utmBase, setUtmBase] = useState('');
  const [utmCampaign, setUtmCampaign] = useState('');
  const [utmMedium, setUtmMedium] = useState('social');
  const [copiedUtm, setCopiedUtm] = useState(false);

  useEffect(() => {
    if (initialDraft) {
      setTitle(initialDraft.title);
      setBody(initialDraft.body);
      onConsumeInitialDraft?.();
    }
  }, [initialDraft, onConsumeInitialDraft]);

  useEffect(() => {
    if (initialPlatformKey) {
      setPlatformKey(initialPlatformKey);
    }
    if (initialTargetAccountId) {
      setSelectedAccountId(initialTargetAccountId);
    }
    if (initialPlatformKey || initialTargetAccountId) {
      onConsumeInitialTarget?.();
    }
  }, [initialPlatformKey, initialTargetAccountId, onConsumeInitialTarget]);

  const tags = useMemo(
    () =>
      tagsInput
        .split(/[,，\s#]+/)
        .map((t) => t.trim())
        .filter(Boolean),
    [tagsInput]
  );

  const validation = useMemo(
    () => validatePublishPayload(platformKey, title, body, tags),
    [platformKey, title, body, tags]
  );

  const localCompliance: ComplianceReport = useMemo(
    () =>
      runLocalComplianceCheck({
        platformKey,
        title,
        body,
        tags,
      }),
    [platformKey, title, body, tags]
  );

  const platform = validation.platform;

  const matchingAccounts = useMemo(() => {
    return accounts.filter(
      (a) =>
        a.platformKey === platformKey ||
        a.platform === platform.label ||
        a.connectorType === 'webhook'
    );
  }, [accounts, platformKey, platform.label]);

  const selectedAccount = useMemo(
    () => accounts.find((a) => a.id === selectedAccountId) ?? null,
    [accounts, selectedAccountId]
  );

  const canLiveDirectPublish = Boolean(
    selectedAccount &&
      selectedAccount.canDirectPublish &&
      activeCredentialIds.includes(selectedAccount.id)
  );

  const utmResult = useMemo(() => {
    if (!utmBase.trim()) return null;
    return buildUtmUrl(utmBase.trim(), {
      source: platform.key,
      medium: utmMedium,
      campaign: utmCampaign,
    });
  }, [utmBase, platform.key, utmMedium, utmCampaign]);

  const handleAiAdapt = async () => {
    if (!body.trim()) {
      setAdaptError('请先在正文区域输入或导入母稿，再进行目标平台一键适配');
      return;
    }
    setAdaptError('');
    setAdapting(true);
    try {
      const res = await fetch('/api/ai/adapt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourceTitle: title,
          sourceContent: body,
          targetPlatformKey: platformKey,
          persona: activePersona,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '改写失败');
      if (data.title) setTitle(data.title);
      if (data.body) setBody(data.body);
      if (Array.isArray(data.tags) && data.tags.length > 0) {
        setTagsInput(data.tags.join(' '));
      }
      setAiCompliance(null);
    } catch (err) {
      setAdaptError(err instanceof Error ? err.message : 'AI 适配失败');
    } finally {
      setAdapting(false);
    }
  };

  const handleDeepComplianceAudit = async () => {
    if (!title.trim() && !body.trim()) {
      setAuditError('请先输入待检测的标题或正文内容');
      return;
    }
    setAuditError('');
    setAuditing(true);
    try {
      const res = await fetch('/api/ai/compliance', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platformKey,
          title,
          content: body,
          tags,
          deepAudit: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '深度违规检测失败');
      setAiCompliance({
        review: data.aiReview,
        safeTitle: data.aiSafeTitle,
        safeBody: data.aiSafeBody,
      });
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : '深度违规检测失败');
    } finally {
      setAuditing(false);
    }
  };

  const handleDirectPublish = async () => {
    setPublishError('');
    setPublishSuccess(null);

    if (!selectedAccount) {
      setPublishError('请先在右侧选择一个已在账号库绑定的目标账号');
      return;
    }
    if (!body.trim()) {
      setPublishError('发布正文不能为空');
      return;
    }
    if (localCompliance.riskLevel === 'high' && !forcePublish) {
      setPublishError('当前内容命中高危违规项，请先修正违规词（或点击 AI 合规安全改写），确认无误后再发布。');
      return;
    }

    setPublishing(true);
    try {
      const res = await fetch('/api/publish/direct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          accountId: selectedAccount.id,
          platformKey,
          title,
          content: body,
          tags,
          wechatTheme,
          forcePublish,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || '直发失败');
      }

      const publishedUrl = sanitizeExternalHref(data.publishedUrl) || '';
      setPublishSuccess({
        message: data.platformMessage || `已成功发布至 ${selectedAccount.handle}`,
        url: publishedUrl,
      });
      onRecordDirectPublish({
        accountId: selectedAccount.id,
        externalPostId: data.externalPostId,
        title: title.trim() || body.trim().slice(0, 48),
        platformLabel: selectedAccount.platform || platform.label,
        postUrl: publishedUrl,
      });
    } catch (err) {
      setPublishError(err instanceof Error ? err.message : '直发失败，请稍后重试');
    } finally {
      setPublishing(false);
    }
  };

  const formattedPlainPost = [
    title.trim(),
    body.trim(),
    tags.length > 0 ? tags.map((t) => `#${t}`).join(' ') : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const handleCopyPost = async () => {
    if (!formattedPlainPost) return;
    try {
      await navigator.clipboard.writeText(formattedPlainPost);
      setCopiedText(true);
      setTimeout(() => setCopiedText(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleCopyWechatHtml = async () => {
    const html = formatWechatHtml(title, body, wechatTheme);
    try {
      await navigator.clipboard.writeText(html);
      setCopiedHtml(true);
      setTimeout(() => setCopiedHtml(false), 1800);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="space-y-6">
      {/* Platform Selector Strip (17 Domestic & Overseas Platforms) */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            全域 {PUBLISH_PLATFORMS.length} 平台合规检测与直发中心
          </h2>
          {outputs.length > 0 && (
            <select
              aria-label="从内容库导入母稿"
              defaultValue=""
              onChange={(e) => {
                const found = outputs.find((o) => o.id === e.target.value);
                if (found) {
                  setTitle(found.title);
                  setBody(found.content);
                }
              }}
              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
            >
              <option value="" disabled>
                从内容库导入母稿…
              </option>
              {outputs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.title}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {PUBLISH_PLATFORMS.map((p) => {
            const active = p.key === platformKey;
            return (
              <button
                key={p.key}
                type="button"
                onClick={() => {
                  setPlatformKey(p.key);
                  setPublishError('');
                  setPublishSuccess(null);
                  setAiCompliance(null);
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 border ${
                  active
                    ? 'bg-blue-700 text-white border-blue-700'
                    : 'bg-slate-50 dark:bg-[#0B0F17] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-blue-500/40'
                }`}
              >
                {p.label}
                <span className="ml-1 opacity-70 text-[10px]">
                  {p.region === 'overseas' ? '海外' : '国内'}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main 2-Column Publisher Workbench */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left Editor */}
        <section className="xl:col-span-7 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                当前目标：{platform.label}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {platform.hint}
              </p>
            </div>
            <button
              type="button"
              disabled={adapting}
              onClick={handleAiAdapt}
              className="h-9 px-3.5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {adapting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Wand2 className="w-3.5 h-3.5" />}
              AI 按该平台规范改写
            </button>
          </div>

          {adaptError && (
            <p className="text-xs text-red-600 dark:text-red-400" role="alert">
              {adaptError}
            </p>
          )}

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="pub-title" className="font-medium text-slate-700 dark:text-slate-300">
                标题
              </label>
              <span
                className={`font-mono tabular-nums ${
                  !validation.titleValid ? 'text-red-600 font-semibold' : 'text-slate-400'
                }`}
              >
                {validation.titleLength}
                {platform.titleLimit ? ` / ${platform.titleLimit}` : ' 字'}
              </span>
            </div>
            <input
              id="pub-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={`输入适配 ${platform.label} 的标题`}
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="pub-body" className="font-medium text-slate-700 dark:text-slate-300">
                正文内容
              </label>
              <span
                className={`font-mono tabular-nums ${
                  validation.bodyLength > platform.bodyLimit
                    ? 'text-red-600 font-semibold'
                    : 'text-slate-400'
                }`}
              >
                {validation.bodyLength} / {platform.bodyLimit}
              </span>
            </div>
            <textarea
              id="pub-body"
              rows={12}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="在此编写、粘贴或从内容库导入正文，系统将实时执行广告法、导流词与平台限流违规检测…"
              className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm leading-relaxed"
            />
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <label htmlFor="pub-tags" className="font-medium text-slate-700 dark:text-slate-300">
                话题标签（空格或逗号分隔）
              </label>
              <span
                className={`font-mono tabular-nums ${
                  !validation.tagsValid ? 'text-amber-600 font-semibold' : 'text-slate-400'
                }`}
              >
                {validation.tagsCount} / {platform.maxTags}
              </span>
            </div>
            <input
              id="pub-tags"
              type="text"
              value={tagsInput}
              onChange={(e) => setTagsInput(e.target.value)}
              placeholder="例如：内容运营 效率工具 热点分析"
              className="w-full h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm"
            />
          </div>
        </section>

        {/* Right Column: Compliance Check + Bound Account Direct Publish + WeChat HTML + UTM */}
        <div className="xl:col-span-5 space-y-5">
          {/* 1. Real-time Violation & Compliance Detection */}
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                {localCompliance.riskLevel === 'high' ? (
                  <ShieldAlert className="w-4 h-4 text-red-600" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                )}
                发布前违规与限流检测
              </h3>
              <span
                className={`text-xs font-mono font-semibold tabular-nums ${
                  localCompliance.score >= 85
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : localCompliance.score >= 60
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-red-600 dark:text-red-400'
                }`}
              >
                合规分 {localCompliance.score} / 100
              </span>
            </div>

            {!title.trim() && !body.trim() ? (
              <p className="text-xs text-slate-400">
                输入标题或正文后，将自动实时检测《广告法》极限词、平台站外导流词、夸大收益/功效承诺、隐私泄露与字数上限。
              </p>
            ) : localCompliance.findings.length === 0 ? (
              <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 rounded-lg px-3 py-2.5">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>规则库初检通过：未命中广告法极限词、导流敏感词或字数超限。</span>
              </div>
            ) : (
              <ul className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {localCompliance.findings.map((f) => (
                  <li
                    key={f.id}
                    className={`rounded-lg border px-3 py-2 text-xs space-y-1 ${
                      f.severity === 'high'
                        ? 'border-red-200 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/30 text-red-800 dark:text-red-300'
                        : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-medium">
                      <span>
                        [{f.categoryLabel}] 命中「{f.matchedText}」
                      </span>
                      <span className="text-[10px] opacity-80">
                        {f.location === 'title' ? '标题' : f.location === 'tags' ? '标签' : '正文'}
                      </span>
                    </div>
                    <p className="opacity-90 leading-relaxed">{f.reason}</p>
                    <p className="text-[11px] opacity-80">建议：{f.suggestion}</p>
                  </li>
                ))}
              </ul>
            )}

            <button
              type="button"
              disabled={auditing || (!title.trim() && !body.trim())}
              onClick={handleDeepComplianceAudit}
              className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-slate-800 dark:text-slate-200 inline-flex items-center justify-center gap-1.5"
            >
              {auditing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />}
              AI 深度违规审查并生成安全改写版
            </button>

            {auditError && (
              <p className="text-xs text-red-600 dark:text-red-400" role="alert">
                {auditError}
              </p>
            )}

            {aiCompliance && (
              <div className="rounded-lg border border-blue-200 dark:border-blue-900/50 bg-blue-50/40 dark:bg-blue-950/20 p-3 space-y-2 text-xs">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  AI 深度合规建议：
                </div>
                <p className="whitespace-pre-wrap text-slate-700 dark:text-slate-300 leading-relaxed">
                  {aiCompliance.review}
                </p>
                {(aiCompliance.safeTitle || aiCompliance.safeBody) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (aiCompliance.safeTitle) setTitle(aiCompliance.safeTitle);
                      if (aiCompliance.safeBody) setBody(aiCompliance.safeBody);
                      setAiCompliance(null);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium"
                  >
                    一键应用合规安全改写版
                  </button>
                )}
              </div>
            )}
          </section>

          {/* 2. Direct Publish to Bound Account */}
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                直接发布到已绑定账号
              </h3>
              <button
                type="button"
                onClick={onNavigateAccounts}
                className="text-xs text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
              >
                去账号库绑定
              </button>
            </div>

            {accounts.length === 0 ? (
              <div className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-2">
                <p>账号库中暂无已绑定账号。绑定 Bluesky、Mastodon、DEV.to、微信公众号或自建发布网关后，可在此直接一键发布。</p>
                <button
                  type="button"
                  onClick={onNavigateAccounts}
                  className="text-blue-700 dark:text-blue-400 font-medium hover:underline"
                >
                  前往账号库登录绑定 →
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                <select
                  aria-label="选择发布目标账号"
                  value={selectedAccountId}
                  onChange={(e) => {
                    setSelectedAccountId(e.target.value);
                    setPublishError('');
                    setPublishSuccess(null);
                  }}
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
                >
                  <option value="">选择账号库中的目标账号…</option>
                  {matchingAccounts.length > 0 && (
                    <optgroup label={`匹配 ${platform.label} 的账号`}>
                      {matchingAccounts.map((acc) => {
                        const ready = acc.canDirectPublish && activeCredentialIds.includes(acc.id);
                        return (
                          <option key={acc.id} value={acc.id}>
                            {acc.platform} · {acc.handle} {ready ? '（支持 API 直发）' : '（后台直达模式）'}
                          </option>
                        );
                      })}
                    </optgroup>
                  )}
                  <optgroup label="全部已纳管账号">
                    {accounts.map((acc) => {
                      const ready = acc.canDirectPublish && activeCredentialIds.includes(acc.id);
                      return (
                        <option key={`all_${acc.id}`} value={acc.id}>
                          {acc.platform} · {acc.handle} {ready ? '（支持 API 直发）' : ''}
                        </option>
                      );
                    })}
                  </optgroup>
                </select>

                {selectedAccount && localCompliance.riskLevel === 'high' && (
                  <label className="flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={forcePublish}
                      onChange={(e) => setForcePublish(e.target.checked)}
                      className="rounded border-amber-400 text-blue-700"
                    />
                    已核实上述违规提示，仍确认强行发布
                  </label>
                )}

                {canLiveDirectPublish ? (
                  <button
                    type="button"
                    disabled={publishing || !body.trim()}
                    onClick={handleDirectPublish}
                    className="w-full h-10 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
                  >
                    {publishing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                    一键直发至 {selectedAccount?.handle}（自动入库监测）
                  </button>
                ) : selectedAccount ? (
                  <div className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1.5">
                    <div className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                      {selectedAccount.canDirectPublish
                        ? '该账号的登录发布授权已过期，请在账号库点击「重新验证」后再直发。'
                        : '该账号未配置直发 API 凭证，请使用下方「复制成品 + 前往创作后台」完成发布。'}
                    </div>
                  </div>
                ) : null}

                {publishError && (
                  <p className="text-xs text-red-600 dark:text-red-400" role="alert">
                    {publishError}
                  </p>
                )}

                {publishSuccess && (
                  <div className="text-xs text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 rounded-lg p-3 space-y-1">
                    <div className="font-medium">{publishSuccess.message}</div>
                    <div>已自动写入内容日历与账号库动态监测列表。</div>
                    {publishSuccess.url && (
                      <a
                        href={publishSuccess.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline font-medium"
                      >
                        查看已发布原帖
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                disabled={!formattedPlainPost}
                onClick={handleCopyPost}
                className="flex-1 h-9 px-3 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-50 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                {copiedText ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedText ? '已复制发布成品' : '复制完整成品'}
              </button>

              <a
                href={platform.studioUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                前往 {platform.label} 后台
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <button
              type="button"
              disabled={!title.trim() && !body.trim()}
              onClick={() => {
                const postTitle = title.trim() || body.trim().slice(0, 32);
                onSchedulePublished(postTitle, platform.label);
                onRecordDirectPublish({
                  accountId: selectedAccount?.id,
                  title: postTitle,
                  platformLabel: platform.label,
                  postUrl: '',
                });
                setLoggedMsg(`已写入今日内容日历并加入动态监测列表（${platform.label}）`);
                setTimeout(() => setLoggedMsg(''), 3000);
              }}
              className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5"
            >
              <CalendarPlus className="w-3.5 h-3.5" />
              标记已发布（同步日历并开启动态监测）
            </button>
            {loggedMsg && (
              <p className="text-xs text-emerald-700 dark:text-emerald-400">{loggedMsg}</p>
            )}
          </section>

          {/* WeChat OA Styled HTML Formatter */}
          {platform.supportsHtml && (
            <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                  <Code2 className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  公众号排版 HTML 生成器
                </h3>
                <select
                  aria-label="选择公众号排版主题"
                  value={wechatTheme}
                  onChange={(e) =>
                    setWechatTheme(e.target.value as 'editorial' | 'cobalt' | 'minimal')
                  }
                  className="h-8 px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
                >
                  <option value="cobalt">深蓝专业版</option>
                  <option value="editorial">墨绿杂志版</option>
                  <option value="minimal">极简黑白版</option>
                </select>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                自动将当前 Markdown 转成带内联样式的安全 HTML，可直接粘贴到公众号草稿箱，或绑定公众号后直接推送。
              </p>
              <button
                type="button"
                disabled={!body.trim()}
                onClick={handleCopyWechatHtml}
                className="w-full h-9 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
              >
                {copiedHtml ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedHtml ? '已复制排版 HTML 代码' : '复制公众号排版 HTML'}
              </button>
            </section>
          )}

          {/* UTM Attribution Link Builder */}
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
              <Link2 className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              推广归因 UTM 链接生成器
            </h3>
            <input
              type="url"
              aria-label="推广落地页 URL"
              placeholder="落地页链接（https://...）"
              value={utmBase}
              onChange={(e) => setUtmBase(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                aria-label="UTM Campaign 活动标识"
                placeholder="活动名 (utm_campaign)"
                value={utmCampaign}
                onChange={(e) => setUtmCampaign(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
              />
              <input
                type="text"
                aria-label="UTM Medium 媒介标识"
                placeholder="媒介 (utm_medium)"
                value={utmMedium}
                onChange={(e) => setUtmMedium(e.target.value)}
                className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
              />
            </div>
            {utmResult && (
              <div className="text-xs">
                {utmResult.ok && utmResult.url ? (
                  <div className="flex items-center gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                    <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate flex-1">
                      {utmResult.url}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(utmResult.url!);
                        setCopiedUtm(true);
                        setTimeout(() => setCopiedUtm(false), 1500);
                      }}
                      className="text-blue-700 dark:text-blue-400 font-medium shrink-0"
                    >
                      {copiedUtm ? '已复制' : '复制'}
                    </button>
                  </div>
                ) : (
                  <p className="text-red-600 dark:text-red-400">{utmResult.error}</p>
                )}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
