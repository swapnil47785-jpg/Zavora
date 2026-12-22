import { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, Save, Trash2, User } from 'lucide-react';
import type { SiteConfig } from '../../shared/types.js';
import { VerifiedBadge } from './VerifiedBadge.js';

interface AdminChatProfileCardProps {
  config: SiteConfig | null;
  authFetch: (path: string, init?: RequestInit) => Promise<Response>;
  onConfigUpdated: (next: SiteConfig) => void;
  showToast: (kind: 'ok' | 'err', text: string) => void;
}

function compressProfileImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const size = 256;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas not supported.'));
          return;
        }
        const scale = Math.max(size / img.width, size / img.height);
        const sw = size / scale;
        const sh = size / scale;
        const sx = (img.width - sw) / 2;
        const sy = (img.height - sh) / 2;
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, size, size);
        const webp = canvas.toDataURL('image/webp', 0.85);
        if (webp.startsWith('data:image/webp') && webp.length < 400_000) {
          resolve(webp);
          return;
        }
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export function AdminChatProfileCard({
  config,
  authFetch,
  onConfigUpdated,
  showToast,
}: AdminChatProfileCardProps) {
  const [name, setName] = useState(config?.adminChatName ?? 'Admin');
  const [avatar, setAvatar] = useState(config?.adminChatAvatar ?? '');
  const [showName, setShowName] = useState(config?.adminChatShowName !== false);
  const [showVerified, setShowVerified] = useState(config?.adminChatShowVerified !== false);
  const [showAvatar, setShowAvatar] = useState(config?.adminChatShowAvatar !== false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!config) return;
    setName(config.adminChatName ?? 'Admin');
    setAvatar(config.adminChatAvatar ?? '');
    setShowName(config.adminChatShowName !== false);
    setShowVerified(config.adminChatShowVerified !== false);
    setShowAvatar(config.adminChatShowAvatar !== false);
  }, [
    config?.adminChatName,
    config?.adminChatAvatar,
    config?.adminChatShowName,
    config?.adminChatShowVerified,
    config?.adminChatShowAvatar,
  ]);

  if (!config) return null;

  const persistPatch = async (patch: Partial<SiteConfig>, okMsg: string) => {
    setSaving(true);
    try {
      const res = await authFetch('/api/admin/config', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('err', data.error || 'Could not save admin chat profile.');
        return;
      }
      if (data.config) onConfigUpdated(data.config);
      showToast('ok', okMsg);
    } catch {
      showToast('err', 'Network error while saving profile.');
    } finally {
      setSaving(false);
    }
  };

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('err', 'Please choose a valid image file.');
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await compressProfileImage(file);
      const res = await authFetch('/api/admin/chat-profile/avatar', {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('err', data.error || 'Could not upload profile photo.');
        return;
      }
      if (data.config) {
        setAvatar(data.config.adminChatAvatar || '');
        onConfigUpdated(data.config);
      }
      showToast('ok', 'Admin chat photo updated live!');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Photo upload failed.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleRemovePhoto = async () => {
    setUploading(true);
    try {
      const res = await authFetch('/api/admin/chat-profile/avatar', {
        method: 'POST',
        body: JSON.stringify({ dataUrl: '' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.config) {
        setAvatar('');
        onConfigUpdated(data.config);
        showToast('ok', 'Admin chat photo removed.');
      }
    } catch {
      showToast('err', 'Could not remove photo.');
    } finally {
      setUploading(false);
    }
  };

  const previewName = showName && name.trim() ? name.trim() : 'Chatting with a stranger';
  const anyVisible = (showName && name.trim()) || showVerified || (showAvatar && avatar);

  return (
    <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold flex items-center gap-2">
            Admin Chat Profile &amp; Blue Verified Badge
            <VerifiedBadge size={17} title="Blue Verified Badge" />
          </h2>
          <p className="text-xs text-[#556070] dark:text-[#8FA0B2] mt-0.5">
            Change how your Admin account appears to users inside 1-to-1 chat. Turn off Name, Blue Verified tick, or Photo anytime — when OFF, no user can see it.
          </p>
        </div>
        <span
          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
            anyVisible
              ? 'bg-[#E7F3FF] dark:bg-[#12263F] text-[#1877F2]'
              : 'bg-[#EFF2F5] dark:bg-[#1C2530] text-[#556070] dark:text-[#8FA0B2]'
          }`}
        >
          {anyVisible ? 'Visible in chat' : 'Hidden (looks like stranger)'}
        </span>
      </div>

      {/* Live Chat Header Preview */}
      <div className="rounded-2xl border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F3F6F6] dark:bg-[#0B0F14] p-3.5">
        <p className="text-[10px] uppercase tracking-wide font-semibold text-[#556070] dark:text-[#8FA0B2] mb-2">
          Live Preview (what users see)
        </p>
        <div className="bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-2xl px-3.5 py-2.5 flex items-center gap-3">
          {showAvatar && avatar ? (
            <img
              src={avatar}
              alt="Admin preview"
              className="w-9 h-9 rounded-full object-cover border border-[#DEE5E7] dark:border-[#22303B] shrink-0"
            />
          ) : (
            <div className="w-9 h-9 rounded-full bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] inline-flex items-center justify-center shrink-0">
              <User className="w-4 h-4" />
            </div>
          )}
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 text-sm font-display font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
              <span className="truncate">{previewName}</span>
              {showVerified && <VerifiedBadge size={16} />}
            </div>
            <p className="text-[11px] text-[#53646B] dark:text-[#8B9FA9] leading-none mt-0.5">
              Online now
            </p>
          </div>
        </div>
      </div>

      {/* Profile Photo Upload + Display Name */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-end">
        <div className="sm:col-span-5 flex items-center gap-3">
          <div className="w-14 h-14 rounded-full overflow-hidden border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] inline-flex items-center justify-center shrink-0">
            {avatar ? (
              <img src={avatar} alt="Admin chat avatar" className="w-full h-full object-cover" />
            ) : (
              <User className="w-6 h-6 text-[#8FA0B2]" />
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => void handleUpload(e.target.files?.[0])}
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
              className="h-8 px-3 rounded-lg bg-[var(--zavora-accent-soft)] text-[#0D1B21] dark:text-[#EDF3F5] border border-[var(--zavora-accent)]/40 text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Camera className="w-3.5 h-3.5" />}
              {avatar ? 'Change photo' : 'Upload photo'}
            </button>
            {avatar && (
              <button
                type="button"
                disabled={uploading}
                onClick={() => void handleRemovePhoto()}
                className="text-[11px] text-[#C4322B] hover:underline inline-flex items-center gap-1 w-fit"
              >
                <Trash2 className="w-3 h-3" />
                Remove photo
              </button>
            )}
          </div>
        </div>

        <div className="sm:col-span-7 flex items-end gap-2">
          <div className="flex-1 min-w-0">
            <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">
              Admin Chat Display Name
            </label>
            <input
              type="text"
              maxLength={40}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Admin"
              className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm"
            />
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={() =>
              void persistPatch(
                { adminChatName: name.trim() },
                'Admin chat name saved & updated live!'
              )
            }
            className="h-10 px-4 rounded-lg bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-50 text-[#0D1B21] text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            Save
          </button>
        </div>
      </div>

      {/* 3 Independent Instant ON/OFF Toggles */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1">
        <button
          type="button"
          disabled={saving}
          onClick={() => {
            const next = !showName;
            setShowName(next);
            void persistPatch(
              { adminChatShowName: next },
              next ? 'Admin name is now VISIBLE in chat.' : 'Admin name is now HIDDEN from users.'
            );
          }}
          className={`h-11 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${
            showName
              ? 'bg-[var(--zavora-accent-soft)] border-[var(--zavora-accent)] text-[#0D1B21] dark:text-[#EDF3F5]'
              : 'bg-[#F7F8FA] dark:bg-[#0B0F14] border-[#E2E6EC] dark:border-[#232E3B] text-[#556070] dark:text-[#8FA0B2]'
          }`}
        >
          <span>Show Name</span>
          <span className="font-mono-data text-[11px]">{showName ? 'ON' : 'OFF'}</span>
        </button>

        <button
          type="button"
          disabled={saving}
          onClick={() => {
            const next = !showVerified;
            setShowVerified(next);
            void persistPatch(
              { adminChatShowVerified: next },
              next
                ? 'Blue Verified badge is now VISIBLE to users.'
                : 'Blue Verified badge is now HIDDEN from users.'
            );
          }}
          className={`h-11 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${
            showVerified
              ? 'bg-[#E7F3FF] dark:bg-[#12263F] border-[#1877F2]/60 text-[#1877F2]'
              : 'bg-[#F7F8FA] dark:bg-[#0B0F14] border-[#E2E6EC] dark:border-[#232E3B] text-[#556070] dark:text-[#8FA0B2]'
          }`}
        >
          <span className="inline-flex items-center gap-1.5">
            <VerifiedBadge size={14} />
            Blue Verify
          </span>
          <span className="font-mono-data text-[11px]">{showVerified ? 'ON' : 'OFF'}</span>
        </button>

        <button
          type="button"
          disabled={saving}
          onClick={() => {
            const next = !showAvatar;
            setShowAvatar(next);
            void persistPatch(
              { adminChatShowAvatar: next },
              next ? 'Admin profile photo is now VISIBLE in chat.' : 'Admin profile photo is now HIDDEN.'
            );
          }}
          className={`h-11 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${
            showAvatar
              ? 'bg-[var(--zavora-accent-soft)] border-[var(--zavora-accent)] text-[#0D1B21] dark:text-[#EDF3F5]'
              : 'bg-[#F7F8FA] dark:bg-[#0B0F14] border-[#E2E6EC] dark:border-[#232E3B] text-[#556070] dark:text-[#8FA0B2]'
          }`}
        >
          <span>Show Photo</span>
          <span className="font-mono-data text-[11px]">{showAvatar ? 'ON' : 'OFF'}</span>
        </button>
      </div>
    </div>
  );
}
