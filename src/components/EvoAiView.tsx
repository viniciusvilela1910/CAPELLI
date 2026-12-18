import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  ArrowUp,
  Brain,
  Calendar,
  Check,
  Copy,
  DollarSign,
  Download,
  Home,
  Mic,
  MoreVertical,
  Plus,
  RotateCcw,
  Sparkles,
  SquarePen,
  Trash2,
  Users,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { apiFetch, downloadTextFile, getAuthToken } from '../lib/api';
import { formatDateTimeBr } from '../lib/format';
import type { AiMemory, AppView, EvoConversation, EvoMessage } from '../types';

interface EvoAiViewProps {
  salonName?: string;
  onExit: () => void;
  onNavigate: (view: AppView) => void;
}

const SUGGESTED_TOPICS = [
  'Ideias de divulgação no Instagram para atrair clientes para hidratação e corte',
  'Como calcular o preço justo de mechas considerando tempo de cadeira e produtos?',
  'Cuidados pós-progressiva que posso orientar às minhas clientes',
  'Explique de forma simples o que é pH capilar e por que ele importa',
];

function renderInlineBold(text: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

function FormattedReply({ content }: { content: string }) {
  const lines = content.split('\n');
  return (
    <div className="space-y-2.5 text-[15px] leading-[1.65] text-neutral-200">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={i} className="h-1" />;
        }
        if (trimmed.startsWith('### ')) {
          return (
            <h4 key={i} className="text-base font-semibold text-white pt-1">
              {renderInlineBold(trimmed.slice(4))}
            </h4>
          );
        }
        if (trimmed.startsWith('## ')) {
          return (
            <h3 key={i} className="text-lg font-semibold text-white pt-1">
              {renderInlineBold(trimmed.slice(3))}
            </h3>
          );
        }
        if (trimmed.startsWith('- ') || trimmed.startsWith('• ')) {
          return (
            <div key={i} className="flex items-start gap-2.5 pl-1">
              <span className="text-[#C5A059] mt-1.5 text-xs">•</span>
              <p className="flex-1">{renderInlineBold(trimmed.slice(2))}</p>
            </div>
          );
        }
        return <p key={i}>{renderInlineBold(line)}</p>;
      })}
    </div>
  );
}

export function EvoAiView({ salonName = 'CAPELLI', onExit, onNavigate }: EvoAiViewProps) {
  const [conversations, setConversations] = useState<EvoConversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<EvoMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [plusMenuOpen, setPlusMenuOpen] = useState(false);
  const [listening, setListening] = useState(false);
  const [thinkingDepth, setThinkingDepth] = useState<'low' | 'high'>('low');
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [memories, setMemories] = useState<AiMemory[]>([]);
  const [drawerTab, setDrawerTab] = useState<'history' | 'memories'>('history');

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const speechRecSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown }).SpeechRecognition ||
        (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition
    );

  async function loadMemories() {
    try {
      const res = await apiFetch<{ memories: AiMemory[] }>('/api/ai/memories');
      setMemories(res.memories);
    } catch {
      // ignore
    }
  }

  async function deleteMemory(id: string) {
    await apiFetch(`/api/ai/memories/${encodeURIComponent(id)}`, { method: 'DELETE' });
    setMemories((prev) => prev.filter((m) => m.id !== id));
  }

  async function loadConversations() {
    try {
      const res = await apiFetch<{ conversations: EvoConversation[] }>('/api/ai/evo/conversations');
      setConversations(res.conversations);
      if (!activeConvId && res.conversations.length > 0) {
        setActiveConvId(res.conversations[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar conversas.');
    }
  }

  async function loadMessages(convId: string) {
    try {
      const res = await apiFetch<{ messages: EvoMessage[] }>(
        `/api/ai/evo/conversations/${encodeURIComponent(convId)}/messages`
      );
      setMessages(res.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao carregar mensagens.');
    }
  }

  useEffect(() => {
    loadConversations();
    loadMemories();
    return () => {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (activeConvId) {
      loadMessages(activeConvId);
    } else {
      setMessages([]);
    }
  }, [activeConvId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [input]);

  async function startNewConversation() {
    setError(null);
    setMenuOpen(false);
    setPlusMenuOpen(false);
    setDrawerOpen(false);
    try {
      const res = await apiFetch<{ conversation: EvoConversation }>('/api/ai/evo/conversations', {
        method: 'POST',
        body: JSON.stringify({ title: 'Nova conversa' }),
      });
      setConversations((prev) => [res.conversation, ...prev]);
      setActiveConvId(res.conversation.id);
      setMessages([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível criar conversa.');
    }
  }

  async function deleteConversation(id: string) {
    await apiFetch(`/api/ai/evo/conversations/${id}`, { method: 'DELETE' });
    const next = conversations.filter((c) => c.id !== id);
    setConversations(next);
    if (activeConvId === id) {
      setActiveConvId(next[0]?.id ?? null);
    }
    setMenuOpen(false);
  }

  async function sendMessage(textOverride?: string) {
    const content = (textOverride ?? input).trim();
    if (!content || loading) return;
    if (!textOverride) setInput('');
    setPlusMenuOpen(false);
    setError(null);
    setLastFailedPrompt(null);
    setLoading(true);

    const targetConvId = activeConvId || 'new';
    const tempUserId = `temp-user-${Date.now()}`;
    const tempAiId = `temp-ai-${Date.now()}`;
    const nowIso = new Date().toISOString();

    setMessages((prev) => [
      ...prev,
      { id: tempUserId, conversationId: targetConvId, role: 'user', content, createdAt: nowIso },
      { id: tempAiId, conversationId: targetConvId, role: 'assistant', content: '', createdAt: nowIso },
    ]);

    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'CAPELLI-App',
      };
      const token = getAuthToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }

      const res = await fetch(`/api/ai/evo/conversations/${encodeURIComponent(targetConvId)}/stream`, {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({ message: content, thinkingLevel: thinkingDepth }),
      });

      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => '');
        let errMsg = `Erro na comunicação (${res.status}).`;
        try {
          const parsed = JSON.parse(errText) as { error?: string };
          if (parsed?.error) errMsg = parsed.error;
        } catch {
          if (errText) errMsg = errText;
        }
        throw new Error(errMsg);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let sseBuffer = '';
      let completed = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        sseBuffer += decoder.decode(value, { stream: true });

        let newlineIdx = sseBuffer.indexOf('\n');
        while (newlineIdx !== -1) {
          const rawLine = sseBuffer.slice(0, newlineIdx).trim();
          sseBuffer = sseBuffer.slice(newlineIdx + 1);
          newlineIdx = sseBuffer.indexOf('\n');

          if (!rawLine.startsWith('data:')) continue;
          const jsonStr = rawLine.slice(5).trim();
          if (!jsonStr) continue;

          const evt = JSON.parse(jsonStr) as {
            type?: string;
            conversationId?: string;
            text?: string;
            error?: string;
            conversation?: EvoConversation;
            userMessage?: EvoMessage;
            assistantMessage?: EvoMessage;
          };

          if (evt.type === 'start' && evt.conversationId && !activeConvId) {
            setActiveConvId(evt.conversationId);
          } else if (evt.type === 'delta' && evt.text) {
            const deltaText = evt.text;
            setMessages((prev) =>
              prev.map((m) => (m.id === tempAiId ? { ...m, content: m.content + deltaText } : m))
            );
          } else if (evt.type === 'error') {
            throw new Error(evt.error || 'Erro ao gerar resposta da EVO AI.');
          } else if (evt.type === 'done' && evt.conversation && evt.userMessage && evt.assistantMessage) {
            completed = true;
            setActiveConvId(evt.conversation.id);
            setConversations((prev) => {
              const exists = prev.some((c) => c.id === evt.conversation!.id);
              if (!exists) return [evt.conversation!, ...prev];
              return [evt.conversation!, ...prev.filter((c) => c.id !== evt.conversation!.id)];
            });
            setMessages((prev) =>
              prev.map((m) => {
                if (m.id === tempUserId) return evt.userMessage!;
                if (m.id === tempAiId) return evt.assistantMessage!;
                return m;
              })
            );
            loadMemories();
          }
        }
      }

      if (!completed) {
        await loadConversations();
      }
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== tempUserId && m.id !== tempAiId));
      setLastFailedPrompt(content);
      setError(err instanceof Error ? err.message : 'Não foi possível obter resposta da EVO AI.');
    } finally {
      setLoading(false);
    }
  }

  async function copyMessage(id: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // ignore clipboard denial
    }
  }

  function toggleSpeak(id: string, text: string) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (speakingId === id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text.replace(/\*\*/g, ''));
    utterance.lang = 'pt-BR';
    utterance.onend = () => setSpeakingId(null);
    utterance.onerror = () => setSpeakingId(null);
    setSpeakingId(id);
    window.speechSynthesis.speak(utterance);
  }

  function startVoiceInput() {
    if (listening) return;
    const SpeechRecCtor =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;
    if (!SpeechRecCtor) return;

    const rec = new SpeechRecCtor() as {
      lang: string;
      interimResults: boolean;
      onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
    };
    rec.lang = 'pt-BR';
    rec.interimResults = false;
    rec.onresult = (e) => {
      const transcript = e.results?.[0]?.[0]?.transcript;
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#000000] text-white flex flex-col overflow-hidden">
      {/* Top Floating Bar (Screenshot Layout) */}
      <header className="absolute top-0 left-0 right-0 z-30 px-4 pt-3 pb-2 flex items-center justify-between pointer-events-none">
        {/* Left circular menu button */}
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          aria-label="Abrir histórico e menu da EVO AI"
          className="pointer-events-auto w-11 h-11 rounded-full bg-[#1C1C20]/90 hover:bg-[#2A2A30] border border-white/10 backdrop-blur-md flex flex-col items-start justify-center gap-1.5 pl-3 transition-colors cursor-pointer"
        >
          <span className="w-4 h-[2px] rounded-full bg-white block" />
          <span className="w-2.5 h-[2px] rounded-full bg-white block" />
        </button>

        {/* Right circular pill group: New chat + Menu */}
        <div className="pointer-events-auto relative flex items-center rounded-full bg-[#1C1C20]/90 border border-white/10 backdrop-blur-md p-0.5">
          <button
            type="button"
            onClick={startNewConversation}
            aria-label="Nova conversa"
            title="Nova conversa"
            className="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer"
          >
            <SquarePen className="w-4 h-4 text-white" />
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="Mais opções"
            className="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center transition-colors cursor-pointer"
          >
            <MoreVertical className="w-4 h-4 text-white" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-12 w-60 rounded-2xl bg-[#1A1A1F] border border-white/10 shadow-2xl p-1.5 text-sm z-40">
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onExit();
                }}
                className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-white/10 flex items-center gap-2.5 text-[#D6B87A] font-medium cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Voltar ao {salonName}</span>
              </button>
              <button
                type="button"
                onClick={startNewConversation}
                className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-white/10 flex items-center gap-2.5 cursor-pointer"
              >
                <SquarePen className="w-4 h-4 text-neutral-300" />
                <span>Nova conversa</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setThinkingDepth((d) => (d === 'low' ? 'high' : 'low'));
                  setMenuOpen(false);
                }}
                className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-white/10 flex items-center justify-between gap-2 cursor-pointer"
              >
                <span className="flex items-center gap-2.5">
                  <Zap className="w-4 h-4 text-[#C5A059]" />
                  <span>Modo</span>
                </span>
                <span className="text-xs text-neutral-400">
                  {thinkingDepth === 'low' ? 'Instantâneo' : 'Profundo'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  setDrawerOpen(true);
                }}
                className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-white/10 flex items-center gap-2.5 cursor-pointer"
              >
                <Sparkles className="w-4 h-4 text-neutral-300" />
                <span>Ver conversas ({conversations.length})</span>
              </button>
              {activeConvId && (
                <button
                  type="button"
                  onClick={() => deleteConversation(activeConvId)}
                  className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-red-500/15 text-red-400 flex items-center gap-2.5 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>Excluir conversa atual</span>
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Main Scrollable Thread */}
      <div
        className="flex-1 overflow-y-auto px-4 sm:px-6 pt-20 pb-36"
        onClick={() => {
          if (menuOpen) setMenuOpen(false);
          if (plusMenuOpen) setPlusMenuOpen(false);
        }}
      >
        <div className="max-w-2xl lg:max-w-3xl mx-auto space-y-6">
          {messages.length === 0 && (
            <div className="pt-10 pb-6 space-y-8">
              <div className="text-center space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-[#16161B] border border-[#C5A059]/40 flex items-center justify-center mx-auto">
                  <Sparkles className="w-5 h-5 text-[#C5A059]" />
                </div>
                <h2 className="font-display text-3xl sm:text-4xl font-semibold text-white">
                  EVO AI
                </h2>
                <p className="text-sm text-neutral-400 max-w-md mx-auto">
                  Converse sobre cabelos, colorimetria, administração do salão, divulgação ou qualquer
                  assunto do dia a dia.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {SUGGESTED_TOPICS.map((topic) => (
                  <button
                    key={topic}
                    type="button"
                    onClick={() => sendMessage(topic)}
                    className="p-4 rounded-2xl bg-[#141418] border border-white/10 hover:border-[#C5A059]/70 text-left text-xs sm:text-sm text-neutral-200 leading-relaxed transition-colors cursor-pointer"
                  >
                    {topic}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div key={msg.id} className="space-y-2">
              {msg.role === 'user' ? (
                <div className="flex justify-end">
                  <div className="max-w-[85%] rounded-3xl bg-[#222227] text-white px-4 py-3 text-[15px] leading-relaxed whitespace-pre-wrap">
                    {msg.content}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {msg.content ? (
                    <FormattedReply content={msg.content} />
                  ) : (
                    <div className="flex items-center gap-2.5 text-sm text-neutral-400 py-1">
                      <span className="inline-block w-2 h-2 rounded-full bg-[#C5A059] animate-pulse" />
                      <span>EVO AI está respondendo...</span>
                    </div>
                  )}
                  {msg.content && !msg.id.startsWith('temp-ai-') && (
                    <div className="flex items-center gap-1 text-neutral-400">
                      <button
                        type="button"
                        onClick={() => copyMessage(msg.id, msg.content)}
                        aria-label="Copiar resposta"
                        title="Copiar resposta"
                        className="min-h-[36px] min-w-[36px] rounded-full hover:bg-white/10 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                      >
                        {copiedId === msg.id ? (
                          <Check className="w-4 h-4 text-emerald-400" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                      {typeof window !== 'undefined' && 'speechSynthesis' in window && (
                        <button
                          type="button"
                          onClick={() => toggleSpeak(msg.id, msg.content)}
                          aria-label="Ouvir resposta"
                          title={speakingId === msg.id ? 'Parar leitura' : 'Ouvir resposta'}
                          className="min-h-[36px] min-w-[36px] rounded-full hover:bg-white/10 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                        >
                          {speakingId === msg.id ? (
                            <VolumeX className="w-4 h-4 text-[#C5A059]" />
                          ) : (
                            <Volume2 className="w-4 h-4" />
                          )}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          downloadTextFile(
                            `evo-ai-${msg.id.slice(0, 8)}.txt`,
                            msg.content
                          )
                        }
                        aria-label="Baixar resposta"
                        title="Baixar texto"
                        className="min-h-[36px] min-w-[36px] rounded-full hover:bg-white/10 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}

          {error && (
            <div className="p-3.5 rounded-2xl bg-red-950/50 border border-red-800/60 text-xs text-red-200 flex items-center justify-between gap-3">
              <span>{error}</span>
              {lastFailedPrompt && (
                <button
                  type="button"
                  onClick={() => sendMessage(lastFailedPrompt)}
                  className="shrink-0 px-3 py-1.5 rounded-lg bg-red-900/60 hover:bg-red-800/80 text-white font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Tentar novamente</span>
                </button>
              )}
            </div>
          )}
          <div ref={bottomRef} />
        </div>
      </div>

      {/* Floating Bottom Input Pill (Screenshot Layout) */}
      <div className="shrink-0 px-3 sm:px-6 pb-4 pt-2 bg-gradient-to-t from-black via-black/95 to-transparent">
        <div className="max-w-2xl lg:max-w-3xl mx-auto relative">
          {plusMenuOpen && (
            <div className="absolute left-0 bottom-16 w-64 rounded-2xl bg-[#1A1A1F] border border-white/10 shadow-2xl p-1.5 text-sm z-40">
              <button
                type="button"
                onClick={startNewConversation}
                className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-white/10 flex items-center gap-2.5 cursor-pointer"
              >
                <SquarePen className="w-4 h-4 text-[#C5A059]" />
                <span>Nova conversa</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlusMenuOpen(false);
                  onExit();
                }}
                className="w-full text-left px-3 py-2.5 rounded-xl hover:bg-white/10 flex items-center gap-2.5 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4 text-neutral-300" />
                <span>Voltar ao {salonName}</span>
              </button>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage();
            }}
            className="rounded-[28px] bg-[#1C1C20] border border-white/10 px-2 py-1.5 flex items-end gap-1.5 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => setPlusMenuOpen((v) => !v)}
              aria-label="Ações rápidas"
              className="w-10 h-10 rounded-full hover:bg-white/10 text-neutral-300 hover:text-white flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <Plus className="w-5 h-5" />
            </button>

            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
              placeholder="Perguntar à EVO AI..."
              className="flex-1 bg-transparent text-[15px] text-white placeholder:text-neutral-400 py-2.5 px-1.5 resize-none focus:outline-none max-h-36 leading-snug"
            />

            {speechRecSupported && !input.trim() && (
              <button
                type="button"
                onClick={startVoiceInput}
                aria-label="Falar pergunta"
                title="Ditar mensagem"
                className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                  listening
                    ? 'bg-[#C5A059] text-black'
                    : 'hover:bg-white/10 text-neutral-300 hover:text-white'
                }`}
              >
                <Mic className="w-5 h-5" />
              </button>
            )}

            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Enviar mensagem"
              className="w-10 h-10 rounded-full bg-white text-black hover:bg-[#D6B87A] disabled:bg-neutral-700 disabled:text-neutral-400 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            >
              <ArrowUp className="w-5 h-5" />
            </button>
          </form>
        </div>
      </div>

      {/* Left Slide-Over Drawer: History + Return to CAPELLI */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative w-80 max-w-[86vw] h-full bg-[#0E0E11] border-r border-white/10 flex flex-col p-4 z-10">
            <div className="flex items-center justify-between pb-3 border-b border-white/10">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[#C5A059]" />
                <span className="font-display text-xl font-semibold text-white">EVO AI</span>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Fechar histórico"
                className="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5 text-neutral-300" />
              </button>
            </div>

            <div className="py-3 space-y-2 border-b border-white/10">
              <button
                type="button"
                onClick={startNewConversation}
                className="w-full min-h-[44px] px-4 rounded-xl bg-white text-black text-sm font-medium flex items-center justify-center gap-2 cursor-pointer"
              >
                <SquarePen className="w-4 h-4" />
                <span>Nova conversa</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  onExit();
                }}
                className="w-full min-h-[42px] px-3 rounded-xl bg-[#1A1A1F] border border-[#C5A059]/40 text-[#D6B87A] text-sm font-medium flex items-center gap-2.5 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Voltar ao {salonName}</span>
              </button>

              <div className="grid grid-cols-4 gap-1.5 pt-1">
                {(
                  [
                    ['dashboard', 'Início', Home],
                    ['clients', 'Clientes', Users],
                    ['agenda', 'Agenda', Calendar],
                    ['financial', 'Caixa', DollarSign],
                  ] as const
                ).map(([viewId, label, Icon]) => (
                  <button
                    key={viewId}
                    type="button"
                    onClick={() => {
                      setDrawerOpen(false);
                      onNavigate(viewId);
                    }}
                    className="py-2 px-1 rounded-xl bg-[#16161B] hover:bg-[#222228] text-[11px] text-neutral-300 flex flex-col items-center gap-1 cursor-pointer"
                  >
                    <Icon className="w-3.5 h-3.5 text-[#C5A059]" />
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-1.5 mt-4 mb-2 bg-[#16161B] p-1 rounded-xl">
              <button
                type="button"
                onClick={() => setDrawerTab('history')}
                className={`py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                  drawerTab === 'history' ? 'bg-[#26262F] text-white' : 'text-neutral-400 hover:text-white'
                }`}
              >
                Conversas ({conversations.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setDrawerTab('memories');
                  loadMemories();
                }}
                className={`py-1.5 rounded-lg text-xs font-medium flex items-center justify-center gap-1 transition-colors cursor-pointer ${
                  drawerTab === 'memories' ? 'bg-[#26262F] text-[#D6B87A]' : 'text-neutral-400 hover:text-white'
                }`}
              >
                <Brain className="w-3.5 h-3.5" />
                <span>Memória ({memories.length})</span>
              </button>
            </div>

            {drawerTab === 'history' ? (
              <div className="flex-1 overflow-y-auto space-y-1">
                {conversations.length === 0 ? (
                  <p className="text-xs text-neutral-500 px-1 py-4">
                    Suas conversas aparecerão aqui automaticamente.
                  </p>
                ) : (
                  conversations.map((conv) => {
                    const active = conv.id === activeConvId;
                    return (
                      <div
                        key={conv.id}
                        className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl transition-colors ${
                          active ? 'bg-[#1E1E24] text-white' : 'text-neutral-300 hover:bg-white/5'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveConvId(conv.id);
                            setDrawerOpen(false);
                          }}
                          className="flex-1 text-left min-w-0 cursor-pointer"
                        >
                          <p className="text-xs font-medium truncate">{conv.title}</p>
                          <p className="text-[11px] text-neutral-500 font-mono-tabular">
                            {formatDateTimeBr(conv.updatedAt)}
                          </p>
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteConversation(conv.id)}
                          aria-label="Excluir conversa"
                          className="p-1.5 text-neutral-500 hover:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto space-y-2">
                <p className="text-[11px] text-neutral-400 px-1 pb-1">
                  Fatos guardados pela IA para lembrar em qualquer conversa futura, mesmo após meses ou anos.
                </p>
                {memories.length === 0 ? (
                  <p className="text-xs text-neutral-500 px-1 py-4">
                    Nenhuma memória salva ainda. Diga informações importantes (ex.: o nome do seu salão) e a EVO AI guardará automaticamente.
                  </p>
                ) : (
                  memories.map((m) => (
                    <div
                      key={m.id}
                      className="p-3 rounded-xl bg-[#16161B] border border-white/5 flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <p className="text-xs text-neutral-100 leading-relaxed">{m.factText}</p>
                        <p className="text-[10px] text-neutral-500 mt-1 font-mono-tabular">
                          {formatDateTimeBr(m.updatedAt)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteMemory(m.id)}
                        aria-label="Remover memória"
                        className="p-1 text-neutral-500 hover:text-red-400 shrink-0 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
