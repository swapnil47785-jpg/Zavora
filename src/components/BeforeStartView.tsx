import { useState } from 'react';
import { ChevronLeft, HelpCircle, Sparkles } from 'lucide-react';
import type {
  ChatLanguage,
  GenderSelf,
  GenderTarget,
  MatchPreferences,
  PublicBootstrap,
} from '../../shared/types.js';
import { INTEREST_LABEL_MAP } from '../../shared/catalog.js';
import { InterestsModal } from './InterestsModal.js';

interface BeforeStartViewProps {
  config: PublicBootstrap['config'];
  preferences: MatchPreferences;
  setPreferences: (prefs: MatchPreferences) => void;
  onBack: () => void;
  onStartChat: (prefs: MatchPreferences) => void;
  onNavigate: (route: string) => void;
}

const RULE_ROWS = [
  { tag: 'AGE 18', text: 'You must be 18 or older. If you are younger, please leave.' },
  { tag: 'RESPECT', text: 'No harassment, threats, bullying or hate speech.' },
  { tag: 'CLEAN', text: 'No sexual content. Do not send or ask for it.' },
  { tag: 'PRIVATE', text: 'No phone numbers, links or social media handles.' },
  { tag: 'NO ADS', text: 'No promoting, selling or scams. Nothing illegal.' },
  { tag: 'HUMANS ONLY', text: 'No bots or automated agents chatting for you.' },
  { tag: 'REPORT', text: 'Report rule breakers. We review and restrict them.' },
];

export function BeforeStartView({
  config,
  preferences,
  setPreferences,
  onBack,
  onStartChat,
  onNavigate,
}: BeforeStartViewProps) {
  const [interestsOpen, setInterestsOpen] = useState(false);
  const [showMorePrefs, setShowMorePrefs] = useState(false);

  const chatDisabled =
    !config.siteEnabled || !config.chatEnabled || !config.matchmakingEnabled || config.maintenanceMode;
  const canStart = !chatDisabled && (!config.requireAgeConfirm || preferences.ageConfirmed);

  return (
    <div className="min-h-[100dvh] zavora-dot-bg flex flex-col">
      <div className="w-full max-w-lg mx-auto px-4 py-5 flex-1 flex flex-col animate-zavora-enter">
        {/* Back + Title */}
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back"
              className="w-9 h-9 rounded-full hover:bg-white/80 dark:hover:bg-[#121A21] text-[#0D1B21] dark:text-[#EDF3F5] inline-flex items-center justify-center transition-colors shrink-0"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-[-0.02em] text-[#0D1B21] dark:text-[#EDF3F5] truncate">
              Before you start
            </h1>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/help')}
            className="h-9 px-3 rounded-full bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] text-xs font-medium text-[#0D1B21] dark:text-[#EDF3F5] hover:border-[var(--zavora-accent)] inline-flex items-center gap-1.5 shrink-0"
          >
            <HelpCircle className="w-3.5 h-3.5 text-[var(--zavora-accent)]" />
            Help
          </button>
        </div>

        {/* Rules Card */}
        <div className="bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-3xl px-5 py-2 shadow-sm">
          <ul className="divide-y divide-[#EDF1F2] dark:divide-[#1C2730]">
            {RULE_ROWS.map((row) => (
              <li key={row.tag} className="py-3 flex items-start gap-3">
                <span className="shrink-0 mt-0.5 px-2.5 py-0.5 rounded-full bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] text-[10px] font-semibold tracking-[0.04em] whitespace-nowrap">
                  {row.tag}
                </span>
                <p className="text-[13px] sm:text-sm leading-snug text-[#0D1B21] dark:text-[#EDF3F5]">
                  {row.text}
                </p>
              </li>
            ))}
          </ul>
        </div>

        <p className="mt-3 text-center text-xs text-[#53646B] dark:text-[#8B9FA9]">
          Chats are deleted when they end. Reported chats are saved for safety review.
        </p>

        {/* Who do you want to meet? Card */}
        <div className="mt-4 bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-3xl p-4 sm:p-5 shadow-sm space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
              Who do you want to meet?
            </h2>
            <button
              type="button"
              onClick={() => setShowMorePrefs((v) => !v)}
              className="text-xs font-medium text-[var(--zavora-accent)] hover:underline"
            >
              {showMorePrefs ? 'Hide options' : 'More options'}
            </button>
          </div>

          {config.allowRegionMatching && (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setPreferences({ ...preferences, scope: 'global' })}
                className={`h-11 px-3 rounded-2xl border text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                  preferences.scope === 'global'
                    ? 'border-[var(--zavora-accent)] bg-[var(--zavora-accent-soft)] text-[#0D1B21] dark:text-[#EDF3F5]'
                    : 'border-[#DEE5E7] dark:border-[#22303B] bg-[#F3F6F6] dark:bg-[#0A0F13] text-[#53646B] dark:text-[#8B9FA9]'
                }`}
              >
                <span aria-hidden="true">🌐</span>
                Worldwide
              </button>
              <button
                type="button"
                onClick={() => setPreferences({ ...preferences, scope: 'region' })}
                className={`h-11 px-3 rounded-2xl border text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap ${
                  preferences.scope === 'region'
                    ? 'border-[var(--zavora-accent)] bg-[var(--zavora-accent-soft)] text-[#0D1B21] dark:text-[#EDF3F5]'
                    : 'border-[#DEE5E7] dark:border-[#22303B] bg-[#F3F6F6] dark:bg-[#0A0F13] text-[#53646B] dark:text-[#8B9FA9]'
                }`}
              >
                <span aria-hidden="true">🇧🇩</span>
                Only {config.defaultRegionName}
              </button>
            </div>
          )}

          {/* Match by interests row */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] inline-flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#0D1B21] dark:text-[#EDF3F5] truncate">
                  Match by interests
                </p>
                <p className="text-xs text-[#53646B] dark:text-[#8B9FA9] truncate">
                  {preferences.interests.length > 0 || preferences.university
                    ? [
                        preferences.interests.length > 0
                          ? `${preferences.interests.length} topic${preferences.interests.length === 1 ? '' : 's'}`
                          : '',
                        preferences.university ? 'University set' : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : 'Meet people who like what you like'}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setInterestsOpen(true)}
              className="h-9 px-4 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] text-white text-xs font-semibold shrink-0 transition-colors"
            >
              {preferences.interests.length > 0 || preferences.university ? 'Edit' : 'Add'}
            </button>
          </div>

          {/* Preview of selected interests */}
          {preferences.interests.length > 0 && (
            <div className="flex flex-wrap gap-1.5 pt-1">
              {preferences.interests.map((id) => {
                const item = INTEREST_LABEL_MAP.get(id);
                return (
                  <span
                    key={id}
                    className="px-2.5 py-1 rounded-full bg-[#F3F6F6] dark:bg-[#0A0F13] text-[11px] text-[#0D1B21] dark:text-[#EDF3F5]"
                  >
                    {item ? `${item.emoji} ${item.label}` : id}
                  </span>
                );
              })}
            </div>
          )}

          {/* Optional Language & Voluntary Gender Preferences */}
          {showMorePrefs && (
            <div className="pt-3 border-t border-[#EDF1F2] dark:border-[#1C2730] grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] text-[#53646B] dark:text-[#8B9FA9] mb-1">Language</label>
                <select
                  value={preferences.language}
                  onChange={(e) =>
                    setPreferences({ ...preferences, language: e.target.value as ChatLanguage })
                  }
                  className="w-full h-9 px-2.5 rounded-xl border border-[#DEE5E7] dark:border-[#22303B] bg-[#F3F6F6] dark:bg-[#0A0F13] text-xs"
                >
                  <option value="any">Any</option>
                  <option value="en">English</option>
                  <option value="bn">Bangla</option>
                  <option value="banglish">Banglish</option>
                </select>
              </div>
              {config.allowGenderFilter && (
                <>
                  <div>
                    <label className="block text-[11px] text-[#53646B] dark:text-[#8B9FA9] mb-1">I am (optional)</label>
                    <select
                      value={preferences.selfGender}
                      onChange={(e) =>
                        setPreferences({ ...preferences, selfGender: e.target.value as GenderSelf })
                      }
                      className="w-full h-9 px-2.5 rounded-xl border border-[#DEE5E7] dark:border-[#22303B] bg-[#F3F6F6] dark:bg-[#0A0F13] text-xs"
                    >
                      <option value="unspecified">Prefer not to say</option>
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-[#53646B] dark:text-[#8B9FA9] mb-1">Partner (optional)</label>
                    <select
                      value={preferences.targetGender}
                      onChange={(e) =>
                        setPreferences({ ...preferences, targetGender: e.target.value as GenderTarget })
                      }
                      className="w-full h-9 px-2.5 rounded-xl border border-[#DEE5E7] dark:border-[#22303B] bg-[#F3F6F6] dark:bg-[#0A0F13] text-xs"
                    >
                      <option value="any">Anyone</option>
                      <option value="male">Male</option>
                      <option value="female">Female</option>
                    </select>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* 18+ Agreement Card */}
        {config.requireAgeConfirm && (
          <label className="mt-4 bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-2xl px-4 py-3.5 shadow-sm flex items-start gap-3 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={preferences.ageConfirmed}
              onChange={(e) => setPreferences({ ...preferences, ageConfirmed: e.target.checked })}
              className="mt-0.5 w-5 h-5 rounded accent-[var(--zavora-accent)] shrink-0"
            />
            <span className="text-[13px] leading-snug text-[#0D1B21] dark:text-[#EDF3F5]">
              I am <strong>18 or older</strong> and agree to the rules,{' '}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/terms');
                }}
                className="text-[var(--zavora-accent)] underline"
              >
                Terms
              </button>{' '}
              and{' '}
              <button
                type="button"
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate('/privacy');
                }}
                className="text-[var(--zavora-accent)] underline"
              >
                Privacy Policy
              </button>
              .
            </span>
          </label>
        )}

        {/* Primary CTA */}
        <div className="mt-5 pb-4">
          <button
            type="button"
            disabled={!canStart}
            onClick={() => onStartChat(preferences)}
            className="w-full h-12 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-45 disabled:cursor-not-allowed text-white text-base font-semibold shadow-sm transition-colors"
          >
            {chatDisabled ? 'Chat temporarily paused' : 'Start chatting'}
          </button>
        </div>
      </div>

      <InterestsModal
        open={interestsOpen}
        initialInterests={preferences.interests}
        initialUniversity={preferences.university}
        onApply={(interests, university) =>
          setPreferences({ ...preferences, interests, university })
        }
        onClose={() => setInterestsOpen(false)}
      />
    </div>
  );
}
