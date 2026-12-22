import { useEffect, useState } from 'react';
import {
  Crown,
  Gamepad2,
  Link2,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  Upload,
  Vote,
  X,
} from 'lucide-react';
import type { ChatGameItem, ChatGameType, SiteConfig, UploadedGameItem } from '../../shared/types.js';
import { AdminShareSettingsCard } from './AdminShareSettingsCard.js';

interface AdminGamesTabProps {
  config: SiteConfig | null;
  authFetch: (url: string, init?: RequestInit) => Promise<Response>;
  onConfigUpdated: (config: SiteConfig) => void;
  showToast: (kind: 'ok' | 'err', text: string) => void;
}

const GAME_TYPE_LABELS: Record<ChatGameType, string> = {
  tic_tac_toe: 'Tic-Tac-Toe (3×3 Grid)',
  rps: 'Rock Paper Scissors',
  number_guess: 'Lucky Number Duel (1–10)',
  truth_or_dare: 'Truth or Dare Cards',
  would_you_rather: 'Would You Rather Poll (A | B)',
  custom_prompt: 'Custom Prompt / Q&A Cards',
};

const PROMPT_TYPES: ChatGameType[] = ['truth_or_dare', 'would_you_rather', 'custom_prompt'];

export function AdminGamesTab({
  config,
  authFetch,
  onConfigUpdated,
  showToast,
}: AdminGamesTabProps) {
  const [saving, setSaving] = useState(false);
  const [games, setGames] = useState<ChatGameItem[]>(config?.chatGames || []);
  const [gamesEnabled, setGamesEnabled] = useState(config?.gamesEnabled ?? true);
  const [gamesPremiumOnly, setGamesPremiumOnly] = useState(config?.gamesPremiumOnly ?? false);
  const [icebreakersEnabled, setIcebreakersEnabled] = useState(config?.icebreakersEnabled ?? true);
  const [icebreakersPremiumOnly, setIcebreakersPremiumOnly] = useState(
    config?.icebreakersPremiumOnly ?? false
  );
  const [pollsEnabled, setPollsEnabled] = useState(config?.pollsEnabled ?? true);
  const [pollsPremiumOnly, setPollsPremiumOnly] = useState(config?.pollsPremiumOnly ?? false);

  const [editing, setEditing] = useState<{
    id: string | null;
    title: string;
    emoji: string;
    description: string;
    type: ChatGameType;
    enabled: boolean;
    premiumOnly: boolean;
    promptsText: string;
  } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Uploaded APK / HTML5 / Web URL games state
  const [playableGamesEnabled, setPlayableGamesEnabled] = useState(config?.playableGamesEnabled ?? true);
  const [playableGamesPremiumOnly, setPlayableGamesPremiumOnly] = useState(
    config?.playableGamesPremiumOnly ?? false
  );
  const [uploadedGames, setUploadedGames] = useState<UploadedGameItem[]>([]);
  const [uploading, setUploading] = useState(false);
  const [checkingUrl, setCheckingUrl] = useState(false);
  const [embedCheck, setEmbedCheck] = useState<{
    finalUrl: string;
    embeddable: boolean;
    reason: string;
  } | null>(null);
  const [uploadMode, setUploadMode] = useState<'file' | 'url'>('url');
  const [upTitle, setUpTitle] = useState('');
  const [upEmoji, setUpEmoji] = useState('🎮');
  const [upDesc, setUpDesc] = useState('');
  const [upUrl, setUpUrl] = useState('');
  const [upFile, setUpFile] = useState<File | null>(null);
  const [upPremium, setUpPremium] = useState(false);
  const [confirmDeleteUploadId, setConfirmDeleteUploadId] = useState<string | null>(null);

  const loadUploadedGames = async () => {
    try {
      const res = await authFetch('/api/admin/games');
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.games)) {
        setUploadedGames(data.games);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadUploadedGames();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!config) return;
    setGames(Array.isArray(config.chatGames) ? config.chatGames : []);
    setGamesEnabled(config.gamesEnabled ?? true);
    setGamesPremiumOnly(config.gamesPremiumOnly ?? false);
    setIcebreakersEnabled(config.icebreakersEnabled ?? true);
    setIcebreakersPremiumOnly(config.icebreakersPremiumOnly ?? false);
    setPollsEnabled(config.pollsEnabled ?? true);
    setPollsPremiumOnly(config.pollsPremiumOnly ?? false);
    setPlayableGamesEnabled(config.playableGamesEnabled ?? true);
    setPlayableGamesPremiumOnly(config.playableGamesPremiumOnly ?? false);
  }, [config]);

  const persistPatch = async (patch: Partial<SiteConfig>, okMessage: string) => {
    setSaving(true);
    try {
      const res = await authFetch('/api/admin/config', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('err', data.error || 'Could not save game settings.');
        return false;
      }
      if (data.config) {
        onConfigUpdated(data.config);
      }
      showToast('ok', okMessage);
      return true;
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Save failed.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const openNewGame = () => {
    setEditing({
      id: null,
      title: '',
      emoji: '🎮',
      description: '',
      type: 'custom_prompt',
      enabled: true,
      premiumOnly: false,
      promptsText: '',
    });
  };

  const openEditGame = (g: ChatGameItem) => {
    setEditing({
      id: g.id,
      title: g.title,
      emoji: g.emoji,
      description: g.description,
      type: g.type,
      enabled: g.enabled,
      premiumOnly: g.premiumOnly,
      promptsText: (g.prompts || []).join('\n'),
    });
  };

  const handleSaveGame = async () => {
    if (!editing) return;
    const title = editing.title.trim();
    if (!title) {
      showToast('err', 'Please enter a game title.');
      return;
    }
    const prompts = PROMPT_TYPES.includes(editing.type)
      ? editing.promptsText
          .split('\n')
          .map((l) => l.trim())
          .filter(Boolean)
          .slice(0, 60)
      : undefined;

    const item: ChatGameItem = {
      id: editing.id || `game_${Date.now().toString(36)}`,
      title,
      emoji: editing.emoji.trim().slice(0, 8) || '🎮',
      description: editing.description.trim().slice(0, 120),
      type: editing.type,
      enabled: editing.enabled,
      premiumOnly: editing.premiumOnly,
      ...(prompts && prompts.length > 0 ? { prompts } : {}),
    };

    const nextGames = editing.id
      ? games.map((g) => (g.id === editing.id ? item : g))
      : [...games, item];

    setGames(nextGames);
    const ok = await persistPatch(
      { chatGames: nextGames },
      editing.id ? `Updated "${item.title}".` : `Added "${item.title}" to chat games.`
    );
    if (ok) setEditing(null);
  };

  const toggleGameField = async (gameId: string, field: 'enabled' | 'premiumOnly') => {
    const nextGames = games.map((g) =>
      g.id === gameId ? { ...g, [field]: !g[field] } : g
    );
    setGames(nextGames);
    await persistPatch(
      { chatGames: nextGames },
      field === 'enabled' ? 'Game availability updated.' : 'Game tier updated.'
    );
  };

  const handleDeleteGame = async (gameId: string) => {
    const nextGames = games.filter((g) => g.id !== gameId);
    setGames(nextGames);
    setConfirmDeleteId(null);
    await persistPatch({ chatGames: nextGames }, 'Game removed.');
  };

  const handleCheckUrl = async () => {
    const raw = upUrl.trim();
    if (!raw) {
      showToast('err', 'Paste a game URL or <iframe> embed code first.');
      return;
    }
    setCheckingUrl(true);
    setEmbedCheck(null);
    try {
      const res = await authFetch('/api/admin/games/check-url', {
        method: 'POST',
        body: JSON.stringify({ url: raw }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast('err', data.error || 'Could not check URL.');
        return;
      }
      if (data.finalUrl && data.finalUrl !== raw) {
        setUpUrl(data.finalUrl);
      }
      if (data.extractedTitle && !upTitle.trim()) {
        setUpTitle(String(data.extractedTitle).slice(0, 64));
      }
      setEmbedCheck({
        finalUrl: String(data.finalUrl || raw),
        embeddable: Boolean(data.embeddable),
        reason: String(data.reason || ''),
      });
    } catch {
      showToast('err', 'Could not verify link.');
    } finally {
      setCheckingUrl(false);
    }
  };

  const handleUploadGame = async () => {
    const title = upTitle.trim();
    if (uploadMode === 'file' && !title) {
      showToast('err', 'Please enter a game title.');
      return;
    }
    if (uploadMode === 'url' && !upUrl.trim()) {
      showToast('err', 'Please paste a game link or <iframe> embed code.');
      return;
    }
    setUploading(true);
    try {
      if (uploadMode === 'url') {
        const res = await authFetch('/api/admin/games/url', {
          method: 'POST',
          body: JSON.stringify({
            title,
            emoji: upEmoji.trim() || '🎮',
            description: upDesc.trim(),
            url: upUrl.trim(),
            premiumOnly: upPremium,
            enabled: true,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          showToast('err', data.error || 'Could not add game URL.');
          return;
        }
        const addedTitle = data.game?.title || title || 'Web Game';
        if (data.embedCheck && !data.embedCheck.embeddable) {
          showToast('ok', `Added "${addedTitle}" (note: site blocks iframe — open-in-new-tab fallback enabled).`);
        } else {
          showToast('ok', `Added "${addedTitle}" — now live inside chat games!`);
        }
        setEmbedCheck(null);
      } else {
        if (!upFile) {
          showToast('err', 'Please select an .apk or .html game file.');
          return;
        }
        const buf = await upFile.arrayBuffer();
        const res = await authFetch('/api/admin/games/upload', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/octet-stream',
            'x-game-filename': encodeURIComponent(upFile.name),
            'x-game-title': encodeURIComponent(title),
            'x-game-emoji': encodeURIComponent(upEmoji.trim() || '🎮'),
            'x-game-description': encodeURIComponent(upDesc.trim()),
            'x-game-premium': upPremium ? '1' : '0',
            'x-game-enabled': '1',
          },
          body: buf,
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          showToast('err', data.error || 'Upload failed.');
          return;
        }
        showToast('ok', `Uploaded "${title}" — now live in website games.`);
      }
      setUpTitle('');
      setUpEmoji('🎮');
      setUpDesc('');
      setUpUrl('');
      setUpFile(null);
      setUpPremium(false);
      await loadUploadedGames();
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const toggleUploadedGame = async (g: UploadedGameItem, field: 'enabled' | 'premiumOnly') => {
    try {
      const res = await authFetch(`/api/admin/games/${encodeURIComponent(g.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ [field]: !g[field] }),
      });
      if (!res.ok) {
        showToast('err', 'Could not update game.');
        return;
      }
      await loadUploadedGames();
      showToast('ok', field === 'enabled' ? 'Game visibility updated.' : 'Game tier updated.');
    } catch {
      showToast('err', 'Update failed.');
    }
  };

  const deleteUploadedGame = async (id: string) => {
    try {
      const res = await authFetch(`/api/admin/games/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        showToast('err', 'Could not delete game.');
        return;
      }
      setConfirmDeleteUploadId(null);
      await loadUploadedGames();
      showToast('ok', 'Uploaded game removed.');
    } catch {
      showToast('err', 'Delete failed.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">Games &amp; Fun Features</h1>
          <p className="text-xs text-[#556070] dark:text-[#8FA0B2]">
            Add anonymous 2-player mini-games, polls, and icebreakers. Turn any feature ON/OFF or set it to Premium Only anytime.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewGame}
          className="h-9 px-3.5 rounded-lg bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
        >
          <Plus className="w-4 h-4" />
          Add new game
        </button>
      </div>

      {/* Master Feature Controls */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-4 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] inline-flex items-center justify-center">
              <Gamepad2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">2-Player Mini-Games</h2>
              <p className="text-[11px] text-[#556070] dark:text-[#8FA0B2]">Live in-chat games</p>
            </div>
          </div>
          <label className="flex items-center justify-between text-xs cursor-pointer">
            <span>Enabled for users</span>
            <input
              type="checkbox"
              checked={gamesEnabled}
              disabled={saving}
              onChange={(e) => {
                const v = e.target.checked;
                setGamesEnabled(v);
                persistPatch({ gamesEnabled: v }, v ? 'Games turned ON.' : 'Games turned OFF.');
              }}
              className="w-4 h-4 accent-[var(--zavora-accent)]"
            />
          </label>
          <label className="flex items-center justify-between text-xs cursor-pointer">
            <span className="inline-flex items-center gap-1">
              <Crown className="w-3.5 h-3.5 text-[#D97706]" />
              Premium Only
            </span>
            <input
              type="checkbox"
              checked={gamesPremiumOnly}
              disabled={saving}
              onChange={(e) => {
                const v = e.target.checked;
                setGamesPremiumOnly(v);
                persistPatch(
                  { gamesPremiumOnly: v },
                  v ? 'All games set to Premium Only.' : 'Games opened to Free + Premium.'
                );
              }}
              className="w-4 h-4 accent-[var(--zavora-accent)]"
            />
          </label>
        </div>

        <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-4 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] inline-flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Icebreakers</h2>
              <p className="text-[11px] text-[#556070] dark:text-[#8FA0B2]">1-tap fun starters</p>
            </div>
          </div>
          <label className="flex items-center justify-between text-xs cursor-pointer">
            <span>Enabled for users</span>
            <input
              type="checkbox"
              checked={icebreakersEnabled}
              disabled={saving}
              onChange={(e) => {
                const v = e.target.checked;
                setIcebreakersEnabled(v);
                persistPatch(
                  { icebreakersEnabled: v },
                  v ? 'Icebreakers turned ON.' : 'Icebreakers turned OFF.'
                );
              }}
              className="w-4 h-4 accent-[var(--zavora-accent)]"
            />
          </label>
          <label className="flex items-center justify-between text-xs cursor-pointer">
            <span className="inline-flex items-center gap-1">
              <Crown className="w-3.5 h-3.5 text-[#D97706]" />
              Premium Only
            </span>
            <input
              type="checkbox"
              checked={icebreakersPremiumOnly}
              disabled={saving}
              onChange={(e) => {
                const v = e.target.checked;
                setIcebreakersPremiumOnly(v);
                persistPatch(
                  { icebreakersPremiumOnly: v },
                  v ? 'Icebreakers set to Premium Only.' : 'Icebreakers set to Free.'
                );
              }}
              className="w-4 h-4 accent-[var(--zavora-accent)]"
            />
          </label>
        </div>

        <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-4 space-y-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] inline-flex items-center justify-center">
              <Vote className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold">Would You Rather</h2>
              <p className="text-[11px] text-[#556070] dark:text-[#8FA0B2]">Anonymous A/B polls</p>
            </div>
          </div>
          <label className="flex items-center justify-between text-xs cursor-pointer">
            <span>Enabled for users</span>
            <input
              type="checkbox"
              checked={pollsEnabled}
              disabled={saving}
              onChange={(e) => {
                const v = e.target.checked;
                setPollsEnabled(v);
                persistPatch({ pollsEnabled: v }, v ? 'Polls turned ON.' : 'Polls turned OFF.');
              }}
              className="w-4 h-4 accent-[var(--zavora-accent)]"
            />
          </label>
          <label className="flex items-center justify-between text-xs cursor-pointer">
            <span className="inline-flex items-center gap-1">
              <Crown className="w-3.5 h-3.5 text-[#D97706]" />
              Premium Only
            </span>
            <input
              type="checkbox"
              checked={pollsPremiumOnly}
              disabled={saving}
              onChange={(e) => {
                const v = e.target.checked;
                setPollsPremiumOnly(v);
                persistPatch(
                  { pollsPremiumOnly: v },
                  v ? 'Polls set to Premium Only.' : 'Polls set to Free.'
                );
              }}
              className="w-4 h-4 accent-[var(--zavora-accent)]"
            />
          </label>
        </div>
      </div>

      {/* Add / Edit Game Form */}
      {editing && (
        <div className="bg-white dark:bg-[#131A22] border border-[var(--zavora-accent)]/40 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold">
              {editing.id ? 'Edit Game' : 'Add New Game'}
            </h2>
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="w-8 h-8 rounded-lg hover:bg-[#EFF2F5] dark:hover:bg-[#1A232E] inline-flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">Emoji</label>
              <input
                value={editing.emoji}
                onChange={(e) => setEditing({ ...editing, emoji: e.target.value.slice(0, 8) })}
                className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-center text-lg"
              />
            </div>
            <div className="sm:col-span-5">
              <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">Game Title</label>
              <input
                value={editing.title}
                onChange={(e) => setEditing({ ...editing, title: e.target.value.slice(0, 48) })}
                placeholder="e.g. Bangla Truth or Dare"
                className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm"
              />
            </div>
            <div className="sm:col-span-5">
              <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">Game Mode</label>
              <select
                value={editing.type}
                onChange={(e) => setEditing({ ...editing, type: e.target.value as ChatGameType })}
                className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm"
              >
                {Object.entries(GAME_TYPE_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">Short Description</label>
            <input
              value={editing.description}
              onChange={(e) => setEditing({ ...editing, description: e.target.value.slice(0, 120) })}
              placeholder="Short fun line shown inside chat..."
              className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm"
            />
          </div>

          {PROMPT_TYPES.includes(editing.type) && (
            <div>
              <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">
                {editing.type === 'would_you_rather'
                  ? 'Poll cards (one per line, separate options with |)'
                  : 'Prompt cards (one per line)'}
              </label>
              <textarea
                rows={4}
                value={editing.promptsText}
                onChange={(e) => setEditing({ ...editing, promptsText: e.target.value })}
                placeholder={
                  editing.type === 'would_you_rather'
                    ? 'Coffee forever | Tea forever\nFly anywhere | Read minds'
                    : 'TRUTH: What makes you smile?\nDARE: Send 3 emojis for your mood!'
                }
                className="w-full p-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-xs font-mono-data resize-y"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={editing.enabled}
                onChange={(e) => setEditing({ ...editing, enabled: e.target.checked })}
                className="w-4 h-4 accent-[var(--zavora-accent)]"
              />
              <span>Enabled</span>
            </label>
            <label className="flex items-center gap-2 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={editing.premiumOnly}
                onChange={(e) => setEditing({ ...editing, premiumOnly: e.target.checked })}
                className="w-4 h-4 accent-[var(--zavora-accent)]"
              />
              <span className="inline-flex items-center gap-1">
                <Crown className="w-3.5 h-3.5 text-[#D97706]" />
                Premium Only
              </span>
            </label>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(null)}
              className="h-9 px-4 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveGame}
              className="h-9 px-4 rounded-lg bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-50 text-white text-xs font-semibold"
            >
              {saving ? 'Saving...' : 'Save game'}
            </button>
          </div>
        </div>
      )}

      {/* Game Library List */}
      <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-[#E2E6EC] dark:border-[#232E3B] flex items-center justify-between">
          <h2 className="font-display text-base font-semibold">Game Library ({games.length})</h2>
          <span className="text-[11px] text-[#556070] dark:text-[#8FA0B2]">
            Changes apply live to all active chats
          </span>
        </div>

        <div className="divide-y divide-[#E2E6EC] dark:divide-[#232E3B]">
          {games.length === 0 ? (
            <div className="p-8 text-center text-sm text-[#556070] dark:text-[#8FA0B2]">
              No games added yet. Click &ldquo;Add new game&rdquo; to create one.
            </div>
          ) : (
            games.map((g) => (
              <div
                key={g.id}
                className="p-4 flex flex-wrap items-center justify-between gap-3 hover:bg-[#F7F8FA] dark:hover:bg-[#1A232E]/60 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-xl bg-[var(--zavora-accent-soft)] text-xl inline-flex items-center justify-center shrink-0">
                    {g.emoji}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold truncate">{g.title}</span>
                      <span className="text-[10px] font-mono-data text-[#556070] dark:text-[#8FA0B2]">
                        {GAME_TYPE_LABELS[g.type]}
                      </span>
                      {g.premiumOnly && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#FEF3C7] dark:bg-[#3A2B0D] text-[#B45309] dark:text-[#FCD34D] text-[10px] font-semibold inline-flex items-center gap-0.5">
                          <Crown className="w-2.5 h-2.5" />
                          PRO
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#556070] dark:text-[#8FA0B2] truncate max-w-md">
                      {g.description || 'No description'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => toggleGameField(g.id, 'enabled')}
                    className={`h-8 px-2.5 rounded-lg text-xs font-medium border ${
                      g.enabled
                        ? 'border-[var(--zavora-accent)]/40 bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)]'
                        : 'border-[#E2E6EC] dark:border-[#232E3B] text-[#556070]'
                    }`}
                  >
                    {g.enabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => toggleGameField(g.id, 'premiumOnly')}
                    className={`h-8 px-2.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1 ${
                      g.premiumOnly
                        ? 'border-[#F59E0B]/40 bg-[#FEF3C7] dark:bg-[#3A2B0D] text-[#B45309] dark:text-[#FCD34D]'
                        : 'border-[#E2E6EC] dark:border-[#232E3B] text-[#556070]'
                    }`}
                  >
                    <Crown className="w-3 h-3" />
                    {g.premiumOnly ? 'Premium' : 'Free'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEditGame(g)}
                    aria-label="Edit game"
                    className="w-8 h-8 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] inline-flex items-center justify-center hover:bg-white dark:hover:bg-[#131A22]"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  {confirmDeleteId === g.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleDeleteGame(g.id)}
                        className="h-8 px-2.5 rounded-lg bg-[#C4322B] text-white text-xs font-semibold"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="h-8 px-2 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(g.id)}
                      aria-label="Delete game"
                      className="w-8 h-8 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] text-[#C4322B] inline-flex items-center justify-center hover:bg-[#FEF2F2] dark:hover:bg-[#2C1618]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Uploaded APK / HTML5 / Web URL Games */}
      <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <Upload className="w-4 h-4 text-[var(--zavora-accent)]" />
              Uploaded Games (APK / HTML5 / Web URL)
            </h2>
            <p className="text-xs text-[#556070] dark:text-[#8FA0B2] mt-0.5">
              HTML5 (.html) &amp; Web URLs play directly inside chat with no download (both users auto-join). Direct APK downloads are disabled — browsers cannot execute Android .apk files natively.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={playableGamesEnabled}
                disabled={saving}
                onChange={(e) => {
                  const v = e.target.checked;
                  setPlayableGamesEnabled(v);
                  persistPatch({ playableGamesEnabled: v }, v ? 'Games Hub enabled.' : 'Games Hub paused.');
                }}
                className="w-4 h-4 accent-[var(--zavora-accent)]"
              />
              <span>Hub ON</span>
            </label>
            <label className="inline-flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={playableGamesPremiumOnly}
                disabled={saving}
                onChange={(e) => {
                  const v = e.target.checked;
                  setPlayableGamesPremiumOnly(v);
                  persistPatch(
                    { playableGamesPremiumOnly: v },
                    v ? 'All uploaded games set to Premium.' : 'Uploaded games follow per-game tier.'
                  );
                }}
                className="w-4 h-4 accent-[var(--zavora-accent)]"
              />
              <Crown className="w-3.5 h-3.5 text-[#D97706]" />
              <span>All Premium</span>
            </label>
          </div>
        </div>

        {/* Mode Switch */}
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setUploadMode('file')}
            className={`h-8 px-3 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 ${
              uploadMode === 'file'
                ? 'bg-[var(--zavora-accent-soft)] border-[var(--zavora-accent)] text-[#0D1B21] dark:text-[#EDF3F5]'
                : 'border-[#E2E6EC] dark:border-[#232E3B] text-[#556070]'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            Upload .APK / .HTML
          </button>
          <button
            type="button"
            onClick={() => setUploadMode('url')}
            className={`h-8 px-3 rounded-lg text-xs font-semibold border inline-flex items-center gap-1.5 ${
              uploadMode === 'url'
                ? 'bg-[var(--zavora-accent-soft)] border-[var(--zavora-accent)] text-[#0D1B21] dark:text-[#EDF3F5]'
                : 'border-[#E2E6EC] dark:border-[#232E3B] text-[#556070]'
            }`}
          >
            <Link2 className="w-3.5 h-3.5" />
            Add Web Game URL
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">Emoji</label>
            <input
              value={upEmoji}
              onChange={(e) => setUpEmoji(e.target.value.slice(0, 8))}
              className="w-full h-10 px-2 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-center text-lg"
            />
          </div>
          <div className="sm:col-span-5">
            <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">Game Name</label>
            <input
              value={upTitle}
              onChange={(e) => setUpTitle(e.target.value.slice(0, 64))}
              placeholder="e.g. Ludo Star APK"
              className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm"
            />
          </div>
          <div className="sm:col-span-5">
            <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">Short Description</label>
            <input
              value={upDesc}
              onChange={(e) => setUpDesc(e.target.value.slice(0, 200))}
              placeholder="Play with friends or install APK"
              className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm"
            />
          </div>
        </div>

        {uploadMode === 'file' ? (
          <div>
            <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">
              Select File (<code>.apk</code> up to 60 MB, or <code>.html</code> web game up to 5 MB)
            </label>
            <input
              type="file"
              accept=".apk,.html,.htm"
              onChange={(e) => {
                const file = e.target.files?.[0] || null;
                setUpFile(file);
                if (file && !upTitle.trim()) {
                  setUpTitle(file.name.replace(/\.[^.]+$/, '').slice(0, 64));
                }
              }}
              className="w-full text-xs file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-[var(--zavora-accent-soft)] file:text-[#0D1B21] dark:file:text-[#EDF3F5] file:font-semibold"
            />
          </div>
        ) : (
          <div className="space-y-2">
            <label className="block text-xs text-[#556070] dark:text-[#8FA0B2]">
              Paste Any Web Game Link (<code>https://...</code>) or <code>&lt;iframe&gt;</code> Embed Code
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                value={upUrl}
                onChange={(e) => {
                  setUpUrl(e.target.value);
                  setEmbedCheck(null);
                }}
                placeholder='https://... or <iframe src="https://..."></iframe>'
                className="flex-1 h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm"
              />
              <button
                type="button"
                disabled={checkingUrl || !upUrl.trim()}
                onClick={handleCheckUrl}
                className="h-10 px-3.5 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#131A22] hover:border-[var(--zavora-accent)] disabled:opacity-50 text-xs font-semibold shrink-0"
              >
                {checkingUrl ? 'Checking...' : 'Test Link'}
              </button>
            </div>
            {embedCheck && (
              <p
                className={`text-[11px] font-medium px-2.5 py-1.5 rounded-lg border ${
                  embedCheck.embeddable
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                    : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                }`}
              >
                {embedCheck.reason}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={upPremium}
              onChange={(e) => setUpPremium(e.target.checked)}
              className="w-4 h-4 accent-[var(--zavora-accent)]"
            />
            <Crown className="w-3.5 h-3.5 text-[#D97706]" />
            <span>Lock for Premium Subscribers Only</span>
          </label>
          <button
            type="button"
            disabled={uploading}
            onClick={handleUploadGame}
            className="h-9 px-4 rounded-lg bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-50 text-[#0D1B21] text-xs font-bold inline-flex items-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5" />
            {uploading ? 'Uploading...' : uploadMode === 'file' ? 'Upload Game' : 'Add Game URL'}
          </button>
        </div>

        <div className="divide-y divide-[#E2E6EC] dark:divide-[#232E3B] border-t border-[#E2E6EC] dark:border-[#232E3B] pt-2">
          {uploadedGames.length === 0 ? (
            <p className="py-5 text-center text-xs text-[#556070] dark:text-[#8FA0B2]">
              No APK or web games uploaded yet.
            </p>
          ) : (
            uploadedGames.map((g) => (
              <div key={g.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-9 h-9 rounded-lg bg-[var(--zavora-accent-soft)] text-lg inline-flex items-center justify-center shrink-0">
                    {g.emoji}
                  </span>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-sm font-semibold truncate">{g.title}</span>
                      <span className="text-[10px] font-mono-data uppercase px-1.5 py-0.5 rounded border border-[#E2E6EC] dark:border-[#232E3B] text-[#556070]">
                        {g.kind}
                      </span>
                      {g.premiumOnly && (
                        <span className="px-1.5 py-0.5 rounded-full bg-[#FEF3C7] dark:bg-[#3A2B0D] text-[#B45309] dark:text-[#FCD34D] text-[10px] font-semibold inline-flex items-center gap-0.5">
                          <Crown className="w-2.5 h-2.5" />
                          PRO
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[#556070] dark:text-[#8FA0B2] truncate max-w-md">
                      {g.downloadCount.toLocaleString()} plays/downloads
                      {g.fileSizeBytes > 0 ? ` · ${(g.fileSizeBytes / (1024 * 1024)).toFixed(1)} MB` : ''}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => toggleUploadedGame(g, 'enabled')}
                    className={`h-8 px-2.5 rounded-lg text-xs font-medium border ${
                      g.enabled
                        ? 'border-[var(--zavora-accent)]/50 bg-[var(--zavora-accent-soft)] text-[#0D1B21] dark:text-[#EDF3F5]'
                        : 'border-[#E2E6EC] dark:border-[#232E3B] text-[#556070]'
                    }`}
                  >
                    {g.enabled ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleUploadedGame(g, 'premiumOnly')}
                    className={`h-8 px-2.5 rounded-lg text-xs font-medium border inline-flex items-center gap-1 ${
                      g.premiumOnly
                        ? 'border-[#F59E0B]/40 bg-[#FEF3C7] dark:bg-[#3A2B0D] text-[#B45309] dark:text-[#FCD34D]'
                        : 'border-[#E2E6EC] dark:border-[#232E3B] text-[#556070]'
                    }`}
                  >
                    <Crown className="w-3 h-3" />
                    {g.premiumOnly ? 'Premium' : 'Free'}
                  </button>
                  {confirmDeleteUploadId === g.id ? (
                    <div className="inline-flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => deleteUploadedGame(g.id)}
                        className="h-8 px-2.5 rounded-lg bg-[#C4322B] text-white text-xs font-semibold"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteUploadId(null)}
                        className="h-8 px-2 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] text-xs"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteUploadId(g.id)}
                      aria-label="Delete uploaded game"
                      className="w-8 h-8 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] text-[#C4322B] inline-flex items-center justify-center hover:bg-[#FEF2F2] dark:hover:bg-[#2C1618]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Share Link, Facebook/Messenger Preview & AI Voice Reminder */}
      <AdminShareSettingsCard
        config={config}
        authFetch={authFetch}
        onConfigUpdated={onConfigUpdated}
        showToast={showToast}
      />
    </div>
  );
}
