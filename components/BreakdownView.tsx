'use client';

import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Scissors, Loader2, Bookmark, Save, Link2, AlertCircle } from 'lucide-react';
import type { PersonaProfile } from '@/lib/types';

interface BreakdownViewProps {
  activePersona: PersonaProfile;
  onSaveIdea: (item: { title: string; source: string; sourceUrl: string; note?: string }) => void;
  onSaveOutput: (item: {
    title: string;
    platform: string;
    skillKey: string;
    content: string;
    sourceTopic: string;
  }) => void;
}

export function BreakdownView({
  activePersona,
  onSaveIdea,
  onSaveOutput,
}: BreakdownViewProps) {
  const [sourceUrl, setSourceUrl] = useState('');
  const [content, setContent] = useState('');
  const [result, setResult] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  const handleRun = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim() && !sourceUrl.trim()) {
      setError('请粘贴待拆解的爆款文案，或输入一个公开可访问的文章链接');
      return;
    }
    setError('');
    setToast('');
    setLoading(true);
    try {
      const res = await fetch('/api/ai/breakdown', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content: content.trim(),
          sourceUrl: sourceUrl.trim(),
          persona: activePersona,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || '拆解失败');
      }
      setResult(data.text || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : '拆解服务暂时不可用');
    } finally {
      setLoading(false);
    }
  };

  const titleGuess =
    content.trim().split('\n')[0].slice(0, 32) || sourceUrl.trim().slice(0, 36) || '爆款拆解';

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <section className="lg:col-span-5 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100 mb-1">
          爆款内容结构拆解
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-4">
          输入真实爆款正文或公开网页链接，自动还原开头钩子、叙事骨架、传播动因、可复用模板及结合「{activePersona.name}」的 3 个仿写选题。
        </p>

        <form onSubmit={handleRun} className="space-y-3.5">
          <div>
            <label
              htmlFor="breakdown-url"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              公开文章/帖子链接（可选，支持 URL Context 读取）
            </label>
            <div className="relative">
              <Link2 className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                id="breakdown-url"
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://..."
                className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="breakdown-text"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
            >
              待拆解爆款正文（若目标平台有防爬限制，建议直接粘贴原文确保零遗漏）
            </label>
            <textarea
              id="breakdown-text"
              rows={11}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="粘贴你想拆解的小红书笔记、公众号文章、知乎高赞回答或短视频口播稿原文…"
              className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm leading-relaxed"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-center gap-2 text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 rounded-lg px-3 py-2"
            >
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full h-10 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-medium inline-flex items-center justify-center gap-2"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Scissors className="w-4 h-4" />}
            开始结构化拆解
          </button>
        </form>
      </section>

      <section className="lg:col-span-7 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col min-h-[500px]">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 mb-4 border-b border-slate-100 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            拆解报告与可复制模板
          </h3>
          {result && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  onSaveIdea({
                    title: `拆解模板：${titleGuess}`,
                    source: '爆款拆解',
                    sourceUrl: sourceUrl.trim(),
                    note: result,
                  });
                  setToast('已存入选题库');
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
              >
                <Bookmark className="w-3.5 h-3.5" />
                存选题库
              </button>
              <button
                type="button"
                onClick={() => {
                  onSaveOutput({
                    title: `爆款拆解：${titleGuess}`,
                    platform: '拆解报告',
                    skillKey: 'breakdown',
                    content: result,
                    sourceTopic: titleGuess,
                  });
                  setToast('已存入内容库');
                }}
                className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium inline-flex items-center gap-1"
              >
                <Save className="w-3.5 h-3.5" />
                存内容库
              </button>
            </div>
          )}
        </div>

        {toast && (
          <p className="text-xs text-emerald-700 dark:text-emerald-400 mb-3">{toast}</p>
        )}

        {loading ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-5 h-5 animate-spin text-blue-700" />
            正在逐段拆解结构与可复用框架…
          </div>
        ) : result ? (
          <div className="markdown-body text-sm text-slate-800 dark:text-slate-200 overflow-y-auto">
            <ReactMarkdown>{result}</ReactMarkdown>
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center text-xs text-slate-400 text-center px-8">
            在左侧粘贴原文或链接后点击「开始结构化拆解」，这里将输出 6 维度拆解框架与可直接仿写的模板。
          </div>
        )}
      </section>
    </div>
  );
}
