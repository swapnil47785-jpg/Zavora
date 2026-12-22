import { useEffect, useRef, useState } from 'react';
import {
  ImagePlus,
  Link2,
  Loader2,
  Save,
  Share2,
  Trash2,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { SiteConfig } from '../../shared/types.js';
import { apiUrl, parseJsonSafe } from '../lib/api.js';
import { playBase64Audio, speakSweetFemaleFallback, stopActiveVoice } from '../lib/voice.js';

interface AdminShareSettingsCardProps {
  config: SiteConfig | null;
  authFetch: (path: string, init?: RequestInit) => Promise<Response>;
  onConfigUpdated: (next: SiteConfig) => void;
  showToast: (kind: 'ok' | 'err', text: string) => void;
}

export function AdminShareSettingsCard({
  config,
  authFetch,
  onConfigUpdated,
  showToast,
}: AdminShareSettingsCardProps) {
  const [shareEnabled, setShareEnabled] = useState(config?.shareEnabled !== false);
  const [shareLinkUrl, setShareLinkUrl] = useState(config?.shareLinkUrl ?? '');
  const [previewTitle, setPreviewTitle] = useState(config?.sharePreviewTitle ?? '');
  const [previewDesc, setPreviewDesc] = useState(config?.sharePreviewDescription ?? '');
  const [previewImage, setPreviewImage] = useState(config?.sharePreviewImage ?? '');
  const [voiceText, setVoiceText] = useState(config?.shareVoiceText ?? '');
  const [reminderEnabled, setReminderEnabled] = useState(config?.shareReminderEnabled !== false);
  const [threshold, setThreshold] = useState(config?.shareReminderThreshold ?? 8);
  const [saving, setSaving] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [testingVoice, setTestingVoice] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!config) return;
    setShareEnabled(config.shareEnabled !== false);
    setShareLinkUrl(config.shareLinkUrl ?? '');
    setPreviewTitle(config.sharePreviewTitle ?? '');
    setPreviewDesc(config.sharePreviewDescription ?? '');
    setPreviewImage(config.sharePreviewImage ?? '');
    setVoiceText(config.shareVoiceText ?? '');
    setReminderEnabled(config.shareReminderEnabled !== false);
    setThreshold(config.shareReminderThreshold ?? 8);
  }, [
    config?.shareEnabled,
    config?.shareLinkUrl,
    config?.sharePreviewTitle,
    config?.sharePreviewDescription,
    config?.sharePreviewImage,
    config?.shareVoiceText,
    config?.shareReminderEnabled,
    config?.shareReminderThreshold,
  ]);

  useEffect(() => () => stopActiveVoice(), []);

  if (!config) return null;

  const siteName = config.siteName || 'ZAVORA';
  const defaultOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const activeUrl = shareLinkUrl.trim() || defaultOrigin;
  const activeTitle = previewTitle.trim() || `${siteName} — Anonymous Chat & Live 2-Player Games`;
  const activeDesc =
    previewDesc.trim() ||
    'Talk to one random stranger instantly. Text only, no signup, zero chat history, and live 2-player games directly inside chat.';
  const activeImage = previewImage.trim()
    ? previewImage.trim().startsWith('http')
      ? previewImage.trim()
      : apiUrl(previewImage.trim())
    : apiUrl('/og-preview.jpg');

  const activeHost = (() => {
    try {
      return new URL(activeUrl).hostname.toUpperCase();
    } catch {
      return siteName.toUpperCase();
    }
  })();

  const defaultVoiceSample = `হাই বন্ধু! ${siteName}-এ চ্যাট করে আর গেম খেলে নিশ্চয়ই অনেক ভালো লাগছে? প্লিজ আমাদের ওয়েবসাইটের লিংকটা তোমার বন্ধুদের সাথে ফেসবুক বা মেসেঞ্জারে শেয়ার করে দাও না, যেন আরও নতুন বন্ধু আমাদের সাথে যোগ দিতে পারে!`;

  const persistPatch = async (patch: Partial<SiteConfig>, okMsg: string) => {
    setSaving(true);
    try {
      const res = await authFetch('/api/admin/config', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('err', data.error || 'Could not save share settings.');
        return false;
      }
      if (data.config) onConfigUpdated(data.config);
      showToast('ok', okMsg);
      return true;
    } catch {
      showToast('err', 'Network error while saving share settings.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAll = () => {
    persistPatch(
      {
        shareEnabled,
        shareLinkUrl: shareLinkUrl.trim(),
        sharePreviewTitle: previewTitle.trim(),
        sharePreviewDescription: previewDesc.trim(),
        sharePreviewImage: previewImage.trim(),
        shareVoiceText: voiceText.trim(),
        shareReminderEnabled: reminderEnabled,
        shareReminderThreshold: Math.max(2, Math.min(100, Number(threshold) || 8)),
      },
      'Share link, preview card & AI voice reminder saved!'
    );
  };

  const handleClearLink = async () => {
    setShareLinkUrl('');
    await persistPatch({ shareLinkUrl: '' }, 'Custom share link deleted (reverted to site URL).');
  };

  const handleImageUpload = async (file: File | null) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      showToast('err', 'Preview image must be under 5 MB.');
      return;
    }
    setUploadingImg(true);
    try {
      const buf = await file.arrayBuffer();
      const res = await authFetch('/api/admin/share-preview/image', {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: buf,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('err', data.error || 'Image upload failed.');
        return;
      }
      if (data.config) onConfigUpdated(data.config);
      if (data.imageUrl) setPreviewImage(String(data.imageUrl));
      showToast('ok', 'Facebook / Messenger preview photo uploaded!');
    } catch {
      showToast('err', 'Upload failed. Please try again.');
    } finally {
      setUploadingImg(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleResetImage = async () => {
    setUploadingImg(true);
    try {
      const res = await authFetch('/api/admin/share-preview/image', { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('err', data.error || 'Could not remove image.');
        return;
      }
      if (data.config) onConfigUpdated(data.config);
      setPreviewImage('');
      showToast('ok', 'Reset to default website preview image.');
    } catch {
      showToast('err', 'Network error.');
    } finally {
      setUploadingImg(false);
    }
  };

  const handleTestVoice = async () => {
    if (testingVoice) {
      stopActiveVoice();
      setTestingVoice(false);
      return;
    }
    // Save latest voiceText first so the server speaks the exact text in the box
    const saved = await persistPatch(
      { shareVoiceText: voiceText.trim() },
      'Voice text updated — playing preview...'
    );
    if (!saved) return;
    setTestingVoice(true);
    try {
      const res = await fetch(apiUrl('/api/public/share-voice'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const { data } = await parseJsonSafe<{
        text?: string;
        audioBase64?: string | null;
        mimeType?: string;
      }>(res);
      const txt = data?.text || voiceText.trim() || defaultVoiceSample;
      if (data?.audioBase64) {
        const started = playBase64Audio(data.audioBase64, data.mimeType || 'audio/wav', () =>
          setTestingVoice(false)
        );
        if (!started) {
          speakSweetFemaleFallback(txt, {
            lang: 'bn',
            tone: 'sweet',
            onEnd: () => setTestingVoice(false),
          });
        }
      } else {
        speakSweetFemaleFallback(txt, {
          lang: 'bn',
          tone: 'sweet',
          onEnd: () => setTestingVoice(false),
        });
      }
    } catch {
      speakSweetFemaleFallback(voiceText.trim() || defaultVoiceSample, {
        lang: 'bn',
        tone: 'sweet',
        onEnd: () => setTestingVoice(false),
      });
    }
  };

  return (
    <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div className="w-9 h-9 rounded-lg bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] inline-flex items-center justify-center shrink-0">
            <Share2 className="w-4 h-4" />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold">
              Share Link, Facebook Preview &amp; AI Voice Reminder
            </h2>
            <p className="text-xs text-[#556070] dark:text-[#8FA0B2] mt-0.5">
              Edit or delete the share link &amp; preview photo shown on Facebook &amp; Messenger, and customize what the sweet female AI voice says to users who chat or play games without sharing.
            </p>
          </div>
        </div>
        <label className="inline-flex items-center gap-2 text-xs font-medium cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={shareEnabled}
            disabled={saving}
            onChange={(e) => {
              const v = e.target.checked;
              setShareEnabled(v);
              persistPatch({ shareEnabled: v }, v ? 'Share button turned ON.' : 'Share button turned OFF.');
            }}
            className="w-4 h-4 accent-[var(--zavora-accent)]"
          />
          <span>Share Button ON</span>
        </label>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Controls Column */}
        <div className="lg:col-span-7 space-y-3.5">
          {/* Custom Share Link */}
          <div>
            <label className="block text-xs font-medium text-[#556070] dark:text-[#8FA0B2] mb-1">
              Share Link URL (Add / Edit / Delete)
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Link2 className="w-3.5 h-3.5 text-[#556070] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={shareLinkUrl}
                  onChange={(e) => setShareLinkUrl(e.target.value)}
                  placeholder={defaultOrigin || 'https://your-site.com'}
                  className="w-full h-10 pl-8 pr-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm font-mono-data"
                />
              </div>
              {shareLinkUrl.trim() && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleClearLink}
                  title="Delete custom share link"
                  className="h-10 px-3 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              )}
            </div>
            <p className="mt-1 text-[11px] text-[#556070] dark:text-[#8FA0B2]">
              Leave empty to automatically use your live website address.
            </p>
          </div>

          {/* Preview Title & Description */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#556070] dark:text-[#8FA0B2] mb-1">
                Facebook / Messenger Preview Title
              </label>
              <input
                value={previewTitle}
                onChange={(e) => setPreviewTitle(e.target.value.slice(0, 90))}
                placeholder={`${siteName} — Anonymous Chat & Games`}
                className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#556070] dark:text-[#8FA0B2] mb-1">
                Preview Image (Upload or URL)
              </label>
              <div className="flex gap-1.5">
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="hidden"
                  onChange={(e) => handleImageUpload(e.target.files?.[0] || null)}
                />
                <button
                  type="button"
                  disabled={uploadingImg}
                  onClick={() => fileRef.current?.click()}
                  className="flex-1 h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] hover:border-[var(--zavora-accent)] text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  {uploadingImg ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ImagePlus className="w-3.5 h-3.5 text-[var(--zavora-accent)]" />
                  )}
                  Upload Photo
                </button>
                {previewImage.trim() && (
                  <button
                    type="button"
                    disabled={uploadingImg}
                    onClick={handleResetImage}
                    aria-label="Reset preview image"
                    title="Reset to default image"
                    className="w-10 h-10 rounded-lg border border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400 inline-flex items-center justify-center shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[#556070] dark:text-[#8FA0B2] mb-1">
              Facebook / Messenger Preview Description
            </label>
            <textarea
              rows={2}
              value={previewDesc}
              onChange={(e) => setPreviewDesc(e.target.value.slice(0, 220))}
              placeholder="Talk to one random stranger instantly. Text only, no signup, and live 2-player games!"
              className="w-full px-3 py-2 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm resize-none"
            />
          </div>

          {/* AI Voice Reminder Message */}
          <div className="pt-2 border-t border-[#E2E6EC] dark:border-[#232E3B] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
                AI Voice Share Message (Bengali)
              </label>
              <div className="flex items-center gap-3 text-xs">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={reminderEnabled}
                    disabled={saving}
                    onChange={(e) => setReminderEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[var(--zavora-accent)]"
                  />
                  <span>Auto-remind ON</span>
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <span className="text-[#556070] dark:text-[#8FA0B2]">After msgs:</span>
                  <input
                    type="number"
                    min={2}
                    max={100}
                    value={threshold}
                    onChange={(e) =>
                      setThreshold(Math.max(2, Math.min(100, Number(e.target.value) || 8)))
                    }
                    className="w-14 h-8 px-1.5 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] font-mono-data text-xs text-center"
                  />
                </label>
              </div>
            </div>
            <textarea
              rows={3}
              value={voiceText}
              onChange={(e) => setVoiceText(e.target.value.slice(0, 400))}
              placeholder={defaultVoiceSample}
              className="w-full px-3 py-2 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm leading-relaxed resize-none"
            />
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={handleSaveAll}
                className="h-9 px-4 rounded-lg bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-50 text-[#0D1B21] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Save Share Settings'}
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleTestVoice}
                className="h-9 px-3.5 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] hover:border-[var(--zavora-accent)] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                {testingVoice ? (
                  <VolumeX className="w-3.5 h-3.5 text-rose-500" />
                ) : (
                  <Volume2 className="w-3.5 h-3.5 text-[var(--zavora-accent)]" />
                )}
                {testingVoice ? 'Stop Voice' : 'Test AI Voice'}
              </button>
            </div>
          </div>
        </div>

        {/* Live Facebook / Messenger Preview Card */}
        <div className="lg:col-span-5">
          <p className="text-xs font-medium text-[#556070] dark:text-[#8FA0B2] mb-2">
            Live Facebook &amp; Messenger Preview
          </p>
          <div className="rounded-xl overflow-hidden border border-[#DEE5E7] dark:border-[#232E3B] bg-[#F2F3F5] dark:bg-[#1B2430] shadow-xs">
            <div className="aspect-[1200/630] bg-[#0D1B21] overflow-hidden">
              <img
                src={activeImage}
                alt="Social preview"
                className="w-full h-full object-cover"
                onError={(e) => {
                  (e.currentTarget as HTMLImageElement).src = apiUrl('/og-preview.jpg');
                }}
              />
            </div>
            <div className="px-3.5 py-2.5 space-y-0.5">
              <p className="text-[10px] font-semibold tracking-wider text-[#65676B] dark:text-[#9AA6B2] truncate">
                {activeHost}
              </p>
              <p className="text-sm font-bold text-[#050505] dark:text-[#EDF3F5] line-clamp-1">
                {activeTitle}
              </p>
              <p className="text-xs text-[#65676B] dark:text-[#9AA6B2] line-clamp-2">
                {activeDesc}
              </p>
            </div>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-[#556070] dark:text-[#8FA0B2]">
            When users post this link on Facebook or send it in Messenger, this photo and card automatically appear.
          </p>
        </div>
      </div>
    </div>
  );
}
