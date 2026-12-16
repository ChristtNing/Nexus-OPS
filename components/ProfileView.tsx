'use client';

import React, { useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { Plus, Trash2, Save, Eye, Edit3, Check } from 'lucide-react';
import type { PersonaProfile } from '@/lib/types';

interface ProfileViewProps {
  personas: PersonaProfile[];
  activePersonaId: string;
  onSelectPersona: (id: string) => void;
  onCreatePersona: (name: string) => void;
  onSavePersona: (persona: PersonaProfile) => void;
  onDeletePersona: (id: string) => void;
}

const PERSONA_FILES: Array<{
  key: keyof Pick<
    PersonaProfile,
    'identity' | 'audience' | 'style' | 'platforms' | 'preferences' | 'memory'
  >;
  file: string;
  label: string;
  desc: string;
}> = [
  { key: 'identity', file: 'identity.md', label: '身份定位', desc: '行业赛道、核心人设、差异化价值与业务目标' },
  { key: 'audience', file: 'audience.md', label: '受众画像', desc: '目标读者的年龄、痛点、消费决策与阅读场景' },
  { key: 'style', file: 'style.md', label: '语言风格', desc: '口吻、句式节奏、常用表达与明确禁用词' },
  { key: 'platforms', file: 'platforms.md', label: '平台矩阵', desc: '主阵地与分发渠道的内容分工策略' },
  { key: 'preferences', file: 'preferences.md', label: '创作偏好', desc: '篇幅长度、事实核验要求、互动引导习惯' },
  { key: 'memory', file: 'memory.md', label: '复盘记忆', desc: '经真实数据验证有效的爆款规律与踩坑经验' },
];

export function ProfileView({
  personas,
  activePersonaId,
  onSelectPersona,
  onCreatePersona,
  onSavePersona,
  onDeletePersona,
}: ProfileViewProps) {
  const active = personas.find((p) => p.id === activePersonaId) ?? personas[0];
  const [activeTab, setActiveTab] = useState<(typeof PERSONA_FILES)[number]['key']>('identity');
  const [draft, setDraft] = useState<PersonaProfile>(active);
  const [preview, setPreview] = useState(false);
  const [newName, setNewName] = useState('');
  const [savedToast, setSavedToast] = useState(false);

  // Sync draft when switching active persona
  React.useEffect(() => {
    setDraft(active);
  }, [active]);

  const currentFileMeta = PERSONA_FILES.find((f) => f.key === activeTab) ?? PERSONA_FILES[0];

  const handleSave = () => {
    onSavePersona({
      ...draft,
      updatedAt: new Date().toISOString(),
    });
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1800);
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onCreatePersona(newName.trim());
    setNewName('');
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Persona Switcher */}
      <aside className="lg:col-span-4 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Nexus 6 维账号画像记忆
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            通过 6 维结构化画像沉淀品牌定位与受众偏好，当前激活的画像会自动注入「对话创作」「爆款拆解」「技能中心」和「多平台适配」。
          </p>
        </div>

        <form onSubmit={handleCreate} className="flex gap-2">
          <input
            type="text"
            aria-label="新建画像名称"
            placeholder="新建品牌/账号画像名称…"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            className="flex-1 h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-xs"
          />
          <button
            type="submit"
            className="h-9 px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            新建
          </button>
        </form>

        <div className="space-y-1.5">
          {personas.map((p) => (
            <div
              key={p.id}
              className={`flex items-center justify-between gap-2 p-2.5 rounded-lg border transition-colors ${
                p.id === active.id
                  ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                  : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectPersona(p.id)}
                className="flex-1 text-left text-xs font-medium text-slate-900 dark:text-slate-100 truncate"
              >
                {p.name}
              </button>
              {personas.length > 1 && (
                <button
                  type="button"
                  aria-label={`删除画像 ${p.name}`}
                  onClick={() => onDeletePersona(p.id)}
                  className="p-1 text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      </aside>

      {/* Right 6-File Editor */}
      <section className="lg:col-span-8 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            type="text"
            aria-label="当前画像名称"
            value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            className="flex-1 min-w-[200px] h-9 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm font-semibold"
          />
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setPreview((v) => !v)}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {preview ? <Edit3 className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              {preview ? '编辑' : '预览'}
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="h-9 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              {savedToast ? <Check className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
              {savedToast ? '已保存生效' : '保存画像'}
            </button>
          </div>
        </div>

        {/* 6 Dimension Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-3">
          {PERSONA_FILES.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setActiveTab(f.key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                activeTab === f.key
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center justify-between">
          <span>{currentFileMeta.desc}</span>
          <span className="font-mono text-[11px]">{currentFileMeta.file}</span>
        </div>

        {preview ? (
          <div className="markdown-body text-sm text-slate-800 dark:text-slate-200 p-4 rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 min-h-[340px]">
            <ReactMarkdown>{draft[activeTab]}</ReactMarkdown>
          </div>
        ) : (
          <textarea
            aria-label={`编辑 ${currentFileMeta.label}`}
            rows={14}
            value={draft[activeTab]}
            onChange={(e) => setDraft({ ...draft, [activeTab]: e.target.value })}
            className="w-full p-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-sm font-mono leading-relaxed"
          />
        )}
      </section>
    </div>
  );
}
