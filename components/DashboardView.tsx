'use client';

import React, { useState } from 'react';
import {
  Search,
  ArrowRight,
  ExternalLink,
  Bookmark,
  MessageSquarePlus,
  Flame,
  Calendar,
  FileText,
  Send,
  Scissors,
  Wrench,
  BellRing,
  Users,
} from 'lucide-react';
import { sanitizeExternalHref } from '@/lib/security';
import type {
  ContentAnomalyAlert,
  IdeaItem,
  ManagedAccount,
  OutputArtifact,
  PersonaProfile,
  ScheduleItem,
  TrendFeedResult,
  WorkspacePage,
} from '@/lib/types';

interface DashboardViewProps {
  feeds: TrendFeedResult[];
  feedsLoading: boolean;
  ideas: IdeaItem[];
  schedule: ScheduleItem[];
  outputs: OutputArtifact[];
  accounts: ManagedAccount[];
  alerts?: ContentAnomalyAlert[];
  kolCount?: number;
  activePersona: PersonaProfile;
  onNavigate: (page: WorkspacePage) => void;
  onQuickSearch: (keyword: string) => void;
  onSaveIdea: (item: { title: string; source: string; sourceUrl: string; note?: string }) => void;
  onUseTopic: (prompt: string) => void;
}

export function DashboardView({
  feeds,
  feedsLoading,
  ideas,
  schedule,
  outputs,
  accounts,
  alerts = [],
  kolCount = 0,
  activePersona,
  onNavigate,
  onQuickSearch,
  onSaveIdea,
  onUseTopic,
}: DashboardViewProps) {
  const [quickQuery, setQuickQuery] = useState('');

  const okFeeds = feeds.filter((f) => f.status === 'ok');
  const totalTrends = okFeeds.reduce((sum, f) => sum + f.items.length, 0);
  const pendingIdeas = ideas.filter((i) => i.status !== 'done').length;
  const unreadAlerts = alerts.filter((a) => !a.acknowledged);

  const todayStr = new Date().toISOString().slice(0, 10);
  const upcomingSchedule = [...schedule]
    .filter((s) => s.date >= todayStr)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5);

  // Balance domestic (up to 3) + overseas (up to 3) live boards for immediate global visibility
  const domesticOk = okFeeds.filter((f) => f.region === 'domestic');
  const overseasOk = okFeeds.filter((f) => f.region === 'overseas');
  const spotlightFeeds = [
    ...domesticOk.slice(0, 3),
    ...overseasOk.slice(0, 3),
    ...domesticOk.slice(3),
    ...overseasOk.slice(3),
  ].slice(0, 6);

  const handleQuickSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickQuery.trim()) return;
    onQuickSearch(quickQuery.trim());
  };

  return (
    <div className="space-y-6">
      {/* Operational Hero & Quick Global Hotspot Search */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-blue-700 dark:text-blue-400 mb-1.5">
              当前生效画像：{activePersona.name}
            </p>
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 [text-wrap:balance]">
              发现真实热点，打通选题、拆解、创作与全平台分发闭环
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5">
              Nexus 聚合 26 个海内外实时社媒与科技热榜，串联多维营销日历、爆款拆解、17 平台合规直发与达人合作全链路。所有热点与联网研判均附带真实来源链接，拒绝幻觉编造。
            </p>
          </div>
          <form onSubmit={handleQuickSubmit} className="w-full lg:w-[440px] flex gap-2 shrink-0">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                aria-label="工作台快捷搜索热点"
                value={quickQuery}
                onChange={(e) => setQuickQuery(e.target.value)}
                placeholder="输入关键词直搜全网热点…"
                className="w-full h-10 pl-10 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
              />
            </div>
            <button
              type="submit"
              className="h-10 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium whitespace-nowrap shrink-0 transition-colors"
            >
              搜热点
            </button>
          </form>
        </div>

        {/* Real Workspace Counts (Zero Fabricated Metrics) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mt-6 pt-5 border-t border-slate-100 dark:border-slate-800">
          <MetricTile
            label="已连通实时平台"
            value={`${okFeeds.length} / ${feeds.length || 14}`}
            hint={`共 ${totalTrends} 条实时热点`}
            onClick={() => onNavigate('trends')}
          />
          <MetricTile
            label="进行中选题"
            value={String(pendingIdeas)}
            hint={`选题库共 ${ideas.length} 条`}
            onClick={() => onNavigate('ideas')}
          />
          <MetricTile
            label="未来内容排期"
            value={String(upcomingSchedule.length)}
            hint={`日历共 ${schedule.length} 项`}
            onClick={() => onNavigate('calendar')}
          />
          <MetricTile
            label="已沉淀成稿"
            value={String(outputs.length)}
            hint="支持多平台一键改写"
            onClick={() => onNavigate('outputs')}
          />
          <MetricTile
            label="纳管矩阵账号"
            value={String(accounts.length)}
            hint={
              unreadAlerts.length > 0
                ? `${unreadAlerts.length} 条内容数据异动待查看`
                : '支持绑定直发与动态监测'
            }
            onClick={() => onNavigate('accounts')}
          />
        </div>
      </section>

      {/* Core Two-Column Operational Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left 8 Cols: Live Multi-Platform Hotspots Preview */}
        <section className="xl:col-span-8 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                实时海内外热点速览
              </h3>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('trends')}
              className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1 whitespace-nowrap"
            >
              进入完整热点雷达
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {feedsLoading && okFeeds.length === 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 animate-pulse">
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="h-36 rounded-lg bg-slate-100 dark:bg-slate-800/50" />
              ))}
            </div>
          ) : spotlightFeeds.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-8 text-center">
              正在拉取各平台实时热点，或可点击右上角进入热点雷达手动刷新。
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {spotlightFeeds.map((feed) => (
                <div
                  key={feed.platformId}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 min-w-0 overflow-hidden"
                >
                  <div className="flex items-center justify-between text-xs mb-2.5 gap-2">
                    <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {feed.platformName}
                    </span>
                    <span className="text-slate-400 shrink-0">
                      {feed.region === 'domestic' ? '国内' : '海外'}
                    </span>
                  </div>
                  <ul className="space-y-2">
                    {feed.items.slice(0, 4).map((item) => {
                      const href = sanitizeExternalHref(item.url);
                      return (
                        <li key={item.id} className="flex items-center gap-2 text-xs min-w-0">
                          <span className="font-mono text-slate-400 tabular-nums w-4 shrink-0">
                            {item.rank}
                          </span>
                          <div className="min-w-0 flex-1 overflow-hidden">
                            {href ? (
                              <a
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                title={item.title}
                                className="flex items-center gap-1 max-w-full min-w-0 text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-400"
                              >
                                <span className="truncate block min-w-0 flex-1">{item.title}</span>
                                <ExternalLink className="w-3 h-3 shrink-0 opacity-40" />
                              </a>
                            ) : (
                              <span
                                title={item.title}
                                className="text-slate-700 dark:text-slate-200 truncate block"
                              >
                                {item.title}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            aria-label={`收藏热点：${item.title}`}
                            onClick={() =>
                              onSaveIdea({
                                title: item.title,
                                source: item.platformName,
                                sourceUrl: item.url,
                              })
                            }
                            className="text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 shrink-0"
                          >
                            <Bookmark className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            aria-label={`创作热点：${item.title}`}
                            onClick={() =>
                              onUseTopic(
                                `请基于真实热点「${item.title}」（来源：${item.platformName}），结合我的账号画像策划 3 个爆款切入角度并给出一份初稿。`
                              )
                            }
                            className="text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 shrink-0"
                          >
                            <MessageSquarePlus className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Right 4 Cols: Alerts, Workflow Shortcuts & Upcoming Calendar */}
        <div className="xl:col-span-4 space-y-6">
          {unreadAlerts.length > 0 && (
            <section className="bg-rose-50/70 dark:bg-rose-950/20 border border-rose-200 dark:border-rose-900/60 rounded-xl p-4">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-2 text-rose-700 dark:text-rose-300">
                  <BellRing className="w-4 h-4 shrink-0" />
                  <h3 className="text-sm font-semibold">
                    内容数据异动提醒（{unreadAlerts.length}）
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('accounts')}
                  className="text-xs font-medium text-rose-700 dark:text-rose-300 hover:underline"
                >
                  立即处理
                </button>
              </div>
              <ul className="space-y-2">
                {unreadAlerts.slice(0, 3).map((alert) => (
                  <li
                    key={alert.id}
                    className="rounded-lg bg-white/90 dark:bg-[#131924] border border-rose-200/70 dark:border-rose-900/50 p-2.5 text-xs"
                  >
                    <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                      [{alert.platform}] {alert.postTitle}
                    </div>
                    <div className="text-[11px] text-rose-700 dark:text-rose-300 mt-0.5">
                      {alert.summary}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-3">
              高频增效动作
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              <QuickActionBtn
                icon={Scissors}
                label="爆款拆解"
                desc="拆解文章或链接套路"
                onClick={() => onNavigate('breakdown')}
              />
              <QuickActionBtn
                icon={Wrench}
                label="技能中心"
                desc="17 套运营专业模版"
                onClick={() => onNavigate('skills')}
              />
              <QuickActionBtn
                icon={Send}
                label="发布与合规检测"
                desc="17 平台直发与违规审查"
                onClick={() => onNavigate('publish')}
              />
              <QuickActionBtn
                icon={Users}
                label="达人合作 KOL"
                desc={kolCount > 0 ? `已入库 ${kolCount} 位达人` : '找达人、背调与建联'}
                onClick={() => onNavigate('kols')}
              />
            </div>
          </section>

          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Calendar className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  近期内容排期
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('calendar')}
                className="text-xs text-blue-700 dark:text-blue-400 hover:underline"
              >
                全部日历
              </button>
            </div>
            {upcomingSchedule.length === 0 ? (
              <div className="py-5 text-center">
                <p className="text-xs text-slate-500 dark:text-slate-400 mb-2.5">
                  近期暂无排期，可从选题库一键排入日历。
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('calendar')}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  添加排期
                </button>
              </div>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {upcomingSchedule.map((item) => (
                  <li key={item.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-800 dark:text-slate-200 truncate">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                        {item.date} {item.time ? item.time : ''} · {item.platform || '全平台'}
                      </p>
                    </div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                      {item.status === 'published'
                        ? '已发'
                        : item.status === 'scheduled'
                        ? '待发'
                        : item.status === 'draft'
                        ? '草稿'
                        : '选题'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {outputs.length > 0 && (
            <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    最近成稿
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('outputs')}
                  className="text-xs text-blue-700 dark:text-blue-400 hover:underline"
                >
                  内容库
                </button>
              </div>
              <ul className="space-y-2">
                {outputs.slice(0, 3).map((out) => (
                  <li key={out.id} className="text-xs">
                    <button
                      type="button"
                      onClick={() => onNavigate('outputs')}
                      className="text-left w-full hover:text-blue-700 dark:hover:text-blue-400"
                    >
                      <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                        {out.title}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {out.platform || '通用'} · {out.content.length} 字
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

function MetricTile({
  label,
  value,
  hint,
  onClick,
}: {
  label: string;
  value: string;
  hint: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-left p-3 rounded-lg border border-slate-200/80 dark:border-slate-800 hover:border-blue-600/40 bg-slate-50/70 dark:bg-[#0B0F17]/60 transition-colors"
    >
      <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
      <div className="text-xl font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums mt-1">
        {value}
      </div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">{hint}</div>
    </button>
  );
}

function QuickActionBtn({
  icon: Icon,
  label,
  desc,
  onClick,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  desc: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="text-left p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-600/50 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
    >
      <Icon className="w-4 h-4 text-blue-700 dark:text-blue-400 mb-2" />
      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">{label}</div>
      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{desc}</div>
    </button>
  );
}
