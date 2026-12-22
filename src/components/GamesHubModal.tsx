import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Crown,
  Download,
  ExternalLink,
  Gamepad2,
  Loader2,
  Lock,
  Play,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import type { PublicBootstrap, UploadedGameItem } from '../../shared/types.js';
import { apiUrl, parseJsonSafe } from '../lib/api.js';

interface GamesHubModalProps {
  open: boolean;
  config: PublicBootstrap['config'];
  onClose: () => void;
  onOpenUpgrade?: () => void;
}

type ActiveBuiltin = 'memory' | 'reaction' | 'quiz' | null;

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// ==========================================
// Built-in Mini-Game 1: Memory Flip
// ==========================================
const MEMORY_EMOJIS = ['🚀', '🎧', '🌙', '⚡', '🎯', '🍩'];

function MemoryFlipGame() {
  const buildDeck = () =>
    [...MEMORY_EMOJIS, ...MEMORY_EMOJIS]
      .sort(() => Math.random() - 0.5)
      .map((emoji, idx) => ({ id: idx, emoji, flipped: false, matched: false }));

  const [cards, setCards] = useState(buildDeck);
  const [selected, setSelected] = useState<number[]>([]);
  const [moves, setMoves] = useState(0);

  const won = cards.every((c) => c.matched);

  const flip = (idx: number) => {
    if (selected.length === 2) return;
    if (cards[idx].flipped || cards[idx].matched) return;
    const nextCards = cards.map((c, i) => (i === idx ? { ...c, flipped: true } : c));
    const nextSel = [...selected, idx];
    setCards(nextCards);
    setSelected(nextSel);

    if (nextSel.length === 2) {
      setMoves((m) => m + 1);
      const [a, b] = nextSel;
      if (nextCards[a].emoji === nextCards[b].emoji) {
        window.setTimeout(() => {
          setCards((prev) => prev.map((c, i) => (i === a || i === b ? { ...c, matched: true } : c)));
          setSelected([]);
        }, 250);
      } else {
        window.setTimeout(() => {
          setCards((prev) => prev.map((c, i) => (i === a || i === b ? { ...c, flipped: false } : c)));
          setSelected([]);
        }, 650);
      }
    }
  };

  const reset = () => {
    setCards(buildDeck());
    setSelected([]);
    setMoves(0);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-[#53646B] dark:text-[#8B9FA9]">
          Moves: <strong className="text-[#0D1B21] dark:text-[#EDF3F5] tabular-nums">{moves}</strong>
        </span>
        <button
          type="button"
          onClick={reset}
          className="h-8 px-3 rounded-full border border-[#DEE5E7] dark:border-[#22303B] text-xs font-medium inline-flex items-center gap-1"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Restart
        </button>
      </div>
      <div className="grid grid-cols-4 gap-2.5">
        {cards.map((card, idx) => (
          <button
            key={card.id}
            type="button"
            onClick={() => flip(idx)}
            className={`aspect-square rounded-2xl text-2xl font-bold flex items-center justify-center transition-all border ${
              card.matched
                ? 'bg-[var(--zavora-accent-soft)] border-[var(--zavora-accent)] scale-[0.97]'
                : card.flipped
                  ? 'bg-white dark:bg-[#18222B] border-[var(--zavora-accent)]/60'
                  : 'bg-[#F3F6F6] dark:bg-[#0A0F13] border-[#DEE5E7] dark:border-[#22303B] hover:border-[var(--zavora-accent)]/50'
            }`}
          >
            {card.flipped || card.matched ? card.emoji : '✦'}
          </button>
        ))}
      </div>
      {won && (
        <div className="rounded-2xl bg-[var(--zavora-accent-soft)] border border-[var(--zavora-accent)]/40 p-3 text-center text-sm font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
          You matched them all in {moves} moves!
        </div>
      )}
    </div>
  );
}

// ==========================================
// Built-in Mini-Game 2: Reaction Rush
// ==========================================
function ReactionRushGame() {
  const [state, setState] = useState<'idle' | 'waiting' | 'ready' | 'done' | 'early'>('idle');
  const [startTs, setStartTs] = useState(0);
  const [ms, setMs] = useState<number | null>(null);
  const [best, setBest] = useState<number | null>(() => {
    try {
      const saved = Number(localStorage.getItem('zavora_reaction_best') || 0);
      return saved > 0 ? saved : null;
    } catch {
      return null;
    }
  });
  const [timerId, setTimerId] = useState<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerId) window.clearTimeout(timerId);
    };
  }, [timerId]);

  const start = () => {
    if (timerId) window.clearTimeout(timerId);
    setState('waiting');
    setMs(null);
    const delay = 1400 + Math.floor(Math.random() * 2400);
    const id = window.setTimeout(() => {
      setStartTs(performance.now());
      setState('ready');
    }, delay);
    setTimerId(id);
  };

  const handleTap = () => {
    if (state === 'idle' || state === 'done' || state === 'early') {
      start();
      return;
    }
    if (state === 'waiting') {
      if (timerId) window.clearTimeout(timerId);
      setState('early');
      return;
    }
    if (state === 'ready') {
      const elapsed = Math.max(1, Math.round(performance.now() - startTs));
      setMs(elapsed);
      setState('done');
      if (!best || elapsed < best) {
        setBest(elapsed);
        try {
          localStorage.setItem('zavora_reaction_best', String(elapsed));
        } catch {
          // ignore
        }
      }
    }
  };

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={handleTap}
        className={`w-full h-52 rounded-3xl flex flex-col items-center justify-center gap-2 text-center px-6 transition-colors border ${
          state === 'ready'
            ? 'bg-[var(--zavora-accent)] text-[#0D1B21] border-[var(--zavora-accent)]'
            : state === 'waiting'
              ? 'bg-[#FEF3C7] dark:bg-[#3A2B0D] text-[#92400E] dark:text-[#FCD34D] border-[#F59E0B]/40'
              : state === 'early'
                ? 'bg-[#FEE2E2] dark:bg-[#361618] text-[#B91C1C] dark:text-[#FCA5A5] border-[#EF4444]/40'
                : 'bg-[#F3F6F6] dark:bg-[#0A0F13] text-[#0D1B21] dark:text-[#EDF3F5] border-[#DEE5E7] dark:border-[#22303B]'
        }`}
      >
        <span className="font-display text-2xl font-bold">
          {state === 'idle' && 'Tap to start'}
          {state === 'waiting' && 'Wait for Aqua...'}
          {state === 'ready' && 'TAP NOW!'}
          {state === 'early' && 'Too early! Tap to retry'}
          {state === 'done' && `${ms} ms`}
        </span>
        <span className="text-xs opacity-80">
          {state === 'done'
            ? 'Tap again to beat your best time!'
            : 'Test your reflex speed right here.'}
        </span>
      </button>
      {best !== null && (
        <p className="text-center text-xs text-[#53646B] dark:text-[#8B9FA9]">
          Best reflex: <strong className="text-[#0D1B21] dark:text-[#EDF3F5] tabular-nums">{best} ms</strong>
        </p>
      )}
    </div>
  );
}

// ==========================================
// Built-in Mini-Game 3: Emoji Quiz
// ==========================================
const QUIZ_ITEMS = [
  { clue: '🏏 🇧🇩 🏆', answer: 'Cricket', options: ['Football', 'Cricket', 'Badminton', 'Tennis'] },
  { clue: '🌧️ ☕ 📖', answer: 'Rainy Day', options: ['Rainy Day', 'Road Trip', 'Gym Time', 'Cinema'] },
  { clue: '🚀 🌕 👨‍🚀', answer: 'Moon Mission', options: ['Ocean Dive', 'Moon Mission', 'Train Ride', 'Camping'] },
  { clue: '🎵 🎧 🌙', answer: 'Night Music', options: ['Morning Walk', 'Cooking', 'Night Music', 'Shopping'] },
  { clue: '🍕 🧀 🔥', answer: 'Hot Pizza', options: ['Ice Cream', 'Hot Pizza', 'Fresh Salad', 'Soup'] },
];

function EmojiQuizGame() {
  const [idx, setIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);

  const done = idx >= QUIZ_ITEMS.length;
  const current = QUIZ_ITEMS[idx];

  const choose = (opt: string) => {
    if (picked) return;
    setPicked(opt);
    if (opt === current.answer) setScore((s) => s + 1);
    window.setTimeout(() => {
      setPicked(null);
      setIdx((i) => i + 1);
    }, 650);
  };

  if (done) {
    return (
      <div className="py-8 text-center space-y-4">
        <p className="text-4xl">🏆</p>
        <p className="font-display text-xl font-bold">
          Score: {score} / {QUIZ_ITEMS.length}
        </p>
        <button
          type="button"
          onClick={() => {
            setIdx(0);
            setScore(0);
            setPicked(null);
          }}
          className="h-10 px-5 rounded-full bg-[var(--zavora-accent)] text-[#0D1B21] text-sm font-bold"
        >
          Play again
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-xs text-[#53646B] dark:text-[#8B9FA9]">
        <span>Question {idx + 1} / {QUIZ_ITEMS.length}</span>
        <span>Score: <strong className="text-[#0D1B21] dark:text-[#EDF3F5]">{score}</strong></span>
      </div>
      <div className="rounded-3xl bg-[#F3F6F6] dark:bg-[#0A0F13] border border-[#DEE5E7] dark:border-[#22303B] py-8 text-center text-4xl tracking-widest">
        {current.clue}
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        {current.options.map((opt) => {
          const isCorrect = opt === current.answer;
          const isPicked = picked === opt;
          return (
            <button
              key={opt}
              type="button"
              onClick={() => choose(opt)}
              className={`h-11 rounded-2xl border text-sm font-semibold transition-colors ${
                picked
                  ? isCorrect
                    ? 'bg-[#DCFCE7] dark:bg-[#13291E] border-[#22C55E] text-[#15803D] dark:text-[#4ADE80]'
                    : isPicked
                      ? 'bg-[#FEE2E2] dark:bg-[#361618] border-[#EF4444] text-[#B91C1C] dark:text-[#FCA5A5]'
                      : 'bg-white dark:bg-[#121A21] border-[#DEE5E7] dark:border-[#22303B] opacity-50'
                  : 'bg-white dark:bg-[#121A21] border-[#DEE5E7] dark:border-[#22303B] hover:border-[var(--zavora-accent)]'
              }`}
            >
              {opt}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ==========================================
// Main Games Hub Modal
// ==========================================
export function GamesHubModal({
  open,
  config,
  onClose,
  onOpenUpgrade,
}: GamesHubModalProps) {
  const [games, setGames] = useState<UploadedGameItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [activeBuiltin, setActiveBuiltin] = useState<ActiveBuiltin>(null);
  const [activeUploaded, setActiveUploaded] = useState<UploadedGameItem | null>(null);

  const fetchGames = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(apiUrl('/api/public/games'), {
        credentials: 'include',
        cache: 'no-store',
      });
      const { data } = await parseJsonSafe<{ enabled?: boolean; games?: UploadedGameItem[] }>(res);
      if (data && Array.isArray(data.games)) {
        setGames(data.games);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      fetchGames();
    } else {
      setActiveBuiltin(null);
      setActiveUploaded(null);
    }
  }, [open, fetchGames]);

  if (!open) return null;

  const isPlaying = Boolean(activeBuiltin || activeUploaded);

  const handleOpenUploaded = (game: UploadedGameItem) => {
    if (game.locked) {
      onOpenUpgrade?.();
      return;
    }
    if (game.kind === 'apk') {
      const link = document.createElement('a');
      link.href = apiUrl(game.fileUrl);
      link.download = `${game.title.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase() || 'game'}.apk`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      fetchGames();
      return;
    }
    setActiveUploaded(game);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Games Hub"
    >
      <div
        className={`w-full bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-[28px] shadow-2xl overflow-hidden flex flex-col animate-zavora-pop ${
          activeUploaded ? 'max-w-3xl h-[86dvh]' : 'max-w-md max-h-[88dvh]'
        }`}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#DEE5E7] dark:border-[#22303B] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            {isPlaying ? (
              <button
                type="button"
                onClick={() => {
                  setActiveBuiltin(null);
                  setActiveUploaded(null);
                }}
                aria-label="Back to games list"
                className="w-8 h-8 rounded-full hover:bg-[#EDF1F2] dark:hover:bg-[#18222B] inline-flex items-center justify-center shrink-0"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            ) : (
              <span className="w-9 h-9 rounded-2xl bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] inline-flex items-center justify-center shrink-0">
                <Gamepad2 className="w-5 h-5" />
              </span>
            )}
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-[#0D1B21] dark:text-[#EDF3F5] truncate">
                {activeUploaded
                  ? `${activeUploaded.emoji} ${activeUploaded.title}`
                  : activeBuiltin === 'memory'
                    ? 'Memory Flip'
                    : activeBuiltin === 'reaction'
                      ? 'Reaction Rush'
                      : activeBuiltin === 'quiz'
                        ? 'Emoji Quiz'
                        : `${config.siteName} Games`}
              </h2>
              {!isPlaying && (
                <p className="text-[11px] text-[#53646B] dark:text-[#8B9FA9]">
                  Play instantly or install Android APKs
                </p>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close games hub"
            className="w-8 h-8 rounded-full hover:bg-[#EDF1F2] dark:hover:bg-[#18222B] text-[#53646B] dark:text-[#8B9FA9] inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        {activeUploaded ? (
          <div className="flex-1 min-h-0 flex flex-col bg-[#0A0F13]">
            <iframe
              title={activeUploaded.title}
              src={activeUploaded.kind === 'url' ? activeUploaded.fileUrl : apiUrl(activeUploaded.fileUrl)}
              sandbox="allow-scripts allow-pointer-lock allow-popups allow-forms"
              className="flex-1 w-full h-full border-0 bg-white"
            />
            {activeUploaded.kind === 'url' && (
              <div className="px-4 py-2 bg-[#121A21] border-t border-[#22303B] flex items-center justify-between text-[11px] text-[#8B9FA9]">
                <span>Playing inside {config.siteName}</span>
                <a
                  href={activeUploaded.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[var(--zavora-accent)] hover:underline"
                >
                  Open full tab
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            )}
          </div>
        ) : activeBuiltin ? (
          <div className="p-5 overflow-y-auto">
            {activeBuiltin === 'memory' && <MemoryFlipGame />}
            {activeBuiltin === 'reaction' && <ReactionRushGame />}
            {activeBuiltin === 'quiz' && <EmojiQuizGame />}
          </div>
        ) : (
          <div className="p-5 overflow-y-auto space-y-5">
            {/* Built-in Instant Games */}
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[#53646B] dark:text-[#8B9FA9] mb-2.5 inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[var(--zavora-accent)]" />
                Instant Mini-Games
              </h3>
              <div className="grid grid-cols-3 gap-2.5">
                {[
                  { id: 'memory' as const, emoji: '🃏', label: 'Memory' },
                  { id: 'reaction' as const, emoji: '⚡', label: 'Reflex' },
                  { id: 'quiz' as const, emoji: '🧩', label: 'Emoji Quiz' },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveBuiltin(item.id)}
                    className="rounded-2xl border border-[#DEE5E7] dark:border-[#22303B] bg-[#F3F6F6] dark:bg-[#0A0F13] hover:border-[var(--zavora-accent)] p-3 flex flex-col items-center gap-1.5 transition-colors"
                  >
                    <span className="text-2xl">{item.emoji}</span>
                    <span className="text-xs font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
                      {item.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Admin Uploaded APK / HTML5 / Web URL Games */}
            <div>
              <div className="flex items-center justify-between mb-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#53646B] dark:text-[#8B9FA9]">
                  Featured Games &amp; APKs
                </h3>
                {loading && <Loader2 className="w-3.5 h-3.5 animate-spin text-[var(--zavora-accent)]" />}
              </div>

              {!config.playableGamesEnabled ? (
                <div className="rounded-2xl border border-[#DEE5E7] dark:border-[#22303B] p-4 text-center text-xs text-[#53646B] dark:text-[#8B9FA9]">
                  Uploaded games are temporarily paused by admin.
                </div>
              ) : games.length === 0 && !loading ? (
                <div className="rounded-2xl border border-dashed border-[#DEE5E7] dark:border-[#22303B] p-5 text-center text-xs text-[#53646B] dark:text-[#8B9FA9]">
                  No uploaded games yet. Try the instant mini-games above while waiting!
                </div>
              ) : (
                <div className="space-y-2.5">
                  {games.map((g) => {
                    const isApk = g.kind === 'apk';
                    return (
                      <div
                        key={g.id}
                        className="rounded-2xl border border-[#DEE5E7] dark:border-[#22303B] bg-[#F8FAFA] dark:bg-[#0D1419] p-3.5 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-11 h-11 rounded-2xl bg-[var(--zavora-accent-soft)] text-2xl inline-flex items-center justify-center shrink-0">
                            {g.emoji}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="text-sm font-semibold text-[#0D1B21] dark:text-[#EDF3F5] truncate">
                                {g.title}
                              </span>
                              <span className="text-[10px] font-mono-data uppercase px-1.5 py-0.5 rounded bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] text-[#53646B] dark:text-[#8B9FA9]">
                                {isApk ? 'APK' : g.kind === 'html' ? 'HTML5' : 'WEB'}
                              </span>
                              {g.premiumOnly && (
                                <span className="px-1.5 py-0.5 rounded-full bg-[#FEF3C7] dark:bg-[#3A2B0D] text-[#B45309] dark:text-[#FCD34D] text-[10px] font-semibold inline-flex items-center gap-0.5">
                                  <Crown className="w-2.5 h-2.5" />
                                  PRO
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[#53646B] dark:text-[#8B9FA9] truncate">
                              {g.description || (isApk ? 'Download & install on Android' : 'Play directly inside website')}
                              {g.fileSizeBytes > 0 ? ` · ${formatBytes(g.fileSizeBytes)}` : ''}
                              {g.downloadCount > 0 ? ` · ${g.downloadCount.toLocaleString()} plays` : ''}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleOpenUploaded(g)}
                          className={`h-9 px-3.5 rounded-full text-xs font-bold inline-flex items-center gap-1.5 shrink-0 ${
                            g.locked
                              ? 'bg-[#FEF3C7] dark:bg-[#3A2B0D] text-[#B45309] dark:text-[#FCD34D] border border-[#F59E0B]/40'
                              : 'bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] text-[#0D1B21]'
                          }`}
                        >
                          {g.locked ? (
                            <>
                              <Lock className="w-3.5 h-3.5" />
                              Unlock
                            </>
                          ) : isApk ? (
                            <>
                              <Download className="w-3.5 h-3.5" />
                              APK
                            </>
                          ) : (
                            <>
                              <Play className="w-3.5 h-3.5" />
                              Play
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              <p className="mt-3 text-[11px] leading-relaxed text-[#53646B] dark:text-[#8B9FA9] text-center">
                HTML5 &amp; web games play directly inside {config.siteName}. Android <code>.apk</code> files download for installation on Android phones.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
