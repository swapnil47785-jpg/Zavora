import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Headphones,
  Loader2,
  Lock,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Send,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { SiteConfig } from '../../shared/types.js';
import { playBase64Audio, speakSweetFemaleFallback, stopActiveVoice } from '../lib/voice.js';
import { AdminProfileCard } from './AdminProfileCard.js';

interface AdminPrivateAiTabProps {
  config: SiteConfig | null;
  authFetch: (path: string, init?: RequestInit) => Promise<Response>;
  onConfigUpdated: (next: SiteConfig) => void;
  showToast: (kind: 'ok' | 'err', text: string) => void;
}

interface PrivateAiMessage {
  id: string;
  role: 'admin' | 'assistant';
  kind: 'chat' | 'daily_report';
  body: string;
  actions: Array<{ type: string; summary: string }>;
  createdAt: string;
  audioBase64?: string;
  mimeType?: string;
}

interface DailySnapshot {
  generatedAt: string;
  visitors24h: number;
  totalUniqueVisitors: number;
  totalVisits: number;
  conversations24h: number;
  messages24h: number;
  blocked24h: number;
  reports24h: number;
  openReports: number;
  pendingAppeals: number;
  openTickets: number;
  activeBans: number;
  flaggedUsersCount: number;
  pendingSubscriptions: number;
  pendingAiHelp: number;
}

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev?: { error?: string }) => void) | null;
  onend: (() => void) | null;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecLike;
    webkitSpeechRecognition?: new () => SpeechRecLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function AdminPrivateAiTab({
  config,
  authFetch,
  onConfigUpdated,
  showToast,
}: AdminPrivateAiTabProps) {
  const [messages, setMessages] = useState<PrivateAiMessage[]>([]);
  const [snapshot, setSnapshot] = useState<DailySnapshot | null>(null);
  const [live, setLive] = useState<{ onlineCount: number; activeConversations: number; waitingCount: number }>({
    onlineCount: 0,
    activeConversations: 0,
    waitingCount: 0,
  });
  const [loading, setLoading] = useState(true);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  // Live two-way voice call state
  const [callActive, setCallActive] = useState(false);
  const [callMuted, setCallMuted] = useState(false);
  const [callStatus, setCallStatus] = useState<'idle' | 'listening' | 'thinking' | 'speaking'>('idle');
  const [micLang, setMicLang] = useState<'bn-BD' | 'en-US'>('bn-BD');
  const [voiceReplyOn, setVoiceReplyOn] = useState(true);

  const callActiveRef = useRef(false);
  const callMutedRef = useRef(false);
  const busyRef = useRef(false);
  const recRef = useRef<SpeechRecLike | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  callActiveRef.current = callActive;
  callMutedRef.current = callMuted;
  busyRef.current = busy;

  const loadHistory = useCallback(async () => {
    try {
      const res = await authFetch('/api/admin/private-ai/messages');
      if (!res.ok) return;
      const data = await res.json();
      setMessages(Array.isArray(data.messages) ? data.messages : []);
      if (data.snapshot) setSnapshot(data.snapshot);
      if (data.live) setLive(data.live);
    } catch {
      // ignore initial error
    } finally {
      setLoading(false);
    }
  }, [authFetch]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, busy, reportBusy]);

  const stopListening = useCallback(() => {
    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    try {
      recRef.current?.stop();
    } catch {
      // ignore
    }
    recRef.current = null;
  }, []);

  const endLiveCall = useCallback(() => {
    callActiveRef.current = false;
    setCallActive(false);
    setCallStatus('idle');
    stopListening();
    stopActiveVoice();
  }, [stopListening]);

  useEffect(() => {
    return () => {
      callActiveRef.current = false;
      stopListening();
      stopActiveVoice();
    };
  }, [stopListening]);

  const startListeningTurnRef = useRef<() => void>(() => {});

  const speakAndResumeCall = useCallback(
    (text: string, audioBase64?: string, mimeType?: string) => {
      if (!voiceReplyOn && !callActiveRef.current) return;
      setCallStatus('speaking');
      const onFinish = () => {
        if (callActiveRef.current && !callMutedRef.current) {
          setCallStatus('listening');
          restartTimerRef.current = window.setTimeout(() => {
            if (callActiveRef.current && !callMutedRef.current && !busyRef.current) {
              startListeningTurnRef.current();
            }
          }, 350);
        } else {
          setCallStatus('idle');
        }
      };

      if (audioBase64) {
        const started = playBase64Audio(audioBase64, mimeType || 'audio/wav', onFinish);
        if (!started) {
          speakSweetFemaleFallback(text, { tone: 'sweet', onEnd: onFinish });
        }
      } else {
        speakSweetFemaleFallback(text, { tone: 'sweet', onEnd: onFinish });
      }
    },
    [voiceReplyOn]
  );

  const fetchAndSpeakAsync = useCallback(
    (msgId: string, text: string, languageHint?: 'bn' | 'en') => {
      const clean = text.trim();
      if (!clean) return;
      setCallStatus('speaking');
      const hasBn = /[\u0980-\u09FF]/.test(clean);
      const lang: 'bn' | 'en' = languageHint || (hasBn ? 'bn' : 'en');
      void authFetch('/api/admin/ai/tts', {
        method: 'POST',
        body: JSON.stringify({ text: clean.slice(0, 1200), language: lang, tone: 'sweet' }),
      })
        .then(async (ttsRes) => {
          if (!ttsRes.ok) throw new Error('tts_failed');
          const audio = (await ttsRes.json()) as { audioBase64?: string; mimeType?: string };
          if (!audio.audioBase64) throw new Error('tts_empty');
          setMessages((prev) =>
            prev.map((m) =>
              m.id === msgId
                ? { ...m, audioBase64: audio.audioBase64, mimeType: audio.mimeType || 'audio/wav' }
                : m
            )
          );
          if (voiceReplyOn || callActiveRef.current) {
            speakAndResumeCall(clean, audio.audioBase64, audio.mimeType || 'audio/wav');
          }
        })
        .catch(() => {
          if (voiceReplyOn || callActiveRef.current) {
            speakAndResumeCall(clean);
          }
        });
    },
    [authFetch, speakAndResumeCall, voiceReplyOn]
  );

  const sendMessage = useCallback(
    async (rawText: string, fromCall = false) => {
      const text = rawText.trim();
      if (!text || busyRef.current) return;
      setInput('');
      setBusy(true);
      busyRef.current = true;
      if (fromCall) stopListening();
      setCallStatus('thinking');

      try {
        const res = await authFetch('/api/admin/private-ai/message', {
          method: 'POST',
          body: JSON.stringify({
            message: text,
            speak: voiceReplyOn || fromCall,
            deferVoice: true,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (data.userMessage) {
            setMessages((prev) => [...prev, data.userMessage]);
          }
          showToast('err', data.error || 'Unable to reach Private Admin AI.');
          if (callActiveRef.current && !callMutedRef.current) {
            setCallStatus('listening');
            restartTimerRef.current = window.setTimeout(() => startListeningTurnRef.current(), 800);
          } else {
            setCallStatus('idle');
          }
          return;
        }

        if (data.config) onConfigUpdated(data.config);
        if (data.snapshot) setSnapshot(data.snapshot);
        if (data.live) setLive(data.live);

        const nextItems: PrivateAiMessage[] = [];
        if (data.userMessage) nextItems.push(data.userMessage);
        if (data.assistantMessage) {
          nextItems.push({
            ...data.assistantMessage,
            audioBase64: data.audioBase64 || '',
            mimeType: data.mimeType || 'audio/wav',
          });
        }
        setMessages((prev) => [...prev, ...nextItems]);

        const replyText = String(data.assistantMessage?.body || '');
        const replyId = String(data.assistantMessage?.id || '');
        if (replyText && (voiceReplyOn || fromCall)) {
          if (data.audioBase64) {
            speakAndResumeCall(replyText, data.audioBase64, data.mimeType);
          } else {
            fetchAndSpeakAsync(replyId, replyText);
          }
        } else if (callActiveRef.current && !callMutedRef.current) {
          setCallStatus('listening');
          restartTimerRef.current = window.setTimeout(() => startListeningTurnRef.current(), 500);
        } else {
          setCallStatus('idle');
        }
      } catch {
        showToast('err', 'Network error talking to Private Admin AI.');
        setCallStatus('idle');
      } finally {
        setBusy(false);
        busyRef.current = false;
      }
    },
    [authFetch, fetchAndSpeakAsync, onConfigUpdated, showToast, speakAndResumeCall, stopListening, voiceReplyOn]
  );

  startListeningTurnRef.current = () => {
    if (!callActiveRef.current || callMutedRef.current || busyRef.current) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      showToast('err', 'Live mic is not supported in this browser. You can still type below.');
      endLiveCall();
      return;
    }
    try {
      recRef.current?.stop();
    } catch {
      // ignore
    }
    const rec = new Ctor();
    rec.lang = micLang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    let gotResult = false;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript || '';
      if (transcript.trim()) {
        gotResult = true;
        void sendMessage(transcript.trim(), true);
      }
    };
    rec.onerror = () => {
      if (!callActiveRef.current || callMutedRef.current) return;
      restartTimerRef.current = window.setTimeout(() => {
        if (callActiveRef.current && !callMutedRef.current && !busyRef.current) {
          startListeningTurnRef.current();
        }
      }, 900);
    };
    rec.onend = () => {
      if (!gotResult && callActiveRef.current && !callMutedRef.current && !busyRef.current) {
        restartTimerRef.current = window.setTimeout(() => {
          if (callActiveRef.current && !callMutedRef.current && !busyRef.current) {
            startListeningTurnRef.current();
          }
        }, 550);
      }
    };
    recRef.current = rec;
    setCallStatus('listening');
    try {
      rec.start();
    } catch {
      // ignore rapid restart errors
    }
  };

  const toggleLiveCall = () => {
    if (callActive) {
      endLiveCall();
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      showToast('err', 'Live voice call requires Chrome/Edge microphone support.');
      return;
    }
    stopActiveVoice();
    callActiveRef.current = true;
    callMutedRef.current = false;
    setCallMuted(false);
    setCallActive(true);
    setCallStatus('listening');
    startListeningTurnRef.current();
  };

  const handleDailyReport = async () => {
    if (reportBusy) return;
    stopListening();
    stopActiveVoice();
    setReportBusy(true);
    setCallStatus('thinking');
    try {
      const res = await authFetch('/api/admin/private-ai/daily-report', {
        method: 'POST',
        body: JSON.stringify({ speak: true, deferVoice: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('err', data.error || 'Could not generate daily report.');
        setCallStatus('idle');
        return;
      }
      if (data.snapshot) setSnapshot(data.snapshot);
      if (data.live) setLive(data.live);
      if (data.message) {
        const msg: PrivateAiMessage = {
          ...data.message,
          audioBase64: data.audioBase64 || '',
          mimeType: data.mimeType || 'audio/wav',
        };
        setMessages((prev) => [...prev, msg]);
        if (msg.audioBase64) {
          speakAndResumeCall(msg.body, msg.audioBase64, msg.mimeType);
        } else {
          fetchAndSpeakAsync(msg.id, msg.body, 'bn');
        }
      }
      showToast('ok', 'Daily voice report delivered.');
    } catch {
      showToast('err', 'Network error generating daily report.');
      setCallStatus('idle');
    } finally {
      setReportBusy(false);
    }
  };

  const handleClearHistory = async () => {
    try {
      const res = await authFetch('/api/admin/private-ai/messages', { method: 'DELETE' });
      if (!res.ok) {
        showToast('err', 'Could not clear private chat.');
        return;
      }
      setMessages([]);
      setConfirmClear(false);
      showToast('ok', 'Private Admin AI chat cleared.');
    } catch {
      showToast('err', 'Network error.');
    }
  };

  const statusLabel =
    callStatus === 'listening'
      ? 'Listening to you live...'
      : callStatus === 'thinking'
        ? 'Checking website & thinking...'
        : callStatus === 'speaking'
          ? 'Speaking in sweet voice...'
          : callActive && callMuted
            ? 'Mic muted'
            : 'Ready for live voice call';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold uppercase tracking-wider mb-1.5">
            <Lock className="w-3 h-3" />
            Private to Admin Only • Separate from User AI Help
          </div>
          <h1 className="font-display text-xl font-semibold flex items-center gap-2">
            <Headphones className="w-5 h-5 text-[var(--zavora-accent)]" />
            Private Admin AI — Live Voice &amp; Daily Report
          </h1>
          <p className="text-xs text-[#556070] dark:text-[#8FA0B2] mt-0.5">
            Talk directly by live voice, control the entire website hands-free, and hear your daily real-data website health report. Completely separate from user chats.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={reportBusy}
            onClick={() => void handleDailyReport()}
            className="h-9 px-4 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            {reportBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ClipboardList className="w-3.5 h-3.5" />}
            Hear Daily Report
          </button>
          {!confirmClear ? (
            <button
              type="button"
              disabled={messages.length === 0}
              onClick={() => setConfirmClear(true)}
              className="h-9 px-3.5 rounded-full border border-[#E2E6EC] dark:border-[#232E3B] disabled:opacity-40 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" /> Clear
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => void handleClearHistory()}
                className="h-9 px-3.5 rounded-full bg-[#DC2626] text-white text-xs font-semibold"
              >
                Confirm Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="h-9 px-3 rounded-full border border-[#E2E6EC] dark:border-[#232E3B] text-xs"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Personal Admin Profile & Friend Memory */}
      <AdminProfileCard
        config={config}
        authFetch={authFetch}
        onConfigUpdated={onConfigUpdated}
        showToast={showToast}
      />

      {/* Live Website Status Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
        {[
          { label: 'Site status', val: config?.serverShutdown ? 'SHUTDOWN' : 'ONLINE', warn: Boolean(config?.serverShutdown) },
          { label: 'Online now', val: String(live.onlineCount) },
          { label: '24h visitors', val: String(snapshot?.visitors24h ?? 0) },
          { label: '24h chats', val: String(snapshot?.conversations24h ?? 0) },
          { label: 'Open reports', val: String(snapshot?.openReports ?? 0), warn: (snapshot?.openReports ?? 0) > 0 },
          { label: 'Blocked (24h)', val: String(snapshot?.blocked24h ?? 0) },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#131A22] px-3 py-2.5"
          >
            <p className="text-[10px] text-[#556070] dark:text-[#8FA0B2]">{item.label}</p>
            <p
              className={`font-mono-data text-sm font-bold mt-0.5 ${
                item.warn ? 'text-[#DC2626] dark:text-[#F87171]' : 'text-[#0D1B21] dark:text-[#EDF3F5]'
              }`}
            >
              {item.val}
            </p>
          </div>
        ))}
      </div>

      {/* Live Voice Call Control Card */}
      <div
        className={`rounded-2xl border p-5 flex flex-col sm:flex-row items-center justify-between gap-4 transition-colors ${
          callActive
            ? 'bg-[var(--zavora-accent-soft)] border-[var(--zavora-accent)]/40'
            : 'bg-white dark:bg-[#131A22] border-[#E2E6EC] dark:border-[#232E3B]'
        }`}
      >
        <div className="flex items-center gap-4">
          <div
            className={`w-14 h-14 rounded-full flex items-center justify-center text-white shadow-lg transition-transform ${
              callStatus === 'listening'
                ? 'bg-emerald-600 animate-pulse scale-105'
                : callStatus === 'speaking'
                  ? 'bg-[var(--zavora-accent)] animate-pulse scale-105'
                  : callStatus === 'thinking'
                    ? 'bg-amber-500'
                    : 'bg-[#0D1B21] dark:bg-[#233240]'
            }`}
          >
            {callStatus === 'thinking' ? (
              <Loader2 className="w-6 h-6 animate-spin" />
            ) : callStatus === 'speaking' ? (
              <Volume2 className="w-6 h-6" />
            ) : (
              <Headphones className="w-6 h-6" />
            )}
          </div>
          <div>
            <p className="font-display text-base font-semibold">
              {callActive ? 'Live Voice Call Active' : 'Direct Live Voice Call'}
            </p>
            <p className="text-xs text-[#556070] dark:text-[#8FA0B2] mt-0.5">{statusLabel}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={micLang}
            onChange={(e) => setMicLang(e.target.value as 'bn-BD' | 'en-US')}
            className="h-9 px-2.5 rounded-full border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#0D131A] text-xs font-medium"
          >
            <option value="bn-BD">বাংলা Live Mic</option>
            <option value="en-US">English Live Mic</option>
          </select>

          <button
            type="button"
            onClick={() => {
              setVoiceReplyOn((v) => !v);
              stopActiveVoice();
            }}
            className={`h-9 px-3 rounded-full border text-xs font-semibold inline-flex items-center gap-1.5 ${
              voiceReplyOn
                ? 'border-[var(--zavora-accent)]/40 text-[var(--zavora-accent)] bg-white dark:bg-[#0D131A]'
                : 'border-[#E2E6EC] dark:border-[#232E3B] text-[#556070]'
            }`}
          >
            {voiceReplyOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            Auto-Voice
          </button>

          {callActive && (
            <button
              type="button"
              onClick={() => {
                const next = !callMuted;
                setCallMuted(next);
                callMutedRef.current = next;
                if (next) {
                  stopListening();
                  setCallStatus('idle');
                } else {
                  startListeningTurnRef.current();
                }
              }}
              className="h-9 px-3.5 rounded-full border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#0D131A] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {callMuted ? <MicOff className="w-3.5 h-3.5 text-[#DC2626]" /> : <Mic className="w-3.5 h-3.5 text-emerald-600" />}
              {callMuted ? 'Unmute' : 'Mute'}
            </button>
          )}

          <button
            type="button"
            onClick={toggleLiveCall}
            className={`h-10 px-5 rounded-full text-white text-xs font-semibold inline-flex items-center gap-2 transition-colors ${
              callActive ? 'bg-[#DC2626] hover:bg-[#B91C1C]' : 'bg-emerald-600 hover:bg-emerald-700'
            }`}
          >
            {callActive ? (
              <>
                <PhoneOff className="w-4 h-4" /> End Call
              </>
            ) : (
              <>
                <Phone className="w-4 h-4" /> Start Live Call
              </>
            )}
          </button>
        </div>
      </div>

      {/* Private Chat Feed */}
      <div className="rounded-2xl border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#131A22] overflow-hidden flex flex-col">
        <div className="h-[360px] overflow-y-auto p-4 space-y-3 bg-[#F6F8F9] dark:bg-[#0B1016]">
          {loading ? (
            <div className="h-full flex items-center justify-center text-xs text-[#556070]">
              <Loader2 className="w-4 h-4 animate-spin mr-2" /> Loading private Admin AI room...
            </div>
          ) : messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center px-6">
              <div className="w-12 h-12 rounded-2xl bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] flex items-center justify-center mb-3">
                <Headphones className="w-6 h-6" />
              </div>
              <p className="font-display text-sm font-semibold">
                Your private Admin AI room is ready
              </p>
              <p className="text-xs text-[#556070] dark:text-[#8FA0B2] mt-1 max-w-sm">
                This conversation is 100% separate from user Help Center chats. Tap <strong>Start Live Call</strong> to talk hands-free or tap <strong>Hear Daily Report</strong> for today’s real website report.
              </p>
            </div>
          ) : (
            messages.map((m) => (
              <div key={m.id} className={`flex ${m.role === 'admin' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                    m.role === 'admin'
                      ? 'bg-[var(--zavora-accent)] text-white rounded-br-md'
                      : m.kind === 'daily_report'
                        ? 'bg-emerald-50 dark:bg-[#0E241C] border border-emerald-500/35 text-[#0D1B21] dark:text-[#ECFDF5] rounded-bl-md'
                        : 'bg-white dark:bg-[#16202A] border border-[#E2E6EC] dark:border-[#232E3B] text-[#0D1B21] dark:text-[#EDF3F5] rounded-bl-md'
                  }`}
                >
                  {m.kind === 'daily_report' && (
                    <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300 mb-1 flex items-center gap-1">
                      <ClipboardList className="w-3 h-3" /> Daily Website Voice Report
                    </p>
                  )}
                  <p className="whitespace-pre-line">{m.body}</p>
                  {m.actions && m.actions.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {m.actions.map((a, idx) => (
                        <span
                          key={idx}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold"
                        >
                          <CheckCircle2 className="w-3 h-3" />
                          {a.summary}
                        </span>
                      ))}
                    </div>
                  )}
                  <div className="mt-1.5 flex items-center justify-between gap-3 text-[10px] opacity-65">
                    <span>
                      {m.createdAt ? new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                    </span>
                    {m.role === 'assistant' && (
                      <button
                        type="button"
                        onClick={() => speakAndResumeCall(m.body, m.audioBase64, m.mimeType)}
                        className="inline-flex items-center gap-1 font-semibold hover:opacity-100"
                      >
                        <Volume2 className="w-3 h-3" /> Play voice
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
          {(busy || reportBusy) && (
            <div className="flex items-center gap-2 text-xs text-[#556070] dark:text-[#8FA0B2]">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              {reportBusy ? 'Preparing today’s voice report...' : 'AI responding...'}
            </div>
          )}
          <div ref={endRef} />
        </div>

        <div className="p-3 border-t border-[#E2E6EC] dark:border-[#232E3B] flex items-center gap-2 bg-white dark:bg-[#131A22]">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void sendMessage(input, false);
            }}
            placeholder="এখানে লিখে বা উপরে Live Call দিয়ে সরাসরি কথা বলুন..."
            className="flex-1 min-w-0 h-11 px-4 rounded-full border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F6F8F9] dark:bg-[#0D131A] text-sm focus:outline-none"
          />
          <button
            type="button"
            disabled={busy || !input.trim()}
            onClick={() => void sendMessage(input, false)}
            className="w-11 h-11 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-45 text-white inline-flex items-center justify-center shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
