'use client';

import React, { useState } from 'react';
import {
  Plus,
  ExternalLink,
  CalendarPlus,
  MessageSquarePlus,
  Trash2,
  ArrowRightCircle,
  Search,
} from 'lucide-react';
import { sanitizeExternalHref } from '@/lib/security';
import type { IdeaItem, IdeaStatus } from '@/lib/types';

interface IdeasViewProps {
  ideas: IdeaItem[];
  onCreateIdea: (item: {
    title: string;
    note: string;
    source: string;
    sourceUrl: string;
    status: IdeaStatus;
  }) => void;
  onUpdateIdea: (item: IdeaItem) => void;
  onDeleteIdea: (id: string) => void;
  onUseTopic: (prompt: string) => void;
  onScheduleIdea: (idea: IdeaItem) => void;
}

const COLUMNS: { key: IdeaStatus; label: string; next: IdeaStatus; nextLabel: string }[] = [
  { key: 'pending', label: '待做选题', next: 'doing', nextLabel: '移至进行中' },
  { key: 'doing', label: '创作进行中', next: 'done', nextLabel: '标记已完成' },
  { key: 'done', label: '已完成', next: 'pending', nextLabel: '退回待做' },
];

export function IdeasView({
  ideas,
  onCreateIdea,
  onUpdateIdea,
  onDeleteIdea,
  onUseTopic,
  onScheduleIdea,
}: IdeasViewProps) {
  const [search, setSearch] = useState('');
  const [title, setTitle] = useState('');
  const [source, setSource] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFormError('请输入选题标题');
      return;
    }
    if (sourceUrl.trim() && !sanitizeExternalHref(sourceUrl.trim())) {
      setFormError('参考链接需为有效的 http:// 或 https:// 网址');
      return;
    }
    setFormError('');
    onCreateIdea({
      title: title.trim(),
      note: note.trim(),
      source: source.trim() || '手动录入',
      sourceUrl: sourceUrl.trim(),
      status: 'pending',
    });
    setTitle('');
    setSource('');
    setSourceUrl('');
    setNote('');
  };

  const filtered = ideas.filter((it) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${it.title} ${it.note} ${it.source}`.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      {/* Add Idea Card */}
      <section className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              选题看板（Ideas Kanban）
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              从热点雷达收藏或手动录入选题，直接推进状态、一键进入对话创作或排进内容日历。
            </p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="筛选选题"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="筛选选题关键词…"
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
            />
          </div>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <input
            type="text"
            aria-label="新选题标题"
            placeholder="输入选题标题（必填）"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="md:col-span-5 h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm"
          />
          <input
            type="text"
            aria-label="选题来源"
            placeholder="来源平台（如：知乎热榜 / 客户反馈）"
            value={source}
            onChange={(e) => setSource(e.target.value)}
            className="md:col-span-3 h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm"
          />
          <input
            type="url"
            aria-label="参考链接"
            placeholder="参考原文链接（可选）"
            value={sourceUrl}
            onChange={(e) => setSourceUrl(e.target.value)}
            className="md:col-span-4 h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm"
          />
          <input
            type="text"
            aria-label="选题备注与切入思路"
            placeholder="补充切入角度、受众痛点或素材要点（可选）"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="md:col-span-10 h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm"
          />
          <button
            type="submit"
            className="md:col-span-2 h-10 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-sm font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            添加选题
          </button>
        </form>
        {formError && (
          <p className="text-xs text-red-600 dark:text-red-400 mt-2" role="alert">
            {formError}
          </p>
        )}
      </section>

      {/* 3-Column Kanban */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        {COLUMNS.map((col) => {
          const colItems = filtered.filter((it) => it.status === col.key);
          return (
            <section
              key={col.key}
              className="bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col min-h-[420px]"
            >
              <header className="flex items-center justify-between pb-3 mb-3 border-b border-slate-100 dark:border-slate-800">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {col.label}
                </h3>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {colItems.length}
                </span>
              </header>

              {colItems.length === 0 ? (
                <div className="flex-1 flex items-center justify-center text-xs text-slate-400 py-8 text-center">
                  暂无{col.label}
                </div>
              ) : (
                <div className="space-y-3">
                  {colItems.map((item) => {
                    const safeHref = sanitizeExternalHref(item.sourceUrl);
                    return (
                      <article
                        key={item.id}
                        className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]/70 space-y-2"
                      >
                        <div className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-snug">
                          {item.title}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-x-2">
                          <span>{item.source || '手动录入'}</span>
                          {safeHref && (
                            <>
                              <span aria-hidden="true">·</span>
                              <a
                                href={safeHref}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-0.5 text-blue-700 dark:text-blue-400 hover:underline"
                              >
                                原文链接
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            </>
                          )}
                        </div>
                        {item.note && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-3 whitespace-pre-wrap">
                            {item.note}
                          </p>
                        )}
                        <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                onUpdateIdea({
                                  ...item,
                                  status: col.next,
                                  updatedAt: new Date().toISOString(),
                                })
                              }
                              className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-200 hover:text-blue-700 dark:hover:text-blue-400 font-medium"
                            >
                              <ArrowRightCircle className="w-3.5 h-3.5" />
                              {col.nextLabel}
                            </button>
                            <button
                              type="button"
                              onClick={() => onScheduleIdea(item)}
                              className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400"
                            >
                              <CalendarPlus className="w-3.5 h-3.5" />
                              排进日历
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onUseTopic(
                                  `请围绕选题「${item.title}」创作内容。\n背景备注：${
                                    item.note || '无'
                                  }${safeHref ? `\n参考链接：${safeHref}` : ''}`
                                )
                              }
                              className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-400 hover:underline"
                            >
                              <MessageSquarePlus className="w-3.5 h-3.5" />
                              去创作
                            </button>
                          </div>
                          <button
                            type="button"
                            aria-label={`删除选题 ${item.title}`}
                            onClick={() => onDeleteIdea(item.id)}
                            className="p-1 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
