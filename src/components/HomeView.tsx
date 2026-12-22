import { useState } from 'react';
import { ArrowRight, Check, Crown, HelpCircle, Lock, Moon, Share2, Sun, Users } from 'lucide-react';
import type { MatchPreferences, NoticeItem, PublicBootstrap, PublicSubscriptionStatus } from '../../shared/types.js';
import { BrandMark } from './BrandMark.js';
import { InterestsModal } from './InterestsModal.js';
import { SubscriptionModal } from './SubscriptionModal.js';
import { AiAvatar } from './HelpCenterAiChat.js';

interface HomeViewProps {
  config: PublicBootstrap['config'];
  onlineCount: number;
  notices: NoticeItem[];
  preferences: MatchPreferences;
  setPreferences: (prefs: MatchPreferences) => void;
  onGoBeforeStart: () => void;
  onNavigate: (route: string) => void;
  onOpenShare?: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  adminPath: string;
  subscription: PublicSubscriptionStatus | null;
  onSubscribe: (payload: {
    planId: string;
    senderNumber: string;
    transactionId: string;
  }) => Promise<{ ok: boolean; message?: string; error?: string }>;
}

export function HomeView({
  config,
  onlineCount,
  notices,
  preferences,
  setPreferences,
  onGoBeforeStart,
  onNavigate,
  onOpenShare,
  theme,
  onToggleTheme,
  adminPath,
  subscription,
  onSubscribe,
}: HomeViewProps) {
  const [interestsOpen, setInterestsOpen] = useState(false);
  const [subOpen, setSubOpen] = useState(false);

  const bannerNotice = notices.find((n) => n.noticeType === 'banner' && n.audience === 'all');

  return (
    <div className="min-h-[100dvh] zavora-dot-bg flex flex-col">
      {bannerNotice && (
        <div className="w-full px-4 py-2 text-center text-xs bg-[var(--zavora-accent-soft)] text-[#0D1B21] dark:text-[#EDF3F5] border-b border-[#DEE5E7] dark:border-[#22303B]">
          <span className="font-semibold">{bannerNotice.title}</span> — {bannerNotice.body}
        </div>
      )}

      {/* Top minimal utility icons matching reference rhythm */}
      <div className="w-full max-w-md mx-auto px-5 pt-4 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => onNavigate('/help')}
          aria-label="Open Help Center"
          title="Help Center"
          className="h-9 pl-1.5 pr-3 rounded-full bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] text-[#0D1B21] dark:text-[#EDF3F5] hover:border-[var(--zavora-accent)] text-xs font-medium inline-flex items-center gap-1.5 transition-colors shadow-2xs"
        >
          {config.aiHelpEnabled && config.aiAssistantAvatar ? (
            <AiAvatar src={config.aiAssistantAvatar} name={config.aiAssistantName || 'Help'} size={24} />
          ) : (
            <span className="w-6 h-6 rounded-full bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] inline-flex items-center justify-center">
              <HelpCircle className="w-3.5 h-3.5" />
            </span>
          )}
          <span>Help</span>
        </button>

        <div className="flex items-center gap-1.5">
        {config.subscriptionEnabled && (
          <button
            type="button"
            onClick={() => setSubOpen(true)}
            aria-label="Subscription plans"
            title="Unlimited messaging"
            className="relative h-9 px-3 rounded-full bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] text-[#0D1B21] dark:text-[#EDF3F5] hover:border-[var(--zavora-accent)] text-xs font-medium inline-flex items-center gap-1.5 transition-colors"
          >
            <Crown className="w-3.5 h-3.5 text-[var(--zavora-accent)]" />
            <span>{subscription?.active ? 'Unlimited' : 'Upgrade'}</span>
          </button>
        )}
        {onOpenShare && (
          <button
            type="button"
            onClick={onOpenShare}
            aria-label="Share website"
            title="Share website"
            className="w-10 h-10 rounded-full hover:bg-white/80 dark:hover:bg-[#121A21] text-[#53646B] dark:text-[#8B9FA9] hover:text-[#0D1B21] dark:hover:text-[#EDF3F5] inline-flex items-center justify-center transition-colors"
          >
            <Share2 className="w-4 h-4" />
          </button>
        )}
        <button
          type="button"
          onClick={() => setInterestsOpen(true)}
          aria-label="Match by interests and university"
          title="Match by interests"
          className="relative w-10 h-10 rounded-full hover:bg-white/80 dark:hover:bg-[#121A21] text-[#53646B] dark:text-[#8B9FA9] hover:text-[#0D1B21] dark:hover:text-[#EDF3F5] inline-flex items-center justify-center transition-colors"
        >
          <Users className="w-5 h-5" />
          {(preferences.interests.length > 0 || preferences.university) && (
            <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[var(--zavora-accent)]" />
          )}
        </button>
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="w-10 h-10 rounded-full hover:bg-white/80 dark:hover:bg-[#121A21] text-[#53646B] dark:text-[#8B9FA9] hover:text-[#0D1B21] dark:hover:text-[#EDF3F5] inline-flex items-center justify-center transition-colors"
        >
          {theme === 'dark' ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
        </button>
        </div>
      </div>

      {/* Centered Floating Hero Card */}
      <main className="flex-1 flex flex-col items-center justify-center px-4 py-6">
        <div className="w-full max-w-[390px] bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-[32px] px-7 py-9 shadow-[0_12px_40px_rgba(13,27,33,0.06)] dark:shadow-[0_16px_48px_rgba(0,0,0,0.45)] animate-zavora-enter">
          {/* Original ZAVORA Brand Mark */}
          <div className="mb-3">
            <BrandMark preset={config.logoPreset} logoUrl={config.logoUrl} size={46} />
          </div>
          <p className="font-display text-sm font-semibold tracking-tight text-[#53646B] dark:text-[#8B9FA9]">
            {config.siteName}
          </p>

          {/* Headline */}
          <h1 className="mt-4 font-display text-[32px] sm:text-[36px] leading-[1.08] font-bold tracking-[-0.03em] text-[#0D1B21] dark:text-[#EDF3F5] text-balance">
            Talk to one random stranger.
          </h1>
          <p className="mt-3 text-base text-[#53646B] dark:text-[#8B9FA9]">
            Text only. No signup.
          </p>

          {/* Real Live Online Counter */}
          <div className="mt-5 flex items-center gap-2 text-sm tabular-nums">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--zavora-accent)] animate-zavora-breathe" aria-hidden="true" />
            <span className="font-bold text-[#0D1B21] dark:text-[#EDF3F5]">
              {onlineCount.toLocaleString()}
            </span>
            <span className="text-[#53646B] dark:text-[#8B9FA9]">
              {onlineCount === 1 ? 'stranger online now' : 'strangers online now'}
            </span>
          </div>

          {/* Primary Action Row */}
          <div className="mt-6 flex items-center gap-3">
            <button
              type="button"
              onClick={onGoBeforeStart}
              className="flex-1 h-14 px-6 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] text-white text-base font-semibold transition-colors shadow-sm"
            >
              Start chatting
            </button>
            <button
              type="button"
              onClick={onGoBeforeStart}
              aria-label="Continue to start chatting"
              className="w-14 h-14 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] text-white inline-flex items-center justify-center shrink-0 transition-colors shadow-sm"
            >
              <ArrowRight className="w-5 h-5" />
            </button>
          </div>

          {/* Share Row */}
          {onOpenShare && (
            <div className="mt-3">
              <button
                type="button"
                onClick={onOpenShare}
                className="w-full h-10 px-4 rounded-full bg-[#F3F6F6] dark:bg-[#0A0F13] border border-[#DEE5E7] dark:border-[#22303B] hover:border-[var(--zavora-accent)] text-[#0D1B21] dark:text-[#EDF3F5] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Share2 className="w-3.5 h-3.5 text-[var(--zavora-accent)]" />
                Share site
              </button>
            </div>
          )}

          {/* Zero History Assurance */}
          <div className="mt-7 flex flex-col items-center text-center">
            <div className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] text-xs font-semibold">
              <Lock className="w-3.5 h-3.5" />
              Zero history
            </div>

            <ul className="mt-4 space-y-2 text-[13.5px] text-[#0D1B21] dark:text-[#EDF3F5]">
              <li className="flex items-center justify-center gap-2">
                <Check className="w-4 h-4 text-[var(--zavora-accent)] shrink-0" />
                No signup, no profile
              </li>
              <li className="flex items-center justify-center gap-2">
                <Check className="w-4 h-4 text-[var(--zavora-accent)] shrink-0" />
                Chats are temporary
              </li>
              <li className="flex items-center justify-center gap-2">
                <Check className="w-4 h-4 text-[var(--zavora-accent)] shrink-0" />
                Deleted when you leave
              </li>
            </ul>

            <p className="mt-5 text-[12px] leading-relaxed text-[#53646B] dark:text-[#8B9FA9]">
              We keep no chat history: a chat is deleted as soon as you both leave it. Only a reported chat is kept, for safety review. You must be{' '}
              <button
                type="button"
                onClick={() => onNavigate(adminPath)}
                className="cursor-default text-[#53646B] dark:text-[#8B9FA9] focus:outline-none"
              >
                18
              </button>{' '}
              or older to use this site.
            </p>
          </div>
        </div>

        {/* Quiet Single-Line Footer Links */}
        <footer className="mt-6 flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-xs text-[#53646B] dark:text-[#8B9FA9]">
          <button type="button" onClick={() => onNavigate('/about')} className="underline underline-offset-2 hover:text-[#0D1B21] dark:hover:text-[#EDF3F5]">
            About
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => onNavigate('/help')} className="underline underline-offset-2 hover:text-[#0D1B21] dark:hover:text-[#EDF3F5]">
            Help
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => onNavigate('/feedback')} className="underline underline-offset-2 hover:text-[#0D1B21] dark:hover:text-[#EDF3F5]">
            Feedback
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => onNavigate('/notices')} className="underline underline-offset-2 hover:text-[#0D1B21] dark:hover:text-[#EDF3F5]">
            Updates
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => onNavigate('/terms')} className="underline underline-offset-2 hover:text-[#0D1B21] dark:hover:text-[#EDF3F5]">
            Terms
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => onNavigate('/privacy')} className="underline underline-offset-2 hover:text-[#0D1B21] dark:hover:text-[#EDF3F5]">
            Privacy
          </button>
        </footer>
      </main>

      <InterestsModal
        open={interestsOpen}
        initialInterests={preferences.interests}
        initialUniversity={preferences.university}
        onApply={(interests, university) =>
          setPreferences({ ...preferences, interests, university })
        }
        onClose={() => setInterestsOpen(false)}
      />

      {config.subscriptionEnabled && (
        <SubscriptionModal
          open={subOpen}
          config={config}
          subscription={subscription}
          onSubmit={onSubscribe}
          onClose={() => setSubOpen(false)}
        />
      )}
    </div>
  );
}
