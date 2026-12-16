'use client';

import React, { useState, useEffect, useRef } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Send,
  Plus,
  Trash2,
  Globe,
  ExternalLink,
  Save,
  Share2,
  Loader2,
  Archive,
  ArchiveRestore,
} from 'lucide-react';
import { EASEL_SKILLS } from '@/lib/catalog';
import type { ChatSession, GroundingSource, PersonaProfile } from '@/lib/types';

interface ChatViewProps {
  sessions: ChatSession[];
  activeSessionId: string;
  onSelectSession: (id: string) => void;
  onNewSession: () => void;
  onDeleteSession: (id: string) => void;
  onArchiveSession: (id: string, archived: boolean) => void;
  onAppendMessages: (
    sessionId: string,
    userText: string,
    assistantText: string,
    sources: GroundingSource[],
    grounded: boolean
  ) => void;
  activePersona: PersonaProfile;
  pendingPrompt?: string;
  onConsumePendingPrompt?: () => void;
  onSaveOutput: (item: {
    title: string;
    platform: string;
    skillKey: string;
    content: string;
    sourceTopic: string;
  }) => void;
  onSendToPublish: (title: string, body: string) => void;
}

const STARTER_PROMPTS = [
  '结合当前账号画像，给我本周 3 个有搜索长尾价值的选题大纲',
  '帮我把一份产品更新日志改写成小红书图文 + 微信公众号深度解读两版',
  '用实时联网搜索查一下最近海外 AI Agent 工具的新动态，并整理可验证的行业情报',
];

export function ChatView({
  sessions,
  activeSessionId,
  onSelectSession,
  onNewSession,
  onDeleteSession,
  onArchiveSession,
  onAppendMessages,
  activePersona,
  pendingPrompt,
  onConsumePendingPrompt,
  onSaveOutput,
  onSendToPublish,
}: ChatViewProps) {
  const [input, setInput] = useState('');
  const [useSearch, setUseSearch] = useState(false);
  const [selectedSkillKey, setSelectedSkillKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [savedMsgIds, setSavedMsgIds] = useState<Set<string>>(new Set());
  const bottomRef = useRef<HTMLDivElement | null>(null);

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) ?? sessions[0];

  useEffect(() => {
    if (pendingPrompt && pendingPrompt.trim()) {
      setInput(pendingPrompt);
      onConsumePendingPrompt?.();
    }
  }, [pendingPrompt, onConsumePendingPrompt]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeSession?.messages.length, loading]);

  const sendMessage = async (textToSend?: string) => {
    const content = (textToSend ?? input).trim();
    if (!content || loading || !activeSession) return;
    setError('');
    setInput('');
    setLoading(true);
    try {
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: content,
          history: activeSession.messages.slice(-8).map((m) => ({
            role: m.role,
            content: m.content,
          })),
          useSearch,
          skillKey: selectedSkillKey || undefined,
          persona: activePersona,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || '生成失败');
      }
      onAppendMessages(
        activeSession.id,
        content,
        data.text || '',
        Array.isArray(data.sources) ? data.sources : [],
        Boolean(data.grounded)
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : '对话请求失败');
      setInput(content);
    } finally {
      setLoading(false);
    }
  };

  const activeSessions = sessions.filter((s) => !s.archived);
  const archivedSessions = sessions.filter((s) => s.archived);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[680px]">
      {/* Session List Sidebar */}
      <aside className="lg:col-span-3 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-col">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            创作会话
          </h2>
          <button
            type="button"
            onClick={onNewSession}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-blue-700 text-white text-xs font-medium hover:bg-blue-800 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            新对话
          </button>
        </div>

        <div className="space-y-1 flex-1 overflow-y-auto">
          {activeSessions.map((s) => (
            <div
              key={s.id}
              className={`group flex items-center justify-between gap-1 px-2.5 py-2 rounded-lg text-xs transition-colors ${
                s.id === activeSession?.id
                  ? 'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 font-medium'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/60'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectSession(s.id)}
                className="flex-1 text-left truncate"
              >
                {s.title}
              </button>
              <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                <button
                  type="button"
                  aria-label={`归档会话 ${s.title}`}
                  onClick={() => onArchiveSession(s.id, true)}
                  className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  <Archive className="w-3 h-3" />
                </button>
                {sessions.length > 1 && (
                  <button
                    type="button"
                    aria-label={`删除会话 ${s.title}`}
                    onClick={() => onDeleteSession(s.id)}
                    className="p-1 text-slate-400 hover:text-red-600"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          ))}

          {archivedSessions.length > 0 && (
            <div className="pt-3 mt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setShowArchived((v) => !v)}
                className="text-[11px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 px-2 py-1"
              >
                {showArchived ? '收起已归档' : `已归档 · ${archivedSessions.length}`}
              </button>
              {showArchived &&
                archivedSessions.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between gap-1 px-2.5 py-1.5 rounded-lg text-xs text-slate-500"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectSession(s.id)}
                      className="flex-1 text-left truncate"
                    >
                      {s.title}
                    </button>
                    <button
                      type="button"
                      aria-label={`恢复会话 ${s.title}`}
                      onClick={() => onArchiveSession(s.id, false)}
                      className="p-1 hover:text-slate-800 dark:hover:text-slate-200"
                    >
                      <ArchiveRestore className="w-3 h-3" />
                    </button>
                  </div>
                ))}
            </div>
          )}
        </div>

        <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
          自动注入画像：<span className="font-medium text-slate-700 dark:text-slate-300">{activePersona.name}</span>
        </div>
      </aside>

      {/* Main Chat Pane */}
      <section className="lg:col-span-9 bg-white dark:bg-[#131924] border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col overflow-hidden">
        {/* Controls Bar */}
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="选择附加专业技能"
              value={selectedSkillKey}
              onChange={(e) => setSelectedSkillKey(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-700 dark:text-slate-200"
            >
              <option value="">通用运营智能体模式</option>
              {EASEL_SKILLS.map((sk) => (
                <option key={sk.key} value={sk.key}>
                  技能：{sk.label}
                </option>
              ))}
            </select>

            <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={useSearch}
                onChange={(e) => setUseSearch(e.target.checked)}
                className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
              />
              <Globe className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" />
              实时联网核验（附引用链接）
            </label>
          </div>
          <span className="text-[11px] text-slate-400">
            所有生成内容强制遵循零幻觉规范，缺口数据将标注待补充
          </span>
        </div>

        {/* Messages Stream */}
        <div className="flex-1 p-5 overflow-y-auto space-y-5 max-h-[520px]">
          {(!activeSession || activeSession.messages.length === 0) && !loading ? (
            <div className="py-10 max-w-xl mx-auto text-center space-y-4">
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Nexus 运营智能体已就绪
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                你可以直接输入热点、粘贴业务资料或选择上方专业技能。回复结果支持一键存入内容库或直接推送至多平台发布中心。
              </p>
              <div className="space-y-2 text-left pt-2">
                {STARTER_PROMPTS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => sendMessage(p)}
                    className="w-full text-left px-3.5 py-2.5 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-600/50 hover:bg-slate-50 dark:hover:bg-slate-800/40 text-xs text-slate-700 dark:text-slate-300 transition-colors"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            activeSession?.messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${
                  msg.role === 'user' ? 'items-end' : 'items-start'
                }`}
              >
                <div
                  className={`max-w-[88%] rounded-xl px-4 py-3 text-sm ${
                    msg.role === 'user'
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                  ) : (
                    <>
                      <div className="markdown-body">
                        <ReactMarkdown>{msg.content}</ReactMarkdown>
                      </div>
                      {msg.sources && msg.sources.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-800">
                          <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                            核验参考来源：
                          </div>
                          <div className="flex flex-wrap gap-x-3 gap-y-1">
                            {msg.sources.map((src, i) => (
                              <a
                                key={src.url}
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] text-blue-700 dark:text-blue-400 hover:underline max-w-xs truncate"
                              >
                                <span className="font-mono">[{i + 1}]</span>
                                <span className="truncate">{src.title}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            ))}
                          </div>
                        </div>
                      )}
                      <div className="mt-3 pt-2.5 border-t border-slate-200/70 dark:border-slate-800/80 flex items-center gap-3 text-xs">
                        <button
                          type="button"
                          onClick={() => {
                            const titleGuess =
                              msg.content.split('\n')[0].replace(/^[#*>\s]+/, '').slice(0, 48) ||
                              activeSession.title;
                            onSaveOutput({
                              title: titleGuess,
                              platform: '全平台',
                              skillKey: selectedSkillKey || 'chat',
                              content: msg.content,
                              sourceTopic: activeSession.title,
                            });
                            setSavedMsgIds((prev) => new Set(prev).add(msg.id));
                          }}
                          className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400"
                        >
                          <Save className="w-3.5 h-3.5" />
                          {savedMsgIds.has(msg.id) ? '已存内容库' : '存入内容库'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const firstLine = msg.content
                              .split('\n')[0]
                              .replace(/^[#*>\s]+/, '')
                              .slice(0, 48);
                            onSendToPublish(firstLine, msg.content);
                          }}
                          className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400"
                        >
                          <Share2 className="w-3.5 h-3.5" />
                          推送至发布中心
                        </button>
                      </div>
                    </>
                  )}
                </div>
              </div>
            ))
          )}

          {loading && (
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
              正在结合账号画像{useSearch ? '与实时搜索来源' : ''}生成运营内容…
            </div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input Composer */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]/60">
          {error && (
            <div
              className="text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/60 rounded-lg px-3 py-2 mb-2.5 leading-relaxed"
              role="alert"
            >
              {error}
            </div>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="flex items-end gap-2.5"
          >
            <textarea
              rows={2}
              aria-label="输入创作指令或运营问题"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
              placeholder="输入选题要求、粘贴素材或提问（Enter 发送，Shift+Enter 换行）"
              className="flex-1 px-3.5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#131924] text-sm text-slate-900 dark:text-slate-100 resize-none focus:outline-none focus:ring-2 focus:ring-blue-600/30 focus:border-blue-600"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="h-10 px-4 rounded-lg bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Send className="w-4 h-4" />
              发送
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
