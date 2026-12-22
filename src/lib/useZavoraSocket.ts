import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ActiveBanInfo,
  ActiveGameState,
  ActiveUploadedGameState,
  ChatMessage,
  ChatPhase,
  MatchPreferences,
  NoticeItem,
  PartnerMeta,
  PublicBootstrap,
  PublicSubscriptionStatus,
} from '../../shared/types.js';
import { playSoftTone } from './sound.js';
import { apiUrl, parseJsonSafe, wsUrl } from './api.js';
import { playBase64Audio, speakSweetFemaleFallback, stopActiveVoice } from './voice.js';

const DEFAULT_PREFS: MatchPreferences = {
  scope: 'global',
  language: 'any',
  selfGender: 'unspecified',
  targetGender: 'any',
  fallbackToAny: true,
  ageConfirmed: false,
  interests: [],
  university: '',
};

function getOrCreateTransientKey(storage: Storage, key: string): string {
  try {
    let val = storage.getItem(key);
    if (!val || val.length < 16) {
      const bytes = new Uint8Array(18);
      crypto.getRandomValues(bytes);
      val = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      storage.setItem(key, val);
    }
    return val;
  } catch {
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
}

function getInitialOnlineCount(): number {
  try {
    const w = window as unknown as { __ZAVORA_INITIAL_ONLINE__?: number };
    if (
      typeof w.__ZAVORA_INITIAL_ONLINE__ === 'number' &&
      Number.isFinite(w.__ZAVORA_INITIAL_ONLINE__) &&
      w.__ZAVORA_INITIAL_ONLINE__ >= 1
    ) {
      return Math.round(w.__ZAVORA_INITIAL_ONLINE__);
    }
  } catch {
    // ignore
  }
  return 1;
}

export function useZavoraSocket(soundEnabled: boolean) {
  const [bootstrap, setBootstrap] = useState<PublicBootstrap | null>(null);
  const [loading, setLoading] = useState(true);
  const [wsConnected, setWsConnected] = useState(false);
  const [onlineCount, setOnlineCount] = useState<number>(() => getInitialOnlineCount());
  const [strangersOnlineCount, setStrangersOnlineCount] = useState(0);
  const [activeConversations, setActiveConversations] = useState(0);
  const [waitingCount, setWaitingCount] = useState(0);
  const [totalVisitors, setTotalVisitors] = useState(0);
  const [totalChats, setTotalChats] = useState(0);
  const [totalMessages, setTotalMessages] = useState(0);
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [ban, setBan] = useState<ActiveBanInfo | null>(null);
  const [subscription, setSubscription] = useState<PublicSubscriptionStatus | null>(null);
  const [limitPromptTick, setLimitPromptTick] = useState(0);

  const [phase, setPhase] = useState<ChatPhase>('idle');
  const [partner, setPartner] = useState<PartnerMeta | null>(null);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [partnerReconnecting, setPartnerReconnecting] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [statusNotice, setStatusNotice] = useState<string>('');
  const [waitingSeconds, setWaitingSeconds] = useState(0);
  const [isAdmin, setIsAdmin] = useState(false);
  const [chatWarning, setChatWarning] = useState<{
    warningId?: string;
    warnings: number;
    threshold: number;
    isBanning?: boolean;
    message: string;
    reason?: string;
    voiceEnabled?: boolean;
    aiAvatar?: string;
    aiName?: string;
    speaking?: boolean;
  } | null>(null);
  const [activeGame, setActiveGame] = useState<ActiveGameState | null>(null);
  const [activeUploadedGame, setActiveUploadedGame] = useState<ActiveUploadedGameState | null>(null);

  const [preferences, setPreferences] = useState<MatchPreferences>(() => {
    try {
      const saved = localStorage.getItem('zavora_prefs');
      if (saved) return { ...DEFAULT_PREFS, ...JSON.parse(saved) };
    } catch {
      // ignore
    }
    return DEFAULT_PREFS;
  });

  const wsRef = useRef<WebSocket | null>(null);
  const sessionIdRef = useRef<string>('');
  const visitorKeyRef = useRef<string>('');
  const deviceKeyRef = useRef<string>('');
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const pendingQueuePrefsRef = useRef<MatchPreferences | null>(null);
  const pendingMessagesRef = useRef<Array<{ clientId: string; body: string; replyToId: string | null }>>([]);
  const warningAudioReceivedRef = useRef<string>('');
  const warningFallbackTimerRef = useRef<number | null>(null);
  const banDelayTimerRef = useRef<number | null>(null);
  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;

  useEffect(() => {
    try {
      localStorage.setItem('zavora_prefs', JSON.stringify(preferences));
    } catch {
      // ignore
    }
  }, [preferences]);

  useEffect(() => {
    if (phase !== 'searching') {
      setWaitingSeconds(0);
      return;
    }
    const id = window.setInterval(() => {
      setWaitingSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [phase]);

  const appendSystemMessage = useCallback((body: string) => {
    setMessages((prev) => [
      ...prev,
      {
        id: `sys_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        sender: 'system',
        body,
        createdAt: Date.now(),
        reactions: {},
      },
    ]);
  }, []);

  const sendRaw = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
      return true;
    }
    return false;
  }, []);

  const connectWs = useCallback(() => {
    if (wsRef.current && (wsRef.current.readyState === WebSocket.OPEN || wsRef.current.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const qs = new URLSearchParams({
      sessionId: sessionIdRef.current,
      visitorKey: visitorKeyRef.current,
      deviceKey: deviceKeyRef.current,
    });
    const ws = new WebSocket(wsUrl(qs.toString()));
    wsRef.current = ws;

    ws.onopen = () => {
      setWsConnected(true);
      reconnectAttemptRef.current = 0;
    };

    ws.onmessage = (event) => {
      let data: Record<string, unknown>;
      try {
        data = JSON.parse(String(event.data));
      } catch {
        return;
      }

      const type = String(data.type || '');
      switch (type) {
        case 'session:ready': {
          if (typeof data.sessionId === 'string') {
            sessionIdRef.current = data.sessionId;
            try {
              localStorage.setItem('zavora_session_id', data.sessionId);
            } catch {
              // ignore
            }
          }
          setOnlineCount(Number(data.onlineCount || 0));
          setStrangersOnlineCount(Number(data.strangersOnlineCount ?? 0));
          setActiveConversations(Number(data.activeConversations || 0));
          setWaitingCount(Number(data.waitingCount || 0));
          if (data.subscription) {
            setSubscription(data.subscription as PublicSubscriptionStatus);
          }
          if (data.ban) {
            pendingQueuePrefsRef.current = null;
            setBan(data.ban as ActiveBanInfo);
            setPhase('banned');
          } else {
            setBan(null);
            if (pendingQueuePrefsRef.current) {
              const queuedPrefs = pendingQueuePrefsRef.current;
              pendingQueuePrefsRef.current = null;
              setStatusNotice('');
              sendRaw({ type: 'queue:join', preferences: queuedPrefs });
            }
          }
          break;
        }

        case 'presence:update': {
          setOnlineCount(Number(data.onlineCount || 0));
          setStrangersOnlineCount(Number(data.strangersOnlineCount ?? 0));
          setActiveConversations(Number(data.activeConversations || 0));
          setWaitingCount(Number(data.waitingCount || 0));
          break;
        }

        case 'subscription:update': {
          if (data.subscription) {
            setSubscription(data.subscription as PublicSubscriptionStatus);
          }
          break;
        }

        case 'site:update': {
          if (typeof data.isAdmin === 'boolean') {
            setIsAdmin(data.isAdmin);
          }
          setBootstrap((prev) =>
            prev
              ? {
                  ...prev,
                  config: (data.config as PublicBootstrap['config']) || prev.config,
                  isAdmin: typeof data.isAdmin === 'boolean' ? data.isAdmin : prev.isAdmin,
                  notices: Array.isArray(data.notices) ? (data.notices as NoticeItem[]) : prev.notices,
                }
              : prev
          );
          if (Array.isArray(data.notices)) {
            setNotices(data.notices as NoticeItem[]);
          }
          if (data.subscription) {
            setSubscription(data.subscription as PublicSubscriptionStatus);
          }
          break;
        }

        case 'queue:waiting': {
          pendingQueuePrefsRef.current = null;
          setPhase('searching');
          setPartner(null);
          setPartnerTyping(false);
          setPartnerReconnecting(false);
          setStatusNotice('');
          break;
        }

        case 'queue:cancelled': {
          pendingQueuePrefsRef.current = null;
          setPhase('idle');
          setStatusNotice(String(data.reason || 'Search cancelled.'));
          break;
        }

        case 'match:found': {
          pendingQueuePrefsRef.current = null;
          pendingMessagesRef.current = [];
          setPhase('connected');
          setPartner((data.partner as PartnerMeta) || null);
          setPartnerTyping(false);
          setPartnerReconnecting(false);
          setStatusNotice('');
          setChatWarning(null);
          setActiveGame(null);
          setActiveUploadedGame(null);
          setMessages([
            {
              id: `sys_match_${Date.now()}`,
              sender: 'system',
              body: 'You are now connected with a stranger. Say hello — chats are anonymous and deleted when you both leave.',
              createdAt: Date.now(),
              reactions: {},
            },
          ]);
          if (soundRef.current) playSoftTone('match');
          break;
        }

        case 'match:restored': {
          setPhase('connected');
          setPartner((data.partner as PartnerMeta) || null);
          setPartnerReconnecting(false);
          appendSystemMessage('Connection restored.');
          if (pendingMessagesRef.current.length > 0) {
            const queued = pendingMessagesRef.current.splice(0);
            for (const item of queued) {
              sendRaw({
                type: 'chat:message',
                clientId: item.clientId,
                body: item.body,
                replyToId: item.replyToId,
              });
            }
          }
          break;
        }

        case 'partner:reconnecting': {
          setPartnerReconnecting(true);
          break;
        }

        case 'partner:reconnected': {
          setPartnerReconnecting(false);
          break;
        }

        case 'partner:update': {
          setPartner((data.partner as PartnerMeta) || null);
          break;
        }

        case 'chat:message': {
          const id = String(data.id || '');
          if (!id) break;
          setMessages((prev) => {
            if (prev.some((m) => m.id === id)) return prev;
            return [
              ...prev,
              {
                id,
                sender: 'stranger',
                body: String(data.body || ''),
                createdAt: Number(data.createdAt || Date.now()),
                replyTo: (data.replyTo as ChatMessage['replyTo']) || null,
                reactions: {},
              },
            ];
          });
          setPartnerTyping(false);
          sendRaw({ type: 'chat:read', messageId: id });
          if (soundRef.current) playSoftTone('message');
          break;
        }

        case 'chat:ack': {
          const clientId = String(data.clientId || '');
          const id = String(data.id || '');
          const status = data.status === 'delivered' ? 'delivered' : 'sent';
          setMessages((prev) =>
            prev.map((m) =>
              m.clientId === clientId ? { ...m, id: id || m.id, status, createdAt: Number(data.createdAt || m.createdAt) } : m
            )
          );
          break;
        }

        case 'chat:read': {
          const messageId = String(data.messageId || '');
          setMessages((prev) =>
            prev.map((m) => (m.id === messageId && m.sender === 'self' ? { ...m, status: 'read' } : m))
          );
          break;
        }

        case 'chat:typing': {
          setPartnerTyping(Boolean(data.isTyping));
          break;
        }

        case 'chat:react': {
          const messageId = String(data.messageId || '');
          const emoji = String(data.emoji || '');
          if (!messageId || !emoji) break;
          setMessages((prev) =>
            prev.map((m) => {
              if (m.id !== messageId) return m;
              const current: ('self' | 'stranger')[] = m.reactions[emoji] || [];
              const next: ('self' | 'stranger')[] = current.includes('stranger')
                ? current.filter((r) => r !== 'stranger')
                : [...current, 'stranger'];
              const updated = { ...m.reactions };
              if (next.length === 0) delete updated[emoji];
              else updated[emoji] = next;
              return { ...m, reactions: updated };
            })
          );
          break;
        }

        case 'chat:blocked_message': {
          const clientId = String(data.clientId || '');
          const reason = String(data.reason || 'Message blocked by safety filter.');
          setMessages((prev) =>
            prev.map((m) => (m.clientId === clientId ? { ...m, status: 'blocked' } : m))
          );
          appendSystemMessage(reason);
          break;
        }

        case 'chat:limit_reached': {
          const clientId = String(data.clientId || '');
          const reason = String(data.reason || 'Daily free message limit reached.');
          setMessages((prev) => prev.filter((m) => m.clientId !== clientId));
          if (data.subscription) {
            setSubscription(data.subscription as PublicSubscriptionStatus);
          }
          setLimitPromptTick((v) => v + 1);
          appendSystemMessage(reason);
          break;
        }

        case 'chat:warning': {
          const warningId = typeof data.warningId === 'string' ? data.warningId : `wrn_${Date.now()}`;
          const message = String(
            data.message ||
              'সতর্কতা! এখানে খারাপ কথা বা নিষিদ্ধ মেসেজ দেওয়া সম্পূর্ণ নিষেধ।'
          );
          const voiceEnabled = data.voiceEnabled !== false;
          if (warningFallbackTimerRef.current) {
            window.clearTimeout(warningFallbackTimerRef.current);
            warningFallbackTimerRef.current = null;
          }
          setChatWarning({
            warningId,
            warnings: Number(data.warnings || 1),
            threshold: Number(data.threshold || 1),
            isBanning: Boolean(data.isBanning),
            reason: typeof data.reason === 'string' ? data.reason : undefined,
            message,
            voiceEnabled,
            aiAvatar: typeof data.aiAvatar === 'string' ? data.aiAvatar : '',
            aiName: typeof data.aiName === 'string' ? data.aiName : 'AI Safety Guard',
            speaking: voiceEnabled,
          });
          if (voiceEnabled) {
            // Give Gemini cute female TTS ~1.5s to arrive; otherwise speak cleanly via browser female voice
            warningFallbackTimerRef.current = window.setTimeout(() => {
              if (warningAudioReceivedRef.current === warningId) return;
              speakSweetFemaleFallback(message, {
                lang: 'bn',
                tone: 'warning',
                onEnd: () => {
                  setChatWarning((prev) => (prev?.warningId === warningId ? { ...prev, speaking: false } : prev));
                },
              });
            }, 1500);
          }
          break;
        }

        case 'chat:warning_audio': {
          const warningId = typeof data.warningId === 'string' ? data.warningId : '';
          const audioBase64 = typeof data.audioBase64 === 'string' ? data.audioBase64 : '';
          const mimeType = typeof data.mimeType === 'string' ? data.mimeType : 'audio/wav';
          if (audioBase64) {
            warningAudioReceivedRef.current = warningId;
            if (warningFallbackTimerRef.current) {
              window.clearTimeout(warningFallbackTimerRef.current);
              warningFallbackTimerRef.current = null;
            }
            setChatWarning((prev) => (prev ? { ...prev, speaking: true } : prev));
            playBase64Audio(audioBase64, mimeType, () => {
              setChatWarning((prev) => (prev ? { ...prev, speaking: false } : prev));
            });
          }
          break;
        }

        case 'chat:icebreaker': {
          const body = String(data.body || '');
          if (body) appendSystemMessage(body);
          if (soundRef.current) playSoftTone('message');
          break;
        }

        case 'chat:feature_locked': {
          const reason = String(data.reason || 'Upgrade to Premium to unlock this feature.');
          if (data.subscription) {
            setSubscription(data.subscription as PublicSubscriptionStatus);
          }
          if (data.openUpgrade) {
            setLimitPromptTick((v) => v + 1);
          }
          appendSystemMessage(reason);
          break;
        }

        case 'game:state': {
          const game = data.game as ActiveGameState | undefined;
          if (game) {
            setActiveGame(game);
            if (game.status === 'pending' && !game.initiatedByMe && soundRef.current) {
              playSoftTone('message');
            }
          }
          break;
        }

        case 'game:closed': {
          setActiveGame(null);
          const reason = String(data.reason || '');
          if (reason) appendSystemMessage(reason);
          break;
        }

        case 'uploaded_game:state': {
          const uploadedGame = data.uploadedGame as ActiveUploadedGameState | undefined;
          if (uploadedGame) {
            setActiveUploadedGame(uploadedGame);
            if (!uploadedGame.startedByMe && soundRef.current) {
              playSoftTone('message');
            }
          }
          break;
        }

        case 'uploaded_game:closed': {
          setActiveUploadedGame(null);
          const reason = String(data.reason || '');
          if (reason) appendSystemMessage(reason);
          break;
        }

        case 'chat:partner_left': {
          pendingMessagesRef.current = [];
          setPhase('partner_left');
          setPartner(null);
          setPartnerTyping(false);
          setPartnerReconnecting(false);
          setChatWarning(null);
          setActiveGame(null);
          setActiveUploadedGame(null);
          const leaveReason = String(
            data.reason || 'Stranger left. Previous chat was automatically deleted.'
          );
          setStatusNotice(leaveReason);
          setMessages([
            {
              id: `sys_left_${Date.now()}`,
              sender: 'system',
              body: leaveReason,
              createdAt: Date.now(),
              reactions: {},
            },
          ]);
          if (soundRef.current) playSoftTone('leave');
          break;
        }

        case 'chat:ended': {
          setPhase((prev) => (prev === 'searching' || prev === 'partner_left' ? prev : 'ended'));
          setPartnerTyping(false);
          setPartnerReconnecting(false);
          break;
        }

        case 'chat:blocked_confirm': {
          setStatusNotice(String(data.message || 'Stranger blocked for this session.'));
          setPhase('ended');
          appendSystemMessage(String(data.message || 'Stranger blocked for this session.'));
          break;
        }

        case 'chat:reported_confirm': {
          setStatusNotice(String(data.message || 'Report submitted.'));
          setPhase('ended');
          appendSystemMessage(String(data.message || 'Report submitted for safety review.'));
          break;
        }

        case 'session:banned': {
          pendingQueuePrefsRef.current = null;
          pendingMessagesRef.current = [];
          const nextBan = (data.ban as ActiveBanInfo) || null;
          const delayMs = Number(data.delayScreenMs || 0);
          setActiveGame(null);
          setActiveUploadedGame(null);
          setMessages([]);
          setPartner(null);
          if (banDelayTimerRef.current) {
            window.clearTimeout(banDelayTimerRef.current);
            banDelayTimerRef.current = null;
          }
          if (delayMs > 0) {
            // Keep the red warning modal + female voice warning visible before showing full ban screen
            banDelayTimerRef.current = window.setTimeout(() => {
              stopActiveVoice();
              setBan(nextBan);
              setChatWarning(null);
              setPhase('banned');
            }, delayMs);
          } else {
            stopActiveVoice();
            setBan(nextBan);
            setChatWarning(null);
            setPhase('banned');
          }
          break;
        }

        case 'session:terminated': {
          setPhase('ended');
          setStatusNotice(String(data.reason || 'Session ended by moderation.'));
          appendSystemMessage(String(data.reason || 'Session ended by moderation.'));
          break;
        }

        case 'error': {
          setStatusNotice(String(data.message || 'Something went wrong.'));
          break;
        }

        default:
          break;
      }
    };

    ws.onclose = () => {
      setWsConnected(false);
      wsRef.current = null;
      const attempt = Math.min(reconnectAttemptRef.current + 1, 6);
      reconnectAttemptRef.current = attempt;
      const delay = Math.min(1000 * 2 ** (attempt - 1), 12000);
      reconnectTimerRef.current = window.setTimeout(() => {
        connectWs();
      }, delay);
    };
  }, [appendSystemMessage, sendRaw]);

  useEffect(() => {
    let active = true;
    visitorKeyRef.current = getOrCreateTransientKey(localStorage, 'zavora_visitor_key');
    deviceKeyRef.current = getOrCreateTransientKey(localStorage, 'zavora_device_key');
    sessionIdRef.current = getOrCreateTransientKey(localStorage, 'zavora_session_id');
    const alreadyCounted = sessionStorage.getItem('zavora_visit_recorded') === '1';

    // Connect WebSocket immediately in parallel with bootstrap so online count updates instantaneously
    connectWs();

    fetch(apiUrl('/api/public/bootstrap'), {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        sessionId: sessionIdRef.current,
        visitorKey: visitorKeyRef.current,
        deviceKey: deviceKeyRef.current,
        recordVisit: !alreadyCounted,
      }),
    })
      .then((res) => parseJsonSafe<PublicBootstrap & { sessionId?: string }>(res))
      .then(({ data }) => {
        if (!active || !data) return;
        sessionStorage.setItem('zavora_visit_recorded', '1');
        if (typeof data.sessionId === 'string') {
          sessionIdRef.current = data.sessionId;
          try {
            localStorage.setItem('zavora_session_id', data.sessionId);
          } catch {
            // ignore
          }
        }
        setBootstrap(data as PublicBootstrap);
        setOnlineCount((prev) => Math.max(Number(data.onlineCount || 0), prev));
        setStrangersOnlineCount(Number(data.strangersOnlineCount ?? 0));
        setActiveConversations(Number(data.activeConversations || 0));
        setWaitingCount(Number(data.waitingCount || 0));
        setTotalVisitors(Number(data.totalVisitors || 0));
        setTotalChats(Number(data.totalChats || 0));
        setTotalMessages(Number(data.totalMessages || 0));
        setNotices(Array.isArray(data.notices) ? data.notices : []);
        if (data.subscription) {
          setSubscription(data.subscription as PublicSubscriptionStatus);
        }
        if (data.ban) {
          setBan(data.ban as ActiveBanInfo);
          setPhase('banned');
        }
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (wsRef.current) {
        wsRef.current.close(1000, 'Component unmount');
        wsRef.current = null;
      }
    };
  }, [connectWs]);

  const startMatching = useCallback(
    (overridePrefs?: MatchPreferences) => {
      const targetPrefs = overridePrefs || preferences;
      setMessages([]);
      setStatusNotice('');
      setPhase('searching');
      const ok = sendRaw({ type: 'queue:join', preferences: targetPrefs });
      if (ok) {
        pendingQueuePrefsRef.current = null;
      } else {
        pendingQueuePrefsRef.current = targetPrefs;
        setStatusNotice('Connecting to real-time server. Please wait a moment...');
        connectWs();
      }
    },
    [connectWs, preferences, sendRaw]
  );

  const cancelSearch = useCallback(() => {
    pendingQueuePrefsRef.current = null;
    sendRaw({ type: 'queue:cancel' });
    setPhase('idle');
  }, [sendRaw]);

  const nextStranger = useCallback(() => {
    pendingMessagesRef.current = [];
    setMessages([]);
    setPartner(null);
    setPartnerTyping(false);
    setPartnerReconnecting(false);
    setStatusNotice('');
    setChatWarning(null);
    setActiveGame(null);
    setActiveUploadedGame(null);
    setPhase('searching');
    const ok = sendRaw({ type: 'chat:next', preferences });
    if (ok) {
      pendingQueuePrefsRef.current = null;
    } else {
      pendingQueuePrefsRef.current = preferences;
      setStatusNotice('Reconnecting to find a new stranger...');
      connectWs();
    }
  }, [connectWs, preferences, sendRaw]);

  const endChat = useCallback(() => {
    pendingQueuePrefsRef.current = null;
    pendingMessagesRef.current = [];
    sendRaw({ type: 'chat:leave' });
    setMessages([]);
    setPartner(null);
    setPhase('ended');
    setPartnerTyping(false);
    setPartnerReconnecting(false);
    setChatWarning(null);
    setActiveGame(null);
    setActiveUploadedGame(null);
    setStatusNotice('Chat ended and automatically deleted.');
  }, [sendRaw]);

  const dismissWarning = useCallback(() => {
    setChatWarning(null);
  }, []);

  const sendIcebreaker = useCallback(() => {
    sendRaw({ type: 'chat:icebreaker' });
  }, [sendRaw]);

  const inviteGame = useCallback(
    (gameId: string) => {
      sendRaw({ type: 'game:invite', gameId });
    },
    [sendRaw]
  );

  const acceptGame = useCallback(() => {
    sendRaw({ type: 'game:accept' });
  }, [sendRaw]);

  const declineGame = useCallback(() => {
    sendRaw({ type: 'game:decline' });
  }, [sendRaw]);

  const closeGame = useCallback(() => {
    sendRaw({ type: 'game:close' });
  }, [sendRaw]);

  const moveGame = useCallback(
    (payload: { cell?: number; pick?: string | number }) => {
      sendRaw({ type: 'game:move', ...payload });
    },
    [sendRaw]
  );

  const rematchGame = useCallback(() => {
    sendRaw({ type: 'game:rematch' });
  }, [sendRaw]);

  const joinUploadedGame = useCallback(
    (uploadedGameId: string) => {
      sendRaw({ type: 'uploaded_game:join', uploadedGameId });
    },
    [sendRaw]
  );

  const leaveUploadedGame = useCallback(() => {
    sendRaw({ type: 'uploaded_game:leave' });
  }, [sendRaw]);

  const sendMessage = useCallback(
    (body: string, replyTo?: { id: string; snippet: string; sender: 'self' | 'stranger' } | null) => {
      const trimmed = body.trim();
      if (!trimmed) return;
      const clientId = `cl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setMessages((prev) => [
        ...prev,
        {
          id: clientId,
          clientId,
          sender: 'self',
          body: trimmed,
          createdAt: Date.now(),
          status: 'sending',
          replyTo: replyTo || null,
          reactions: {},
        },
      ]);
      const payload = {
        type: 'chat:message',
        clientId,
        body: trimmed,
        replyToId: replyTo?.id || null,
      };
      const ok = sendRaw(payload);
      if (!ok) {
        pendingMessagesRef.current.push({
          clientId,
          body: trimmed,
          replyToId: replyTo?.id || null,
        });
        connectWs();
      }
    },
    [connectWs, sendRaw]
  );

  const sendTyping = useCallback(
    (isTyping: boolean) => {
      sendRaw({ type: 'chat:typing', isTyping });
    },
    [sendRaw]
  );

  const toggleReaction = useCallback(
    (messageId: string, emoji: string) => {
      setMessages((prev) =>
        prev.map((m) => {
          if (m.id !== messageId) return m;
          const current: ('self' | 'stranger')[] = m.reactions[emoji] || [];
          const next: ('self' | 'stranger')[] = current.includes('self')
            ? current.filter((r) => r !== 'self')
            : [...current, 'self'];
          const updated = { ...m.reactions };
          if (next.length === 0) delete updated[emoji];
          else updated[emoji] = next;
          return { ...m, reactions: updated };
        })
      );
      sendRaw({ type: 'chat:react', messageId, emoji });
    },
    [sendRaw]
  );

  const clearConversationView = useCallback(() => {
    setMessages([]);
    appendSystemMessage('Conversation cleared from your screen. You are still connected.');
  }, [appendSystemMessage]);

  const blockStranger = useCallback(() => {
    sendRaw({ type: 'chat:block' });
  }, [sendRaw]);

  const reportStranger = useCallback(
    (reason: string, details: string) => {
      sendRaw({ type: 'chat:report', reason, details });
    },
    [sendRaw]
  );

  const submitSubscription = useCallback(
    async (payload: { planId: string; senderNumber: string; transactionId: string }) => {
      try {
        const res = await fetch(apiUrl('/api/public/subscribe'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'include',
          body: JSON.stringify({
            ...payload,
            sessionId: sessionIdRef.current,
            deviceKey: deviceKeyRef.current,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          return { ok: false, error: data.error || 'Subscription failed.' };
        }
        if (data.subscription) {
          setSubscription(data.subscription as PublicSubscriptionStatus);
        }
        return { ok: true, message: data.message };
      } catch {
        return { ok: false, error: 'Network error. Please try again.' };
      }
    },
    []
  );

  return {
    bootstrap,
    isAdmin: isAdmin || Boolean(bootstrap?.isAdmin),
    loading,
    wsConnected,
    onlineCount,
    strangersOnlineCount,
    activeConversations,
    waitingCount,
    totalVisitors,
    totalChats,
    totalMessages,
    notices,
    ban,
    subscription,
    limitPromptTick,
    submitSubscription,
    phase,
    setPhase,
    partner,
    partnerTyping,
    partnerReconnecting,
    messages,
    statusNotice,
    setStatusNotice,
    waitingSeconds,
    chatWarning,
    dismissWarning,
    activeGame,
    activeUploadedGame,
    sendIcebreaker,
    inviteGame,
    acceptGame,
    declineGame,
    closeGame,
    moveGame,
    rematchGame,
    joinUploadedGame,
    leaveUploadedGame,
    preferences,
    setPreferences,
    startMatching,
    cancelSearch,
    nextStranger,
    endChat,
    sendMessage,
    sendTyping,
    toggleReaction,
    clearConversationView,
    blockStranger,
    reportStranger,
  };
}
