import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, HeartHandshake, Loader2, Lock, Save } from 'lucide-react';
import type { SiteConfig } from '../../shared/types.js';

interface AdminProfileCardProps {
  config: SiteConfig | null;
  authFetch: (path: string, init?: RequestInit) => Promise<Response>;
  onConfigUpdated: (next: SiteConfig) => void;
  showToast: (kind: 'ok' | 'err', text: string) => void;
  defaultOpen?: boolean;
}

export function AdminProfileCard({
  config,
  authFetch,
  onConfigUpdated,
  showToast,
  defaultOpen = false,
}: AdminProfileCardProps) {
  const [open, setOpen] = useState(defaultOpen);
  const [name, setName] = useState(config?.adminProfileName || '');
  const [nickname, setNickname] = useState(config?.adminProfileNickname || '');
  const [tone, setTone] = useState<'best_friend' | 'loyal_partner' | 'respectful_assistant'>(
    config?.adminAiTone || 'best_friend'
  );
  const [language, setLanguage] = useState<'auto' | 'bn' | 'banglish' | 'en'>(
    config?.adminAiLanguage || 'auto'
  );
  const [notes, setNotes] = useState(config?.adminProfileNotes || '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!config) return;
    setName(config.adminProfileName || '');
    setNickname(config.adminProfileNickname || '');
    setTone(config.adminAiTone || 'best_friend');
    setLanguage(config.adminAiLanguage || 'auto');
    setNotes(config.adminProfileNotes || '');
  }, [
    config?.adminProfileName,
    config?.adminProfileNickname,
    config?.adminAiTone,
    config?.adminAiLanguage,
    config?.adminProfileNotes,
  ]);

  if (!config) return null;

  const displayWho = nickname.trim() || name.trim() || 'Not set yet';
  const toneLabel =
    tone === 'best_friend'
      ? 'Best Friend'
      : tone === 'loyal_partner'
        ? 'Loyal Partner'
        : 'Respectful Assistant';

  const handleSave = async () => {
    setSaving(true);
    try {
      const res = await authFetch('/api/admin/config', {
        method: 'PUT',
        body: JSON.stringify({
          adminProfileName: name.trim(),
          adminProfileNickname: nickname.trim(),
          adminAiTone: tone,
          adminAiLanguage: language,
          adminProfileNotes: notes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('err', data.error || 'Could not save Admin Profile.');
        return;
      }
      if (data.config) onConfigUpdated(data.config);
      showToast('ok', 'Admin Profile saved! AI will now remember you personally.');
      setOpen(false);
    } catch {
      showToast('err', 'Network error while saving profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#131A22] overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F8FAFB] dark:hover:bg-[#17202A] transition-colors"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] flex items-center justify-center shrink-0">
            <HeartHandshake className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-display text-sm font-semibold">
                My Admin Profile &amp; AI Memory
              </span>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold">
                <Lock className="w-2.5 h-2.5" /> Private
              </span>
            </div>
            <p className="text-[11px] text-[#556070] dark:text-[#8FA0B2] truncate mt-0.5">
              Calls you: <strong>{displayWho}</strong> • Mode: <strong>{toneLabel}</strong>
              {notes.trim() ? ' • Personal notes active' : ''}
            </p>
          </div>
        </div>
        <span className="text-[#556070] dark:text-[#8FA0B2] shrink-0">
          {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </span>
      </button>

      {open && (
        <div className="px-4 pb-4 pt-2 border-t border-[#E2E6EC] dark:border-[#232E3B] space-y-3">
          <p className="text-[11px] text-[#556070] dark:text-[#8FA0B2]">
            Set your details here so your AI always recognizes you personally, remembers your preferences, and talks with you like a true friend. regular users can never see this.
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs">
              <span className="font-medium text-[#374151] dark:text-[#CBD5E1]">Your Name</span>
              <input
                type="text"
                maxLength={60}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Swapnil"
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F8FAFB] dark:bg-[#0D131A] text-xs"
              />
            </label>
            <label className="block text-xs">
              <span className="font-medium text-[#374151] dark:text-[#CBD5E1]">
                What should AI call you? (Nickname)
              </span>
              <input
                type="text"
                maxLength={40}
                value={nickname}
                onChange={(e) => setNickname(e.target.value)}
                placeholder="e.g. ভাই / বন্ধু / Boss / Swapnil"
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F8FAFB] dark:bg-[#0D131A] text-xs"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block text-xs">
              <span className="font-medium text-[#374151] dark:text-[#CBD5E1]">
                How AI talks with you
              </span>
              <select
                value={tone}
                onChange={(e) =>
                  setTone(e.target.value as 'best_friend' | 'loyal_partner' | 'respectful_assistant')
                }
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F8FAFB] dark:bg-[#0D131A] text-xs"
              >
                <option value="best_friend">Best Friend (বন্ধুর মতো)</option>
                <option value="loyal_partner">Loyal Partner (বিশ্বস্ত পার্টনার)</option>
                <option value="respectful_assistant">Respectful Assistant (ভদ্র অ্যাসিস্ট্যান্ট)</option>
              </select>
            </label>
            <label className="block text-xs">
              <span className="font-medium text-[#374151] dark:text-[#CBD5E1]">
                Preferred Language
              </span>
              <select
                value={language}
                onChange={(e) =>
                  setLanguage(e.target.value as 'auto' | 'bn' | 'banglish' | 'en')
                }
                className="mt-1 w-full h-9 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F8FAFB] dark:bg-[#0D131A] text-xs"
              >
                <option value="auto">Auto (Match my message)</option>
                <option value="bn">বাংলা (Bengali)</option>
                <option value="banglish">Banglish</option>
                <option value="en">English</option>
              </select>
            </label>
          </div>

          <label className="block text-xs">
            <span className="font-medium text-[#374151] dark:text-[#CBD5E1]">
              Personal Details &amp; Custom Rules for AI to Remember
            </span>
            <textarea
              rows={3}
              maxLength={1200}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="যেমন: আমি ZAVORA-র মালিক। আমার সাথে সবসময় বন্ধুর মতো আন্তরিকভাবে কথা বলবে, সহজ বাংলায় বুঝাবে, আর ওয়েবসাইটের কোনো সমস্যা দেখলে সাথে সাথে জানাবে..."
              className="mt-1 w-full p-2.5 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F8FAFB] dark:bg-[#0D131A] text-xs resize-none"
            />
          </label>

          <div className="flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSave()}
              className="h-9 px-5 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save My Profile
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
