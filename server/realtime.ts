import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Server as HttpServer } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import type { ChatLanguage, MatchPreferences, PartnerMeta } from '../shared/types.js';
import { db } from './db.js';
import { filterOutgoingMessage } from './moderation.js';
import { checkRateLimit, extractCountry, hashIdentifier, parseCookieValue } from './security.js';

interface BufferedMessage {
  id: string;
  senderSessionId: string;
  body: string;
  createdAt: number;
  replyTo?: { id: string; snippet: string; senderSessionId: string } | null;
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
    };

    for (const c of this.clients.values()) {
      if (c.connected && c.ws.readyState === WebSocket.OPEN) {
        this.send(c.ws, {
          type: 'site:update',
          config: publicCfg,
          notices,
          subscription: db.getSubscriptionStatus(c.deviceHash),
        });
      }
    }

    if (config.maintenanceMode || !config.siteEnabled || !config.matchmakingEnabled) {
      // Clear matchmaking queue gracefully
      const waiting = [...this.queue];
      this.queue = [];
      for (const sid of waiting) {
        const c = this.clients.get(sid);
        if (c) {
          c.queuePrefs = null;
          c.queuedAt = null;
          this.send(c.ws, {
            type: 'queue:cancelled',
            reason: config.maintenanceMode
              ? 'Maintenance mode is active.'
              : 'Matchmaking is temporarily paused.',
          });
        }
      }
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

    const activeBan = db.getActiveBan({ sessionId, ipHash, visitorHash, deviceHash });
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

    const ban = db.getActiveBan({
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
        if (config.maintenanceMode || !config.siteEnabled || !config.chatEnabled || !config.matchmakingEnabled) {
          this.send(client.ws, {
            type: 'error',
            message: config.maintenanceMode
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
        if (config.maintenanceMode || !config.siteEnabled || !config.chatEnabled || !config.matchmakingEnabled) {
          this.send(client.ws, {
            type: 'queue:cancelled',
            reason: 'Matchmaking is currently paused.',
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
    return {
      countryCode: partner.countryCode,
      countryName: partner.countryName,
      showCountry: !sameCountry,
      language,
      sharedInterests,
      sharedUniversity,
    };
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
    if (!config.chatEnabled || config.maintenanceMode) {
      this.send(client.ws, { type: 'error', message: 'Messaging is temporarily paused.' });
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

    const filter = filterOutgoingMessage(body, config);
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

      const threshold = Math.max(1, config.autoBanWarningThreshold || 2);
      if (shouldFlag && violationCount < threshold) {
        const remaining = threshold - violationCount;
        this.send(client.ws, {
          type: 'chat:warning',
          warnings: violationCount,
          threshold,
          reason: filter.reason || 'Sending prohibited or abusive messages is not allowed.',
          message:
            remaining === 1
              ? 'Warning: Bad or prohibited messages are not allowed here. One more violation will permanently ban this device from the website.'
              : `Warning (${violationCount}/${threshold}): Bad or prohibited messages are not allowed. Further violations will permanently ban this device.`,
        });
      }
      if (shouldFlag && config.autoBanEnabled && violationCount >= threshold) {
        const banType = config.autoBanPermanent ? 'permanent' : 'temporary';
        const ban = db.createBan({
          sessionId: client.sessionId,
          ipHash: client.ipHash,
          visitorHash: client.visitorHash,
          deviceHash: client.deviceHash,
          reason:
            banType === 'permanent'
              ? 'Device permanently banned for sending prohibited or abusive messages.'
              : 'Device temporarily restricted for repeated prohibited messages.',
          banType,
          durationHours: 24,
          createdBy: 'system',
        });
        this.notifyBanByDevice(
          {
            sessionId: client.sessionId,
            deviceHash: client.deviceHash,
            ipHash: client.ipHash,
            visitorHash: client.visitorHash,
          },
          ban
        );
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

    // Clear conversation from memory (zero history for unreported casual chats!)
    conv.messages.length = 0;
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
}
