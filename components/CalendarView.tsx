'use client';

import React, { useState, useMemo } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  CalendarPlus,
  Sparkles,
  Clock,
  Filter,
} from 'lucide-react';
import { PUBLISH_PLATFORMS } from '@/lib/catalog';
import {
  MARKETING_DIMENSIONS,
  getMarketingHolidays,
  type MarketingDimension,
  type MarketingHoliday,
} from '@/lib/ops-logic';
import type { ScheduleItem, ScheduleKind, ScheduleStatus } from '@/lib/types';

interface CalendarViewProps {
  items: ScheduleItem[];
  onCreateSchedule: (item: {
    title: string;
    date: string;
    time: string;
    platform: string;
    kind: ScheduleKind;
    status: ScheduleStatus;
    note: string;
  }) => void;
  onUpdateSchedule: (item: ScheduleItem) => void;
  onDeleteSchedule: (id: string) => void;
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
const STATUS_LABELS: Record<ScheduleStatus, string> = {
  idea: '选题',
  draft: '草稿',
  scheduled: '待发',
  published: '已发',
};
const NEXT_STATUS: Record<ScheduleStatus, ScheduleStatus> = {
  idea: 'draft',
  draft: 'scheduled',
  scheduled: 'published',
  published: 'idea',
};

const DIMENSION_STYLES: Record<
  MarketingDimension,
  { chip: string; cell: string; dot: string }
> = {
  domestic_holiday: {
    chip: 'border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300',
    cell: 'text-rose-700 dark:text-rose-300 bg-rose-50/80 dark:bg-rose-950/35',
    dot: 'bg-rose-500',
  },
  ecommerce_promo: {
    chip: 'border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300',
    cell: 'text-amber-800 dark:text-amber-300 bg-amber-50/80 dark:bg-amber-950/35',
    dot: 'bg-amber-500',
  },
  solar_term: {
    chip: 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300',
    cell: 'text-emerald-700 dark:text-emerald-300 bg-emerald-50/80 dark:bg-emerald-950/35',
    dot: 'bg-emerald-500',
  },
  overseas_holiday: {
    chip: 'border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300',
    cell: 'text-blue-700 dark:text-blue-300 bg-blue-50/80 dark:bg-blue-950/35',
    dot: 'bg-blue-600',
  },
  tech_industry: {
    chip: 'border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/70 dark:bg-indigo-950/30 text-indigo-700 dark:text-indigo-300',
    cell: 'text-indigo-700 dark:text-indigo-300 bg-indigo-50/80 dark:bg-indigo-950/35',
    dot: 'bg-indigo-500',
  },
  social_theme: {
    chip: 'border-cyan-200 dark:border-cyan-900/60 bg-cyan-50/70 dark:bg-cyan-950/30 text-cyan-800 dark:text-cyan-300',
    cell: 'text-cyan-800 dark:text-cyan-300 bg-cyan-50/80 dark:bg-cyan-950/35',
    dot: 'bg-cyan-600',
  },
  business_cycle: {
    chip: 'border-slate-300 dark:border-slate-700 bg-slate-100/80 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200',
    cell: 'text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800',
    dot: 'bg-slate-500',
  },
};

function fmtYmd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

function shiftDateDays(ymd: string, deltaDays: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(y, m - 1, d + deltaDays);
  return fmtYmd(dt);
}

export function CalendarView({
  items,
  onCreateSchedule,
  onUpdateSchedule,
  onDeleteSchedule,
}: CalendarViewProps) {
  const today = new Date();
  const [cursor, setCursor] = useState(
    () => new Date(today.getFullYear(), today.getMonth(), 1)
  );
  const [selectedDate, setSelectedDate] = useState(() => fmtYmd(today));
  const [kindFilter, setKindFilter] = useState<'all' | ScheduleKind>('all');
  const [activeDimensions, setActiveDimensions] = useState<MarketingDimension[]>(() =>
    MARKETING_DIMENSIONS.map((d) => d.key)
  );

  // Form state
  const [title, setTitle] = useState('');
  const [platform, setPlatform] = useState('小红书');
  const [time, setTime] = useState('18:00');
  const [kind, setKind] = useState<ScheduleKind>('content');
  const [status, setStatus] = useState<ScheduleStatus>('scheduled');
  const [note, setNote] = useState('');

  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const monthPrefix = `${year}-${String(month + 1).padStart(2, '0')}`;

  const yearNodes = useMemo(() => getMarketingHolidays(year), [year]);

  const activeDimSet = useMemo(() => new Set(activeDimensions), [activeDimensions]);

  const nodesByDate = useMemo(() => {
    const map = new Map<string, MarketingHoliday[]>();
    for (const h of yearNodes) {
      if (!activeDimSet.has(h.dimension)) continue;
      const arr = map.get(h.date) ?? [];
      arr.push(h);
      map.set(h.date, arr);
    }
    return map;
  }, [yearNodes, activeDimSet]);

  const monthNodes = useMemo(
    () =>
      yearNodes.filter(
        (h) => h.date.startsWith(monthPrefix) && activeDimSet.has(h.dimension)
      ),
    [yearNodes, monthPrefix, activeDimSet]
  );

  const monthCountByDimension = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const h of yearNodes) {
      if (h.date.startsWith(monthPrefix)) {
        counts[h.dimension] = (counts[h.dimension] || 0) + 1;
      }
    }
    return counts;
  }, [yearNodes, monthPrefix]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(year, month, 1);
    const startOffset = (firstDay.getDay() + 6) % 7; // Monday = 0
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ dateStr: string; dayNum: number; inMonth: boolean }> = [];

    for (let i = startOffset - 1; i >= 0; i--) {
      const d = new Date(year, month, -i);
      cells.push({ dateStr: fmtYmd(d), dayNum: d.getDate(), inMonth: false });
    }
    for (let day = 1; day <= daysInMonth; day++) {
      const d = new Date(year, month, day);
      cells.push({ dateStr: fmtYmd(d), dayNum: day, inMonth: true });
    }
    while (cells.length % 7 !== 0) {
      const nextDay = cells.length - startOffset - daysInMonth + 1;
      const d = new Date(year, month + 1, nextDay);
      cells.push({ dateStr: fmtYmd(d), dayNum: d.getDate(), inMonth: false });
    }
    return cells;
  }, [year, month]);

  const filteredItems = useMemo(
    () => items.filter((it) => (kindFilter === 'all' ? true : it.kind === kindFilter)),
    [items, kindFilter]
  );

  const itemsByDate = useMemo(() => {
    const map = new Map<string, ScheduleItem[]>();
    for (const it of filteredItems) {
      const arr = map.get(it.date) ?? [];
      arr.push(it);
      map.set(it.date, arr);
    }
    return map;
  }, [filteredItems]);

  const dayItems = itemsByDate.get(selectedDate) ?? [];
  const dayNodes = nodesByDate.get(selectedDate) ?? [];

  const toggleDimension = (dim: MarketingDimension) => {
    setActiveDimensions((prev) =>
      prev.includes(dim) ? prev.filter((d) => d !== dim) : [...prev, dim]
    );
  };

  const handleScheduleFromNode = (node: MarketingHoliday, mode: 'release' | 'prep') => {
    const targetDate = mode === 'prep' ? shiftDateDays(node.date, -node.leadDays) : node.date;
    const defaultPlatform = node.recommendedPlatforms[0] || '小红书';
    onCreateSchedule({
      title:
        mode === 'prep'
          ? `【筹备】${node.title}（提前 ${node.leadDays} 天）`
          : `【节点】${node.title}`,
      date: targetDate,
      time: mode === 'prep' ? '10:00' : '18:00',
      platform: defaultPlatform,
      kind: mode === 'prep' ? 'content' : 'event',
      status: mode === 'prep' ? 'idea' : 'scheduled',
      note: `[${node.category}] ${node.contentTip}（推荐平台：${node.recommendedPlatforms.join(' / ')}）`,
    });
    setSelectedDate(targetDate);
    const [ty, tm] = targetDate.split('-').map(Number);
    if (ty !== year || tm - 1 !== month) {
      setCursor(new Date(ty, tm - 1, 1));
    }
  };

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onCreateSchedule({
      title: title.trim(),
      date: selectedDate,
      time: time.trim(),
      platform,
      kind,
      status,
      note: note.trim(),
    });
    setTitle('');
    setNote('');
  };

  return (
    <div className="space-y-5">
      {/* Multi-Dimensional Marketing Nodes Filter Bar */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <Filter className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              多维营销节点图层（全年 {yearNodes.length} 个 · {month + 1} 月命中 {monthNodes.length} 个）
            </h2>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setActiveDimensions(MARKETING_DIMENSIONS.map((d) => d.key))}
              className="text-blue-700 dark:text-blue-400 hover:underline font-medium"
            >
              全选 7 维
            </button>
            <span className="text-slate-300 dark:text-slate-700">|</span>
            <button
              type="button"
              onClick={() => setActiveDimensions([])}
              className="text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
            >
              仅看自定义排期
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {MARKETING_DIMENSIONS.map((dim) => {
            const on = activeDimSet.has(dim.key);
            const st = DIMENSION_STYLES[dim.key];
            const monthCnt = monthCountByDimension[dim.key] || 0;
            return (
              <button
                key={dim.key}
                type="button"
                aria-pressed={on}
                title={dim.description}
                onClick={() => toggleDimension(dim.key)}
                className={`h-8 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-all ${
                  on
                    ? st.chip
                    : 'border-slate-200 dark:border-slate-800 bg-transparent text-slate-400 dark:text-slate-500 hover:text-slate-700 dark:hover:text-slate-300'
                }`}
              >
                <span
                  className={`w-2 h-2 rounded-full ${on ? st.dot : 'bg-slate-300 dark:bg-slate-700'}`}
                />
                <span>{dim.label}</span>
                <span className="font-mono tabular-nums text-[11px] opacity-80">
                  {monthCnt}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Monthly Grid + Monthly Nodes Strip */}
        <div className="xl:col-span-8 space-y-5">
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="上一个月"
                  onClick={() => setCursor(new Date(year, month - 1, 1))}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums min-w-[110px] text-center">
                  {year} 年 {String(month + 1).padStart(2, '0')} 月
                </h3>
                <button
                  type="button"
                  aria-label="下一个月"
                  onClick={() => setCursor(new Date(year, month + 1, 1))}
                  className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCursor(new Date(today.getFullYear(), today.getMonth(), 1));
                    setSelectedDate(fmtYmd(today));
                  }}
                  className="ml-1 px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  今天
                </button>
              </div>

              <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                {(
                  [
                    ['all', '全部'],
                    ['content', '内容排期'],
                    ['event', '营销节点'],
                  ] as const
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKindFilter(k)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap ${
                      kindFilter === k
                        ? 'bg-white dark:bg-[#131924] text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-7 border-t border-l border-slate-200 dark:border-slate-800 rounded-lg overflow-hidden">
              {WEEKDAYS.map((w) => (
                <div
                  key={w}
                  className="py-2 text-center text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#0B0F17] border-r border-b border-slate-200 dark:border-slate-800"
                >
                  周{w}
                </div>
              ))}
              {calendarCells.map((cell) => {
                const list = itemsByDate.get(cell.dateStr) ?? [];
                const mNodes = nodesByDate.get(cell.dateStr) ?? [];
                const isSelected = cell.dateStr === selectedDate;
                const isToday = cell.dateStr === fmtYmd(today);

                return (
                  <button
                    key={cell.dateStr}
                    type="button"
                    onClick={() => setSelectedDate(cell.dateStr)}
                    className={`min-h-[96px] p-1.5 text-left align-top border-r border-b border-slate-200 dark:border-slate-800 transition-colors flex flex-col gap-1 ${
                      isSelected
                        ? 'bg-blue-50/70 dark:bg-blue-950/30 ring-1 ring-inset ring-blue-600'
                        : cell.inMonth
                        ? 'bg-white dark:bg-[#131924] hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        : 'bg-slate-50/60 dark:bg-[#0B0F17]/50 text-slate-400'
                    }`}
                  >
                    <div className="flex items-center justify-between w-full">
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          isToday
                            ? 'font-bold text-blue-700 dark:text-blue-400'
                            : cell.inMonth
                            ? 'text-slate-700 dark:text-slate-300'
                            : 'text-slate-400 dark:text-slate-600'
                        }`}
                      >
                        {cell.dayNum}
                      </span>
                      {list.length > 0 && (
                        <span className="text-[10px] font-mono tabular-nums text-blue-700 dark:text-blue-400">
                          {list.length}项
                        </span>
                      )}
                    </div>

                    {mNodes.slice(0, 2).map((node) => (
                      <div
                        key={node.id}
                        title={`[${node.category}] ${node.title}`}
                        className={`text-[10px] leading-tight px-1 py-0.5 rounded truncate w-full ${
                          DIMENSION_STYLES[node.dimension].cell
                        }`}
                      >
                        {node.title}
                      </div>
                    ))}
                    {mNodes.length > 2 && (
                      <div className="text-[10px] text-slate-400">
                        +{mNodes.length - 2} 节点
                      </div>
                    )}

                    {list.slice(0, 2).map((it) => (
                      <div
                        key={it.id}
                        className="text-[11px] leading-tight text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800/80 px-1.5 py-0.5 rounded truncate w-full"
                      >
                        {it.title}
                      </div>
                    ))}
                    {list.length > 2 && (
                      <div className="text-[10px] text-slate-400">
                        +{list.length - 2} 排期
                      </div>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {/* Monthly Marketing Nodes Digest */}
          <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {year} 年 {month + 1} 月营销节点全景与筹备建议（{monthNodes.length}）
                </h3>
              </div>
              <span className="text-[11px] text-slate-400">
                点击可直接定位或一键加入排期
              </span>
            </div>
            {monthNodes.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                本月在当前筛选维度下暂无内置营销节点，可在上方开启更多维度。
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {monthNodes.map((node) => {
                  const st = DIMENSION_STYLES[node.dimension];
                  return (
                    <div
                      key={node.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex flex-col justify-between gap-2 hover:border-blue-600/40 transition-colors"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedDate(node.date)}
                            className="text-xs font-semibold text-slate-900 dark:text-slate-100 hover:text-blue-700 dark:hover:text-blue-400 text-left truncate"
                          >
                            {node.title}
                          </button>
                          <span className="text-[11px] font-mono tabular-nums text-slate-500 shrink-0">
                            {node.date.slice(5)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className={`px-1.5 py-0.5 rounded border ${st.chip}`}>
                            {node.category}
                          </span>
                          <span className="text-slate-500 dark:text-slate-400 inline-flex items-center gap-0.5 font-mono">
                            <Clock className="w-3 h-3" />
                            提前 {node.leadDays} 天筹备
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                          {node.contentTip}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100 dark:border-slate-800">
                        <span className="text-[11px] text-slate-400 truncate">
                          适配：{node.recommendedPlatforms.join(' / ')}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleScheduleFromNode(node, 'prep')}
                            className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] text-slate-700 dark:text-slate-200"
                          >
                            排筹备
                          </button>
                          <button
                            type="button"
                            onClick={() => handleScheduleFromNode(node, 'release')}
                            className="px-2 py-1 rounded bg-blue-700 hover:bg-blue-800 text-white text-[11px] font-medium inline-flex items-center gap-1"
                          >
                            <CalendarPlus className="w-3 h-3" />
                            排当日
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>

        {/* Right Selected Day Detail & Creator */}
        <section className="xl:col-span-4 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col gap-5">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums">
              {selectedDate} 排期详情
            </h3>
            {dayNodes.length > 0 && (
              <div className="mt-2.5 space-y-2">
                {dayNodes.map((node) => {
                  const st = DIMENSION_STYLES[node.dimension];
                  return (
                    <div
                      key={node.id}
                      className={`p-2.5 rounded-lg border text-xs space-y-1 ${st.chip}`}
                    >
                      <div className="flex items-center justify-between gap-2 font-semibold">
                        <span>{node.title}</span>
                        <span className="text-[10px] font-mono shrink-0">
                          {node.category}
                        </span>
                      </div>
                      <p className="text-[11px] opacity-90">{node.contentTip}</p>
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-[10px] font-mono opacity-80">
                          建议提前 {node.leadDays} 天筹备
                        </span>
                        <button
                          type="button"
                          onClick={() => handleScheduleFromNode(node, 'release')}
                          className="text-[11px] font-semibold underline"
                        >
                          一键转入排期
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Add item for selectedDate */}
          <form
            onSubmit={handleAdd}
            className="space-y-2.5 pb-4 border-b border-slate-200 dark:border-slate-800"
          >
            <input
              type="text"
              aria-label="当日排期标题"
              placeholder="输入排期内容标题或活动节点"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
            />
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="排期平台"
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
              >
                {PUBLISH_PLATFORMS.map((p) => (
                  <option key={p.key} value={p.label}>
                    {p.label}
                  </option>
                ))}
              </select>
              <input
                type="time"
                aria-label="预计发布时间"
                value={time}
                onChange={(e) => setTime(e.target.value)}
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                aria-label="排期类型"
                value={kind}
                onChange={(e) => setKind(e.target.value as ScheduleKind)}
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
              >
                <option value="content">内容排期</option>
                <option value="event">营销节点</option>
              </select>
              <select
                aria-label="排期状态"
                value={status}
                onChange={(e) => setStatus(e.target.value as ScheduleStatus)}
                className="h-9 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
              >
                <option value="idea">选题</option>
                <option value="draft">草稿</option>
                <option value="scheduled">待发</option>
                <option value="published">已发</option>
              </select>
            </div>
            <input
              type="text"
              aria-label="排期备注"
              placeholder="备注（可选）"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
            />
            <button
              type="submit"
              className="w-full h-9 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium inline-flex items-center justify-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              添加到 {selectedDate}
            </button>
          </form>

          {/* Day list */}
          <div className="space-y-2.5 flex-1">
            {dayItems.length === 0 ? (
              <p className="text-xs text-slate-400 text-center py-6">当日暂无排期</p>
            ) : (
              dayItems.map((it) => (
                <div
                  key={it.id}
                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]/70 space-y-1.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {it.title}
                    </div>
                    <button
                      type="button"
                      aria-label={`删除排期 ${it.title}`}
                      onClick={() => onDeleteSchedule(it.id)}
                      className="text-slate-400 hover:text-red-600"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center gap-1.5 font-mono">
                    <span>{it.platform || '全平台'}</span>
                    {it.time && (
                      <>
                        <span>·</span>
                        <span>{it.time}</span>
                      </>
                    )}
                    <span>·</span>
                    <span>{it.kind === 'event' ? '营销节点' : '内容'}</span>
                  </div>
                  {it.note && (
                    <p className="text-xs text-slate-600 dark:text-slate-300">{it.note}</p>
                  )}
                  <div className="pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSchedule({
                          ...it,
                          status: NEXT_STATUS[it.status],
                          updatedAt: new Date().toISOString(),
                        })
                      }
                      className="text-[11px] font-medium text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      当前状态：{STATUS_LABELS[it.status]}（点击切换下一阶段）
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
