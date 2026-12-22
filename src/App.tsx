import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ShieldBan, X } from 'lucide-react';
import { useZavoraSocket } from './lib/useZavoraSocket.js';
import type { PublicBootstrap } from '../shared/types.js';
import {
  applyPaletteToDocument,
  loadCachedPalette,
  markDefaultThemeSeen,
  normalizeHex,
  saveCachedPalette,
  type ThemePalette,
} from './lib/theme.js';
import { apiUrl, parseJsonSafe } from './lib/api.js';
import { BrandMark } from './components/BrandMark.js';
import { HomeView } from './components/HomeView.js';
import { BeforeStartView } from './components/BeforeStartView.js';
import { ChatView } from './components/ChatView.js';
import { PublicPages } from './components/PublicPages.js';
import { AdminApp } from './components/AdminApp.js';
import { loadCachedAiAvatar, saveCachedAiAvatar } from './components/HelpCenterAiChat.js';
import { TopTickerBar } from './components/TopTickerBar.js';
import { ShutdownOverlay } from './components/ShutdownOverlay.js';
import { ShareModal } from './components/ShareModal.js';

const PRIVATE_ADMIN_PATH = '/zavora-ops';

function isManualThemeSet(): boolean {
  try {
    return localStorage.getItem('zavora_theme_manual') === '1';
  } catch {
    return false;
  }
}

export default function App() {
  const [route, setRoute] = useState(() => window.location.pathname + window.location.search);
  const [palette, setPalette] = useState<ThemePalette>(() => loadCachedPalette());
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = localStorage.getItem('zavora_theme');
      if (isManualThemeSet() && (saved === 'dark' || saved === 'light')) return saved;
      const cached = loadCachedPalette();
      if (cached.defaultTheme === 'dark' || cached.defaultTheme === 'light') return cached.defaultTheme;
      if (saved === 'dark' || saved === 'light') return saved;
    } catch {
      // ignore
    }
    return 'light';
  });
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('zavora_sound') !== 'off';
    } catch {
      return true;
    }
  });
  const [dismissedPopupIds, setDismissedPopupIds] = useState<string[]>([]);

  const isAdminRoute = route.split('?')[0] === PRIVATE_ADMIN_PATH;

  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname + window.location.search);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Always keep root document dark class and full accent palette variables in sync
  useEffect(() => {
    applyPaletteToDocument(palette, theme);
  }, [palette, theme]);

  const syncPalette = useCallback((next: Partial<ThemePalette>, persist = true) => {
    setPalette((prev) => {
      const merged: ThemePalette = {
        defaultTheme: next.defaultTheme === 'dark' || next.defaultTheme === 'light' ? next.defaultTheme : prev.defaultTheme,
        accentColor: normalizeHex(next.accentColor, prev.accentColor),
        accentColorDark: normalizeHex(next.accentColorDark, prev.accentColorDark),
      };
      if (persist) saveCachedPalette(merged);
      return merged;
    });
    if (next.defaultTheme === 'dark' || next.defaultTheme === 'light') {
      const defaultChanged = persist ? markDefaultThemeSeen(next.defaultTheme) : false;
      if (defaultChanged || !isManualThemeSet()) {
        setTheme(next.defaultTheme);
      }
    }
  }, []);

  // Always pull the latest saved DB colors (no-store) on boot, tab resume, and Chrome bfcache restore
  useEffect(() => {
    let active = true;
    const refreshTheme = () => {
      fetch(apiUrl('/api/public/theme'), { cache: 'no-store' })
        .then((res) =>
          res.ok
            ? parseJsonSafe<Partial<ThemePalette>>(res)
            : Promise.resolve({ data: null, isHtmlFallback: false })
        )
        .then(({ data }) => {
          if (!active || !data) return;
          syncPalette(data, true);
        })
        .catch(() => {
          // ignore network error; cached or server-injected palette remains active
        });
    };

    refreshTheme();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') refreshTheme();
    };
    const onPageShow = () => {
      refreshTheme();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', onPageShow);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [syncPalette]);

  const navigate = (next: string) => {
    if (next === route) return;
    window.history.pushState({}, '', next);
    setRoute(next);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const toggleTheme = () => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem('zavora_theme', next);
        localStorage.setItem('zavora_theme_manual', '1');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const toggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('zavora_sound', next ? 'on' : 'off');
      } catch {
        // ignore
      }
      return next;
    });
  };

  if (isAdminRoute) {
    return (
      <AdminApp
        theme={theme}
        onToggleTheme={toggleTheme}
        onBackToSite={() => navigate('/')}
        onPaletteChange={(next, persist = true) => {
          syncPalette(next, persist);
          if (!persist && (next.defaultTheme === 'dark' || next.defaultTheme === 'light')) {
            applyPaletteToDocument(
              {
                defaultTheme: next.defaultTheme,
                accentColor: normalizeHex(next.accentColor, palette.accentColor),
                accentColorDark: normalizeHex(next.accentColorDark, palette.accentColorDark),
              },
              theme
            );
          }
        }}
      />
    );
  }

  return (
    <PublicAppShell
      route={route}
      navigate={navigate}
      theme={theme}
      palette={palette}
      syncPalette={syncPalette}
      toggleTheme={toggleTheme}
      soundEnabled={soundEnabled}
      toggleSound={toggleSound}
      dismissedPopupIds={dismissedPopupIds}
      setDismissedPopupIds={setDismissedPopupIds}
    />
  );
}

interface PublicAppShellProps {
  route: string;
  navigate: (next: string) => void;
  theme: 'light' | 'dark';
  palette: ThemePalette;
  syncPalette: (next: Partial<ThemePalette>, persist?: boolean) => void;
  toggleTheme: () => void;
  soundEnabled: boolean;
  toggleSound: () => void;
  dismissedPopupIds: string[];
  setDismissedPopupIds: React.Dispatch<React.SetStateAction<string[]>>;
}

function PublicAppShell({
  route,
  navigate,
  theme,
  palette,
  syncPalette,
  toggleTheme,
  soundEnabled,
  toggleSound,
  dismissedPopupIds,
  setDismissedPopupIds,
}: PublicAppShellProps) {
  const socket = useZavoraSocket(soundEnabled);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareReminderMode, setShareReminderMode] = useState(false);
  const fallbackConfig: PublicBootstrap['config'] = {
    siteEnabled: true,
    chatEnabled: true,
    matchmakingEnabled: true,
    maintenanceMode: false,
    maintenanceMessage: '',
    siteName: 'ZAVORA',
    logoPreset: 'aperture',
    logoUrl: '',
    defaultTheme: palette.defaultTheme,
    accentColor: palette.accentColor,
    accentColorDark: palette.accentColorDark,
    heroHeadline: 'Talk to one random stranger.',
    heroSubheadline: 'Text only. No signup.',
    announcementBanner: '',
    officialWarning: '',
    allowRegionMatching: true,
    allowGenderFilter: true,
    defaultRegionCode: 'BD',
    defaultRegionName: 'Bangladesh',
    maxMessageLength: 0,
    requireAgeConfirm: true,
    reportRetentionDays: 90,
    subscriptionEnabled: false,
    dailyFreeMessageLimit: 20,
    subscriptionAutoUnlock: true,
    bkashNumber: '',
    bkashInstructions: '',
    subscriptionPlans: [],
    aiHelpEnabled: true,
    aiAssistantName: 'ZAVORA Assistant',
    aiAssistantAvatar: loadCachedAiAvatar(),
    aiAssistantGreeting:
      'Hello! I am your Help Center assistant. Ask me anything about chatting, safety, or subscriptions — and if you need admin action, I can forward your request for admin approval.',
    gamesEnabled: true,
    gamesPremiumOnly: false,
    icebreakersEnabled: true,
    icebreakersPremiumOnly: false,
    pollsEnabled: true,
    pollsPremiumOnly: false,
    chatGames: [],
    serverShutdown: false,
    serverShutdownTitle: 'Server is temporarily shut down',
    serverShutdownMessage:
      'We are updating the website right now. Please check back shortly — access will reopen soon.',
    tickerEnabled: false,
    tickerText: '',
    tickerSpeed: 'normal',
    voiceWarningEnabled: true,
    adminAutoRecognize: true,
    playableGamesEnabled: true,
    playableGamesPremiumOnly: false,
    shareEnabled: true,
    shareLinkUrl: '',
    sharePreviewTitle: '',
    sharePreviewDescription: '',
    sharePreviewImage: '',
    shareVoiceText: '',
    shareReminderEnabled: true,
    shareReminderThreshold: 8,
  };
  const config = socket.bootstrap?.config || fallbackConfig;

  const recordShareActivity = (weight = 1) => {
    if (config.shareEnabled === false || config.shareReminderEnabled === false) return;
    try {
      const alreadyShared = localStorage.getItem('zavora_shared') === '1';
      if (alreadyShared) return;
      const prev = Number(localStorage.getItem('zavora_msgs_sent_total') || 0);
      const next = prev + weight;
      localStorage.setItem('zavora_msgs_sent_total', String(next));
      const threshold = Math.max(2, Number(config.shareReminderThreshold || 8));
      const rem1 = localStorage.getItem('zavora_share_rem1') === '1';
      const rem2 = localStorage.getItem('zavora_share_rem2') === '1';
      if (next >= threshold && !rem1) {
        localStorage.setItem('zavora_share_rem1', '1');
        window.setTimeout(() => {
          setShareReminderMode(true);
          setShareOpen(true);
        }, 650);
      } else if (next >= threshold + 12 && !rem2) {
        localStorage.setItem('zavora_share_rem2', '1');
        window.setTimeout(() => {
          setShareReminderMode(true);
          setShareOpen(true);
        }, 650);
      }
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    if (!socket.bootstrap?.config) return;
    const liveCfg = socket.bootstrap.config;
    syncPalette(
      {
        defaultTheme: liveCfg.defaultTheme,
        accentColor: liveCfg.accentColor,
        accentColorDark: liveCfg.accentColorDark,
      },
      true
    );
    if (typeof liveCfg.aiAssistantAvatar === 'string') {
      saveCachedAiAvatar(liveCfg.aiAssistantAvatar);
    }
    document.title = `${liveCfg.siteName} — Talk to one random stranger`;
  }, [
    socket.bootstrap?.config?.accentColor,
    socket.bootstrap?.config?.accentColorDark,
    socket.bootstrap?.config?.defaultTheme,
    socket.bootstrap?.config?.aiAssistantAvatar,
    socket.bootstrap?.config?.siteName,
    syncPalette,
  ]);

  const pathOnly = route.split('?')[0];
  const isAppealRoute = pathOnly === '/rules' && route.includes('appeal=');
  const prevPathRef = useRef(pathOnly);

  useEffect(() => {
    const prevPath = prevPathRef.current;
    prevPathRef.current = pathOnly;
    if (prevPath === '/chat' && pathOnly !== '/chat') {
      if (socket.phase === 'connected') {
        socket.endChat();
      } else if (socket.phase === 'searching') {
        socket.cancelSearch();
      }
    }
  }, [pathOnly, socket.phase, socket.endChat, socket.cancelSearch]);

  // Hard Server Shutdown Lockout (Admin bypasses automatically; /zavora-ops always stays reachable)
  if (config.serverShutdown && !socket.isAdmin) {
    return (
      <ShutdownOverlay
        siteName={config.siteName}
        logoPreset={config.logoPreset}
        logoUrl={config.logoUrl}
        title={config.serverShutdownTitle}
        message={config.serverShutdownMessage}
        onRetry={() => window.location.reload()}
      />
    );
  }

  // Maintenance / Website Disabled Mode
  if ((config.maintenanceMode || !config.siteEnabled) && !socket.isAdmin) {
    return (
      <div className="min-h-[100dvh] zavora-dot-bg flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-3xl p-8 text-center shadow-sm">
          <div className="flex justify-center mb-4">
            <BrandMark preset={config.logoPreset} logoUrl={config.logoUrl} size={40} />
          </div>
          <h1 className="font-display text-2xl font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
            {config.siteName} is temporarily unavailable
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[#53646B] dark:text-[#8B9FA9]">
            {config.maintenanceMessage}
          </p>
        </div>
      </div>
    );
  }

  // Full-website device ban lockout
  if (socket.ban && !isAppealRoute) {
    const isPerm = socket.ban.banType === 'permanent';
    return (
      <div className="min-h-[100dvh] zavora-dot-bg flex items-center justify-center p-5">
        <div className="max-w-md w-full bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-3xl p-7 sm:p-8 text-center shadow-sm">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-[#FEF2F2] dark:bg-[#2C1618] border border-[#F5C2C0] dark:border-[#5D292C] flex items-center justify-center mb-4">
            <ShieldBan className="w-6 h-6 text-[#C4322B] dark:text-[#F0716A]" />
          </div>
          <h1 className="font-display text-2xl font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
            Access restricted
          </h1>
          <p className="mt-2.5 text-sm leading-relaxed text-[#53646B] dark:text-[#8B9FA9]">
            {isPerm
              ? `This device has been permanently banned from ${config.siteName} for violating community safety rules.`
              : `This device is temporarily restricted from ${config.siteName} until ${socket.ban.expiresAt ? new Date(socket.ban.expiresAt).toLocaleString() : 'review completes'}.`}
          </p>
          <div className="mt-5 p-4 rounded-2xl bg-[#F3F6F6] dark:bg-[#0D1419] border border-[#DEE5E7] dark:border-[#22303B] text-left space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#53646B] dark:text-[#8B9FA9]">Ban ID</span>
              <span className="font-mono-data font-medium text-[#0D1B21] dark:text-[#EDF3F5]">
                {socket.ban.banId}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#53646B] dark:text-[#8B9FA9]">Type</span>
              <span className="font-medium text-[#C4322B] dark:text-[#F0716A]">
                {isPerm ? 'Permanent device ban' : 'Temporary restriction'}
              </span>
            </div>
            <div className="pt-1 border-t border-[#DEE5E7] dark:border-[#22303B]">
              <p className="text-[#53646B] dark:text-[#8B9FA9]">Reason</p>
              <p className="mt-0.5 text-[#0D1B21] dark:text-[#EDF3F5] leading-relaxed">
                {socket.ban.reason}
              </p>
            </div>
          </div>
          <div className="mt-6 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => navigate(`/rules?appeal=${encodeURIComponent(socket.ban!.banId)}`)}
              className="h-10 px-5 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] text-white text-sm font-medium transition-colors"
            >
              Submit ban appeal
            </button>
          </div>
        </div>
      </div>
    );
  }

  const popupNotice = socket.notices.find(
    (n) => n.noticeType === 'popup' && n.audience === 'all' && !dismissedPopupIds.includes(n.id)
  );

  // Full-screen Home Card
  if (pathOnly === '/') {
    return (
      <>
        <TopTickerBar
          enabled={config.tickerEnabled}
          text={config.tickerText}
          speed={config.tickerSpeed}
        />
        <HomeView
          config={config}
          onlineCount={socket.onlineCount}
          notices={socket.notices}
          preferences={socket.preferences}
          setPreferences={socket.setPreferences}
          onGoBeforeStart={() => navigate('/start')}
          onNavigate={navigate}
          onOpenShare={
            config.shareEnabled === false
              ? undefined
              : () => {
                  setShareReminderMode(false);
                  setShareOpen(true);
                }
          }
          theme={theme}
          onToggleTheme={toggleTheme}
          adminPath={PRIVATE_ADMIN_PATH}
          subscription={socket.subscription}
          onSubscribe={socket.submitSubscription}
        />
        <ShareModal
          open={shareOpen}
          reminderMode={shareReminderMode}
          config={config}
          onClose={() => {
            setShareOpen(false);
            setShareReminderMode(false);
          }}
        />
        {popupNotice && (
          <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
            <div className="max-w-md w-full bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-3xl p-6 shadow-xl">
              <div className="flex items-start justify-between gap-4">
                <h3 className="font-display text-lg font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
                  {popupNotice.title}
                </h3>
                <button
                  type="button"
                  onClick={() => setDismissedPopupIds((prev) => [...prev, popupNotice.id])}
                  aria-label="Dismiss announcement"
                >
                  <X className="w-4 h-4 text-[#53646B]" />
                </button>
              </div>
              <p className="mt-2.5 text-sm leading-relaxed text-[#53646B] dark:text-[#8B9FA9]">
                {popupNotice.body}
              </p>
              <div className="mt-5 flex justify-end">
                <button
                  type="button"
                  onClick={() => setDismissedPopupIds((prev) => [...prev, popupNotice.id])}
                  className="h-9 px-5 rounded-full bg-[var(--zavora-accent)] text-white text-xs font-semibold"
                >
                  Got it
                </button>
              </div>
            </div>
          </div>
        )}
      </>
    );
  }

  // Before You Start Rules & Preferences Screen
  if (pathOnly === '/start') {
    return (
      <>
        <TopTickerBar
          enabled={config.tickerEnabled}
          text={config.tickerText}
          speed={config.tickerSpeed}
        />
        <BeforeStartView
          config={config}
          preferences={socket.preferences}
          setPreferences={socket.setPreferences}
          onBack={() => navigate('/')}
          onStartChat={(prefs) => {
            socket.startMatching(prefs);
            navigate('/chat');
          }}
          onNavigate={navigate}
        />
      </>
    );
  }

  // Full-Viewport Chat Screen
  if (pathOnly === '/chat') {
    return (
      <div className="h-[100dvh] flex flex-col overflow-hidden">
        <TopTickerBar
          enabled={config.tickerEnabled}
          text={config.tickerText}
          speed={config.tickerSpeed}
        />
        <div className="flex-1 min-h-0">
          <ChatView
        config={config}
        wsConnected={socket.wsConnected}
        onlineCount={socket.onlineCount}
        waitingCount={socket.waitingCount}
        phase={socket.phase}
        partner={socket.partner}
        partnerTyping={socket.partnerTyping}
        partnerReconnecting={socket.partnerReconnecting}
        messages={socket.messages}
        statusNotice={socket.statusNotice}
        waitingSeconds={socket.waitingSeconds}
        chatWarning={socket.chatWarning}
        onDismissWarning={socket.dismissWarning}
        activeGame={socket.activeGame}
        activeUploadedGame={socket.activeUploadedGame}
        onSendIcebreaker={socket.sendIcebreaker}
        onInviteGame={(gameId) => {
          socket.inviteGame(gameId);
          recordShareActivity(Math.max(2, Math.ceil(Number(config.shareReminderThreshold || 8) / 2)));
        }}
        onAcceptGame={socket.acceptGame}
        onDeclineGame={socket.declineGame}
        onCloseGame={socket.closeGame}
        onMoveGame={socket.moveGame}
        onRematchGame={socket.rematchGame}
        onJoinUploadedGame={(uploadedGameId) => {
          socket.joinUploadedGame(uploadedGameId);
          recordShareActivity(Math.max(2, Math.ceil(Number(config.shareReminderThreshold || 8) / 2)));
        }}
        onLeaveUploadedGame={socket.leaveUploadedGame}
        ban={socket.ban}
        preferences={socket.preferences}
        notices={socket.notices}
        soundEnabled={soundEnabled}
        onToggleSound={toggleSound}
        theme={theme}
        onToggleTheme={toggleTheme}
        onStartMatching={() => socket.startMatching()}
        onCancelSearch={socket.cancelSearch}
        onNextStranger={socket.nextStranger}
        onEndChat={socket.endChat}
        onSendMessage={(body, replyTo) => {
          socket.sendMessage(body, replyTo);
          recordShareActivity(1);
        }}
        onSendTyping={socket.sendTyping}
        onToggleReaction={socket.toggleReaction}
        onClearView={socket.clearConversationView}
        onBlockStranger={socket.blockStranger}
        onReportStranger={socket.reportStranger}
        onNavigate={navigate}
        onOpenShare={
          config.shareEnabled === false
            ? undefined
            : () => {
                setShareReminderMode(false);
                setShareOpen(true);
              }
        }
        subscription={socket.subscription}
        limitPromptTick={socket.limitPromptTick}
        onSubscribe={socket.submitSubscription}
          />
        </div>
        <ShareModal
          open={shareOpen}
          reminderMode={shareReminderMode}
          config={config}
          onClose={() => {
            setShareOpen(false);
            setShareReminderMode(false);
          }}
        />
      </div>
    );
  }

  // Secondary Info Pages (/about, /help, /feedback, /notices, /updates, /rules, /terms, /privacy)
  return (
    <div className="min-h-[100dvh] zavora-dot-bg flex flex-col">
      <TopTickerBar
        enabled={config.tickerEnabled}
        text={config.tickerText}
        speed={config.tickerSpeed}
      />
      <header className="sticky top-0 z-30 h-14 px-4 bg-[#F3F6F6]/90 dark:bg-[#0A0F13]/90 backdrop-blur-sm border-b border-[#DEE5E7] dark:border-[#22303B]">
        <div className="max-w-4xl mx-auto h-full flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="flex items-center gap-2 text-sm font-medium text-[#0D1B21] dark:text-[#EDF3F5] whitespace-nowrap"
          >
            <ChevronLeft className="w-4 h-4" />
            <BrandMark preset={config.logoPreset} logoUrl={config.logoUrl} size={22} />
            <span className="font-display font-semibold">{config.siteName}</span>
          </button>

          <button
            type="button"
            onClick={() => navigate('/start')}
            className="h-9 px-4 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] text-white text-xs font-semibold whitespace-nowrap"
          >
            Start chatting
          </button>
        </div>
      </header>

      <main className="flex-1">
        <div className="max-w-4xl mx-auto px-3 sm:px-6 py-6">
          <div className="bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-3xl shadow-sm overflow-hidden">
            <PublicPages
              route={route}
              config={config}
              notices={socket.notices}
              onNavigate={navigate}
            />
          </div>
        </div>
      </main>

      <footer className="py-6 px-4 text-center">
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-xs text-[#53646B] dark:text-[#8B9FA9]">
          <button type="button" onClick={() => navigate('/about')} className="hover:underline">About</button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => navigate('/help')} className="hover:underline">Help</button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => navigate('/feedback')} className="hover:underline">Feedback</button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => navigate('/notices')} className="hover:underline">Updates</button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => navigate('/rules')} className="hover:underline">Rules</button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => navigate('/terms')} className="hover:underline">Terms</button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => navigate('/privacy')} className="hover:underline">Privacy</button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => navigate(PRIVATE_ADMIN_PATH)}
            className="cursor-default text-[#53646B] dark:text-[#8B9FA9] focus:outline-none"
          >
            18+
          </button>
        </div>
      </footer>
    </div>
  );
}
