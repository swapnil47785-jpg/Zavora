import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Loader2, RotateCcw, Send, ShieldCheck, ShieldAlert } from 'lucide-react';
import type { AiHelpSessionDetail, PublicBootstrap } from '../../shared/types.js';
import { apiUrl, parseJsonSafe } from '../lib/api.js';

interface HelpCenterAiChatProps {
  config: PublicBootstrap['config'];
}

function getStoredSessionId(): string {
  try {
    return localStorage.getItem('zavora_session_id') || '';
  } catch {
    return '';
  }
}

const AI_AVATAR_STORAGE_KEY = 'zavora_ai_avatar';

export function loadCachedAiAvatar(): string {
  if (typeof window !== 'undefined') {
    const serverAvatar = (window as unknown as { __ZAVORA_INITIAL_AI_AVATAR__?: unknown })
      .__ZAVORA_INITIAL_AI_AVATAR__;
    if (typeof serverAvatar === 'string') {
      saveCachedAiAvatar(serverAvatar);
      return serverAvatar;
    }
  }
  try {
    return localStorage.getItem(AI_AVATAR_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export function saveCachedAiAvatar(avatar: string): void {
  try {
    if (avatar) {
      localStorage.setItem(AI_AVATAR_STORAGE_KEY, avatar);
    } else {
      localStorage.removeItem(AI_AVATAR_STORAGE_KEY);
    }
    if (typeof window !== 'undefined') {
      (window as unknown as { __ZAVORA_INITIAL_AI_AVATAR__?: string }).__ZAVORA_INITIAL_AI_AVATAR__ = avatar;
    }
  } catch {
    // ignore storage quota errors
  }
}

export function AiAvatar({
  src,
  name,
  size = 40,
}: {
  src?: string;
  name: string;
  size?: number;
}) {
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    setBroken(false);
  }, [src]);

  if (src && !broken) {
    return (
      <img
        src={src}
        alt={name}
        width={size}
        height={size}
        loading="eager"
        decoding="sync"
        fetchPriority="high"
        onError={() => setBroken(true)}
        style={{ width: size, height: size }}
        className="rounded-full object-cover shrink-0 border border-[#DEE5E7] dark:border-[#22303B] bg-white dark:bg-[#121A21]"
      />
    );
  }

  return (
    <div
      style={{ width: size, height: size }}
      className="rounded-full bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] inline-flex items-center justify-center shrink-0 border border-[var(--zavora-accent)]/20"
    >
      <Bot style={{ width: Math.round(size * 0.52), height: Math.round(size * 0.52) }} />
    </div>
  );
}

export function HelpCenterAiChat({ config }: HelpCenterAiChatProps) {
  const [open, setOpen] = useState(true);
  const [session, setSession] = useState<AiHelpSessionDetail | null>(null);
  const [assistantName, setAssistantName] = useState(config.aiAssistantName || 'ZAVORA Assistant');
  const [assistantAvatar, setAssistantAvatar] = useState(() => config.aiAssistantAvatar || loadCachedAiAvatar());
  const [greeting, setGreeting] = useState(
    config.aiAssistantGreeting ||
      'Hello! Ask me anything about chatting, safety, or subscriptions — and if you need admin action, I can forward your request for admin approval.'
  );
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const [escalating, setEscalating] = useState(false);
  const [geminiConfigured, setGeminiConfigured] = useState(true);

  const listEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setAssistantName(config.aiAssistantName || 'ZAVORA Assistant');
    if (typeof config.aiAssistantAvatar === 'string') {
      setAssistantAvatar(config.aiAssistantAvatar);
      saveCachedAiAvatar(config.aiAssistantAvatar);
    }
    if (config.aiAssistantGreeting) setGreeting(config.aiAssistantGreeting);
  }, [config.aiAssistantName, config.aiAssistantAvatar, config.aiAssistantGreeting]);

  const loadSession = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const sid = getStoredSessionId();
      const res = await fetch(
        apiUrl(`/api/public/ai-help${sid ? `?sessionId=${encodeURIComponent(sid)}` : ''}`),
        { credentials: 'include' }
      );
      const { data } = await parseJsonSafe<{
        enabled?: boolean;
        assistantName?: string;
        assistantAvatar?: string;
        greeting?: string;
        geminiConfigured?: boolean;
        session?: AiHelpSessionDetail | null;
      }>(res);
      if (data) {
        if (data.assistantName) setAssistantName(data.assistantName);
        if (typeof data.assistantAvatar === 'string') {
          setAssistantAvatar(data.assistantAvatar);
          saveCachedAiAvatar(data.assistantAvatar);
        }
        if (data.greeting) setGreeting(data.greeting);
        if (typeof data.geminiConfigured === 'boolean') setGeminiConfigured(data.geminiConfigured);
        if (data.session) setSession(data.session);
      }
    } catch {
      if (!silent) setError('Could not load Help Center assistant right now.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (config.aiHelpEnabled) {
      loadSession(false);
    }
  }, [config.aiHelpEnabled, loadSession]);

  // Poll gently while waiting for admin approval/reply
  useEffect(() => {
    if (!open || !session || session.status !== 'needs_permission') return;
    const id = window.setInterval(() => {
      loadSession(true);
    }, 8000);
    return () => window.clearInterval(id);
  }, [open, session, loadSession]);

  useEffect(() => {
    if (open) {
      listEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [session?.messages.length, sending, open]);

  if (!config.aiHelpEnabled) return null;

  const handleSend = async () => {
    const text = draft.trim();
    if (!text || sending) return;
    const optimisticId = `tmp_${Date.now()}`;
    const optimisticMsg = {
      id: optimisticId,
      chatId: session?.id || '',
      role: 'user' as const,
      body: text,
      createdAt: new Date().toISOString(),
    };
    setSession((prev) =>
      prev
        ? { ...prev, messages: [...prev.messages, optimisticMsg] }
        : {
            id: '',
            sessionId: getStoredSessionId(),
            sessionShort: '',
            deviceShort: '',
            countryName: '',
            status: 'active',
            needsPermission: false,
            permissionRequest: '',
            adminDecision: null,
            adminNote: '',
            messageCount: 1,
            lastMessage: text,
            createdAt: optimisticMsg.createdAt,
            updatedAt: optimisticMsg.createdAt,
            messages: [optimisticMsg],
          }
    );
    setSending(true);
    setError('');
    setDraft('');
    try {
      const res = await fetch(apiUrl('/api/public/ai-help/message'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          chatId: session?.id || '',
          sessionId: getStoredSessionId(),
          message: text,
        }),
      });
      const { data } = await parseJsonSafe<{
        session?: AiHelpSessionDetail;
        error?: string;
      }>(res);
      if (data?.session) setSession(data.session);
      if (!res.ok) {
        setError(data?.error || `Could not get a reply (HTTP ${res.status}).`);
      }
    } catch {
      setError('Network error. Please try again.');
    } finally {
      setSending(false);
    }
  };

  const handleNewChat = async () => {
    setError('');
    try {
      const res = await fetch(apiUrl('/api/public/ai-help/new'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ sessionId: getStoredSessionId() }),
      });
      const { data } = await parseJsonSafe<{ session?: AiHelpSessionDetail }>(res);
      if (data?.session) setSession(data.session);
    } catch {
      setError('Could not start a new help chat.');
    }
  };

  const handleRequestPermission = async () => {
    if (!session || escalating) return;
    setEscalating(true);
    setError('');
    try {
      const res = await fetch(apiUrl('/api/public/ai-help/request-permission'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ chatId: session.id }),
      });
      const { data } = await parseJsonSafe<{ session?: AiHelpSessionDetail; error?: string }>(res);
      if (data?.session) setSession(data.session);
      if (!res.ok) setError(data?.error || 'Could not notify administrator.');
    } catch {
      setError('Network error.');
    } finally {
      setEscalating(false);
    }
  };

  return (
    <section className="mt-8 rounded-2xl border border-[#DEE5E7] dark:border-[#22303B] bg-[#F8FAFA] dark:bg-[#0D1419] overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3.5 bg-white dark:bg-[#121A21] border-b border-[#DEE5E7] dark:border-[#22303B] flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex items-center gap-3 min-w-0 text-left"
        >
          <AiAvatar src={assistantAvatar} name={assistantName} size={42} />
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold text-[#0D1B21] dark:text-[#EDF3F5] truncate">
              {assistantName}
            </h2>
            <p className="text-xs text-[#53646B] dark:text-[#8B9FA9] flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-[var(--zavora-accent)] shrink-0" />
              <span>AI Help Center · Admin connected</span>
            </p>
          </div>
        </button>

        <div className="flex items-center gap-1.5 shrink-0">
          {open && (
            <button
              type="button"
              onClick={handleNewChat}
              title="Start new help chat"
              aria-label="Start new help chat"
              className="w-9 h-9 rounded-full hover:bg-[#EDF1F2] dark:hover:bg-[#18222B] text-[#53646B] dark:text-[#8B9FA9] inline-flex items-center justify-center"
            >
              <RotateCcw className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="h-8 px-3 rounded-full border border-[#DEE5E7] dark:border-[#22303B] text-xs font-medium text-[#0D1B21] dark:text-[#EDF3F5] hover:bg-[#EDF1F2] dark:hover:bg-[#18222B]"
          >
            {open ? 'Hide' : 'Chat'}
          </button>
        </div>
      </div>

      {open && (
        <div className="flex flex-col">
          {/* Messages */}
          <div className="max-h-[340px] min-h-[200px] overflow-y-auto overscroll-contain p-4 space-y-3">
            {/* Greeting bubble */}
            <div className="flex items-start gap-2.5">
              <AiAvatar src={assistantAvatar} name={assistantName} size={28} />
              <div className="max-w-[85%] rounded-2xl rounded-tl-sm bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] px-3.5 py-2.5 text-sm leading-relaxed text-[#0D1B21] dark:text-[#EDF3F5]">
                <p className="text-[11px] font-semibold text-[var(--zavora-accent)] mb-0.5">
                  {assistantName}
                </p>
                <p className="whitespace-pre-wrap break-words">{greeting}</p>
              </div>
            </div>

            {!geminiConfigured && (
              <div className="px-3.5 py-2 rounded-xl bg-[#FFFBEB] dark:bg-[#2C220D] border border-[#F59E0B]/30 text-xs text-[#92400E] dark:text-[#FCD34D]">
                AI reply service is not connected yet on the server. Any message you send is saved for the administrator.
              </div>
            )}

            {loading && (
              <div className="flex items-center gap-2 text-xs text-[#53646B] dark:text-[#8B9FA9] pl-9">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                Loading conversation...
              </div>
            )}

            {session?.messages.map((m) => {
              const isUser = m.role === 'user';
              const isAdmin = m.role === 'admin';
              if (isUser) {
                return (
                  <div key={m.id} className="flex justify-end animate-zavora-pop">
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-[var(--zavora-accent)] text-white px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words">
                      {m.body}
                    </div>
                  </div>
                );
              }
              return (
                <div key={m.id} className="flex items-start gap-2.5 animate-zavora-pop">
                  {isAdmin ? (
                    <div className="w-7 h-7 rounded-full bg-[#0D1B21] dark:bg-[#EDF3F5] text-white dark:text-[#0D1B21] inline-flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-4 h-4" />
                    </div>
                  ) : (
                    <AiAvatar src={assistantAvatar} name={assistantName} size={28} />
                  )}
                  <div
                    className={`max-w-[85%] rounded-2xl rounded-tl-sm px-3.5 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words ${
                      isAdmin
                        ? 'bg-[var(--zavora-accent-soft)] border border-[var(--zavora-accent)]/30 text-[#0D1B21] dark:text-[#EDF3F5]'
                        : 'bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] text-[#0D1B21] dark:text-[#EDF3F5]'
                    }`}
                  >
                    <p
                      className={`text-[11px] font-semibold mb-0.5 ${
                        isAdmin ? 'text-[#0D1B21] dark:text-[#EDF3F5]' : 'text-[var(--zavora-accent)]'
                      }`}
                    >
                      {isAdmin ? 'Administrator Reply' : assistantName}
                    </p>
                    <p>{m.body}</p>
                  </div>
                </div>
              );
            })}

            {sending && (
              <div className="flex items-start gap-2.5">
                <AiAvatar src={assistantAvatar} name={assistantName} size={28} />
                <div className="rounded-2xl rounded-tl-sm bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] px-3.5 py-2.5 text-xs text-[#53646B] dark:text-[#8B9FA9] flex items-center gap-2">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--zavora-accent)]" />
                  <span>{assistantName} is replying...</span>
                </div>
              </div>
            )}

            <div ref={listEndRef} />
          </div>

          {/* Status & Permission Bar */}
          {session?.status === 'needs_permission' && (
            <div className="mx-3 mb-2 px-3 py-2 rounded-xl bg-[var(--zavora-accent-soft)] border border-[var(--zavora-accent)]/25 text-xs text-[#0D1B21] dark:text-[#EDF3F5] flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[var(--zavora-accent)] shrink-0" />
              <span>Sent to the administrator for permission &amp; review. Replies appear right here.</span>
            </div>
          )}

          {error && (
            <div className="mx-3 mb-2 px-3 py-2 rounded-xl bg-[#FEF2F2] dark:bg-[#2C1618] border border-[#F5C2C0] dark:border-[#5D292C] text-xs text-[#C4322B] dark:text-[#F0716A]">
              {error}
            </div>
          )}

          {/* Composer */}
          <div className="p-3 bg-white dark:bg-[#121A21] border-t border-[#DEE5E7] dark:border-[#22303B] space-y-2">
            <div className="w-full min-w-0 flex items-center gap-2">
              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value.slice(0, 1500))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                placeholder={`Ask ${assistantName} for help...`}
                className="flex-1 min-w-0 w-full h-11 px-4 rounded-full bg-[#F3F6F6] dark:bg-[#0A0F13] border border-[#DEE5E7] dark:border-[#22303B] text-sm text-[#0D1B21] dark:text-[#EDF3F5] placeholder:text-[#7A8C94] focus:outline-none focus:border-[var(--zavora-accent)]"
              />
              <button
                type="button"
                disabled={sending || !draft.trim()}
                onClick={handleSend}
                aria-label="Send help message"
                className="w-11 h-11 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-45 text-white inline-flex items-center justify-center shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </div>
            {session && session.messages.length > 0 && session.status !== 'needs_permission' && (
              <div className="flex justify-end">
                <button
                  type="button"
                  disabled={escalating}
                  onClick={handleRequestPermission}
                  className="text-[11px] font-medium text-[var(--zavora-accent)] hover:underline inline-flex items-center gap-1 disabled:opacity-50"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {escalating ? 'Sending to admin...' : 'Send to Admin for Permission'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
