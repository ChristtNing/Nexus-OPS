'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Search,
  RefreshCw,
  ExternalLink,
  Bookmark,
  Check,
  MessageSquarePlus,
  SlidersHorizontal,
  Plus,
  Trash2,
  X,
  Globe,
  AlertCircle,
  Loader2,
  Rss,
} from 'lucide-react';
import { BUILTIN_TREND_PLATFORMS } from '@/lib/catalog';
import { sanitizeExternalHref } from '@/lib/security';
import type {
  CustomRssSource,
  TrendCategory,
  TrendFeedResult,
  TrendItem,
  TrendRegion,
  TrendSearchResponse,
} from '@/lib/types';

interface TrendsViewProps {
  selectedPlatforms: string[];
  onChangeSelectedPlatforms: (ids: string[]) => void;
  customRssSources: CustomRssSource[];
  onAddCustomRss: (src: Omit<CustomRssSource, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteCustomRss: (id: string) => Promise<void>;
  onSaveIdea: (item: { title: string; source: string; sourceUrl: string; note?: string }) => void;
  onUseTopic: (prompt: string) => void;
  initialSearchQuery?: string;
  onClearInitialQuery?: () => void;
  feeds: TrendFeedResult[];
  feedsLoading: boolean;
  feedsUpdatedAt: string;
  onRefreshFeeds: (force?: boolean) => void;
}

const REGION_TABS: { key: 'all' | TrendRegion | 'rss'; label: string }[] = [
  { key: 'all', label: '全网平台' },
  { key: 'domestic', label: '国内社媒与资讯' },
  { key: 'overseas', label: '海外社媒与趋势' },
  { key: 'rss', label: '自定义 RSS' },
];

const CATEGORY_LABELS: Record<'all' | TrendCategory, string> = {
  all: '全部领域',
  social: '社媒舆论',
  video: '视频',
  tech: '科技与产品',
  news: '热搜资讯',
  community: '垂直社区',
  research: 'AI 科研',
};

const QUICK_SEARCH_KEYWORDS = ['AI Agent', '新能源汽车', '出海', '小红书', '开源', '游戏'];

export function TrendsView({
  selectedPlatforms,
  onChangeSelectedPlatforms,
  customRssSources,
  onAddCustomRss,
  onDeleteCustomRss,
  onSaveIdea,
  onUseTopic,
  initialSearchQuery,
  onClearInitialQuery,
  feeds,
  feedsLoading,
  feedsUpdatedAt,
  onRefreshFeeds,
}: TrendsViewProps) {
  const [regionTab, setRegionTab] = useState<'all' | TrendRegion | 'rss'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | TrendCategory>('all');
  const [searchInput, setSearchInput] = useState('');
  const [searchRegion, setSearchRegion] = useState<'all' | TrendRegion>('all');
  const [deepDive, setDeepDive] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchResult, setSearchResult] = useState<TrendSearchResponse | null>(null);
  const [savedKeys, setSavedKeys] = useState<Set<string>>(new Set());

  // Platform & RSS manager modal state
  const [managerOpen, setManagerOpen] = useState(false);
  const [rssName, setRssName] = useState('');
  const [rssUrl, setRssUrl] = useState('');
  const [rssRegion, setRssRegion] = useState<TrendRegion>('domestic');
  const [rssTesting, setRssTesting] = useState(false);
  const [rssMessage, setRssMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const runSearch = useCallback(
    async (rawQuery: string, withDeepDive = deepDive, region = searchRegion) => {
      const q = rawQuery.trim();
      if (!q) {
        setSearchError('请输入想搜索的热点关键词（例如：AI Agent、新能源、出海）');
        return;
      }
      setSearchError('');
      setSearching(true);
      try {
        const res = await fetch('/api/trends/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: q, deepDive: withDeepDive, region }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || '搜索失败');
        }
        setSearchResult(data as TrendSearchResponse);
      } catch (err) {
        setSearchError(err instanceof Error ? err.message : '搜索服务暂时不可用');
      } finally {
        setSearching(false);
      }
    },
    [deepDive, searchRegion]
  );

  useEffect(() => {
    if (initialSearchQuery && initialSearchQuery.trim()) {
      setSearchInput(initialSearchQuery.trim());
      runSearch(initialSearchQuery.trim(), false, 'all');
      onClearInitialQuery?.();
    }
  }, [initialSearchQuery, runSearch, onClearInitialQuery]);

  const handleSave = (item: TrendItem) => {
    onSaveIdea({
      title: item.title,
      source: item.platformName,
      sourceUrl: item.url,
      note: item.summary
        ? `${item.summary}\n热度参考：${item.heat || '实时上榜'}`
        : `来源：${item.platformName}（排名 #${item.rank}${item.heat ? ` · ${item.heat}` : ''}）`,
    });
    setSavedKeys((prev) => new Set(prev).add(item.id));
  };

  const handleUse = (item: TrendItem) => {
    onUseTopic(
      `请围绕真实热点「${item.title}」（来源：${item.platformName}${
        item.url ? `，原文链接：${item.url}` : ''
      }），结合我的账号画像，先核验公开事实并给出 3 个差异化选题角度与 1 篇可直接改写的初稿框架。`
    );
  };

  const visibleFeeds = useMemo(() => {
    return feeds.filter((feed) => {
      const isCustom = feed.platformId.startsWith('rss_');
      if (regionTab === 'rss') return isCustom;
      if (regionTab === 'domestic' && feed.region !== 'domestic') return false;
      if (regionTab === 'overseas' && feed.region !== 'overseas') return false;
      if (categoryFilter !== 'all' && feed.category !== categoryFilter) return false;
      return true;
    });
  }, [feeds, regionTab, categoryFilter]);

  const togglePlatform = (id: string) => {
    if (selectedPlatforms.includes(id)) {
      if (selectedPlatforms.length <= 1) return;
      onChangeSelectedPlatforms(selectedPlatforms.filter((p) => p !== id));
    } else {
      onChangeSelectedPlatforms([...selectedPlatforms, id]);
    }
  };

  const selectRegionPreset = (mode: 'all' | 'domestic' | 'overseas') => {
    const ids = BUILTIN_TREND_PLATFORMS.filter((p) =>
      mode === 'all' ? true : p.region === mode
    ).map((p) => p.id);
    onChangeSelectedPlatforms(ids);
  };

  const handleAddRssSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRssMessage(null);
    if (!rssUrl.trim()) {
      setRssMessage({ type: 'err', text: '请填写完整的 https:// RSS 或 Atom 订阅地址' });
      return;
    }
    setRssTesting(true);
    try {
      const res = await fetch('/api/trends/rss', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: rssName.trim() || undefined,
          url: rssUrl.trim(),
          region: rssRegion,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || '订阅源校验失败');
      }
      const parsedName = rssName.trim() || data.feed?.platformName || '自定义 RSS';
      await onAddCustomRss({
        name: parsedName,
        url: rssUrl.trim(),
        region: rssRegion,
        category: '自定义',
      });
      setRssName('');
      setRssUrl('');
      setRssMessage({
        type: 'ok',
        text: `已校验并添加「${parsedName}」（当前抓到 ${data.feed?.items?.length ?? 0} 条实时内容）`,
      });
    } catch (err) {
      setRssMessage({
        type: 'err',
        text: err instanceof Error ? err.message : '添加失败',
      });
    } finally {
      setRssTesting(false);
    }
  };

  const okBoardsCount = feeds.filter((f) => f.status === 'ok').length;
  const totalItemsCount = feeds.reduce((acc, f) => acc + f.items.length, 0);

  return (
    <div className="space-y-6">
      {/* Hero Enhanced Hotspot Search Card */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              全域指定热点搜索引擎
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              实时跨 26 个海内外社媒热榜 + Google News 全球中文/英文 + Hacker News + GitHub 联合检索，全部结果附带真实原文链接。
            </p>
          </div>
          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
            当前已采集 {okBoardsCount}/{feeds.length} 平台 · {totalItemsCount} 条实时热点
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            runSearch(searchInput, deepDive, searchRegion);
          }}
          className="flex flex-col lg:flex-row gap-3"
        >
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="热点搜索关键词"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="输入任意主题、品牌、行业词搜索实时热点（例如：AI Agent、新能源、出海电商、小红书）"
              className="w-full h-11 pl-10 pr-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            />
            {searchInput && (
              <button
                type="button"
                aria-label="清空搜索词"
                onClick={() => {
                  setSearchInput('');
                  setSearchResult(null);
                  setSearchError('');
                }}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <select
            aria-label="搜索区域范围"
            value={searchRegion}
            onChange={(e) => setSearchRegion(e.target.value as 'all' | TrendRegion)}
            className="h-11 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-600/30"
          >
            <option value="all">海内外全网</option>
            <option value="domestic">仅看国内</option>
            <option value="overseas">仅看海外</option>
          </select>

          <label className="inline-flex items-center gap-2 h-11 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer whitespace-nowrap select-none">
            <input
              type="checkbox"
              checked={deepDive}
              onChange={(e) => setDeepDive(e.target.checked)}
              className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            联网 AI 研判（附来源）
          </label>

          <button
            type="submit"
            disabled={searching}
            className="h-11 px-5 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
          >
            {searching ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
            搜索热点
          </button>
        </form>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mt-3 text-xs text-slate-500 dark:text-slate-400">
          <span>快捷检索：</span>
          {QUICK_SEARCH_KEYWORDS.map((kw) => (
            <button
              key={kw}
              type="button"
              onClick={() => {
                setSearchInput(kw);
                runSearch(kw, deepDive, searchRegion);
              }}
              className="text-slate-700 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 underline underline-offset-2 transition-colors"
            >
              {kw}
            </button>
          ))}
        </div>

        {searchError && (
          <div
            role="alert"
            className="mt-4 flex items-center gap-2 text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-lg px-3.5 py-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{searchError}</span>
          </div>
        )}

        {/* Search Results Panel */}
        {searchResult && (
          <div className="mt-5 pt-5 border-t border-slate-200 dark:border-slate-800 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                「{searchResult.query}」真实检索结果
                <span className="ml-2 text-xs font-normal text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  热榜命中 {searchResult.sourceSummary.boardHits} 条 · 实时资讯命中{' '}
                  {searchResult.sourceSummary.liveSearchHits} 条 · 已扫描{' '}
                  {searchResult.sourceSummary.boardsChecked} 个实时榜单
                </span>
              </div>
              <div className="flex items-center gap-3">
                {!searchResult.aiBrief && (
                  <button
                    type="button"
                    disabled={searching}
                    onClick={() => {
                      setDeepDive(true);
                      runSearch(searchResult.query, true, searchRegion);
                    }}
                    className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
                  >
                    + 生成联网 AI 选题研判
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSearchResult(null)}
                  className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  收起结果
                </button>
              </div>
            </div>

            {searchResult.aiBrief && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-4">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    实时联网研判与运营切入建议
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      onSaveIdea({
                        title: `热点研判：${searchResult.query}`,
                        source: '全网热点深挖',
                        sourceUrl: searchResult.aiBrief?.sources[0]?.url || '',
                        note: searchResult.aiBrief?.text || '',
                      })
                    }
                    className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                  >
                    存入选题库
                  </button>
                </div>
                <div className="markdown-body text-sm text-slate-700 dark:text-slate-300">
                  <ReactMarkdown>{searchResult.aiBrief.text}</ReactMarkdown>
                </div>
                {searchResult.aiBrief.sources.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1.5">
                      可核验参考来源（Google Search Grounding）：
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      {searchResult.aiBrief.sources.map((src, idx) => (
                        <a
                          key={src.url}
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs text-blue-700 dark:text-blue-400 hover:underline max-w-xs truncate"
                        >
                          <span className="font-mono">[{idx + 1}]</span>
                          <span className="truncate">{src.title}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Board Matches */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 min-w-0 overflow-hidden">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                  当前热榜精准命中（{searchResult.boardMatches.length}）
                </h3>
                {searchResult.boardMatches.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                    当前 26 个热榜标题暂未直接命中该词，请查看右侧全网实时资讯检索结果，或开启上方「联网 AI 研判」。
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[420px] overflow-y-auto pr-1">
                    {searchResult.boardMatches.slice(0, 15).map((item, idx) => (
                      <TrendRowItem
                        key={item.id}
                        item={item}
                        displayRank={idx + 1}
                        showOriginalRank
                        showPlatform
                        saved={savedKeys.has(item.id)}
                        onSave={() => handleSave(item)}
                        onUse={() => handleUse(item)}
                      />
                    ))}
                  </ul>
                )}
              </div>

              {/* Live Multi-Engine Search Results */}
              <div className="border border-slate-200 dark:border-slate-800 rounded-lg p-4 min-w-0 overflow-hidden">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                  全网实时资讯与社区检索（{searchResult.liveSearchResults.length}）
                </h3>
                {searchResult.liveSearchResults.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                    未检索到匹配条目，建议精简或尝试中英文关键词。
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[420px] overflow-y-auto pr-1">
                    {searchResult.liveSearchResults.map((item, idx) => (
                      <TrendRowItem
                        key={item.id}
                        item={item}
                        displayRank={idx + 1}
                        showPlatform
                        saved={savedKeys.has(item.id)}
                        onSave={() => handleSave(item)}
                        onUse={() => handleUse(item)}
                      />
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Toolbar: Region tabs + Category filter + Platform Config + Refresh */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80">
            {REGION_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={() => setRegionTab(t.key)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  regionTab === t.key
                    ? 'bg-white dark:bg-[#131924] text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <select
            aria-label="按内容领域筛选"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | TrendCategory)}
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-2.5">
          {feedsUpdatedAt && (
            <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap">
              更新于 {new Date(feedsUpdatedAt).toLocaleTimeString('zh-CN', { hour12: false })}
            </span>
          )}
          <button
            type="button"
            onClick={() => setManagerOpen(true)}
            className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131924] hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            平台与 RSS 管理（{selectedPlatforms.length + customRssSources.length}）
          </button>
          <button
            type="button"
            disabled={feedsLoading}
            onClick={() => onRefreshFeeds(true)}
            className="h-9 px-3.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-60 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${feedsLoading ? 'animate-spin' : ''}`} />
            刷新实况
          </button>
        </div>
      </div>

      {/* Live Multi-Platform Boards Grid */}
      {feedsLoading && feeds.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              key={i}
              className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3 animate-pulse"
            >
              <div className="h-5 w-32 bg-slate-200 dark:bg-slate-800 rounded" />
              {Array.from({ length: 6 }).map((__, j) => (
                <div key={j} className="h-4 bg-slate-100 dark:bg-slate-800/60 rounded" />
              ))}
            </div>
          ))}
        </div>
      ) : visibleFeeds.length === 0 ? (
        <div className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center">
          <p className="text-sm text-slate-600 dark:text-slate-300 mb-3">
            {regionTab === 'rss'
              ? '暂未添加自定义 RSS / Atom 订阅源。'
              : '当前筛选条件下没有启用的平台榜单。'}
          </p>
          <button
            type="button"
            onClick={() => setManagerOpen(true)}
            className="px-4 py-2 rounded-lg bg-blue-700 text-white text-sm font-medium hover:bg-blue-800"
          >
            打开平台与 RSS 管理
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {visibleFeeds.map((feed) => (
            <article
              key={feed.platformId}
              className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col min-w-0 overflow-hidden"
            >
              <header className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {feed.platformName}
                  </h3>
                  <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-1.5 mt-0.5">
                    <span>{feed.region === 'domestic' ? '国内' : '海外'}</span>
                    <span aria-hidden="true">·</span>
                    <span>{CATEGORY_LABELS[feed.category] || '资讯'}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{feed.items.length} 条</span>
                  </div>
                </div>
                {feed.status === 'error' && (
                  <span className="text-xs text-amber-700 dark:text-amber-400 font-medium whitespace-nowrap">
                    暂不可达
                  </span>
                )}
              </header>

              <div className="p-3 flex-1">
                {feed.status === 'error' ? (
                  <div className="py-6 px-2 text-center space-y-2">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {feed.error || '上游接口暂时响应超时，绝不使用模拟数据填充。'}
                    </p>
                    <button
                      type="button"
                      onClick={() => onRefreshFeeds(true)}
                      className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      重新拉取
                    </button>
                  </div>
                ) : (
                  <ul className="divide-y divide-slate-100 dark:divide-slate-800/70 max-h-[380px] overflow-y-auto pr-1">
                    {feed.items.slice(0, 15).map((item) => (
                      <TrendRowItem
                        key={item.id}
                        item={item}
                        saved={savedKeys.has(item.id)}
                        onSave={() => handleSave(item)}
                        onUse={() => handleUse(item)}
                      />
                    ))}
                  </ul>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {/* Platform Selection & Custom RSS Manager Modal */}
      {managerOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="平台与自定义 RSS 订阅管理"
        >
          <div className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl max-w-3xl w-full max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  监控平台与自定义 RSS 管理
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  共内置 {BUILTIN_TREND_PLATFORMS.length} 个经实测可抓取的海内外真实平台，并支持添加任意公开 RSS/Atom 订阅源。
                </p>
              </div>
              <button
                type="button"
                aria-label="关闭弹窗"
                onClick={() => setManagerOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-6">
              {/* Quick presets */}
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400">快捷选择：</span>
                <button
                  type="button"
                  onClick={() => selectRegionPreset('all')}
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  全部 26 平台
                </button>
                <button
                  type="button"
                  onClick={() => selectRegionPreset('domestic')}
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  全部国内 (12)
                </button>
                <button
                  type="button"
                  onClick={() => selectRegionPreset('overseas')}
                  className="px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  全部海外 (14)
                </button>
              </div>

              {/* Domestic & Overseas checkboxes */}
              {(['domestic', 'overseas'] as TrendRegion[]).map((reg) => (
                <div key={reg}>
                  <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2.5 flex items-center gap-1.5">
                    <Globe className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                    {reg === 'domestic' ? '国内主流社媒与社区（12）' : '海外社媒、科技与趋势（14）'}
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {BUILTIN_TREND_PLATFORMS.filter((p) => p.region === reg).map((p) => {
                      const active = selectedPlatforms.includes(p.id);
                      return (
                        <label
                          key={p.id}
                          className={`flex items-start gap-2.5 p-2.5 rounded-lg border cursor-pointer transition-colors ${
                            active
                              ? 'border-blue-600/50 bg-blue-50/40 dark:bg-blue-950/20'
                              : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={() => togglePlatform(p.id)}
                            className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                          />
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-slate-900 dark:text-slate-100">
                              {p.name}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">
                              {p.description}
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}

              {/* Custom RSS Form */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800">
                <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2.5 flex items-center gap-1.5">
                  <Rss className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                  添加自定义 RSS / Atom 订阅源（自动实时校验可用性）
                </h4>
                <form onSubmit={handleAddRssSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                  <input
                    type="text"
                    placeholder="订阅源名称（如：阮一峰周刊）"
                    value={rssName}
                    onChange={(e) => setRssName(e.target.value)}
                    className="sm:col-span-3 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
                  />
                  <input
                    type="url"
                    placeholder="https://example.com/feed.xml"
                    value={rssUrl}
                    onChange={(e) => setRssUrl(e.target.value)}
                    className="sm:col-span-5 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
                  />
                  <select
                    aria-label="自定义源地区"
                    value={rssRegion}
                    onChange={(e) => setRssRegion(e.target.value as TrendRegion)}
                    className="sm:col-span-2 h-9 px-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
                  >
                    <option value="domestic">国内</option>
                    <option value="overseas">海外</option>
                  </select>
                  <button
                    type="submit"
                    disabled={rssTesting}
                    className="sm:col-span-2 h-9 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap"
                  >
                    {rssTesting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                    校验添加
                  </button>
                </form>

                {rssMessage && (
                  <p
                    className={`mt-2 text-xs ${
                      rssMessage.type === 'ok'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {rssMessage.text}
                  </p>
                )}

                {customRssSources.length > 0 && (
                  <ul className="mt-3 divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                    {customRssSources.map((src) => (
                      <li key={src.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <span className="font-medium text-slate-800 dark:text-slate-200">
                            {src.name}
                          </span>
                          <span className="mx-1.5 text-slate-400">·</span>
                          <span className="text-slate-500 dark:text-slate-400 truncate">
                            {src.url}
                          </span>
                        </div>
                        <button
                          type="button"
                          aria-label={`删除订阅源 ${src.name}`}
                          onClick={() => onDeleteCustomRss(src.id)}
                          className="p-1 text-slate-400 hover:text-red-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setManagerOpen(false);
                  onRefreshFeeds(false);
                }}
                className="px-4 py-2 rounded-lg bg-blue-700 text-white text-xs font-medium hover:bg-blue-800"
              >
                完成并应用
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function TrendRowItem({
  item,
  displayRank,
  showOriginalRank,
  showPlatform,
  saved,
  onSave,
  onUse,
}: {
  item: TrendItem;
  displayRank?: number;
  showOriginalRank?: boolean;
  showPlatform?: boolean;
  saved: boolean;
  onSave: () => void;
  onUse: () => void;
}) {
  const safeHref = sanitizeExternalHref(item.url);
  const rankNumber = displayRank ?? item.rank;
  return (
    <li className="py-2.5 flex items-start gap-2.5 group min-w-0">
      <span
        className={`w-5 shrink-0 text-right font-mono text-xs tabular-nums pt-0.5 ${
          rankNumber <= 3
            ? 'font-semibold text-blue-700 dark:text-blue-400'
            : 'text-slate-400 dark:text-slate-500'
        }`}
      >
        {rankNumber}
      </span>
      <div className="min-w-0 flex-1">
        {safeHref ? (
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="text-[13px] leading-snug text-slate-800 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-400 font-medium inline-flex items-start gap-1 break-words max-w-full"
          >
            <span className="break-words">{item.title}</span>
            <ExternalLink className="w-3 h-3 shrink-0 mt-1 opacity-40 group-hover:opacity-100" />
          </a>
        ) : (
          <span className="text-[13px] leading-snug text-slate-800 dark:text-slate-200 font-medium break-words">
            {item.title}
          </span>
        )}
        <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 flex flex-wrap items-center gap-x-1.5">
          {showPlatform && (
            <span className="font-medium text-slate-600 dark:text-slate-300">
              {item.platformName}
            </span>
          )}
          {showOriginalRank && item.rank > 0 && (
            <>
              {showPlatform && <span aria-hidden="true">·</span>}
              <span className="font-mono tabular-nums">原榜 #{item.rank}</span>
            </>
          )}
          {item.heat && (
            <>
              {(showPlatform || showOriginalRank) && <span aria-hidden="true">·</span>}
              <span className="font-mono tabular-nums">{item.heat}</span>
            </>
          )}
        </div>
      </div>
      <div className="flex items-center gap-1 shrink-0">
        <button
          type="button"
          title={saved ? '已存入选题库' : '存入选题库'}
          aria-label={`存入选题库：${item.title}`}
          onClick={onSave}
          className={`p-1.5 rounded-md transition-colors ${
            saved
              ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40'
              : 'text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
          }`}
        >
          {saved ? <Check className="w-3.5 h-3.5" /> : <Bookmark className="w-3.5 h-3.5" />}
        </button>
        <button
          type="button"
          title="用此热点创作"
          aria-label={`用此热点创作：${item.title}`}
          onClick={onUse}
          className="p-1.5 rounded-md text-slate-400 hover:text-blue-700 dark:hover:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
        >
          <MessageSquarePlus className="w-3.5 h-3.5" />
        </button>
      </div>
    </li>
  );
}
