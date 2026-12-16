export type WorkspacePage =
  | 'dashboard'
  | 'trends'
  | 'chat'
  | 'ideas'
  | 'calendar'
  | 'breakdown'
  | 'skills'
  | 'outputs'
  | 'publish'
  | 'accounts'
  | 'kols'
  | 'profile';

export type TrendRegion = 'domestic' | 'overseas';

export type TrendCategory =
  | 'social'
  | 'video'
  | 'tech'
  | 'news'
  | 'community'
  | 'research';

export interface TrendPlatformMeta {
  id: string;
  name: string;
  region: TrendRegion;
  category: TrendCategory;
  homepage: string;
  description: string;
  isCustomRss?: boolean;
  rssUrl?: string;
}

export interface TrendItem {
  id: string;
  platformId: string;
  platformName: string;
  region: TrendRegion;
  rank: number;
  title: string;
  url: string;
  heat: string;
  summary?: string;
  publishedAt?: string;
}

export interface TrendFeedResult {
  platformId: string;
  platformName: string;
  region: TrendRegion;
  category: TrendCategory;
  status: 'ok' | 'error';
  fetchedAt: string;
  items: TrendItem[];
  error?: string;
  sourceUrl?: string;
}

export interface GroundingSource {
  title: string;
  url: string;
}

export interface TrendSearchResponse {
  query: string;
  searchedAt: string;
  boardMatches: TrendItem[];
  liveSearchResults: TrendItem[];
  sourceSummary: {
    boardsChecked: number;
    boardHits: number;
    liveSearchHits: number;
    sourcesUsed: string[];
  };
  aiBrief?: {
    text: string;
    sources: GroundingSource[];
  };
}

export type IdeaStatus = 'pending' | 'doing' | 'done';

export interface IdeaItem {
  id: string;
  title: string;
  note: string;
  source: string;
  sourceUrl: string;
  status: IdeaStatus;
  createdAt: string;
  updatedAt: string;
}

export type ScheduleKind = 'content' | 'event';
export type ScheduleStatus = 'idea' | 'draft' | 'scheduled' | 'published';

export interface ScheduleItem {
  id: string;
  title: string;
  date: string; // YYYY-MM-DD
  time: string;
  platform: string;
  kind: ScheduleKind;
  status: ScheduleStatus;
  note: string;
  createdAt: string;
  updatedAt: string;
}

export interface OutputArtifact {
  id: string;
  title: string;
  platform: string;
  skillKey: string;
  content: string;
  sourceTopic: string;
  createdAt: string;
  updatedAt: string;
}

export interface PersonaProfile {
  id: string;
  name: string;
  identity: string;
  audience: string;
  style: string;
  platforms: string;
  preferences: string;
  memory: string;
  createdAt: string;
  updatedAt: string;
}

export type AccountConnectorType =
  | 'bluesky'
  | 'mastodon'
  | 'devto'
  | 'wechat_oa'
  | 'bilibili_public'
  | 'webhook'
  | 'manual';

export interface ManagedAccount {
  id: string;
  platform: string;
  platformKey?: string;
  handle: string;
  profileUrl: string;
  followers: number;
  postsCount: number;
  avgViews: number;
  avgEngagements: number;
  notes: string;
  connectorType?: AccountConnectorType;
  externalId?: string;
  instanceUrl?: string;
  canDirectPublish?: boolean;
  canAutoSync?: boolean;
  lastSyncedAt?: string;
  syncError?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CustomRssSource {
  id: string;
  name: string;
  url: string;
  region: TrendRegion;
  category: string;
  createdAt: string;
  updatedAt: string;
}

export interface MetricSnapshot {
  capturedAt: string;
  views: number;
  likes: number;
  comments: number;
  saves: number;
  shares: number;
}

export interface PerformanceLog {
  id: string;
  accountId?: string;
  externalPostId?: string;
  title: string;
  platform: string;
  publishedDate: string; // YYYY-MM-DD
  views: number;
  likes: number;
  comments: number;
  saves: number;
  shares: number;
  conversions: number;
  spend: number;
  revenue: number;
  postUrl: string;
  snapshots?: MetricSnapshot[];
  lastSyncedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export type AnomalyMetric = 'views' | 'likes' | 'comments' | 'saves' | 'shares' | 'engagement_ratio' | 'breakout';

export interface ContentAnomalyAlert {
  id: string;
  logId: string;
  accountId?: string;
  platform: string;
  postTitle: string;
  postUrl: string;
  metric: AnomalyMetric;
  severity: 'high' | 'medium';
  previousValue: number;
  currentValue: number;
  delta: number;
  growthPct: number;
  summary: string;
  detectedAt: string;
  acknowledged: boolean;
}

export interface AnomalyThresholdConfig {
  growthPctThreshold: number; // default 50 (%)
  minLikesDelta: number; // default 20
  minCommentsDelta: number; // default 10
  minSharesDelta: number; // default 10
  minViewsDelta: number; // default 500
  breakoutMultiplier: number; // default 2.5x
}

export interface ComplianceFinding {
  id: string;
  category: 'ad_law' | 'traffic_diversion' | 'exaggeration' | 'bait' | 'privacy' | 'platform_limit';
  categoryLabel: string;
  severity: 'high' | 'medium' | 'low';
  matchedText: string;
  location: 'title' | 'body' | 'tags';
  reason: string;
  suggestion: string;
}

export interface ComplianceReport {
  score: number;
  riskLevel: 'safe' | 'warning' | 'high';
  findings: ComplianceFinding[];
  aiReview?: string;
  aiSafeTitle?: string;
  aiSafeBody?: string;
  checkedAt: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  sources?: GroundingSource[];
  grounded?: boolean;
}

export interface ChatSession {
  id: string;
  title: string;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
}

export interface SkillDefinition {
  key: string;
  group: 'produce' | 'operate';
  category: string;
  label: string;
  description: string;
  platforms: string[];
  placeholder: string;
  systemGuidance: string;
  useSearchGrounding?: boolean;
}

export interface PublishPlatformSpec {
  key: string;
  label: string;
  region: TrendRegion;
  titleLimit?: number;
  bodyLimit: number;
  maxTags: number;
  hint: string;
  studioUrl: string;
  supportsHtml?: boolean;
}

export type KolPlatform =
  | 'bilibili'
  | 'zcool'
  | 'juejin'
  | 'csdn'
  | 'gitee'
  | 'xiaohongshu'
  | 'douyin'
  | 'zhihu'
  | 'weibo'
  | 'youtube'
  | 'bluesky'
  | 'mastodon'
  | 'devto'
  | 'github'
  | 'tiktok'
  | 'instagram';

export type KolStage =
  | 'shortlist'
  | 'evaluating'
  | 'outreached'
  | 'negotiating'
  | 'contracted'
  | 'published'
  | 'rejected';

export type KolMatchVerdict = 'recommended' | 'pending' | 'excluded';

export interface KolRecentWork {
  id: string;
  title: string;
  url: string;
  publishedDate: string;
  views?: number;
  likes?: number;
  comments?: number;
  shares?: number;
}

export interface KolOutreachRecord {
  id: string;
  sentAt: string;
  channel: 'email' | 'dm';
  subject: string;
  preview: string;
  status: 'sent' | 'followed_up' | 'replied' | 'confirmed';
}

export interface KolCreator {
  id: string;
  platform: KolPlatform;
  handle: string;
  channelId?: string;
  nickname: string;
  profileUrl: string;
  bio: string;
  region: string;
  language: string;
  category: string;
  followers: number | null;
  avgViews: number | null;
  medianViews: number | null;
  medianLikes: number | null;
  engagementRatePct: number | null;
  email: string;
  hasDirectContact: boolean;
  quoteAmount: number;
  currency: 'CNY' | 'USD';
  campaignTag: string;
  stage: KolStage;
  matchVerdict?: KolMatchVerdict;
  matchSummary?: string;
  notes: string;
  sourceLabel?: string;
  recentWorks: KolRecentWork[];
  outreachHistory: KolOutreachRecord[];
  metricsUpdatedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface KolOutreachTemplate {
  id: string;
  name: string;
  stageLabel: string;
  language: 'zh' | 'en';
  subject: string;
  body: string;
}

export interface KolPlacement {
  id: string;
  kolId?: string;
  kolName: string;
  platform: KolPlatform;
  campaignTag: string;
  title: string;
  postUrl: string;
  publishedDate: string;
  fee: number;
  currency: 'CNY' | 'USD';
  views: number;
  likes: number;
  comments: number;
  shares: number;
  conversions: number;
  revenue: number;
  updatedAt: string;
}

