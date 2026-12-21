import { RotateCcw, X } from 'lucide-react';
import type { ActiveGameState } from '../../shared/types.js';

interface ChatGameCardProps {
  game: ActiveGameState;
  onAccept: () => void;
  onDecline: () => void;
  onClose: () => void;
  onMove: (payload: { cell?: number; pick?: string | number }) => void;
  onRematch: () => void;
}

const RPS_OPTIONS: { id: 'rock' | 'paper' | 'scissors'; emoji: string; label: string }[] = [
  { id: 'rock', emoji: '✊', label: 'Rock' },
  { id: 'paper', emoji: '✋', label: 'Paper' },
  { id: 'scissors', emoji: '✌️', label: 'Scissors' },
];

const RPS_MAP: Record<string, string> = {
  rock: '✊ Rock',
  paper: '✋ Paper',
  scissors: '✌️ Scissors',
};

export function ChatGameCard({
  game,
  onAccept,
  onDecline,
  onClose,
  onMove,
  onRematch,
}: ChatGameCardProps) {
  const isPromptCard =
    game.type === 'truth_or_dare' || game.type === 'custom_prompt';

  return (
    <div className="mb-2 bg-white dark:bg-[#121A21] border border-[var(--zavora-accent)]/35 rounded-2xl p-3.5 shadow-[0_8px_24px_rgba(13,27,33,0.08)] animate-zavora-pop">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#EDF1F2] dark:border-[#1C2730]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-lg leading-none shrink-0">{game.emoji}</span>
          <div className="min-w-0">
            <h3 className="font-display text-sm font-semibold text-[#0D1B21] dark:text-[#EDF3F5] truncate">
              {game.title}
            </h3>
            {!isPromptCard && game.type !== 'would_you_rather' && game.status !== 'pending' && (
              <p className="text-[11px] font-mono-data text-[#53646B] dark:text-[#8B9FA9]">
                You {game.scores.me} · {game.scores.stranger} Stranger
                {game.scores.draws > 0 ? ` · ${game.scores.draws} draw` : ''}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close game"
          className="w-7 h-7 rounded-full hover:bg-[#EDF1F2] dark:hover:bg-[#18222B] text-[#53646B] inline-flex items-center justify-center shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Pending Invite */}
      {game.status === 'pending' && (
        <div className="pt-3 text-center">
          {game.initiatedByMe ? (
            <p className="text-xs text-[#53646B] dark:text-[#8B9FA9]">
              Waiting for stranger to accept your invite...
            </p>
          ) : (
            <>
              <p className="text-sm font-medium text-[#0D1B21] dark:text-[#EDF3F5]">
                Stranger invited you to play {game.title}!
              </p>
              <div className="mt-3 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={onDecline}
                  className="h-9 px-4 rounded-full bg-[#EDF1F2] dark:bg-[#18222B] text-xs font-medium text-[#0D1B21] dark:text-[#EDF3F5]"
                >
                  Decline
                </button>
                <button
                  type="button"
                  onClick={onAccept}
                  className="h-9 px-5 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] text-white text-xs font-semibold"
                >
                  Play now
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* Tic-Tac-Toe */}
      {game.status !== 'pending' && game.type === 'tic_tac_toe' && game.board && (
        <div className="pt-3 flex flex-col items-center">
          <p className="text-xs font-medium mb-2.5 text-[#53646B] dark:text-[#8B9FA9]">
            {game.status === 'finished'
              ? game.resultText
              : game.turn === game.myRole
              ? `Your turn (${game.myRole === 'A' ? 'X' : 'O'})`
              : "Stranger's turn..."}
          </p>
          <div className="grid grid-cols-3 gap-1.5 w-[186px]">
            {game.board.map((cell, idx) => {
              const isWin = game.winLine?.includes(idx);
              const symbol = cell === 'A' ? 'X' : cell === 'B' ? 'O' : '';
              const canTap = game.status === 'active' && game.turn === game.myRole && cell === null;
              return (
                <button
                  key={idx}
                  type="button"
                  disabled={!canTap}
                  onClick={() => onMove({ cell: idx })}
                  className={`w-[58px] h-[58px] rounded-xl text-2xl font-display font-bold border transition-colors ${
                    isWin
                      ? 'bg-[var(--zavora-accent)] text-white border-[var(--zavora-accent)]'
                      : cell === game.myRole
                      ? 'bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] border-[var(--zavora-accent)]/30'
                      : 'bg-[#F3F6F6] dark:bg-[#0A0F13] text-[#0D1B21] dark:text-[#EDF3F5] border-[#DEE5E7] dark:border-[#22303B]'
                  } ${canTap ? 'hover:border-[var(--zavora-accent)] cursor-pointer' : 'cursor-default'}`}
                >
                  {symbol}
                </button>
              );
            })}
          </div>
          {game.status === 'finished' && (
            <button
              type="button"
              onClick={onRematch}
              className="mt-3 h-8 px-4 rounded-full bg-[var(--zavora-accent)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Play again
            </button>
          )}
        </div>
      )}

      {/* Rock Paper Scissors */}
      {game.status !== 'pending' && game.type === 'rps' && (
        <div className="pt-3 text-center">
          {game.status === 'finished' ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-center gap-5 text-sm">
                <div>
                  <p className="text-[10px] uppercase text-[#53646B] dark:text-[#8B9FA9]">You</p>
                  <p className="font-semibold text-base">{RPS_MAP[game.myPick || ''] || '-'}</p>
                </div>
                <span className="text-xs text-[#53646B]">vs</span>
                <div>
                  <p className="text-[10px] uppercase text-[#53646B] dark:text-[#8B9FA9]">Stranger</p>
                  <p className="font-semibold text-base">{RPS_MAP[game.partnerPick || ''] || '-'}</p>
                </div>
              </div>
              <p className="text-xs font-semibold text-[var(--zavora-accent)]">{game.resultText}</p>
              <button
                type="button"
                onClick={onRematch}
                className="h-8 px-4 rounded-full bg-[var(--zavora-accent)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Next round
              </button>
            </div>
          ) : (
            <>
              <p className="text-xs text-[#53646B] dark:text-[#8B9FA9] mb-2.5">
                {game.myPick
                  ? `You picked ${RPS_MAP[game.myPick]}. Waiting for stranger...`
                  : game.partnerPicked
                  ? 'Stranger already picked! Your turn:'
                  : 'Pick secretly — both reveal together!'}
              </p>
              <div className="flex items-center justify-center gap-2">
                {RPS_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={Boolean(game.myPick)}
                    onClick={() => onMove({ pick: opt.id })}
                    className={`flex-1 max-w-[96px] py-2.5 rounded-xl border text-center transition-colors ${
                      game.myPick === opt.id
                        ? 'bg-[var(--zavora-accent)] text-white border-[var(--zavora-accent)]'
                        : 'bg-[#F3F6F6] dark:bg-[#0A0F13] border-[#DEE5E7] dark:border-[#22303B] hover:border-[var(--zavora-accent)] disabled:opacity-50'
                    }`}
                  >
                    <span className="text-xl block leading-none">{opt.emoji}</span>
                    <span className="text-[11px] font-medium mt-1 block">{opt.label}</span>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Lucky Number Duel (1-10) */}
      {game.status !== 'pending' && game.type === 'number_guess' && (
        <div className="pt-3 text-center">
          {game.status === 'finished' ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-center gap-5 text-xs">
                <div>
                  <p className="text-[#53646B] dark:text-[#8B9FA9]">You</p>
                  <p className="font-mono-data text-lg font-bold">{game.myPick}</p>
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)]">
                  <p className="text-[10px] font-medium">Lucky #</p>
                  <p className="font-mono-data text-lg font-bold">{game.luckyNumber}</p>
                </div>
                <div>
                  <p className="text-[#53646B] dark:text-[#8B9FA9]">Stranger</p>
                  <p className="font-mono-data text-lg font-bold">{game.partnerPick}</p>
                </div>
              </div>
              <p className="text-xs font-semibold text-[var(--zavora-accent)]">{game.resultText}</p>
              <button
                type="button"
                onClick={onRematch}
                className="h-8 px-4 rounded-full bg-[var(--zavora-accent)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Next round
              </button>
            </div>
          ) : (
            <>
              <p className="text-xs text-[#53646B] dark:text-[#8B9FA9] mb-2.5">
                {game.myPick
                  ? `You picked #${game.myPick}. Waiting for stranger...`
                  : game.partnerPicked
                  ? 'Stranger picked! Choose your number (1–10):'
                  : 'Pick a secret number (1–10). Closest wins!'}
              </p>
              <div className="grid grid-cols-5 gap-1.5 max-w-[260px] mx-auto">
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((num) => (
                  <button
                    key={num}
                    type="button"
                    disabled={Boolean(game.myPick)}
                    onClick={() => onMove({ pick: num })}
                    className={`h-9 rounded-lg font-mono-data text-sm font-semibold border ${
                      game.myPick === String(num)
                        ? 'bg-[var(--zavora-accent)] text-white border-[var(--zavora-accent)]'
                        : 'bg-[#F3F6F6] dark:bg-[#0A0F13] border-[#DEE5E7] dark:border-[#22303B] hover:border-[var(--zavora-accent)] disabled:opacity-50'
                    }`}
                  >
                    {num}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Would You Rather Poll */}
      {game.status !== 'pending' && game.type === 'would_you_rather' && (
        <div className="pt-3 space-y-2">
          <p className="text-xs font-medium text-center text-[#53646B] dark:text-[#8B9FA9]">
            {game.status === 'finished'
              ? game.resultText
              : game.myPick
              ? 'Waiting for stranger to vote...'
              : 'Would you rather... (both choices reveal together)'}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(['A', 'B'] as const).map((opt) => {
              const label = opt === 'A' ? game.optionA : game.optionB;
              const isMine = game.myPick === opt;
              const isPartner = game.status === 'finished' && game.partnerPick === opt;
              return (
                <button
                  key={opt}
                  type="button"
                  disabled={Boolean(game.myPick)}
                  onClick={() => onMove({ pick: opt })}
                  className={`p-3 rounded-xl border text-left text-xs leading-snug transition-colors ${
                    isMine
                      ? 'bg-[var(--zavora-accent)] text-white border-[var(--zavora-accent)]'
                      : isPartner
                      ? 'bg-[var(--zavora-accent-soft)] border-[var(--zavora-accent)] text-[#0D1B21] dark:text-[#EDF3F5]'
                      : 'bg-[#F3F6F6] dark:bg-[#0A0F13] border-[#DEE5E7] dark:border-[#22303B] hover:border-[var(--zavora-accent)]'
                  }`}
                >
                  <span className="font-semibold block">{label}</span>
                  {(isMine || isPartner) && (
                    <span className={`text-[10px] mt-1 block ${isMine ? 'text-white/85' : 'text-[var(--zavora-accent)]'}`}>
                      {isMine && isPartner ? 'Both picked this!' : isMine ? 'You picked' : 'Stranger picked'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          {game.status === 'finished' && (
            <div className="flex justify-center pt-1">
              <button
                type="button"
                onClick={onRematch}
                className="h-8 px-4 rounded-full bg-[var(--zavora-accent)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Next poll
              </button>
            </div>
          )}
        </div>
      )}

      {/* Truth or Dare / Custom Prompt Card */}
      {game.status !== 'pending' && isPromptCard && (
        <div className="pt-3 text-center space-y-3">
          <div className="p-3.5 rounded-xl bg-[#F3F6F6] dark:bg-[#0A0F13] border border-[#DEE5E7] dark:border-[#22303B] text-sm font-medium leading-relaxed text-[#0D1B21] dark:text-[#EDF3F5]">
            {game.promptText}
          </div>
          <button
            type="button"
            onClick={onRematch}
            className="h-8 px-4 rounded-full bg-[var(--zavora-accent)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Next card
          </button>
        </div>
      )}
    </div>
  );
}
