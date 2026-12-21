import { useState, type FormEvent } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import type { NoticeItem, PublicBootstrap } from '../../shared/types.js';
import { HelpCenterAiChat } from './HelpCenterAiChat.js';

interface PublicPageProps {
  route: string;
  config: PublicBootstrap['config'];
  notices: NoticeItem[];
  onNavigate: (route: string) => void;
}

const FAQS = [
  {
    q: 'Do I need an account, email, or phone number?',
    a: 'No. You can start chatting immediately with zero registration. We generate a temporary private session identifier solely to route messages and prevent duplicate matches.',
  },
  {
    q: 'Are my conversations saved?',
    a: 'Unreported casual chats are never saved to a database. They stay temporarily in server memory while active and are cleared once both participants leave. Only reported chats retain up to 50 recent messages for safety review.',
  },
  {
    q: 'Does ZAVORA support voice or video calls?',
    a: 'No. ZAVORA is strictly text-only. Voice calls, video calls, microphone recording, and file or image uploads are intentionally disabled for privacy and safety.',
  },
  {
    q: 'Why was my message blocked automatically?',
    a: 'To protect visitors from spam, phishing, and doxxing, automated filters block external links, phone numbers, email addresses, social media handles, and restricted language before delivery.',
  },
  {
    q: 'Why do I sometimes see a country label?',
    a: 'When matched with someone from a different country, their country name is shown quietly beside Stranger. Matches inside the same country remain completely unmarked.',
  },
  {
    q: 'Is there an official mobile app?',
    a: 'No. ZAVORA is available solely through this web platform. Do not install unofficial apps claiming to represent ZAVORA.',
  },
];

export function PublicPages({ route, config, notices, onNavigate }: PublicPageProps) {
  const pathOnly = route.split('?')[0];
  const params = new URLSearchParams(route.split('?')[1] || '');

  // Appeal Form State
  const [banId, setBanId] = useState(params.get('appeal') || '');
  const [appealReason, setAppealReason] = useState('');
  const [appealNote, setAppealNote] = useState('');
  const [appealFeedback, setAppealFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [appealSubmitting, setAppealSubmitting] = useState(false);

  // Support Form State
  const [category, setCategory] = useState('General');
  const [subject, setSubject] = useState('');
  const [supportMessage, setSupportMessage] = useState('');
  const [supportFeedback, setSupportFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [supportSubmitting, setSupportSubmitting] = useState(false);

  // FAQ accordion
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const submitAppeal = async (e: FormEvent) => {
    e.preventDefault();
    setAppealSubmitting(true);
    setAppealFeedback(null);
    try {
      const res = await fetch('/api/public/appeals', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ banId, reason: appealReason, contactNote: appealNote }),
      });
      const data = await res.json();
      if (!res.ok) setAppealFeedback({ ok: false, msg: data.error || 'Could not submit appeal.' });
      else {
        setAppealFeedback({ ok: true, msg: data.message });
        setBanId('');
        setAppealReason('');
        setAppealNote('');
      }
    } catch {
      setAppealFeedback({ ok: false, msg: 'Network error. Please try again.' });
    } finally {
      setAppealSubmitting(false);
    }
  };

  const submitSupport = async (e: FormEvent) => {
    e.preventDefault();
    setSupportSubmitting(true);
    setSupportFeedback(null);
    try {
      const res = await fetch('/api/public/support', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category, subject, message: supportMessage }),
      });
      const data = await res.json();
      if (!res.ok) setSupportFeedback({ ok: false, msg: data.error || 'Could not submit inquiry.' });
      else {
        setSupportFeedback({ ok: true, msg: data.message });
        setSubject('');
        setSupportMessage('');
      }
    } catch {
      setSupportFeedback({ ok: false, msg: 'Network error. Please try again.' });
    } finally {
      setSupportSubmitting(false);
    }
  };

  if (pathOnly === '/about') {
    return (
      <article className="max-w-3xl mx-auto px-5 sm:px-8 py-12 lg:py-16 space-y-6">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-[-0.02em] text-[#0D1B21] dark:text-[#EDF3F5]">
          About {config.siteName}
        </h1>
        <p className="text-sm sm:text-base leading-relaxed text-[#53646B] dark:text-[#8B9FA9]">
          {config.siteName} is a free, text-only anonymous chat platform built for calm, real-time one-to-one conversations without creating an account or profile.
        </p>
        <p className="text-sm leading-relaxed text-[#53646B] dark:text-[#8B9FA9]">
          Every match pairs two real visitors online at the same moment—either worldwide or within {config.defaultRegionName}. You can optionally match by shared interests or university; your university is only ever shown to someone from the exact same university.
        </p>
        <p className="text-sm leading-relaxed text-[#53646B] dark:text-[#8B9FA9]">
          Unreported chats stay only in temporary server memory and are deleted when both participants leave. {config.officialWarning}
        </p>
      </article>
    );
  }

  if (pathOnly === '/feedback') {
    return (
      <div className="max-w-2xl mx-auto px-5 sm:px-8 py-12 lg:py-16">
        <h1 className="font-display text-3xl font-semibold tracking-[-0.02em] text-[#0D1B21] dark:text-[#EDF3F5]">
          Feedback &amp; Support
        </h1>
        <p className="mt-2.5 text-sm text-[#53646B] dark:text-[#8B9FA9]">
          No email or personal details required. Share suggestions, bug reports, or safety feedback directly.
        </p>

        <form onSubmit={submitSupport} className="mt-8 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="fb-cat" className="block text-xs font-medium text-[#53646B] dark:text-[#8B9FA9] mb-1.5">
                Topic
              </label>
              <select
                id="fb-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-[#DEE5E7] dark:border-[#22303B] bg-white dark:bg-[#121A21] text-sm"
              >
                <option>Feedback</option>
                <option>Safety concern</option>
                <option>Bug report</option>
                <option>Feature idea</option>
              </select>
            </div>
            <div>
              <label htmlFor="fb-subj" className="block text-xs font-medium text-[#53646B] dark:text-[#8B9FA9] mb-1.5">
                Subject
              </label>
              <input
                id="fb-subj"
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Short summary"
                className="w-full h-11 px-3.5 rounded-xl border border-[#DEE5E7] dark:border-[#22303B] bg-white dark:bg-[#121A21] text-sm"
              />
            </div>
          </div>
          <div>
            <label htmlFor="fb-msg" className="block text-xs font-medium text-[#53646B] dark:text-[#8B9FA9] mb-1.5">
              Message
            </label>
            <textarea
              id="fb-msg"
              required
              rows={5}
              value={supportMessage}
              onChange={(e) => setSupportMessage(e.target.value)}
              placeholder="Write your feedback or report here..."
              className="w-full p-3.5 rounded-xl border border-[#DEE5E7] dark:border-[#22303B] bg-white dark:bg-[#121A21] text-sm resize-none"
            />
          </div>

          {supportFeedback && (
            <p className={`text-sm ${supportFeedback.ok ? 'text-[var(--zavora-accent)]' : 'text-[#C4322B]'}`}>
              {supportFeedback.msg}
            </p>
          )}

          <button
            type="submit"
            disabled={supportSubmitting}
            className="h-11 px-6 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-50 text-white text-sm font-semibold"
          >
            {supportSubmitting ? 'Sending...' : 'Send feedback'}
          </button>
        </form>
      </div>
    );
  }

  if (pathOnly === '/notices' || pathOnly === '/updates') {
    return (
      <div className="max-w-4xl mx-auto px-5 sm:px-8 py-12 lg:py-16">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-[-0.02em] text-[#0E131A] dark:text-[#F1F5F8]">
          Notice Center
        </h1>
        <p className="mt-2.5 text-sm sm:text-base text-[#556070] dark:text-[#8FA0B2]">
          Active service announcements, safety updates, and maintenance schedules.
        </p>

        {notices.length === 0 ? (
          <div className="mt-10 py-14 text-center border-y border-[#E2E6EC] dark:border-[#232E3B]">
            <p className="text-sm text-[#556070] dark:text-[#8FA0B2]">
              There are no active notices right now.
            </p>
          </div>
        ) : (
          <div className="mt-10 divide-y divide-[#E2E6EC] dark:divide-[#232E3B] border-y border-[#E2E6EC] dark:border-[#232E3B]">
            {notices.map((n) => (
              <article key={n.id} className="py-6">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#556070] dark:text-[#8FA0B2]">
                  <span className="capitalize font-medium text-[#0E131A] dark:text-[#F1F5F8]">
                    {n.severity}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{n.audience === 'active_chat' ? 'Active chats' : 'All visitors'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-data">{new Date(n.createdAt).toLocaleDateString()}</span>
                  {n.expiresAt && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>Until {new Date(n.expiresAt).toLocaleDateString()}</span>
                    </>
                  )}
                </div>
                <h2 className="mt-2 font-display text-xl font-semibold text-[#0E131A] dark:text-[#F1F5F8]">
                  {n.title}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#556070] dark:text-[#8FA0B2] whitespace-pre-wrap">
                  {n.body}
                </p>
              </article>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (pathOnly === '/rules') {
    return (
      <div className="max-w-4xl mx-auto px-5 sm:px-8 py-12 lg:py-16">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-[-0.02em] text-[#0E131A] dark:text-[#F1F5F8]">
          Safety &amp; Community Rules
        </h1>
        <p className="mt-2.5 text-sm sm:text-base text-[#556070] dark:text-[#8FA0B2] max-w-[65ch]">
          Every visitor must be 18 or older and treat conversation partners with respect. Breaking these rules triggers automated warnings or Quiet Zone restrictions.
        </p>

        <div className="mt-10 grid grid-cols-1 md:grid-cols-2 gap-8 border-t border-[#E2E6EC] dark:border-[#232E3B] pt-8">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#0E131A] dark:text-[#F1F5F8]">
              Always respect
            </h2>
            <ul className="mt-3 space-y-2.5 text-sm text-[#556070] dark:text-[#8FA0B2] leading-relaxed">
              <li>Keep conversations civil, honest, and friendly.</li>
              <li>Use the Next button anytime a topic is not a fit.</li>
              <li>Report harassment, spam, or suspicious conduct promptly.</li>
              <li>Protect your anonymity—never share private contact details.</li>
            </ul>
          </div>
          <div>
            <h2 className="font-display text-lg font-semibold text-[#0E131A] dark:text-[#F1F5F8]">
              Strictly prohibited
            </h2>
            <ul className="mt-3 space-y-2.5 text-sm text-[#556070] dark:text-[#8FA0B2] leading-relaxed">
              <li>Harassment, hate speech, threats, or bullying.</li>
              <li>Explicit sexual content or unsolicited advances.</li>
              <li>External links, scams, phone numbers, emails, or social handles.</li>
              <li>Sharing screenshots to shame or expose strangers.</li>
            </ul>
          </div>
        </div>

        {/* Ban Appeal Form */}
        <section id="appeals" className="mt-14 pt-10 border-t border-[#E2E6EC] dark:border-[#232E3B]">
          <h2 className="font-display text-2xl font-semibold text-[#0E131A] dark:text-[#F1F5F8]">
            Appeal a restriction
          </h2>
          <p className="mt-2 text-sm text-[#556070] dark:text-[#8FA0B2] max-w-[60ch]">
            If you believe your Quiet Zone restriction or ban was applied in error, enter your Ban ID below for moderation review.
          </p>

          <form onSubmit={submitAppeal} className="mt-6 max-w-xl space-y-4">
            <div>
              <label htmlFor="appeal-ban-id" className="block text-xs font-medium text-[#556070] dark:text-[#8FA0B2] mb-1.5">
                Ban ID
              </label>
              <input
                id="appeal-ban-id"
                type="text"
                required
                value={banId}
                onChange={(e) => setBanId(e.target.value)}
                placeholder="BAN-A1B2C3D4"
                className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#131A22] text-sm font-mono-data text-[#0E131A] dark:text-[#F1F5F8]"
              />
            </div>
            <div>
              <label htmlFor="appeal-reason" className="block text-xs font-medium text-[#556070] dark:text-[#8FA0B2] mb-1.5">
                Why should this restriction be lifted?
              </label>
              <textarea
                id="appeal-reason"
                required
                rows={4}
                value={appealReason}
                onChange={(e) => setAppealReason(e.target.value)}
                placeholder="Share clear context about what happened..."
                className="w-full p-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#131A22] text-sm text-[#0E131A] dark:text-[#F1F5F8] resize-none"
              />
            </div>
            <div>
              <label htmlFor="appeal-note" className="block text-xs font-medium text-[#556070] dark:text-[#8FA0B2] mb-1.5">
                Optional follow-up note
              </label>
              <input
                id="appeal-note"
                type="text"
                value={appealNote}
                onChange={(e) => setAppealNote(e.target.value)}
                placeholder="No personal details required"
                className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#131A22] text-sm text-[#0E131A] dark:text-[#F1F5F8]"
              />
            </div>

            {appealFeedback && (
              <p
                className={`text-sm ${
                  appealFeedback.ok
                    ? 'text-[var(--zavora-accent)]'
                    : 'text-[#C4322B] dark:text-[#F0716A]'
                }`}
              >
                {appealFeedback.msg}
              </p>
            )}

            <button
              type="submit"
              disabled={appealSubmitting}
              className="h-10 px-5 rounded-lg bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-50 text-white text-sm font-medium transition-colors"
            >
              {appealSubmitting ? 'Submitting...' : 'Submit appeal'}
            </button>
          </form>
        </section>
      </div>
    );
  }

  if (pathOnly === '/help') {
    return (
      <div className="max-w-4xl mx-auto px-5 sm:px-8 py-12 lg:py-16">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-[-0.02em] text-[#0E131A] dark:text-[#F1F5F8]">
          Help &amp; Frequently Asked Questions
        </h1>
        <p className="mt-2.5 text-sm sm:text-base text-[#556070] dark:text-[#8FA0B2]">
          Answers about anonymous matching, automated filters, and platform safety.
        </p>

        <HelpCenterAiChat config={config} />

        <div className="mt-10 divide-y divide-[#E2E6EC] dark:divide-[#232E3B] border-y border-[#E2E6EC] dark:border-[#232E3B]">
          {FAQS.map((item, idx) => {
            const isOpen = openFaq === idx;
            return (
              <div key={item.q} className="py-4">
                <button
                  type="button"
                  onClick={() => setOpenFaq(isOpen ? null : idx)}
                  className="w-full flex items-center justify-between gap-4 text-left text-sm sm:text-base font-medium text-[#0E131A] dark:text-[#F1F5F8]"
                >
                  <span>{item.q}</span>
                  {isOpen ? (
                    <ChevronUp className="w-4 h-4 text-[#556070] shrink-0" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#556070] shrink-0" />
                  )}
                </button>
                {isOpen && (
                  <p className="mt-2.5 text-sm leading-relaxed text-[#556070] dark:text-[#8FA0B2] pr-8">
                    {item.a}
                  </p>
                )}
              </div>
            );
          })}
        </div>

        {/* Support Form */}
        <section className="mt-14 pt-10 border-t border-[#E2E6EC] dark:border-[#232E3B]">
          <h2 className="font-display text-2xl font-semibold text-[#0E131A] dark:text-[#F1F5F8]">
            Send a support note
          </h2>
          <p className="mt-2 text-sm text-[#556070] dark:text-[#8FA0B2]">
            No email or personal details required. Share bug reports or safety feedback directly.
          </p>

          <form onSubmit={submitSupport} className="mt-6 max-w-xl space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="sup-cat" className="block text-xs font-medium text-[#556070] dark:text-[#8FA0B2] mb-1.5">
                  Topic
                </label>
                <select
                  id="sup-cat"
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#131A22] text-sm text-[#0E131A] dark:text-[#F1F5F8]"
                >
                  <option>General</option>
                  <option>Safety concern</option>
                  <option>Bug report</option>
                  <option>Privacy question</option>
                </select>
              </div>
              <div>
                <label htmlFor="sup-subj" className="block text-xs font-medium text-[#556070] dark:text-[#8FA0B2] mb-1.5">
                  Subject
                </label>
                <input
                  id="sup-subj"
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="Short summary"
                  className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#131A22] text-sm text-[#0E131A] dark:text-[#F1F5F8]"
                />
              </div>
            </div>
            <div>
              <label htmlFor="sup-msg" className="block text-xs font-medium text-[#556070] dark:text-[#8FA0B2] mb-1.5">
                Message
              </label>
              <textarea
                id="sup-msg"
                required
                rows={4}
                value={supportMessage}
                onChange={(e) => setSupportMessage(e.target.value)}
                placeholder="Tell us what happened or how we can help..."
                className="w-full p-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#131A22] text-sm text-[#0E131A] dark:text-[#F1F5F8] resize-none"
              />
            </div>

            {supportFeedback && (
              <p
                className={`text-sm ${
                  supportFeedback.ok
                    ? 'text-[var(--zavora-accent)]'
                    : 'text-[#C4322B] dark:text-[#F0716A]'
                }`}
              >
                {supportFeedback.msg}
              </p>
            )}

            <button
              type="submit"
              disabled={supportSubmitting}
              className="h-10 px-5 rounded-lg bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-50 text-white text-sm font-medium transition-colors"
            >
              {supportSubmitting ? 'Sending...' : 'Send inquiry'}
            </button>
          </form>
        </section>
      </div>
    );
  }

  if (pathOnly === '/privacy') {
    return (
      <article className="max-w-3xl mx-auto px-5 sm:px-8 py-12 lg:py-16 space-y-8">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-[-0.02em] text-[#0E131A] dark:text-[#F1F5F8]">
            Privacy Policy
          </h1>
          <p className="mt-2 text-xs font-mono-data text-[#556070] dark:text-[#8FA0B2]">
            Effective December 2026
          </p>
        </div>

        <section className="space-y-3 text-sm leading-relaxed text-[#556070] dark:text-[#8FA0B2]">
          <h2 className="font-display text-lg font-semibold text-[#0E131A] dark:text-[#F1F5F8]">
            1. No accounts or personal profiles
          </h2>
          <p>
            {config.siteName} does not require your real name, username, email address, phone number, password, or profile photo. Temporary server-generated session identifiers are used strictly to route real-time messages, prevent duplicate matches, and enforce rate limits.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-[#556070] dark:text-[#8FA0B2]">
          <h2 className="font-display text-lg font-semibold text-[#0E131A] dark:text-[#F1F5F8]">
            2. Zero history for casual conversations
          </h2>
          <p>
            Normal conversations are kept only in temporary server memory while active and are discarded when both participants leave. Message contents from unreported chats are not written to disk or exposed to administrators.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-[#556070] dark:text-[#8FA0B2]">
          <h2 className="font-display text-lg font-semibold text-[#0E131A] dark:text-[#F1F5F8]">
            3. Reported conversations &amp; retention
          </h2>
          <p>
            If a participant submits a safety report during a conversation, up to the last 50 messages from that active chat are stored securely for up to {config.reportRetentionDays} days so authorized moderators can review the complaint. Every administrative view of a reported snapshot is recorded in an immutable audit log.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-[#556070] dark:text-[#8FA0B2]">
          <h2 className="font-display text-lg font-semibold text-[#0E131A] dark:text-[#F1F5F8]">
            4. Operational metrics &amp; hashed identifiers
          </h2>
          <p>
            Network addresses are never stored in raw form—they are converted into one-way salted cryptographic hashes solely for abuse prevention, rate limiting, and ban enforcement. Aggregate counts (unique visits, session counts, hourly volume, and country code when provided by network headers) power operational analytics.
          </p>
        </section>

        <section className="space-y-3 text-sm leading-relaxed text-[#556070] dark:text-[#8FA0B2]">
          <h2 className="font-display text-lg font-semibold text-[#0E131A] dark:text-[#F1F5F8]">
            5. Location transparency
          </h2>
          <p>
            When matching with someone in another country, your country label may be displayed to them. Same-country matches remain unmarked. Voluntary gender preferences are selected only by you; we never access your camera or infer attributes biometrically.
          </p>
        </section>

        <div className="pt-4">
          <button
            type="button"
            onClick={() => onNavigate('/terms')}
            className="text-sm font-medium text-[var(--zavora-accent)] hover:underline"
          >
            Read Terms of Use
          </button>
        </div>
      </article>
    );
  }

  // Terms of Use
  return (
    <article className="max-w-3xl mx-auto px-5 sm:px-8 py-12 lg:py-16 space-y-8">
      <div>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-[-0.02em] text-[#0E131A] dark:text-[#F1F5F8]">
          Terms of Use
        </h1>
        <p className="mt-2 text-xs font-mono-data text-[#556070] dark:text-[#8FA0B2]">
          Effective December 2026
        </p>
      </div>

      <section className="space-y-3 text-sm leading-relaxed text-[#556070] dark:text-[#8FA0B2]">
        <h2 className="font-display text-lg font-semibold text-[#0E131A] dark:text-[#F1F5F8]">
          1. Eligibility
        </h2>
        <p>
          You must be at least 18 years old to use {config.siteName}. By starting a conversation, you confirm that you meet this age requirement and agree to follow all community safety guidelines.
        </p>
      </section>

      <section className="space-y-3 text-sm leading-relaxed text-[#556070] dark:text-[#8FA0B2]">
        <h2 className="font-display text-lg font-semibold text-[#0E131A] dark:text-[#F1F5F8]">
          2. Text-only service
        </h2>
        <p>
          {config.siteName} strictly provides anonymous one-to-one text messaging. Attempting to bypass automated filters to share external links, contact numbers, malicious content, or personal data may result in an automatic warning or Quiet Zone restriction.
        </p>
      </section>

      <section className="space-y-3 text-sm leading-relaxed text-[#556070] dark:text-[#8FA0B2]">
        <h2 className="font-display text-lg font-semibold text-[#0E131A] dark:text-[#F1F5F8]">
          3. Moderation &amp; enforcement
        </h2>
        <p>
          We may suspend or restrict sessions that violate community guidelines or disrupt service reliability. Restricted visitors receive a Ban ID and may submit an appeal via the Rules page.
        </p>
      </section>

      <section className="space-y-3 text-sm leading-relaxed text-[#556070] dark:text-[#8FA0B2]">
        <h2 className="font-display text-lg font-semibold text-[#0E131A] dark:text-[#F1F5F8]">
          4. Official platform notice
        </h2>
        <p>{config.officialWarning}</p>
      </section>

      <div className="pt-4">
        <button
          type="button"
          onClick={() => onNavigate('/rules')}
          className="text-sm font-medium text-[var(--zavora-accent)] hover:underline"
        >
          View Community Rules &amp; Ban Appeals
        </button>
      </div>
    </article>
  );
}
