import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Bookmark,
  Check,
  CheckCheck,
  Copy,
  Crown,
  ExternalLink,
  Flag,
  Gamepad2,
  Globe,
  HelpCircle,
  Loader2,
  LogOut,
  Maximize2,
  Minimize2,
  Moon,
  MoreVertical,
  Reply,
  RotateCw,
  Send,
  Share2,
  Smile,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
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
  UploadedGameItem,
} from '../../shared/types.js';
import { INTEREST_LABEL_MAP } from '../../shared/catalog.js';
import { apiUrl, parseJsonSafe } from '../lib/api.js';
import { BrandMark } from './BrandMark.js';
import { SubscriptionModal } from './SubscriptionModal.js';
import { ChatGameCard } from './ChatGameCard.js';
import { VerifiedBadge } from './VerifiedBadge.js';

interface ChatViewProps {
  config: PublicBootstrap['config'];
  wsConnected: boolean;
  onlineCount: number;
  waitingCount: number;
  phase: ChatPhase;
  partner: PartnerMeta | null;
  partnerTyping: boolean;
  partnerReconnecting: boolean;
  messages: ChatMessage[];
  statusNotice: string;
  waitingSeconds: number;
  chatWarning?: {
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
  } | null;
  onDismissWarning?: () => void;
  activeGame?: ActiveGameState | null;
  activeUploadedGame?: ActiveUploadedGameState | null;
  onSendIcebreaker?: () => void;
  onInviteGame?: (gameId: string) => void;
  onAcceptGame?: () => void;
  onDeclineGame?: () => void;
  onCloseGame?: () => void;
  onMoveGame?: (payload: { cell?: number; pick?: string | number }) => void;
  onRematchGame?: () => void;
  onJoinUploadedGame?: (uploadedGameId: string) => void;
  onLeaveUploadedGame?: () => void;
  ban: ActiveBanInfo | null;
  preferences: MatchPreferences;
  notices: NoticeItem[];
  soundEnabled: boolean;
  onToggleSound: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onStartMatching: () => void;
  onCancelSearch: () => void;
  onNextStranger: () => void;
  onEndChat: () => void;
  onSendMessage: (body: string, replyTo?: { id: string; snippet: string; sender: 'self' | 'stranger' } | null) => void;
  onSendTyping: (isTyping: boolean) => void;
  onToggleReaction: (messageId: string, emoji: string) => void;
  onClearView: () => void;
  onBlockStranger: () => void;
  onReportStranger: (reason: string, details: string) => void;
  onNavigate: (route: string) => void;
  onOpenShare?: () => void;
  subscription: PublicSubscriptionStatus | null;
  limitPromptTick: number;
  onSubscribe: (payload: {
    planId: string;
    senderNumber: string;
    transactionId: string;
  }) => Promise<{ ok: boolean; message?: string; error?: string }>;
}

const EMOJI_PALETTE = [
  '😀', '😊', '😂', '🥰', '😎', '🤔', '😅', '😮',
  '😢', '😡', '🙏', '👍', '👎', '❤️', '🔥', '✨',
  '🎉', '🤝', '👋', '☕', '🌙', '⭐', '💯', '🤷',
];

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

const REPORT_REASONS = [
  'Harassment or bullying',
  'Explicit or sexual content',
  'Spam, scam, or external links',
  'Sharing personal information',
  'Suspected underage user',
  'Hate speech or threats',
  'Other',
];

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatCountdown(targetIso: string | null | undefined, nowMs: number): string {
  if (!targetIso) return '00:00:00';
  const diff = Math.max(0, Math.floor((new Date(targetIso).getTime() - nowMs) / 1000));
  const days = Math.floor(diff / 86400);
  const hours = Math.floor((diff % 86400) / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  const secs = diff % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) return `${days}d ${pad(hours)}h ${pad(mins)}m`;
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function ChatView({
  config,
  wsConnected,
  onlineCount,
  phase,
  partner,
  partnerTyping,
  partnerReconnecting,
  messages,
  statusNotice,
  waitingSeconds,
  chatWarning,
  onDismissWarning,
  activeGame,
  activeUploadedGame,
  onSendIcebreaker,
  onInviteGame,
  onAcceptGame,
  onDeclineGame,
  onCloseGame,
  onMoveGame,
  onRematchGame,
  onJoinUploadedGame,
  onLeaveUploadedGame,
  ban,
  preferences,
  notices,
  soundEnabled,
  onToggleSound,
  theme,
  onToggleTheme,
  onStartMatching,
  onCancelSearch,
  onNextStranger,
  onEndChat,
  onSendMessage,
  onSendTyping,
  onToggleReaction,
  onBlockStranger,
  onReportStranger,
  onNavigate,
  onOpenShare,
  subscription,
  limitPromptTick,
  onSubscribe,
}: ChatViewProps) {
  const [draft, setDraft] = useState('');
  const [showEmoji, setShowEmoji] = useState(false);
  const [showFunMenu, setShowFunMenu] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [showBlockModal, setShowBlockModal] = useState(false);
  const [showSubModal, setShowSubModal] = useState(false);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportDetails, setReportDetails] = useState('');
  const [replyTarget, setReplyTarget] = useState<{ id: string; snippet: string; sender: 'self' | 'stranger' } | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeReactMsgId, setActiveReactMsgId] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);
  const [viewportBox, setViewportBox] = useState<{ height: number; offsetTop: number } | null>(null);
  const [uploadedGames, setUploadedGames] = useState<UploadedGameItem[]>([]);
  const [uploadedGameExpanded, setUploadedGameExpanded] = useState(false);
  const [iframeReloadKey, setIframeReloadKey] = useState(0);

  const endRef = useRef<HTMLDivElement | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const syncViewport = () => {
      setViewportBox({
        height: Math.round(vv.height),
        offsetTop: Math.round(vv.offsetTop),
      });
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
    };
  }, []);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages, partnerTyping, phase, viewportBox?.height]);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowMenu(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  useEffect(() => {
    if (!config.subscriptionEnabled) return;
    const id = window.setInterval(() => setNowTick(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [config.subscriptionEnabled]);

  useEffect(() => {
    if (config.subscriptionEnabled && limitPromptTick > 0) {
      setShowSubModal(true);
    }
  }, [config.subscriptionEnabled, limitPromptTick]);

  const fetchUploadedGames = useCallback(async () => {
    if (config.playableGamesEnabled === false) {
      setUploadedGames([]);
      return;
    }
    try {
      const res = await fetch(apiUrl('/api/public/games'), {
        credentials: 'include',
        cache: 'no-store',
      });
      const { data } = await parseJsonSafe<{ enabled?: boolean; games?: UploadedGameItem[] }>(res);
      if (data && data.enabled !== false && Array.isArray(data.games)) {
        setUploadedGames(data.games);
      } else {
        setUploadedGames([]);
      }
    } catch {
      // ignore transient network errors
    }
  }, [config.playableGamesEnabled]);

  useEffect(() => {
    if (phase === 'connected') {
      fetchUploadedGames();
    }
  }, [phase, fetchUploadedGames, config.playableGamesPremiumOnly, subscription?.active]);

  useEffect(() => {
    if (showFunMenu) {
      fetchUploadedGames();
    }
  }, [showFunMenu, fetchUploadedGames]);

  useEffect(() => {
    if (!activeUploadedGame) {
      setUploadedGameExpanded(false);
    }
  }, [activeUploadedGame]);

  const handleInputChange = (val: string) => {
    if (config.maxMessageLength > 0 && val.length > config.maxMessageLength) return;
    setDraft(val);
    if (phase !== 'connected') return;
    onSendTyping(val.length > 0);
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => {
      onSendTyping(false);
    }, 1800);
  };

  const handleSend = () => {
    const text = draft.trim();
    if (!text || phase !== 'connected') return;
    onSendMessage(text, replyTarget);
    setDraft('');
    setReplyTarget(null);
    setShowEmoji(false);
    onSendTyping(false);
    inputRef.current?.focus();
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopiedId(id);
        window.setTimeout(() => setCopiedId(null), 1500);
      })
      .catch(() => {});
  };

  const handleSaveTranscript = () => {
    const chatLines = messages
      .filter((m) => m.sender !== 'system')
      .map((m) => {
        const who = m.sender === 'self' ? 'You' : 'Stranger';
        return `[${formatTime(m.createdAt)}] ${who}: ${m.body}`;
      });
    const header = `${config.siteName} — Local Chat Transcript\nSaved: ${new Date().toLocaleString()}\n\n`;
    const blob = new Blob([header + (chatLines.join('\n') || '(No messages)')], {
      type: 'text/plain;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `zavora-chat-${new Date().toISOString().slice(0, 10)}.txt`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2200);
  };

  const activeChatNotice = notices.find(
    (n) => (n.audience === 'active_chat' || n.audience === 'all') && n.noticeType === 'banner'
  );

  // Banned / Quiet Zone view
  if (phase === 'banned' && ban) {
    return (
      <div className="min-h-[100dvh] zavora-dot-bg flex items-center justify-center p-5">
        <div className="max-w-md w-full bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-3xl p-7 shadow-lg">
          <p className="text-xs font-semibold text-[#C4322B] dark:text-[#F0716A]">
            Quiet Zone restriction active
          </p>
          <h1 className="mt-2 font-display text-2xl font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
            Chat access is restricted
          </h1>
          <p className="mt-2 text-sm text-[#53646B] dark:text-[#8B9FA9] leading-relaxed">
            {ban.reason}
          </p>
          <dl className="mt-5 py-4 border-y border-[#EDF1F2] dark:border-[#1C2730] space-y-2 text-xs">
            <div className="flex justify-between gap-4">
              <dt className="text-[#53646B] dark:text-[#8B9FA9]">Ban ID</dt>
              <dd className="font-mono-data text-[#0D1B21] dark:text-[#EDF3F5]">{ban.banId}</dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-[#53646B] dark:text-[#8B9FA9]">Duration</dt>
              <dd className="text-[#0D1B21] dark:text-[#EDF3F5]">
                {ban.banType === 'permanent'
                  ? 'Permanent'
                  : ban.expiresAt
                  ? `Until ${new Date(ban.expiresAt).toLocaleString()}`
                  : 'Temporary'}
              </dd>
            </div>
          </dl>
          <div className="mt-5 flex gap-3">
            <button
              type="button"
              onClick={() => onNavigate('/rules?appeal=' + encodeURIComponent(ban.banId))}
              className="flex-1 h-11 rounded-full bg-[var(--zavora-accent)] text-white text-sm font-semibold"
            >
              Appeal ban
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="h-11 px-5 rounded-full bg-[#EDF1F2] dark:bg-[#18222B] text-sm font-medium"
            >
              Home
            </button>
          </div>
        </div>
      </div>
    );
  }

  const partnerDisplayName =
    phase === 'connected' && partner?.displayName ? partner.displayName.trim() : '';
  const partnerAvatarUrl =
    phase === 'connected' && partner?.avatarUrl ? partner.avatarUrl.trim() : '';
  const partnerIsVerified = Boolean(phase === 'connected' && partner?.isVerified);

  const headerTitle =
    phase === 'connected'
      ? partnerDisplayName || 'Chatting with a stranger'
      : phase === 'searching'
      ? 'Finding a stranger'
      : phase === 'partner_left'
      ? 'Stranger left'
      : phase === 'ended'
      ? 'Chat ended'
      : 'Ready to chat';

  const sharedInterests = partner?.sharedInterests || [];
  const sharedUniversity = partner?.sharedUniversity || null;

  const tickerOffset = config.tickerEnabled && (config.tickerText || '').trim() ? 28 : 0;

  return (
    <div
      className="fixed inset-x-0 zavora-dot-bg flex flex-col overflow-hidden"
      style={
        viewportBox
          ? {
              top: `${viewportBox.offsetTop + tickerOffset}px`,
              height: `${Math.max(200, viewportBox.height - tickerOffset)}px`,
            }
          : {
              top: `${tickerOffset}px`,
              height: tickerOffset ? `calc(100dvh - ${tickerOffset}px)` : '100dvh',
            }
      }
    >
      {/* Floating Rounded Top Header Card */}
      <div className="shrink-0 px-3 pt-3 pb-1 max-w-3xl w-full mx-auto">
        <header className="relative bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-2xl px-3.5 py-2.5 shadow-[0_6px_24px_rgba(13,27,33,0.06)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {partnerAvatarUrl ? (
              <img
                src={partnerAvatarUrl}
                alt={partnerDisplayName || 'Chat profile'}
                className="w-9 h-9 rounded-full object-cover border border-[#DEE5E7] dark:border-[#22303B] shrink-0 shadow-2xs"
              />
            ) : (
              <BrandMark preset={config.logoPreset} logoUrl={config.logoUrl} size={32} />
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[15px] font-display font-semibold text-[#0D1B21] dark:text-[#EDF3F5] truncate">
                <span className="truncate">{headerTitle}</span>
                {partnerIsVerified && (
                  <VerifiedBadge size={16} title={partnerDisplayName ? `Verified ${partnerDisplayName}` : 'Verified Admin'} />
                )}
                {phase === 'connected' && partner?.showCountry && partner.countryName && (
                  <span className="text-xs font-normal text-[#53646B] dark:text-[#8B9FA9] shrink-0">
                    · {partner.countryName}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5 text-xs text-[#53646B] dark:text-[#8B9FA9] tabular-nums leading-none mt-0.5">
                <span
                  className={`w-2 h-2 rounded-full shrink-0 ${
                    !wsConnected ? 'bg-[#D97706]' : 'bg-[var(--zavora-accent)]'
                  }`}
                  aria-hidden="true"
                />
                {!wsConnected ? (
                  <span>Reconnecting...</span>
                ) : partnerReconnecting ? (
                  <span>Stranger reconnecting...</span>
                ) : partnerTyping ? (
                  <span className="text-[var(--zavora-accent)] font-medium">Typing...</span>
                ) : (
                  <span>
                    <strong className="font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
                      {onlineCount.toLocaleString()}
                    </strong>{' '}
                    online
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 3-Dot Menu */}
          <div className="relative shrink-0" ref={menuRef}>
            <button
              type="button"
              onClick={() => setShowMenu((v) => !v)}
              aria-label="Chat menu"
              className="w-9 h-9 rounded-full hover:bg-[#EDF1F2] dark:hover:bg-[#18222B] text-[#0D1B21] dark:text-[#EDF3F5] inline-flex items-center justify-center transition-colors"
            >
              <MoreVertical className="w-5 h-5" />
            </button>

            {showMenu && (
              <div className="absolute right-0 mt-2 w-60 bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-2xl shadow-xl py-2 z-50">
                <button
                  type="button"
                  onClick={() => {
                    if (phase === 'searching') onCancelSearch();
                    else if (phase === 'connected' || phase === 'partner_left' || phase === 'ended') {
                      onEndChat();
                    }
                    setShowMenu(false);
                    onNavigate('/');
                  }}
                  className="w-full px-4 py-2.5 text-left text-sm text-[#0D1B21] dark:text-[#EDF3F5] hover:bg-[#F3F6F6] dark:hover:bg-[#18222B] flex items-center gap-3"
                >
                  <LogOut className="w-4 h-4 text-[#53646B] dark:text-[#8B9FA9]" />
                  Back to home
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMenu(false);
                    onNavigate('/help');
                  }}
                  className="w-full px-4 py-2.5 text-left text-sm text-[#0D1B21] dark:text-[#EDF3F5] hover:bg-[#F3F6F6] dark:hover:bg-[#18222B] flex items-center gap-3"
                >
                  <HelpCircle className="w-4 h-4 text-[var(--zavora-accent)]" />
                  Help Center
                </button>
                {onOpenShare && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowMenu(false);
                      onOpenShare();
                    }}
                    className="w-full px-4 py-2.5 text-left text-sm text-[#0D1B21] dark:text-[#EDF3F5] hover:bg-[#F3F6F6] dark:hover:bg-[#18222B] flex items-center gap-3"
                  >
                    <Share2 className="w-4 h-4 text-[var(--zavora-accent)]" />
                    Share website
                  </button>
                )}

                {phase === 'connected' || phase === 'partner_left' || phase === 'ended' ? (
                  <>
                    {phase === 'connected' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setShowReportModal(true);
                            setShowMenu(false);
                          }}
                          className="w-full px-4 py-2.5 text-left text-sm text-[#C4322B] dark:text-[#F0716A] hover:bg-[#FEF2F2] dark:hover:bg-[#2C1618] flex items-center gap-3"
                        >
                          <Flag className="w-4 h-4" />
                          Report stranger
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowBlockModal(true);
                            setShowMenu(false);
                          }}
                          className="w-full px-4 py-2.5 text-left text-sm text-[#C4322B] dark:text-[#F0716A] hover:bg-[#FEF2F2] dark:hover:bg-[#2C1618] flex items-center gap-3"
                        >
                          <Ban className="w-4 h-4" />
                          Block stranger
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        handleSaveTranscript();
                        setShowMenu(false);
                      }}
                      className="w-full px-4 py-2.5 text-left text-sm text-[#0D1B21] dark:text-[#EDF3F5] hover:bg-[#F3F6F6] dark:hover:bg-[#18222B] flex items-center gap-3"
                    >
                      <Bookmark className="w-4 h-4 text-[#53646B] dark:text-[#8B9FA9]" />
                      Save chat on this phone
                    </button>
                  </>
                ) : null}

                <div className="my-1.5 border-t border-[#EDF1F2] dark:border-[#1C2730]" />

                <button
                  type="button"
                  onClick={onToggleSound}
                  className="w-full px-4 py-2.5 text-left text-sm text-[#0D1B21] dark:text-[#EDF3F5] hover:bg-[#F3F6F6] dark:hover:bg-[#18222B] flex items-center gap-3"
                >
                  {soundEnabled ? (
                    <Volume2 className="w-4 h-4 text-[#53646B] dark:text-[#8B9FA9]" />
                  ) : (
                    <VolumeX className="w-4 h-4 text-[#53646B] dark:text-[#8B9FA9]" />
                  )}
                  Sound: {soundEnabled ? 'on' : 'off'}
                </button>

                <button
                  type="button"
                  onClick={onToggleTheme}
                  className="w-full px-4 py-2.5 text-left text-sm text-[#0D1B21] dark:text-[#EDF3F5] hover:bg-[#F3F6F6] dark:hover:bg-[#18222B] flex items-center justify-between gap-3"
                >
                  <span className="flex items-center gap-3">
                    <Moon className="w-4 h-4 text-[#53646B] dark:text-[#8B9FA9]" />
                    Dark mode
                  </span>
                  <span
                    className={`w-10 h-6 rounded-full p-0.5 transition-colors flex items-center ${
                      theme === 'dark' ? 'bg-[var(--zavora-accent)] justify-end' : 'bg-[#D2DCDE] justify-start'
                    }`}
                  >
                    <span className="w-5 h-5 rounded-full bg-white shadow-sm" />
                  </span>
                </button>
              </div>
            )}
          </div>
        </header>

        {config.subscriptionEnabled && subscription && (
          <div className="mt-2 px-3.5 py-2 rounded-2xl bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] shadow-xs flex items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <Crown className="w-3.5 h-3.5 text-[var(--zavora-accent)] shrink-0" />
              {subscription.active ? (
                <span className="truncate text-[#0D1B21] dark:text-[#EDF3F5]">
                  <strong>Unlimited</strong> · expires in{' '}
                  <span className="font-mono-data">{formatCountdown(subscription.expiresAt, nowTick)}</span>
                </span>
              ) : (
                <span className="truncate text-[#0D1B21] dark:text-[#EDF3F5]">
                  <strong className="font-mono-data">
                    {Math.max(0, subscription.dailyLimit - subscription.messagesUsedToday)}/{subscription.dailyLimit}
                  </strong>{' '}
                  free left · resets in{' '}
                  <span className="font-mono-data">{formatCountdown(subscription.resetAt, nowTick)}</span>
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => setShowSubModal(true)}
              className="h-7 px-3 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] text-white text-[11px] font-semibold shrink-0"
            >
              {subscription.active ? 'Extend' : subscription.pendingPayment ? 'Pending' : 'Subscribe'}
            </button>
          </div>
        )}

        {activeChatNotice && (
          <div className="mt-2 px-3 py-1.5 rounded-xl text-xs text-center bg-white/90 dark:bg-[#121A21]/90 border border-[#DEE5E7] dark:border-[#22303B]">
            <span className="font-semibold">{activeChatNotice.title}:</span> {activeChatNotice.body}
          </div>
        )}

        {savedNotice && (
          <div className="mt-2 px-3 py-1.5 rounded-xl text-xs text-center bg-[var(--zavora-accent)] text-white">
            Chat saved locally to your device.
          </div>
        )}
      </div>

      {/* Scrollable Message Area */}
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 sm:px-5 py-3">
        <div className="max-w-3xl mx-auto min-h-full flex flex-col">
          {/* Searching State */}
          {phase === 'searching' && (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4">
              <div className="w-16 h-16 rounded-2xl bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] shadow-sm flex items-center justify-center animate-zavora-breathe mb-5">
                <BrandMark preset={config.logoPreset} logoUrl={config.logoUrl} size={34} />
              </div>
              <h2 className="font-display text-xl font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
                Looking for someone online...
              </h2>
              <p className="mt-2 text-xs sm:text-sm text-[#53646B] dark:text-[#8B9FA9] max-w-xs">
                Waiting <span className="font-mono-data">{waitingSeconds}s</span>
                {preferences.scope === 'region' ? ` · Only ${config.defaultRegionName}` : ' · Worldwide'}
                {preferences.interests.length > 0 ? ` · ${preferences.interests.length} interests` : ''}
              </p>
              <button
                type="button"
                onClick={() => {
                  onCancelSearch();
                  onNavigate('/start');
                }}
                className="mt-6 h-10 px-5 rounded-full bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] text-sm font-medium text-[#0D1B21] dark:text-[#EDF3F5]"
              >
                Cancel
              </button>
            </div>
          )}

          {/* Idle State */}
          {phase === 'idle' && (
            <div className="flex-1 flex flex-col items-center justify-center text-center py-12 px-4">
              <div className="bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-3xl p-7 max-w-sm w-full shadow-sm">
                <h2 className="font-display text-xl font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
                  Ready to meet someone?
                </h2>
                <p className="mt-2 text-xs text-[#53646B] dark:text-[#8B9FA9]">
                  {statusNotice || 'Chats are anonymous and deleted when you both leave.'}
                </p>
                <div className="mt-5 flex gap-2.5">
                  <button
                    type="button"
                    onClick={() => onNavigate('/')}
                    className="flex-1 h-10 rounded-full bg-[#EDF1F2] dark:bg-[#18222B] text-sm font-medium"
                  >
                    Home
                  </button>
                  <button
                    type="button"
                    onClick={onStartMatching}
                    className="flex-1 h-10 rounded-full bg-[var(--zavora-accent)] text-white text-sm font-semibold"
                  >
                    Find stranger
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Active or Finished Message Stream */}
          {(phase === 'connected' || phase === 'partner_left' || phase === 'ended') && (
            <div className="flex-1 space-y-2.5 pb-4">
              {/* Shared University / Interests quiet header */}
              {(sharedUniversity || sharedInterests.length > 0) && (
                <div className="flex flex-col items-center gap-1.5 pb-2">
                  {sharedUniversity && (
                    <span className="px-3 py-1 rounded-full bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] text-xs font-medium">
                      Both from {sharedUniversity}
                    </span>
                  )}
                  {sharedInterests.length > 0 && (
                    <p className="text-xs text-[#53646B] dark:text-[#8B9FA9] text-center">
                      Shared interests:{' '}
                      {sharedInterests
                        .map((id) => INTEREST_LABEL_MAP.get(id)?.label || id)
                        .join(', ')}
                    </p>
                  )}
                </div>
              )}

              {messages.map((msg) => {
                if (msg.sender === 'system') {
                  return (
                    <div key={msg.id} className="flex justify-center py-2">
                      <p className="text-xs sm:text-[13px] text-center text-[#53646B] dark:text-[#8B9FA9] max-w-md px-3">
                        {msg.body}
                      </p>
                    </div>
                  );
                }

                const isSelf = msg.sender === 'self';
                const reactionEntries = Object.entries(msg.reactions);

                return (
                  <div
                    key={msg.id}
                    className={`group flex flex-col animate-zavora-pop ${isSelf ? 'items-end' : 'items-start'}`}
                  >
                    {!isSelf && (partnerDisplayName || partnerIsVerified) && (
                      <div className={`flex items-center gap-1 mb-1 text-[11px] font-semibold text-[#0D1B21] dark:text-[#EDF3F5] ${partnerAvatarUrl ? 'pl-8' : 'pl-1'}`}>
                        <span>{partnerDisplayName || 'Stranger'}</span>
                        {partnerIsVerified && (
                          <VerifiedBadge size={13} title={partnerDisplayName ? `Verified ${partnerDisplayName}` : 'Verified Admin'} />
                        )}
                      </div>
                    )}
                    <div
                      className={`flex items-end gap-1.5 max-w-[85%] sm:max-w-[72%] ${
                        isSelf ? 'flex-row-reverse' : 'flex-row'
                      }`}
                    >
                      {!isSelf && partnerAvatarUrl && (
                        <img
                          src={partnerAvatarUrl}
                          alt={partnerDisplayName || 'Admin'}
                          className="w-6 h-6 rounded-full object-cover border border-[#DEE5E7] dark:border-[#22303B] shrink-0 mb-0.5"
                        />
                      )}
                      <div
                        className={`rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed break-words whitespace-pre-wrap shadow-[0_2px_8px_rgba(13,27,33,0.04)] ${
                          isSelf
                            ? msg.status === 'blocked'
                              ? 'bg-[#FEF2F2] dark:bg-[#2C1618] text-[#9B2C2C] dark:text-[#F89E9A] border border-[#F5C2C0] dark:border-[#5D292C]'
                              : 'bg-[var(--zavora-accent)] text-white rounded-br-sm'
                            : 'bg-white dark:bg-[#121A21] text-[#0D1B21] dark:text-[#EDF3F5] border border-[#DEE5E7] dark:border-[#22303B] rounded-bl-sm'
                        }`}
                      >
                        {msg.replyTo && (
                          <div
                            className={`mb-1.5 px-2.5 py-1 rounded-lg text-xs truncate ${
                              isSelf
                                ? 'bg-white/15 text-white/90'
                                : 'bg-[#F3F6F6] dark:bg-[#18222B] text-[#53646B] dark:text-[#8B9FA9]'
                            }`}
                          >
                            <span className="font-medium mr-1">
                              {msg.replyTo.sender === 'self' ? 'You:' : `${partnerDisplayName || 'Stranger'}:`}
                            </span>
                            {msg.replyTo.snippet}
                          </div>
                        )}
                        <p>{msg.body}</p>
                      </div>

                      {phase === 'connected' && msg.status !== 'blocked' && (
                        <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-0.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setActiveReactMsgId(activeReactMsgId === msg.id ? null : msg.id)
                            }
                            aria-label="React"
                            className="w-7 h-7 rounded-full hover:bg-white dark:hover:bg-[#18222B] text-[#53646B] inline-flex items-center justify-center"
                          >
                            <Smile className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setReplyTarget({
                                id: msg.id,
                                snippet: msg.body.slice(0, 72),
                                sender: msg.sender === 'self' ? 'self' : 'stranger',
                              })
                            }
                            aria-label="Reply"
                            className="w-7 h-7 rounded-full hover:bg-white dark:hover:bg-[#18222B] text-[#53646B] inline-flex items-center justify-center"
                          >
                            <Reply className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopy(msg.id, msg.body)}
                            aria-label="Copy"
                            className="w-7 h-7 rounded-full hover:bg-white dark:hover:bg-[#18222B] text-[#53646B] inline-flex items-center justify-center"
                          >
                            {copiedId === msg.id ? (
                              <Check className="w-3.5 h-3.5 text-[var(--zavora-accent)]" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      )}
                    </div>

                    {activeReactMsgId === msg.id && (
                      <div className="mt-1 flex items-center gap-1 px-2 py-1 rounded-full bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] shadow-md">
                        {QUICK_REACTIONS.map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => {
                              onToggleReaction(msg.id, emoji);
                              setActiveReactMsgId(null);
                            }}
                            className="w-7 h-7 rounded-full hover:bg-[#EDF1F2] dark:hover:bg-[#18222B] text-sm"
                          >
                            {emoji}
                          </button>
                        ))}
                      </div>
                    )}

                    <div
                      className={`mt-1 flex items-center gap-1.5 px-1 text-[11px] text-[#53646B] dark:text-[#8B9FA9] ${
                        isSelf ? 'justify-end' : 'justify-start'
                      }`}
                    >
                      {reactionEntries.map(([emoji, users]) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => onToggleReaction(msg.id, emoji)}
                          className="px-1.5 py-0.5 rounded-full bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] text-[11px] tabular-nums"
                        >
                          {emoji} {users.length}
                        </button>
                      ))}
                      <span className="font-mono-data">{formatTime(msg.createdAt)}</span>
                      {isSelf && msg.status && msg.status !== 'blocked' && (
                        <span>
                          {msg.status === 'sending' && <Loader2 className="w-3 h-3 animate-spin" />}
                          {msg.status === 'sent' && <Check className="w-3 h-3" />}
                          {msg.status === 'delivered' && <CheckCheck className="w-3 h-3" />}
                          {msg.status === 'read' && (
                            <CheckCheck className="w-3 h-3 text-[var(--zavora-accent)]" />
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}

              {partnerTyping && phase === 'connected' && (
                <div className="flex items-start">
                  <div className="px-4 py-2 rounded-2xl rounded-bl-sm bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] text-xs text-[#53646B] dark:text-[#8B9FA9]">
                    Stranger is typing...
                  </div>
                </div>
              )}

              {/* Chat Over Card matching screenshot */}
              {(phase === 'partner_left' || phase === 'ended') && (
                <div className="pt-4 pb-2 flex justify-center">
                  <div className="w-full max-w-xs bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-3xl p-5 text-center shadow-sm">
                    <h3 className="font-display text-lg font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
                      Chat over.
                    </h3>
                    <p className="mt-1 text-xs text-[#53646B] dark:text-[#8B9FA9]">
                      {statusNotice || 'This chat was cleared from server memory.'}
                    </p>
                    <div className="mt-4 flex gap-2.5">
                      <button
                        type="button"
                        onClick={() => onNavigate('/')}
                        className="flex-1 h-10 rounded-full bg-[#EDF1F2] dark:bg-[#18222B] text-sm font-medium text-[#0D1B21] dark:text-[#EDF3F5]"
                      >
                        Home
                      </button>
                      <button
                        type="button"
                        onClick={onNextStranger}
                        className="flex-1 h-10 rounded-full bg-[var(--zavora-accent)] text-white text-sm font-semibold"
                      >
                        New chat
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div ref={endRef} />
            </div>
          )}
        </div>
      </main>

      {/* Floating Bottom Composer Bar */}
      {(phase === 'connected' || phase === 'partner_left' || phase === 'ended') && (() => {
        const enabledGames = (config.chatGames || []).filter((g) => {
          if (!g.enabled) return false;
          if (g.type === 'would_you_rather') return Boolean(config.pollsEnabled || config.gamesEnabled);
          return Boolean(config.gamesEnabled);
        });
        const visibleUploadedGames =
          config.playableGamesEnabled === false ? [] : uploadedGames;
        const hasFunMenu =
          phase === 'connected' &&
          (Boolean(config.icebreakersEnabled) ||
            enabledGames.length > 0 ||
            visibleUploadedGames.length > 0);
        return (
        <div className="shrink-0 px-3 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))] max-w-3xl w-full mx-auto">
          {activeUploadedGame && phase === 'connected' && (
            <div className="mb-2 bg-white dark:bg-[#121A21] border border-[var(--zavora-accent)]/45 rounded-2xl overflow-hidden shadow-[0_10px_28px_rgba(13,27,33,0.12)] animate-zavora-pop">
              <div className="px-3.5 py-2.5 border-b border-[#EDF1F2] dark:border-[#1C2730] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-lg leading-none shrink-0">{activeUploadedGame.emoji}</span>
                  <div className="min-w-0">
                    <h3 className="font-display text-sm font-semibold text-[#0D1B21] dark:text-[#EDF3F5] truncate">
                      {activeUploadedGame.title}
                    </h3>
                    <p className="text-[10px] text-[var(--zavora-accent)] font-medium truncate">
                      Playing together · Exit closes for both
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {!activeUploadedGame.locked && activeUploadedGame.kind !== 'apk' && (
                    <>
                      <button
                        type="button"
                        onClick={() => setIframeReloadKey((k) => k + 1)}
                        aria-label="Reload game"
                        title="Reload game"
                        className="w-7 h-7 rounded-full hover:bg-[#EDF1F2] dark:hover:bg-[#18222B] text-[#53646B] dark:text-[#8B9FA9] inline-flex items-center justify-center"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                      {activeUploadedGame.kind === 'url' && activeUploadedGame.fileUrl && (
                        <a
                          href={activeUploadedGame.fileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label="Open game in new tab"
                          title="Open in new tab"
                          className="w-7 h-7 rounded-full hover:bg-[#EDF1F2] dark:hover:bg-[#18222B] text-[#53646B] dark:text-[#8B9FA9] inline-flex items-center justify-center"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => setUploadedGameExpanded((v) => !v)}
                        aria-label={uploadedGameExpanded ? 'Shrink game view' : 'Expand game view'}
                        title={uploadedGameExpanded ? 'Shrink' : 'Expand'}
                        className="w-7 h-7 rounded-full hover:bg-[#EDF1F2] dark:hover:bg-[#18222B] text-[#53646B] dark:text-[#8B9FA9] inline-flex items-center justify-center"
                      >
                        {uploadedGameExpanded ? (
                          <Minimize2 className="w-3.5 h-3.5" />
                        ) : (
                          <Maximize2 className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => onLeaveUploadedGame?.()}
                    aria-label="Exit game for both users"
                    title="Exit game"
                    className="h-7 px-2.5 rounded-full bg-rose-50 dark:bg-rose-950/50 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/50 text-[11px] font-semibold inline-flex items-center gap-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    Exit
                  </button>
                </div>
              </div>

              {activeUploadedGame.locked ? (
                <div className="p-4 text-center space-y-2.5">
                  <div className="w-10 h-10 mx-auto rounded-2xl bg-[#FEF3C7] text-[#B45309] inline-flex items-center justify-center">
                    <Crown className="w-5 h-5" />
                  </div>
                  <p className="text-xs text-[#53646B] dark:text-[#8B9FA9]">
                    Stranger started <strong className="text-[#0D1B21] dark:text-[#EDF3F5]">{activeUploadedGame.title}</strong>. Active subscription is required to join.
                  </p>
                  {config.subscriptionEnabled && (
                    <button
                      type="button"
                      onClick={() => setShowSubModal(true)}
                      className="h-9 px-5 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] text-white text-xs font-semibold"
                    >
                      Upgrade to unlock
                    </button>
                  )}
                </div>
              ) : activeUploadedGame.kind === 'apk' ? (
                <div className="p-4 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] text-[10px] font-bold">
                      APK
                    </span>
                    {activeUploadedGame.fileSizeBytes > 0 && (
                      <span className="text-[11px] text-[#53646B] dark:text-[#8B9FA9]">
                        {formatBytes(activeUploadedGame.fileSizeBytes)}
                      </span>
                    )}
                    <span className="text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                      Download disabled
                    </span>
                  </div>
                  <p className="text-xs leading-relaxed text-[#53646B] dark:text-[#8B9FA9]">
                    Android <span className="font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">.apk</span> ফাইল সরাসরি ওয়েব ব্রাউজারে চালানো যায় না এবং ডাউনলোড বন্ধ রাখা হয়েছে। চ্যাটে সরাসরি একসাথে খেলার জন্য অ্যাডমিন প্যানেল থেকে <span className="font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">HTML5 (.html)</span> গেম অথবা ওয়েব গেমের লিংক আপলোড করুন।
                  </p>
                </div>
              ) : (
                <div>
                  <div
                    className={`w-full bg-black transition-[height] duration-200 ${
                      uploadedGameExpanded ? 'h-[60dvh]' : 'h-[300px] sm:h-[360px]'
                    }`}
                  >
                    <iframe
                      key={`${activeUploadedGame.id}_${iframeReloadKey}`}
                      src={
                        activeUploadedGame.kind === 'url'
                          ? activeUploadedGame.fileUrl
                          : apiUrl(activeUploadedGame.fileUrl)
                      }
                      title={activeUploadedGame.title}
                      sandbox={
                        activeUploadedGame.kind === 'url'
                          ? 'allow-scripts allow-same-origin allow-pointer-lock allow-popups allow-forms allow-orientation-lock'
                          : 'allow-scripts allow-pointer-lock allow-popups allow-forms'
                      }
                      allow="fullscreen; autoplay; gamepad; clipboard-read; clipboard-write; accelerometer; gyroscope"
                      referrerPolicy="no-referrer"
                      className="w-full h-full border-0"
                      allowFullScreen
                    />
                  </div>
                  {activeUploadedGame.kind === 'url' && activeUploadedGame.fileUrl && (
                    <div className="px-3 py-1.5 bg-[#F8FAFA] dark:bg-[#0D1419] border-t border-[#EDF1F2] dark:border-[#1C2730] flex items-center justify-between gap-2 text-[10px] text-[#53646B] dark:text-[#8B9FA9]">
                      <span className="truncate">
                        If the site blocks embedding, open it directly in a new tab.
                      </span>
                      <a
                        href={activeUploadedGame.fileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-semibold text-[var(--zavora-accent)] hover:underline inline-flex items-center gap-0.5 shrink-0"
                      >
                        Open
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeGame && phase === 'connected' && (
            <ChatGameCard
              game={activeGame}
              onAccept={() => onAcceptGame?.()}
              onDecline={() => onDeclineGame?.()}
              onClose={() => onCloseGame?.()}
              onMove={(p) => onMoveGame?.(p)}
              onRematch={() => onRematchGame?.()}
            />
          )}

          {showFunMenu && hasFunMenu && (
            <div className="mb-1.5 p-3 rounded-2xl border border-[#DEE5E7] dark:border-[#22303B] bg-white dark:bg-[#121A21] shadow-lg space-y-2.5 animate-zavora-pop">
              <div className="flex items-center justify-between">
                <span className="font-display text-xs font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
                  Fun &amp; 2-Player Games
                </span>
                <button
                  type="button"
                  onClick={() => setShowFunMenu(false)}
                  aria-label="Close games menu"
                  className="w-6 h-6 rounded-full hover:bg-[#EDF1F2] dark:hover:bg-[#18222B] inline-flex items-center justify-center text-[#53646B]"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {config.icebreakersEnabled && (
                <button
                  type="button"
                  onClick={() => {
                    onSendIcebreaker?.();
                    setShowFunMenu(false);
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--zavora-accent-soft)] border border-[var(--zavora-accent)]/25 text-left flex items-center justify-between gap-2 hover:opacity-90"
                >
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--zavora-accent)]">
                    <Sparkles className="w-3.5 h-3.5" />
                    Send random Icebreaker question
                  </span>
                  {config.icebreakersPremiumOnly && (
                    <span className="px-1.5 py-0.5 rounded-full bg-[#FEF3C7] text-[#B45309] text-[10px] font-semibold inline-flex items-center gap-0.5">
                      <Crown className="w-2.5 h-2.5" />
                      PRO
                    </span>
                  )}
                </button>
              )}

              {enabledGames.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-[190px] overflow-y-auto">
                  {enabledGames.map((g) => {
                    const isPro =
                      g.premiumOnly ||
                      (g.type === 'would_you_rather'
                        ? Boolean(config.pollsPremiumOnly)
                        : Boolean(config.gamesPremiumOnly));
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          onInviteGame?.(g.id);
                          setShowFunMenu(false);
                        }}
                        className="p-2.5 rounded-xl bg-[#F3F6F6] dark:bg-[#0A0F13] border border-[#DEE5E7] dark:border-[#22303B] hover:border-[var(--zavora-accent)] text-left flex items-center gap-2.5 transition-colors"
                      >
                        <span className="text-lg leading-none shrink-0">{g.emoji}</span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs font-semibold text-[#0D1B21] dark:text-[#EDF3F5] truncate">
                              {g.title}
                            </span>
                            {isPro && (
                              <span className="px-1 py-0.2 rounded-full bg-[#FEF3C7] text-[#B45309] text-[9px] font-semibold inline-flex items-center gap-0.5 shrink-0">
                                <Crown className="w-2.5 h-2.5" />
                                PRO
                              </span>
                            )}
                          </div>
                          {g.description && (
                            <p className="text-[10px] text-[#53646B] dark:text-[#8B9FA9] truncate">
                              {g.description}
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {visibleUploadedGames.length > 0 && (
                <div className="pt-2 border-t border-[#EDF1F2] dark:border-[#1C2730] space-y-1.5">
                  <div className="flex items-center justify-between px-0.5">
                    <span className="text-[11px] font-semibold text-[#53646B] dark:text-[#8B9FA9]">
                      Games &amp; APKs (Play together)
                    </span>
                    <span className="text-[10px] text-[var(--zavora-accent)] font-medium">
                      Auto-join
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-[180px] overflow-y-auto">
                    {visibleUploadedGames.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          setShowFunMenu(false);
                          if (g.locked) {
                            setShowSubModal(true);
                            return;
                          }
                          onJoinUploadedGame?.(g.id);
                        }}
                        className="p-2.5 rounded-xl bg-[#F3F6F6] dark:bg-[#0A0F13] border border-[#DEE5E7] dark:border-[#22303B] hover:border-[var(--zavora-accent)] text-left flex items-center gap-2.5 transition-colors"
                      >
                        <span className="text-lg leading-none shrink-0">{g.emoji}</span>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1">
                            <span className="text-xs font-semibold text-[#0D1B21] dark:text-[#EDF3F5] truncate">
                              {g.title}
                            </span>
                            {g.kind === 'apk' ? (
                              <span className="px-1 py-0.5 rounded bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] text-[9px] font-bold shrink-0">
                                APK
                              </span>
                            ) : g.kind === 'url' ? (
                              <span className="px-1 py-0.5 rounded bg-sky-500/10 text-sky-600 dark:text-sky-400 text-[9px] font-bold inline-flex items-center gap-0.5 shrink-0">
                                <Globe className="w-2.5 h-2.5" />
                                WEB
                              </span>
                            ) : (
                              <span className="px-1 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[9px] font-bold shrink-0">
                                HTML5
                              </span>
                            )}
                            {(g.premiumOnly || g.locked) && (
                              <span className="px-1 py-0.5 rounded-full bg-[#FEF3C7] text-[#B45309] text-[9px] font-semibold inline-flex items-center gap-0.5 shrink-0">
                                <Crown className="w-2.5 h-2.5" />
                                PRO
                              </span>
                            )}
                          </div>
                          {g.description && (
                            <p className="text-[10px] text-[#53646B] dark:text-[#8B9FA9] truncate">
                              {g.description}
                            </p>
                          )}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {replyTarget && phase === 'connected' && (
            <div className="mb-1.5 px-3.5 py-2 rounded-2xl bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] flex items-center justify-between gap-2 text-xs shadow-sm">
              <p className="truncate text-[#53646B] dark:text-[#8B9FA9]">
                Replying to{' '}
                <span className="font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
                  {replyTarget.sender === 'self' ? 'yourself' : 'Stranger'}
                </span>
                : {replyTarget.snippet}
              </p>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                aria-label="Cancel reply"
              >
                <X className="w-3.5 h-3.5 text-[#53646B]" />
              </button>
            </div>
          )}

          {showEmoji && phase === 'connected' && (
            <div className="mb-1.5 p-2.5 rounded-2xl border border-[#DEE5E7] dark:border-[#22303B] bg-white dark:bg-[#121A21] shadow-lg grid grid-cols-8 gap-1">
              {EMOJI_PALETTE.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    handleInputChange(draft + emoji);
                    inputRef.current?.focus();
                  }}
                  className="h-9 rounded-lg hover:bg-[#F3F6F6] dark:hover:bg-[#18222B] text-lg"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          <div className="w-full min-w-0 bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-full p-1.5 shadow-[0_8px_28px_rgba(13,27,33,0.08)] flex items-center gap-1.5 sm:gap-2 overflow-hidden">
            <button
              type="button"
              onClick={onNextStranger}
              className="h-10 sm:h-11 px-3 sm:px-5 rounded-full bg-[#0D1B21] dark:bg-[#EDF3F5] text-white dark:text-[#0D1B21] text-xs sm:text-sm font-semibold shrink-0 hover:opacity-90 transition-opacity"
            >
              Next
            </button>

            <div className="flex-1 min-w-0 flex items-center bg-[#F3F6F6] dark:bg-[#0A0F13] rounded-full pl-3 sm:pl-3.5 pr-1 min-h-[40px] sm:min-h-[44px]">
              <input
                ref={inputRef}
                type="text"
                disabled={phase !== 'connected'}
                value={draft}
                onChange={(e) => handleInputChange(e.target.value)}
                onFocus={() => {
                  window.setTimeout(() => {
                    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
                  }, 120);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSend();
                  }
                }}
                placeholder="Type a message"
                className="flex-1 min-w-0 w-full bg-transparent text-[15px] text-[#0D1B21] dark:text-[#EDF3F5] placeholder:text-[#7A8C94] focus:outline-none disabled:opacity-60"
              />
              {hasFunMenu && (
                <button
                  type="button"
                  onClick={() => {
                    setShowFunMenu((v) => !v);
                    setShowEmoji(false);
                  }}
                  aria-label="Games and icebreakers"
                  title="Games & fun"
                  className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full inline-flex items-center justify-center shrink-0 transition-colors ${
                    showFunMenu
                      ? 'bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)]'
                      : 'text-[#53646B] dark:text-[#8B9FA9] hover:text-[var(--zavora-accent)]'
                  }`}
                >
                  <Gamepad2 className="w-4 h-4" />
                </button>
              )}
              {phase === 'connected' && (
                <button
                  type="button"
                  onClick={() => {
                    setShowEmoji((v) => !v);
                    setShowFunMenu(false);
                  }}
                  aria-label="Emoji"
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-full text-[#53646B] dark:text-[#8B9FA9] hover:text-[#0D1B21] dark:hover:text-[#EDF3F5] inline-flex items-center justify-center shrink-0"
                >
                  <Smile className="w-4 h-4" />
                </button>
              )}
              {config.maxMessageLength > 0 && draft.length > config.maxMessageLength * 0.75 && (
                <span className="font-mono-data text-[10px] text-[#53646B] pr-1 shrink-0">
                  {config.maxMessageLength - draft.length}
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={phase !== 'connected' || !draft.trim()}
              onClick={handleSend}
              aria-label="Send message"
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-45 text-white inline-flex items-center justify-center shrink-0 transition-colors"
            >
              <Send className="w-4 h-4" />
            </button>
          </div>
        </div>
        );
      })()}

      {/* Block Stranger Modal */}
      {showBlockModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="max-w-sm w-full bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-3xl p-6">
            <h3 className="font-display text-lg font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
              Block this stranger?
            </h3>
            <p className="mt-2 text-sm text-[#53646B] dark:text-[#8B9FA9] leading-relaxed">
              This ends the chat immediately and prevents matching with this person again during your session.
            </p>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowBlockModal(false)}
                className="h-10 px-4 rounded-full bg-[#EDF1F2] dark:bg-[#18222B] text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onBlockStranger();
                  setShowBlockModal(false);
                }}
                className="h-10 px-5 rounded-full bg-[#C4322B] text-white text-sm font-semibold"
              >
                Block
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {showReportModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-3xl p-6">
            <h3 className="font-display text-lg font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
              Report stranger
            </h3>
            <p className="mt-1.5 text-xs text-[#53646B] dark:text-[#8B9FA9] leading-relaxed">
              Reporting retains up to the last 50 messages for {config.reportRetentionDays} days for safety review and ends the match immediately.
            </p>
            <div className="mt-4 space-y-3">
              <select
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-[#DEE5E7] dark:border-[#22303B] bg-[#F3F6F6] dark:bg-[#0A0F13] text-sm"
              >
                {REPORT_REASONS.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
              <textarea
                rows={3}
                value={reportDetails}
                onChange={(e) => setReportDetails(e.target.value.slice(0, 500))}
                placeholder="Optional details..."
                className="w-full p-3 rounded-xl border border-[#DEE5E7] dark:border-[#22303B] bg-[#F3F6F6] dark:bg-[#0A0F13] text-sm resize-none"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="h-10 px-4 rounded-full bg-[#EDF1F2] dark:bg-[#18222B] text-sm font-medium"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onReportStranger(reportReason, reportDetails);
                  setShowReportModal(false);
                  setReportDetails('');
                }}
                className="h-10 px-5 rounded-full bg-[#C4322B] text-white text-sm font-semibold"
              >
                Submit report
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Centered Red AI Voice Warning Modal */}
      {chatWarning && (
        <div className="fixed inset-0 z-[70] bg-red-950/65 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="max-w-sm w-full bg-white dark:bg-[#190C0E] border-2 border-[#DC2626] rounded-3xl p-6 text-center shadow-[0_24px_60px_rgba(220,38,38,0.4)] animate-zavora-pop">
            <div className="relative w-16 h-16 mx-auto mb-3.5">
              {chatWarning.aiAvatar || config.aiAssistantAvatar ? (
                <img
                  src={chatWarning.aiAvatar || config.aiAssistantAvatar}
                  alt={chatWarning.aiName || config.aiAssistantName}
                  className="w-16 h-16 rounded-full object-cover border-[3px] border-[#DC2626] shadow-md"
                />
              ) : (
                <div className="w-16 h-16 rounded-full bg-[#DC2626] text-white flex items-center justify-center shadow-md">
                  <AlertTriangle className="w-8 h-8" />
                </div>
              )}
              <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#DC2626] text-white flex items-center justify-center border-2 border-white dark:border-[#190C0E]">
                <AlertTriangle className="w-3 h-3" />
              </span>
            </div>

            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#DC2626] text-white text-[11px] font-bold uppercase tracking-wider">
              <AlertTriangle className="w-3 h-3" />
              {chatWarning.isBanning
                ? 'Warning • Device Banned'
                : `Red Warning ${chatWarning.warnings}/${chatWarning.threshold}`}
            </div>

            <h3 className="mt-2.5 font-display text-lg font-bold text-[#991B1B] dark:text-[#FCA5A5]">
              {chatWarning.aiName || config.aiAssistantName || 'AI Safety Guard'}
            </h3>

            <p className="mt-2 text-sm font-medium leading-relaxed text-[#0D1B21] dark:text-[#FDE8E8]">
              {chatWarning.message}
            </p>

            {chatWarning.reason && (
              <p className="mt-2.5 px-3 py-2 rounded-xl bg-[#FEF2F2] dark:bg-[#2F1316] border border-[#DC2626]/30 text-xs text-[#991B1B] dark:text-[#FCA5A5]">
                {chatWarning.reason}
              </p>
            )}

            {chatWarning.voiceEnabled && (
              <div className="mt-3 inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FEE2E2] dark:bg-[#3A161A] text-[#B91C1C] dark:text-[#FCA5A5] text-[11px] font-semibold">
                <Volume2 className={`w-3.5 h-3.5 ${chatWarning.speaking ? 'animate-pulse' : ''}`} />
                {chatWarning.speaking ? 'AI Voice Warning Speaking...' : 'AI Voice Warning Played'}
              </div>
            )}

            {!chatWarning.isBanning ? (
              <button
                type="button"
                onClick={() => onDismissWarning?.()}
                className="mt-5 w-full h-10 rounded-full bg-[#DC2626] hover:bg-[#B91C1C] text-white text-sm font-semibold transition-colors"
              >
                I understand
              </button>
            ) : (
              <p className="mt-4 text-xs font-semibold text-[#DC2626] dark:text-[#F87171]">
                This device is being permanently blocked...
              </p>
            )}
          </div>
        </div>
      )}

      {config.subscriptionEnabled && (
        <SubscriptionModal
          open={showSubModal}
          config={config}
          subscription={subscription}
          onSubmit={onSubscribe}
          onClose={() => setShowSubModal(false)}
        />
      )}
    </div>
  );
}
