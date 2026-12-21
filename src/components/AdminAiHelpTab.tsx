import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ImagePlus,
  Loader2,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import type { AiHelpSessionDetail, AiHelpSessionSummary, SiteConfig } from '../../shared/types.js';
import { AiAvatar, saveCachedAiAvatar } from './HelpCenterAiChat.js';

interface AdminAiHelpTabProps {
  config: SiteConfig | null;
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onConfigUpdated: (config: SiteConfig) => void;
  showToast: (kind: 'ok' | 'err', text: string) => void;
}

async function compressGalleryImage(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image.'));
      el.src = objectUrl;
    });

    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image processing is not available.');

    // Center-crop square avatar
    const minSide = Math.min(img.naturalWidth || img.width, img.naturalHeight || img.height);
    const sx = Math.max(0, ((img.naturalWidth || img.width) - minSide) / 2);
    const sy = Math.max(0, ((img.naturalHeight || img.height) - minSide) / 2);
    ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);

    const webp = canvas.toDataURL('image/webp', 0.86);
    if (webp.startsWith('data:image/webp') && webp.length <= 500_000) return webp;
    return canvas.toDataURL('image/jpeg', 0.86);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function AdminAiHelpTab({
  config,
  authFetch,
  onConfigUpdated,
  showToast,
}: AdminAiHelpTabProps) {
  const [aiEnabled, setAiEnabled] = useState(config?.aiHelpEnabled ?? true);
  const [aiName, setAiName] = useState(config?.aiAssistantName || 'ZAVORA Assistant');
  const [aiGreeting, setAiGreeting] = useState(config?.aiAssistantGreeting || '');
  const [aiInstructions, setAiInstructions] = useState(config?.aiAssistantInstructions || '');
  const [savingSettings, setSavingSettings] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [filter, setFilter] = useState<'all' | 'needs_permission' | 'active' | 'resolved'>('all');
  const [sessions, setSessions] = useState<AiHelpSessionSummary[]>([]);
  const [geminiConfigured, setGeminiConfigured] = useState<boolean | null>(null);
  const [loadingList, setLoadingList] = useState(false);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeDetail, setActiveDetail] = useState<AiHelpSessionDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [replyNote, setReplyNote] = useState('');
  const [deciding, setDeciding] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!config) return;
    setAiEnabled(config.aiHelpEnabled);
    setAiName(config.aiAssistantName || 'ZAVORA Assistant');
    setAiGreeting(config.aiAssistantGreeting || '');
    setAiInstructions(config.aiAssistantInstructions || '');
  }, [config]);

  const loadList = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await authFetch(`/api/admin/ai-help?status=${filter}`);
      if (res.ok) {
        const data = await res.json();
        setSessions(Array.isArray(data.sessions) ? data.sessions : []);
        setGeminiConfigured(Boolean(data.geminiConfigured));
      }
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to load AI help chats.');
    } finally {
      setLoadingList(false);
    }
  }, [authFetch, filter, showToast]);

  const loadDetail = useCallback(
    async (chatId: string) => {
      setLoadingDetail(true);
      try {
        const res = await authFetch(`/api/admin/ai-help/${encodeURIComponent(chatId)}`);
        if (res.ok) {
          const data = await res.json();
          setActiveDetail(data.session || null);
        }
      } catch (err) {
        showToast('err', err instanceof Error ? err.message : 'Failed to load conversation.');
      } finally {
        setLoadingDetail(false);
      }
    },
    [authFetch, showToast]
  );

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedId) {
      loadDetail(selectedId);
    } else {
      setActiveDetail(null);
    }
  }, [selectedId, loadDetail]);

  const saveSettings = async () => {
    setSavingSettings(true);
    try {
      const res = await authFetch('/api/admin/config', {
        method: 'PUT',
        body: JSON.stringify({
          aiHelpEnabled: aiEnabled,
          aiAssistantName: aiName.trim() || 'ZAVORA Assistant',
          aiAssistantGreeting: aiGreeting.trim(),
          aiAssistantInstructions: aiInstructions.trim(),
        }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        showToast('err', d.error || 'Could not save AI settings.');
        return;
      }
      const data = await res.json();
      if (data.config) onConfigUpdated(data.config);
      showToast('ok', 'AI Help Center settings saved & pushed to all users.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleGalleryUpload = async (file: File | undefined) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('err', 'Please choose a valid image file from your gallery.');
      return;
    }
    setUploadingAvatar(true);
    try {
      const dataUrl = await compressGalleryImage(file);
      const res = await authFetch('/api/admin/ai/avatar', {
        method: 'POST',
        body: JSON.stringify({ dataUrl }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('err', data.error || 'Photo upload failed.');
        return;
      }
      if (data.config) {
        saveCachedAiAvatar(data.config.aiAssistantAvatar || '');
        onConfigUpdated(data.config);
      }
      showToast('ok', 'AI profile photo updated! All users can see it now.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Could not upload photo.');
    } finally {
      setUploadingAvatar(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleRemoveAvatar = async () => {
    setUploadingAvatar(true);
    try {
      const res = await authFetch('/api/admin/ai/avatar', {
        method: 'POST',
        body: JSON.stringify({ dataUrl: '' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.config) {
        saveCachedAiAvatar('');
        onConfigUpdated(data.config);
        showToast('ok', 'AI profile photo removed.');
      }
    } catch {
      showToast('err', 'Could not remove photo.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleDecision = async (decision: 'approved' | 'rejected' | 'resolved' | 'reply') => {
    if (!activeDetail) return;
    if (decision === 'reply' && !replyNote.trim()) {
      showToast('err', 'Please write a message first.');
      return;
    }
    setDeciding(true);
    try {
      const res = await authFetch(`/api/admin/ai-help/${encodeURIComponent(activeDetail.id)}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, note: replyNote.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('err', data.error || 'Could not update request.');
        return;
      }
      setActiveDetail(data.session || null);
      setReplyNote('');
      loadList();
      showToast(
        'ok',
        decision === 'approved'
          ? 'Approved and sent to user.'
          : decision === 'rejected'
          ? 'Declined and sent to user.'
          : decision === 'resolved'
          ? 'Marked resolved.'
          : 'Reply sent to user.'
      );
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to send reply.');
    } finally {
      setDeciding(false);
    }
  };

  const handleDeleteSession = async (chatId: string) => {
    setDeleting(true);
    try {
      const res = await authFetch(`/api/admin/ai-help/${encodeURIComponent(chatId)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        showToast('err', d.error || 'Could not delete conversation.');
        return;
      }
      setConfirmDeleteId(null);
      if (selectedId === chatId) {
        setSelectedId(null);
        setActiveDetail(null);
      }
      await loadList();
      showToast('ok', 'Conversation deleted.');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to delete conversation.');
    } finally {
      setDeleting(false);
    }
  };

  const handleClearAll = async () => {
    setDeleting(true);
    try {
      const res = await authFetch('/api/admin/ai-help', { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('err', data.error || 'Could not clear conversations.');
        return;
      }
      setConfirmClearAll(false);
      setConfirmDeleteId(null);
      setSelectedId(null);
      setActiveDetail(null);
      await loadList();
      showToast('ok', `Deleted ${Number(data.deleted || 0)} conversation(s).`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to clear conversations.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">AI Help Center &amp; Permissions</h1>
          <p className="text-xs text-[#556070] dark:text-[#8FA0B2]">
            Customize the Help Center Gemini assistant, upload its profile photo, and review user messages. Chats auto-delete after 24 hours.
          </p>
        </div>
        <button
          type="button"
          onClick={loadList}
          className="h-9 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#EFF2F5] dark:hover:bg-[#1A232E]"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loadingList ? 'animate-spin' : ''}`} />
          Refresh chats
        </button>
      </div>

      {/* Settings & Avatar Upload */}
      <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <AiAvatar src={config?.aiAssistantAvatar} name={aiName || 'AI'} size={56} />
            <div>
              <p className="text-sm font-semibold">{aiName || 'ZAVORA Assistant'}</p>
              <p className="text-xs text-[#556070] dark:text-[#8FA0B2]">
                {geminiConfigured === false
                  ? 'Gemini is not active yet: set GEMINI_API_KEY in your host server Environment (e.g. Render → Environment, or Settings > Secrets) and redeploy.'
                  : geminiConfigured === true
                  ? 'Gemini AI service is connected via server environment.'
                  : 'Checking Gemini service status...'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleGalleryUpload(e.target.files?.[0])}
            />
            <button
              type="button"
              disabled={uploadingAvatar}
              onClick={() => fileInputRef.current?.click()}
              className="h-9 px-3.5 rounded-lg bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              {uploadingAvatar ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ImagePlus className="w-3.5 h-3.5" />
              )}
              Upload from gallery
            </button>
            {config?.aiAssistantAvatar && (
              <button
                type="button"
                disabled={uploadingAvatar}
                onClick={handleRemoveAvatar}
                className="h-9 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] text-xs font-medium text-[#C4322B] hover:bg-[#FEF2F2] dark:hover:bg-[#2C1618] inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#E2E6EC] dark:border-[#232E3B]">
          <div>
            <label className="block text-xs font-medium text-[#556070] dark:text-[#8FA0B2] mb-1.5">
              AI Assistant Name
            </label>
            <input
              type="text"
              value={aiName}
              onChange={(e) => setAiName(e.target.value.slice(0, 48))}
              placeholder="e.g. ZAVORA Helper"
              className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm"
            />
          </div>

          <label className="flex items-center justify-between gap-3 px-4 py-2 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] cursor-pointer text-sm md:mt-6 h-10">
            <span>Enable AI Help Center</span>
            <input
              type="checkbox"
              checked={aiEnabled}
              onChange={(e) => setAiEnabled(e.target.checked)}
              className="w-4 h-4 accent-[var(--zavora-accent)]"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-medium text-[#556070] dark:text-[#8FA0B2] mb-1.5">
              Welcome Greeting (shown to users)
            </label>
            <textarea
              rows={2}
              value={aiGreeting}
              onChange={(e) => setAiGreeting(e.target.value.slice(0, 400))}
              className="w-full p-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm resize-none"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#556070] dark:text-[#8FA0B2] mb-1.5">
              Custom Instructions for AI
            </label>
            <textarea
              rows={2}
              value={aiInstructions}
              onChange={(e) => setAiInstructions(e.target.value.slice(0, 1200))}
              placeholder="Tell the AI how to answer users..."
              className="w-full p-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm resize-none"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            disabled={savingSettings}
            onClick={saveSettings}
            className="h-10 px-5 rounded-lg bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-50 text-white text-sm font-semibold"
          >
            {savingSettings ? 'Saving...' : 'Save AI Settings'}
          </button>
        </div>
      </div>

      {/* Saved AI Conversations & Permission Queue */}
      <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2E6EC] dark:border-[#232E3B] flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold">Saved User Help Chats</h2>
            <p className="text-[11px] text-[#556070] dark:text-[#8FA0B2]">
              Auto-deletes after 24 hours · delete any chat anytime
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EFF2F5] dark:bg-[#1A232E] rounded-lg">
              {(
                [
                  ['all', 'All'],
                  ['needs_permission', 'Needs permission'],
                  ['active', 'Active'],
                  ['resolved', 'Resolved'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                    filter === key
                      ? 'bg-white dark:bg-[#131A22] text-[#0E131A] dark:text-[#F1F5F8] shadow-xs'
                      : 'text-[#556070] dark:text-[#8FA0B2]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {sessions.length > 0 && (
              confirmClearAll ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={handleClearAll}
                    className="h-8 px-2.5 rounded-lg bg-[#C4322B] text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {deleting ? 'Clearing...' : 'Confirm clear'}
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setConfirmClearAll(false)}
                    className="h-8 px-2.5 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] text-xs font-medium"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="h-8 px-2.5 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] text-xs font-medium text-[#C4322B] hover:bg-[#FEF2F2] dark:hover:bg-[#2C1618] inline-flex items-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear all
                </button>
              )
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[340px]">
          {/* List */}
          <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-[#E2E6EC] dark:border-[#232E3B] max-h-[460px] overflow-y-auto divide-y divide-[#E2E6EC] dark:divide-[#232E3B]">
            {sessions.length === 0 ? (
              <div className="p-8 text-center text-sm text-[#556070] dark:text-[#8FA0B2]">
                No AI Help Center conversations yet.
              </div>
            ) : (
              sessions.map((s) => {
                const isSelected = selectedId === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setSelectedId(s.id)}
                    className={`w-full p-4 text-left transition-colors ${
                      isSelected
                        ? 'bg-[var(--zavora-accent-soft)]'
                        : 'hover:bg-[#F7F8FA] dark:hover:bg-[#1A232E]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono-data text-xs font-semibold">
                        {s.sessionShort} · {s.countryName}
                      </span>
                      {s.needsPermission || s.status === 'needs_permission' ? (
                        <span className="px-2 py-0.5 rounded-full bg-[#FEF3C7] dark:bg-[#3A2B0D] text-[#B45309] dark:text-[#FCD34D] text-[10px] font-semibold">
                          Permission needed
                        </span>
                      ) : s.status === 'resolved' ? (
                        <span className="px-2 py-0.5 rounded-full bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] text-[10px] font-semibold">
                          {s.adminDecision === 'approved'
                            ? 'Approved'
                            : s.adminDecision === 'rejected'
                            ? 'Declined'
                            : 'Resolved'}
                        </span>
                      ) : (
                        <span className="text-[10px] text-[#556070] dark:text-[#8FA0B2]">
                          {s.messageCount} msgs
                        </span>
                      )}
                    </div>
                    {s.permissionRequest && (
                      <p className="mt-1 text-xs font-medium text-[#B45309] dark:text-[#FCD34D] truncate">
                        Request: {s.permissionRequest}
                      </p>
                    )}
                    <p className="mt-1 text-xs text-[#556070] dark:text-[#8FA0B2] truncate">
                      {s.lastMessage || 'Empty conversation'}
                    </p>
                    <p className="mt-1 text-[10px] font-mono-data text-[#556070] dark:text-[#8FA0B2]">
                      {new Date(s.updatedAt).toLocaleString()}
                    </p>
                  </button>
                );
              })
            )}
          </div>

          {/* Detail & Permission Controls */}
          <div className="lg:col-span-7 flex flex-col">
            {loadingDetail ? (
              <div className="flex-1 flex items-center justify-center p-8 text-sm text-[#556070]">
                <Loader2 className="w-4 h-4 animate-spin mr-2" />
                Loading chat...
              </div>
            ) : !activeDetail ? (
              <div className="flex-1 flex items-center justify-center p-8 text-sm text-[#556070] dark:text-[#8FA0B2]">
                Select a conversation to read messages and approve or reply.
              </div>
            ) : (
              <>
                <div className="p-4 border-b border-[#E2E6EC] dark:border-[#232E3B] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono-data text-xs font-semibold">
                      Device {activeDetail.deviceShort} · {activeDetail.countryName}
                    </span>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-[#556070] dark:text-[#8FA0B2]">
                        Status: <strong className="text-[#0E131A] dark:text-[#F1F5F8]">{activeDetail.status}</strong>
                      </span>
                      {confirmDeleteId === activeDetail.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={deleting}
                            onClick={() => handleDeleteSession(activeDetail.id)}
                            className="h-7 px-2.5 rounded-md bg-[#C4322B] text-white text-[11px] font-semibold disabled:opacity-50"
                          >
                            {deleting ? 'Deleting...' : 'Confirm'}
                          </button>
                          <button
                            type="button"
                            disabled={deleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="h-7 px-2 rounded-md border border-[#E2E6EC] dark:border-[#232E3B] text-[11px]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(activeDetail.id)}
                          className="h-7 px-2.5 rounded-md border border-[#E2E6EC] dark:border-[#232E3B] text-[11px] font-medium text-[#C4322B] hover:bg-[#FEF2F2] dark:hover:bg-[#2C1618] inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                  {activeDetail.permissionRequest && (
                    <div className="px-3 py-2 rounded-lg bg-[#FFFBEB] dark:bg-[#2C220D] border border-[#F59E0B]/30 text-xs text-[#92400E] dark:text-[#FCD34D] flex items-start gap-2">
                      <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <strong className="block">Permission / Action Request:</strong>
                        <span>{activeDetail.permissionRequest}</span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="flex-1 max-h-[300px] overflow-y-auto p-4 space-y-2.5 bg-[#F7F8FA] dark:bg-[#0B0F14]">
                  {activeDetail.messages.map((m) => (
                    <div
                      key={m.id}
                      className={`flex flex-col ${m.role === 'user' ? 'items-start' : 'items-end'}`}
                    >
                      <span className="text-[10px] font-medium text-[#556070] dark:text-[#8FA0B2] mb-0.5 px-1 flex items-center gap-1">
                        {m.role === 'admin' && <ShieldCheck className="w-3 h-3 text-[var(--zavora-accent)]" />}
                        {m.role === 'user'
                          ? 'User'
                          : m.role === 'admin'
                          ? 'Admin'
                          : config?.aiAssistantName || 'AI Assistant'}
                        {' · '}
                        {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                      <div
                        className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm whitespace-pre-wrap break-words ${
                          m.role === 'user'
                            ? 'bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B]'
                            : m.role === 'admin'
                            ? 'bg-[var(--zavora-accent)] text-white'
                            : 'bg-[var(--zavora-accent-soft)] text-[#0E131A] dark:text-[#F1F5F8]'
                        }`}
                      >
                        {m.body}
                      </div>
                    </div>
                  ))}
                </div>

                <div className="p-4 border-t border-[#E2E6EC] dark:border-[#232E3B] space-y-2.5">
                  <textarea
                    rows={2}
                    value={replyNote}
                    onChange={(e) => setReplyNote(e.target.value.slice(0, 1500))}
                    placeholder="Write your reply or permission decision note for the user..."
                    className="w-full p-2.5 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm resize-none"
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={deciding}
                      onClick={() => handleDecision('approved')}
                      className="h-9 px-3 rounded-lg bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Approve &amp; Reply
                    </button>
                    <button
                      type="button"
                      disabled={deciding}
                      onClick={() => handleDecision('rejected')}
                      className="h-9 px-3 rounded-lg bg-[#C4322B] hover:opacity-90 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      Decline &amp; Reply
                    </button>
                    <button
                      type="button"
                      disabled={deciding || !replyNote.trim()}
                      onClick={() => handleDecision('reply')}
                      className="h-9 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] disabled:opacity-50 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#EFF2F5] dark:hover:bg-[#1A232E]"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Send Reply
                    </button>
                    <button
                      type="button"
                      disabled={deciding}
                      onClick={() => handleDecision('resolved')}
                      className="h-9 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] disabled:opacity-50 text-xs font-medium hover:bg-[#EFF2F5] dark:hover:bg-[#1A232E] ml-auto"
                    >
                      Mark Resolved
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
