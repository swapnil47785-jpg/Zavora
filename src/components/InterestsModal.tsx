import { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { INTEREST_OPTIONS, UNIVERSITY_LIST } from '../../shared/catalog.js';

interface InterestsModalProps {
  open: boolean;
  initialInterests: string[];
  initialUniversity: string;
  onApply: (interests: string[], university: string) => void;
  onClose: () => void;
}

export function InterestsModal({
  open,
  initialInterests,
  initialUniversity,
  onApply,
  onClose,
}: InterestsModalProps) {
  const [selected, setSelected] = useState<string[]>(initialInterests);
  const [university, setUniversity] = useState<string>(initialUniversity);
  const [uniQuery, setUniQuery] = useState<string>('');
  const [showDropdown, setShowDropdown] = useState(false);

  const filteredUnis = useMemo(() => {
    const q = uniQuery.trim().toLowerCase();
    if (!q) return UNIVERSITY_LIST.slice(0, 8);
    return UNIVERSITY_LIST.filter((u) => u.toLowerCase().includes(q)).slice(0, 8);
  }, [uniQuery]);

  if (!open) return null;

  const toggleInterest = (id: string) => {
    setSelected((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 6) return prev;
      return [...prev, id];
    });
  };

  const count = selected.length;
  const needMore = count > 0 && count < 3;
  const canApply = count === 0 || count >= 3;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/45 p-0 sm:p-4">
      <div className="w-full sm:max-w-lg max-h-[92dvh] flex flex-col bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden animate-zavora-enter">
        {/* Handle bar */}
        <div className="pt-3 pb-1 flex justify-center sm:hidden shrink-0">
          <div className="w-10 h-1 rounded-full bg-[#CFD8DA] dark:bg-[#2E3D48]" />
        </div>

        {/* Header */}
        <div className="px-5 pt-4 pb-3 flex items-start justify-between gap-4 shrink-0">
          <div>
            <h2 className="font-display text-xl font-semibold tracking-[-0.02em] text-[#0D1B21] dark:text-[#EDF3F5]">
              Match by interests
            </h2>
            <p className="mt-1 text-xs sm:text-[13px] leading-relaxed text-[#53646B] dark:text-[#8B9FA9]">
              Pick at least 3. We look for someone who shares them. If nobody does within a few seconds, you meet anyone.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 rounded-full hover:bg-[#EDF1F2] dark:hover:bg-[#18222B] text-[#53646B] dark:text-[#8B9FA9] inline-flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 pb-4 space-y-5">
          {/* University optional */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-semibold tracking-[0.04em] text-[#53646B] dark:text-[#8B9FA9]">
                UNIVERSITY <span className="font-normal tracking-normal">(optional)</span>
              </p>
              {university && (
                <button
                  type="button"
                  onClick={() => {
                    setUniversity('');
                    setUniQuery('');
                  }}
                  className="text-xs font-medium text-[#53646B] dark:text-[#8B9FA9] underline hover:text-[#0D1B21] dark:hover:text-[#EDF3F5]"
                >
                  Clear
                </button>
              )}
            </div>
            <p className="mt-1 text-xs text-[#53646B] dark:text-[#8B9FA9] truncate">
              {university || 'Not set (other, graduated or prefer not to say)'}
            </p>

            <div className="relative mt-2">
              <input
                type="text"
                value={uniQuery}
                onFocus={() => setShowDropdown(true)}
                onChange={(e) => {
                  setUniQuery(e.target.value);
                  setShowDropdown(true);
                }}
                placeholder="Search: NSU, BUET, Dhaka..."
                className="w-full h-11 px-3.5 rounded-xl border border-[#DEE5E7] dark:border-[#22303B] bg-[#F3F6F6] dark:bg-[#0A0F13] text-sm text-[#0D1B21] dark:text-[#EDF3F5] placeholder:text-[#7A8C94] focus:outline-none focus:border-[var(--zavora-accent)] focus:ring-2 focus:ring-[var(--zavora-accent)]/20"
              />
              {showDropdown && (
                <div className="mt-1 max-h-44 overflow-y-auto rounded-xl border border-[#DEE5E7] dark:border-[#22303B] bg-white dark:bg-[#121A21] shadow-lg divide-y divide-[#EDF1F2] dark:divide-[#1C2730]">
                  {filteredUnis.map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => {
                        setUniversity(u);
                        setUniQuery('');
                        setShowDropdown(false);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs sm:text-sm text-[#0D1B21] dark:text-[#EDF3F5] hover:bg-[#EDF1F2] dark:hover:bg-[#18222B]"
                    >
                      {u}
                    </button>
                  ))}
                  {uniQuery.trim().length >= 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        setUniversity(uniQuery.trim());
                        setUniQuery('');
                        setShowDropdown(false);
                      }}
                      className="w-full px-3.5 py-2.5 text-left text-xs sm:text-sm font-medium text-[var(--zavora-accent)] hover:bg-[#EDF1F2] dark:hover:bg-[#18222B]"
                    >
                      Use &ldquo;{uniQuery.trim()}&rdquo;
                    </button>
                  )}
                </div>
              )}
            </div>

            <p className="mt-1.5 text-[11px] text-[#53646B] dark:text-[#8B9FA9]">
              Your university is shown only to someone from the same one.
            </p>
          </div>

          {/* Interests selector */}
          <div>
            <div className="flex items-center justify-between gap-2 mb-2.5">
              <p className="text-xs font-semibold tracking-[0.04em] text-[#53646B] dark:text-[#8B9FA9]">
                INTERESTS
              </p>
              <p className="text-xs text-[#53646B] dark:text-[#8B9FA9] tabular-nums">
                {count}/6 selected
                {count < 3 ? ` · pick ${3 - count} more` : ''}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {INTEREST_OPTIONS.map((opt) => {
                const isSelected = selected.includes(opt.id);
                const disabled = !isSelected && count >= 6;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={disabled}
                    onClick={() => toggleInterest(opt.id)}
                    className={`h-9 px-3.5 rounded-full border text-xs sm:text-[13px] font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                      isSelected
                        ? 'bg-[var(--zavora-accent)] border-[var(--zavora-accent)] text-white'
                        : 'bg-white dark:bg-[#0A0F13] border-[#DEE5E7] dark:border-[#22303B] text-[#0D1B21] dark:text-[#EDF3F5] hover:border-[var(--zavora-accent)]/60 disabled:opacity-40'
                    }`}
                  >
                    <span aria-hidden="true">{opt.emoji}</span>
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Footer actions */}
        <div className="px-5 py-4 border-t border-[#EDF1F2] dark:border-[#1C2730] bg-white dark:bg-[#121A21] space-y-2 shrink-0 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            disabled={!canApply}
            onClick={() => {
              onApply(selected, university);
              onClose();
            }}
            className="w-full h-11 rounded-2xl bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors"
          >
            {needMore ? `Pick ${3 - count} more interest${3 - count === 1 ? '' : 's'}` : 'Use these interests'}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-full h-10 rounded-2xl bg-[#EDF1F2] dark:bg-[#18222B] hover:bg-[#E2E8EA] dark:hover:bg-[#22303B] text-sm font-medium text-[#0D1B21] dark:text-[#EDF3F5] transition-colors"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
