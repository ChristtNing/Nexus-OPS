'use client';

import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Search,
  Copy,
  Check,
  Download,
  Trash2,
  Share2,
  Plus,
  Eye,
  Edit3,
} from 'lucide-react';
import type { OutputArtifact } from '@/lib/types';

interface OutputsViewProps {
  outputs: OutputArtifact[];
  onCreateOutput: (item: {
    title: string;
    platform: string;
    skillKey: string;
    content: string;
    sourceTopic: string;
  }) => void;
  onUpdateOutput: (item: OutputArtifact) => void;
  onDeleteOutput: (id: string) => void;
  onSendToPublish: (title: string, body: string) => void;
}

export function OutputsView({
  outputs,
  onCreateOutput,
  onUpdateOutput,
  onDeleteOutput,
  onSendToPublish,
}: OutputsViewProps) {
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string>(outputs[0]?.id || '');
  const [editMode, setEditMode] = useState(false);
  const [copied, setCopied] = useState(false);

  const filtered = outputs.filter((o) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${o.title} ${o.platform} ${o.content}`.toLowerCase().includes(q);
  });

  const active =
    filtered.find((o) => o.id === selectedId) ?? filtered[0] ?? null;

  const handleCopy = async () => {
    if (!active) return;
    try {
      await navigator.clipboard.writeText(active.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked in non-HTTPS contexts
    }
  };

  const handleDownloadMd = () => {
    if (!active) return;
    const blob = new Blob([`# ${active.title}\n\n${active.content}`], {
      type: 'text/markdown;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${active.title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 40)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleNewBlank = () => {
    onCreateOutput({
      title: `新建内容草稿 ${new Date().toLocaleDateString('zh-CN')}`,
      platform: '全平台',
      skillKey: 'manual',
      content: '## 核心观点\n\n在此编写或粘贴你的真实内容草稿…',
      sourceTopic: '手动新建',
    });
    setEditMode(true);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 min-h-[640px]">
      {/* Left List */}
      <aside className="lg:col-span-4 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            内容产物库（{outputs.length}）
          </h2>
          <button
            type="button"
            onClick={handleNewBlank}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-medium hover:bg-blue-800 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            新建草稿
          </button>
        </div>

        <div className="relative mb-3">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            aria-label="搜索内容库"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索标题、平台或正文…"
            className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
          />
        </div>

        {filtered.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center text-xs text-slate-400 py-10 text-center gap-2">
            <p>暂无成稿记录。</p>
            <p>你可以在「对话创作」「技能中心」「爆款拆解」生成并保存，或点击上方新建草稿。</p>
          </div>
        ) : (
          <div className="space-y-1.5 overflow-y-auto flex-1 pr-1">
            {filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedId(item.id)}
                className={`w-full text-left p-3 rounded-lg border transition-colors ${
                  active?.id === item.id
                    ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                  {item.title}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 flex items-center gap-1.5 font-mono tabular-nums">
                  <span>{item.platform || '通用'}</span>
                  <span>·</span>
                  <span>{item.content.length} 字</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </aside>

      {/* Right Viewer / Editor */}
      <section className="lg:col-span-8 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col">
        {!active ? (
          <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
            选择左侧任一条目查看或编辑内容
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="min-w-0 flex-1">
                {editMode ? (
                  <input
                    type="text"
                    aria-label="编辑成稿标题"
                    value={active.title}
                    onChange={(e) =>
                      onUpdateOutput({
                        ...active,
                        title: e.target.value,
                        updatedAt: new Date().toISOString(),
                      })
                    }
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm font-semibold"
                  />
                ) : (
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {active.title}
                  </h3>
                )}
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
                  平台：{active.platform || '全平台'} · 字数：{active.content.length}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setEditMode((v) => !v)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {editMode ? <Eye className="w-3.5 h-3.5" /> : <Edit3 className="w-3.5 h-3.5" />}
                  {editMode ? '预览' : '编辑'}
                </button>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? '已复制' : '复制'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadMd}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <Download className="w-3.5 h-3.5" />
                  导出 .md
                </button>
                <button
                  type="button"
                  onClick={() => onSendToPublish(active.title, active.content)}
                  className="px-3 py-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium inline-flex items-center gap-1"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  推送发布中心
                </button>
                <button
                  type="button"
                  aria-label={`删除内容 ${active.title}`}
                  onClick={() => onDeleteOutput(active.id)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {editMode ? (
              <textarea
                aria-label="编辑成稿正文"
                rows={18}
                value={active.content}
                onChange={(e) =>
                  onUpdateOutput({
                    ...active,
                    content: e.target.value,
                    updatedAt: new Date().toISOString(),
                  })
                }
                className="flex-1 w-full p-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm font-mono leading-relaxed"
              />
            ) : (
              <div className="markdown-body text-sm text-slate-800 dark:text-slate-200 overflow-y-auto max-h-[540px]">
                <ReactMarkdown>{active.content}</ReactMarkdown>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
