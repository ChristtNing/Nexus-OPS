'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  LayoutDashboard,
  Flame,
  MessageSquare,
  Lightbulb,
  Calendar,
  Scissors,
  Wrench,
  FileText,
  Send,
  BarChart3,
  Users,
  UserCheck,
  Sun,
  Moon,
  Cloud,
  LogOut,
  Menu,
  X,
  Presentation,
  Video,
  Download,
  Copy,
  Loader2,
  AlertTriangle,
  ExternalLink,
} from 'lucide-react';
import {
  EXPORT_ASSET_SPECS,
  verifyExportBinaryHeader,
  type ExportAssetKind,
} from '@/lib/export-download';
import {
  auth,
  canReachFirebaseCloud,
  logOutFirebase,
  signInWithGoogle,
} from '@/lib/firebase';
import { isFirestoreNetworkError } from '@/lib/firestoreErrors';

function handleBackgroundCloudError(err: unknown) {
  if (isFirestoreNetworkError(err)) return;
  console.error(err);
}
import {
  cloudCreateAccount,
  cloudCreateIdea,
  cloudCreateOutput,
  cloudCreatePerformanceLog,
  cloudCreateRssSource,
  cloudCreateSchedule,
  cloudDeleteDoc,
  cloudSavePersona,
  cloudUpdateAccount,
  cloudUpdateIdea,
  cloudUpdateOutput,
  cloudUpdatePerformanceLog,
  cloudUpdateSchedule,
  createDefaultPersona,
  createEmptyWorkspace,
  fetchCloudWorkspace,
  loadLocalWorkspace,
  makeSafeId,
  saveLocalWorkspace,
  type WorkspaceState,
} from '@/lib/workspace-store';
import { detectMetricAnomaliesForPost } from '@/lib/ops-logic';
import { dedupeKeyForKol } from '@/lib/kol-logic';
import type {
  AnomalyThresholdConfig,
  ContentAnomalyAlert,
  CustomRssSource,
  GroundingSource,
  IdeaItem,
  IdeaStatus,
  KolCreator,
  KolOutreachTemplate,
  KolPlacement,
  ManagedAccount,
  OutputArtifact,
  PerformanceLog,
  PersonaProfile,
  ScheduleItem,
  ScheduleKind,
  ScheduleStatus,
  TrendFeedResult,
  WorkspacePage,
} from '@/lib/types';
import { ErrorBoundary } from './ErrorBoundary';
import { DashboardView } from './DashboardView';
import { TrendsView } from './TrendsView';
import { ChatView } from './ChatView';
import { IdeasView } from './IdeasView';
import { CalendarView } from './CalendarView';
import { BreakdownView } from './BreakdownView';
import { SkillsView } from './SkillsView';
import { OutputsView } from './OutputsView';
import { PublishView } from './PublishView';
import {
  AccountsAnalyticsView,
  type SyncedAccountPayload,
} from './AccountsAnalyticsView';
import { KolHubView } from './KolHubView';
import { ProfileView } from './ProfileView';

const NAV_GROUPS: Array<{
  title: string;
  items: Array<{
    page: WorkspacePage;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}> = [
  {
    title: '发现与策划',
    items: [
      { page: 'dashboard', label: '工作台', icon: LayoutDashboard },
      { page: 'trends', label: '热点雷达', icon: Flame },
      { page: 'ideas', label: '选题库', icon: Lightbulb },
      { page: 'calendar', label: '内容日历', icon: Calendar },
      { page: 'breakdown', label: '爆款拆解', icon: Scissors },
    ],
  },
  {
    title: '创作与分发',
    items: [
      { page: 'chat', label: '创作对话', icon: MessageSquare },
      { page: 'skills', label: '技能中心', icon: Wrench },
      { page: 'outputs', label: '内容库', icon: FileText },
      { page: 'publish', label: '发布中心', icon: Send },
    ],
  },
  {
    title: '资产与复盘',
    items: [
      { page: 'accounts', label: '矩阵与复盘', icon: BarChart3 },
      { page: 'kols', label: '达人合作 KOL', icon: Users },
      { page: 'profile', label: '账号画像', icon: UserCheck },
    ],
  },
];

const PAGE_LABELS: Record<WorkspacePage, string> = {
  dashboard: '运营总览工作台',
  trends: '海内外热点雷达与搜索',
  chat: 'AI 运营创作对话',
  ideas: '选题看板',
  calendar: '内容排期日历',
  breakdown: '爆款内容拆解',
  skills: 'Nexus 技能中心',
  outputs: '内容产物库',
  publish: '17 平台发布与合规检测',
  accounts: '账号库、自动同步与动态监测',
  kols: 'KOL 达人发现、背调与建联',
  profile: '6 维账号画像',
};

export function WorkspaceShell() {
  const [page, setPage] = useState<WorkspacePage>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [exportDownload, setExportDownload] = useState<{
    activeKind: ExportAssetKind | null;
    progressPct: number;
    loadedBytes: number;
    totalBytes: number;
    error: string;
  }>({
    activeKind: null,
    progressPct: 0,
    loadedBytes: 0,
    totalBytes: 0,
    error: '',
  });
  const [dark, setDark] = useState(false);

  // Auth & cloud sync
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncNotice, setSyncNotice] = useState('');

  // Workspace data state
  const [workspace, setWorkspace] = useState<WorkspaceState>(() =>
    createEmptyWorkspace()
  );
  const [hydrated, setHydrated] = useState(false);
  const [activeSessionId, setActiveSessionId] = useState('session_welcome');

  // Cross-module handoff states
  const [initialTrendSearch, setInitialTrendSearch] = useState('');
  const [pendingChatPrompt, setPendingChatPrompt] = useState('');
  const [pendingPublishDraft, setPendingPublishDraft] = useState<{
    title: string;
    body: string;
  } | null>(null);
  const [pendingPublishTarget, setPendingPublishTarget] = useState<{
    accountId: string;
    platformKey: string;
  } | null>(null);
  const [activeCredentialIds, setActiveCredentialIds] = useState<string[]>([]);
  const [toast, setToast] = useState('');

  // Live trends state shared between Dashboard & TrendsView
  const [feeds, setFeeds] = useState<TrendFeedResult[]>([]);
  const [feedsLoading, setFeedsLoading] = useState(false);
  const [feedsUpdatedAt, setFeedsUpdatedAt] = useState('');
  const selectedPlatformsRef = useRef<string[]>(workspace.selectedTrendPlatforms);
  const customRssRef = useRef<CustomRssSource[]>(workspace.rssSources);
  const workspaceRef = useRef<WorkspaceState>(workspace);

  useEffect(() => {
    selectedPlatformsRef.current = workspace.selectedTrendPlatforms;
    customRssRef.current = workspace.rssSources;
    workspaceRef.current = workspace;
  }, [workspace]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? '' : curr)), 2600);
  }, []);

  const handleDownloadExport = useCallback(
    async (kind: ExportAssetKind) => {
      const spec = EXPORT_ASSET_SPECS[kind];
      setExportDownload({
        activeKind: kind,
        progressPct: 0,
        loadedBytes: 0,
        totalBytes: 0,
        error: '',
      });

      try {
        const res = await fetch(spec.apiPath, {
          method: 'GET',
          credentials: 'same-origin',
          cache: 'no-store',
        });

        if (!res.ok) {
          throw new Error(`服务端返回异常状态（HTTP ${res.status}），请稍后重试。`);
        }

        const contentType = (res.headers.get('content-type') || '').toLowerCase();
        if (contentType.includes('text/html') || contentType.includes('application/json')) {
          throw new Error(
            '下载请求返回了网页/接口提示而非目标文件，请刷新页面确认网络与登录代理正常后重试。'
          );
        }

        const expectedLen = Number(res.headers.get('content-length') || 0);
        const chunks: BlobPart[] = [];
        let received = 0;

        if (res.body && typeof res.body.getReader === 'function') {
          const reader = res.body.getReader();
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.byteLength > 0) {
              chunks.push(value);
              received += value.byteLength;
              const pct =
                expectedLen > 0 ? Math.min(99, Math.round((received / expectedLen) * 100)) : 50;
              setExportDownload((prev) => ({
                ...prev,
                loadedBytes: received,
                totalBytes: expectedLen,
                progressPct: pct,
              }));
            }
          }
        } else {
          const buf = await res.arrayBuffer();
          received = buf.byteLength;
          chunks.push(buf);
        }

        if (expectedLen > 0 && received < expectedLen) {
          throw new Error(
            `文件传输不完整（仅收到 ${(received / 1024 / 1024).toFixed(2)} MB / 应为 ${(expectedLen / 1024 / 1024).toFixed(2)} MB），可能是跨境网络波动中断，请点击重试。`
          );
        }

        const blob = new Blob(chunks, { type: spec.mimeType });
        const headBuf = await blob.slice(0, 16).arrayBuffer();
        const check = verifyExportBinaryHeader(kind, new Uint8Array(headBuf));
        if (!check.ok) {
          throw new Error(check.reason);
        }

        setExportDownload((prev) => ({
          ...prev,
          progressPct: 100,
          loadedBytes: received,
        }));

        const objectUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = spec.downloadName;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(objectUrl), 15_000);

        showToast(
          `校验通过，已开始保存 ${spec.downloadName}（${(received / 1024 / 1024).toFixed(2)} MB）`
        );
        setExportDownload({
          activeKind: null,
          progressPct: 0,
          loadedBytes: 0,
          totalBytes: 0,
          error: '',
        });
      } catch (err) {
        const msg =
          err instanceof Error && err.message
            ? err.message
            : '下载连接中断，请检查网络后重试或点击下方备用直链下载。';
        setExportDownload({
          activeKind: null,
          progressPct: 0,
          loadedBytes: 0,
          totalBytes: 0,
          error: msg.toLowerCase().includes('failed to fetch')
            ? '浏览器无法连接到下载接口（可能代理/VPN 波动或页面已休眠），请确认网络连通后重试，或点击「备用浏览器直链下载」。'
            : msg,
        });
      }
    },
    [showToast]
  );

  // Hydrate localStorage & theme on mount
  useEffect(() => {
    const local = loadLocalWorkspace();
    setWorkspace(local);
    setActiveSessionId(local.sessions[0]?.id || 'session_welcome');
    setHydrated(true);

    const savedTheme =
      window.localStorage.getItem('nexus_theme') ||
      window.localStorage.getItem('easel_theme');
    const prefersDark =
      savedTheme === 'dark' ||
      (!savedTheme && window.matchMedia('(prefers-color-scheme: dark)').matches);
    setDark(prefersDark);
    document.documentElement.classList.toggle('dark', prefersDark);
  }, []);

  // Persist to localStorage after hydration
  useEffect(() => {
    if (!hydrated) return;
    saveLocalWorkspace(workspace);
  }, [workspace, hydrated]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Load Firestore data once signed in (gracefully degrades to local mode if Google cloud is unreachable)
  const uid = user?.uid ?? null;
  useEffect(() => {
    if (!authReady || !uid) return;
    let active = true;
    setSyncNotice('同步云端数据…');
    canReachFirebaseCloud(5000)
      .then((reachable) => {
        if (!active) return null;
        if (!reachable) {
          setSyncNotice('本地模式（云端暂不可达）');
          return null;
        }
        return fetchCloudWorkspace(uid);
      })
      .then((cloud) => {
        if (!active || !cloud) return;
        setWorkspace((prev) => {
          const personas =
            cloud.personas.length > 0 ? cloud.personas : prev.personas;
          return {
            ...prev,
            ideas: cloud.ideas.length > 0 ? cloud.ideas : prev.ideas,
            schedule: cloud.schedule.length > 0 ? cloud.schedule : prev.schedule,
            outputs: cloud.outputs.length > 0 ? cloud.outputs : prev.outputs,
            personas,
            activePersonaId: personas.some((p) => p.id === prev.activePersonaId)
              ? prev.activePersonaId
              : personas[0].id,
            accounts: cloud.accounts.length > 0 ? cloud.accounts : prev.accounts,
            rssSources:
              cloud.rssSources.length > 0 ? cloud.rssSources : prev.rssSources,
            performanceLogs:
              cloud.performanceLogs.length > 0
                ? cloud.performanceLogs
                : prev.performanceLogs,
          };
        });
        setSyncNotice('已同步云端');
      })
      .catch((err) => {
        if (!active) return;
        if (isFirestoreNetworkError(err)) {
          console.warn('Nexus cloud sync paused (network unreachable); using local storage.');
          setSyncNotice('本地模式（云端暂不可达）');
        } else {
          console.error('Cloud workspace load failed:', err);
          setSyncNotice('本地模式');
        }
      });
    return () => {
      active = false;
    };
  }, [authReady, uid]);

  // Fetch live feeds from our real multi-platform crawler API
  const refreshFeeds = useCallback(async (force = false) => {
    setFeedsLoading(true);
    try {
      const res = await fetch('/api/trends', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platforms: selectedPlatformsRef.current,
          customSources: customRssRef.current.map((s) => ({
            id: s.id,
            name: s.name,
            url: s.url,
            region: s.region,
          })),
          force,
        }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data.feeds)) {
        setFeeds(data.feeds);
        setFeedsUpdatedAt(data.fetchedAt || new Date().toISOString());
      }
    } catch (err) {
      console.error('Live trend fetch error:', err);
    } finally {
      setFeedsLoading(false);
    }
  }, []);

  // Hydrate server-side active credential IDs (no secrets ever sent to client)
  const refreshCredentialSession = useCallback(async () => {
    try {
      const res = await fetch('/api/accounts/session', {
        credentials: 'include',
      });
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.activeAccountIds)) {
        setActiveCredentialIds(data.activeAccountIds);
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  // Trigger initial live trend fetch & session hydration once ready
  useEffect(() => {
    if (!hydrated) return;
    refreshFeeds(false);
    refreshCredentialSession();
  }, [hydrated, refreshFeeds, refreshCredentialSession]);

  const toggleTheme = () => {
    setDark((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle('dark', next);
      window.localStorage.setItem('nexus_theme', next ? 'dark' : 'light');
      return next;
    });
  };

  const handleGoogleSignIn = async () => {
    try {
      await signInWithGoogle();
      showToast('已连接 Google 账号，云端同步已开启');
    } catch (err) {
      if (isFirestoreNetworkError(err)) {
        showToast('当前网络暂无法连接 Google 云端服务，已继续使用本地存储');
      } else {
        console.warn('Google sign in cancelled or unavailable:', err);
        showToast('登录未完成，当前继续使用本地存储');
      }
    }
  };

  const handleSignOut = async () => {
    await logOutFirebase();
    setSyncNotice('');
    showToast('已退出云端账号，切换回本地存储');
  };

  // --- CRUD Handlers (Local immediate + Async Cloud Sync when signed in) ---
  const activePersona =
    workspace.personas.find((p) => p.id === workspace.activePersonaId) ??
    workspace.personas[0] ??
    createDefaultPersona();

  const handleCreateIdea = useCallback(
    (input: {
      title: string;
      note?: string;
      source?: string;
      sourceUrl?: string;
      status?: IdeaStatus;
    }) => {
      const now = new Date().toISOString();
      const item: IdeaItem = {
        id: makeSafeId('idea'),
        title: input.title.trim().slice(0, 200),
        note: (input.note || '').slice(0, 8000),
        source: (input.source || '热点雷达').slice(0, 100),
        sourceUrl: (input.sourceUrl || '').slice(0, 1000),
        status: input.status || 'pending',
        createdAt: now,
        updatedAt: now,
      };
      setWorkspace((prev) => ({ ...prev, ideas: [item, ...prev.ideas] }));
      if (uid) cloudCreateIdea(uid, item).catch(handleBackgroundCloudError);
      showToast('已存入选题库');
    },
    [uid, showToast]
  );

  const handleUpdateIdea = useCallback(
    (item: IdeaItem) => {
      setWorkspace((prev) => ({
        ...prev,
        ideas: prev.ideas.map((x) => (x.id === item.id ? item : x)),
      }));
      if (uid) cloudUpdateIdea(uid, item).catch(handleBackgroundCloudError);
    },
    [uid]
  );

  const handleDeleteIdea = useCallback(
    (id: string) => {
      setWorkspace((prev) => ({
        ...prev,
        ideas: prev.ideas.filter((x) => x.id !== id),
      }));
      if (uid) cloudDeleteDoc('ideas', id).catch(handleBackgroundCloudError);
    },
    [uid]
  );

  const handleCreateSchedule = useCallback(
    (input: {
      title: string;
      date: string;
      time: string;
      platform: string;
      kind: ScheduleKind;
      status: ScheduleStatus;
      note: string;
    }) => {
      const now = new Date().toISOString();
      const item: ScheduleItem = {
        id: makeSafeId('sched'),
        ...input,
        createdAt: now,
        updatedAt: now,
      };
      setWorkspace((prev) => ({ ...prev, schedule: [item, ...prev.schedule] }));
      if (uid) cloudCreateSchedule(uid, item).catch(handleBackgroundCloudError);
      showToast('已加入内容日历');
    },
    [uid, showToast]
  );

  const handleUpdateSchedule = useCallback(
    (item: ScheduleItem) => {
      setWorkspace((prev) => ({
        ...prev,
        schedule: prev.schedule.map((x) => (x.id === item.id ? item : x)),
      }));
      if (uid) cloudUpdateSchedule(uid, item).catch(handleBackgroundCloudError);
    },
    [uid]
  );

  const handleDeleteSchedule = useCallback(
    (id: string) => {
      setWorkspace((prev) => ({
        ...prev,
        schedule: prev.schedule.filter((x) => x.id !== id),
      }));
      if (uid) cloudDeleteDoc('schedule', id).catch(handleBackgroundCloudError);
    },
    [uid]
  );

  const handleCreateOutput = useCallback(
    (input: {
      title: string;
      platform: string;
      skillKey: string;
      content: string;
      sourceTopic: string;
    }) => {
      const now = new Date().toISOString();
      const item: OutputArtifact = {
        id: makeSafeId('out'),
        ...input,
        createdAt: now,
        updatedAt: now,
      };
      setWorkspace((prev) => ({ ...prev, outputs: [item, ...prev.outputs] }));
      if (uid) cloudCreateOutput(uid, item).catch(handleBackgroundCloudError);
      showToast('已存入内容库');
    },
    [uid, showToast]
  );

  const handleUpdateOutput = useCallback(
    (item: OutputArtifact) => {
      setWorkspace((prev) => ({
        ...prev,
        outputs: prev.outputs.map((x) => (x.id === item.id ? item : x)),
      }));
      if (uid) cloudUpdateOutput(uid, item).catch(handleBackgroundCloudError);
    },
    [uid]
  );

  const handleDeleteOutput = useCallback(
    (id: string) => {
      setWorkspace((prev) => ({
        ...prev,
        outputs: prev.outputs.filter((x) => x.id !== id),
      }));
      if (uid) cloudDeleteDoc('outputs', id).catch(handleBackgroundCloudError);
    },
    [uid]
  );

  const handleCreatePersona = useCallback(
    (name: string) => {
      const base = createDefaultPersona();
      const created: PersonaProfile = {
        ...base,
        id: makeSafeId('persona'),
        name,
      };
      setWorkspace((prev) => ({
        ...prev,
        personas: [created, ...prev.personas],
        activePersonaId: created.id,
      }));
      if (uid) cloudSavePersona(uid, created, true).catch(handleBackgroundCloudError);
      showToast(`已新建画像「${name}」`);
    },
    [uid, showToast]
  );

  const handleSavePersona = useCallback(
    (persona: PersonaProfile) => {
      setWorkspace((prev) => ({
        ...prev,
        personas: prev.personas.map((p) => (p.id === persona.id ? persona : p)),
      }));
      if (uid) cloudSavePersona(uid, persona, false).catch(handleBackgroundCloudError);
      showToast('账号画像已更新并生效');
    },
    [uid, showToast]
  );

  const handleDeletePersona = useCallback(
    (id: string) => {
      setWorkspace((prev) => {
        const remaining = prev.personas.filter((p) => p.id !== id);
        if (remaining.length === 0) return prev;
        return {
          ...prev,
          personas: remaining,
          activePersonaId:
            prev.activePersonaId === id ? remaining[0].id : prev.activePersonaId,
        };
      });
      if (uid) cloudDeleteDoc('personas', id).catch(handleBackgroundCloudError);
    },
    [uid]
  );

  const handleCreateAccount = useCallback(
    (
      input: Omit<ManagedAccount, 'id' | 'createdAt' | 'updatedAt'>,
      fixedId?: string
    ) => {
      const now = new Date().toISOString();
      const item: ManagedAccount = {
        id: fixedId || makeSafeId('acc'),
        ...input,
        createdAt: now,
        updatedAt: now,
      };
      const nextAccounts = [item, ...workspaceRef.current.accounts];
      workspaceRef.current = { ...workspaceRef.current, accounts: nextAccounts };
      setWorkspace((prev) => ({ ...prev, accounts: [item, ...prev.accounts] }));
      if (uid) cloudCreateAccount(uid, item).catch(handleBackgroundCloudError);
      showToast('已添加矩阵账号');
    },
    [uid, showToast]
  );

  const handleUpdateAccount = useCallback(
    (acc: ManagedAccount) => {
      const updated: ManagedAccount = {
        ...acc,
        updatedAt: new Date().toISOString(),
      };
      workspaceRef.current = {
        ...workspaceRef.current,
        accounts: workspaceRef.current.accounts.map((a) =>
          a.id === updated.id ? updated : a
        ),
      };
      setWorkspace((prev) => ({
        ...prev,
        accounts: prev.accounts.map((a) => (a.id === updated.id ? updated : a)),
      }));
      if (uid) cloudUpdateAccount(uid, updated).catch(handleBackgroundCloudError);
    },
    [uid]
  );

  const handleDeleteAccount = useCallback(
    (id: string) => {
      workspaceRef.current = {
        ...workspaceRef.current,
        accounts: workspaceRef.current.accounts.filter((a) => a.id !== id),
      };
      setWorkspace((prev) => ({
        ...prev,
        accounts: prev.accounts.filter((a) => a.id !== id),
      }));
      setActiveCredentialIds((prev) => prev.filter((x) => x !== id));
      if (uid) cloudDeleteDoc('accounts', id).catch(handleBackgroundCloudError);
      fetch('/api/accounts/connect', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ accountId: id }),
      }).catch(() => {});
    },
    [uid]
  );

  const handleCreatePerformanceLog = useCallback(
    (input: Omit<PerformanceLog, 'id' | 'createdAt' | 'updatedAt'>) => {
      const now = new Date().toISOString();
      const item: PerformanceLog = {
        id: makeSafeId('perf'),
        ...input,
        snapshots: input.snapshots?.length
          ? input.snapshots
          : [
              {
                capturedAt: now,
                views: input.views,
                likes: input.likes,
                comments: input.comments,
                saves: input.saves,
                shares: input.shares,
              },
            ],
        createdAt: now,
        updatedAt: now,
      };
      workspaceRef.current = {
        ...workspaceRef.current,
        performanceLogs: [item, ...workspaceRef.current.performanceLogs],
      };
      setWorkspace((prev) => ({
        ...prev,
        performanceLogs: [item, ...prev.performanceLogs],
      }));
      if (uid) cloudCreatePerformanceLog(uid, item).catch(handleBackgroundCloudError);
      showToast('已录入真实表现数据');
    },
    [uid, showToast]
  );

  const handleUpdateLogMetrics = useCallback(
    (
      logId: string,
      nextMetrics: {
        views: number;
        likes: number;
        comments: number;
        saves: number;
        shares: number;
      }
    ) => {
      const snap = workspaceRef.current;
      const existing = snap.performanceLogs.find((l) => l.id === logId);
      if (!existing) return;

      const now = new Date().toISOString();
      const peerLogs = snap.performanceLogs.filter(
        (l) =>
          l.id !== logId &&
          ((existing.accountId && l.accountId === existing.accountId) ||
            l.platform === existing.platform)
      );
      const accountAvgEngagement =
        peerLogs.length > 0
          ? peerLogs.reduce(
              (sum, l) => sum + l.likes + l.comments + l.saves + l.shares,
              0
            ) / peerLogs.length
          : 0;

      const newAlerts = detectMetricAnomaliesForPost(
        {
          logId: existing.id,
          accountId: existing.accountId,
          platform: existing.platform,
          title: existing.title,
          postUrl: existing.postUrl,
          previous: {
            views: existing.views,
            likes: existing.likes,
            comments: existing.comments,
            saves: existing.saves,
            shares: existing.shares,
          },
          current: nextMetrics,
        },
        snap.anomalyThresholds,
        accountAvgEngagement,
        now
      );

      const updatedLog: PerformanceLog = {
        ...existing,
        views: nextMetrics.views,
        likes: nextMetrics.likes,
        comments: nextMetrics.comments,
        saves: nextMetrics.saves,
        shares: nextMetrics.shares,
        snapshots: [
          ...(existing.snapshots || []),
          {
            capturedAt: now,
            ...nextMetrics,
          },
        ].slice(-20),
        updatedAt: now,
      };

      workspaceRef.current = {
        ...workspaceRef.current,
        performanceLogs: workspaceRef.current.performanceLogs.map((l) =>
          l.id === logId ? updatedLog : l
        ),
        anomalyAlerts:
          newAlerts.length > 0
            ? [...newAlerts, ...workspaceRef.current.anomalyAlerts].slice(0, 100)
            : workspaceRef.current.anomalyAlerts,
      };

      setWorkspace((prev) => ({
        ...prev,
        performanceLogs: prev.performanceLogs.map((l) =>
          l.id === logId ? updatedLog : l
        ),
        anomalyAlerts:
          newAlerts.length > 0
            ? [...newAlerts, ...prev.anomalyAlerts].slice(0, 100)
            : prev.anomalyAlerts,
      }));

      if (uid) cloudUpdatePerformanceLog(uid, updatedLog).catch(handleBackgroundCloudError);
      if (newAlerts.length > 0) {
        showToast(`监测到 ${newAlerts.length} 条内容数据异动，请前往异动监测查看`);
      } else {
        showToast('内容数据快照已更新');
      }
    },
    [uid, showToast]
  );

  const handleApplySyncedData = useCallback(
    (payload: SyncedAccountPayload): number => {
      const snap = workspaceRef.current;
      const targetAccount = snap.accounts.find((a) => a.id === payload.accountId);
      if (!targetAccount) return 0;

      const now = payload.syncedAt || new Date().toISOString();

      // Compute average views/engagements from synced posts if available
      const syncedAvgViews =
        payload.posts.length > 0
          ? Math.round(
              payload.posts.reduce((sum, p) => sum + p.views, 0) /
                payload.posts.length
            )
          : targetAccount.avgViews;
      const syncedAvgEng =
        payload.posts.length > 0
          ? Math.round(
              payload.posts.reduce(
                (sum, p) => sum + p.likes + p.comments + p.saves + p.shares,
                0
              ) / payload.posts.length
            )
          : targetAccount.avgEngagements;

      const updatedAccount: ManagedAccount = {
        ...targetAccount,
        followers: payload.followers,
        postsCount: payload.postsCount,
        profileUrl: payload.profileUrl || targetAccount.profileUrl,
        externalId: payload.externalId || targetAccount.externalId,
        avgViews: syncedAvgViews,
        avgEngagements: syncedAvgEng,
        lastSyncedAt: now,
        updatedAt: now,
      };

      // Existing logs for this account to compute baseline average engagement
      const accountLogs = snap.performanceLogs.filter(
        (l) => l.accountId === payload.accountId
      );
      const accountAvgEngagement =
        accountLogs.length > 0
          ? accountLogs.reduce(
              (sum, l) => sum + l.likes + l.comments + l.saves + l.shares,
              0
            ) / accountLogs.length
          : syncedAvgEng;

      const nextLogs = [...snap.performanceLogs];
      const generatedAlerts: ContentAnomalyAlert[] = [];
      const logsToCreate: PerformanceLog[] = [];
      const logsToUpdate: PerformanceLog[] = [];

      for (const post of payload.posts) {
        const matchIdx = nextLogs.findIndex(
          (l) =>
            (l.accountId === payload.accountId &&
              l.externalPostId &&
              post.externalPostId &&
              l.externalPostId === post.externalPostId) ||
            (post.postUrl && l.postUrl && l.postUrl === post.postUrl)
        );

        if (matchIdx >= 0) {
          const prevLog = nextLogs[matchIdx];
          const alerts = detectMetricAnomaliesForPost(
            {
              logId: prevLog.id,
              accountId: payload.accountId,
              platform: targetAccount.platform,
              title: post.title || prevLog.title,
              postUrl: post.postUrl || prevLog.postUrl,
              previous: {
                views: prevLog.views,
                likes: prevLog.likes,
                comments: prevLog.comments,
                saves: prevLog.saves,
                shares: prevLog.shares,
              },
              current: {
                views: post.views,
                likes: post.likes,
                comments: post.comments,
                saves: post.saves,
                shares: post.shares,
              },
            },
            snap.anomalyThresholds,
            accountAvgEngagement,
            now
          );
          if (alerts.length > 0) {
            generatedAlerts.push(...alerts);
          }

          const changed =
            prevLog.views !== post.views ||
            prevLog.likes !== post.likes ||
            prevLog.comments !== post.comments ||
            prevLog.saves !== post.saves ||
            prevLog.shares !== post.shares;

          const updatedLog: PerformanceLog = {
            ...prevLog,
            accountId: payload.accountId,
            externalPostId: post.externalPostId || prevLog.externalPostId,
            title: post.title || prevLog.title,
            postUrl: post.postUrl || prevLog.postUrl,
            views: post.views,
            likes: post.likes,
            comments: post.comments,
            saves: post.saves,
            shares: post.shares,
            snapshots: changed
              ? [
                  ...(prevLog.snapshots || []),
                  {
                    capturedAt: now,
                    views: post.views,
                    likes: post.likes,
                    comments: post.comments,
                    saves: post.saves,
                    shares: post.shares,
                  },
                ].slice(-20)
              : prevLog.snapshots,
            updatedAt: now,
          };
          nextLogs[matchIdx] = updatedLog;
          if (changed) logsToUpdate.push(updatedLog);
        } else {
          const createdLog: PerformanceLog = {
            id: makeSafeId('perf'),
            accountId: payload.accountId,
            externalPostId: post.externalPostId,
            title: post.title.slice(0, 200) || '同步内容',
            platform: targetAccount.platform,
            publishedDate: /^\d{4}-\d{2}-\d{2}$/.test(post.publishedDate)
              ? post.publishedDate
              : now.slice(0, 10),
            views: post.views,
            likes: post.likes,
            comments: post.comments,
            saves: post.saves,
            shares: post.shares,
            conversions: 0,
            spend: 0,
            revenue: 0,
            postUrl: post.postUrl || '',
            snapshots: [
              {
                capturedAt: now,
                views: post.views,
                likes: post.likes,
                comments: post.comments,
                saves: post.saves,
                shares: post.shares,
              },
            ],
            createdAt: now,
            updatedAt: now,
          };
          nextLogs.unshift(createdLog);
          logsToCreate.push(createdLog);
        }
      }

      workspaceRef.current = {
        ...workspaceRef.current,
        accounts: workspaceRef.current.accounts.map((a) =>
          a.id === updatedAccount.id ? updatedAccount : a
        ),
        performanceLogs: nextLogs,
        anomalyAlerts:
          generatedAlerts.length > 0
            ? [...generatedAlerts, ...workspaceRef.current.anomalyAlerts].slice(0, 100)
            : workspaceRef.current.anomalyAlerts,
      };

      setWorkspace((prev) => ({
        ...prev,
        accounts: prev.accounts.map((a) =>
          a.id === updatedAccount.id ? updatedAccount : a
        ),
        performanceLogs: nextLogs,
        anomalyAlerts:
          generatedAlerts.length > 0
            ? [...generatedAlerts, ...prev.anomalyAlerts].slice(0, 100)
            : prev.anomalyAlerts,
      }));

      if (uid) {
        cloudUpdateAccount(uid, updatedAccount).catch(handleBackgroundCloudError);
        for (const l of logsToCreate) {
          cloudCreatePerformanceLog(uid, l).catch(handleBackgroundCloudError);
        }
        for (const l of logsToUpdate) {
          cloudUpdatePerformanceLog(uid, l).catch(handleBackgroundCloudError);
        }
      }

      return generatedAlerts.length;
    },
    [uid]
  );

  // Automatic periodic background sync for syncable accounts
  useEffect(() => {
    if (!hydrated || workspace.autoSyncMinutes <= 0) return;
    const intervalMs = workspace.autoSyncMinutes * 60_000;
    const timer = window.setInterval(async () => {
      const syncable = workspaceRef.current.accounts.filter(
        (a) => a.connectorType && a.connectorType !== 'manual'
      );
      if (syncable.length === 0) return;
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
              instanceUrl: acc.instanceUrl,
              externalId: acc.externalId,
            }),
          });
          const data = await res.json();
          if (res.ok) {
            totalAlerts += handleApplySyncedData({
              accountId: acc.id,
              followers: Number(data.followers) || 0,
              postsCount: Number(data.postsCount) || 0,
              profileUrl: data.profileUrl,
              externalId: data.externalId,
              syncedAt: data.syncedAt || new Date().toISOString(),
              posts: Array.isArray(data.posts) ? data.posts : [],
            });
          }
        } catch {
          // Ignore transient auto-sync network failure
        }
      }
      if (totalAlerts > 0) {
        showToast(`定时自动同步完成，新增 ${totalAlerts} 条内容异动提醒`);
      }
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [hydrated, workspace.autoSyncMinutes, handleApplySyncedData, showToast]);

  const handleRecordDirectPublish = useCallback(
    (record: {
      accountId?: string;
      externalPostId?: string;
      title: string;
      platformLabel: string;
      postUrl: string;
    }) => {
      const now = new Date();
      const dateStr = now.toISOString().slice(0, 10);
      const timeStr = now.toTimeString().slice(0, 5);
      handleCreateSchedule({
        title: record.title,
        date: dateStr,
        time: timeStr,
        platform: record.platformLabel,
        kind: 'content',
        status: 'published',
        note: record.postUrl
          ? `发布中心一键直发：${record.postUrl}`
          : '由发布中心一键直发',
      });
      handleCreatePerformanceLog({
        accountId: record.accountId,
        externalPostId: record.externalPostId,
        title: record.title,
        platform: record.platformLabel,
        publishedDate: dateStr,
        views: 0,
        likes: 0,
        comments: 0,
        saves: 0,
        shares: 0,
        conversions: 0,
        spend: 0,
        revenue: 0,
        postUrl: record.postUrl || '',
      });
      showToast('已直发并纳入内容动态监测');
    },
    [handleCreateSchedule, handleCreatePerformanceLog, showToast]
  );

  const handleDeletePerformanceLog = useCallback(
    (id: string) => {
      setWorkspace((prev) => ({
        ...prev,
        performanceLogs: prev.performanceLogs.filter((l) => l.id !== id),
      }));
      if (uid) cloudDeleteDoc('performance_logs', id).catch(handleBackgroundCloudError);
    },
    [uid]
  );

  const handleAcknowledgeAlert = useCallback((alertId: string) => {
    setWorkspace((prev) => ({
      ...prev,
      anomalyAlerts: prev.anomalyAlerts.map((a) =>
        a.id === alertId ? { ...a, acknowledged: true } : a
      ),
    }));
  }, []);

  const handleClearAcknowledgedAlerts = useCallback(() => {
    setWorkspace((prev) => ({
      ...prev,
      anomalyAlerts: prev.anomalyAlerts.filter((a) => !a.acknowledged),
    }));
  }, []);

  const handleUpdateThresholds = useCallback(
    (next: AnomalyThresholdConfig) => {
      setWorkspace((prev) => ({ ...prev, anomalyThresholds: next }));
      showToast('异动监测阈值已保存');
    },
    [showToast]
  );

  const handleChangeAutoSyncMinutes = useCallback(
    (minutes: number) => {
      setWorkspace((prev) => ({ ...prev, autoSyncMinutes: minutes }));
      showToast(
        minutes > 0 ? `已开启每 ${minutes} 分钟自动同步` : '已切换为手动同步'
      );
    },
    [showToast]
  );

  // --- KOL Cooperation CRUD Handlers ---
  const handleAddKolCreator = useCallback(
    (
      input: Omit<KolCreator, 'id' | 'createdAt' | 'updatedAt'>
    ): { added: boolean; creator: KolCreator } => {
      const now = new Date().toISOString();
      const targetKey = dedupeKeyForKol(input.platform, input.handle);
      const existing = workspaceRef.current.kolCreators.find(
        (c) => dedupeKeyForKol(c.platform, c.handle) === targetKey
      );
      if (existing) {
        const merged: KolCreator = {
          ...existing,
          nickname: input.nickname || existing.nickname,
          profileUrl: input.profileUrl || existing.profileUrl,
          bio: input.bio || existing.bio,
          followers: input.followers ?? existing.followers,
          avgViews: input.avgViews ?? existing.avgViews,
          medianViews: input.medianViews ?? existing.medianViews,
          medianLikes: input.medianLikes ?? existing.medianLikes,
          engagementRatePct: input.engagementRatePct ?? existing.engagementRatePct,
          email: existing.email || input.email,
          hasDirectContact: Boolean(existing.email || input.email),
          recentWorks:
            input.recentWorks.length > 0 ? input.recentWorks : existing.recentWorks,
          metricsUpdatedAt: input.metricsUpdatedAt || now,
          updatedAt: now,
        };
        const nextList = workspaceRef.current.kolCreators.map((c) =>
          c.id === existing.id ? merged : c
        );
        workspaceRef.current = { ...workspaceRef.current, kolCreators: nextList };
        setWorkspace((prev) => ({
          ...prev,
          kolCreators: prev.kolCreators.map((c) =>
            c.id === existing.id ? merged : c
          ),
        }));
        return { added: false, creator: merged };
      }

      const created: KolCreator = {
        id: makeSafeId('kol'),
        ...input,
        createdAt: now,
        updatedAt: now,
      };
      workspaceRef.current = {
        ...workspaceRef.current,
        kolCreators: [created, ...workspaceRef.current.kolCreators],
      };
      setWorkspace((prev) => ({
        ...prev,
        kolCreators: [created, ...prev.kolCreators],
      }));
      return { added: true, creator: created };
    },
    []
  );

  const handleUpdateKolCreator = useCallback((creator: KolCreator) => {
    const updated: KolCreator = {
      ...creator,
      updatedAt: new Date().toISOString(),
    };
    workspaceRef.current = {
      ...workspaceRef.current,
      kolCreators: workspaceRef.current.kolCreators.map((c) =>
        c.id === updated.id ? updated : c
      ),
    };
    setWorkspace((prev) => ({
      ...prev,
      kolCreators: prev.kolCreators.map((c) =>
        c.id === updated.id ? updated : c
      ),
    }));
  }, []);

  const handleDeleteKolCreator = useCallback((id: string) => {
    workspaceRef.current = {
      ...workspaceRef.current,
      kolCreators: workspaceRef.current.kolCreators.filter((c) => c.id !== id),
    };
    setWorkspace((prev) => ({
      ...prev,
      kolCreators: prev.kolCreators.filter((c) => c.id !== id),
    }));
  }, []);

  const handleSaveKolTemplates = useCallback(
    (templates: KolOutreachTemplate[]) => {
      workspaceRef.current = { ...workspaceRef.current, kolTemplates: templates };
      setWorkspace((prev) => ({ ...prev, kolTemplates: templates }));
    },
    []
  );

  const handleAddKolPlacement = useCallback(
    (input: Omit<KolPlacement, 'id' | 'updatedAt'>) => {
      const item: KolPlacement = {
        id: makeSafeId('kolp'),
        ...input,
        updatedAt: new Date().toISOString(),
      };
      workspaceRef.current = {
        ...workspaceRef.current,
        kolPlacements: [item, ...workspaceRef.current.kolPlacements],
      };
      setWorkspace((prev) => ({
        ...prev,
        kolPlacements: [item, ...prev.kolPlacements],
      }));
    },
    []
  );

  const handleUpdateKolPlacement = useCallback((placement: KolPlacement) => {
    const updated: KolPlacement = {
      ...placement,
      updatedAt: new Date().toISOString(),
    };
    workspaceRef.current = {
      ...workspaceRef.current,
      kolPlacements: workspaceRef.current.kolPlacements.map((p) =>
        p.id === updated.id ? updated : p
      ),
    };
    setWorkspace((prev) => ({
      ...prev,
      kolPlacements: prev.kolPlacements.map((p) =>
        p.id === updated.id ? updated : p
      ),
    }));
  }, []);

  const handleDeleteKolPlacement = useCallback((id: string) => {
    workspaceRef.current = {
      ...workspaceRef.current,
      kolPlacements: workspaceRef.current.kolPlacements.filter((p) => p.id !== id),
    };
    setWorkspace((prev) => ({
      ...prev,
      kolPlacements: prev.kolPlacements.filter((p) => p.id !== id),
    }));
  }, []);

  const handleChangeKolBrief = useCallback((brief: string) => {
    workspaceRef.current = { ...workspaceRef.current, kolBrief: brief };
    setWorkspace((prev) => ({ ...prev, kolBrief: brief }));
  }, []);

  const handleAddCustomRss = useCallback(
    async (input: Omit<CustomRssSource, 'id' | 'createdAt' | 'updatedAt'>) => {
      const now = new Date().toISOString();
      const item: CustomRssSource = {
        id: makeSafeId('rss'),
        ...input,
        createdAt: now,
        updatedAt: now,
      };
      setWorkspace((prev) => ({
        ...prev,
        rssSources: [item, ...prev.rssSources],
      }));
      if (uid) await cloudCreateRssSource(uid, item).catch(handleBackgroundCloudError);
    },
    [uid]
  );

  const handleDeleteCustomRss = useCallback(
    async (id: string) => {
      setWorkspace((prev) => ({
        ...prev,
        rssSources: prev.rssSources.filter((s) => s.id !== id),
      }));
      if (uid) await cloudDeleteDoc('rss_sources', id).catch(handleBackgroundCloudError);
    },
    [uid]
  );

  const handleUseTopic = useCallback((prompt: string) => {
    setPendingChatPrompt(prompt);
    setPage('chat');
  }, []);

  const handleSendToPublish = useCallback((title: string, body: string) => {
    setPendingPublishDraft({ title, body });
    setPage('publish');
  }, []);

  const handleNewSession = () => {
    const now = new Date().toISOString();
    const next = {
      id: makeSafeId('sess'),
      title: '新运营对话',
      archived: false,
      createdAt: now,
      updatedAt: now,
      messages: [],
    };
    setWorkspace((prev) => ({ ...prev, sessions: [next, ...prev.sessions] }));
    setActiveSessionId(next.id);
  };

  const handleAppendMessages = (
    sessionId: string,
    userText: string,
    assistantText: string,
    sources: GroundingSource[],
    grounded: boolean
  ) => {
    const now = new Date().toISOString();
    setWorkspace((prev) => ({
      ...prev,
      sessions: prev.sessions.map((s) => {
        if (s.id !== sessionId) return s;
        const isFirst = s.messages.length === 0;
        return {
          ...s,
          title: isFirst ? userText.slice(0, 22) : s.title,
          updatedAt: now,
          messages: [
            ...s.messages,
            { id: makeSafeId('u'), role: 'user', content: userText, createdAt: now },
            {
              id: makeSafeId('a'),
              role: 'assistant',
              content: assistantText,
              createdAt: now,
              sources,
              grounded,
            },
          ],
        };
      }),
    }));
  };

  const navigateTo = (target: WorkspacePage) => {
    setPage(target);
    setMobileNavOpen(false);
  };

  const unreadAlertsCount = workspace.anomalyAlerts.filter(
    (a) => !a.acknowledged
  ).length;

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => navigateTo('dashboard')}
          className="text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap"
        >
          Nexus
        </button>
        <button
          type="button"
          aria-label="关闭侧边导航"
          onClick={() => setMobileNavOpen(false)}
          className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="主工作台导航">
        {NAV_GROUPS.map((group) => (
          <div key={group.title}>
            <div className="px-2.5 mb-1.5 text-[11px] font-medium text-slate-400 dark:text-slate-500">
              {group.title}
            </div>
            <ul className="space-y-0.5">
              {group.items.map(({ page: target, label, icon: Icon }) => {
                const active = page === target;
                return (
                  <li key={target}>
                    <button
                      type="button"
                      onClick={() => navigateTo(target)}
                      aria-current={active ? 'page' : undefined}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <Icon className="w-4 h-4 shrink-0" />
                        <span>{label}</span>
                      </span>
                      {target === 'accounts' && unreadAlertsCount > 0 && (
                        <span className="px-1.5 py-0.5 text-[10px] font-mono tabular-nums rounded bg-rose-600 text-white">
                          {unreadAlertsCount}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400 space-y-1.5 shrink-0">
        <div className="truncate">
          当前画像：<span className="text-slate-700 dark:text-slate-200 font-medium">{activePersona.name}</span>
        </div>
        <div className="text-[10px] text-slate-400 dark:text-slate-500">
          Nexus · 全域运营增效工作台
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#F8F9FA] dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:fixed lg:inset-y-0 bg-white dark:bg-[#131924] border-r border-slate-200 dark:border-slate-800 z-30">
        {renderSidebarContent()}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 max-w-[82vw] bg-white dark:bg-[#131924] h-full shadow-xl z-10">
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-60 flex flex-col min-w-0">
        {/* Clean 1-Row Top Header */}
        <header className="sticky top-0 z-20 h-14 bg-white/95 dark:bg-[#131924]/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="打开导航菜单"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden p-2 -ml-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-400 font-medium">Nexus</span>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">/</span>
              <h1 className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                {PAGE_LABELS[page]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {toast && (
              <span className="hidden md:inline text-xs font-medium text-emerald-700 dark:text-emerald-400 mr-2 whitespace-nowrap">
                {toast}
              </span>
            )}

            <button
              type="button"
              onClick={() => setReportModalOpen(true)}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Presentation className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
              汇报资料
            </button>

            <button
              type="button"
              aria-label={dark ? '切换至浅色模式' : '切换至深色模式'}
              onClick={toggleTheme}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            {user ? (
              <div className="flex items-center gap-2">
                <span className="hidden sm:inline text-xs text-slate-500 dark:text-slate-400 max-w-[140px] truncate">
                  {syncNotice || user.email}
                </span>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  退出云端
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={handleGoogleSignIn}
                className="h-9 px-3.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
              >
                <Cloud className="w-3.5 h-3.5" />
                Google 云端同步
              </button>
            )}
          </div>
        </header>

        {/* Active Module Viewport */}
        <main className="flex-1 p-4 lg:p-6 max-w-[1440px] w-full mx-auto">
          <ErrorBoundary>
            <AnimatePresence mode="wait">
              <motion.div
                key={page}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
              >
                {page === 'dashboard' && (
                  <DashboardView
                    feeds={feeds}
                    feedsLoading={feedsLoading}
                    ideas={workspace.ideas}
                    schedule={workspace.schedule}
                    outputs={workspace.outputs}
                    accounts={workspace.accounts}
                    alerts={workspace.anomalyAlerts}
                    kolCount={workspace.kolCreators.length}
                    activePersona={activePersona}
                    onNavigate={navigateTo}
                    onQuickSearch={(kw) => {
                      setInitialTrendSearch(kw);
                      setPage('trends');
                    }}
                    onSaveIdea={handleCreateIdea}
                    onUseTopic={handleUseTopic}
                  />
                )}

                {page === 'trends' && (
                  <TrendsView
                    selectedPlatforms={workspace.selectedTrendPlatforms}
                    onChangeSelectedPlatforms={(ids) =>
                      setWorkspace((prev) => ({
                        ...prev,
                        selectedTrendPlatforms: ids,
                      }))
                    }
                    customRssSources={workspace.rssSources}
                    onAddCustomRss={handleAddCustomRss}
                    onDeleteCustomRss={handleDeleteCustomRss}
                    onSaveIdea={handleCreateIdea}
                    onUseTopic={handleUseTopic}
                    initialSearchQuery={initialTrendSearch}
                    onClearInitialQuery={() => setInitialTrendSearch('')}
                    feeds={feeds}
                    feedsLoading={feedsLoading}
                    feedsUpdatedAt={feedsUpdatedAt}
                    onRefreshFeeds={refreshFeeds}
                  />
                )}

                {page === 'chat' && (
                  <ChatView
                    sessions={workspace.sessions}
                    activeSessionId={activeSessionId}
                    onSelectSession={setActiveSessionId}
                    onNewSession={handleNewSession}
                    onDeleteSession={(id) => {
                      setWorkspace((prev) => {
                        const next = prev.sessions.filter((s) => s.id !== id);
                        if (next.length === 0) return prev;
                        if (activeSessionId === id) setActiveSessionId(next[0].id);
                        return { ...prev, sessions: next };
                      });
                    }}
                    onArchiveSession={(id, archived) => {
                      setWorkspace((prev) => ({
                        ...prev,
                        sessions: prev.sessions.map((s) =>
                          s.id === id ? { ...s, archived } : s
                        ),
                      }));
                    }}
                    onAppendMessages={handleAppendMessages}
                    activePersona={activePersona}
                    pendingPrompt={pendingChatPrompt}
                    onConsumePendingPrompt={() => setPendingChatPrompt('')}
                    onSaveOutput={handleCreateOutput}
                    onSendToPublish={handleSendToPublish}
                  />
                )}

                {page === 'ideas' && (
                  <IdeasView
                    ideas={workspace.ideas}
                    onCreateIdea={handleCreateIdea}
                    onUpdateIdea={handleUpdateIdea}
                    onDeleteIdea={handleDeleteIdea}
                    onUseTopic={handleUseTopic}
                    onScheduleIdea={(idea) => {
                      handleCreateSchedule({
                        title: idea.title,
                        date: new Date().toISOString().slice(0, 10),
                        time: '18:00',
                        platform: '小红书',
                        kind: 'content',
                        status: 'idea',
                        note: idea.note,
                      });
                      setPage('calendar');
                    }}
                  />
                )}

                {page === 'calendar' && (
                  <CalendarView
                    items={workspace.schedule}
                    onCreateSchedule={handleCreateSchedule}
                    onUpdateSchedule={handleUpdateSchedule}
                    onDeleteSchedule={handleDeleteSchedule}
                  />
                )}

                {page === 'breakdown' && (
                  <BreakdownView
                    activePersona={activePersona}
                    onSaveIdea={handleCreateIdea}
                    onSaveOutput={handleCreateOutput}
                  />
                )}

                {page === 'skills' && (
                  <SkillsView
                    activePersona={activePersona}
                    onSaveOutput={handleCreateOutput}
                    onSendToPublish={handleSendToPublish}
                  />
                )}

                {page === 'outputs' && (
                  <OutputsView
                    outputs={workspace.outputs}
                    onCreateOutput={handleCreateOutput}
                    onUpdateOutput={handleUpdateOutput}
                    onDeleteOutput={handleDeleteOutput}
                    onSendToPublish={handleSendToPublish}
                  />
                )}

                {page === 'publish' && (
                  <PublishView
                    outputs={workspace.outputs}
                    accounts={workspace.accounts}
                    activeCredentialIds={activeCredentialIds}
                    activePersona={activePersona}
                    initialDraft={pendingPublishDraft}
                    initialTargetAccountId={pendingPublishTarget?.accountId}
                    initialPlatformKey={pendingPublishTarget?.platformKey}
                    onConsumeInitialDraft={() => setPendingPublishDraft(null)}
                    onConsumeInitialTarget={() => setPendingPublishTarget(null)}
                    onSchedulePublished={(title, platformLabel) =>
                      handleCreateSchedule({
                        title,
                        date: new Date().toISOString().slice(0, 10),
                        time: new Date().toTimeString().slice(0, 5),
                        platform: platformLabel,
                        kind: 'content',
                        status: 'published',
                        note: '由发布中心同步记录',
                      })
                    }
                    onRecordDirectPublish={handleRecordDirectPublish}
                    onNavigateAccounts={() => navigateTo('accounts')}
                  />
                )}

                {page === 'accounts' && (
                  <AccountsAnalyticsView
                    accounts={workspace.accounts}
                    logs={workspace.performanceLogs}
                    alerts={workspace.anomalyAlerts}
                    thresholds={workspace.anomalyThresholds}
                    autoSyncMinutes={workspace.autoSyncMinutes}
                    activeCredentialIds={activeCredentialIds}
                    activePersona={activePersona}
                    onCreateAccount={handleCreateAccount}
                    onUpdateAccount={handleUpdateAccount}
                    onDeleteAccount={handleDeleteAccount}
                    onCreateLog={handleCreatePerformanceLog}
                    onUpdateLogMetrics={handleUpdateLogMetrics}
                    onDeleteLog={handleDeletePerformanceLog}
                    onApplySyncedData={handleApplySyncedData}
                    onAcknowledgeAlert={handleAcknowledgeAlert}
                    onClearAcknowledgedAlerts={handleClearAcknowledgedAlerts}
                    onUpdateThresholds={handleUpdateThresholds}
                    onChangeAutoSyncMinutes={handleChangeAutoSyncMinutes}
                    onRefreshCredentialSession={refreshCredentialSession}
                    onGoPublishAccount={(accountId, platformKey) => {
                      setPendingPublishTarget({ accountId, platformKey });
                      navigateTo('publish');
                    }}
                    onDiagnosePostInChat={handleUseTopic}
                  />
                )}

                {page === 'kols' && (
                  <KolHubView
                    creators={workspace.kolCreators}
                    templates={workspace.kolTemplates}
                    placements={workspace.kolPlacements}
                    kolBrief={workspace.kolBrief}
                    activePersona={activePersona}
                    onChangeKolBrief={handleChangeKolBrief}
                    onAddCreator={handleAddKolCreator}
                    onUpdateCreator={handleUpdateKolCreator}
                    onDeleteCreator={handleDeleteKolCreator}
                    onSaveTemplates={handleSaveKolTemplates}
                    onAddPlacement={handleAddKolPlacement}
                    onUpdatePlacement={handleUpdateKolPlacement}
                    onDeletePlacement={handleDeleteKolPlacement}
                  />
                )}

                {page === 'profile' && (
                  <ProfileView
                    personas={workspace.personas}
                    activePersonaId={workspace.activePersonaId}
                    onSelectPersona={(id) =>
                      setWorkspace((prev) => ({ ...prev, activePersonaId: id }))
                    }
                    onCreatePersona={handleCreatePersona}
                    onSavePersona={handleSavePersona}
                    onDeletePersona={handleDeletePersona}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          </ErrorBoundary>
        </main>
      </div>

      {/* Report PPT & Demo Video Download Modal */}
      {reportModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60"
          role="dialog"
          aria-modal="true"
          aria-label="Nexus 汇报 PPT 与演示视频下载"
        >
          <div className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full p-5 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Nexus 汇报资料中心（PPT & 演示视频）
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  可直接下载到本地，并保存至目标目录。
                </p>
              </div>
              <button
                type="button"
                aria-label="关闭汇报资料弹窗"
                onClick={() => setReportModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <span className="text-slate-500">建议本地保存目录：</span>
                <code className="font-mono text-slate-800 dark:text-slate-200 break-all">
                  F:\1 HDesign\工作\2026\运营\运营平台Nexus
                </code>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard
                    ?.writeText('F:\\1 HDesign\\工作\\2026\\运营\\运营平台Nexus')
                    .then(() => showToast('已复制本地目标目录路径'))
                    .catch(() => {});
                }}
                className="h-7 px-2.5 rounded border border-slate-200 dark:border-slate-700 hover:bg-white dark:hover:bg-slate-800 text-[11px] inline-flex items-center gap-1 shrink-0"
              >
                <Copy className="w-3 h-3" />
                复制路径
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    <Presentation className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                    汇报演示文稿 (.pptx · 1.6 MB)
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    10 页 16:9 宽屏汇报 PPT，包含 Nexus 平台定位、六大核心能力实景截图、多维营销日历与 KOL 投放闭环。
                  </p>
                </div>
                <div className="space-y-1.5">
                  <button
                    type="button"
                    disabled={exportDownload.activeKind !== null}
                    onClick={() => handleDownloadExport('pptx')}
                    className="w-full h-9 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
                  >
                    {exportDownload.activeKind === 'pptx' ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        校验下载中 {exportDownload.progressPct}%
                      </>
                    ) : (
                      <>
                        <Download className="w-3.5 h-3.5" />
                        下载 Nexus_运营工作台汇报.pptx
                      </>
                    )}
                  </button>
                  <a
                    href="/api/exports/pptx?download=1"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full text-[11px] text-slate-500 hover:text-blue-700 dark:hover:text-blue-400 inline-flex items-center justify-center gap-1 py-0.5"
                  >
                    <ExternalLink className="w-3 h-3" />
                    备用浏览器直链下载
                  </a>
                </div>
              </div>

              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-3">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                    <Video className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                    自动操作汇报视频 (.mp4 · 2K · 11.3 MB)
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    2K（2560×1440）30fps 超清录制，含片头封面、4 大亮点章节页、全程底部介绍字幕与自动光标操作，时长 2 分 02 秒。
                  </p>
                </div>
                <div className="space-y-1.5">
                  <button
                    type="button"
                    disabled={exportDownload.activeKind !== null}
                    onClick={() => handleDownloadExport('video')}
                    className="w-full h-9 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
                  >
                    {exportDownload.activeKind === 'video' ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        校验下载中 {exportDownload.progressPct}% (
                        {(exportDownload.loadedBytes / 1024 / 1024).toFixed(1)} MB)
                      </>
                    ) : (
                      <>
                        <Download className="w-3.5 h-3.5" />
                        下载 Nexus_汇报演示视频.mp4 (2K)
                      </>
                    )}
                  </button>
                  <a
                    href="/api/exports/video?download=1"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full text-[11px] text-slate-500 hover:text-blue-700 dark:hover:text-blue-400 inline-flex items-center justify-center gap-1 py-0.5"
                  >
                    <ExternalLink className="w-3 h-3" />
                    备用浏览器直链下载
                  </a>
                </div>
              </div>
            </div>

            {exportDownload.error && (
              <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="font-medium">下载完整性校验未通过（已阻止保存损坏文件）</p>
                  <p>{exportDownload.error}</p>
                </div>
              </div>
            )}

            <div className="rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950">
              <video
                controls
                preload="metadata"
                poster="/api/exports/poster"
                className="w-full aspect-video"
                src="/api/exports/video"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
