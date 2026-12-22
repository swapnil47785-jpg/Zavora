import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type {
  ActiveGameState,
  ActiveUploadedGameState,
  ChatGameItem,
  ChatLanguage,
  MatchPreferences,
  PartnerMeta,
  UploadedGameKind,
} from '../shared/types.js';
import { db } from './db.js';
import { synthesizeCuteFemaleVoice } from './ai.js';
import { filterOutgoingMessage } from './moderation.js';
import { checkRateLimit, extractCountry, hashIdentifier, parseCookieValue } from './security.js';

const ICEBREAKERS: string[] = [
  'What is one song that always puts you in a good mood?',
  'Tea, coffee, or something iced right now?',
  'What is the funniest thing that happened to you this week?',
  'If you had a free plane ticket anywhere tomorrow, where would you fly?',
  'Night owl or early bird?',
  'What movie or show do you recommend to everyone?',
  'What is a tiny habit that made your life better?',
  'Cats, dogs, or neither?',
  'What is your all-time favorite midnight snack?',
  'Beach sunrise or mountain sunset?',
  'One skill you wish you could learn instantly?',
  'What is a book, game, or video you could never get bored of?',
  'If today had a theme song, what kind of music would it be?',
  'What is the best piece of random advice you ever got?',
  'Sweet food or spicy food — pick only one!',
];

const TTT_LINES: number[][] = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

interface ServerGameState {
  id: string;
  gameId: string;
  title: string;
  emoji: string;
  type: ChatGameItem['type'];
  status: 'pending' | 'active' | 'finished';
  initiatorRole: 'A' | 'B';
  starterRole: 'A' | 'B';
  turn: 'A' | 'B' | null;
  round: number;
  scoresA: number;
  scoresB: number;
  draws: number;
  board?: (null | 'A' | 'B')[];
  winLine?: number[] | null;
  pickA?: string | null;
  pickB?: string | null;
  luckyNumber?: number | null;
  promptPool?: string[];
  usedPromptIndices?: Set<number>;
  promptText?: string;
  optionA?: string;
  optionB?: string;
  winnerRole?: 'A' | 'B' | 'draw' | null;
  resultTextA?: string;
  resultTextB?: string;
}

interface BufferedMessage {
  id: string;
  senderSessionId: string;
  body: string;
  createdAt: number;
  replyTo?: { id: string; snippet: string; senderSessionId: string } | null;
}

interface ServerUploadedGameState {
  id: string;
  title: string;
  emoji: string;
  description: string;
  kind: UploadedGameKind;
  fileUrl: string;
  fileSizeBytes: number;
  premiumOnly: boolean;
  startedBySessionId: string;
}

interface ActiveConversation {
  id: string;
  sessionA: string;
  sessionB: string;
  scope: string;
  language: string;
  startedAt: number;
  messages: BufferedMessage[];
  lastReportedBy: Set<string>;
  activeGame: ServerGameState | null;
  activeUploadedGame: ServerUploadedGameState | null;
}

interface ClientSocketState {
  sessionId: string;
  visitorHash: string;
  deviceHash: string;
  ipHash: string;
  countryCode: string;
  countryName: string;
  ws: WebSocket;
  isAlive: boolean;
  lastSeen: number;
  conversationId: string | null;
  queuePrefs: MatchPreferences | null;
  queuedAt: number | null;
  blockedSessions: Set<string>;
  lastPartnerSessionId: string | null;
  recentPartners: Map<string, number>;
  disconnectTimer: NodeJS.Timeout | null;
  connected: boolean;
}

interface PassiveSocketState {
  id: string;
  sessionId: string;
  visitorHash: string;
  deviceHash: string;
  ipHash: string;
  ws: WebSocket;
  isAlive: boolean;
}

export class RealtimeEngine {
  private wss: WebSocketServer;
  private clients = new Map<string, ClientSocketState>();
  private passiveClients = new Map<string, PassiveSocketState>();
  private conversations = new Map<string, ActiveConversation>();
  private queue: string[] = [];
  private heartbeatTimer: NodeJS.Timeout;
  private matchSweepTimer: NodeJS.Timeout;

  constructor(httpServer: HttpServer) {
    this.wss = new WebSocketServer({ server: httpServer, path: '/ws' });
    this.wss.on('connection', (ws, req) => this.handleConnection(ws, req));

    // Heartbeat sweep every 25s
    this.heartbeatTimer = setInterval(() => {
      for (const [sid, client] of this.clients.entries()) {
        if (!client.connected) continue;
        if (!client.isAlive) {
          try {
            client.ws.terminate();
          } catch {
            // ignore
          }
          this.handleSocketClose(sid);
          continue;
        }
        client.isAlive = false;
        try {
          client.ws.ping();
        } catch {
          // ignore
        }
      }
      for (const [pid, pc] of this.passiveClients.entries()) {
        if (!pc.isAlive || pc.ws.readyState !== WebSocket.OPEN) {
          try {
            pc.ws.terminate();
          } catch {
            // ignore
          }
          this.handlePassiveClose(pid);
          continue;
        }
        pc.isAlive = false;
        try {
          pc.ws.ping();
        } catch {
          // ignore
        }
      }
    }, 25_000);
    this.heartbeatTimer.unref();

    // Sweep queue periodically so fallback-to-any matching triggers cleanly
    this.matchSweepTimer = setInterval(() => {
      this.tryMatchAll();
    }, 2_000);
    this.matchSweepTimer.unref();
  }

  private collectOnlineDeviceKeys(extraDeviceHash?: string): Set<string> {
    const uniqueDevices = new Set<string>();
    for (const c of this.clients.values()) {
      if (c.connected && c.ws.readyState === WebSocket.OPEN) {
        uniqueDevices.add(c.deviceHash || c.visitorHash || c.sessionId);
      }
    }
    for (const p of this.passiveClients.values()) {
      if (p.ws.readyState === WebSocket.OPEN) {
        uniqueDevices.add(p.deviceHash || p.visitorHash || p.sessionId);
      }
    }
    if (extraDeviceHash) uniqueDevices.add(extraDeviceHash);
    return uniqueDevices;
  }

  public getLiveCounts() {
    const uniqueDevices = this.collectOnlineDeviceKeys();
    return {
      onlineCount: uniqueDevices.size,
      activeConversations: this.conversations.size,
      waitingCount: this.queue.length,
    };
  }

  public getLiveCountsIncludingDevice(deviceHash: string) {
    const uniqueDevices = this.collectOnlineDeviceKeys(deviceHash);
    return {
      onlineCount: uniqueDevices.size,
      activeConversations: this.conversations.size,
      waitingCount: this.queue.length,
    };
  }

  public getOtherOnlineCount(excludeDeviceHash: string): number {
    const uniqueDevices = this.collectOnlineDeviceKeys();
    if (excludeDeviceHash) uniqueDevices.delete(excludeDeviceHash);
    return uniqueDevices.size;
  }

  public getLiveSessionStateMap(): Map<string, { inChat: boolean; inQueue: boolean }> {
    const map = new Map<string, { inChat: boolean; inQueue: boolean }>();
    for (const [sid, client] of this.clients.entries()) {
      if (client.connected && client.ws.readyState === WebSocket.OPEN) {
        map.set(sid, {
          inChat: Boolean(client.conversationId),
          inQueue: client.queuedAt !== null,
        });
      }
    }
    for (const p of this.passiveClients.values()) {
      if (p.ws.readyState === WebSocket.OPEN && !map.has(p.sessionId)) {
        map.set(p.sessionId, { inChat: false, inQueue: false });
      }
    }
    return map;
  }

  public broadcastPresence() {
    const counts = this.getLiveCounts();
    for (const c of this.clients.values()) {
      if (c.connected && c.ws.readyState === WebSocket.OPEN) {
        this.send(c.ws, {
          type: 'presence:update',
          ...counts,
          strangersOnlineCount: this.getOtherOnlineCount(c.deviceHash || c.visitorHash || c.sessionId),
        });
      }
    }
    for (const p of this.passiveClients.values()) {
      if (p.ws.readyState === WebSocket.OPEN) {
        this.send(p.ws, {
          type: 'presence:update',
          ...counts,
          strangersOnlineCount: this.getOtherOnlineCount(p.deviceHash || p.visitorHash || p.sessionId),
        });
      }
    }
  }

  public broadcastConfigAndNotices() {
    const config = db.getConfig();
    const notices = db.getActiveNotices();
    const publicCfg = {
      siteEnabled: config.siteEnabled,
      chatEnabled: config.chatEnabled,
      matchmakingEnabled: config.matchmakingEnabled,
      maintenanceMode: config.maintenanceMode,
      maintenanceMessage: config.maintenanceMessage,
      siteName: config.siteName,
      logoPreset: config.logoPreset,
      logoUrl: config.logoUrl,
      defaultTheme: config.defaultTheme,
      accentColor: config.accentColor,
      accentColorDark: config.accentColorDark,
      heroHeadline: config.heroHeadline,
      heroSubheadline: config.heroSubheadline,
      announcementBanner: config.announcementBanner,
      officialWarning: config.officialWarning,
      allowRegionMatching: config.allowRegionMatching,
      allowGenderFilter: config.allowGenderFilter,
      defaultRegionCode: config.defaultRegionCode,
      defaultRegionName: config.defaultRegionName,
      maxMessageLength: config.maxMessageLength,
      requireAgeConfirm: config.requireAgeConfirm,
      reportRetentionDays: config.reportRetentionDays,
      subscriptionEnabled: config.subscriptionEnabled,
      dailyFreeMessageLimit: config.dailyFreeMessageLimit,
      subscriptionAutoUnlock: config.subscriptionAutoUnlock,
      bkashNumber: config.bkashNumber,
      bkashInstructions: config.bkashInstructions,
      subscriptionPlans: config.subscriptionPlans,
      aiHelpEnabled: config.aiHelpEnabled,
      aiAssistantName: config.aiAssistantName,
      aiAssistantAvatar: config.aiAssistantAvatar,
      aiAssistantGreeting: config.aiAssistantGreeting,
      gamesEnabled: config.gamesEnabled,
      gamesPremiumOnly: config.gamesPremiumOnly,
      icebreakersEnabled: config.icebreakersEnabled,
      icebreakersPremiumOnly: config.icebreakersPremiumOnly,
      pollsEnabled: config.pollsEnabled,
      pollsPremiumOnly: config.pollsPremiumOnly,
      chatGames: Array.isArray(config.chatGames) ? config.chatGames : [],
      serverShutdown: Boolean(config.serverShutdown),
      serverShutdownTitle: config.serverShutdownTitle || 'Server is temporarily shut down',
      serverShutdownMessage:
        config.serverShutdownMessage ||
        'We are updating the website right now. Please check back shortly.',
      tickerEnabled: Boolean(config.tickerEnabled),
      tickerText: config.tickerText || '',
      tickerSpeed: config.tickerSpeed || 'normal',
      voiceWarningEnabled: config.voiceWarningEnabled !== false,
      adminAutoRecognize: config.adminAutoRecognize !== false,
      playableGamesEnabled: config.playableGamesEnabled !== false,
      playableGamesPremiumOnly: Boolean(config.playableGamesPremiumOnly),
      shareReminderEnabled: config.shareReminderEnabled !== false,
      shareReminderThreshold: Number(config.shareReminderThreshold || 8),
    };

    for (const c of this.clients.values()) {
      if (c.connected && c.ws.readyState === WebSocket.OPEN) {
        const isAdminClient = db.isAdminBypassDevice(c.deviceHash);
        this.send(c.ws, {
          type: 'site:update',
          config: publicCfg,
          isAdmin: isAdminClient,
          notices,
          subscription: db.getSubscriptionStatus(c.deviceHash),
        });
        if (config.serverShutdown && !isAdminClient && c.conversationId) {
          this.leaveConversation(
            c.sessionId,
            'admin_closed',
            config.serverShutdownMessage || 'Server is temporarily shut down.'
          );
        }
      }
    }

    if (
      config.serverShutdown ||
      config.maintenanceMode ||
      !config.siteEnabled ||
      !config.matchmakingEnabled
    ) {
      // Clear matchmaking queue gracefully (keep admins free to test if only shutdown is active)
      const remainingQueue: string[] = [];
      for (const sid of this.queue) {
        const c = this.clients.get(sid);
        if (!c) continue;
        const isAdminClient = db.isAdminBypassDevice(c.deviceHash);
        if (isAdminClient && config.serverShutdown && !config.maintenanceMode && config.siteEnabled && config.matchmakingEnabled) {
          remainingQueue.push(sid);
          continue;
        }
        c.queuePrefs = null;
        c.queuedAt = null;
        this.send(c.ws, {
          type: 'queue:cancelled',
          reason: config.serverShutdown
            ? config.serverShutdownMessage || 'Server is temporarily shut down.'
            : config.maintenanceMode
              ? 'Maintenance mode is active.'
              : 'Matchmaking is temporarily paused.',
        });
      }
      this.queue = remainingQueue;
      this.broadcastPresence();
    }
  }

  public disconnectSession(sessionId: string, reason = 'Session ended by moderation.') {
    const client = this.clients.get(sessionId);
    if (!client) return;
    if (client.conversationId) {
      this.leaveConversation(sessionId, 'admin_closed', 'Conversation closed by moderation.');
    }
    this.removeFromQueue(sessionId);
    this.send(client.ws, { type: 'session:terminated', reason });
    try {
      client.ws.close(1008, 'Closed by administrator');
    } catch {
      // ignore
    }
    this.cleanupClient(sessionId);
  }

  public notifyBan(sessionId: string, ban: { banId: string; reason: string; banType: 'temporary' | 'permanent'; expiresAt: string | null; createdAt: string }) {
    const client = this.clients.get(sessionId);
    if (!client) return;
    if (client.conversationId) {
      this.leaveConversation(sessionId, 'admin_closed', 'Stranger left the conversation.');
    }
    this.removeFromQueue(sessionId);
    this.send(client.ws, { type: 'session:banned', ban });
  }

  public notifyBanByDevice(
    targets: { deviceHash?: string | null; ipHash?: string | null; visitorHash?: string | null; sessionId?: string | null },
    ban: { banId: string; reason: string; banType: 'temporary' | 'permanent'; expiresAt: string | null; createdAt: string }
  ) {
    for (const [sid, client] of this.clients.entries()) {
      const match =
        (targets.sessionId && sid === targets.sessionId) ||
        (targets.deviceHash && client.deviceHash === targets.deviceHash) ||
        (targets.visitorHash && client.visitorHash === targets.visitorHash) ||
        (targets.ipHash && client.ipHash === targets.ipHash);
      if (!match) continue;
      if (client.conversationId) {
        this.leaveConversation(sid, 'admin_closed', 'Stranger left the conversation.');
      }
      this.removeFromQueue(sid);
      this.send(client.ws, { type: 'session:banned', ban });
    }
    for (const p of this.passiveClients.values()) {
      const match =
        (targets.sessionId && p.sessionId === targets.sessionId) ||
        (targets.deviceHash && p.deviceHash === targets.deviceHash) ||
        (targets.visitorHash && p.visitorHash === targets.visitorHash) ||
        (targets.ipHash && p.ipHash === targets.ipHash);
      if (match) {
        this.send(p.ws, { type: 'session:banned', ban });
      }
    }
  }

  public notifySubscriptionUpdate(deviceHash: string, status: unknown) {
    for (const client of this.clients.values()) {
      if (client.connected && client.deviceHash === deviceHash) {
        this.send(client.ws, { type: 'subscription:update', subscription: status });
      }
    }
  }

  private broadcastAll(payload: Record<string, unknown>) {
    const encoded = JSON.stringify(payload);
    for (const c of this.clients.values()) {
      if (c.connected && c.ws.readyState === WebSocket.OPEN) {
        try {
          c.ws.send(encoded);
        } catch {
          // ignore
        }
      }
    }
  }

  private send(ws: WebSocket, payload: Record<string, unknown>) {
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(JSON.stringify(payload));
      } catch {
        // ignore
      }
    }
  }

  private handleConnection(ws: WebSocket, req: IncomingMessage) {
    const url = new URL(req.url || '/ws', 'http://localhost');
    const suppliedSession = (url.searchParams.get('sessionId') || '').trim();
    const suppliedVisitor = (url.searchParams.get('visitorKey') || '').trim();
    const suppliedDevice = (url.searchParams.get('deviceKey') || '').trim();
    const cookieDevice = parseCookieValue(req.headers.cookie, 'zavora_did') || '';

    const sessionId =
      /^[a-zA-Z0-9_-]{16,64}$/.test(suppliedSession)
        ? suppliedSession
        : crypto.randomBytes(18).toString('base64url');
    const validVisitor = /^[a-zA-Z0-9_-]{12,80}$/.test(suppliedVisitor) ? suppliedVisitor : sessionId;
    const visitorHash = hashIdentifier(validVisitor);
    const validDevice =
      /^[a-zA-Z0-9_-]{16,96}$/.test(cookieDevice)
        ? cookieDevice
        : /^[a-zA-Z0-9_-]{16,96}$/.test(suppliedDevice)
          ? suppliedDevice
          : validVisitor;
    const deviceHash = hashIdentifier(`dev:${validDevice}`);
    const forwarded = req.headers['x-forwarded-for'];
    const rawIp =
      typeof forwarded === 'string' && forwarded.length > 0
        ? forwarded.split(',')[0].trim()
        : req.socket.remoteAddress || '0.0.0.0';
    const ipHash = hashIdentifier(rawIp);
    const country = extractCountry(req.headers);

    const isPassive = url.searchParams.get('passive') === '1';

    db.upsertVisitorSession({
      sessionId,
      visitorHash,
      deviceHash,
      ipHash,
      countryCode: country.code,
      countryName: country.name,
      recordVisit: false,
    });
    db.setSessionOnline(sessionId, true);

    if (isPassive) {
      const pid = `ps_${crypto.randomBytes(6).toString('hex')}`;
      const pState: PassiveSocketState = {
        id: pid,
        sessionId,
        visitorHash,
        deviceHash,
        ipHash,
        ws,
        isAlive: true,
      };
      this.passiveClients.set(pid, pState);
      const counts = this.getLiveCounts();
      this.send(ws, {
        type: 'session:ready',
        sessionId,
        countryCode: country.code,
        countryName: country.name,
        ...counts,
        strangersOnlineCount: this.getOtherOnlineCount(deviceHash),
      });
      this.broadcastPresence();
      ws.on('pong', () => {
        pState.isAlive = true;
      });
      ws.on('close', () => {
        this.handlePassiveClose(pid);
      });
      ws.on('error', () => {
        // handled in close
      });
      return;
    }

    const existing = this.clients.get(sessionId);
    let client: ClientSocketState;
    let restoredConversation = false;

    if (existing) {
      if (existing.disconnectTimer) {
        clearTimeout(existing.disconnectTimer);
        existing.disconnectTimer = null;
      }
      if (existing.ws !== ws && existing.ws.readyState === WebSocket.OPEN) {
        try {
          existing.ws.close(1000, 'Replaced by new tab');
        } catch {
          // ignore
        }
      }
      existing.ws = ws;
      existing.isAlive = true;
      existing.connected = true;
      existing.lastSeen = Date.now();
      existing.ipHash = ipHash;
      existing.deviceHash = deviceHash;
      existing.countryCode = country.code;
      existing.countryName = country.name;
      client = existing;
      restoredConversation = Boolean(existing.conversationId && this.conversations.has(existing.conversationId));
    } else {
      client = {
        sessionId,
        visitorHash,
        deviceHash,
        ipHash,
        countryCode: country.code,
        countryName: country.name,
        ws,
        isAlive: true,
        lastSeen: Date.now(),
        conversationId: null,
        queuePrefs: null,
        queuedAt: null,
        blockedSessions: new Set(),
        lastPartnerSessionId: null,
        recentPartners: new Map(),
        disconnectTimer: null,
        connected: true,
      };
      this.clients.set(sessionId, client);
    }

    const activeBan = db.isAdminBypassDevice(deviceHash)
      ? null
      : db.getActiveBan({ sessionId, ipHash, visitorHash, deviceHash });
    const counts = this.getLiveCounts();
    const strangersOnlineCount = this.getOtherOnlineCount(deviceHash);
    const subscription = db.getSubscriptionStatus(deviceHash);

    this.send(ws, {
      type: 'session:ready',
      sessionId,
      countryCode: country.code,
      countryName: country.name,
      ban: activeBan,
      ...counts,
      strangersOnlineCount,
      subscription,
    });

    if (restoredConversation && client.conversationId) {
      const conv = this.conversations.get(client.conversationId);
      if (conv) {
        const partnerId = conv.sessionA === sessionId ? conv.sessionB : conv.sessionA;
        const partner = this.clients.get(partnerId);
        if (partner) {
          this.send(ws, {
            type: 'match:restored',
            conversationId: conv.id,
            partner: this.buildPartnerMeta(client, partner, conv.language as ChatLanguage),
          });
          if (conv.activeGame) {
            const role: 'A' | 'B' = conv.sessionA === sessionId ? 'A' : 'B';
            this.send(ws, {
              type: 'game:state',
              game: this.serializeGameForRole(conv.activeGame, role),
            });
          }
          if (conv.activeUploadedGame) {
            this.send(ws, {
              type: 'uploaded_game:state',
              uploadedGame: this.serializeUploadedGameForClient(conv.activeUploadedGame, client),
            });
          }
          this.send(partner.ws, { type: 'partner:reconnected' });
        }
      }
    }

    this.broadcastPresence();

    ws.on('pong', () => {
      client.isAlive = true;
      client.lastSeen = Date.now();
    });

    ws.on('message', (data) => {
      client.isAlive = true;
      client.lastSeen = Date.now();
      this.handleMessage(client, data.toString('utf8'));
    });

    ws.on('close', () => {
      if (client.ws === ws) {
        this.handleSocketClose(sessionId);
      }
    });

    ws.on('error', () => {
      // handled in close
    });
  }

  private hasOpenPassiveForSession(sessionId: string): boolean {
    for (const p of this.passiveClients.values()) {
      if (p.sessionId === sessionId && p.ws.readyState === WebSocket.OPEN) return true;
    }
    return false;
  }

  private handlePassiveClose(pid: string) {
    const p = this.passiveClients.get(pid);
    if (!p) return;
    this.passiveClients.delete(pid);
    const active = this.clients.get(p.sessionId);
    if ((!active || !active.connected) && !this.hasOpenPassiveForSession(p.sessionId)) {
      db.setSessionOnline(p.sessionId, false);
    }
    this.broadcastPresence();
  }

  private handleSocketClose(sessionId: string) {
    const client = this.clients.get(sessionId);
    if (!client) return;
    client.connected = false;
    if (!this.hasOpenPassiveForSession(sessionId)) {
      db.setSessionOnline(sessionId, false);
    }
    this.removeFromQueue(sessionId);
    this.broadcastPresence();

    if (client.conversationId) {
      const conv = this.conversations.get(client.conversationId);
      if (conv) {
        const partnerId = conv.sessionA === sessionId ? conv.sessionB : conv.sessionA;
        const partner = this.clients.get(partnerId);
        if (partner && partner.connected) {
          this.send(partner.ws, { type: 'partner:reconnecting' });
        }
      }
      if (client.disconnectTimer) clearTimeout(client.disconnectTimer);
      client.disconnectTimer = setTimeout(() => {
        if (!client.connected) {
          this.leaveConversation(sessionId, 'disconnected', 'Stranger disconnected.');
          this.cleanupClient(sessionId);
        }
      }, 20_000);
      client.disconnectTimer.unref();
    } else {
      if (client.disconnectTimer) clearTimeout(client.disconnectTimer);
      client.disconnectTimer = setTimeout(() => {
        if (!client.connected) {
          this.cleanupClient(sessionId);
        }
      }, 10_000);
      client.disconnectTimer.unref();
    }
  }

  private cleanupClient(sessionId: string) {
    const client = this.clients.get(sessionId);
    if (!client) return;
    if (client.disconnectTimer) {
      clearTimeout(client.disconnectTimer);
      client.disconnectTimer = null;
    }
    this.removeFromQueue(sessionId);
    this.clients.delete(sessionId);
    db.setSessionOnline(sessionId, false);
    this.broadcastPresence();
  }

  private handleMessage(client: ClientSocketState, raw: string) {
    if (raw.length > 1024 * 1024) return;
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    const type = String(msg.type || '');
    if (type === 'ping') {
      this.send(client.ws, { type: 'pong', ts: Date.now() });
      return;
    }

    const ban = db.isAdminBypassDevice(client.deviceHash)
      ? null
      : db.getActiveBan({
          sessionId: client.sessionId,
          ipHash: client.ipHash,
          visitorHash: client.visitorHash,
          deviceHash: client.deviceHash,
        });
    if (ban && type !== 'leave' && type !== 'queue:cancel') {
      this.send(client.ws, { type: 'session:banned', ban });
      return;
    }

    db.touchSession(client.sessionId);

    switch (type) {
      case 'queue:join': {
        const config = db.getConfig();
        const isAdminClient = db.isAdminBypassDevice(client.deviceHash);
        if (
          (config.serverShutdown && !isAdminClient) ||
          config.maintenanceMode ||
          !config.siteEnabled ||
          !config.chatEnabled ||
          !config.matchmakingEnabled
        ) {
          this.send(client.ws, {
            type: 'error',
            message: config.serverShutdown && !isAdminClient
              ? config.serverShutdownMessage || 'Server is temporarily shut down.'
              : config.maintenanceMode
                ? config.maintenanceMessage
                : 'Matchmaking is temporarily unavailable.',
          });
          return;
        }

        const prefs = this.sanitizePreferences(msg.preferences);
        if (config.requireAgeConfirm && !prefs.ageConfirmed) {
          this.send(client.ws, {
            type: 'error',
            message: 'Please confirm that you are 18 or older to start chatting.',
          });
          return;
        }

        if (client.conversationId) {
          this.leaveConversation(client.sessionId, 'skipped', 'Stranger left to find a new chat.');
        }

        this.removeFromQueue(client.sessionId);
        client.queuePrefs = prefs;
        client.queuedAt = Date.now();
        this.queue.push(client.sessionId);
        this.send(client.ws, { type: 'queue:waiting', position: this.queue.length });
        this.broadcastPresence();
        this.tryMatchAll();
        break;
      }

      case 'queue:cancel': {
        this.removeFromQueue(client.sessionId);
        this.send(client.ws, { type: 'queue:cancelled', reason: 'Search cancelled.' });
        this.broadcastPresence();
        break;
      }

      case 'chat:message': {
        this.handleChatMessage(client, msg);
        break;
      }

      case 'chat:typing': {
        const partner = this.getActivePartner(client);
        if (partner && partner.connected) {
          this.send(partner.ws, { type: 'chat:typing', isTyping: Boolean(msg.isTyping) });
        }
        break;
      }

      case 'chat:read': {
        const partner = this.getActivePartner(client);
        const messageId = typeof msg.messageId === 'string' ? msg.messageId.slice(0, 64) : '';
        if (partner && partner.connected && messageId) {
          this.send(partner.ws, { type: 'chat:read', messageId });
        }
        break;
      }

      case 'chat:react': {
        const partner = this.getActivePartner(client);
        const messageId = typeof msg.messageId === 'string' ? msg.messageId.slice(0, 64) : '';
        const emoji = typeof msg.emoji === 'string' ? msg.emoji.slice(0, 8) : '';
        const allowedEmojis = new Set(['👍', '❤️', '😂', '😮', '😢', '🙏']);
        if (partner && partner.connected && messageId && allowedEmojis.has(emoji)) {
          this.send(partner.ws, { type: 'chat:react', messageId, emoji });
        }
        break;
      }

      case 'chat:next': {
        const prefs = this.sanitizePreferences(msg.preferences || client.queuePrefs);
        if (client.conversationId) {
          this.leaveConversation(client.sessionId, 'skipped', 'Stranger disconnected and moved to a new chat.');
        }
        const config = db.getConfig();
        const isAdminClient = db.isAdminBypassDevice(client.deviceHash);
        if (
          (config.serverShutdown && !isAdminClient) ||
          config.maintenanceMode ||
          !config.siteEnabled ||
          !config.chatEnabled ||
          !config.matchmakingEnabled
        ) {
          this.send(client.ws, {
            type: 'queue:cancelled',
            reason:
              config.serverShutdown && !isAdminClient
                ? config.serverShutdownMessage || 'Server is temporarily shut down.'
                : 'Matchmaking is currently paused.',
          });
          return;
        }
        this.removeFromQueue(client.sessionId);
        client.queuePrefs = prefs;
        client.queuedAt = Date.now();
        this.queue.push(client.sessionId);
        this.send(client.ws, { type: 'queue:waiting', position: this.queue.length });
        this.broadcastPresence();
        this.tryMatchAll();
        break;
      }

      case 'chat:leave': {
        this.removeFromQueue(client.sessionId);
        if (client.conversationId) {
          this.leaveConversation(client.sessionId, 'ended', 'Stranger left the conversation.');
        } else {
          this.send(client.ws, { type: 'chat:ended', reason: 'You left the chat.' });
        }
        this.broadcastPresence();
        break;
      }

      case 'chat:block': {
        const partner = this.getActivePartner(client);
        if (partner) {
          client.blockedSessions.add(partner.sessionId);
          partner.blockedSessions.add(client.sessionId);
          this.leaveConversation(client.sessionId, 'ended', 'Stranger ended the conversation.');
          this.send(client.ws, {
            type: 'chat:blocked_confirm',
            message: 'Stranger blocked for this session. You will not be matched again.',
          });
        }
        break;
      }

      case 'chat:report': {
        this.handleReport(client, msg);
        break;
      }

      case 'chat:icebreaker': {
        this.handleIcebreaker(client);
        break;
      }

      case 'game:invite': {
        this.handleGameInvite(client, msg);
        break;
      }

      case 'game:accept': {
        this.handleGameAccept(client);
        break;
      }

      case 'game:decline':
      case 'game:close': {
        this.handleGameClose(client, type === 'game:decline' ? 'declined' : 'closed');
        break;
      }

      case 'game:move': {
        this.handleGameMove(client, msg);
        break;
      }

      case 'game:rematch': {
        this.handleGameRematch(client);
        break;
      }

      case 'uploaded_game:join': {
        this.handleUploadedGameJoin(client, msg);
        break;
      }

      case 'uploaded_game:leave': {
        this.handleUploadedGameLeave(client);
        break;
      }

      default:
        break;
    }
  }

  private sanitizePreferences(input: unknown): MatchPreferences {
    const raw = (input && typeof input === 'object' ? input : {}) as Partial<MatchPreferences>;
    const config = db.getConfig();
    const scope = raw.scope === 'region' && config.allowRegionMatching ? 'region' : 'global';
    const validLangs: ChatLanguage[] = ['any', 'en', 'bn', 'banglish'];
    const language = validLangs.includes(raw.language as ChatLanguage)
      ? (raw.language as ChatLanguage)
      : 'any';
    const selfGender =
      config.allowGenderFilter && (raw.selfGender === 'male' || raw.selfGender === 'female')
        ? raw.selfGender
        : 'unspecified';
    const targetGender =
      config.allowGenderFilter && (raw.targetGender === 'male' || raw.targetGender === 'female')
        ? raw.targetGender
        : 'any';
    const interests = Array.isArray(raw.interests)
      ? Array.from(
          new Set(
            raw.interests
              .map((v) => String(v || '').trim().toLowerCase().slice(0, 32))
              .filter(Boolean)
          )
        ).slice(0, 6)
      : [];
    const university = typeof raw.university === 'string' ? raw.university.trim().slice(0, 100) : '';
    return {
      scope,
      language,
      selfGender,
      targetGender,
      fallbackToAny: raw.fallbackToAny !== false,
      ageConfirmed: Boolean(raw.ageConfirmed),
      interests,
      university,
    };
  }

  private removeFromQueue(sessionId: string) {
    const idx = this.queue.indexOf(sessionId);
    if (idx !== -1) this.queue.splice(idx, 1);
    const client = this.clients.get(sessionId);
    if (client) {
      client.queuePrefs = null;
      client.queuedAt = null;
    }
  }

  private computeSharedMatch(a: MatchPreferences, b: MatchPreferences): {
    sharedInterests: string[];
    sharedUniversity: string | null;
    score: number;
  } {
    const setB = new Set(b.interests);
    const sharedInterests = a.interests.filter((item) => setB.has(item));
    const uniA = a.university.trim().toLowerCase();
    const uniB = b.university.trim().toLowerCase();
    const sharedUniversity = uniA && uniB && uniA === uniB ? a.university.trim() : null;
    const score = (sharedUniversity ? 10 : 0) + sharedInterests.length * 2;
    return { sharedInterests, sharedUniversity, score };
  }

  private areCompatible(a: ClientSocketState, b: ClientSocketState, config = db.getConfig()): boolean {
    if (a.sessionId === b.sessionId) return false;
    if (!a.connected || !b.connected) return false;
    if (a.conversationId || b.conversationId) return false;
    if (a.blockedSessions.has(b.sessionId) || b.blockedSessions.has(a.sessionId)) return false;

    const pa = a.queuePrefs;
    const pb = b.queuePrefs;
    if (!pa || !pb) return false;

    const waitedA = Date.now() - (a.queuedAt || Date.now());
    const waitedB = Date.now() - (b.queuedAt || Date.now());
    const relaxA = pa.fallbackToAny && waitedA > 8_000;
    const relaxB = pb.fallbackToAny && waitedB > 8_000;

    // Region scope check
    const targetRegion = config.defaultRegionCode.toUpperCase();
    const isLocalA = a.countryCode === targetRegion || a.countryCode === 'UN';
    const isLocalB = b.countryCode === targetRegion || b.countryCode === 'UN';
    if (pa.scope === 'region' && !relaxA && !isLocalB) return false;
    if (pb.scope === 'region' && !relaxB && !isLocalA) return false;

    // Language check
    if (pa.language !== 'any' && pb.language !== 'any' && pa.language !== pb.language) {
      if (!relaxA && !relaxB) return false;
    }

    // Voluntary gender filter check
    if (config.allowGenderFilter) {
      if (pa.targetGender !== 'any' && !relaxA && pb.selfGender !== pa.targetGender) return false;
      if (pb.targetGender !== 'any' && !relaxB && pa.selfGender !== pb.targetGender) return false;
    }

    // Brief preference window for interests / university matching before falling back
    const wantsInterestMatchA = pa.interests.length > 0 || Boolean(pa.university);
    const wantsInterestMatchB = pb.interests.length > 0 || Boolean(pb.university);
    if ((wantsInterestMatchA && waitedA < 6_000) || (wantsInterestMatchB && waitedB < 6_000)) {
      const { score } = this.computeSharedMatch(pa, pb);
      if (score === 0 && (wantsInterestMatchA || wantsInterestMatchB)) {
        return false;
      }
    }

    return true;
  }

  private tryMatchAll() {
    const config = db.getConfig();
    if (config.maintenanceMode || !config.siteEnabled || !config.matchmakingEnabled) return;

    const now = Date.now();
    const RECENT_COOLDOWN_MS = 90_000;
    const FALLBACK_REPEAT_WAIT_MS = 10_000;

    // Deduplicate and prune stale/inactive entries from queue
    const seen = new Set<string>();
    this.queue = this.queue.filter((sid) => {
      if (seen.has(sid)) return false;
      const c = this.clients.get(sid);
      if (!c || !c.connected || c.conversationId || !c.queuePrefs) return false;
      seen.add(sid);
      return true;
    });

    if (this.queue.length < 2) return;

    const matchedIds = new Set<string>();
    for (let i = 0; i < this.queue.length; i++) {
      const idA = this.queue[i];
      if (matchedIds.has(idA)) continue;
      const clientA = this.clients.get(idA);
      if (!clientA || !clientA.queuePrefs) continue;

      const waitedA = now - (clientA.queuedAt || now);
      let bestPartner: ClientSocketState | null = null;
      let bestScore = -Infinity;

      for (let j = i + 1; j < this.queue.length; j++) {
        const idB = this.queue[j];
        if (matchedIds.has(idB)) continue;
        const clientB = this.clients.get(idB);
        if (!clientB || !clientB.queuePrefs) continue;

        if (!this.areCompatible(clientA, clientB, config)) continue;

        const waitedB = now - (clientB.queuedAt || now);
        const lastMatchA = clientA.recentPartners.get(clientB.sessionId) || 0;
        const lastMatchB = clientB.recentPartners.get(clientA.sessionId) || 0;
        const isLastPartner =
          clientA.lastPartnerSessionId === clientB.sessionId ||
          clientB.lastPartnerSessionId === clientA.sessionId;
        const isRecentPartner =
          isLastPartner ||
          now - lastMatchA < RECENT_COOLDOWN_MS ||
          now - lastMatchB < RECENT_COOLDOWN_MS;

        // Avoid re-matching the same two strangers right after clicking Next.
        // Only fall back to a recent/previous partner if both have waited >= 10s with no fresh partner available.
        if (isRecentPartner && (waitedA < FALLBACK_REPEAT_WAIT_MS || waitedB < FALLBACK_REPEAT_WAIT_MS)) {
          continue;
        }

        const { score: sharedScore } = this.computeSharedMatch(clientA.queuePrefs, clientB.queuePrefs);
        const freshnessBonus = isRecentPartner ? (isLastPartner ? -500 : 0) : 1000;
        const candidateScore = freshnessBonus + sharedScore + Math.random();

        if (candidateScore > bestScore) {
          bestScore = candidateScore;
          bestPartner = clientB;
        }
      }

      if (bestPartner) {
        matchedIds.add(idA);
        matchedIds.add(bestPartner.sessionId);
        this.startConversation(clientA, bestPartner);
      }
    }

    if (matchedIds.size > 0) {
      this.queue = this.queue.filter((sid) => !matchedIds.has(sid));
      this.broadcastPresence();
    }
  }

  private recordRecentPartner(client: ClientSocketState, partnerSessionId: string, now: number) {
    const RECENT_COOLDOWN_MS = 90_000;
    const MAX_RECENT = 30;
    client.lastPartnerSessionId = partnerSessionId;
    client.recentPartners.delete(partnerSessionId);
    client.recentPartners.set(partnerSessionId, now);

    // Prune expired entries first, then enforce size cap (oldest inserted first)
    for (const [sid, ts] of client.recentPartners.entries()) {
      if (now - ts >= RECENT_COOLDOWN_MS) {
        client.recentPartners.delete(sid);
      }
    }
    while (client.recentPartners.size > MAX_RECENT) {
      const oldestKey = client.recentPartners.keys().next().value;
      if (!oldestKey) break;
      client.recentPartners.delete(oldestKey);
    }
  }

  private buildPartnerMeta(
    viewer: ClientSocketState,
    partner: ClientSocketState,
    language: ChatLanguage,
    sharedInterests: string[] = [],
    sharedUniversity: string | null = null
  ): PartnerMeta {
    const sameCountry =
      partner.countryCode === viewer.countryCode ||
      partner.countryCode === 'UN' ||
      viewer.countryCode === 'UN';
    const meta: PartnerMeta = {
      countryCode: partner.countryCode,
      countryName: partner.countryName,
      showCountry: !sameCountry,
      language,
      sharedInterests,
      sharedUniversity,
    };

    // Expose Admin chat profile / Facebook-style blue verified badge ONLY when this partner is a verified Admin device
    // AND the specific toggle is ON. When OFF, users receive zero admin metadata.
    if (partner.deviceHash && db.isAdminBypassDevice(partner.deviceHash)) {
      const cfg = db.getConfig();
      if (cfg.adminChatShowName && (cfg.adminChatName || '').trim()) {
        meta.displayName = cfg.adminChatName.trim().slice(0, 40);
      }
      if (cfg.adminChatShowAvatar && (cfg.adminChatAvatar || '').trim()) {
        meta.avatarUrl = cfg.adminChatAvatar.trim();
      }
      if (cfg.adminChatShowVerified) {
        meta.isVerified = true;
      }
    }

    return meta;
  }

  public updateActiveAdminPartners() {
    for (const conv of this.conversations.values()) {
      const a = this.clients.get(conv.sessionA);
      const b = this.clients.get(conv.sessionB);
      if (!a || !b) continue;
      if (a.deviceHash && db.isAdminBypassDevice(a.deviceHash) && b.connected && b.ws.readyState === WebSocket.OPEN) {
        this.send(b.ws, {
          type: 'partner:update',
          partner: this.buildPartnerMeta(b, a, conv.language as ChatLanguage),
        });
      }
      if (b.deviceHash && db.isAdminBypassDevice(b.deviceHash) && a.connected && a.ws.readyState === WebSocket.OPEN) {
        this.send(a.ws, {
          type: 'partner:update',
          partner: this.buildPartnerMeta(a, b, conv.language as ChatLanguage),
        });
      }
    }
  }

  private startConversation(a: ClientSocketState, b: ClientSocketState) {
    const now = Date.now();
    const convId = `cnv_${crypto.randomBytes(10).toString('hex')}`;
    const pa = a.queuePrefs!;
    const pb = b.queuePrefs!;
    const scope = pa.scope === 'region' || pb.scope === 'region' ? 'region' : 'global';
    const language: ChatLanguage = pa.language !== 'any' ? pa.language : pb.language || 'any';
    const { sharedInterests, sharedUniversity } = this.computeSharedMatch(pa, pb);

    a.queuePrefs = null;
    a.queuedAt = null;
    b.queuePrefs = null;
    b.queuedAt = null;
    a.conversationId = convId;
    b.conversationId = convId;
    this.recordRecentPartner(a, b.sessionId, now);
    this.recordRecentPartner(b, a.sessionId, now);

    const conv: ActiveConversation = {
      id: convId,
      sessionA: a.sessionId,
      sessionB: b.sessionId,
      scope,
      language,
      startedAt: now,
      messages: [],
      lastReportedBy: new Set(),
      activeGame: null,
      activeUploadedGame: null,
    };
    this.conversations.set(convId, conv);
    db.createConversation(convId, a.sessionId, b.sessionId, scope, language);

    this.send(a.ws, {
      type: 'match:found',
      conversationId: convId,
      partner: this.buildPartnerMeta(a, b, language, sharedInterests, sharedUniversity),
    });
    this.send(b.ws, {
      type: 'match:found',
      conversationId: convId,
      partner: this.buildPartnerMeta(b, a, language, sharedInterests, sharedUniversity),
    });
  }

  private getActivePartner(client: ClientSocketState): ClientSocketState | null {
    if (!client.conversationId) return null;
    const conv = this.conversations.get(client.conversationId);
    if (!conv) return null;
    const partnerId = conv.sessionA === client.sessionId ? conv.sessionB : conv.sessionA;
    return this.clients.get(partnerId) || null;
  }

  private handleChatMessage(client: ClientSocketState, msg: Record<string, unknown>) {
    if (!client.conversationId) {
      this.send(client.ws, { type: 'error', message: 'You are not currently in a conversation.' });
      return;
    }
    const conv = this.conversations.get(client.conversationId);
    if (!conv) return;

    const config = db.getConfig();
    const isAdminClient = db.isAdminBypassDevice(client.deviceHash);
    if (!config.chatEnabled || config.maintenanceMode || (config.serverShutdown && !isAdminClient)) {
      this.send(client.ws, {
        type: 'error',
        message:
          config.serverShutdown && !isAdminClient
            ? config.serverShutdownMessage || 'Server is temporarily shut down.'
            : 'Messaging is temporarily paused.',
      });
      return;
    }

    if (config.rateLimitPerMinute > 0) {
      const rate = checkRateLimit(
        `msg:${client.sessionId}`,
        config.rateLimitPerMinute,
        60_000
      );
      if (!rate.allowed) {
        this.send(client.ws, {
          type: 'chat:blocked_message',
          clientId: typeof msg.clientId === 'string' ? msg.clientId : '',
          reason: `Slow down — you can send another message in ${rate.retryAfterSeconds}s.`,
        });
        return;
      }
    }

    const body = typeof msg.body === 'string' ? msg.body : '';
    const clientId = typeof msg.clientId === 'string' ? msg.clientId.slice(0, 64) : '';

    // Enforce daily free message limit only when admin enables subscription mode
    if (config.subscriptionEnabled) {
      const subStatus = db.getSubscriptionStatus(client.deviceHash);
      if (!subStatus.active && subStatus.messagesUsedToday >= subStatus.dailyLimit) {
        this.send(client.ws, {
          type: 'chat:limit_reached',
          clientId,
          subscription: subStatus,
          reason: `Daily free message limit (${subStatus.dailyLimit}) reached. Subscribe with bKash to unlock unlimited messaging.`,
        });
        return;
      }
    }

    const filter = isAdminClient ? { allowed: true } : filterOutgoingMessage(body, config);
    const partnerId = conv.sessionA === client.sessionId ? conv.sessionB : conv.sessionA;

    if (!filter.allowed) {
      db.recordMessageEvent(conv.id, client.sessionId, partnerId, true);
      const warnings = db.incrementSessionWarning(client.sessionId);
      const shouldFlag = filter.rule !== 'empty';
      const violationCount = shouldFlag
        ? db.recordFlaggedUser({
            sessionId: client.sessionId,
            deviceHash: client.deviceHash,
            ipHash: client.ipHash,
            visitorHash: client.visitorHash,
            countryName: client.countryName,
            rule: filter.rule || 'policy_violation',
            reason: filter.reason || 'Restricted or abusive message blocked.',
            excerpt: body.trim().slice(0, 180),
          })
        : warnings;

      this.send(client.ws, {
        type: 'chat:blocked_message',
        clientId,
        reason: filter.reason || 'Message blocked by automated safety filter.',
        warnings: violationCount,
      });

      const threshold =
        filter.rule === 'abusive' || filter.rule === 'banned_word'
          ? 1
          : Math.max(1, config.autoBanWarningThreshold || 1);
      const willBanNow = Boolean(shouldFlag && config.autoBanEnabled && violationCount >= threshold);
      const remaining = Math.max(0, threshold - violationCount);
      const bnWarning =
        filter.warningBn ||
        'সতর্কতা! আপনি খারাপ কথা বা নিষিদ্ধ মেসেজ দিয়েছেন। এটি এখানে সম্পূর্ণ নিষেধ।';
      const warningText = willBanNow
        ? `${bnWarning} এই কারণে আপনার ডিভাইসটি স্থায়ীভাবে ব্যান করা হচ্ছে।`
        : remaining === 1
          ? `${bnWarning} আর একবার এমন করলে আপনার ডিভাইসটি স্থায়ীভাবে ব্যান করে দেওয়া হবে।`
          : `${bnWarning} সতর্কবার্তা (${violationCount}/${threshold})।`;

      if (shouldFlag) {
        const warningId = `wrn_${crypto.randomBytes(5).toString('hex')}`;
        this.send(client.ws, {
          type: 'chat:warning',
          warningId,
          warnings: violationCount,
          threshold,
          isBanning: willBanNow,
          reason: filter.reason || 'Sending prohibited or abusive messages is not allowed.',
          message: warningText,
          voiceEnabled: config.voiceWarningEnabled !== false,
          aiAvatar: config.aiAssistantAvatar || '',
          aiName: config.aiAssistantName || 'AI Safety Guard',
        });

        // Synthesize sweet cute female Bengali voice warning asynchronously without blocking the red modal
        if (config.voiceWarningEnabled !== false) {
          void synthesizeCuteFemaleVoice({
            text: warningText,
            language: 'bn',
            tone: 'warning',
          })
            .then((audio) => {
              if (client.connected && client.ws.readyState === WebSocket.OPEN) {
                this.send(client.ws, {
                  type: 'chat:warning_audio',
                  warningId,
                  audioBase64: audio.audioBase64,
                  mimeType: audio.mimeType,
                });
              }
            })
            .catch(() => {
              // Client gracefully falls back to browser female SpeechSynthesis voice
            });
        }
      }

      if (willBanNow) {
        const banType = config.autoBanPermanent ? 'permanent' : 'temporary';
        const ban = db.createBan({
          sessionId: client.sessionId,
          ipHash: client.ipHash,
          visitorHash: client.visitorHash,
          deviceHash: client.deviceHash,
          reason:
            filter.warningBn
              ? `${filter.reason || 'Abusive or prohibited message.'}`
              : banType === 'permanent'
                ? 'Device permanently banned for sending prohibited or abusive messages.'
                : 'Device temporarily restricted for repeated prohibited messages.',
          banType,
          durationHours: 24,
          createdBy: 'system',
        });
        // Immediately end partner chat and notify partner so zero harm continues
        if (client.conversationId) {
          this.leaveConversation(
            client.sessionId,
            'admin_closed',
            'Stranger was removed for violating community safety rules.'
          );
        }
        this.removeFromQueue(client.sessionId);
        // Send ban event with a short delay hint so the red warning modal + female voice warning finish playing
        this.send(client.ws, {
          type: 'session:banned',
          ban,
          delayScreenMs: 6500,
        });
      }
      return;
    }

    const cleanedBody = body.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
    const messageId = `msg_${crypto.randomBytes(8).toString('hex')}`;
    const createdAt = Date.now();

    let replyTo: BufferedMessage['replyTo'] = null;
    if (msg.replyToId && typeof msg.replyToId === 'string') {
      const ref = conv.messages.find((m) => m.id === msg.replyToId);
      if (ref) {
        replyTo = {
          id: ref.id,
          snippet: ref.body.slice(0, 80),
          senderSessionId: ref.senderSessionId,
        };
      }
    }

    const entry: BufferedMessage = {
      id: messageId,
      senderSessionId: client.sessionId,
      body: cleanedBody,
      createdAt,
      replyTo,
    };
    conv.messages.push(entry);
    if (conv.messages.length > 50) {
      conv.messages.splice(0, conv.messages.length - 50);
    }

    const partner = this.clients.get(partnerId);
    const delivered = Boolean(partner && partner.connected && partner.ws.readyState === WebSocket.OPEN);

    // Relay live message & ack immediately BEFORE database analytics writes
    // so a transient SQLite lock can never block user-to-user chat delivery.
    if (partner && delivered) {
      this.send(partner.ws, {
        type: 'chat:message',
        id: messageId,
        body: cleanedBody,
        createdAt,
        replyTo: replyTo
          ? {
              id: replyTo.id,
              snippet: replyTo.snippet,
              sender: replyTo.senderSessionId === partner.sessionId ? 'self' : 'stranger',
            }
          : null,
      });
    }

    this.send(client.ws, {
      type: 'chat:ack',
      clientId,
      id: messageId,
      createdAt,
      status: delivered ? 'delivered' : 'sent',
    });

    try {
      db.recordMessageEvent(conv.id, client.sessionId, partnerId, false);
    } catch {
      // ignore analytics write error so live chat stays uninterrupted
    }
    if (config.subscriptionEnabled) {
      try {
        const subBefore = db.getSubscriptionStatus(client.deviceHash);
        if (!subBefore.active) {
          db.incrementDailyMessageCount(client.deviceHash);
          this.send(client.ws, {
            type: 'subscription:update',
            subscription: db.getSubscriptionStatus(client.deviceHash),
          });
        }
      } catch {
        // ignore transient subscription counter write error
      }
    }
  }

  private handleReport(client: ClientSocketState, msg: Record<string, unknown>) {
    if (!client.conversationId) {
      this.send(client.ws, { type: 'error', message: 'No active conversation to report.' });
      return;
    }
    const conv = this.conversations.get(client.conversationId);
    if (!conv || conv.lastReportedBy.has(client.sessionId)) return;

    const partnerId = conv.sessionA === client.sessionId ? conv.sessionB : conv.sessionA;
    const reason = String(msg.reason || 'Other').slice(0, 100);
    const details = String(msg.details || '').slice(0, 500);

    const snapshot = conv.messages.map((m) => ({
      senderRole: (m.senderSessionId === client.sessionId ? 'reporter' : 'reported') as 'reporter' | 'reported',
      body: m.body,
      createdAt: m.createdAt,
    }));

    const reportId = db.createReport({
      conversationId: conv.id,
      reporterSession: client.sessionId,
      reportedSession: partnerId,
      reason,
      details,
      snapshot,
    });
    conv.lastReportedBy.add(client.sessionId);

    const partner = this.clients.get(partnerId);
    if (partner) {
      client.blockedSessions.add(partner.sessionId);
      partner.blockedSessions.add(client.sessionId);
    }

    this.leaveConversation(client.sessionId, 'reported', 'Stranger ended the conversation.');
    this.send(client.ws, {
      type: 'chat:reported_confirm',
      reportId,
      message: `Report ${reportId} submitted. Up to 50 recent messages have been retained for safety review.`,
    });
  }

  private leaveConversation(
    initiatorSessionId: string,
    reason: 'ended' | 'skipped' | 'disconnected' | 'reported' | 'admin_closed',
    partnerNotice: string
  ) {
    const initiator = this.clients.get(initiatorSessionId);
    const convId = initiator?.conversationId;
    if (!convId) return;

    const conv = this.conversations.get(convId);
    if (!conv) {
      if (initiator) initiator.conversationId = null;
      return;
    }

    const partnerId = conv.sessionA === initiatorSessionId ? conv.sessionB : conv.sessionA;
    const partner = this.clients.get(partnerId);

    // Clear conversation and any active games from memory (zero history for unreported casual chats!)
    conv.messages.length = 0;
    conv.activeGame = null;
    conv.activeUploadedGame = null;
    this.conversations.delete(convId);
    db.endConversation(convId, reason);

    if (initiator) {
      initiator.conversationId = null;
      this.send(initiator.ws, { type: 'chat:ended', reason: 'You left the chat.' });
    }
    if (partner) {
      partner.conversationId = null;
      if (partner.connected) {
        this.send(partner.ws, { type: 'chat:partner_left', reason: partnerNotice });
      }
    }

    this.broadcastPresence();
  }

  private isPremiumLockedForClient(
    client: ClientSocketState,
    featurePremiumOnly: boolean,
    itemPremiumOnly = false
  ): { locked: boolean; reason: string; openUpgrade: boolean } {
    if (!featurePremiumOnly && !itemPremiumOnly) {
      return { locked: false, reason: '', openUpgrade: false };
    }
    const config = db.getConfig();
    if (!config.subscriptionEnabled) {
      return {
        locked: true,
        reason: 'This feature is currently set to Premium only.',
        openUpgrade: false,
      };
    }
    const sub = db.getSubscriptionStatus(client.deviceHash);
    if (sub.active) return { locked: false, reason: '', openUpgrade: false };
    return {
      locked: true,
      reason: 'Upgrade to Premium to unlock this feature.',
      openUpgrade: true,
    };
  }

  private handleIcebreaker(client: ClientSocketState) {
    if (!client.conversationId) return;
    const conv = this.conversations.get(client.conversationId);
    if (!conv) return;
    const config = db.getConfig();
    if (!config.icebreakersEnabled) {
      this.send(client.ws, { type: 'error', message: 'Icebreaker questions are currently turned off.' });
      return;
    }
    const lock = this.isPremiumLockedForClient(client, config.icebreakersPremiumOnly);
    if (lock.locked) {
      this.send(client.ws, {
        type: 'chat:feature_locked',
        feature: 'icebreaker',
        reason: lock.reason,
        openUpgrade: lock.openUpgrade,
        subscription: db.getSubscriptionStatus(client.deviceHash),
      });
      return;
    }
    const q = ICEBREAKERS[Math.floor(Math.random() * ICEBREAKERS.length)];
    const now = Date.now();
    const id = `ice_${crypto.randomBytes(6).toString('hex')}`;
    const body = `✨ Icebreaker: ${q}`;
    const partner = this.getActivePartner(client);
    this.send(client.ws, { type: 'chat:icebreaker', id, body, createdAt: now });
    if (partner && partner.connected) {
      this.send(partner.ws, { type: 'chat:icebreaker', id, body, createdAt: now });
    }
  }

  private drawNextPrompt(g: ServerGameState): void {
    const pool = g.promptPool || [];
    if (pool.length === 0) {
      g.promptText = 'Share something fun with your chat partner!';
      g.optionA = 'Option A';
      g.optionB = 'Option B';
      return;
    }
    if (!g.usedPromptIndices) g.usedPromptIndices = new Set();
    if (g.usedPromptIndices.size >= pool.length) g.usedPromptIndices.clear();
    let idx = Math.floor(Math.random() * pool.length);
    let guard = 0;
    while (g.usedPromptIndices.has(idx) && guard < 30) {
      idx = (idx + 1) % pool.length;
      guard++;
    }
    g.usedPromptIndices.add(idx);
    const raw = pool[idx];
    if (g.type === 'would_you_rather') {
      const parts = raw.split('|').map((s) => s.trim()).filter(Boolean);
      g.optionA = parts[0] || 'Option A';
      g.optionB = parts[1] || 'Option B';
      g.promptText = 'Would you rather...';
    } else {
      g.promptText = raw;
      g.optionA = undefined;
      g.optionB = undefined;
    }
  }

  private serializeGameForRole(g: ServerGameState, role: 'A' | 'B'): ActiveGameState {
    const isFinished = g.status === 'finished';
    const myPick = role === 'A' ? g.pickA || null : g.pickB || null;
    const partnerPickRaw = role === 'A' ? g.pickB || null : g.pickA || null;
    const scores =
      role === 'A'
        ? { me: g.scoresA, stranger: g.scoresB, draws: g.draws }
        : { me: g.scoresB, stranger: g.scoresA, draws: g.draws };

    let roundResult: ActiveGameState['roundResult'] = null;
    if (isFinished && g.winnerRole) {
      roundResult = g.winnerRole === 'draw' ? 'draw' : g.winnerRole === role ? 'win' : 'lose';
    }

    return {
      id: g.id,
      gameId: g.gameId,
      title: g.title,
      emoji: g.emoji,
      type: g.type,
      status: g.status,
      initiatedByMe: g.initiatorRole === role,
      myRole: role,
      turn: g.turn,
      round: g.round,
      scores,
      ...(g.board ? { board: g.board } : {}),
      ...(g.winLine !== undefined ? { winLine: g.winLine } : {}),
      myPick,
      partnerPicked: Boolean(partnerPickRaw),
      partnerPick: isFinished ? partnerPickRaw : null,
      luckyNumber: isFinished ? g.luckyNumber ?? null : null,
      ...(g.promptText ? { promptText: g.promptText } : {}),
      ...(g.optionA ? { optionA: g.optionA } : {}),
      ...(g.optionB ? { optionB: g.optionB } : {}),
      roundResult,
      resultText: role === 'A' ? g.resultTextA : g.resultTextB,
    };
  }

  private emitGameState(conv: ActiveConversation) {
    if (!conv.activeGame) return;
    const clientA = this.clients.get(conv.sessionA);
    const clientB = this.clients.get(conv.sessionB);
    if (clientA && clientA.connected) {
      this.send(clientA.ws, {
        type: 'game:state',
        game: this.serializeGameForRole(conv.activeGame, 'A'),
      });
    }
    if (clientB && clientB.connected) {
      this.send(clientB.ws, {
        type: 'game:state',
        game: this.serializeGameForRole(conv.activeGame, 'B'),
      });
    }
  }

  private canAccessUploadedGame(deviceHash: string, itemPremiumOnly: boolean): boolean {
    const config = db.getConfig();
    if (!config.subscriptionEnabled) return true;
    if (!config.playableGamesPremiumOnly && !itemPremiumOnly) return true;
    if (!deviceHash) return false;
    if (db.isAdminBypassDevice(deviceHash)) return true;
    return db.getSubscriptionStatus(deviceHash).active;
  }

  private serializeUploadedGameForClient(
    g: ServerUploadedGameState,
    client: ClientSocketState
  ): ActiveUploadedGameState {
    const config = db.getConfig();
    const unlocked = this.canAccessUploadedGame(client.deviceHash, g.premiumOnly);
    return {
      id: g.id,
      title: g.title,
      emoji: g.emoji,
      description: g.description,
      kind: g.kind,
      fileUrl: unlocked ? g.fileUrl : '',
      fileSizeBytes: g.fileSizeBytes,
      startedByMe: g.startedBySessionId === client.sessionId,
      premiumOnly: g.premiumOnly || Boolean(config.subscriptionEnabled && config.playableGamesPremiumOnly),
      locked: !unlocked,
    };
  }

  private emitUploadedGameState(conv: ActiveConversation) {
    if (!conv.activeUploadedGame) return;
    const clientA = this.clients.get(conv.sessionA);
    const clientB = this.clients.get(conv.sessionB);
    if (clientA && clientA.connected) {
      this.send(clientA.ws, {
        type: 'uploaded_game:state',
        uploadedGame: this.serializeUploadedGameForClient(conv.activeUploadedGame, clientA),
      });
    }
    if (clientB && clientB.connected) {
      this.send(clientB.ws, {
        type: 'uploaded_game:state',
        uploadedGame: this.serializeUploadedGameForClient(conv.activeUploadedGame, clientB),
      });
    }
  }

  private handleUploadedGameJoin(client: ClientSocketState, msg: Record<string, unknown>) {
    if (!client.conversationId) return;
    const conv = this.conversations.get(client.conversationId);
    if (!conv) return;

    const config = db.getConfig();
    if (config.playableGamesEnabled === false) {
      this.send(client.ws, { type: 'error', message: 'Uploaded games are currently turned off.' });
      return;
    }

    const uploadedGameId = typeof msg.uploadedGameId === 'string' ? msg.uploadedGameId.trim() : '';
    if (!uploadedGameId) return;
    const game = db.getUploadedGame(uploadedGameId);
    if (!game || !game.enabled) {
      this.send(client.ws, { type: 'error', message: 'This game is currently unavailable.' });
      return;
    }

    if (!this.canAccessUploadedGame(client.deviceHash, game.premiumOnly)) {
      this.send(client.ws, {
        type: 'chat:feature_locked',
        feature: 'game',
        reason: 'Upgrade to Premium to play this game.',
        openUpgrade: true,
        subscription: db.getSubscriptionStatus(client.deviceHash),
      });
      return;
    }

    // Close any active built-in mini-game so only one game runs at a time
    if (conv.activeGame) {
      conv.activeGame = null;
      const clientA = this.clients.get(conv.sessionA);
      const clientB = this.clients.get(conv.sessionB);
      if (clientA?.connected) this.send(clientA.ws, { type: 'game:closed', reason: '' });
      if (clientB?.connected) this.send(clientB.ws, { type: 'game:closed', reason: '' });
    }

    conv.activeUploadedGame = {
      id: game.id,
      title: game.title,
      emoji: game.emoji,
      description: game.description,
      kind: game.kind,
      fileUrl: game.fileUrl,
      fileSizeBytes: game.fileSizeBytes,
      premiumOnly: game.premiumOnly,
      startedBySessionId: client.sessionId,
    };

    if (game.kind !== 'apk') {
      db.incrementUploadedGameDownload(game.id);
    }
    this.emitUploadedGameState(conv);
  }

  private handleUploadedGameLeave(client: ClientSocketState) {
    if (!client.conversationId) return;
    const conv = this.conversations.get(client.conversationId);
    if (!conv || !conv.activeUploadedGame) return;
    const title = conv.activeUploadedGame.title;
    conv.activeUploadedGame = null;
    const partner = this.getActivePartner(client);
    this.send(client.ws, {
      type: 'uploaded_game:closed',
      reason: `Closed ${title}.`,
    });
    if (partner && partner.connected) {
      this.send(partner.ws, {
        type: 'uploaded_game:closed',
        reason: `Stranger exited ${title}. Game closed automatically.`,
      });
    }
  }

  private handleGameInvite(client: ClientSocketState, msg: Record<string, unknown>) {
    if (!client.conversationId) return;
    const conv = this.conversations.get(client.conversationId);
    if (!conv) return;

    const config = db.getConfig();
    const gameId = typeof msg.gameId === 'string' ? msg.gameId.trim() : '';
    const games = Array.isArray(config.chatGames) ? config.chatGames : [];
    const gameDef = games.find((g) => g.id === gameId && g.enabled);
    if (!gameDef) {
      this.send(client.ws, { type: 'error', message: 'This game is currently unavailable.' });
      return;
    }

    const isPoll = gameDef.type === 'would_you_rather';
    if (isPoll && !config.pollsEnabled && !config.gamesEnabled) {
      this.send(client.ws, { type: 'error', message: 'Polls & games are currently turned off.' });
      return;
    }
    if (!isPoll && !config.gamesEnabled) {
      this.send(client.ws, { type: 'error', message: 'Mini-games are currently turned off.' });
      return;
    }

    const lock = this.isPremiumLockedForClient(
      client,
      isPoll ? config.pollsPremiumOnly : config.gamesPremiumOnly,
      gameDef.premiumOnly
    );
    if (lock.locked) {
      this.send(client.ws, {
        type: 'chat:feature_locked',
        feature: isPoll ? 'poll' : 'game',
        reason: lock.reason,
        openUpgrade: lock.openUpgrade,
        subscription: db.getSubscriptionStatus(client.deviceHash),
      });
      return;
    }

    const myRole: 'A' | 'B' = conv.sessionA === client.sessionId ? 'A' : 'B';
    const isInstantPrompt =
      gameDef.type === 'truth_or_dare' ||
      gameDef.type === 'would_you_rather' ||
      gameDef.type === 'custom_prompt';

    const state: ServerGameState = {
      id: `gm_${crypto.randomBytes(6).toString('hex')}`,
      gameId: gameDef.id,
      title: gameDef.title,
      emoji: gameDef.emoji,
      type: gameDef.type,
      // Auto-join both players immediately when either user starts a game
      status: 'active',
      initiatorRole: myRole,
      starterRole: myRole,
      turn: gameDef.type === 'tic_tac_toe' ? myRole : null,
      round: 1,
      scoresA: 0,
      scoresB: 0,
      draws: 0,
      ...(gameDef.type === 'tic_tac_toe' ? { board: Array(9).fill(null), winLine: null } : {}),
      pickA: null,
      pickB: null,
      luckyNumber: null,
      promptPool: gameDef.prompts ? [...gameDef.prompts] : [],
      usedPromptIndices: new Set(),
      winnerRole: null,
      resultTextA: '',
      resultTextB: '',
    };

    if (isInstantPrompt) {
      this.drawNextPrompt(state);
    }

    // Close any active uploaded game so only one game runs cleanly at a time
    if (conv.activeUploadedGame) {
      conv.activeUploadedGame = null;
      const clientA = this.clients.get(conv.sessionA);
      const clientB = this.clients.get(conv.sessionB);
      if (clientA?.connected) this.send(clientA.ws, { type: 'uploaded_game:closed', reason: '' });
      if (clientB?.connected) this.send(clientB.ws, { type: 'uploaded_game:closed', reason: '' });
    }

    conv.activeGame = state;
    this.emitGameState(conv);
  }

  private handleGameAccept(client: ClientSocketState) {
    if (!client.conversationId) return;
    const conv = this.conversations.get(client.conversationId);
    if (!conv || !conv.activeGame || conv.activeGame.status !== 'pending') return;
    const myRole: 'A' | 'B' = conv.sessionA === client.sessionId ? 'A' : 'B';
    if (conv.activeGame.initiatorRole === myRole) return;
    conv.activeGame.status = 'active';
    this.emitGameState(conv);
  }

  private handleGameClose(client: ClientSocketState, reason: 'declined' | 'closed') {
    if (!client.conversationId) return;
    const conv = this.conversations.get(client.conversationId);
    if (!conv || !conv.activeGame) return;
    const title = conv.activeGame.title;
    conv.activeGame = null;
    const partner = this.getActivePartner(client);
    this.send(client.ws, {
      type: 'game:closed',
      reason: reason === 'declined' ? `Declined ${title}.` : `Closed ${title}.`,
    });
    if (partner && partner.connected) {
      this.send(partner.ws, {
        type: 'game:closed',
        reason:
          reason === 'declined'
            ? `Stranger declined ${title}.`
            : `Stranger closed ${title}.`,
      });
    }
  }

  private handleGameRematch(client: ClientSocketState) {
    if (!client.conversationId) return;
    const conv = this.conversations.get(client.conversationId);
    if (!conv || !conv.activeGame) return;
    const g = conv.activeGame;
    g.round += 1;
    g.status = 'active';
    g.winnerRole = null;
    g.resultTextA = '';
    g.resultTextB = '';
    g.pickA = null;
    g.pickB = null;
    g.luckyNumber = null;

    if (g.type === 'tic_tac_toe') {
      g.starterRole = g.starterRole === 'A' ? 'B' : 'A';
      g.turn = g.starterRole;
      g.board = Array(9).fill(null);
      g.winLine = null;
    } else if (
      g.type === 'truth_or_dare' ||
      g.type === 'would_you_rather' ||
      g.type === 'custom_prompt'
    ) {
      this.drawNextPrompt(g);
    }

    this.emitGameState(conv);
  }

  private handleGameMove(client: ClientSocketState, msg: Record<string, unknown>) {
    if (!client.conversationId) return;
    const conv = this.conversations.get(client.conversationId);
    if (!conv || !conv.activeGame || conv.activeGame.status !== 'active') return;
    const g = conv.activeGame;
    const myRole: 'A' | 'B' = conv.sessionA === client.sessionId ? 'A' : 'B';

    if (g.type === 'tic_tac_toe') {
      const idx = Number(msg.cell);
      if (
        !g.board ||
        g.turn !== myRole ||
        !Number.isInteger(idx) ||
        idx < 0 ||
        idx > 8 ||
        g.board[idx] !== null
      ) {
        return;
      }
      g.board[idx] = myRole;
      let winLine: number[] | null = null;
      for (const line of TTT_LINES) {
        const [a, b, c] = line;
        if (g.board[a] && g.board[a] === g.board[b] && g.board[a] === g.board[c]) {
          winLine = line;
          break;
        }
      }
      if (winLine) {
        g.winLine = winLine;
        g.status = 'finished';
        g.turn = null;
        g.winnerRole = myRole;
        if (myRole === 'A') {
          g.scoresA += 1;
          g.resultTextA = 'You won!';
          g.resultTextB = 'Stranger won!';
        } else {
          g.scoresB += 1;
          g.resultTextB = 'You won!';
          g.resultTextA = 'Stranger won!';
        }
      } else if (g.board.every((cell) => cell !== null)) {
        g.status = 'finished';
        g.turn = null;
        g.winnerRole = 'draw';
        g.draws += 1;
        g.resultTextA = 'It is a draw!';
        g.resultTextB = 'It is a draw!';
      } else {
        g.turn = myRole === 'A' ? 'B' : 'A';
      }
      this.emitGameState(conv);
      return;
    }

    if (g.type === 'rps') {
      const pick = typeof msg.pick === 'string' ? msg.pick : '';
      if (!['rock', 'paper', 'scissors'].includes(pick)) return;
      if (myRole === 'A' && !g.pickA) g.pickA = pick;
      else if (myRole === 'B' && !g.pickB) g.pickB = pick;
      else return;

      if (g.pickA && g.pickB) {
        g.status = 'finished';
        if (g.pickA === g.pickB) {
          g.winnerRole = 'draw';
          g.draws += 1;
          g.resultTextA = 'Draw! Same pick.';
          g.resultTextB = 'Draw! Same pick.';
        } else if (
          (g.pickA === 'rock' && g.pickB === 'scissors') ||
          (g.pickA === 'paper' && g.pickB === 'rock') ||
          (g.pickA === 'scissors' && g.pickB === 'paper')
        ) {
          g.winnerRole = 'A';
          g.scoresA += 1;
          g.resultTextA = 'You won this round!';
          g.resultTextB = 'Stranger won this round!';
        } else {
          g.winnerRole = 'B';
          g.scoresB += 1;
          g.resultTextB = 'You won this round!';
          g.resultTextA = 'Stranger won this round!';
        }
      }
      this.emitGameState(conv);
      return;
    }

    if (g.type === 'number_guess') {
      const num = Number(msg.pick);
      if (!Number.isInteger(num) || num < 1 || num > 10) return;
      if (myRole === 'A' && !g.pickA) g.pickA = String(num);
      else if (myRole === 'B' && !g.pickB) g.pickB = String(num);
      else return;

      if (g.pickA && g.pickB) {
        const lucky = 1 + Math.floor(Math.random() * 10);
        g.luckyNumber = lucky;
        g.status = 'finished';
        const diffA = Math.abs(Number(g.pickA) - lucky);
        const diffB = Math.abs(Number(g.pickB) - lucky);
        if (diffA === diffB) {
          g.winnerRole = 'draw';
          g.draws += 1;
          g.resultTextA = `Lucky number was ${lucky} — tie!`;
          g.resultTextB = `Lucky number was ${lucky} — tie!`;
        } else if (diffA < diffB) {
          g.winnerRole = 'A';
          g.scoresA += 1;
          g.resultTextA = `Lucky number was ${lucky} — you were closer!`;
          g.resultTextB = `Lucky number was ${lucky} — stranger was closer!`;
        } else {
          g.winnerRole = 'B';
          g.scoresB += 1;
          g.resultTextB = `Lucky number was ${lucky} — you were closer!`;
          g.resultTextA = `Lucky number was ${lucky} — stranger was closer!`;
        }
      }
      this.emitGameState(conv);
      return;
    }

    if (g.type === 'would_you_rather') {
      const pick = msg.pick === 'A' || msg.pick === 'B' ? msg.pick : '';
      if (!pick) return;
      if (myRole === 'A' && !g.pickA) g.pickA = pick;
      else if (myRole === 'B' && !g.pickB) g.pickB = pick;
      else return;

      if (g.pickA && g.pickB) {
        g.status = 'finished';
        const same = g.pickA === g.pickB;
        g.winnerRole = same ? 'draw' : null;
        g.resultTextA = same ? 'You both picked the same!' : 'Different choices — talk about it!';
        g.resultTextB = same ? 'You both picked the same!' : 'Different choices — talk about it!';
      }
      this.emitGameState(conv);
    }
  }
}
