'use client';

import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import { db } from './firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import type {
  AnomalyThresholdConfig,
  ChatSession,
  ContentAnomalyAlert,
  CustomRssSource,
  IdeaItem,
  KolCreator,
  KolOutreachTemplate,
  KolPlacement,
  ManagedAccount,
  OutputArtifact,
  PerformanceLog,
  PersonaProfile,
  ScheduleItem,
} from './types';
import { DEFAULT_ANOMALY_THRESHOLDS } from './ops-logic';
import { createDefaultKolTemplates } from './kol-logic';

export const LOCAL_STORAGE_KEY = 'easel_ops_workspace_v1';

export function makeSafeId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

export function createDefaultPersona(): PersonaProfile {
  const now = new Date().toISOString();
  return {
    id: 'persona_default',
    name: '默认运营主账号（请按真实业务修改）',
    identity:
      '# 账号定位\n- 核心领域：请填写你的行业赛道（如：效率工具 / 消费品 / 出海 SaaS / 科研科普）\n- 独特价值：提供可验证的一手实操经验与行业洞察\n- 变现/增长目标：自然搜索获客、私域转化或品牌声量',
    audience:
      '# 目标受众\n- 核心人群：22-38岁一线及新一线职场人/从业者\n- 痛点需求：信息过载、缺少可直接落地的操作框架与真实对比\n- 阅读场景：通勤碎片化浏览 + 工作日收藏复看',
    style:
      '# 语言风格\n- 语气：理性、克制、直接给结论，少用夸张感叹号\n- 表达习惯：先抛真实问题或反常识结论，再用分点步骤展开\n- 禁用词：全网第一、稳赚不赔、绝对有效、空洞AI套话',
    platforms:
      '# 矩阵平台分工\n- 主阵地：小红书（图文干货）、微信公众号（深度长文）\n- 扩量渠道：抖音/视频号（60秒核心观点口播）、知乎（长尾搜索回答）\n- 海外同步：X (Twitter) / LinkedIn（英文专业洞察）',
    preferences:
      '# 创作偏好\n- 所有案例与数据必须有公开来源或自身后台实测依据\n- 标题优先包含核心搜索关键词，方便自然流量长尾分发\n- 每篇结尾预留自然互动提问，便于评论区置顶承接',
    memory:
      '# 历史复盘记忆\n- 尚未录入复盘结论：请在「矩阵与复盘」录入真实发布数据后，将验证有效的标题套路与结构沉淀到此档案。',
    createdAt: now,
    updatedAt: now,
  };
}

export interface WorkspaceState {
  ideas: IdeaItem[];
  schedule: ScheduleItem[];
  outputs: OutputArtifact[];
  personas: PersonaProfile[];
  activePersonaId: string;
  accounts: ManagedAccount[];
  rssSources: CustomRssSource[];
  performanceLogs: PerformanceLog[];
  anomalyAlerts: ContentAnomalyAlert[];
  anomalyThresholds: AnomalyThresholdConfig;
  autoSyncMinutes: number;
  kolCreators: KolCreator[];
  kolTemplates: KolOutreachTemplate[];
  kolPlacements: KolPlacement[];
  kolBrief: string;
  sessions: ChatSession[];
  selectedTrendPlatforms: string[];
}

export const DEFAULT_SELECTED_PLATFORMS = [
  'weibo',
  'douyin',
  'xiaohongshu',
  'zhihu',
  'bilibili',
  'toutiao',
  'baidu',
  'juejin',
  'bluesky',
  'gtrends_us',
  'hackernews',
  'producthunt',
  'github',
  'huggingface',
];

export function createEmptyWorkspace(): WorkspaceState {
  const defaultPersona = createDefaultPersona();
  const now = new Date().toISOString();
  return {
    ideas: [],
    schedule: [],
    outputs: [],
    personas: [defaultPersona],
    activePersonaId: defaultPersona.id,
    accounts: [],
    rssSources: [],
    performanceLogs: [],
    anomalyAlerts: [],
    anomalyThresholds: { ...DEFAULT_ANOMALY_THRESHOLDS },
    autoSyncMinutes: 0,
    kolCreators: [],
    kolTemplates: createDefaultKolTemplates(),
    kolPlacements: [],
    kolBrief: '',
    sessions: [
      {
        id: 'session_welcome',
        title: '新运营对话',
        archived: false,
        createdAt: now,
        updatedAt: now,
        messages: [],
      },
    ],
    selectedTrendPlatforms: DEFAULT_SELECTED_PLATFORMS,
  };
}

export function loadLocalWorkspace(): WorkspaceState {
  if (typeof window === 'undefined') return createEmptyWorkspace();
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return createEmptyWorkspace();
    const parsed = JSON.parse(raw) as Partial<WorkspaceState>;
    const base = createEmptyWorkspace();
    const personas =
      Array.isArray(parsed.personas) && parsed.personas.length > 0
        ? parsed.personas
        : base.personas;
    return {
      ideas: Array.isArray(parsed.ideas) ? parsed.ideas : [],
      schedule: Array.isArray(parsed.schedule) ? parsed.schedule : [],
      outputs: Array.isArray(parsed.outputs) ? parsed.outputs : [],
      personas,
      activePersonaId:
        typeof parsed.activePersonaId === 'string' &&
        personas.some((p) => p.id === parsed.activePersonaId)
          ? parsed.activePersonaId
          : personas[0].id,
      accounts: Array.isArray(parsed.accounts) ? parsed.accounts : [],
      rssSources: Array.isArray(parsed.rssSources) ? parsed.rssSources : [],
      performanceLogs: Array.isArray(parsed.performanceLogs)
        ? parsed.performanceLogs
        : [],
      anomalyAlerts: Array.isArray(parsed.anomalyAlerts) ? parsed.anomalyAlerts : [],
      anomalyThresholds:
        parsed.anomalyThresholds && typeof parsed.anomalyThresholds === 'object'
          ? { ...DEFAULT_ANOMALY_THRESHOLDS, ...parsed.anomalyThresholds }
          : { ...DEFAULT_ANOMALY_THRESHOLDS },
      autoSyncMinutes:
        typeof parsed.autoSyncMinutes === 'number' && parsed.autoSyncMinutes >= 0
          ? parsed.autoSyncMinutes
          : 0,
      kolCreators: Array.isArray(parsed.kolCreators) ? parsed.kolCreators : [],
      kolTemplates:
        Array.isArray(parsed.kolTemplates) && parsed.kolTemplates.length > 0
          ? parsed.kolTemplates
          : base.kolTemplates,
      kolPlacements: Array.isArray(parsed.kolPlacements) ? parsed.kolPlacements : [],
      kolBrief: typeof parsed.kolBrief === 'string' ? parsed.kolBrief : '',
      sessions:
        Array.isArray(parsed.sessions) && parsed.sessions.length > 0
          ? parsed.sessions
          : base.sessions,
      selectedTrendPlatforms:
        Array.isArray(parsed.selectedTrendPlatforms) &&
        parsed.selectedTrendPlatforms.length > 0
          ? parsed.selectedTrendPlatforms
          : DEFAULT_SELECTED_PLATFORMS,
    };
  } catch {
    return createEmptyWorkspace();
  }
}

export function saveLocalWorkspace(state: WorkspaceState): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota errors on localStorage
  }
}

function tsToIso(val: unknown): string {
  if (val && typeof val === 'object' && 'toDate' in val && typeof (val as Timestamp).toDate === 'function') {
    return (val as Timestamp).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

export async function fetchCloudWorkspace(uid: string): Promise<{
  ideas: IdeaItem[];
  schedule: ScheduleItem[];
  outputs: OutputArtifact[];
  personas: PersonaProfile[];
  accounts: ManagedAccount[];
  rssSources: CustomRssSource[];
  performanceLogs: PerformanceLog[];
}> {
  const loadCol = async <T,>(colName: string, mapper: (id: string, d: Record<string, unknown>) => T): Promise<T[]> => {
    try {
      const q = query(collection(db, colName), where('ownerId', '==', uid), limit(100));
      const snap = await getDocs(q);
      return snap.docs.map((docSnap) => mapper(docSnap.id, docSnap.data() as Record<string, unknown>));
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, colName);
    }
  };

  const [ideas, schedule, outputs, personas, accounts, rssSources, performanceLogs] =
    await Promise.all([
      loadCol<IdeaItem>('ideas', (id, d) => ({
        id,
        title: String(d.title || ''),
        note: String(d.note || ''),
        source: String(d.source || ''),
        sourceUrl: String(d.sourceUrl || ''),
        status: (d.status as IdeaItem['status']) || 'pending',
        createdAt: tsToIso(d.createdAt),
        updatedAt: tsToIso(d.updatedAt),
      })),
      loadCol<ScheduleItem>('schedule', (id, d) => ({
        id,
        title: String(d.title || ''),
        date: String(d.date || ''),
        time: String(d.time || ''),
        platform: String(d.platform || ''),
        kind: d.kind === 'event' ? 'event' : 'content',
        status: (d.status as ScheduleItem['status']) || 'idea',
        note: String(d.note || ''),
        createdAt: tsToIso(d.createdAt),
        updatedAt: tsToIso(d.updatedAt),
      })),
      loadCol<OutputArtifact>('outputs', (id, d) => ({
        id,
        title: String(d.title || ''),
        platform: String(d.platform || ''),
        skillKey: String(d.skillKey || ''),
        content: String(d.content || ''),
        sourceTopic: String(d.sourceTopic || ''),
        createdAt: tsToIso(d.createdAt),
        updatedAt: tsToIso(d.updatedAt),
      })),
      loadCol<PersonaProfile>('personas', (id, d) => ({
        id,
        name: String(d.name || ''),
        identity: String(d.identity || ''),
        audience: String(d.audience || ''),
        style: String(d.style || ''),
        platforms: String(d.platforms || ''),
        preferences: String(d.preferences || ''),
        memory: String(d.memory || ''),
        createdAt: tsToIso(d.createdAt),
        updatedAt: tsToIso(d.updatedAt),
      })),
      loadCol<ManagedAccount>('accounts', (id, d) => ({
        id,
        platform: String(d.platform || ''),
        handle: String(d.handle || ''),
        profileUrl: String(d.profileUrl || ''),
        followers: Number(d.followers || 0),
        postsCount: Number(d.postsCount || 0),
        avgViews: Number(d.avgViews || 0),
        avgEngagements: Number(d.avgEngagements || 0),
        notes: String(d.notes || ''),
        createdAt: tsToIso(d.createdAt),
        updatedAt: tsToIso(d.updatedAt),
      })),
      loadCol<CustomRssSource>('rss_sources', (id, d) => ({
        id,
        name: String(d.name || ''),
        url: String(d.url || ''),
        region: d.region === 'overseas' ? 'overseas' : 'domestic',
        category: String(d.category || '自定义'),
        createdAt: tsToIso(d.createdAt),
        updatedAt: tsToIso(d.updatedAt),
      })),
      loadCol<PerformanceLog>('performance_logs', (id, d) => ({
        id,
        title: String(d.title || ''),
        platform: String(d.platform || ''),
        publishedDate: String(d.publishedDate || ''),
        views: Number(d.views || 0),
        likes: Number(d.likes || 0),
        comments: Number(d.comments || 0),
        saves: Number(d.saves || 0),
        shares: Number(d.shares || 0),
        conversions: Number(d.conversions || 0),
        spend: Number(d.spend || 0),
        revenue: Number(d.revenue || 0),
        postUrl: String(d.postUrl || ''),
        createdAt: tsToIso(d.createdAt),
        updatedAt: tsToIso(d.updatedAt),
      })),
    ]);

  return {
    ideas,
    schedule,
    outputs,
    personas,
    accounts,
    rssSources,
    performanceLogs,
  };
}

// Defensive payload sanitizers strictly synchronized with firebase-blueprint.json & firestore.rules
export async function cloudCreateIdea(uid: string, item: IdeaItem): Promise<void> {
  const path = `ideas/${item.id}`;
  try {
    await setDoc(doc(db, 'ideas', item.id), {
      ownerId: uid,
      title: item.title.trim().slice(0, 200) || '未命名选题',
      note: item.note.slice(0, 8000),
      source: item.source.slice(0, 100),
      sourceUrl: item.sourceUrl.slice(0, 1000),
      status: item.status,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudUpdateIdea(uid: string, item: IdeaItem): Promise<void> {
  const path = `ideas/${item.id}`;
  try {
    await updateDoc(doc(db, 'ideas', item.id), {
      title: item.title.trim().slice(0, 200) || '未命名选题',
      note: item.note.slice(0, 8000),
      source: item.source.slice(0, 100),
      sourceUrl: item.sourceUrl.slice(0, 1000),
      status: item.status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    // If doc didn't exist in cloud yet (e.g. created locally before sign-in), create it
    if (err instanceof Error && err.message.toLowerCase().includes('no document')) {
      await cloudCreateIdea(uid, item);
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cloudDeleteDoc(collectionName: string, id: string): Promise<void> {
  const path = `${collectionName}/${id}`;
  try {
    await deleteDoc(doc(db, collectionName, id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function cloudCreateSchedule(uid: string, item: ScheduleItem): Promise<void> {
  const path = `schedule/${item.id}`;
  try {
    await setDoc(doc(db, 'schedule', item.id), {
      ownerId: uid,
      title: item.title.trim().slice(0, 200) || '未命名排期',
      date: /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? item.date : new Date().toISOString().slice(0, 10),
      time: item.time.slice(0, 10),
      platform: item.platform.slice(0, 60),
      kind: item.kind === 'event' ? 'event' : 'content',
      status: item.status,
      note: item.note.slice(0, 4000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudUpdateSchedule(uid: string, item: ScheduleItem): Promise<void> {
  const path = `schedule/${item.id}`;
  try {
    await updateDoc(doc(db, 'schedule', item.id), {
      title: item.title.trim().slice(0, 200) || '未命名排期',
      date: /^\d{4}-\d{2}-\d{2}$/.test(item.date) ? item.date : new Date().toISOString().slice(0, 10),
      time: item.time.slice(0, 10),
      platform: item.platform.slice(0, 60),
      kind: item.kind === 'event' ? 'event' : 'content',
      status: item.status,
      note: item.note.slice(0, 4000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    if (err instanceof Error && err.message.toLowerCase().includes('no document')) {
      await cloudCreateSchedule(uid, item);
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cloudCreateOutput(uid: string, item: OutputArtifact): Promise<void> {
  const path = `outputs/${item.id}`;
  try {
    await setDoc(doc(db, 'outputs', item.id), {
      ownerId: uid,
      title: item.title.trim().slice(0, 200) || '未命名内容',
      platform: item.platform.slice(0, 60),
      skillKey: item.skillKey.slice(0, 80),
      content: item.content.slice(0, 30000) || ' ',
      sourceTopic: item.sourceTopic.slice(0, 300),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudUpdateOutput(uid: string, item: OutputArtifact): Promise<void> {
  const path = `outputs/${item.id}`;
  try {
    await updateDoc(doc(db, 'outputs', item.id), {
      title: item.title.trim().slice(0, 200) || '未命名内容',
      platform: item.platform.slice(0, 60),
      content: item.content.slice(0, 30000) || ' ',
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    if (err instanceof Error && err.message.toLowerCase().includes('no document')) {
      await cloudCreateOutput(uid, item);
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cloudSavePersona(
  uid: string,
  item: PersonaProfile,
  isNew: boolean
): Promise<void> {
  const path = `personas/${item.id}`;
  const fields = {
    name: item.name.trim().slice(0, 100) || '未命名画像',
    identity: item.identity.slice(0, 8000),
    audience: item.audience.slice(0, 8000),
    style: item.style.slice(0, 8000),
    platforms: item.platforms.slice(0, 8000),
    preferences: item.preferences.slice(0, 8000),
    memory: item.memory.slice(0, 8000),
  };
  try {
    if (isNew) {
      await setDoc(doc(db, 'personas', item.id), {
        ownerId: uid,
        ...fields,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'personas', item.id), {
        ...fields,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    if (!isNew && err instanceof Error && err.message.toLowerCase().includes('no document')) {
      await cloudSavePersona(uid, item, true);
      return;
    }
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function cloudCreateAccount(uid: string, item: ManagedAccount): Promise<void> {
  const path = `accounts/${item.id}`;
  try {
    await setDoc(doc(db, 'accounts', item.id), {
      ownerId: uid,
      platform: item.platform.trim().slice(0, 60) || '其他',
      handle: item.handle.trim().slice(0, 120) || '未命名账号',
      profileUrl: item.profileUrl.slice(0, 500),
      followers: Math.max(0, Number(item.followers) || 0),
      postsCount: Math.max(0, Number(item.postsCount) || 0),
      avgViews: Math.max(0, Number(item.avgViews) || 0),
      avgEngagements: Math.max(0, Number(item.avgEngagements) || 0),
      notes: item.notes.slice(0, 2000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudUpdateAccount(uid: string, item: ManagedAccount): Promise<void> {
  const path = `accounts/${item.id}`;
  try {
    await updateDoc(doc(db, 'accounts', item.id), {
      platform: item.platform.trim().slice(0, 60) || '其他',
      handle: item.handle.trim().slice(0, 120) || '未命名账号',
      profileUrl: item.profileUrl.slice(0, 500),
      followers: Math.max(0, Number(item.followers) || 0),
      postsCount: Math.max(0, Number(item.postsCount) || 0),
      avgViews: Math.max(0, Number(item.avgViews) || 0),
      avgEngagements: Math.max(0, Number(item.avgEngagements) || 0),
      notes: item.notes.slice(0, 2000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    if (err instanceof Error && err.message.toLowerCase().includes('no document')) {
      await cloudCreateAccount(uid, item);
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function cloudCreateRssSource(uid: string, item: CustomRssSource): Promise<void> {
  const path = `rss_sources/${item.id}`;
  try {
    await setDoc(doc(db, 'rss_sources', item.id), {
      ownerId: uid,
      name: item.name.trim().slice(0, 100),
      url: item.url.trim().slice(0, 1000),
      region: item.region === 'overseas' ? 'overseas' : 'domestic',
      category: item.category.slice(0, 40),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudCreatePerformanceLog(
  uid: string,
  item: PerformanceLog
): Promise<void> {
  const path = `performance_logs/${item.id}`;
  try {
    await setDoc(doc(db, 'performance_logs', item.id), {
      ownerId: uid,
      title: item.title.trim().slice(0, 200) || '未命名内容记录',
      platform: item.platform.trim().slice(0, 60) || '小红书',
      publishedDate: /^\d{4}-\d{2}-\d{2}$/.test(item.publishedDate)
        ? item.publishedDate
        : new Date().toISOString().slice(0, 10),
      views: Math.max(0, Number(item.views) || 0),
      likes: Math.max(0, Number(item.likes) || 0),
      comments: Math.max(0, Number(item.comments) || 0),
      saves: Math.max(0, Number(item.saves) || 0),
      shares: Math.max(0, Number(item.shares) || 0),
      conversions: Math.max(0, Number(item.conversions) || 0),
      spend: Math.max(0, Number(item.spend) || 0),
      revenue: Math.max(0, Number(item.revenue) || 0),
      postUrl: item.postUrl.slice(0, 1000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function cloudUpdatePerformanceLog(
  uid: string,
  item: PerformanceLog
): Promise<void> {
  const path = `performance_logs/${item.id}`;
  try {
    await updateDoc(doc(db, 'performance_logs', item.id), {
      title: item.title.trim().slice(0, 200) || '未命名内容记录',
      platform: item.platform.trim().slice(0, 60) || '小红书',
      publishedDate: /^\d{4}-\d{2}-\d{2}$/.test(item.publishedDate)
        ? item.publishedDate
        : new Date().toISOString().slice(0, 10),
      views: Math.max(0, Number(item.views) || 0),
      likes: Math.max(0, Number(item.likes) || 0),
      comments: Math.max(0, Number(item.comments) || 0),
      saves: Math.max(0, Number(item.saves) || 0),
      shares: Math.max(0, Number(item.shares) || 0),
      conversions: Math.max(0, Number(item.conversions) || 0),
      spend: Math.max(0, Number(item.spend) || 0),
      revenue: Math.max(0, Number(item.revenue) || 0),
      postUrl: item.postUrl.slice(0, 1000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    if (err instanceof Error && err.message.toLowerCase().includes('no document')) {
      await cloudCreatePerformanceLog(uid, item);
      return;
    }
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}
