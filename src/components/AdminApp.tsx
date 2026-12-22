import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Activity,
  ArrowLeft,
  BarChart3,
  Bell,
  Bot,
  Crown,
  FileWarning,
  Gamepad2,
  Headphones,
  Inbox,
  LogOut,
  Menu,
  Mic,
  Moon,
  Plus,
  PowerOff,
  RefreshCw,
  ScrollText,
  Settings,
  Shield,
  ShieldAlert,
  Sun,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type {
  AdminAppealRecord,
  AdminAuditLog,
  AdminFlaggedUser,
  AdminReportRecord,
  AdminSessionRecord,
  AdminStatsSummary,
  AdminSubscriptionPayment,
  AdminSupportTicket,
  NoticeItem,
  SiteConfig,
  SubscriptionPlan,
} from '../../shared/types.js';
import { BrandMark } from './BrandMark.js';
import { AdminAiHelpTab } from './AdminAiHelpTab.js';
import { AdminGamesTab } from './AdminGamesTab.js';
import { AdminAiStudioTab } from './AdminAiStudioTab.js';
import { AdminPrivateAiTab } from './AdminPrivateAiTab.js';
import { AdminChatProfileCard } from './AdminChatProfileCard.js';
import { AdminShareSettingsCard } from './AdminShareSettingsCard.js';
import { apiUrl, parseJsonSafe, wsUrl } from '../lib/api.js';

type AdminTab =
  | 'overview'
  | 'analytics'
  | 'sessions'
  | 'flagged'
  | 'subscriptions'
  | 'reports'
  | 'appeals'
  | 'ai_help'
  | 'private_ai'
  | 'ai_studio'
  | 'games'
  | 'notices'
  | 'config'
  | 'security';

interface AdminHealth {
  ok: boolean;
  uptimeSeconds: number;
  nodeVersion: string;
  memoryRssMb: number;
  memoryHeapMb: number;
  onlineCount: number;
  activeConversations: number;
  waitingCount: number;
  dbSizeBytes: number;
  sessionsTotal: number;
  totalVisits?: number;
  conversationsTotal: number;
  openReports: number;
  pendingAppeals: number;
  openTickets: number;
  activeBans: number;
  flaggedUsersCount: number;
  activeSubscriptions: number;
  pendingSubscriptions: number;
  pendingAiHelp?: number;
  publishedNotices: number;
}

interface AdminAppProps {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onBackToSite: () => void;
  onPaletteChange?: (
    palette: { defaultTheme?: 'light' | 'dark'; accentColor?: string; accentColorDark?: string },
    persist?: boolean
  ) => void;
}

const NAV_ITEMS: { id: AdminTab; label: string; icon: typeof Activity }[] = [
  { id: 'overview', label: 'Overview', icon: Activity },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'sessions', label: 'Sessions', icon: Users },
  { id: 'flagged', label: 'Flagged Users', icon: ShieldAlert },
  { id: 'subscriptions', label: 'Subscriptions', icon: Crown },
  { id: 'reports', label: 'Reports', icon: FileWarning },
  { id: 'appeals', label: 'Appeals & Inbox', icon: Inbox },
  { id: 'ai_help', label: 'AI Help', icon: Bot },
  { id: 'private_ai', label: 'Admin AI Chat', icon: Headphones },
  { id: 'ai_studio', label: 'AI Voice & Video', icon: Mic },
  { id: 'games', label: 'Games & Fun', icon: Gamepad2 },
  { id: 'notices', label: 'Notices', icon: Bell },
  { id: 'config', label: 'Website Control', icon: Settings },
  { id: 'security', label: 'Security & Audit', icon: Shield },
];

function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  if (mins < 60) return `${mins}m ${rem}s`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ${mins % 60}m`;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

export function AdminApp({ theme, onToggleTheme, onBackToSite, onPaletteChange }: AdminAppProps) {
  // Token lives strictly in React state memory (never stored in localStorage/sessionStorage)
  const [token, setToken] = useState<string | null>(null);
  const [username, setUsername] = useState('');
  const [totpEnabled, setTotpEnabled] = useState(false);

  const [checkingSetup, setCheckingSetup] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [loginUser, setLoginUser] = useState('admin');
  const [loginPass, setLoginPass] = useState('');
  const [totpChallengeId, setTotpChallengeId] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');

  const [tab, setTab] = useState<AdminTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Loaded data
  const [range, setRange] = useState<AdminStatsSummary['range']>('7d');
  const [analytics, setAnalytics] = useState<AdminStatsSummary | null>(null);
  const [health, setHealth] = useState<AdminHealth | null>(null);
  const [livePresence, setLivePresence] = useState<{
    onlineCount: number;
    activeConversations: number;
    waitingCount: number;
  }>(() => {
    try {
      const w = window as unknown as { __ZAVORA_INITIAL_ONLINE__?: number };
      const initial =
        typeof w.__ZAVORA_INITIAL_ONLINE__ === 'number' && Number.isFinite(w.__ZAVORA_INITIAL_ONLINE__) && w.__ZAVORA_INITIAL_ONLINE__ >= 1
          ? Math.round(w.__ZAVORA_INITIAL_ONLINE__)
          : 1;
      return { onlineCount: initial, activeConversations: 0, waitingCount: 0 };
    } catch {
      return { onlineCount: 1, activeConversations: 0, waitingCount: 0 };
    }
  });
  const [sessions, setSessions] = useState<AdminSessionRecord[]>([]);
  const [flaggedUsers, setFlaggedUsers] = useState<AdminFlaggedUser[]>([]);
  const [subPayments, setSubPayments] = useState<AdminSubscriptionPayment[]>([]);
  const [reports, setReports] = useState<AdminReportRecord[]>([]);
  const [reportFilter, setReportFilter] = useState('all');
  const [activeSnapshot, setActiveSnapshot] = useState<{
    report: AdminReportRecord;
    messages: { senderRole: 'reporter' | 'reported'; body: string; createdAt: number }[];
  } | null>(null);
  const [appeals, setAppeals] = useState<AdminAppealRecord[]>([]);
  const [tickets, setTickets] = useState<AdminSupportTicket[]>([]);
  const [notices, setNotices] = useState<NoticeItem[]>([]);
  const [config, setConfig] = useState<SiteConfig | null>(null);
  const [bannedWordsText, setBannedWordsText] = useState('');
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([]);
  const [busy, setBusy] = useState(false);

  // Notice editor
  const [editingNotice, setEditingNotice] = useState<Partial<NoticeItem> | null>(null);

  // 2FA setup
  const [totpSetup, setTotpSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [totpVerifyCode, setTotpVerifyCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [disableTotpPass, setDisableTotpPass] = useState('');
  const [curPass, setCurPass] = useState('');
  const [newPass, setNewPass] = useState('');

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setToast({ kind, text });
    window.setTimeout(() => setToast(null), 3500);
  }, []);

  const authFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers || {});
      if (token) headers.set('Authorization', `Bearer ${token}`);
      if (init.body && !headers.has('Content-Type')) {
        headers.set('Content-Type', 'application/json');
      }
      const res = await fetch(apiUrl(url), { ...init, headers });
      if (res.status === 401) {
        setToken(null);
        throw new Error('Session expired. Please sign in again.');
      }
      return res;
    },
    [token]
  );

  useEffect(() => {
    fetch(apiUrl('/api/admin/status'))
      .then(async (r) => {
        if (r.status === 405) {
          return { data: null, isStaticHost: true };
        }
        const parsed = await parseJsonSafe<{ needsSetup?: boolean }>(r);
        return { data: parsed.data, isStaticHost: parsed.isHtmlFallback };
      })
      .then(({ data, isStaticHost }) => {
        if (isStaticHost) {
          setAuthError(
            'Static hosting (like Cloudflare Workers *.workers.dev) cannot run server.ts, /api/admin/login, or live chat WebSockets. Host the Node.js server (npm run build && npm run start) or set VITE_API_URL to your backend URL.'
          );
        } else if (data) {
          setNeedsSetup(Boolean(data.needsSetup));
        }
        setCheckingSetup(false);
      })
      .catch(() => setCheckingSetup(false));
  }, []);

  useEffect(() => {
    let active = true;
    let ws: WebSocket | null = null;
    let timer: number | null = null;

    const getKey = (storage: Storage, key: string) => {
      try {
        let val = storage.getItem(key);
        if (!val || val.length < 16) {
          const bytes = new Uint8Array(18);
          crypto.getRandomValues(bytes);
          val = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
          storage.setItem(key, val);
        }
        return val;
      } catch {
        return '';
      }
    };

    const connect = () => {
      if (!active) return;
      const qs = new URLSearchParams({
        sessionId: getKey(localStorage, 'zavora_session_id'),
        visitorKey: getKey(localStorage, 'zavora_visitor_key'),
        deviceKey: getKey(localStorage, 'zavora_device_key'),
        passive: '1',
      });
      ws = new WebSocket(wsUrl(qs.toString()));
      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(String(event.data));
          if (data.type === 'session:ready' || data.type === 'presence:update') {
            setLivePresence((prev) => ({
              onlineCount: Number(data.onlineCount ?? prev.onlineCount),
              activeConversations: Number(data.activeConversations ?? prev.activeConversations),
              waitingCount: Number(data.waitingCount ?? prev.waitingCount),
            }));
            setHealth((prev) =>
              prev
                ? {
                    ...prev,
                    onlineCount: Number(data.onlineCount ?? prev.onlineCount),
                    activeConversations: Number(data.activeConversations ?? prev.activeConversations),
                    waitingCount: Number(data.waitingCount ?? prev.waitingCount),
                  }
                : prev
            );
          }
        } catch {
          // ignore
        }
      };
      ws.onclose = () => {
        if (!active) return;
        timer = window.setTimeout(connect, 3000);
      };
    };

    connect();
    return () => {
      active = false;
      if (timer) window.clearTimeout(timer);
      if (ws) ws.close(1000, 'Leaving admin panel');
    };
  }, []);

  const loadAll = useCallback(
    async (activeRange: AdminStatsSummary['range'] = range) => {
      if (!token) return;
      setBusy(true);
      try {
        const [aRes, hRes, cRes, nRes, sRes, flRes, subRes, rRes, apRes, tRes, auRes] = await Promise.all([
          authFetch(`/api/admin/analytics?range=${activeRange}`),
          authFetch('/api/admin/health'),
          authFetch('/api/admin/config'),
          authFetch('/api/admin/notices'),
          authFetch('/api/admin/sessions'),
          authFetch('/api/admin/flagged'),
          authFetch('/api/admin/subscriptions'),
          authFetch(`/api/admin/reports?status=${reportFilter}`),
          authFetch('/api/admin/appeals'),
          authFetch('/api/admin/tickets'),
          authFetch('/api/admin/audit'),
        ]);
        if (aRes.ok) setAnalytics(await aRes.json());
        if (hRes.ok) setHealth(await hRes.json());
        if (cRes.ok) {
          const d = await cRes.json();
          const hasPendingColor =
            Boolean(pendingColorPatchRef.current) || colorSavingCountRef.current > 0;
          setConfig((prev) =>
            hasPendingColor && prev && d.config
              ? {
                  ...d.config,
                  defaultTheme: prev.defaultTheme,
                  accentColor: prev.accentColor,
                  accentColorDark: prev.accentColorDark,
                }
              : d.config
          );
          setBannedWordsText((d.config?.bannedWords || []).join('\n'));
          if (!hasPendingColor && d.config && onPaletteChange) {
            onPaletteChange(
              {
                defaultTheme: d.config.defaultTheme,
                accentColor: d.config.accentColor,
                accentColorDark: d.config.accentColorDark,
              },
              true
            );
          }
        }
        if (nRes.ok) setNotices((await nRes.json()).notices || []);
        if (sRes.ok) setSessions((await sRes.json()).sessions || []);
        if (flRes.ok) setFlaggedUsers((await flRes.json()).flagged || []);
        if (subRes.ok) setSubPayments((await subRes.json()).payments || []);
        if (rRes.ok) setReports((await rRes.json()).reports || []);
        if (apRes.ok) setAppeals((await apRes.json()).appeals || []);
        if (tRes.ok) setTickets((await tRes.json()).tickets || []);
        if (auRes.ok) setAuditLogs((await auRes.json()).logs || []);
      } catch (err) {
        showToast('err', err instanceof Error ? err.message : 'Failed to load data.');
      } finally {
        setBusy(false);
      }
    },
    [authFetch, range, reportFilter, showToast, token]
  );

  useEffect(() => {
    if (token) {
      loadAll(range);
    }
  }, [token, range, reportFilter]);

  const handleBootstrap = async (e: FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError('');
    try {
      const res = await fetch(apiUrl('/api/admin/bootstrap'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: loginUser, password: loginPass }),
      });
      const { data, isHtmlFallback } = await parseJsonSafe<{
        error?: string;
        token?: string;
        username?: string;
      }>(res);
      if (res.status === 405 || isHtmlFallback) {
        setAuthError(
          'Static hosting (like Cloudflare Workers *.workers.dev) cannot process POST /api/admin/bootstrap or live chat WebSockets (HTTP 405). Host server.ts on a Node.js server or set VITE_API_URL to your live backend URL.'
        );
        return;
      }
      if (!res.ok || !data?.token) {
        setAuthError(data?.error || `Setup failed (HTTP ${res.status}).`);
        return;
      }
      setNeedsSetup(false);
      setToken(data.token);
      setUsername(data.username || loginUser);
      setTotpEnabled(false);
      setLoginPass('');
    } catch {
      setAuthError('Could not connect to the backend server. Please check your hosting URL and internet connection.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError('');
    try {
      const res = await fetch(apiUrl('/api/admin/login'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: loginUser, password: loginPass }),
      });
      const { data, isHtmlFallback } = await parseJsonSafe<{
        error?: string;
        requiresTotp?: boolean;
        challengeId?: string;
        token?: string;
        username?: string;
        totpEnabled?: boolean;
      }>(res);
      if (res.status === 405 || isHtmlFallback) {
        setAuthError(
          'Static hosting (like Cloudflare Workers *.workers.dev) cannot process POST /api/admin/login or live chat WebSockets (HTTP 405). Host server.ts on a Node.js server or set VITE_API_URL to your live backend URL.'
        );
        return;
      }
      if (!res.ok || !data) {
        setAuthError(data?.error || `Sign-in failed (HTTP ${res.status}).`);
        return;
      }
      if (data.requiresTotp && data.challengeId) {
        setTotpChallengeId(data.challengeId);
        setLoginPass('');
        return;
      }
      if (!data.token) {
        setAuthError(data.error || 'Sign-in failed.');
        return;
      }
      setToken(data.token);
      setUsername(data.username || loginUser);
      setTotpEnabled(Boolean(data.totpEnabled));
      setLoginPass('');
    } catch {
      setAuthError('Could not connect to the backend server. Please check that the Node.js server is running and reachable.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleTotpLogin = async (e: FormEvent) => {
    e.preventDefault();
    if (!totpChallengeId) return;
    setAuthBusy(true);
    setAuthError('');
    try {
      const res = await fetch(apiUrl('/api/admin/login/totp'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ challengeId: totpChallengeId, code: totpCode }),
      });
      const { data, isHtmlFallback } = await parseJsonSafe<{
        error?: string;
        token?: string;
        username?: string;
      }>(res);
      if (res.status === 405 || isHtmlFallback) {
        setAuthError(
          'Static hosting (like Cloudflare Workers *.workers.dev) cannot process admin sign-in (HTTP 405). Host server.ts on a Node.js server or set VITE_API_URL to your live backend URL.'
        );
        return;
      }
      if (!res.ok || !data?.token) {
        setAuthError(data?.error || 'Invalid verification code.');
        return;
      }
      setTotpChallengeId(null);
      setTotpCode('');
      setToken(data.token);
      setUsername(data.username || loginUser);
      setTotpEnabled(true);
    } catch {
      setAuthError('Verification failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await authFetch('/api/admin/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setToken(null);
    setUsername('');
    setTab('overview');
  };

  const saveConfigPatch = async (patch: Partial<SiteConfig>, successLabel = 'Settings saved.') => {
    try {
      const res = await authFetch('/api/admin/config', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to save.');
      setConfig(data.config);
      setBannedWordsText((data.config?.bannedWords || []).join('\n'));
      if (data.config && onPaletteChange) {
        onPaletteChange(
          {
            defaultTheme: data.config.defaultTheme,
            accentColor: data.config.accentColor,
            accentColorDark: data.config.accentColorDark,
          },
          true
        );
      }
      showToast('ok', successLabel);
      loadAll(range);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Save failed.');
    }
  };

  const colorSaveTimerRef = useRef<number | null>(null);
  const pendingColorPatchRef = useRef<Pick<SiteConfig, 'defaultTheme' | 'accentColor' | 'accentColorDark'> | null>(null);
  const colorSavingCountRef = useRef(0);
  const colorSaveSeqRef = useRef(0);

  const flushColorSave = useCallback(
    async (silent = false) => {
      if (colorSaveTimerRef.current) {
        window.clearTimeout(colorSaveTimerRef.current);
        colorSaveTimerRef.current = null;
      }
      const patch = pendingColorPatchRef.current;
      if (!patch || !token) return;
      pendingColorPatchRef.current = null;
      const mySeq = ++colorSaveSeqRef.current;
      colorSavingCountRef.current += 1;
      try {
        const res = await authFetch('/api/admin/config', {
          method: 'PUT',
          keepalive: true,
          body: JSON.stringify(patch),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || 'Failed to save colors.');
        if (mySeq === colorSaveSeqRef.current && data.config) {
          setConfig((prev) => (prev ? { ...prev, ...data.config } : data.config));
          if (onPaletteChange) {
            onPaletteChange(
              {
                defaultTheme: data.config.defaultTheme,
                accentColor: data.config.accentColor,
                accentColorDark: data.config.accentColorDark,
              },
              true
            );
          }
          if (!silent) showToast('ok', 'Theme & colors saved permanently.');
        }
      } catch (err) {
        if (!silent) {
          showToast('err', err instanceof Error ? err.message : 'Color save failed.');
        }
      } finally {
        colorSavingCountRef.current = Math.max(0, colorSavingCountRef.current - 1);
      }
    },
    [authFetch, onPaletteChange, showToast, token]
  );

  const scheduleColorAutoSave = useCallback(
    (patch: Pick<SiteConfig, 'defaultTheme' | 'accentColor' | 'accentColorDark'>) => {
      pendingColorPatchRef.current = patch;
      if (colorSaveTimerRef.current) window.clearTimeout(colorSaveTimerRef.current);
      colorSaveTimerRef.current = window.setTimeout(() => {
        flushColorSave(false);
      }, 180);
    },
    [flushColorSave]
  );

  useEffect(() => {
    const onHide = () => {
      if (pendingColorPatchRef.current) {
        flushColorSave(true);
      }
    };
    const onVis = () => {
      if (document.visibilityState === 'hidden' && pendingColorPatchRef.current) {
        flushColorSave(true);
      }
    };
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVis);
      if (pendingColorPatchRef.current) {
        flushColorSave(true);
      } else if (colorSaveTimerRef.current) {
        window.clearTimeout(colorSaveTimerRef.current);
      }
    };
  }, [flushColorSave]);

  const openReportSnapshot = async (id: string) => {
    try {
      const res = await authFetch(`/api/admin/reports/${id}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Snapshot unavailable.');
      setActiveSnapshot(data);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed to open snapshot.');
    }
  };

  const updateReport = async (id: string, status: AdminReportRecord['status'], note = '') => {
    try {
      const res = await authFetch(`/api/admin/reports/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, note }),
      });
      if (!res.ok) throw new Error('Update failed.');
      showToast('ok', `Report marked ${status}.`);
      setActiveSnapshot(null);
      loadAll(range);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Failed.');
    }
  };

  const sessionAction = async (
    id: string,
    action: 'disconnect' | 'ban_temp' | 'ban_perm' | 'unban'
  ) => {
    try {
      if (action === 'disconnect') {
        await authFetch(`/api/admin/sessions/${id}/disconnect`, { method: 'POST' });
        showToast('ok', 'Session disconnected.');
      } else if (action === 'unban') {
        await authFetch(`/api/admin/sessions/${id}/unban`, { method: 'POST' });
        showToast('ok', 'Restrictions lifted.');
      } else {
        await authFetch(`/api/admin/sessions/${id}/ban`, {
          method: 'POST',
          body: JSON.stringify({
            banType: action === 'ban_perm' ? 'permanent' : 'temporary',
            durationHours: 24,
            reason: 'Applied by moderation control panel.',
          }),
        });
        showToast('ok', action === 'ban_perm' ? 'Permanent ban applied.' : '24-hour ban applied.');
      }
      loadAll(range);
    } catch {
      showToast('err', 'Action failed.');
    }
  };

  const flaggedAction = async (
    id: string,
    action: 'ban_perm' | 'ban_temp' | 'unban' | 'clear'
  ) => {
    try {
      if (action === 'ban_perm' || action === 'ban_temp') {
        const res = await authFetch(`/api/admin/flagged/${id}/ban`, {
          method: 'POST',
          body: JSON.stringify({
            banType: action === 'ban_perm' ? 'permanent' : 'temporary',
            durationHours: 24,
            reason:
              action === 'ban_perm'
                ? 'Device permanently banned for abusive or prohibited messages.'
                : 'Device temporarily restricted for 24 hours due to policy violations.',
          }),
        });
        if (!res.ok) throw new Error('Ban failed.');
        showToast(
          'ok',
          action === 'ban_perm' ? 'Device permanently banned.' : 'Device banned for 24 hours.'
        );
      } else if (action === 'unban') {
        const res = await authFetch(`/api/admin/flagged/${id}/unban`, { method: 'POST' });
        if (!res.ok) throw new Error('Unban failed.');
        showToast('ok', 'Device ban lifted.');
      } else {
        const res = await authFetch(`/api/admin/flagged/${id}/clear`, { method: 'POST' });
        if (!res.ok) throw new Error('Clear failed.');
        showToast('ok', 'Entry cleared from active flagged list.');
      }
      loadAll(range);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const subscriptionAction = async (id: string, action: 'approve' | 'revoke' | 'reject') => {
    try {
      const res = await authFetch(`/api/admin/subscriptions/${id}/action`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      if (!res.ok) throw new Error('Update failed.');
      showToast(
        'ok',
        action === 'approve'
          ? 'Subscription approved and unlocked.'
          : action === 'revoke'
            ? 'Subscription revoked.'
            : 'Payment rejected.'
      );
      loadAll(range);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const saveNotice = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingNotice?.title?.trim() || !editingNotice?.body?.trim()) return;
    try {
      const isEdit = Boolean(editingNotice.id);
      const url = isEdit ? `/api/admin/notices/${editingNotice.id}` : '/api/admin/notices';
      const res = await authFetch(url, {
        method: isEdit ? 'PUT' : 'POST',
        body: JSON.stringify(editingNotice),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not save notice.');
      setEditingNotice(null);
      showToast('ok', isEdit ? 'Notice updated.' : 'Notice published.');
      loadAll(range);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Save failed.');
    }
  };

  const deleteNotice = async (id: string) => {
    try {
      await authFetch(`/api/admin/notices/${id}`, { method: 'DELETE' });
      showToast('ok', 'Notice removed.');
      loadAll(range);
    } catch {
      showToast('err', 'Delete failed.');
    }
  };

  // ================= AUTH SCREENS =================
  if (!token) {
    return (
      <div className="min-h-[100dvh] flex items-center justify-center bg-[#F7F8FA] dark:bg-[#0B0F14] p-5">
        <div className="max-w-sm w-full bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-6 sm:p-8">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-2.5">
              <BrandMark size={24} />
              <span className="font-display text-lg font-semibold text-[#0E131A] dark:text-[#F1F5F8]">
                Operations Console
              </span>
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="w-8 h-8 rounded-lg text-[#556070] dark:text-[#8FA0B2] hover:bg-[#EFF2F5] dark:hover:bg-[#1A232E] inline-flex items-center justify-center"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>

          {checkingSetup ? (
            <p className="text-sm text-[#556070] dark:text-[#8FA0B2]">Checking configuration...</p>
          ) : totpChallengeId ? (
            <form onSubmit={handleTotpLogin} className="space-y-4">
              <p className="text-sm text-[#556070] dark:text-[#8FA0B2]">
                Enter the 6-digit code from your authenticator app or a recovery code.
              </p>
              <input
                type="text"
                required
                autoFocus
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                placeholder="123456"
                className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] font-mono-data text-sm text-[#0E131A] dark:text-[#F1F5F8]"
              />
              {authError && <p className="text-xs text-[#C4322B] dark:text-[#F0716A]">{authError}</p>}
              <button
                type="submit"
                disabled={authBusy}
                className="w-full h-10 rounded-lg bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] text-white text-sm font-medium"
              >
                {authBusy ? 'Verifying...' : 'Verify & continue'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setTotpChallengeId(null);
                  setTotpCode('');
                }}
                className="w-full text-xs text-[#556070] dark:text-[#8FA0B2] hover:underline"
              >
                Back to sign in
              </button>
            </form>
          ) : needsSetup ? (
            <form onSubmit={handleBootstrap} className="space-y-4">
              <div>
                <h1 className="font-display text-xl font-semibold text-[#0E131A] dark:text-[#F1F5F8]">
                  Claim administrator account
                </h1>
                <p className="mt-1 text-xs text-[#556070] dark:text-[#8FA0B2] leading-relaxed">
                  First-run setup is open once. Choose a strong password (10+ characters) to lock and initialize the console.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#556070] dark:text-[#8FA0B2] mb-1">
                  Username
                </label>
                <input
                  type="text"
                  required
                  value={loginUser}
                  onChange={(e) => setLoginUser(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm text-[#0E131A] dark:text-[#F1F5F8]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#556070] dark:text-[#8FA0B2] mb-1">
                  Password (10+ chars)
                </label>
                <input
                  type="password"
                  required
                  minLength={10}
                  value={loginPass}
                  onChange={(e) => setLoginPass(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm text-[#0E131A] dark:text-[#F1F5F8]"
                />
              </div>
              {authError && <p className="text-xs text-[#C4322B] dark:text-[#F0716A]">{authError}</p>}
              <button
                type="submit"
                disabled={authBusy}
                className="w-full h-10 rounded-lg bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] text-white text-sm font-medium"
              >
                {authBusy ? 'Initializing...' : 'Initialize console'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <h1 className="font-display text-xl font-semibold text-[#0E131A] dark:text-[#F1F5F8]">
                  Sign in
                </h1>
                <p className="mt-1 text-xs text-[#556070] dark:text-[#8FA0B2]">
                  Private management access for authorized administrators only.
                </p>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#556070] dark:text-[#8FA0B2] mb-1">
                  Username
                </label>
                <input
                  type="text"
                  required
                  value={loginUser}
                  onChange={(e) => setLoginUser(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm text-[#0E131A] dark:text-[#F1F5F8]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#556070] dark:text-[#8FA0B2] mb-1">
                  Password
                </label>
                <input
                  type="password"
                  required
                  value={loginPass}
                  onChange={(e) => setLoginPass(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm text-[#0E131A] dark:text-[#F1F5F8]"
                />
              </div>
              {authError && <p className="text-xs text-[#C4322B] dark:text-[#F0716A]">{authError}</p>}
              <button
                type="submit"
                disabled={authBusy}
                className="w-full h-10 rounded-lg bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] text-white text-sm font-medium"
              >
                {authBusy ? 'Signing in...' : 'Sign in'}
              </button>
            </form>
          )}
          <div className="mt-5 pt-4 border-t border-[#E2E6EC] dark:border-[#232E3B]">
            <button
              type="button"
              onClick={onBackToSite}
              className="w-full h-9 px-3 rounded-lg text-xs font-medium text-[#556070] dark:text-[#8FA0B2] hover:bg-[#EFF2F5] dark:hover:bg-[#1A232E] hover:text-[#0E131A] dark:hover:text-[#F1F5F8] inline-flex items-center justify-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to user panel
            </button>
          </div>
        </div>
      </div>
    );
  }

  const maxHourly = Math.max(1, ...(analytics?.hourlyActivity.map((h) => h.messages + h.visits + h.conversations) || [1]));
  const maxCountry = Math.max(1, ...(analytics?.countryStats.map((c) => c.visits) || [1]));

  return (
    <div className="min-h-[100dvh] flex bg-[#F7F8FA] dark:bg-[#0B0F14] text-[#0E131A] dark:text-[#F1F5F8]">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex flex-col w-60 shrink-0 border-r border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#131A22]">
        <div className="h-14 px-5 border-b border-[#E2E6EC] dark:border-[#232E3B] flex items-center gap-2.5">
          <BrandMark size={22} />
          <span className="font-display font-semibold text-base tracking-tight">ZAVORA Ops</span>
        </div>
        <nav className="flex-1 p-3 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`w-full h-9 px-3 rounded-lg text-sm font-medium flex items-center gap-2.5 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)]'
                    : 'text-[#556070] dark:text-[#8FA0B2] hover:bg-[#EFF2F5] dark:hover:bg-[#1A232E] hover:text-[#0E131A] dark:hover:text-[#F1F5F8]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </nav>
        <div className="p-3 border-t border-[#E2E6EC] dark:border-[#232E3B] space-y-1">
          <div className="px-3 py-1.5 text-xs text-[#556070] dark:text-[#8FA0B2] truncate">
            Signed in as <span className="font-medium text-[#0E131A] dark:text-[#F1F5F8]">{username}</span>
          </div>
          <button
            type="button"
            onClick={onBackToSite}
            className="w-full h-9 px-3 rounded-lg text-sm font-medium text-[#556070] dark:text-[#8FA0B2] hover:bg-[#EFF2F5] dark:hover:bg-[#1A232E] flex items-center gap-2.5"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to user panel
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full h-9 px-3 rounded-lg text-sm font-medium text-[#556070] dark:text-[#8FA0B2] hover:bg-[#EFF2F5] dark:hover:bg-[#1A232E] flex items-center gap-2.5"
          >
            <LogOut className="w-4 h-4" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-white dark:bg-[#131A22] border-r border-[#E2E6EC] dark:border-[#232E3B] flex flex-col">
            <div className="h-14 px-4 border-b border-[#E2E6EC] dark:border-[#232E3B] flex items-center justify-between">
              <span className="font-display font-semibold">ZAVORA Ops</span>
              <button type="button" onClick={() => setMobileNavOpen(false)}>
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-0.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setTab(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full h-10 px-3 rounded-lg text-sm font-medium flex items-center gap-2.5 ${
                      tab === item.id
                        ? 'bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)]'
                        : 'text-[#556070] dark:text-[#8FA0B2]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    {item.label}
                  </button>
                );
              })}
            </nav>
            <div className="p-3 border-t border-[#E2E6EC] dark:border-[#232E3B] space-y-1">
              <button
                type="button"
                onClick={() => {
                  setMobileNavOpen(false);
                  onBackToSite();
                }}
                className="w-full h-10 px-3 rounded-lg text-sm font-medium text-[#556070] dark:text-[#8FA0B2] hover:bg-[#EFF2F5] dark:hover:bg-[#1A232E] flex items-center gap-2"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to user panel
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="w-full h-10 px-3 rounded-lg text-sm font-medium text-[#C4322B] flex items-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                Sign out
              </button>
            </div>
          </div>
          <div className="flex-1 bg-black/40" onClick={() => setMobileNavOpen(false)} />
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 shrink-0 px-4 sm:px-6 border-b border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#131A22] flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              className="lg:hidden w-9 h-9 rounded-lg hover:bg-[#EFF2F5] dark:hover:bg-[#1A232E] inline-flex items-center justify-center"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="text-sm text-[#556070] dark:text-[#8FA0B2] truncate">
              Operations /{' '}
              <span className="font-medium text-[#0E131A] dark:text-[#F1F5F8]">
                {NAV_ITEMS.find((n) => n.id === tab)?.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onBackToSite}
              className="h-9 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#EFF2F5] dark:hover:bg-[#1A232E] whitespace-nowrap"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              User panel
            </button>
            <button
              type="button"
              onClick={() => loadAll(range)}
              className="h-9 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#EFF2F5] dark:hover:bg-[#1A232E] whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label="Toggle theme"
              className="w-9 h-9 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] inline-flex items-center justify-center hover:bg-[#EFF2F5] dark:hover:bg-[#1A232E]"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-6xl w-full mx-auto space-y-6">
          {toast && (
            <div
              className={`px-4 py-2.5 rounded-lg text-sm border ${
                toast.kind === 'ok'
                  ? 'bg-[var(--zavora-accent-soft)] border-[var(--zavora-accent)]/30 text-[#0E131A] dark:text-[#F1F5F8]'
                  : 'bg-[#FEF2F2] dark:bg-[#2C1618] border-[#F5C2C0] dark:border-[#5D292C] text-[#C4322B] dark:text-[#F0716A]'
              }`}
            >
              {toast.text}
            </div>
          )}

          {/* OVERVIEW */}
          {tab === 'overview' && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
                {[
                  { label: 'Online now', val: health?.onlineCount ?? livePresence.onlineCount, sub: 'Live right now' },
                  {
                    label: 'Total visitors',
                    val: health?.sessionsTotal ?? 0,
                    sub: `${(health?.totalVisits ?? 0).toLocaleString()} total visits`,
                  },
                  { label: 'Active chats', val: health?.activeConversations ?? livePresence.activeConversations, sub: '1-to-1 rooms' },
                  { label: 'Waiting queue', val: health?.waitingCount ?? livePresence.waitingCount, sub: 'Matching now' },
                  { label: 'Open reports', val: health?.openReports ?? 0, sub: 'Needs review' },
                ].map((k) => (
                  <div
                    key={k.label}
                    className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-4"
                  >
                    <p className="text-xs text-[#556070] dark:text-[#8FA0B2]">{k.label}</p>
                    <p className="mt-1.5 font-mono-data text-2xl font-semibold tabular-nums">{k.val.toLocaleString()}</p>
                    <p className="mt-1 text-[11px] text-[#556070] dark:text-[#8FA0B2]">{k.sub}</p>
                  </div>
                ))}
              </div>

              {config && (
                <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-5">
                  <h2 className="font-display text-base font-semibold mb-4">Quick platform controls</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {(
                      [
                        ['siteEnabled', 'Website active'],
                        ['chatEnabled', 'Chat enabled'],
                        ['matchmakingEnabled', 'Matchmaking open'],
                        ['maintenanceMode', 'Maintenance mode'],
                        ['tickerEnabled', 'Top scrolling notice'],
                        ['voiceWarningEnabled', 'AI voice warning'],
                      ] as const
                    ).map(([key, label]) => (
                      <label
                        key={key}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] cursor-pointer text-sm"
                      >
                        <span>{label}</span>
                        <input
                          type="checkbox"
                          checked={Boolean(config[key])}
                          onChange={(e) => saveConfigPatch({ [key]: e.target.checked })}
                          className="w-4 h-4 accent-[var(--zavora-accent)]"
                        />
                      </label>
                    ))}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl border border-[#DC2626]/30 bg-[#FEF2F2]/70 dark:bg-[#2A1114]/70">
                    <div className="text-xs">
                      <p className="font-semibold text-[#991B1B] dark:text-[#FCA5A5] flex items-center gap-1.5">
                        <PowerOff className="w-3.5 h-3.5" />
                        Server Shutdown Lock ({config.serverShutdown ? 'ON — Users Blocked' : 'OFF — Website Open'})
                      </p>
                      <p className="text-[#556070] dark:text-[#8FA0B2] mt-0.5">
                        Admin bypasses shutdown automatically. Configure message &amp; TV ticker inside AI Voice &amp; Video.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => saveConfigPatch({ serverShutdown: !config.serverShutdown })}
                      className={`h-9 px-4 rounded-lg text-xs font-semibold text-white ${
                        config.serverShutdown ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-[#DC2626] hover:bg-[#B91C1C]'
                      }`}
                    >
                      {config.serverShutdown ? 'Reopen Server' : 'Shut Down Server'}
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-5">
                  <h2 className="font-display text-base font-semibold mb-3">Server health</h2>
                  <dl className="space-y-2.5 text-sm">
                    <div className="flex justify-between">
                      <dt className="text-[#556070] dark:text-[#8FA0B2]">Uptime</dt>
                      <dd className="font-mono-data">{formatDuration(health?.uptimeSeconds ?? 0)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#556070] dark:text-[#8FA0B2]">Memory (RSS / Heap)</dt>
                      <dd className="font-mono-data">
                        {health?.memoryRssMb ?? 0} MB / {health?.memoryHeapMb ?? 0} MB
                      </dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#556070] dark:text-[#8FA0B2]">SQLite database size</dt>
                      <dd className="font-mono-data">{formatBytes(health?.dbSizeBytes ?? 0)}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#556070] dark:text-[#8FA0B2]">Runtime</dt>
                      <dd className="font-mono-data">{health?.nodeVersion ?? '—'}</dd>
                    </div>
                  </dl>
                </div>

                <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-5">
                  <h2 className="font-display text-base font-semibold mb-3">Moderation snapshot</h2>
                  <dl className="space-y-2.5 text-sm">
                    <div className="flex justify-between">
                      <dt className="text-[#556070] dark:text-[#8FA0B2]">Total visitors (unique)</dt>
                      <dd className="font-mono-data">{(health?.sessionsTotal ?? 0).toLocaleString()}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#556070] dark:text-[#8FA0B2]">Total visits (all-time)</dt>
                      <dd className="font-mono-data">{(health?.totalVisits ?? 0).toLocaleString()}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#556070] dark:text-[#8FA0B2]">Total conversations</dt>
                      <dd className="font-mono-data">{health?.conversationsTotal ?? 0}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#556070] dark:text-[#8FA0B2]">Active bans</dt>
                      <dd className="font-mono-data">{health?.activeBans ?? 0}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#556070] dark:text-[#8FA0B2]">Flagged devices</dt>
                      <dd className="font-mono-data">{health?.flaggedUsersCount ?? 0}</dd>
                    </div>
                    <div className="flex justify-between">
                      <dt className="text-[#556070] dark:text-[#8FA0B2]">Pending appeals / tickets</dt>
                      <dd className="font-mono-data">
                        {health?.pendingAppeals ?? 0} / {health?.openTickets ?? 0}
                      </dd>
                    </div>
                  </dl>
                </div>
              </div>
            </div>
          )}

          {/* ANALYTICS */}
          {tab === 'analytics' && analytics && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="font-display text-xl font-semibold">Real database analytics</h1>
                  <p className="text-xs text-[#556070] dark:text-[#8FA0B2]">
                    Computed exclusively from live SQLite records. Unique visitors are distinguished from total visits.
                  </p>
                </div>
                <div className="flex items-center gap-1 p-1 bg-[#EFF2F5] dark:bg-[#1A232E] rounded-lg">
                  {(['24h', '7d', '30d', 'all'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRange(r)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors ${
                        range === r
                          ? 'bg-white dark:bg-[#131A22] text-[#0E131A] dark:text-[#F1F5F8] shadow-xs'
                          : 'text-[#556070] dark:text-[#8FA0B2]'
                      }`}
                    >
                      {r.toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[
                  { label: 'Unique visitors', val: analytics.totalUniqueVisitors },
                  { label: 'Total visits', val: analytics.totalVisits },
                  { label: 'Total connections', val: analytics.totalConnections },
                  { label: 'Completed chats', val: analytics.completedConversations },
                  { label: 'Messages delivered', val: analytics.messagesSent },
                  { label: 'Avg duration', val: formatDuration(analytics.avgDurationSeconds) },
                  { label: 'Avg msgs / chat', val: analytics.avgMessagesPerConversation },
                  { label: 'Skipped / Reported', val: `${analytics.skippedConversations} / ${analytics.reportedConversations}` },
                ].map((m) => (
                  <div
                    key={m.label}
                    className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-4"
                  >
                    <p className="text-xs text-[#556070] dark:text-[#8FA0B2]">{m.label}</p>
                    <p className="mt-1 font-mono-data text-xl font-semibold tabular-nums">{m.val}</p>
                  </div>
                ))}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                <div className="lg:col-span-2 bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-5">
                  <h2 className="font-display text-sm font-semibold mb-4">Hourly activity (last 24h UTC)</h2>
                  <div className="h-44 flex items-end gap-1">
                    {analytics.hourlyActivity.map((h) => {
                      const total = h.messages + h.visits + h.conversations;
                      const pct = Math.max(2, Math.round((total / maxHourly) * 100));
                      return (
                        <div key={h.hour} className="flex-1 flex flex-col items-center justify-end h-full group">
                          <div
                            title={`${h.hour}: ${h.visits} visits, ${h.conversations} chats, ${h.messages} msgs`}
                            className="w-full rounded-t bg-[var(--zavora-accent)] opacity-80 group-hover:opacity-100 transition-opacity"
                            style={{ height: `${total === 0 ? 2 : pct}%` }}
                          />
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-2 flex justify-between font-mono-data text-[10px] text-[#556070] dark:text-[#8FA0B2]">
                    <span>{analytics.hourlyActivity[0]?.hour}</span>
                    <span>{analytics.hourlyActivity[12]?.hour}</span>
                    <span>{analytics.hourlyActivity[23]?.hour}</span>
                  </div>
                </div>

                <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-5">
                  <h2 className="font-display text-sm font-semibold mb-4">Countries (when available)</h2>
                  {analytics.countryStats.length === 0 ? (
                    <p className="text-xs text-[#556070] dark:text-[#8FA0B2]">No visits recorded in this range.</p>
                  ) : (
                    <div className="space-y-3">
                      {analytics.countryStats.map((c) => (
                        <div key={c.code} className="space-y-1">
                          <div className="flex justify-between text-xs">
                            <span>{c.name}</span>
                            <span className="font-mono-data tabular-nums text-[#556070] dark:text-[#8FA0B2]">
                              {c.visits}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-[#EFF2F5] dark:bg-[#1A232E] overflow-hidden">
                            <div
                              className="h-full bg-[var(--zavora-accent)]"
                              style={{ width: `${Math.round((c.visits / maxCountry) * 100)}%` }}
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* SESSIONS */}
          {tab === 'sessions' && (
            <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl overflow-hidden">
              <div className="p-4 border-b border-[#E2E6EC] dark:border-[#232E3B]">
                <h1 className="font-display text-base font-semibold">Anonymous visitor sessions</h1>
                <p className="text-xs text-[#556070] dark:text-[#8FA0B2]">
                  Internal temporary IDs only — no personal names, emails, or unrestricted access to private chats.
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F7F8FA] dark:bg-[#0B0F14] text-[#556070] dark:text-[#8FA0B2] border-b border-[#E2E6EC] dark:border-[#232E3B]">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">Session</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-3 font-medium">Last active</th>
                      <th className="py-2.5 px-3 font-medium text-right">Chats</th>
                      <th className="py-2.5 px-3 font-medium text-right">Messages</th>
                      <th className="py-2.5 px-3 font-medium text-right">Reports</th>
                      <th className="py-2.5 px-3 font-medium">Moderation</th>
                      <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E6EC] dark:divide-[#232E3B]">
                    {sessions.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-[#556070] dark:text-[#8FA0B2]">
                          No sessions recorded yet.
                        </td>
                      </tr>
                    ) : (
                      sessions.map((s) => (
                        <tr key={s.id} className="hover:bg-[#F7F8FA] dark:hover:bg-[#1A232E]/50">
                          <td className="py-2.5 px-4 font-mono-data">{s.shortId}</td>
                          <td className="py-2.5 px-3">
                            {s.inChat ? 'In chat' : s.inQueue ? 'Waiting' : s.online ? 'Online' : 'Offline'}
                          </td>
                          <td className="py-2.5 px-3 font-mono-data text-[#556070] dark:text-[#8FA0B2]">
                            {new Date(s.lastActive).toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono-data tabular-nums">{s.conversationCount}</td>
                          <td className="py-2.5 px-3 text-right font-mono-data tabular-nums">{s.messageCount}</td>
                          <td className="py-2.5 px-3 text-right font-mono-data tabular-nums">{s.reportCount}</td>
                          <td className="py-2.5 px-3 capitalize">{s.moderationStatus.replace('_', ' ')}</td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-2">
                            {s.online && (
                              <button
                                type="button"
                                onClick={() => sessionAction(s.id, 'disconnect')}
                                className="text-[#556070] hover:text-[#0E131A] dark:hover:text-[#F1F5F8] underline"
                              >
                                Kick
                              </button>
                            )}
                            {s.moderationStatus.startsWith('banned') ? (
                              <button
                                type="button"
                                onClick={() => sessionAction(s.id, 'unban')}
                                className="text-[var(--zavora-accent)] underline"
                              >
                                Unban
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => sessionAction(s.id, 'ban_temp')}
                                  className="text-[#B45309] dark:text-[#FBBF24] underline"
                                >
                                  24h ban
                                </button>
                                <button
                                  type="button"
                                  onClick={() => sessionAction(s.id, 'ban_perm')}
                                  className="text-[#C4322B] dark:text-[#F0716A] underline"
                                >
                                  Perm ban
                                </button>
                              </>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* FLAGGED USERS */}
          {tab === 'flagged' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="font-display text-xl font-semibold">Flagged / Bad Users</h1>
                  <p className="text-xs text-[#556070] dark:text-[#8FA0B2]">
                    Anonymous devices are automatically listed here whenever a prohibited or abusive message is blocked. Permanent device bans block access to the entire website.
                  </p>
                </div>
              </div>

              <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F7F8FA] dark:bg-[#0B0F14] text-[#556070] dark:text-[#8FA0B2] border-b border-[#E2E6EC] dark:border-[#232E3B]">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">Device / Session</th>
                        <th className="py-2.5 px-3 font-medium">Country</th>
                        <th className="py-2.5 px-3 font-medium text-right">Violations</th>
                        <th className="py-2.5 px-3 font-medium">Rule &amp; excerpt</th>
                        <th className="py-2.5 px-3 font-medium">Status</th>
                        <th className="py-2.5 px-3 font-medium">Last flagged</th>
                        <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E6EC] dark:divide-[#232E3B]">
                      {flaggedUsers.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-[#556070] dark:text-[#8FA0B2]">
                            No flagged devices recorded yet.
                          </td>
                        </tr>
                      ) : (
                        flaggedUsers.map((u) => (
                          <tr key={u.id} className="hover:bg-[#F7F8FA] dark:hover:bg-[#1A232E]/50 align-top">
                            <td className="py-2.5 px-4 font-mono-data whitespace-nowrap">
                              <div className="text-[#0E131A] dark:text-[#F1F5F8]">{u.deviceShort}</div>
                              <div className="text-[11px] text-[#556070] dark:text-[#8FA0B2]">{u.sessionShort}</div>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">{u.countryName}</td>
                            <td className="py-2.5 px-3 text-right font-mono-data font-semibold tabular-nums">
                              {u.violationCount}
                            </td>
                            <td className="py-2.5 px-3 max-w-xs">
                              <div className="font-mono-data text-[11px] text-[#B45309] dark:text-[#FBBF24]">
                                {u.lastRule.replace('_', ' ')}
                              </div>
                              <div className="mt-0.5 text-[#556070] dark:text-[#8FA0B2] break-words">
                                {u.lastExcerpt || u.lastReason}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <span
                                className={`font-medium capitalize ${
                                  u.status === 'banned'
                                    ? 'text-[#C4322B] dark:text-[#F0716A]'
                                    : u.status === 'flagged'
                                      ? 'text-[#B45309] dark:text-[#FBBF24]'
                                      : 'text-[#556070] dark:text-[#8FA0B2]'
                                }`}
                              >
                                {u.status}
                              </span>
                              {u.banId && (
                                <div className="font-mono-data text-[10px] text-[#556070] dark:text-[#8FA0B2]">
                                  {u.banId}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 font-mono-data text-[#556070] dark:text-[#8FA0B2] whitespace-nowrap">
                              {new Date(u.lastFlaggedAt).toLocaleString()}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-2">
                              {u.status === 'banned' ? (
                                <button
                                  type="button"
                                  onClick={() => flaggedAction(u.id, 'unban')}
                                  className="text-[var(--zavora-accent)] underline"
                                >
                                  Unban device
                                </button>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => flaggedAction(u.id, 'ban_perm')}
                                    className="text-[#C4322B] dark:text-[#F0716A] font-medium underline"
                                  >
                                    Ban device
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => flaggedAction(u.id, 'ban_temp')}
                                    className="text-[#B45309] dark:text-[#FBBF24] underline"
                                  >
                                    24h ban
                                  </button>
                                  {u.status === 'flagged' && (
                                    <button
                                      type="button"
                                      onClick={() => flaggedAction(u.id, 'clear')}
                                      className="text-[#556070] hover:text-[#0E131A] dark:hover:text-[#F1F5F8] underline"
                                    >
                                      Clear
                                    </button>
                                  )}
                                </>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* SUBSCRIPTIONS */}
          {tab === 'subscriptions' && config && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h1 className="font-display text-xl font-semibold">Subscriptions &amp; bKash</h1>
                  <p className="text-xs text-[#556070] dark:text-[#8FA0B2]">
                    Turn OFF for completely unlimited messaging with zero subscription UI anywhere. Turn ON to enable daily free message limits, live countdown timer, and bKash unlock.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    saveConfigPatch(
                      { subscriptionEnabled: !config.subscriptionEnabled },
                      !config.subscriptionEnabled
                        ? 'Subscription mode turned ON live.'
                        : 'Subscription mode turned OFF — unlimited messaging restored for everyone.'
                    )
                  }
                  className={`h-10 px-5 rounded-lg text-xs font-semibold transition-colors ${
                    config.subscriptionEnabled
                      ? 'bg-[#C4322B] text-white'
                      : 'bg-[var(--zavora-accent)] text-white'
                  }`}
                >
                  {config.subscriptionEnabled ? 'Turn OFF Subscription' : 'Turn ON Subscription'}
                </button>
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  saveConfigPatch(
                    {
                      subscriptionEnabled: config.subscriptionEnabled,
                      dailyFreeMessageLimit: config.dailyFreeMessageLimit,
                      subscriptionAutoUnlock: config.subscriptionAutoUnlock,
                      bkashNumber: config.bkashNumber,
                      bkashInstructions: config.bkashInstructions,
                      subscriptionPlans: config.subscriptionPlans,
                    },
                    'Subscription settings saved and published live.'
                  );
                }}
                className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-5 space-y-5 text-sm"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] cursor-pointer">
                    <span>Subscription mode active</span>
                    <input
                      type="checkbox"
                      checked={Boolean(config.subscriptionEnabled)}
                      onChange={(e) => setConfig({ ...config, subscriptionEnabled: e.target.checked })}
                      className="w-4 h-4 accent-[var(--zavora-accent)]"
                    />
                  </label>
                  <label className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] cursor-pointer">
                    <span>Instant unlock after TrxID</span>
                    <input
                      type="checkbox"
                      checked={Boolean(config.subscriptionAutoUnlock)}
                      onChange={(e) => setConfig({ ...config, subscriptionAutoUnlock: e.target.checked })}
                      className="w-4 h-4 accent-[var(--zavora-accent)]"
                    />
                  </label>
                  <div>
                    <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">
                      Daily free messages per device
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={100000}
                      value={config.dailyFreeMessageLimit}
                      onChange={(e) =>
                        setConfig({ ...config, dailyFreeMessageLimit: Math.max(1, Number(e.target.value) || 1) })
                      }
                      className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] font-mono-data"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">
                      Your bKash Number (shown to all users)
                    </label>
                    <input
                      type="text"
                      value={config.bkashNumber}
                      onChange={(e) => setConfig({ ...config, bkashNumber: e.target.value })}
                      placeholder="017XXXXXXXX"
                      className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] font-mono-data"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">
                      Instructions / message shown under bKash number
                    </label>
                    <textarea
                      rows={3}
                      value={config.bkashInstructions}
                      onChange={(e) => setConfig({ ...config, bkashInstructions: e.target.value })}
                      placeholder="Write Send Money instructions or note for users..."
                      className="w-full p-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm resize-y"
                    />
                  </div>
                </div>

                {/* Plans Editor */}
                <div className="space-y-3 pt-2 border-t border-[#E2E6EC] dark:border-[#232E3B]">
                  <div className="flex items-center justify-between">
                    <h2 className="font-display text-sm font-semibold">Plans (duration &amp; price in BDT)</h2>
                    <button
                      type="button"
                      onClick={() => {
                        const nextPlan: SubscriptionPlan = {
                          id: `plan_${Date.now()}`,
                          label: '15 Days Unlimited',
                          days: 15,
                          priceBdt: 90,
                        };
                        setConfig({
                          ...config,
                          subscriptionPlans: [...(config.subscriptionPlans || []), nextPlan],
                        });
                      }}
                      className="h-8 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] text-xs font-medium inline-flex items-center gap-1 hover:bg-[#EFF2F5] dark:hover:bg-[#1A232E]"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add plan
                    </button>
                  </div>

                  <div className="space-y-2">
                    {(config.subscriptionPlans || []).map((plan, idx) => (
                      <div key={plan.id} className="grid grid-cols-12 gap-2 items-center">
                        <input
                          value={plan.label}
                          onChange={(e) => {
                            const updated = [...config.subscriptionPlans];
                            updated[idx] = { ...plan, label: e.target.value };
                            setConfig({ ...config, subscriptionPlans: updated });
                          }}
                          placeholder="Plan name"
                          className="col-span-5 h-9 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-xs"
                        />
                        <input
                          type="number"
                          min={1}
                          value={plan.days}
                          onChange={(e) => {
                            const updated = [...config.subscriptionPlans];
                            updated[idx] = { ...plan, days: Math.max(1, Number(e.target.value) || 1) };
                            setConfig({ ...config, subscriptionPlans: updated });
                          }}
                          placeholder="Days"
                          className="col-span-3 h-9 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-xs font-mono-data"
                        />
                        <input
                          type="number"
                          min={1}
                          value={plan.priceBdt}
                          onChange={(e) => {
                            const updated = [...config.subscriptionPlans];
                            updated[idx] = { ...plan, priceBdt: Math.max(1, Number(e.target.value) || 1) };
                            setConfig({ ...config, subscriptionPlans: updated });
                          }}
                          placeholder="BDT"
                          className="col-span-3 h-9 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-xs font-mono-data"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const updated = config.subscriptionPlans.filter((_, i) => i !== idx);
                            setConfig({ ...config, subscriptionPlans: updated });
                          }}
                          aria-label="Remove plan"
                          className="col-span-1 h-9 rounded-lg text-[#C4322B] hover:bg-[#FEF2F2] dark:hover:bg-[#2C1618] inline-flex items-center justify-center"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    className="h-9 px-5 rounded-lg bg-[var(--zavora-accent)] text-white text-xs font-medium"
                  >
                    Save subscription settings
                  </button>
                </div>
              </form>

              {/* Payments & Active Subscriptions */}
              <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl overflow-hidden">
                <div className="p-4 border-b border-[#E2E6EC] dark:border-[#232E3B] flex items-center justify-between">
                  <div>
                    <h2 className="font-display text-base font-semibold">bKash payments &amp; subscribers</h2>
                    <p className="text-xs text-[#556070] dark:text-[#8FA0B2]">
                      Active: {health?.activeSubscriptions ?? 0} · Pending: {health?.pendingSubscriptions ?? 0}
                    </p>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F7F8FA] dark:bg-[#0B0F14] text-[#556070] dark:text-[#8FA0B2] border-b border-[#E2E6EC] dark:border-[#232E3B]">
                      <tr>
                        <th className="py-2.5 px-4 font-medium">Device</th>
                        <th className="py-2.5 px-3 font-medium">bKash Sender</th>
                        <th className="py-2.5 px-3 font-medium">TrxID</th>
                        <th className="py-2.5 px-3 font-medium">Plan</th>
                        <th className="py-2.5 px-3 font-medium">Status</th>
                        <th className="py-2.5 px-3 font-medium">Expires</th>
                        <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E6EC] dark:divide-[#232E3B]">
                      {subPayments.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-[#556070] dark:text-[#8FA0B2]">
                            No bKash payments submitted yet.
                          </td>
                        </tr>
                      ) : (
                        subPayments.map((p) => (
                          <tr key={p.id} className="hover:bg-[#F7F8FA] dark:hover:bg-[#1A232E]/50">
                            <td className="py-2.5 px-4 font-mono-data whitespace-nowrap">{p.deviceShort}</td>
                            <td className="py-2.5 px-3 font-mono-data whitespace-nowrap">{p.senderNumber}</td>
                            <td className="py-2.5 px-3 font-mono-data font-medium whitespace-nowrap">{p.transactionId}</td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              {p.planLabel} (৳{p.priceBdt} · {p.days}d)
                            </td>
                            <td className="py-2.5 px-3 capitalize font-medium whitespace-nowrap">
                              <span
                                className={
                                  p.status === 'active'
                                    ? 'text-[var(--zavora-accent)]'
                                    : p.status === 'pending'
                                      ? 'text-[#B45309] dark:text-[#FBBF24]'
                                      : 'text-[#C4322B] dark:text-[#F0716A]'
                                }
                              >
                                {p.status}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 font-mono-data text-[#556070] dark:text-[#8FA0B2] whitespace-nowrap">
                              {p.expiresAt ? new Date(p.expiresAt).toLocaleString() : '—'}
                            </td>
                            <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-2">
                              {p.status === 'pending' && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => subscriptionAction(p.id, 'approve')}
                                    className="text-[var(--zavora-accent)] font-medium underline"
                                  >
                                    Approve
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => subscriptionAction(p.id, 'reject')}
                                    className="text-[#C4322B] dark:text-[#F0716A] underline"
                                  >
                                    Reject
                                  </button>
                                </>
                              )}
                              {p.status === 'active' && (
                                <button
                                  type="button"
                                  onClick={() => subscriptionAction(p.id, 'revoke')}
                                  className="text-[#C4322B] dark:text-[#F0716A] underline"
                                >
                                  Revoke
                                </button>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* REPORTS */}
          {tab === 'reports' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 className="font-display text-xl font-semibold">Safety reports</h1>
                <div className="flex items-center gap-1 p-1 bg-[#EFF2F5] dark:bg-[#1A232E] rounded-lg">
                  {['all', 'open', 'reviewing', 'resolved', 'dismissed'].map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setReportFilter(st)}
                      className={`px-3 py-1 text-xs font-medium rounded-md capitalize ${
                        reportFilter === st
                          ? 'bg-white dark:bg-[#131A22] shadow-xs'
                          : 'text-[#556070] dark:text-[#8FA0B2]'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#F7F8FA] dark:bg-[#0B0F14] text-[#556070] dark:text-[#8FA0B2] border-b border-[#E2E6EC] dark:border-[#232E3B]">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">ID</th>
                      <th className="py-2.5 px-3 font-medium">Reason</th>
                      <th className="py-2.5 px-3 font-medium">Reported session</th>
                      <th className="py-2.5 px-3 font-medium text-right">Msgs</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 px-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E6EC] dark:divide-[#232E3B]">
                    {reports.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-[#556070] dark:text-[#8FA0B2]">
                          No reports match this filter.
                        </td>
                      </tr>
                    ) : (
                      reports.map((r) => (
                        <tr key={r.id}>
                          <td className="py-2.5 px-4 font-mono-data">{r.id}</td>
                          <td className="py-2.5 px-3">{r.reason}</td>
                          <td className="py-2.5 px-3 font-mono-data">{r.reportedSessionShort}</td>
                          <td className="py-2.5 px-3 text-right font-mono-data">{r.messageCount}</td>
                          <td className="py-2.5 px-3 capitalize">{r.status}</td>
                          <td className="py-2.5 px-4 text-right whitespace-nowrap space-x-2">
                            <button
                              type="button"
                              onClick={() => openReportSnapshot(r.id)}
                              className="text-[var(--zavora-accent)] underline"
                            >
                              Review snapshot
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {activeSnapshot && (
                <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
                  <div className="max-w-xl w-full max-h-[85vh] flex flex-col bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl overflow-hidden">
                    <div className="p-4 border-b border-[#E2E6EC] dark:border-[#232E3B] flex items-center justify-between">
                      <div>
                        <h3 className="font-display font-semibold text-base">{activeSnapshot.report.id}</h3>
                        <p className="text-xs text-[#556070] dark:text-[#8FA0B2]">
                          {activeSnapshot.report.reason} · View logged to Audit Log
                        </p>
                      </div>
                      <button type="button" onClick={() => setActiveSnapshot(null)}>
                        <X className="w-5 h-5" />
                      </button>
                    </div>
                    <div className="flex-1 overflow-y-auto p-4 space-y-2.5 text-sm">
                      {activeSnapshot.messages.length === 0 ? (
                        <p className="text-xs text-[#556070]">No messages were sent before the report.</p>
                      ) : (
                        activeSnapshot.messages.map((m, idx) => (
                          <div key={idx} className="p-2.5 rounded-lg bg-[#F7F8FA] dark:bg-[#0B0F14]">
                            <div className="flex justify-between text-[11px] text-[#556070] dark:text-[#8FA0B2] mb-1">
                              <span className="font-medium capitalize">{m.senderRole}</span>
                              <span className="font-mono-data">{new Date(m.createdAt).toLocaleTimeString()}</span>
                            </div>
                            <p className="break-words">{m.body}</p>
                          </div>
                        ))
                      )}
                    </div>
                    <div className="p-4 border-t border-[#E2E6EC] dark:border-[#232E3B] flex flex-wrap justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => updateReport(activeSnapshot.report.id, 'dismissed')}
                        className="h-9 px-3.5 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] text-xs font-medium"
                      >
                        Dismiss
                      </button>
                      <button
                        type="button"
                        onClick={() => updateReport(activeSnapshot.report.id, 'resolved', 'Reviewed and closed')}
                        className="h-9 px-3.5 rounded-lg bg-[var(--zavora-accent)] text-white text-xs font-medium"
                      >
                        Mark resolved
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await sessionAction(activeSnapshot.report.reportedSessionId, 'ban_temp');
                          await updateReport(activeSnapshot.report.id, 'resolved', '24h ban applied');
                        }}
                        className="h-9 px-3.5 rounded-lg bg-[#C4322B] text-white text-xs font-medium"
                      >
                        Ban 24h &amp; resolve
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* APPEALS & SUPPORT */}
          {tab === 'appeals' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-5 space-y-4">
                <h2 className="font-display text-base font-semibold">Ban appeals</h2>
                {appeals.length === 0 ? (
                  <p className="text-xs text-[#556070] dark:text-[#8FA0B2]">No appeals submitted.</p>
                ) : (
                  <div className="divide-y divide-[#E2E6EC] dark:divide-[#232E3B]">
                    {appeals.map((a) => (
                      <div key={a.id} className="py-3 space-y-1.5 text-xs">
                        <div className="flex justify-between">
                          <span className="font-mono-data font-medium">{a.banId}</span>
                          <span className="capitalize text-[#556070] dark:text-[#8FA0B2]">{a.status}</span>
                        </div>
                        <p className="text-sm text-[#0E131A] dark:text-[#F1F5F8]">{a.reason}</p>
                        {a.status === 'pending' && (
                          <div className="pt-1 flex gap-2">
                            <button
                              type="button"
                              onClick={async () => {
                                await authFetch(`/api/admin/appeals/${a.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ status: 'approved', note: 'Ban lifted' }),
                                });
                                showToast('ok', 'Appeal approved and ban lifted.');
                                loadAll(range);
                              }}
                              className="text-[var(--zavora-accent)] underline"
                            >
                              Approve &amp; unban
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await authFetch(`/api/admin/appeals/${a.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ status: 'rejected', note: 'Upheld' }),
                                });
                                showToast('ok', 'Appeal rejected.');
                                loadAll(range);
                              }}
                              className="text-[#C4322B] dark:text-[#F0716A] underline"
                            >
                              Reject
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-5 space-y-4">
                <h2 className="font-display text-base font-semibold">Support inbox</h2>
                {tickets.length === 0 ? (
                  <p className="text-xs text-[#556070] dark:text-[#8FA0B2]">No inquiries submitted.</p>
                ) : (
                  <div className="divide-y divide-[#E2E6EC] dark:divide-[#232E3B]">
                    {tickets.map((t) => (
                      <div key={t.id} className="py-3 space-y-1.5 text-xs">
                        <div className="flex justify-between">
                          <span className="font-medium text-[#0E131A] dark:text-[#F1F5F8]">{t.subject}</span>
                          <span className="capitalize text-[#556070] dark:text-[#8FA0B2]">{t.status}</span>
                        </div>
                        <p className="text-[#556070] dark:text-[#8FA0B2]">{t.category} · Ref {t.replyRef}</p>
                        <p className="text-sm text-[#0E131A] dark:text-[#F1F5F8]">{t.message}</p>
                        <button
                          type="button"
                          onClick={async () => {
                            await authFetch(`/api/admin/tickets/${t.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ status: t.status === 'resolved' ? 'open' : 'resolved' }),
                            });
                            loadAll(range);
                          }}
                          className="text-[var(--zavora-accent)] underline"
                        >
                          {t.status === 'resolved' ? 'Reopen' : 'Mark resolved'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* AI HELP CENTER (USER SUPPORT CHATS) */}
          {tab === 'ai_help' && (
            <AdminAiHelpTab
              config={config}
              authFetch={authFetch}
              onConfigUpdated={(nextCfg) => setConfig(nextCfg)}
              showToast={showToast}
            />
          )}

          {/* PRIVATE ADMIN AI CHAT, LIVE VOICE CALL & DAILY REPORT (COMPLETELY SEPARATE) */}
          {tab === 'private_ai' && (
            <AdminPrivateAiTab
              config={config}
              authFetch={authFetch}
              onConfigUpdated={(nextCfg) => setConfig(nextCfg)}
              showToast={showToast}
            />
          )}

          {/* AI VOICE & PROMO VIDEO STUDIO */}
          {tab === 'ai_studio' && (
            <AdminAiStudioTab
              config={config}
              authFetch={authFetch}
              onConfigUpdated={(nextCfg) => setConfig(nextCfg)}
              showToast={showToast}
            />
          )}

          {/* GAMES & FUN FEATURES */}
          {tab === 'games' && (
            <AdminGamesTab
              config={config}
              authFetch={authFetch}
              onConfigUpdated={(nextCfg) => setConfig(nextCfg)}
              showToast={showToast}
            />
          )}

          {/* NOTICES */}
          {tab === 'notices' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h1 className="font-display text-xl font-semibold">Notices &amp; announcements</h1>
                  <p className="text-xs text-[#556070] dark:text-[#8FA0B2]">
                    Published notices push instantly to connected visitors and active sessions.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setEditingNotice({
                      title: '',
                      body: '',
                      noticeType: 'center',
                      audience: 'all',
                      severity: 'info',
                      published: true,
                      startsAt: '',
                      expiresAt: '',
                    })
                  }
                  className="h-9 px-4 rounded-lg bg-[var(--zavora-accent)] text-white text-xs font-medium whitespace-nowrap"
                >
                  New notice
                </button>
              </div>

              <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl divide-y divide-[#E2E6EC] dark:divide-[#232E3B]">
                {notices.length === 0 ? (
                  <p className="p-8 text-center text-sm text-[#556070] dark:text-[#8FA0B2]">
                    No notices created yet.
                  </p>
                ) : (
                  notices.map((n) => (
                    <div key={n.id} className="p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div>
                        <p className="text-xs text-[#556070] dark:text-[#8FA0B2]">
                          {n.noticeType} · {n.audience} · {n.severity} · {n.published ? 'Published' : 'Draft'}
                        </p>
                        <h3 className="mt-1 font-medium text-sm">{n.title}</h3>
                        <p className="mt-1 text-xs text-[#556070] dark:text-[#8FA0B2]">{n.body}</p>
                      </div>
                      <div className="flex gap-3 text-xs shrink-0">
                        <button
                          type="button"
                          onClick={() => setEditingNotice(n)}
                          className="text-[var(--zavora-accent)] underline"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => deleteNotice(n.id)}
                          className="text-[#C4322B] dark:text-[#F0716A] underline"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {editingNotice && (
                <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
                  <form
                    onSubmit={saveNotice}
                    className="max-w-lg w-full bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-6 space-y-4"
                  >
                    <h3 className="font-display text-lg font-semibold">
                      {editingNotice.id ? 'Edit notice' : 'Create notice'}
                    </h3>
                    <input
                      type="text"
                      required
                      placeholder="Headline"
                      value={editingNotice.title || ''}
                      onChange={(e) => setEditingNotice({ ...editingNotice, title: e.target.value })}
                      className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm"
                    />
                    <textarea
                      required
                      rows={3}
                      placeholder="Announcement body"
                      value={editingNotice.body || ''}
                      onChange={(e) => setEditingNotice({ ...editingNotice, body: e.target.value })}
                      className="w-full p-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm resize-none"
                    />
                    <div className="grid grid-cols-3 gap-2.5 text-xs">
                      <select
                        value={editingNotice.noticeType || 'center'}
                        onChange={(e) =>
                          setEditingNotice({ ...editingNotice, noticeType: e.target.value as NoticeItem['noticeType'] })
                        }
                        className="h-9 px-2 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14]"
                      >
                        <option value="center">Notice Center</option>
                        <option value="banner">Top Banner</option>
                        <option value="popup">Popup Modal</option>
                      </select>
                      <select
                        value={editingNotice.audience || 'all'}
                        onChange={(e) =>
                          setEditingNotice({ ...editingNotice, audience: e.target.value as NoticeItem['audience'] })
                        }
                        className="h-9 px-2 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14]"
                      >
                        <option value="all">All visitors</option>
                        <option value="active_chat">Active chats</option>
                      </select>
                      <select
                        value={editingNotice.severity || 'info'}
                        onChange={(e) =>
                          setEditingNotice({ ...editingNotice, severity: e.target.value as NoticeItem['severity'] })
                        }
                        className="h-9 px-2 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14]"
                      >
                        <option value="info">Info</option>
                        <option value="warning">Warning</option>
                        <option value="urgent">Urgent</option>
                      </select>
                    </div>
                    <label className="flex items-center gap-2 text-xs">
                      <input
                        type="checkbox"
                        checked={editingNotice.published !== false}
                        onChange={(e) => setEditingNotice({ ...editingNotice, published: e.target.checked })}
                      />
                      Publish immediately
                    </label>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingNotice(null)}
                        className="h-9 px-4 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] text-xs font-medium"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        className="h-9 px-4 rounded-lg bg-[var(--zavora-accent)] text-white text-xs font-medium"
                      >
                        Save notice
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}

          {/* WEBSITE CONTROL */}
          {tab === 'config' && config && (
            <div className="space-y-6">
              <AdminChatProfileCard
                config={config}
                authFetch={authFetch}
                onConfigUpdated={(nextCfg) => setConfig(nextCfg)}
                showToast={showToast}
              />
              <AdminShareSettingsCard
                config={config}
                authFetch={authFetch}
                onConfigUpdated={(nextCfg) => setConfig(nextCfg)}
                showToast={showToast}
              />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveConfigPatch(
                  {
                    ...config,
                    bannedWords: bannedWordsText
                      .split(/\r?\n|,/)
                      .map((w) => w.trim())
                      .filter(Boolean),
                  },
                  'Website configuration updated live.'
                );
              }}
              className="space-y-6"
            >
              <div className="flex items-center justify-between">
                <h1 className="font-display text-xl font-semibold">Website control &amp; rules</h1>
                <button
                  type="submit"
                  className="h-9 px-5 rounded-lg bg-[var(--zavora-accent)] text-white text-xs font-medium"
                >
                  Save &amp; publish live
                </button>
              </div>

              <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div className="sm:col-span-2 font-display font-semibold text-base">Branding &amp; copy</div>
                <div>
                  <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">Site name</label>
                  <input
                    value={config.siteName}
                    onChange={(e) => setConfig({ ...config, siteName: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">Logo icon preset</label>
                  <select
                    value={config.logoPreset}
                    onChange={(e) => setConfig({ ...config, logoPreset: e.target.value as SiteConfig['logoPreset'] })}
                    className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14]"
                  >
                    <option value="aperture">Aperture arcs</option>
                    <option value="bridge">Bridge mark</option>
                    <option value="monogram">Z monogram</option>
                    <option value="custom">Custom URL</option>
                  </select>
                </div>
                {config.logoPreset === 'custom' && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">Custom logo URL</label>
                    <input
                      value={config.logoUrl}
                      onChange={(e) => setConfig({ ...config, logoUrl: e.target.value })}
                      placeholder="https://..."
                      className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14]"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">Default theme</label>
                  <select
                    value={config.defaultTheme}
                    onChange={(e) => {
                      const nextTheme = e.target.value === 'dark' ? 'dark' : 'light';
                      const nextCfg = { ...config, defaultTheme: nextTheme } as SiteConfig;
                      setConfig(nextCfg);
                      try {
                        localStorage.setItem('zavora_theme', nextTheme);
                        localStorage.removeItem('zavora_theme_manual');
                      } catch {
                        // ignore
                      }
                      onPaletteChange?.({ defaultTheme: nextTheme, accentColor: nextCfg.accentColor, accentColorDark: nextCfg.accentColorDark }, true);
                      scheduleColorAutoSave({ defaultTheme: nextTheme, accentColor: nextCfg.accentColor, accentColorDark: nextCfg.accentColorDark });
                    }}
                    className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14]"
                  >
                    <option value="light">Light</option>
                    <option value="dark">Dark</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() => {
                      const nextCfg = { ...config, defaultTheme: 'light' as const, accentColor: '#00F0FF', accentColorDark: '#00E5F5' };
                      setConfig(nextCfg);
                      try {
                        localStorage.setItem('zavora_theme', 'light');
                        localStorage.removeItem('zavora_theme_manual');
                      } catch {
                        // ignore
                      }
                      onPaletteChange?.({ defaultTheme: 'light', accentColor: '#00F0FF', accentColorDark: '#00E5F5' }, true);
                      scheduleColorAutoSave({ defaultTheme: 'light', accentColor: '#00F0FF', accentColorDark: '#00E5F5' });
                    }}
                    className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] text-xs font-medium hover:bg-[#F7F8FA] dark:hover:bg-[#19222C]"
                  >
                    Reset default colors
                  </button>
                </div>
                <div>
                  <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">Accent color (Light)</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={/^#[0-9a-fA-F]{6}$/.test(config.accentColor) ? config.accentColor : '#00F0FF'}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setConfig({ ...config, accentColor: val });
                        onPaletteChange?.({ defaultTheme: config.defaultTheme, accentColor: val, accentColorDark: config.accentColorDark }, true);
                        scheduleColorAutoSave({ defaultTheme: config.defaultTheme, accentColor: val, accentColorDark: config.accentColorDark });
                      }}
                      className="w-12 h-10 px-1 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] shrink-0"
                    />
                    <input
                      value={config.accentColor}
                      onChange={(e) => {
                        const val = e.target.value;
                        setConfig({ ...config, accentColor: val });
                        if (/^#[0-9a-fA-F]{6}$/.test(val.trim())) {
                          const normalized = val.trim().toUpperCase();
                          onPaletteChange?.({ defaultTheme: config.defaultTheme, accentColor: normalized, accentColorDark: config.accentColorDark }, true);
                          scheduleColorAutoSave({ defaultTheme: config.defaultTheme, accentColor: normalized, accentColorDark: config.accentColorDark });
                        }
                      }}
                      placeholder="#00F0FF"
                      className="flex-1 h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] font-mono-data text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">Accent color (Dark)</label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={/^#[0-9a-fA-F]{6}$/.test(config.accentColorDark) ? config.accentColorDark : '#00E5F5'}
                      onChange={(e) => {
                        const val = e.target.value.toUpperCase();
                        setConfig({ ...config, accentColorDark: val });
                        onPaletteChange?.({ defaultTheme: config.defaultTheme, accentColor: config.accentColor, accentColorDark: val }, true);
                        scheduleColorAutoSave({ defaultTheme: config.defaultTheme, accentColor: config.accentColor, accentColorDark: val });
                      }}
                      className="w-12 h-10 px-1 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] shrink-0"
                    />
                    <input
                      value={config.accentColorDark}
                      onChange={(e) => {
                        const val = e.target.value;
                        setConfig({ ...config, accentColorDark: val });
                        if (/^#[0-9a-fA-F]{6}$/.test(val.trim())) {
                          const normalized = val.trim().toUpperCase();
                          onPaletteChange?.({ defaultTheme: config.defaultTheme, accentColor: config.accentColor, accentColorDark: normalized }, true);
                          scheduleColorAutoSave({ defaultTheme: config.defaultTheme, accentColor: config.accentColor, accentColorDark: normalized });
                        }
                      }}
                      placeholder="#00E5F5"
                      className="flex-1 h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] font-mono-data text-xs"
                    />
                  </div>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">Hero headline</label>
                  <input
                    value={config.heroHeadline}
                    onChange={(e) => setConfig({ ...config, heroHeadline: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">Hero subtitle</label>
                  <textarea
                    rows={2}
                    value={config.heroSubheadline}
                    onChange={(e) => setConfig({ ...config, heroSubheadline: e.target.value })}
                    className="w-full p-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] resize-none"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">Maintenance message</label>
                  <input
                    value={config.maintenanceMessage}
                    onChange={(e) => setConfig({ ...config, maintenanceMessage: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14]"
                  />
                </div>
              </div>

              <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div className="sm:col-span-2 font-display font-semibold text-base">Matching &amp; safety filters</div>
                <div>
                  <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">Default region name</label>
                  <input
                    value={config.defaultRegionName}
                    onChange={(e) => setConfig({ ...config, defaultRegionName: e.target.value })}
                    className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">
                    Messages per minute (0 = unlimited)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={10000}
                    value={config.rateLimitPerMinute}
                    onChange={(e) => setConfig({ ...config, rateLimitPerMinute: Number(e.target.value) })}
                    className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] font-mono-data"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">
                    Max message length (0 = unlimited)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={100000}
                    value={config.maxMessageLength}
                    onChange={(e) => setConfig({ ...config, maxMessageLength: Number(e.target.value) })}
                    className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] font-mono-data"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">
                    Auto-ban violation threshold
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={20}
                    value={config.autoBanWarningThreshold}
                    onChange={(e) =>
                      setConfig({ ...config, autoBanWarningThreshold: Math.max(1, Number(e.target.value) || 1) })
                    }
                    className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] font-mono-data"
                  />
                </div>
                <div className="sm:col-span-2 grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
                  {(
                    [
                      ['allowRegionMatching', 'Region matching'],
                      ['allowGenderFilter', 'Voluntary gender filter'],
                      ['requireAgeConfirm', '18+ confirmation'],
                      ['autoFilterLinks', 'Block external links'],
                      ['autoFilterPhones', 'Block phone numbers'],
                      ['autoFilterEmails', 'Block email addresses'],
                      ['autoFilterHandles', 'Block social handles'],
                      ['autoBanEnabled', 'Auto-ban bad devices'],
                      ['autoBanPermanent', 'Permanent auto-ban'],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(config[key])}
                        onChange={(e) => setConfig({ ...config, [key]: e.target.checked })}
                        className="w-4 h-4 accent-[var(--zavora-accent)]"
                      />
                      {label}
                    </label>
                  ))}
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-[#556070] dark:text-[#8FA0B2] mb-1">
                    Blocked words / phrases (one per line)
                  </label>
                  <textarea
                    rows={5}
                    value={bannedWordsText}
                    onChange={(e) => setBannedWordsText(e.target.value)}
                    className="w-full p-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] font-mono-data text-xs resize-y"
                  />
                </div>
              </div>
            </form>
            </div>
          )}

          {/* SECURITY & AUDIT */}
          {tab === 'security' && (
            <div className="space-y-6">
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-5 space-y-4">
                  <h2 className="font-display text-base font-semibold">Two-factor authentication (TOTP)</h2>
                  <p className="text-xs text-[#556070] dark:text-[#8FA0B2]">
                    Status: <strong className="text-[#0E131A] dark:text-[#F1F5F8]">{totpEnabled ? 'Enabled' : 'Disabled'}</strong>
                  </p>
                  {!totpEnabled && !totpSetup && (
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await authFetch('/api/admin/totp/setup', { method: 'POST' });
                        if (res.ok) setTotpSetup(await res.json());
                      }}
                      className="h-9 px-4 rounded-lg bg-[var(--zavora-accent)] text-white text-xs font-medium"
                    >
                      Set up authenticator app
                    </button>
                  )}
                  {totpSetup && (
                    <div className="space-y-3 text-xs">
                      <p className="text-[#556070] dark:text-[#8FA0B2]">Add this manual key to your authenticator app:</p>
                      <code className="block p-2.5 rounded-lg bg-[#F7F8FA] dark:bg-[#0B0F14] font-mono-data break-all">
                        {totpSetup.secret}
                      </code>
                      <div className="flex gap-2">
                        <input
                          value={totpVerifyCode}
                          onChange={(e) => setTotpVerifyCode(e.target.value)}
                          placeholder="6-digit code"
                          className="h-9 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] font-mono-data"
                        />
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await authFetch('/api/admin/totp/enable', {
                              method: 'POST',
                              body: JSON.stringify({ secret: totpSetup.secret, code: totpVerifyCode }),
                            });
                            const data = await res.json();
                            if (!res.ok) {
                              showToast('err', data.error || 'Verification failed.');
                              return;
                            }
                            setTotpEnabled(true);
                            setTotpSetup(null);
                            setRecoveryCodes(data.recoveryCodes || []);
                            showToast('ok', '2FA enabled.');
                          }}
                          className="h-9 px-4 rounded-lg bg-[var(--zavora-accent)] text-white font-medium"
                        >
                          Enable
                        </button>
                      </div>
                    </div>
                  )}
                  {recoveryCodes.length > 0 && (
                    <div className="p-3 rounded-lg bg-[#F7F8FA] dark:bg-[#0B0F14] text-xs space-y-1">
                      <p className="font-medium">Save these one-time recovery codes:</p>
                      <div className="grid grid-cols-2 gap-1 font-mono-data">
                        {recoveryCodes.map((c) => (
                          <span key={c}>{c}</span>
                        ))}
                      </div>
                    </div>
                  )}
                  {totpEnabled && (
                    <div className="flex gap-2">
                      <input
                        type="password"
                        value={disableTotpPass}
                        onChange={(e) => setDisableTotpPass(e.target.value)}
                        placeholder="Confirm password to disable"
                        className="h-9 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-xs"
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await authFetch('/api/admin/totp/disable', {
                            method: 'POST',
                            body: JSON.stringify({ password: disableTotpPass }),
                          });
                          if (!res.ok) {
                            showToast('err', 'Password mismatch.');
                            return;
                          }
                          setTotpEnabled(false);
                          setDisableTotpPass('');
                          showToast('ok', '2FA disabled.');
                        }}
                        className="h-9 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] text-xs"
                      >
                        Disable
                      </button>
                    </div>
                  )}
                </div>

                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const res = await authFetch('/api/admin/password', {
                      method: 'POST',
                      body: JSON.stringify({ currentPassword: curPass, newPassword: newPass }),
                    });
                    const data = await res.json();
                    if (!res.ok) {
                      showToast('err', data.error || 'Could not update password.');
                      return;
                    }
                    setCurPass('');
                    setNewPass('');
                    showToast('ok', 'Password updated.');
                  }}
                  className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl p-5 space-y-3"
                >
                  <h2 className="font-display text-base font-semibold">Change password</h2>
                  <input
                    type="password"
                    required
                    placeholder="Current password"
                    value={curPass}
                    onChange={(e) => setCurPass(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm"
                  />
                  <input
                    type="password"
                    required
                    minLength={10}
                    placeholder="New password (10+ chars)"
                    value={newPass}
                    onChange={(e) => setNewPass(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F7F8FA] dark:bg-[#0B0F14] text-sm"
                  />
                  <button
                    type="submit"
                    className="h-9 px-4 rounded-lg bg-[var(--zavora-accent)] text-white text-xs font-medium"
                  >
                    Update password
                  </button>
                </form>
              </div>

              <div className="bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] rounded-xl overflow-hidden">
                <div className="p-4 border-b border-[#E2E6EC] dark:border-[#232E3B] flex items-center gap-2">
                  <ScrollText className="w-4 h-4 text-[#556070]" />
                  <h2 className="font-display text-base font-semibold">Administrator audit log</h2>
                </div>
                <div className="overflow-x-auto max-h-96">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F7F8FA] dark:bg-[#0B0F14] text-[#556070] dark:text-[#8FA0B2] border-b border-[#E2E6EC] dark:border-[#232E3B]">
                      <tr>
                        <th className="py-2 px-4 font-medium">Time</th>
                        <th className="py-2 px-3 font-medium">Admin</th>
                        <th className="py-2 px-3 font-medium">Action</th>
                        <th className="py-2 px-3 font-medium">Target</th>
                        <th className="py-2 px-4 font-medium">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E6EC] dark:divide-[#232E3B]">
                      {auditLogs.map((l) => (
                        <tr key={l.id}>
                          <td className="py-2 px-4 font-mono-data whitespace-nowrap text-[#556070] dark:text-[#8FA0B2]">
                            {new Date(l.createdAt).toLocaleString()}
                          </td>
                          <td className="py-2 px-3 font-medium">{l.adminUsername}</td>
                          <td className="py-2 px-3 font-mono-data">{l.action}</td>
                          <td className="py-2 px-3 font-mono-data">{l.targetId}</td>
                          <td className="py-2 px-4 text-[#556070] dark:text-[#8FA0B2]">{l.metadata}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
