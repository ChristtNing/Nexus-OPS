'use client';

import React, { useState, useMemo } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Search,
  Play,
  Loader2,
  Save,
  Share2,
  Globe,
  ExternalLink,
} from 'lucide-react';
import { EASEL_SKILLS } from '@/lib/catalog';
import type { GroundingSource, PersonaProfile, SkillDefinition } from '@/lib/types';

interface SkillsViewProps {
  activePersona: PersonaProfile;
  onSaveOutput: (item: {
    title: string;
    platform: string;
    skillKey: string;
    content: string;
    sourceTopic: string;
  }) => void;
  onSendToPublish: (title: string, body: string) => void;
}

export function SkillsView({
  activePersona,
  onSaveOutput,
  onSendToPublish,
}: SkillsViewProps) {
  const [groupFilter, setGroupFilter] = useState<'all' | 'produce' | 'operate'>('all');
  const [query, setQuery] = useState('');
  const [selectedSkill, setSelectedSkill] = useState<SkillDefinition>(EASEL_SKILLS[0]);
  const [userInput, setUserInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [output, setOutput] = useState('');
  const [sources, setSources] = useState<GroundingSource[]>([]);
  const [savedNotice, setSavedNotice] = useState('');

  const filteredSkills = useMemo(() => {
    const q = query.trim().toLowerCase();
    return EASEL_SKILLS.filter((sk) => {
      if (groupFilter !== 'all' && sk.group !== groupFilter) return false;
      if (!q) return true;
      return `${sk.label} ${sk.category} ${sk.description} ${sk.platforms.join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [groupFilter, query]);

  const handleRunSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userInput.trim()) {
      setError('请填写你的真实主题、卖点或业务上下文');
      return;
    }
    setError('');
    setSavedNotice('');
    setLoading(true);
    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: userInput.trim(),
          skillKey: selectedSkill.key,
          useSearch: Boolean(selectedSkill.useSearchGrounding),
          persona: activePersona,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '技能执行失败');
      setOutput(data.text || '');
      setSources(Array.isArray(data.sources) ? data.sources : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : '技能运行失败');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      {/* Left Catalog */}
      <section className="xl:col-span-5 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-col max-h-[760px]">
        <div className="space-y-3 pb-3 mb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Nexus 运营技能库（{EASEL_SKILLS.length}）
            </h2>
            <div className="inline-flex p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs">
              {(
                [
                  ['all', '全部'],
                  ['produce', '做内容'],
                  ['operate', '做运营'],
                ] as const
              ).map(([k, lbl]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setGroupFilter(k)}
                  className={`px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
                    groupFilter === k
                      ? 'bg-white dark:bg-[#131924] text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              aria-label="搜索运营技能"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索技能（如：小红书、公众号、脚本、SEO、复盘）"
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs"
            />
          </div>
        </div>

        <div className="space-y-2 overflow-y-auto pr-1 flex-1">
          {filteredSkills.map((sk) => {
            const active = selectedSkill.key === sk.key;
            return (
              <button
                key={sk.key}
                type="button"
                onClick={() => {
                  setSelectedSkill(sk);
                  setError('');
                  setSavedNotice('');
                }}
                className={`w-full text-left p-3 rounded-lg border transition-colors ${
                  active
                    ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {sk.label}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {sk.category}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 line-clamp-2">
                  {sk.description}
                </p>
                <div className="text-[11px] text-slate-400 mt-1.5">
                  适用：{sk.platforms.join(' / ')}
                  {sk.useSearchGrounding ? ' · 含实时联网核验' : ''}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Right Runner & Output */}
      <section className="xl:col-span-7 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col gap-5">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {selectedSkill.label}
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1">
              {selectedSkill.useSearchGrounding && (
                <>
                  <Globe className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
                  自动启用实时联网搜索 ·
                </>
              )}
              已注入画像：{activePersona.name}
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {selectedSkill.description}
          </p>
        </div>

        <form onSubmit={handleRunSkill} className="space-y-3">
          <textarea
            rows={5}
            aria-label="技能输入素材"
            value={userInput}
            onChange={(e) => setUserInput(e.target.value)}
            placeholder={selectedSkill.placeholder}
            className="w-full p-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm"
          />
          {error && (
            <p className="text-xs text-red-600 dark:text-red-400" role="alert">
              {error}
            </p>
          )}
          <div className="flex items-center justify-between gap-3">
            <span className="text-[11px] text-slate-400">
              技能提示词已固化零幻觉准则，不编造未提供的事实或数据
            </span>
            <button
              type="submit"
              disabled={loading}
              className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
              执行技能
            </button>
          </div>
        </form>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex-1 flex flex-col min-h-[280px]">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h4 className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              执行成品
            </h4>
            {output && (
              <div className="flex items-center gap-2">
                {savedNotice && (
                  <span className="text-xs text-emerald-700 dark:text-emerald-400">
                    {savedNotice}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onSaveOutput({
                      title: `${selectedSkill.label}：${userInput.trim().slice(0, 26)}`,
                      platform: selectedSkill.platforms[0] || '全平台',
                      skillKey: selectedSkill.key,
                      content: output,
                      sourceTopic: userInput.trim().slice(0, 80),
                    });
                    setSavedNotice('已存入内容库');
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                >
                  <Save className="w-3.5 h-3.5" />
                  存内容库
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onSendToPublish(
                      userInput.trim().slice(0, 32),
                      output
                    )
                  }
                  className="px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium inline-flex items-center gap-1"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  发往发布中心
                </button>
              </div>
            )}
          </div>

          {loading ? (
            <div className="flex-1 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
              正在运行「{selectedSkill.label}」…
            </div>
          ) : output ? (
            <div className="overflow-y-auto max-h-[420px] space-y-3">
              <div className="markdown-body text-sm text-slate-800 dark:text-slate-200">
                <ReactMarkdown>{output}</ReactMarkdown>
              </div>
              {sources.length > 0 && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                  <div className="text-[11px] font-medium text-slate-500 mb-1">
                    核验来源：
                  </div>
                  <div className="flex flex-wrap gap-x-3 gap-y-1">
                    {sources.map((s, idx) => (
                      <a
                        key={s.url}
                        href={s.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[11px] text-blue-700 dark:text-blue-400 hover:underline inline-flex items-center gap-1 max-w-xs truncate"
                      >
                        <span>[{idx + 1}]</span>
                        <span className="truncate">{s.title}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center text-xs text-slate-400">
              选择左侧任一 Nexus 技能并填入素材后执行。
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
