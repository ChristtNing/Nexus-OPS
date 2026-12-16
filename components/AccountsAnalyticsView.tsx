'use client';

import React, { useState, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Plus,
  Trash2,
  ExternalLink,
  BarChart3,
  Users,
  Sparkles,
  Loader2,
  RefreshCw,
  BellRing,
  CheckCircle2,
  Send,
  KeyRound,
  SlidersHorizontal,
  TrendingUp,
  ShieldCheck,
  AlertTriangle,
  Edit3,
} from 'lucide-react';
import { PUBLISH_PLATFORMS } from '@/lib/catalog';
import { computePerformanceSummary, formatCompactNumber } from '@/lib/ops-logic';
import { sanitizeExternalHref } from '@/lib/security';
import type {
  AccountConnectorType,
  AnomalyThresholdConfig,
  ContentAnomalyAlert,
  ManagedAccount,
  PerformanceLog,
  PersonaProfile,
} from '@/lib/types';

export interface SyncedAccountPayload {
  accountId: string;
  followers: number;
  postsCount: number;
  profileUrl?: string;
  externalId?: string;
  syncedAt: string;
  posts: Array<{
    externalPostId: string;
    title: string;
    publishedDate: string;
    views: number;
    likes: number;
    comments: number;
    saves: number;
    shares: number;
    postUrl: string;
  }>;
}

interface AccountsAnalyticsViewProps {
  accounts: ManagedAccount[];
  logs: PerformanceLog[];
  alerts: ContentAnomalyAlert[];
  thresholds: AnomalyThresholdConfig;
  autoSyncMinutes: number;
  activeCredentialIds: string[];
  activePersona: PersonaProfile;
  onCreateAccount: (
    acc: Omit<ManagedAccount, 'id' | 'createdAt' | 'updatedAt'>,
    fixedId?: string
  ) => void;
  onUpdateAccount: (acc: ManagedAccount) => void;
  onDeleteAccount: (id: string) => void;
  onCreateLog: (log: Omit<PerformanceLog, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdateLogMetrics: (
    logId: string,
    nextMetrics: {
      views: number;
      likes: number;
      comments: number;
      saves: number;
      shares: number;
    }
  ) => void;
  onDeleteLog: (id: string) => void;
  onApplySyncedData: (payload: SyncedAccountPayload) => number;
  onAcknowledgeAlert: (alertId: string) => void;
  onClearAcknowledgedAlerts: () => void;
  onUpdateThresholds: (next: AnomalyThresholdConfig) => void;
  onChangeAutoSyncMinutes: (minutes: number) => void;
  onRefreshCredentialSession: () => Promise<void>;
  onGoPublishAccount: (accountId: string, platformKey: string) => void;
  onDiagnosePostInChat: (prompt: string) => void;
}

const CONNECTOR_OPTIONS: Array<{
  type: AccountConnectorType;
  label: string;
  platformLabel: string;
  platformKey: string;
  handlePlaceholder: string;
  secretLabel?: string;
  secretPlaceholder?: string;
  needsInstance?: boolean;
  instancePlaceholder?: string;
  hint: string;
}> = [
  {
    type: 'bluesky',
    label: 'Bluesky（支持直发 + 自动同步）',
    platformLabel: 'Bluesky',
    platformKey: 'bluesky',
    handlePlaceholder: '例如：yourname.bsky.social',
    secretLabel: 'App Password（选填；留空则仅开启公开数据自动同步）',
    secretPlaceholder: 'xxxx-xxxx-xxxx-xxxx（在 bsky.app 设置中生成）',
    hint: '填写 App Password 可在发布中心一键直发；留空即可免密自动获取粉丝数与每条动态转评赞。',
  },
  {
    type: 'mastodon',
    label: 'Mastodon（支持直发 + 自动同步）',
    platformLabel: 'Mastodon',
    platformKey: 'mastodon',
    handlePlaceholder: '用户名（不含 @，如：Gargron）',
    secretLabel: 'Access Token（选填；留空则仅开启公开数据自动同步）',
    secretPlaceholder: '在实例 Preferences → Development 生成 Token',
    needsInstance: true,
    instancePlaceholder: 'https://mastodon.social',
    hint: '支持任意 HTTPS Mastodon 实例。填 Token 可直发，留空即可自动拉取公开转评赞动态。',
  },
  {
    type: 'devto',
    label: 'DEV.to（支持直发 + 自动同步阅读/互动）',
    platformLabel: 'DEV.to',
    platformKey: 'devto',
    handlePlaceholder: 'DEV.to 用户名（填写 API Key 时可留空自动识别）',
    secretLabel: 'DEV.to API Key（选填；填写后支持一键直发并拉取真实阅读数）',
    secretPlaceholder: '在 dev.to/settings/extensions 生成',
    hint: '绑定 API Key 后可直发 Markdown 文章并自动拉取 page_views、点赞与评论动态。',
  },
  {
    type: 'wechat_oa',
    label: '微信公众号（支持直推草稿箱）',
    platformLabel: '微信公众号',
    platformKey: 'wechat-oa',
    handlePlaceholder: '公众号 AppID（如：wx1234567890abcdef）',
    secretLabel: '公众号 AppSecret（必填）',
    secretPlaceholder: '开发者密码 AppSecret',
    hint: '验证通过后可在发布中心一键将安全排版 HTML 直推至公众号草稿箱。',
  },
  {
    type: 'bilibili_public',
    label: 'B站公开主页（免密自动获取真实粉丝/投稿数）',
    platformLabel: 'B站',
    platformKey: 'bilibili',
    handlePlaceholder: 'B站数字 UID 或空间链接（如：space.bilibili.com/2）',
    hint: '实时对接 Bilibili 公开统计接口，自动拉取真实粉丝数与投稿总量。',
  },
  {
    type: 'webhook',
    label: '自建发布/数据网关 Webhook（适配小红书/抖音/知乎等）',
    platformLabel: '小红书',
    platformKey: 'xiaohongshu',
    handlePlaceholder: '账号展示昵称（如：品牌官方小红书）',
    secretLabel: 'Bearer Token（选填，用于网关鉴权）',
    secretPlaceholder: '可选鉴权密钥',
    needsInstance: true,
    instancePlaceholder: 'https://your-connector.example.com/publish',
    hint: '适用于接入自建 Nexus Connector / n8n / Make 发布与数据拉取网关：POST 执行直发，GET 拉取作品互动 JSON。',
  },
  {
    type: 'manual',
    label: '手动矩阵档案（小红书/抖音/知乎/视频号/X 等）',
    platformLabel: '小红书',
    platformKey: 'xiaohongshu',
    handlePlaceholder: '账号昵称 / @handle（必填）',
    hint: '用于未开放个人直连 API 的平台，配合发布中心一键复制直达与快照更新触发暴涨监测。',
  },
];

export function AccountsAnalyticsView({
  accounts,
  logs,
  alerts,
  thresholds,
  autoSyncMinutes,
  activeCredentialIds,
  activePersona,
  onCreateAccount,
  onDeleteAccount,
  onCreateLog,
  onUpdateLogMetrics,
  onDeleteLog,
  onApplySyncedData,
  onAcknowledgeAlert,
  onClearAcknowledgedAlerts,
  onUpdateThresholds,
  onChangeAutoSyncMinutes,
  onRefreshCredentialSession,
  onGoPublishAccount,
  onDiagnosePostInChat,
}: AccountsAnalyticsViewProps) {
  const unreadAlertsCount = alerts.filter((a) => !a.acknowledged).length;
  const [tab, setTab] = useState<'accounts' | 'monitor' | 'analytics'>('accounts');

  // Bind / Connect Account Form
  const [connectorType, setConnectorType] = useState<AccountConnectorType>('bluesky');
  const [manualPlatform, setManualPlatform] = useState('小红书');
  const [bindHandle, setBindHandle] = useState('');
  const [bindSecret, setBindSecret] = useState('');
  const [bindInstance, setBindInstance] = useState('https://mastodon.social');
  const [bindProfileUrl, setBindProfileUrl] = useState('');
  const [bindFollowers, setBindFollowers] = useState('');
  const [bindPosts, setBindPosts] = useState('');
  const [bindNotes, setBindNotes] = useState('');
  const [reauthAccountId, setReauthAccountId] = useState<string | null>(null);
  const [binding, setBinding] = useState(false);
  const [bindError, setBindError] = useState('');
  const [bindSuccess, setBindSuccess] = useState('');

  // Sync state
  const [syncingAccountId, setSyncingAccountId] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState('');

  // Threshold settings drawer
  const [showThresholds, setShowThresholds] = useState(false);

  // Quick metric snapshot update modal/inline row
  const [editingLogId, setEditingLogId] = useState<string | null>(null);
  const [editViews, setEditViews] = useState('');
  const [editLikes, setEditLikes] = useState('');
  const [editComments, setEditComments] = useState('');
  const [editSaves, setEditSaves] = useState('');
  const [editShares, setEditShares] = useState('');

  // Performance log form state
  const [logTitle, setLogTitle] = useState('');
  const [logPlatform, setLogPlatform] = useState('小红书');
  const [logAccountId, setLogAccountId] = useState('');
  const [logDate, setLogDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [logViews, setLogViews] = useState('');
  const [logLikes, setLogLikes] = useState('');
  const [logComments, setLogComments] = useState('');
  const [logSaves, setLogSaves] = useState('');
  const [logShares, setLogShares] = useState('');
  const [logConversions, setLogConversions] = useState('');
  const [logSpend, setLogSpend] = useState('');
  const [logRevenue, setLogRevenue] = useState('');
  const [logUrl, setLogUrl] = useState('');

  // AI Grounded Diagnosis
  const [diagnosing, setDiagnosing] = useState(false);
  const [diagnosis, setDiagnosis] = useState('');
  const [diagError, setDiagError] = useState('');

  const summary = useMemo(() => computePerformanceSummary(logs), [logs]);
  const activeConnectorSpec =
    CONNECTOR_OPTIONS.find((c) => c.type === connectorType) ?? CONNECTOR_OPTIONS[0];

  const handleBindSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBindError('');
    setBindSuccess('');

    if (connectorType === 'manual') {
      if (!bindHandle.trim()) {
        setBindError('请填写账号昵称或 @handle');
        return;
      }
      const platSpec = PUBLISH_PLATFORMS.find((p) => p.label === manualPlatform);
      onCreateAccount({
        platform: manualPlatform,
        platformKey: platSpec?.key,
        handle: bindHandle.trim(),
        profileUrl: sanitizeExternalHref(bindProfileUrl.trim()) || '',
        followers: Math.max(0, Number(bindFollowers) || 0),
        postsCount: Math.max(0, Number(bindPosts) || 0),
        avgViews: 0,
        avgEngagements: 0,
        notes: bindNotes.trim(),
        connectorType: 'manual',
        canDirectPublish: false,
        canAutoSync: false,
      });
      setBindHandle('');
      setBindProfileUrl('');
      setBindFollowers('');
      setBindPosts('');
      setBindNotes('');
      setBindSuccess('已添加手动矩阵账号档案。');
      return;
    }

    setBinding(true);
    try {
      const res = await fetch('/api/accounts/connect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          accountId: reauthAccountId || undefined,
          connectorType,
          handle: bindHandle.trim(),
          secretToken: bindSecret.trim() || undefined,
          instanceUrl: activeConnectorSpec.needsInstance ? bindInstance.trim() : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '登录绑定失败');

      const resolvedPlatformLabel =
        connectorType === 'webhook' ? manualPlatform : activeConnectorSpec.platformLabel;
      const resolvedPlatformKey =
        connectorType === 'webhook'
          ? PUBLISH_PLATFORMS.find((p) => p.label === manualPlatform)?.key || 'xiaohongshu'
          : activeConnectorSpec.platformKey;

      const existing = reauthAccountId
        ? accounts.find((a) => a.id === reauthAccountId)
        : undefined;

      if (!existing) {
        onCreateAccount(
          {
            platform: resolvedPlatformLabel,
            platformKey: resolvedPlatformKey,
            handle: data.handle,
            profileUrl: data.profileUrl || '',
            followers: Number(data.followers || 0),
            postsCount: Number(data.postsCount || 0),
            avgViews: 0,
            avgEngagements: 0,
            notes: bindNotes.trim(),
            connectorType,
            externalId: data.externalId,
            instanceUrl: data.instanceUrl,
            canDirectPublish: Boolean(data.canDirectPublish),
            canAutoSync: Boolean(data.canAutoSync),
            lastSyncedAt: data.syncedAt,
          },
          data.accountId
        );
      }

      const newAlerts = onApplySyncedData({
        accountId: data.accountId,
        followers: Number(data.followers || 0),
        postsCount: Number(data.postsCount || 0),
        profileUrl: data.profileUrl,
        externalId: data.externalId,
        syncedAt: data.syncedAt,
        posts: Array.isArray(data.posts) ? data.posts : [],
      });

      await onRefreshCredentialSession();

      setBindSecret('');
      setBindHandle('');
      setBindNotes('');
      setReauthAccountId(null);
      setBindSuccess(
        `已成功绑定 ${data.handle}（真实粉丝 ${formatCompactNumber(
          data.followers || 0
        )}，同步 ${data.posts?.length ?? 0} 条内容${
          data.canDirectPublish ? '，发布中心直发已激活' : '，已开启自动数据获取'
        }${newAlerts > 0 ? `，发现 ${newAlerts} 条异动` : ''}）。`
      );
    } catch (err) {
      setBindError(err instanceof Error ? err.message : '账号绑定失败');
    } finally {
      setBinding(false);
    }
  };

  const handleSyncSingleAccount = async (acc: ManagedAccount) => {
    if (!acc.connectorType || acc.connectorType === 'manual') {
      setSyncFeedback(`「${acc.handle}」为手动档案，请在「内容动态监测」中更新最新快照或改为自建网关连接。`);
      return;
    }
    setSyncingAccountId(acc.id);
    setSyncFeedback('');
    try {
      const res = await fetch('/api/accounts/sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          accountId: acc.id,
          connectorType: acc.connectorType,
          handle: acc.handle,
          externalId: acc.externalId,
          instanceUrl: acc.instanceUrl,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '同步失败');

      const newAlerts = onApplySyncedData({
        accountId: acc.id,
        followers: Number(data.followers || 0),
        postsCount: Number(data.postsCount || 0),
        profileUrl: data.profileUrl,
        externalId: data.externalId,
        syncedAt: data.syncedAt,
        posts: Array.isArray(data.posts) ? data.posts : [],
      });

      setSyncFeedback(
        `已拉取 ${acc.handle} 最新真实数据（来源：${data.sourceLabel}，更新 ${
          data.posts?.length ?? 0
        } 条内容${newAlerts > 0 ? `，触发 ${newAlerts} 条异动告警` : ''}）。`
      );
    } catch (err) {
      setSyncFeedback(
        `${acc.handle} 同步失败：${err instanceof Error ? err.message : '上游暂不可达'}`
      );
    } finally {
      setSyncingAccountId(null);
    }
  };

  const handleSyncAll = async () => {
    const syncable = accounts.filter(
      (a) => a.connectorType && a.connectorType !== 'manual'
    );
    if (syncable.length === 0) {
      setSyncFeedback('当前没有开启自动同步的账号，请先在「账号库与登录绑定」中接入至少一个可自动同步的账号。');
      return;
    }
    setSyncingAll(true);
    setSyncFeedback('');
    let okCount = 0;
    let totalAlerts = 0;
    for (const acc of syncable) {
      try {
        const res = await fetch('/api/accounts/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            accountId: acc.id,
            connectorType: acc.connectorType,
            handle: acc.handle,
            externalId: acc.externalId,
            instanceUrl: acc.instanceUrl,
          }),
        });
        const data = await res.json();
        if (res.ok) {
          okCount += 1;
          totalAlerts += onApplySyncedData({
            accountId: acc.id,
            followers: Number(data.followers || 0),
            postsCount: Number(data.postsCount || 0),
            profileUrl: data.profileUrl,
            externalId: data.externalId,
            syncedAt: data.syncedAt,
            posts: Array.isArray(data.posts) ? data.posts : [],
          });
        }
      } catch {
        // Continue syncing other accounts
      }
    }
    setSyncingAll(false);
    setSyncFeedback(
      `全量后台同步完成：成功拉取 ${okCount}/${syncable.length} 个账号真实数据${
        totalAlerts > 0 ? `，新发现 ${totalAlerts} 条暴涨/异动动态` : '，暂未触发新暴涨告警'
      }。`
    );
  };

  const startEditSnapshot = (log: PerformanceLog) => {
    setEditingLogId(log.id);
    setEditViews(String(log.views));
    setEditLikes(String(log.likes));
    setEditComments(String(log.comments));
    setEditSaves(String(log.saves));
    setEditShares(String(log.shares));
  };

  const handleSaveSnapshot = (logId: string) => {
    onUpdateLogMetrics(logId, {
      views: Math.max(0, Number(editViews) || 0),
      likes: Math.max(0, Number(editLikes) || 0),
      comments: Math.max(0, Number(editComments) || 0),
      saves: Math.max(0, Number(editSaves) || 0),
      shares: Math.max(0, Number(editShares) || 0),
    });
    setEditingLogId(null);
  };

  const handleAddLog = (e: React.FormEvent) => {
    e.preventDefault();
    if (!logTitle.trim()) return;
    onCreateLog({
      accountId: logAccountId || undefined,
      title: logTitle.trim(),
      platform: logPlatform,
      publishedDate: logDate,
      views: Math.max(0, Number(logViews) || 0),
      likes: Math.max(0, Number(logLikes) || 0),
      comments: Math.max(0, Number(logComments) || 0),
      saves: Math.max(0, Number(logSaves) || 0),
      shares: Math.max(0, Number(logShares) || 0),
      conversions: Math.max(0, Number(logConversions) || 0),
      spend: Math.max(0, Number(logSpend) || 0),
      revenue: Math.max(0, Number(logRevenue) || 0),
      postUrl: sanitizeExternalHref(logUrl.trim()) || '',
    });
    setLogTitle('');
    setLogViews('');
    setLogLikes('');
    setLogComments('');
    setLogSaves('');
    setLogShares('');
    setLogConversions('');
    setLogSpend('');
    setLogRevenue('');
    setLogUrl('');
  };

  const handleRunDiagnosis = async () => {
    if (logs.length === 0) return;
    setDiagError('');
    setDiagnosing(true);
    try {
      const tableText = logs
        .slice(0, 25)
        .map(
          (l) =>
            `- [${l.publishedDate}] ${l.platform}｜${l.title}｜曝光:${l.views}｜点赞:${l.likes}｜评论:${l.comments}｜收藏:${l.saves}｜转发:${l.shares}｜转化:${l.conversions}｜花费:${l.spend}｜营收:${l.revenue}`
        )
        .join('\n');

      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          skillKey: 'review-retrospective',
          useSearch: false,
          persona: activePersona,
          message: `以下是我后台真实导出的 ${logs.length} 条已发布内容数据（总曝光 ${summary.totalViews}，综合互动率 ${summary.engagementRatePct}%，转化率 ${summary.conversionRatePct}%${
            summary.roiPct !== null ? `，ROI ${summary.roiPct}%` : ''
          }）。请严格仅基于这些真实数字做归因复盘与下周可执行实验建议：\n\n${tableText}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '复盘分析失败');
      setDiagnosis(data.text || '');
    } catch (err) {
      setDiagError(err instanceof Error ? err.message : '分析失败');
    } finally {
      setDiagnosing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Tab Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80 gap-0.5">
          <button
            type="button"
            onClick={() => setTab('accounts')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 whitespace-nowrap ${
              tab === 'accounts'
                ? 'bg-white dark:bg-[#131924] text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            账号库与登录绑定（{accounts.length}）
          </button>
          <button
            type="button"
            onClick={() => setTab('monitor')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 whitespace-nowrap ${
              tab === 'monitor'
                ? 'bg-white dark:bg-[#131924] text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <BellRing className="w-3.5 h-3.5" />
            内容动态与异动监测
            {unreadAlertsCount > 0 && (
              <span className="ml-0.5 px-1.5 py-0.5 rounded bg-red-600 text-white text-[10px] font-mono tabular-nums">
                {unreadAlertsCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('analytics')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md inline-flex items-center gap-1.5 whitespace-nowrap ${
              tab === 'analytics'
                ? 'bg-white dark:bg-[#131924] text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            发布数据复盘与 ROI（{logs.length}）
          </button>
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="后台数据自动拉取周期"
            value={autoSyncMinutes}
            onChange={(e) => onChangeAutoSyncMinutes(Number(e.target.value))}
            className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] text-xs text-slate-700 dark:text-slate-200"
          >
            <option value={0}>自动拉取：关闭（手动）</option>
            <option value={5}>自动拉取：每 5 分钟</option>
            <option value={15}>自动拉取：每 15 分钟</option>
            <option value={30}>自动拉取：每 30 分钟</option>
          </select>
          <button
            type="button"
            disabled={syncingAll}
            onClick={handleSyncAll}
            className="h-8 px-3 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-50 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
            一键拉取全部后台数据
          </button>
        </div>
      </div>

      {syncFeedback && (
        <div className="text-xs px-3.5 py-2.5 rounded-lg border border-blue-200 dark:border-blue-900/50 bg-blue-50/70 dark:bg-blue-950/30 text-blue-800 dark:text-blue-300">
          {syncFeedback}
        </div>
      )}

      {/* TAB 1: Account Library & Real Login Binding */}
      {tab === 'accounts' && (
        <div className="space-y-6">
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  {reauthAccountId ? '重新验证账号授权凭证' : '登录绑定矩阵账号（支持直发与后台数据自动获取）'}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {activeConnectorSpec.hint}
                </p>
              </div>
              <span className="text-[11px] text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" />
                凭证仅存于服务端安全会话，绝不写入浏览器本地存储
              </span>
            </div>

            <form onSubmit={handleBindSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
              <select
                aria-label="选择账号连接方式"
                value={connectorType}
                onChange={(e) => {
                  setConnectorType(e.target.value as AccountConnectorType);
                  setBindError('');
                  setBindSuccess('');
                  setReauthAccountId(null);
                  if (e.target.value === 'mastodon') {
                    setBindInstance('https://mastodon.social');
                  } else if (e.target.value === 'webhook') {
                    setBindInstance('');
                  }
                }}
                className="lg:col-span-2 h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs font-medium"
              >
                {CONNECTOR_OPTIONS.map((opt) => (
                  <option key={opt.type} value={opt.type}>
                    {opt.label}
                  </option>
                ))}
              </select>

              {(connectorType === 'manual' || connectorType === 'webhook') && (
                <select
                  aria-label="所属目标平台"
                  value={manualPlatform}
                  onChange={(e) => setManualPlatform(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
                >
                  {PUBLISH_PLATFORMS.map((p) => (
                    <option key={p.key} value={p.label}>
                      {p.label}
                    </option>
                  ))}
                </select>
              )}

              <input
                type="text"
                aria-label="账号标识"
                placeholder={activeConnectorSpec.handlePlaceholder}
                value={bindHandle}
                onChange={(e) => setBindHandle(e.target.value)}
                className="lg:col-span-2 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
              />

              {activeConnectorSpec.needsInstance && (
                <input
                  type="url"
                  aria-label="实例或网关地址"
                  placeholder={activeConnectorSpec.instancePlaceholder}
                  value={bindInstance}
                  onChange={(e) => setBindInstance(e.target.value)}
                  className="lg:col-span-2 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
                />
              )}

              {activeConnectorSpec.secretLabel && (
                <input
                  type="password"
                  autoComplete="off"
                  aria-label={activeConnectorSpec.secretLabel}
                  placeholder={activeConnectorSpec.secretPlaceholder}
                  value={bindSecret}
                  onChange={(e) => setBindSecret(e.target.value)}
                  className="lg:col-span-3 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs font-mono"
                />
              )}

              {connectorType === 'manual' && (
                <>
                  <input
                    type="url"
                    aria-label="账号主页链接"
                    placeholder="主页链接（可选）"
                    value={bindProfileUrl}
                    onChange={(e) => setBindProfileUrl(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
                  />
                  <input
                    type="number"
                    min={0}
                    aria-label="当前真实粉丝数"
                    placeholder="当前真实粉丝数"
                    value={bindFollowers}
                    onChange={(e) => setBindFollowers(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs font-mono"
                  />
                  <input
                    type="number"
                    min={0}
                    aria-label="已发布作品数"
                    placeholder="已发作品数"
                    value={bindPosts}
                    onChange={(e) => setBindPosts(e.target.value)}
                    className="h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs font-mono"
                  />
                </>
              )}

              <input
                type="text"
                aria-label="账号备注"
                placeholder="运营定位或负责人备注（可选）"
                value={bindNotes}
                onChange={(e) => setBindNotes(e.target.value)}
                className="lg:col-span-2 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
              />

              <button
                type="submit"
                disabled={binding}
                className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                {binding ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                {connectorType === 'manual' ? '添加手动档案' : reauthAccountId ? '重新验证授权' : '验证并绑定账号'}
              </button>
            </form>

            {bindError && (
              <p className="text-xs text-red-600 dark:text-red-400" role="alert">
                {bindError}
              </p>
            )}
            {bindSuccess && (
              <p className="text-xs text-emerald-700 dark:text-emerald-400">{bindSuccess}</p>
            )}
          </section>

          {/* Bound Accounts Grid */}
          {accounts.length === 0 ? (
            <div className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-xs text-slate-400 space-y-1.5">
              <p>尚未绑定任何运营账号。</p>
              <p>
                可立即尝试输入任意公开 Bluesky Handle（如 <span className="font-mono">bsky.app</span>）或 B站 UID（如 <span className="font-mono">2</span>）体验实时后台数据自动获取；填写密钥后即可在发布中心一键直发。
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {accounts.map((acc) => {
                const href = sanitizeExternalHref(acc.profileUrl);
                const credActive = activeCredentialIds.includes(acc.id);
                const canSync = Boolean(acc.connectorType && acc.connectorType !== 'manual');
                const matchedPlatformKey =
                  acc.platformKey ||
                  PUBLISH_PLATFORMS.find((p) => p.label === acc.platform)?.key ||
                  'xiaohongshu';

                return (
                  <article
                    key={acc.id}
                    className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 min-w-0 overflow-hidden"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {acc.handle}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5 mt-0.5">
                          <span>{acc.platform}</span>
                          <span aria-hidden="true">·</span>
                          {acc.canDirectPublish && credActive ? (
                            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                              直发已就绪
                            </span>
                          ) : acc.canDirectPublish && !credActive ? (
                            <span className="text-amber-600 dark:text-amber-400 font-medium">
                              直发会话已过期
                            </span>
                          ) : canSync ? (
                            <span className="text-blue-700 dark:text-blue-400 font-medium">
                              自动同步已启用
                            </span>
                          ) : (
                            <span>手动档案</span>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`删除账号 ${acc.handle}`}
                        onClick={async () => {
                          await fetch('/api/accounts/connect', {
                            method: 'DELETE',
                            headers: { 'Content-Type': 'application/json' },
                            credentials: 'include',
                            body: JSON.stringify({ accountId: acc.id }),
                          }).catch(() => {});
                          onDeleteAccount(acc.id);
                        }}
                        className="p-1 text-slate-400 hover:text-red-600 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                      <div>
                        <div className="text-[11px] text-slate-400">真实粉丝</div>
                        <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {formatCompactNumber(acc.followers)}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-slate-400">已发作品</div>
                        <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                          {acc.postsCount}
                        </div>
                      </div>
                    </div>

                    {acc.lastSyncedAt && (
                      <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                        最近拉取：{new Date(acc.lastSyncedAt).toLocaleString('zh-CN', { hour12: false })}
                      </div>
                    )}

                    {acc.notes && (
                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                        {acc.notes}
                      </p>
                    )}

                    <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => onGoPublishAccount(acc.id, matchedPlatformKey)}
                        className="px-2.5 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-medium inline-flex items-center gap-1 whitespace-nowrap"
                      >
                        <Send className="w-3 h-3" />
                        去发布中心
                      </button>

                      {canSync && (
                        <button
                          type="button"
                          disabled={syncingAccountId === acc.id}
                          onClick={() => handleSyncSingleAccount(acc)}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${syncingAccountId === acc.id ? 'animate-spin' : ''}`}
                          />
                          同步数据
                        </button>
                      )}

                      {acc.canDirectPublish && !credActive && (
                        <button
                          type="button"
                          onClick={() => {
                            setReauthAccountId(acc.id);
                            setConnectorType(acc.connectorType || 'bluesky');
                            setBindHandle(acc.handle.replace(/^@/, ''));
                            if (acc.instanceUrl) setBindInstance(acc.instanceUrl);
                          }}
                          className="px-2.5 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 whitespace-nowrap"
                        >
                          重新验证
                        </button>
                      )}

                      {href && (
                        <a
                          href={href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="ml-auto inline-flex items-center gap-1 text-slate-500 hover:text-blue-700 dark:hover:text-blue-400"
                        >
                          主页
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Live Content Dynamics & Surge/Anomaly Monitor */}
      {tab === 'monitor' && (
        <div className="space-y-6">
          {/* Threshold Controls */}
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  发布内容异动与暴涨告警中心
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  每次自动拉取或手动更新作品数据时，自动对比历史快照，监测点赞、评论、转发、曝光暴涨、评赞比异常与潜力爆款。
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowThresholds((v) => !v)}
                  className="h-8 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1.5"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  告警阈值设置
                </button>
                {alerts.some((a) => a.acknowledged) && (
                  <button
                    type="button"
                    onClick={onClearAcknowledgedAlerts}
                    className="h-8 px-2.5 rounded-lg text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    清理已处理
                  </button>
                )}
              </div>
            </div>

            {showThresholds && (
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
                <label className="space-y-1">
                  <span className="text-slate-500 block">暴涨增幅阈值 (%)</span>
                  <input
                    type="number"
                    min={10}
                    value={thresholds.growthPctThreshold}
                    onChange={(e) =>
                      onUpdateThresholds({
                        ...thresholds,
                        growthPctThreshold: Math.max(10, Number(e.target.value) || 50),
                      })
                    }
                    className="w-full h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500 block">点赞最小增量</span>
                  <input
                    type="number"
                    min={1}
                    value={thresholds.minLikesDelta}
                    onChange={(e) =>
                      onUpdateThresholds({
                        ...thresholds,
                        minLikesDelta: Math.max(1, Number(e.target.value) || 20),
                      })
                    }
                    className="w-full h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500 block">评论最小增量</span>
                  <input
                    type="number"
                    min={1}
                    value={thresholds.minCommentsDelta}
                    onChange={(e) =>
                      onUpdateThresholds({
                        ...thresholds,
                        minCommentsDelta: Math.max(1, Number(e.target.value) || 10),
                      })
                    }
                    className="w-full h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500 block">转发最小增量</span>
                  <input
                    type="number"
                    min={1}
                    value={thresholds.minSharesDelta}
                    onChange={(e) =>
                      onUpdateThresholds({
                        ...thresholds,
                        minSharesDelta: Math.max(1, Number(e.target.value) || 10),
                      })
                    }
                    className="w-full h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500 block">曝光最小增量</span>
                  <input
                    type="number"
                    min={10}
                    value={thresholds.minViewsDelta}
                    onChange={(e) =>
                      onUpdateThresholds({
                        ...thresholds,
                        minViewsDelta: Math.max(10, Number(e.target.value) || 500),
                      })
                    }
                    className="w-full h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-slate-500 block">爆款均值倍数</span>
                  <input
                    type="number"
                    step={0.5}
                    min={1.5}
                    value={thresholds.breakoutMultiplier}
                    onChange={(e) =>
                      onUpdateThresholds({
                        ...thresholds,
                        breakoutMultiplier: Math.max(1.5, Number(e.target.value) || 2.5),
                      })
                    }
                    className="w-full h-8 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] font-mono"
                  />
                </label>
              </div>
            )}

            {/* Alerts List */}
            {alerts.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                当前暂无触发阈值的数据暴涨或异常动向。在下方点击任意作品的「更新最新数据」或点击顶部「一键拉取全部后台数据」即可实时检测变化。
              </div>
            ) : (
              <ul className="space-y-2.5">
                {alerts.map((al) => {
                  const href = sanitizeExternalHref(al.postUrl);
                  return (
                    <li
                      key={al.id}
                      className={`p-3.5 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        al.acknowledged
                          ? 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#0B0F17]/40 opacity-70'
                          : al.severity === 'high'
                          ? 'border-red-200 dark:border-red-900/60 bg-red-50/50 dark:bg-red-950/20'
                          : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span
                            className={`font-semibold inline-flex items-center gap-1 ${
                              al.severity === 'high'
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            <AlertTriangle className="w-3.5 h-3.5" />
                            {al.severity === 'high' ? '高优异动' : '数据关注'}
                          </span>
                          <span className="text-slate-500">{al.platform}</span>
                          <span className="text-slate-400 font-mono text-[11px]">
                            {new Date(al.detectedAt).toLocaleString('zh-CN', { hour12: false })}
                          </span>
                        </div>
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {href ? (
                            <a
                              href={href}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:text-blue-700 dark:hover:text-blue-400 inline-flex items-center gap-1"
                            >
                              <span className="truncate">{al.postTitle}</span>
                              <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                            </a>
                          ) : (
                            al.postTitle
                          )}
                        </div>
                        <p className="text-xs text-slate-700 dark:text-slate-300 font-mono tabular-nums">
                          {al.summary}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            onDiagnosePostInChat(
                              `我在「${al.platform}」发布的内容《${al.postTitle}》刚监测到重要数据异动：${al.summary}。请帮我分析可能的起量/热议原因，并给出此刻立即可执行的评论区置顶承接话术与 2 个趁热追更选题。`
                            )
                          }
                          className="h-8 px-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium whitespace-nowrap"
                        >
                          AI 制定趁热方案
                        </button>
                        {!al.acknowledged && (
                          <button
                            type="button"
                            onClick={() => onAcknowledgeAlert(al.id)}
                            className="h-8 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 text-xs text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            已处理
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Tracked Posts Live Dynamics Table with Snapshot Diff & Inline Metric Update */}
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                账号库已发布内容动态追踪（{logs.length} 篇）
              </h3>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                括号内为相比上一次快照的真实增量，点击「更新数据」可手动录入最新互动并触发暴涨监测
              </span>
            </div>

            {logs.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-8">
                暂无追踪中的发布内容。可通过绑定账号自动拉取、发布中心一键直发，或在「发布数据复盘」录入已有作品。
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2 pr-3 font-medium">平台 / 作品</th>
                      <th className="py-2 px-2 text-right font-medium">曝光</th>
                      <th className="py-2 px-2 text-right font-medium">点赞</th>
                      <th className="py-2 px-2 text-right font-medium">评论</th>
                      <th className="py-2 px-2 text-right font-medium">转发</th>
                      <th className="py-2 px-2 text-right font-medium">快照数</th>
                      <th className="py-2 pl-2 text-right font-medium">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {logs.map((l) => {
                      const prevSnap =
                        l.snapshots && l.snapshots.length >= 2
                          ? l.snapshots[l.snapshots.length - 2]
                          : null;
                      const isEditing = editingLogId === l.id;
                      return (
                        <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                          <td className="py-2.5 pr-3 max-w-[260px]">
                            <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                              {l.title}
                            </div>
                            <div className="text-[11px] text-slate-400 font-mono">
                              {l.platform} · {l.publishedDate}
                            </div>
                          </td>
                          {isEditing ? (
                            <>
                              <td className="py-2 px-1">
                                <input
                                  type="number"
                                  min={0}
                                  aria-label="最新曝光数"
                                  value={editViews}
                                  onChange={(e) => setEditViews(e.target.value)}
                                  className="w-20 h-7 px-1.5 rounded border border-blue-500 bg-white dark:bg-[#0B0F17] text-right font-mono"
                                />
                              </td>
                              <td className="py-2 px-1">
                                <input
                                  type="number"
                                  min={0}
                                  aria-label="最新点赞数"
                                  value={editLikes}
                                  onChange={(e) => setEditLikes(e.target.value)}
                                  className="w-16 h-7 px-1.5 rounded border border-blue-500 bg-white dark:bg-[#0B0F17] text-right font-mono"
                                />
                              </td>
                              <td className="py-2 px-1">
                                <input
                                  type="number"
                                  min={0}
                                  aria-label="最新评论数"
                                  value={editComments}
                                  onChange={(e) => setEditComments(e.target.value)}
                                  className="w-16 h-7 px-1.5 rounded border border-blue-500 bg-white dark:bg-[#0B0F17] text-right font-mono"
                                />
                              </td>
                              <td className="py-2 px-1">
                                <input
                                  type="number"
                                  min={0}
                                  aria-label="最新转发数"
                                  value={editShares}
                                  onChange={(e) => setEditShares(e.target.value)}
                                  className="w-16 h-7 px-1.5 rounded border border-blue-500 bg-white dark:bg-[#0B0F17] text-right font-mono"
                                />
                              </td>
                              <td className="py-2 px-2 text-right font-mono text-slate-400">
                                {(l.snapshots?.length ?? 1)} 次
                              </td>
                              <td className="py-2 pl-2 text-right whitespace-nowrap space-x-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleSaveSnapshot(l.id)}
                                  className="px-2 py-1 rounded bg-blue-700 text-white text-[11px] font-medium"
                                >
                                  保存并检测
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingLogId(null)}
                                  className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 text-[11px]"
                                >
                                  取消
                                </button>
                              </td>
                            </>
                          ) : (
                            <>
                              <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                                {formatCompactNumber(l.views)}
                                <DeltaTag curr={l.views} prev={prevSnap?.views} />
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                                {formatCompactNumber(l.likes)}
                                <DeltaTag curr={l.likes} prev={prevSnap?.likes} />
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                                {formatCompactNumber(l.comments)}
                                <DeltaTag curr={l.comments} prev={prevSnap?.comments} />
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono tabular-nums whitespace-nowrap">
                                {formatCompactNumber(l.shares)}
                                <DeltaTag curr={l.shares} prev={prevSnap?.shares} />
                              </td>
                              <td className="py-2.5 px-2 text-right font-mono tabular-nums text-slate-400">
                                {l.snapshots?.length ?? 1} 次
                              </td>
                              <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => startEditSnapshot(l)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] text-slate-700 dark:text-slate-200"
                                >
                                  <Edit3 className="w-3 h-3" />
                                  更新数据
                                </button>
                              </td>
                            </>
                          )}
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

      {/* TAB 3: Performance Analytics & ROI */}
      {tab === 'analytics' && (
        <div className="space-y-6">
          <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <StatCard label="已复盘条数" value={String(summary.postCount)} />
            <StatCard label="累计真实曝光" value={formatCompactNumber(summary.totalViews)} />
            <StatCard label="综合互动率" value={`${summary.engagementRatePct}%`} />
            <StatCard label="综合转化率" value={`${summary.conversionRatePct}%`} />
            <StatCard
              label="投放 ROI"
              value={summary.roiPct === null ? '未录投放' : `${summary.roiPct}%`}
            />
          </section>

          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              录入一条真实发布表现数据
            </h2>
            <form onSubmit={handleAddLog} className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-2.5">
              <input
                type="text"
                aria-label="发布内容标题"
                placeholder="内容标题（必填）"
                value={logTitle}
                onChange={(e) => setLogTitle(e.target.value)}
                className="col-span-2 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
              />
              <select
                aria-label="发布平台"
                value={logPlatform}
                onChange={(e) => setLogPlatform(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
              >
                {PUBLISH_PLATFORMS.map((p) => (
                  <option key={p.key} value={p.label}>
                    {p.label}
                  </option>
                ))}
              </select>
              {accounts.length > 0 && (
                <select
                  aria-label="关联账号"
                  value={logAccountId}
                  onChange={(e) => setLogAccountId(e.target.value)}
                  className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
                >
                  <option value="">不关联具体账号</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.platform} · {a.handle}
                    </option>
                  ))}
                </select>
              )}
              <input
                type="date"
                aria-label="发布日期"
                value={logDate}
                onChange={(e) => setLogDate(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs font-mono"
              />
              <input
                type="number"
                min={0}
                aria-label="曝光或阅读数"
                placeholder="曝光/阅读"
                value={logViews}
                onChange={(e) => setLogViews(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs font-mono"
              />
              <input
                type="number"
                min={0}
                aria-label="点赞数"
                placeholder="点赞"
                value={logLikes}
                onChange={(e) => setLogLikes(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs font-mono"
              />
              <input
                type="number"
                min={0}
                aria-label="评论数"
                placeholder="评论"
                value={logComments}
                onChange={(e) => setLogComments(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs font-mono"
              />
              <input
                type="number"
                min={0}
                aria-label="收藏数"
                placeholder="收藏"
                value={logSaves}
                onChange={(e) => setLogSaves(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs font-mono"
              />
              <input
                type="number"
                min={0}
                aria-label="转发数"
                placeholder="转发"
                value={logShares}
                onChange={(e) => setLogShares(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs font-mono"
              />
              <input
                type="number"
                min={0}
                aria-label="转化人数或订单"
                placeholder="转化数"
                value={logConversions}
                onChange={(e) => setLogConversions(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs font-mono"
              />
              <input
                type="number"
                min={0}
                aria-label="投放成本"
                placeholder="投放成本(元)"
                value={logSpend}
                onChange={(e) => setLogSpend(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs font-mono"
              />
              <input
                type="number"
                min={0}
                aria-label="归因营收"
                placeholder="营收(元)"
                value={logRevenue}
                onChange={(e) => setLogRevenue(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs font-mono"
              />
              <input
                type="url"
                aria-label="内容原文链接"
                placeholder="作品链接（可选）"
                value={logUrl}
                onChange={(e) => setLogUrl(e.target.value)}
                className="col-span-2 sm:col-span-3 lg:col-span-4 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
              />
              <button
                type="submit"
                className="h-9 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                录入数据
              </button>
            </form>
          </section>

          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                已录入与同步实测数据明细
              </h3>
              <button
                type="button"
                disabled={logs.length === 0 || diagnosing}
                onClick={handleRunDiagnosis}
                className="h-9 px-3.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 disabled:opacity-50 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                {diagnosing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                基于真实数据生成复盘诊断
              </button>
            </div>

            {logs.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-8">
                尚未录入或同步任何后台实测数据。
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2 pr-3 font-medium">日期</th>
                      <th className="py-2 pr-3 font-medium">平台</th>
                      <th className="py-2 pr-3 font-medium">标题</th>
                      <th className="py-2 px-2 text-right font-medium">曝光</th>
                      <th className="py-2 px-2 text-right font-medium">互动总量</th>
                      <th className="py-2 px-2 text-right font-medium">互动率</th>
                      <th className="py-2 px-2 text-right font-medium">转化</th>
                      <th className="py-2 pl-2 text-right font-medium">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                    {logs.map((l) => {
                      const eng = l.likes + l.comments + l.saves + l.shares;
                      const rate = l.views > 0 ? ((eng / l.views) * 100).toFixed(2) : '0.00';
                      const href = sanitizeExternalHref(l.postUrl);
                      return (
                        <tr key={l.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/30">
                          <td className="py-2.5 pr-3 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                            {l.publishedDate}
                          </td>
                          <td className="py-2.5 pr-3 whitespace-nowrap">{l.platform}</td>
                          <td className="py-2.5 pr-3 max-w-xs truncate font-medium text-slate-800 dark:text-slate-200">
                            {href ? (
                              <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="hover:text-blue-700 inline-flex items-center gap-1"
                              >
                                {l.title}
                                <ExternalLink className="w-3 h-3 opacity-50" />
                              </a>
                            ) : (
                              l.title
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                            {formatCompactNumber(l.views)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                            {formatCompactNumber(eng)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                            {rate}%
                          </td>
                          <td className="py-2.5 px-2 text-right font-mono tabular-nums">
                            {l.conversions}
                          </td>
                          <td className="py-2.5 pl-2 text-right">
                            <button
                              type="button"
                              aria-label={`删除数据记录 ${l.title}`}
                              onClick={() => onDeleteLog(l.id)}
                              className="p-1 text-slate-400 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {diagError && (
              <p className="text-xs text-red-600 dark:text-red-400" role="alert">
                {diagError}
              </p>
            )}
            {diagnosis && (
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 markdown-body text-sm text-slate-800 dark:text-slate-200">
                <ReactMarkdown>{diagnosis}</ReactMarkdown>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}

function DeltaTag({ curr, prev }: { curr: number; prev?: number }) {
  if (typeof prev !== 'number') return null;
  const diff = curr - prev;
  if (diff <= 0) return null;
  return (
    <span className="ml-1 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
      +{formatCompactNumber(diff)}
    </span>
  );
}

function StatCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
      <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
      <div className="text-xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-1">
        {value}
      </div>
    </div>
  );
}
