import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { createServer as createViteServer } from 'vite';
import type { AdminStatsSummary, NoticeItem, SiteConfig } from './shared/types.js';
import { db } from './server/db.js';
import { RealtimeEngine } from './server/realtime.js';
import {
  generateDailyWebsiteVoiceReport,
  generateHelpAssistantReply,
  generatePromoVideoScript,
  isGeminiConfigured,
  runAdminAiAssistant,
  synthesizeCuteFemaleVoice,
} from './server/ai.js';
import {
  checkRateLimit,
  extractClientIp,
  extractCountry,
  generateToken,
  getAllowedOrigins,
  hashIdentifier,
  hashPassword,
  hashToken,
  isValidOrigin,
  parseCookieValue,
  safeCompare,
  sanitizeHexColor,
  sanitizeUrl,
  verifyPassword,
} from './server/security.js';
import { buildOtpAuthUri, generateTotpSecret, verifyTotp } from './server/totp.js';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Pending 2FA login challenges held strictly in server memory (5-min expiry)
const pendingTotpChallenges = new Map<
  string,
  { adminId: string; username: string; ipHash: string; expiresAt: number }
>();

const app = express();
if (process.env.TRUST_PROXY !== 'false') {
  app.set('trust proxy', 1);
}

app.use(express.json({ limit: '2mb' }));

// Baseline security headers + optional CORS allowlist for split frontend/backend hosting
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-XSS-Protection', '0');

  const origin = req.headers.origin;
  const allowed = getAllowedOrigins().map((o) => o.toLowerCase());
  if (origin && allowed.length > 0) {
    const norm = origin.replace(/\/+$/, '').toLowerCase();
    if (allowed.includes(norm) || allowed.includes('*')) {
      res.setHeader('Access-Control-Allow-Origin', allowed.includes('*') ? origin : origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Credentials', 'true');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
  }
  next();
});

const httpServer = http.createServer(app);
const realtime = new RealtimeEngine(httpServer);

// Periodic retention cleanup (every hour)
setInterval(() => {
  try {
    db.runRetentionCleanup();
  } catch (err) {
    console.error('Retention cleanup failed:', err);
  }
}, 60 * 60 * 1000).unref();

function publicConfigView(config: SiteConfig) {
  return {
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
  };
}

// ==========================================
// PUBLIC API ROUTES
// ==========================================

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    uptimeSeconds: Math.round(process.uptime()),
    ...realtime.getLiveCounts(),
  });
});

app.get('/api/public/theme', (_req, res) => {
  const config = db.getConfig();
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.json({
    defaultTheme: config.defaultTheme,
    accentColor: config.accentColor,
    accentColorDark: config.accentColorDark,
    siteName: config.siteName,
    updatedAt: db.getConfigUpdatedAt(),
  });
});

function ensureDeviceCookie(req: Request, res: Response, fallbackBodyKey = ''): { deviceKey: string; deviceHash: string } {
  const cookieDevice = parseCookieValue(req.headers.cookie, 'zavora_did') || '';
  const hasValidCookie = /^[a-zA-Z0-9_-]{16,96}$/.test(cookieDevice);
  const deviceKey = hasValidCookie
    ? cookieDevice
    : /^[a-zA-Z0-9_-]{16,96}$/.test(fallbackBodyKey)
      ? fallbackBodyKey
      : generateToken(24);
  const deviceHash = hashIdentifier(`dev:${deviceKey}`);

  if (!hasValidCookie) {
    const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const cookieParts = [
      `zavora_did=${encodeURIComponent(deviceKey)}`,
      'Path=/',
      'HttpOnly',
      `Max-Age=${365 * 86400}`,
      isHttps ? 'SameSite=None' : 'SameSite=Lax',
    ];
    if (isHttps) {
      cookieParts.push('Secure', 'Partitioned');
    }
    res.setHeader('Set-Cookie', cookieParts.join('; '));
  }
  return { deviceKey, deviceHash };
}

function injectInitialPresence(html: string, req: Request, res: Response): string {
  const { deviceHash } = ensureDeviceCookie(req, res);
  const counts = realtime.getLiveCountsIncludingDevice(deviceHash);
  const online = Math.max(1, Number(counts.onlineCount || 1));
  const cfg = db.getConfig();
  const initialPalette = {
    defaultTheme: cfg.defaultTheme === 'dark' ? 'dark' : 'light',
    accentColor: sanitizeHexColor(cfg.accentColor, '#0E6F78'),
    accentColorDark: sanitizeHexColor(cfg.accentColorDark, '#2FA8B2'),
    updatedAt: db.getConfigUpdatedAt(),
  };
  const safeAvatar = sanitizeAiAvatar(cfg.aiAssistantAvatar || '');
  const safeJson = JSON.stringify(initialPalette).replace(/</g, '\\u003c');
  const safeAvatarJson = JSON.stringify(safeAvatar).replace(/</g, '\\u003c');
  const script = `<script>window.__ZAVORA_INITIAL_ONLINE__=${online};window.__ZAVORA_INITIAL_PALETTE__=${safeJson};window.__ZAVORA_INITIAL_AI_AVATAR__=${safeAvatarJson};</script>`;
  // Insert BEFORE any inline theme script in <head> so first paint uses the exact DB-saved palette and AI avatar
  if (html.includes('<script>')) {
    return html.replace('<script>', `${script}\n    <script>`);
  }
  if (html.includes('</head>')) {
    return html.replace('</head>', `${script}\n  </head>`);
  }
  return `${script}${html}`;
}

app.post('/api/public/bootstrap', (req, res) => {
  const ipHash = hashIdentifier(extractClientIp(req));
  const rate = checkRateLimit(`boot:${ipHash}`, 60, 60_000);
  if (!rate.allowed) {
    res.status(429).json({ error: 'Too many requests. Please slow down.' });
    return;
  }

  const rawSession = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
  const rawVisitor = typeof req.body?.visitorKey === 'string' ? req.body.visitorKey.trim() : '';
  const rawDeviceBody = typeof req.body?.deviceKey === 'string' ? req.body.deviceKey.trim() : '';

  const sessionId = /^[a-zA-Z0-9_-]{16,64}$/.test(rawSession)
    ? rawSession
    : generateToken(16);
  const validVisitor = /^[a-zA-Z0-9_-]{12,80}$/.test(rawVisitor) ? rawVisitor : sessionId;
  const visitorHash = hashIdentifier(validVisitor);

  const { deviceHash } = ensureDeviceCookie(req, res, rawDeviceBody);

  const country = extractCountry(req.headers);

  db.upsertVisitorSession({
    sessionId,
    visitorHash,
    deviceHash,
    ipHash,
    countryCode: country.code,
    countryName: country.name,
    recordVisit: Boolean(req.body?.recordVisit),
  });

  const config = db.getConfig();
  const notices = db.getActiveNotices();
  const ban = db.isAdminBypassDevice(deviceHash)
    ? null
    : db.getActiveBan({ sessionId, ipHash, visitorHash, deviceHash });
  const subscription = db.getSubscriptionStatus(deviceHash);
  const isAdmin = db.isAdminBypassDevice(deviceHash);

  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.json({
    sessionId,
    config: publicConfigView(config),
    isAdmin,
    visitorCountryCode: country.code,
    visitorCountryName: country.name,
    ...realtime.getLiveCountsIncludingDevice(deviceHash),
    strangersOnlineCount: realtime.getOtherOnlineCount(deviceHash),
    notices,
    ban,
    subscription,
  });
});

app.post('/api/public/subscribe', (req, res) => {
  if (!isValidOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  const config = db.getConfig();
  if (!config.subscriptionEnabled) {
    res.status(400).json({ error: 'Subscriptions are currently disabled.' });
    return;
  }

  const ipHash = hashIdentifier(extractClientIp(req));
  const rate = checkRateLimit(`sub:${ipHash}`, 10, 15 * 60_000);
  if (!rate.allowed) {
    res.status(429).json({ error: 'Too many submissions. Please wait a few minutes.' });
    return;
  }

  const rawSession = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
  const rawDeviceBody = typeof req.body?.deviceKey === 'string' ? req.body.deviceKey.trim() : '';
  const cookieDevice = parseCookieValue(req.headers.cookie, 'zavora_did') || '';
  const deviceKey =
    /^[a-zA-Z0-9_-]{16,96}$/.test(cookieDevice)
      ? cookieDevice
      : /^[a-zA-Z0-9_-]{16,96}$/.test(rawDeviceBody)
        ? rawDeviceBody
        : '';
  if (!deviceKey) {
    res.status(400).json({ error: 'Device session not found. Please reload the page and try again.' });
    return;
  }
  const deviceHash = hashIdentifier(`dev:${deviceKey}`);
  const sessionId = /^[a-zA-Z0-9_-]{16,64}$/.test(rawSession) ? rawSession : deviceKey.slice(0, 24);

  const planId = String(req.body?.planId || '').trim();
  const plan = config.subscriptionPlans.find((p) => p.id === planId);
  if (!plan) {
    res.status(400).json({ error: 'Please select a valid subscription plan.' });
    return;
  }

  const senderNumberRaw = String(req.body?.senderNumber || '').replace(/[\s-]/g, '');
  if (!/^(\+?880|0)1[3-9]\d{8}$/.test(senderNumberRaw)) {
    res.status(400).json({ error: 'Enter a valid bKash mobile number (e.g. 017XXXXXXXX).' });
    return;
  }
  const normalizedPhone = senderNumberRaw.startsWith('+880')
    ? `0${senderNumberRaw.slice(4)}`
    : senderNumberRaw.startsWith('880')
      ? `0${senderNumberRaw.slice(3)}`
      : senderNumberRaw;

  const transactionId = String(req.body?.transactionId || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{6,24}$/.test(transactionId)) {
    res.status(400).json({ error: 'Enter a valid bKash Transaction ID (6-24 letters/numbers).' });
    return;
  }

  const result = db.createSubscriptionPayment({
    deviceHash,
    sessionId,
    plan,
    senderNumber: normalizedPhone,
    transactionId,
    autoUnlock: config.subscriptionAutoUnlock,
  });

  if (result.duplicate) {
    res.status(409).json({ error: 'This Transaction ID has already been used.' });
    return;
  }

  realtime.notifySubscriptionUpdate(deviceHash, result.status);
  res.status(201).json({
    ok: true,
    paymentId: result.paymentId,
    unlocked: config.subscriptionAutoUnlock,
    subscription: result.status,
    message: config.subscriptionAutoUnlock
      ? `Subscription unlocked! Enjoy unlimited messaging for ${plan.days} day${plan.days === 1 ? '' : 's'}.`
      : 'Payment submitted! Waiting for admin verification.',
  });
});

app.get('/api/public/notices', (_req, res) => {
  res.json({ notices: db.getActiveNotices() });
});

app.post('/api/public/appeals', (req, res) => {
  if (!isValidOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  const ipHash = hashIdentifier(extractClientIp(req));
  const rate = checkRateLimit(`appeal:${ipHash}`, 5, 15 * 60_000);
  if (!rate.allowed) {
    res.status(429).json({ error: 'Too many appeal submissions. Please try again later.' });
    return;
  }

  const banId = String(req.body?.banId || '').trim().toUpperCase();
  const reason = String(req.body?.reason || '').trim();
  const contactNote = String(req.body?.contactNote || '').trim();

  if (!/^BAN-[A-Z0-9]{6,12}$/.test(banId)) {
    res.status(400).json({ error: 'Please provide a valid Ban ID (for example: BAN-A1B2C3D4).' });
    return;
  }
  if (reason.length < 15) {
    res.status(400).json({ error: 'Please write at least a brief explanation (15+ characters).' });
    return;
  }

  const appealId = db.createAppeal(banId, reason, contactNote);
  res.status(201).json({
    ok: true,
    appealId,
    message: `Appeal ${appealId} received. Our moderation team reviews appeals carefully.`,
  });
});

app.post('/api/public/support', (req, res) => {
  if (!isValidOrigin(req)) {
    res.status(403).json({ error: 'Invalid request origin.' });
    return;
  }
  const ipHash = hashIdentifier(extractClientIp(req));
  const rate = checkRateLimit(`support:${ipHash}`, 6, 15 * 60_000);
  if (!rate.allowed) {
    res.status(429).json({ error: 'Too many inquiries submitted. Please try again later.' });
    return;
  }

  const category = String(req.body?.category || 'General').trim();
  const subject = String(req.body?.subject || '').trim();
  const message = String(req.body?.message || '').trim();

  if (subject.length < 4 || message.length < 12) {
    res.status(400).json({ error: 'Please include a short subject and message (12+ characters).' });
    return;
  }

  const result = db.createSupportTicket(category, subject, message);
  res.status(201).json({
    ok: true,
    ...result,
    message: `Inquiry ${result.id} logged. Reference code: ${result.replyRef}.`,
  });
});

// ==========================================
// PRIVATE ADMIN AUTH & AUTHORIZATION
// ==========================================

interface AdminAuthedRequest extends Request {
  admin?: { adminId: string; username: string; tokenHash: string; isEnvAdmin: boolean };
}

function getEnvPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function getEnvUsername(): string {
  return (process.env.ADMIN_USERNAME || 'admin').trim() || 'admin';
}

function requireAdmin(req: AdminAuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required.' });
    return;
  }
  const token = header.slice(7).trim();
  if (token.length < 20) {
    res.status(401).json({ error: 'Invalid session token.' });
    return;
  }
  const tokenHash = hashToken(token);
  const session = db.getAdminSession(tokenHash);
  if (!session) {
    res.status(401).json({ error: 'Session expired or invalid.' });
    return;
  }
  req.admin = {
    adminId: session.adminId,
    username: session.username,
    tokenHash,
    isEnvAdmin: session.adminId === 'env_admin',
  };
  next();
}

app.get('/api/admin/status', (_req, res) => {
  const envPasscodeSet = getEnvPasscode().length > 0;
  const dbAdminCount = db.countAdmins();
  res.json({
    needsSetup: !envPasscodeSet && dbAdminCount === 0,
    envPasscodeActive: envPasscodeSet,
  });
});

// One-time bootstrap setup when ADMIN_PASSCODE env var is empty and no DB admin exists
app.post('/api/admin/bootstrap', (req, res) => {
  if (!isValidOrigin(req)) {
    res.status(403).json({ error: 'Invalid origin.' });
    return;
  }
  if (getEnvPasscode().length > 0) {
    res.status(403).json({ error: 'Admin access is configured via environment secret.' });
    return;
  }
  if (db.countAdmins() > 0) {
    res.status(403).json({ error: 'Administrator account is already initialized.' });
    return;
  }

  const ipHash = hashIdentifier(extractClientIp(req));
  const rate = checkRateLimit(`adm_boot:${ipHash}`, 5, 15 * 60_000);
  if (!rate.allowed) {
    res.status(429).json({ error: 'Too many attempts. Wait before retrying.' });
    return;
  }

  const username = String(req.body?.username || 'admin').trim();
  const password = String(req.body?.password || '');

  if (!/^[a-zA-Z0-9_.-]{3,32}$/.test(username)) {
    res.status(400).json({ error: 'Username must be 3-32 letters, numbers, dots, or underscores.' });
    return;
  }
  if (password.length < 10) {
    res.status(400).json({ error: 'Password must be at least 10 characters long.' });
    return;
  }

  const passwordHash = hashPassword(password);
  const admin = db.createAdmin(username, passwordHash);
  const rawToken = generateToken(32);
  db.createAdminSession(hashToken(rawToken), admin.id, admin.username, ipHash, 12);
  const { deviceHash } = ensureDeviceCookie(req, res);
  db.registerAdminBypassDevice(deviceHash, admin.username, 720);
  db.logAudit(admin.username, 'admin.bootstrap', 'admin_user', admin.id, 'Initial admin claimed');

  res.status(201).json({
    token: rawToken,
    username: admin.username,
    totpEnabled: false,
  });
});

app.post('/api/admin/login', (req, res) => {
  if (!isValidOrigin(req)) {
    res.status(403).json({ error: 'Invalid origin.' });
    return;
  }
  const ipHash = hashIdentifier(extractClientIp(req));
  const rate = checkRateLimit(`adm_login:${ipHash}`, 8, 15 * 60_000);
  if (!rate.allowed) {
    res.status(429).json({
      error: `Too many failed login attempts. Try again in ${rate.retryAfterSeconds} seconds.`,
    });
    return;
  }

  const username = String(req.body?.username || '').trim();
  const password = String(req.body?.password || '');

  if (!username || !password) {
    res.status(400).json({ error: 'Username and password are required.' });
    return;
  }

  // Env passcode override always takes precedence when set
  const envPass = getEnvPasscode();
  const envUser = getEnvUsername();
  if (envPass.length > 0 && username.toLowerCase() === envUser.toLowerCase() && safeCompare(password, envPass)) {
    // Ensure a mirror row exists for session FK integrity
    let envAdmin = db.getAdminByUsername(envUser);
    if (!envAdmin) {
      envAdmin = db.createAdmin(envUser, hashPassword(envPass));
    }
    if (envAdmin.totpEnabled && envAdmin.totpSecret) {
      const challengeId = generateToken(24);
      pendingTotpChallenges.set(challengeId, {
        adminId: envAdmin.id,
        username: envAdmin.username,
        ipHash,
        expiresAt: Date.now() + 5 * 60_000,
      });
      res.json({ requiresTotp: true, challengeId });
      return;
    }

    const rawToken = generateToken(32);
    db.createAdminSession(hashToken(rawToken), envAdmin.id, envAdmin.username, ipHash, 12);
    const { deviceHash: envDev } = ensureDeviceCookie(req, res);
    db.registerAdminBypassDevice(envDev, envAdmin.username, 720);
    db.updateAdminLogin(envAdmin.id);
    db.logAudit(envAdmin.username, 'admin.login', 'session', envAdmin.id, 'Authenticated via env passcode');
    res.json({ token: rawToken, username: envAdmin.username, totpEnabled: envAdmin.totpEnabled });
    return;
  }

  const admin = db.getAdminByUsername(username);
  if (!admin || !verifyPassword(password, admin.passwordHash)) {
    res.status(401).json({ error: 'Invalid credentials.' });
    return;
  }

  if (admin.totpEnabled && admin.totpSecret) {
    const challengeId = generateToken(24);
    pendingTotpChallenges.set(challengeId, {
      adminId: admin.id,
      username: admin.username,
      ipHash,
      expiresAt: Date.now() + 5 * 60_000,
    });
    res.json({ requiresTotp: true, challengeId });
    return;
  }

  const rawToken = generateToken(32);
  db.createAdminSession(hashToken(rawToken), admin.id, admin.username, ipHash, 12);
  const { deviceHash } = ensureDeviceCookie(req, res);
  db.registerAdminBypassDevice(deviceHash, admin.username, 720);
  db.updateAdminLogin(admin.id);
  db.logAudit(admin.username, 'admin.login', 'session', admin.id, 'Authenticated');
  res.json({ token: rawToken, username: admin.username, totpEnabled: admin.totpEnabled });
});

app.post('/api/admin/login/totp', (req, res) => {
  const ipHash = hashIdentifier(extractClientIp(req));
  const rate = checkRateLimit(`adm_totp:${ipHash}`, 8, 15 * 60_000);
  if (!rate.allowed) {
    res.status(429).json({ error: 'Too many verification attempts.' });
    return;
  }

  const challengeId = String(req.body?.challengeId || '').trim();
  const code = String(req.body?.code || '').trim();
  const challenge = pendingTotpChallenges.get(challengeId);

  if (!challenge || challenge.expiresAt < Date.now()) {
    pendingTotpChallenges.delete(challengeId);
    res.status(401).json({ error: 'Verification challenge expired. Please sign in again.' });
    return;
  }

  const admin = db.getAdminById(challenge.adminId);
  if (!admin || !admin.totpSecret) {
    res.status(401).json({ error: 'Two-factor configuration not found.' });
    return;
  }

  let valid = verifyTotp(admin.totpSecret, code);
  if (!valid && code.length >= 8) {
    const hashedCandidate = hashToken(code.toUpperCase());
    const idx = admin.recoveryCodesHash.indexOf(hashedCandidate);
    if (idx !== -1) {
      valid = true;
      const remaining = admin.recoveryCodesHash.filter((_, i) => i !== idx);
      db.setAdminTotp(admin.id, true, admin.totpSecret, remaining);
    }
  }

  if (!valid) {
    res.status(401).json({ error: 'Invalid verification code.' });
    return;
  }

  pendingTotpChallenges.delete(challengeId);
  const rawToken = generateToken(32);
  db.createAdminSession(hashToken(rawToken), admin.id, admin.username, ipHash, 12);
  const { deviceHash } = ensureDeviceCookie(req, res);
  db.registerAdminBypassDevice(deviceHash, admin.username, 720);
  db.updateAdminLogin(admin.id);
  db.logAudit(admin.username, 'admin.login_totp', 'session', admin.id, 'Authenticated with 2FA');
  res.json({ token: rawToken, username: admin.username, totpEnabled: true });
});

app.post('/api/admin/logout', requireAdmin, (req: AdminAuthedRequest, res) => {
  if (req.admin) {
    db.deleteAdminSession(req.admin.tokenHash);
    const { deviceHash } = ensureDeviceCookie(req, res);
    db.removeAdminBypassDevice(deviceHash);
    db.logAudit(req.admin.username, 'admin.logout', 'session', req.admin.adminId, '');
  }
  res.json({ ok: true });
});

app.get('/api/admin/me', requireAdmin, (req: AdminAuthedRequest, res) => {
  const admin = db.getAdminById(req.admin!.adminId);
  res.json({
    username: req.admin!.username,
    totpEnabled: Boolean(admin?.totpEnabled),
    lastLoginAt: admin?.lastLoginAt || null,
  });
});

app.post('/api/admin/totp/setup', requireAdmin, (req: AdminAuthedRequest, res) => {
  const secret = generateTotpSecret(20);
  const otpauthUri = buildOtpAuthUri(req.admin!.username, 'ZAVORA Admin', secret);
  res.json({ secret, otpauthUri });
});

app.post('/api/admin/totp/enable', requireAdmin, (req: AdminAuthedRequest, res) => {
  const secret = String(req.body?.secret || '').trim();
  const code = String(req.body?.code || '').trim();
  if (!secret || !verifyTotp(secret, code)) {
    res.status(400).json({ error: 'Verification code did not match. Please try again.' });
    return;
  }
  const recoveryCodes = Array.from({ length: 6 }, () =>
    generateToken(5).toUpperCase()
  );
  db.setAdminTotp(
    req.admin!.adminId,
    true,
    secret,
    recoveryCodes.map((c) => hashToken(c))
  );
  db.logAudit(req.admin!.username, 'admin.totp_enabled', 'admin_user', req.admin!.adminId, '');
  res.json({ ok: true, recoveryCodes });
});

app.post('/api/admin/totp/disable', requireAdmin, (req: AdminAuthedRequest, res) => {
  const password = String(req.body?.password || '');
  const admin = db.getAdminById(req.admin!.adminId);
  if (!admin || !verifyPassword(password, admin.passwordHash)) {
    res.status(401).json({ error: 'Password confirmation failed.' });
    return;
  }
  db.setAdminTotp(admin.id, false, null, []);
  db.logAudit(req.admin!.username, 'admin.totp_disabled', 'admin_user', admin.id, '');
  res.json({ ok: true });
});

app.post('/api/admin/password', requireAdmin, (req: AdminAuthedRequest, res) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  const admin = db.getAdminById(req.admin!.adminId);
  if (!admin || !verifyPassword(currentPassword, admin.passwordHash)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }
  if (newPassword.length < 10) {
    res.status(400).json({ error: 'New password must be at least 10 characters.' });
    return;
  }
  db.updateAdminPassword(admin.id, hashPassword(newPassword));
  db.logAudit(req.admin!.username, 'admin.password_changed', 'admin_user', admin.id, '');
  res.json({ ok: true });
});

// ==========================================
// ADMIN DASHBOARD, CONFIG, MODERATION APIS
// ==========================================

app.get('/api/admin/analytics', requireAdmin, (req, res) => {
  const rawRange = String(req.query.range || '7d');
  const range: AdminStatsSummary['range'] =
    rawRange === '24h' || rawRange === '7d' || rawRange === '30d' || rawRange === 'all'
      ? rawRange
      : '7d';
  const summary = db.getAnalytics(range, realtime.getLiveCounts());
  res.json(summary);
});

app.get('/api/admin/health', requireAdmin, (_req, res) => {
  const mem = process.memoryUsage();
  res.json({
    ok: true,
    uptimeSeconds: Math.round(process.uptime()),
    nodeVersion: process.version,
    memoryRssMb: Math.round(mem.rss / 1024 / 1024),
    memoryHeapMb: Math.round(mem.heapUsed / 1024 / 1024),
    ...realtime.getLiveCounts(),
    ...db.getSystemCounts(),
  });
});

app.get('/api/admin/config', requireAdmin, (_req, res) => {
  res.json({ config: db.getConfig() });
});

app.put('/api/admin/config', requireAdmin, (req: AdminAuthedRequest, res) => {
  const body = (req.body || {}) as Partial<SiteConfig>;
  const safePatch: Partial<SiteConfig> = {
    ...(typeof body.siteEnabled === 'boolean' ? { siteEnabled: body.siteEnabled } : {}),
    ...(typeof body.chatEnabled === 'boolean' ? { chatEnabled: body.chatEnabled } : {}),
    ...(typeof body.matchmakingEnabled === 'boolean' ? { matchmakingEnabled: body.matchmakingEnabled } : {}),
    ...(typeof body.maintenanceMode === 'boolean' ? { maintenanceMode: body.maintenanceMode } : {}),
    ...(typeof body.maintenanceMessage === 'string' ? { maintenanceMessage: body.maintenanceMessage.slice(0, 400) } : {}),
    ...(typeof body.siteName === 'string' ? { siteName: body.siteName.trim().slice(0, 32) || 'ZAVORA' } : {}),
    ...(body.logoPreset && ['aperture', 'bridge', 'monogram', 'custom'].includes(body.logoPreset)
      ? { logoPreset: body.logoPreset }
      : {}),
    ...(typeof body.logoUrl === 'string' ? { logoUrl: sanitizeUrl(body.logoUrl) } : {}),
    ...(body.defaultTheme === 'light' || body.defaultTheme === 'dark' ? { defaultTheme: body.defaultTheme } : {}),
    ...(typeof body.accentColor === 'string' ? { accentColor: sanitizeHexColor(body.accentColor, '#0E6F78') } : {}),
    ...(typeof body.accentColorDark === 'string'
      ? { accentColorDark: sanitizeHexColor(body.accentColorDark, '#2FA8B2') }
      : {}),
    ...(typeof body.heroHeadline === 'string' ? { heroHeadline: body.heroHeadline.trim().slice(0, 140) } : {}),
    ...(typeof body.heroSubheadline === 'string' ? { heroSubheadline: body.heroSubheadline.trim().slice(0, 320) } : {}),
    ...(typeof body.announcementBanner === 'string'
      ? { announcementBanner: body.announcementBanner.trim().slice(0, 260) }
      : {}),
    ...(typeof body.officialWarning === 'string' ? { officialWarning: body.officialWarning.trim().slice(0, 260) } : {}),
    ...(typeof body.allowRegionMatching === 'boolean' ? { allowRegionMatching: body.allowRegionMatching } : {}),
    ...(typeof body.allowGenderFilter === 'boolean' ? { allowGenderFilter: body.allowGenderFilter } : {}),
    ...(typeof body.defaultRegionCode === 'string'
      ? { defaultRegionCode: body.defaultRegionCode.trim().toUpperCase().slice(0, 2) || 'BD' }
      : {}),
    ...(typeof body.defaultRegionName === 'string'
      ? { defaultRegionName: body.defaultRegionName.trim().slice(0, 48) || 'Bangladesh' }
      : {}),
    ...(body.maxMessageLength !== undefined ? { maxMessageLength: Number(body.maxMessageLength) } : {}),
    ...(body.rateLimitPerMinute !== undefined ? { rateLimitPerMinute: Number(body.rateLimitPerMinute) } : {}),
    ...(body.sessionTtlMinutes !== undefined ? { sessionTtlMinutes: Number(body.sessionTtlMinutes) } : {}),
    ...(typeof body.requireAgeConfirm === 'boolean' ? { requireAgeConfirm: body.requireAgeConfirm } : {}),
    ...(typeof body.autoFilterLinks === 'boolean' ? { autoFilterLinks: body.autoFilterLinks } : {}),
    ...(typeof body.autoFilterPhones === 'boolean' ? { autoFilterPhones: body.autoFilterPhones } : {}),
    ...(typeof body.autoFilterEmails === 'boolean' ? { autoFilterEmails: body.autoFilterEmails } : {}),
    ...(typeof body.autoFilterHandles === 'boolean' ? { autoFilterHandles: body.autoFilterHandles } : {}),
    ...(Array.isArray(body.bannedWords) ? { bannedWords: body.bannedWords } : {}),
    ...(body.reportRetentionDays !== undefined ? { reportRetentionDays: Number(body.reportRetentionDays) } : {}),
    ...(typeof body.autoBanEnabled === 'boolean' ? { autoBanEnabled: body.autoBanEnabled } : {}),
    ...(typeof body.autoBanPermanent === 'boolean' ? { autoBanPermanent: body.autoBanPermanent } : {}),
    ...(body.autoBanWarningThreshold !== undefined
      ? { autoBanWarningThreshold: Number(body.autoBanWarningThreshold) }
      : {}),
    ...(typeof body.subscriptionEnabled === 'boolean' ? { subscriptionEnabled: body.subscriptionEnabled } : {}),
    ...(body.dailyFreeMessageLimit !== undefined
      ? { dailyFreeMessageLimit: Number(body.dailyFreeMessageLimit) }
      : {}),
    ...(typeof body.subscriptionAutoUnlock === 'boolean'
      ? { subscriptionAutoUnlock: body.subscriptionAutoUnlock }
      : {}),
    ...(typeof body.bkashNumber === 'string' ? { bkashNumber: body.bkashNumber.trim().slice(0, 32) } : {}),
    ...(typeof body.bkashInstructions === 'string'
      ? { bkashInstructions: body.bkashInstructions.trim().slice(0, 600) }
      : {}),
    ...(Array.isArray(body.subscriptionPlans) ? { subscriptionPlans: body.subscriptionPlans } : {}),
    ...(typeof body.aiHelpEnabled === 'boolean' ? { aiHelpEnabled: body.aiHelpEnabled } : {}),
    ...(typeof body.aiAssistantName === 'string'
      ? { aiAssistantName: body.aiAssistantName.trim().slice(0, 48) || 'ZAVORA Assistant' }
      : {}),
    ...(typeof body.aiAssistantAvatar === 'string'
      ? { aiAssistantAvatar: sanitizeAiAvatar(body.aiAssistantAvatar) }
      : {}),
    ...(typeof body.aiAssistantGreeting === 'string'
      ? { aiAssistantGreeting: body.aiAssistantGreeting.trim().slice(0, 400) }
      : {}),
    ...(typeof body.aiAssistantInstructions === 'string'
      ? { aiAssistantInstructions: body.aiAssistantInstructions.trim().slice(0, 1200) }
      : {}),
    ...(typeof body.gamesEnabled === 'boolean' ? { gamesEnabled: body.gamesEnabled } : {}),
    ...(typeof body.gamesPremiumOnly === 'boolean' ? { gamesPremiumOnly: body.gamesPremiumOnly } : {}),
    ...(typeof body.icebreakersEnabled === 'boolean' ? { icebreakersEnabled: body.icebreakersEnabled } : {}),
    ...(typeof body.icebreakersPremiumOnly === 'boolean'
      ? { icebreakersPremiumOnly: body.icebreakersPremiumOnly }
      : {}),
    ...(typeof body.pollsEnabled === 'boolean' ? { pollsEnabled: body.pollsEnabled } : {}),
    ...(typeof body.pollsPremiumOnly === 'boolean' ? { pollsPremiumOnly: body.pollsPremiumOnly } : {}),
    ...(Array.isArray(body.chatGames) ? { chatGames: body.chatGames } : {}),
    ...(typeof body.serverShutdown === 'boolean' ? { serverShutdown: body.serverShutdown } : {}),
    ...(typeof body.serverShutdownTitle === 'string'
      ? { serverShutdownTitle: body.serverShutdownTitle.trim().slice(0, 120) }
      : {}),
    ...(typeof body.serverShutdownMessage === 'string'
      ? { serverShutdownMessage: body.serverShutdownMessage.trim().slice(0, 600) }
      : {}),
    ...(typeof body.tickerEnabled === 'boolean' ? { tickerEnabled: body.tickerEnabled } : {}),
    ...(typeof body.tickerText === 'string' ? { tickerText: body.tickerText.trim().slice(0, 500) } : {}),
    ...(body.tickerSpeed === 'slow' || body.tickerSpeed === 'normal' || body.tickerSpeed === 'fast'
      ? { tickerSpeed: body.tickerSpeed }
      : {}),
    ...(typeof body.voiceWarningEnabled === 'boolean'
      ? { voiceWarningEnabled: body.voiceWarningEnabled }
      : {}),
    ...(typeof body.adminAutoRecognize === 'boolean'
      ? { adminAutoRecognize: body.adminAutoRecognize }
      : {}),
    ...(typeof body.adminProfileName === 'string'
      ? { adminProfileName: body.adminProfileName.trim().slice(0, 60) }
      : {}),
    ...(typeof body.adminProfileNickname === 'string'
      ? { adminProfileNickname: body.adminProfileNickname.trim().slice(0, 40) }
      : {}),
    ...(body.adminAiTone === 'best_friend' ||
    body.adminAiTone === 'loyal_partner' ||
    body.adminAiTone === 'respectful_assistant'
      ? { adminAiTone: body.adminAiTone }
      : {}),
    ...(body.adminAiLanguage === 'auto' ||
    body.adminAiLanguage === 'bn' ||
    body.adminAiLanguage === 'banglish' ||
    body.adminAiLanguage === 'en'
      ? { adminAiLanguage: body.adminAiLanguage }
      : {}),
    ...(typeof body.adminProfileNotes === 'string'
      ? { adminProfileNotes: body.adminProfileNotes.trim().slice(0, 1200) }
      : {}),
  };

  const updated = db.updateConfig(safePatch);
  db.logAudit(
    req.admin!.username,
    'config.updated',
    'site_config',
    '1',
    `Keys: ${Object.keys(safePatch).join(', ')}`
  );
  realtime.broadcastConfigAndNotices();
  res.json({ config: updated });
});

app.get('/api/admin/sessions', requireAdmin, (_req, res) => {
  const sessions = db.getSessionsForAdmin(realtime.getLiveSessionStateMap());
  res.json({ sessions });
});

app.post('/api/admin/sessions/:id/disconnect', requireAdmin, (req: AdminAuthedRequest, res) => {
  const id = String(req.params.id);
  realtime.disconnectSession(id, 'Your session was disconnected by moderation.');
  db.logAudit(req.admin!.username, 'session.disconnect', 'session', id.slice(0, 8), '');
  res.json({ ok: true });
});

app.post('/api/admin/sessions/:id/ban', requireAdmin, (req: AdminAuthedRequest, res) => {
  const id = String(req.params.id);
  const row = db.getSessionRow(id);
  if (!row) {
    res.status(404).json({ error: 'Session not found.' });
    return;
  }
  const banType = req.body?.banType === 'permanent' ? 'permanent' : 'temporary';
  const durationHours = Math.max(1, Math.min(24 * 365, Number(req.body?.durationHours || 24)));
  const reason = String(req.body?.reason || 'Community guideline violation').slice(0, 260);
  const deviceHash = row.deviceHash || db.getDeviceHashForSession(row.id);
  const ban = db.createBan({
    sessionId: row.id,
    ipHash: row.ipHash,
    visitorHash: row.visitorHash,
    deviceHash,
    reason,
    banType,
    durationHours,
    createdBy: req.admin!.username,
  });
  realtime.notifyBanByDevice(
    { sessionId: row.id, ipHash: row.ipHash, visitorHash: row.visitorHash, deviceHash },
    ban
  );
  db.logAudit(
    req.admin!.username,
    `session.ban_${banType}`,
    'session',
    id.slice(0, 8),
    `${ban.banId}: ${reason}`
  );
  res.json({ ok: true, ban });
});

app.post('/api/admin/sessions/:id/unban', requireAdmin, (req: AdminAuthedRequest, res) => {
  const id = String(req.params.id);
  db.liftBansForSession(id);
  db.logAudit(req.admin!.username, 'session.unban', 'session', id.slice(0, 8), '');
  res.json({ ok: true });
});

app.get('/api/admin/flagged', requireAdmin, (_req, res) => {
  res.json({ flagged: db.getFlaggedUsers() });
});

app.post('/api/admin/flagged/:id/ban', requireAdmin, (req: AdminAuthedRequest, res) => {
  const id = String(req.params.id);
  const flagged = db.getFlaggedUserById(id);
  if (!flagged) {
    res.status(404).json({ error: 'Flagged user entry not found.' });
    return;
  }
  const banType = req.body?.banType === 'temporary' ? 'temporary' : 'permanent';
  const durationHours = Math.max(1, Math.min(24 * 365, Number(req.body?.durationHours || 24)));
  const reason = String(
    req.body?.reason ||
      (banType === 'permanent'
        ? 'Device permanently banned for abusive or prohibited messages.'
        : 'Device temporarily restricted for policy violations.')
  ).slice(0, 260);
  const ban = db.createBan({
    sessionId: flagged.sessionId,
    deviceHash: flagged.deviceHash,
    ipHash: flagged.ipHash,
    visitorHash: flagged.visitorHash,
    reason,
    banType,
    durationHours,
    createdBy: req.admin!.username,
  });
  realtime.notifyBanByDevice(
    {
      sessionId: flagged.sessionId,
      deviceHash: flagged.deviceHash,
      ipHash: flagged.ipHash,
      visitorHash: flagged.visitorHash,
    },
    ban
  );
  db.logAudit(
    req.admin!.username,
    `flagged.ban_${banType}`,
    'flagged_user',
    id,
    `${ban.banId}: ${reason}`
  );
  res.json({ ok: true, ban });
});

app.post('/api/admin/flagged/:id/unban', requireAdmin, (req: AdminAuthedRequest, res) => {
  const id = String(req.params.id);
  db.liftBansForFlaggedUser(id);
  db.logAudit(req.admin!.username, 'flagged.unban', 'flagged_user', id, 'Device ban lifted');
  res.json({ ok: true });
});

app.post('/api/admin/flagged/:id/clear', requireAdmin, (req: AdminAuthedRequest, res) => {
  const id = String(req.params.id);
  db.clearFlaggedUser(id);
  db.logAudit(req.admin!.username, 'flagged.cleared', 'flagged_user', id, 'Removed from active bad-user queue');
  res.json({ ok: true });
});

app.get('/api/admin/subscriptions', requireAdmin, (_req, res) => {
  res.json({ payments: db.getSubscriptionPayments() });
});

app.post('/api/admin/subscriptions/:id/action', requireAdmin, (req: AdminAuthedRequest, res) => {
  const id = String(req.params.id);
  const action =
    req.body?.action === 'approve' || req.body?.action === 'revoke' || req.body?.action === 'reject'
      ? req.body.action
      : null;
  if (!action) {
    res.status(400).json({ error: 'Invalid action.' });
    return;
  }
  const result = db.updateSubscriptionPaymentAction(id, action);
  if (!result) {
    res.status(404).json({ error: 'Payment record not found.' });
    return;
  }
  realtime.notifySubscriptionUpdate(result.deviceHash, result.status);
  db.logAudit(req.admin!.username, `subscription.${action}`, 'subscription_payment', id, '');
  res.json({ ok: true });
});

app.get('/api/admin/reports', requireAdmin, (req, res) => {
  const status = String(req.query.status || 'all');
  res.json({ reports: db.getReports(status) });
});

app.get('/api/admin/reports/:id', requireAdmin, (req: AdminAuthedRequest, res) => {
  const id = String(req.params.id);
  const snapshot = db.getReportSnapshot(id);
  if (!snapshot) {
    res.status(404).json({ error: 'Report not found or expired under retention policy.' });
    return;
  }
  db.logAudit(
    req.admin!.username,
    'report.snapshot_viewed',
    'report',
    id,
    'Access-controlled review of reported message snapshot'
  );
  res.json(snapshot);
});

app.patch('/api/admin/reports/:id', requireAdmin, (req: AdminAuthedRequest, res) => {
  const id = String(req.params.id);
  const validStatuses = ['open', 'reviewing', 'resolved', 'dismissed'];
  const status = validStatuses.includes(req.body?.status) ? req.body.status : 'resolved';
  const note = String(req.body?.note || '').slice(0, 500);
  db.updateReportStatus(id, status, note);
  db.logAudit(req.admin!.username, 'report.updated', 'report', id, `Status: ${status}`);
  res.json({ ok: true });
});

app.get('/api/admin/appeals', requireAdmin, (_req, res) => {
  res.json({ appeals: db.getAppeals() });
});

app.patch('/api/admin/appeals/:id', requireAdmin, (req: AdminAuthedRequest, res) => {
  const id = String(req.params.id);
  const status = req.body?.status === 'approved' ? 'approved' : 'rejected';
  const note = String(req.body?.note || '').slice(0, 400);
  const ok = db.reviewAppeal(id, status, note);
  if (!ok) {
    res.status(404).json({ error: 'Appeal not found.' });
    return;
  }
  db.logAudit(req.admin!.username, `appeal.${status}`, 'ban_appeal', id, note);
  res.json({ ok: true });
});

app.get('/api/admin/tickets', requireAdmin, (_req, res) => {
  res.json({ tickets: db.getSupportTickets() });
});

app.patch('/api/admin/tickets/:id', requireAdmin, (req: AdminAuthedRequest, res) => {
  const id = String(req.params.id);
  const status = req.body?.status === 'open' ? 'open' : 'resolved';
  db.resolveSupportTicket(id, status);
  db.logAudit(req.admin!.username, 'support.updated', 'support_ticket', id, status);
  res.json({ ok: true });
});

app.get('/api/admin/notices', requireAdmin, (_req, res) => {
  res.json({ notices: db.getAllNotices() });
});

app.post('/api/admin/notices', requireAdmin, (req: AdminAuthedRequest, res) => {
  const body = (req.body || {}) as Partial<NoticeItem>;
  if (!body.title?.trim() || !body.body?.trim()) {
    res.status(400).json({ error: 'Title and message body are required.' });
    return;
  }
  const notice = db.upsertNotice({
    title: body.title.trim(),
    body: body.body.trim(),
    noticeType: body.noticeType,
    audience: body.audience,
    severity: body.severity,
    published: body.published,
    startsAt: body.startsAt,
    expiresAt: body.expiresAt,
  });
  db.logAudit(req.admin!.username, 'notice.created', 'notice', notice.id, notice.title);
  realtime.broadcastConfigAndNotices();
  res.status(201).json({ notice });
});

app.put('/api/admin/notices/:id', requireAdmin, (req: AdminAuthedRequest, res) => {
  const id = String(req.params.id);
  const body = (req.body || {}) as Partial<NoticeItem>;
  if (!body.title?.trim() || !body.body?.trim()) {
    res.status(400).json({ error: 'Title and message body are required.' });
    return;
  }
  const notice = db.upsertNotice({
    id,
    title: body.title.trim(),
    body: body.body.trim(),
    noticeType: body.noticeType,
    audience: body.audience,
    severity: body.severity,
    published: body.published,
    startsAt: body.startsAt,
    expiresAt: body.expiresAt,
  });
  db.logAudit(req.admin!.username, 'notice.updated', 'notice', notice.id, notice.title);
  realtime.broadcastConfigAndNotices();
  res.json({ notice });
});

app.delete('/api/admin/notices/:id', requireAdmin, (req: AdminAuthedRequest, res) => {
  const id = String(req.params.id);
  db.deleteNotice(id);
  db.logAudit(req.admin!.username, 'notice.deleted', 'notice', id, '');
  realtime.broadcastConfigAndNotices();
  res.json({ ok: true });
});

app.get('/api/admin/audit', requireAdmin, (_req, res) => {
  res.json({ logs: db.getAuditLogs(200) });
});

function sanitizeAiAvatar(raw: string): string {
  const val = raw.trim();
  if (!val) return '';
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,[a-zA-Z0-9+/=]+$/i.test(val) && val.length <= 650_000) {
    return val;
  }
  return sanitizeUrl(val);
}

// ==========================================
// AI HELP CENTER (PUBLIC + ADMIN)
// ==========================================

app.get('/api/public/ai-help', (req, res) => {
  const config = db.getConfig();
  const { deviceHash } = ensureDeviceCookie(req, res);
  const rawSession = typeof req.query.sessionId === 'string' ? req.query.sessionId.trim() : '';
  const sessionId = /^[a-zA-Z0-9_-]{12,64}$/.test(rawSession) ? rawSession : deviceHash.slice(0, 24);
  const country = extractCountry(req.headers);

  if (!config.aiHelpEnabled) {
    res.json({
      enabled: false,
      assistantName: config.aiAssistantName,
      assistantAvatar: config.aiAssistantAvatar,
      greeting: config.aiAssistantGreeting,
      geminiConfigured: isGeminiConfigured(),
      session: null,
    });
    return;
  }

  const session = db.getOrCreateAiHelpSession({
    sessionId,
    deviceHash,
    countryName: country.name,
  });

  res.json({
    enabled: true,
    assistantName: config.aiAssistantName,
    assistantAvatar: config.aiAssistantAvatar,
    greeting: config.aiAssistantGreeting,
    geminiConfigured: isGeminiConfigured(),
    session,
  });
});

app.post('/api/public/ai-help/new', (req, res) => {
  const { deviceHash } = ensureDeviceCookie(req, res);
  const rawSession = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
  const sessionId = /^[a-zA-Z0-9_-]{12,64}$/.test(rawSession) ? rawSession : deviceHash.slice(0, 24);
  const country = extractCountry(req.headers);
  const session = db.getOrCreateAiHelpSession({
    sessionId,
    deviceHash,
    countryName: country.name,
    forceNew: true,
  });
  res.json({ session });
});

app.post('/api/public/ai-help/message', async (req, res) => {
  const config = db.getConfig();
  if (!config.aiHelpEnabled) {
    res.status(400).json({ error: 'Help Center AI assistant is currently turned off.' });
    return;
  }
  const { deviceHash } = ensureDeviceCookie(req, res);
  const ipHash = hashIdentifier(extractClientIp(req));
  const rate = checkRateLimit(`aihelp:${ipHash}`, 20, 60_000);
  if (!rate.allowed) {
    res.status(429).json({ error: `Please wait ${rate.retryAfterSeconds}s before sending another message.` });
    return;
  }

  const text = typeof req.body?.message === 'string' ? req.body.message.trim().slice(0, 1500) : '';
  if (!text) {
    res.status(400).json({ error: 'Please enter a message.' });
    return;
  }

  const rawSession = typeof req.body?.sessionId === 'string' ? req.body.sessionId.trim() : '';
  const sessionId = /^[a-zA-Z0-9_-]{12,64}$/.test(rawSession) ? rawSession : deviceHash.slice(0, 24);
  const country = extractCountry(req.headers);
  const chatId = typeof req.body?.chatId === 'string' ? req.body.chatId.trim() : '';

  const session =
    (chatId && db.getAiHelpSessionByDevice(chatId, deviceHash)) ||
    db.getOrCreateAiHelpSession({
      sessionId,
      deviceHash,
      countryName: country.name,
    });

  const priorHistory = session.messages;
  db.addAiHelpMessage(session.id, 'user', text);

  try {
    const aiResult = await generateHelpAssistantReply({
      config,
      history: priorHistory,
      userMessage: text,
      isAdmin: db.isAdminBypassDevice(deviceHash),
    });
    db.addAiHelpMessage(session.id, 'assistant', aiResult.reply);
    if (aiResult.permissionRequest) {
      db.markAiHelpPermissionRequest(session.id, aiResult.permissionRequest);
    }
    const updated = db.getAiHelpSessionByDevice(session.id, deviceHash);
    res.json({
      session: updated,
      escalated: Boolean(aiResult.permissionRequest),
    });
  } catch (err) {
    const status = (err as { status?: number })?.status || 502;
    const msg = err instanceof Error ? err.message : 'Unable to reach Gemini AI right now.';
    // Save user message so admin still sees it even if AI isn't configured yet
    if (status === 503) {
      db.markAiHelpPermissionRequest(session.id, `User message (AI key not set): ${text.slice(0, 200)}`);
    }
    const updated = db.getAiHelpSessionByDevice(session.id, deviceHash);
    res.status(status).json({
      error: status === 503
        ? 'Gemini AI is not configured on the server yet (GEMINI_API_KEY missing). Your message has been saved for the admin.'
        : msg,
      session: updated,
    });
  }
});

app.post('/api/public/ai-help/request-permission', (req, res) => {
  const { deviceHash } = ensureDeviceCookie(req, res);
  const chatId = typeof req.body?.chatId === 'string' ? req.body.chatId.trim() : '';
  const summary = typeof req.body?.summary === 'string' ? req.body.summary.trim().slice(0, 400) : '';
  const session = chatId ? db.getAiHelpSessionByDevice(chatId, deviceHash) : null;
  if (!session) {
    res.status(404).json({ error: 'Help conversation not found.' });
    return;
  }
  const lastUserMsg = [...session.messages].reverse().find((m) => m.role === 'user')?.body || 'User requested admin assistance.';
  db.markAiHelpPermissionRequest(session.id, summary || lastUserMsg.slice(0, 240));
  db.addAiHelpMessage(
    session.id,
    'assistant',
    'Your request has been sent to the administrator for permission and review. Please check back here for their reply.'
  );
  res.json({ session: db.getAiHelpSessionByDevice(session.id, deviceHash) });
});

app.get('/api/admin/ai-help', requireAdmin, (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : 'all';
  res.json({
    sessions: db.getAiHelpSessionsForAdmin(status),
    geminiConfigured: isGeminiConfigured(),
  });
});

app.get('/api/admin/ai-help/:id', requireAdmin, (req, res) => {
  const id = String(req.params.id);
  const session = db.getAiHelpSessionDetailForAdmin(id);
  if (!session) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  res.json({ session });
});

app.post('/api/admin/ai-help/:id/decision', requireAdmin, (req: AdminAuthedRequest, res) => {
  const id = String(req.params.id);
  const decisionRaw = String(req.body?.decision || 'reply');
  const decision =
    decisionRaw === 'approved' || decisionRaw === 'rejected' || decisionRaw === 'resolved'
      ? decisionRaw
      : 'reply';
  const note = typeof req.body?.note === 'string' ? req.body.note : '';
  const updated = db.decideAiHelpPermission({ chatId: id, decision, note });
  if (!updated) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  db.logAudit(
    req.admin!.username,
    `ai_help.${decision}`,
    'ai_help_session',
    id,
    note.slice(0, 120)
  );
  res.json({ session: updated });
});

app.delete('/api/admin/ai-help/:id', requireAdmin, (req: AdminAuthedRequest, res) => {
  const id = String(req.params.id);
  const deleted = db.deleteAiHelpSession(id);
  if (!deleted) {
    res.status(404).json({ error: 'Conversation not found.' });
    return;
  }
  db.logAudit(req.admin!.username, 'ai_help.deleted', 'ai_help_session', id, '');
  res.json({ ok: true });
});

app.delete('/api/admin/ai-help', requireAdmin, (req: AdminAuthedRequest, res) => {
  const deleted = db.clearAllAiHelpSessions();
  db.logAudit(req.admin!.username, 'ai_help.cleared_all', 'ai_help_session', 'all', `Deleted ${deleted}`);
  res.json({ ok: true, deleted });
});

app.post('/api/admin/ai/tts', requireAdmin, async (req: AdminAuthedRequest, res) => {
  const text = String(req.body?.text || '').trim().slice(0, 1200);
  const language: 'bn' | 'en' = req.body?.language === 'en' ? 'en' : 'bn';
  const tone: 'sweet' | 'warning' | 'promo' =
    req.body?.tone === 'warning' || req.body?.tone === 'promo' ? req.body.tone : 'sweet';
  if (!text) {
    res.status(400).json({ error: 'Text is required for voice synthesis.' });
    return;
  }
  try {
    const audio = await synthesizeCuteFemaleVoice({ text, language, tone });
    res.json(audio);
  } catch (err) {
    const status = (err as { status?: number })?.status || 502;
    res.status(status).json({
      error: err instanceof Error ? err.message : 'Unable to generate voice audio right now.',
    });
  }
});

app.post('/api/admin/ai/promo-script', requireAdmin, async (req: AdminAuthedRequest, res) => {
  const prompt = String(req.body?.prompt || '').trim().slice(0, 600);
  const durationSec = Math.min(20, Math.max(15, Math.round(Number(req.body?.durationSec || 18))));
  const config = db.getConfig();
  try {
    const script = await generatePromoVideoScript({ config, prompt, durationSec });
    let audioBase64 = '';
    let mimeType = 'audio/wav';
    let ttsNotice = '';
    if (isGeminiConfigured() && script.voiceoverBn) {
      try {
        const audio = await synthesizeCuteFemaleVoice({
          text: script.voiceoverBn,
          language: 'bn',
          tone: 'promo',
        });
        audioBase64 = audio.audioBase64;
        mimeType = audio.mimeType;
      } catch {
        ttsNotice = 'Voiceover fallback ready via browser speech.';
      }
    }
    res.json({ script, audioBase64, mimeType, ttsNotice, aiConfigured: isGeminiConfigured() });
  } catch (err) {
    const status = (err as { status?: number })?.status || 502;
    res.status(status).json({
      error: err instanceof Error ? err.message : 'Unable to prepare promo script.',
    });
  }
});

app.post('/api/admin/ai/assistant', requireAdmin, async (req: AdminAuthedRequest, res) => {
  const message = String(req.body?.message || '').trim().slice(0, 1200);
  const wantVoice = req.body?.speak !== false;
  const rawHistory = Array.isArray(req.body?.history) ? req.body.history : [];
  const history = rawHistory
    .map((m: Record<string, unknown>) => ({
      role: m?.role === 'assistant' ? ('assistant' as const) : ('admin' as const),
      text: String(m?.text || '').trim().slice(0, 800),
    }))
    .filter((m: { text: string }) => m.text.length > 0)
    .slice(-12);

  if (!message) {
    res.status(400).json({ error: 'Message is required.' });
    return;
  }

  try {
    const config = db.getConfig();
    const counts = realtime.getLiveCounts();
    const health = db.getSystemCounts();
    const result = await runAdminAiAssistant({
      config,
      stats: {
        onlineCount: counts.onlineCount,
        activeConversations: counts.activeConversations,
        waitingCount: counts.waitingCount,
        totalVisits: Number(health.totalVisits || 0),
        openReports: Number(health.openReports || 0),
        activeBans: Number(health.activeBans || 0),
        pendingSubscriptions: Number(health.pendingSubscriptions || 0),
        pendingAiHelp: Number(health.pendingAiHelp || 0),
      },
      history,
      message,
    });

    let updatedConfig = config;
    if (result.configPatch && Object.keys(result.configPatch).length > 0) {
      updatedConfig = db.updateConfig(result.configPatch);
      db.logAudit(
        req.admin!.username,
        'ai.assistant_action',
        'site_config',
        '1',
        (result.actionsApplied || []).map((a) => a.summary).join('; ')
      );
      realtime.broadcastConfigAndNotices();
    }

    let audioBase64 = '';
    let mimeType = 'audio/wav';
    if (wantVoice && result.reply) {
      try {
        const hasBn = /[\u0980-\u09FF]/.test(result.reply);
        const audio = await synthesizeCuteFemaleVoice({
          text: result.reply,
          language: hasBn ? 'bn' : 'en',
          tone: 'sweet',
        });
        audioBase64 = audio.audioBase64;
        mimeType = audio.mimeType;
      } catch {
        // Client falls back smoothly to browser female SpeechSynthesis
      }
    }

    res.json({
      reply: result.reply,
      actionsApplied: result.actionsApplied || [],
      config: updatedConfig,
      promoVideoScript: result.promoVideoScript || null,
      audioBase64,
      mimeType,
    });
  } catch (err) {
    const status = (err as { status?: number })?.status || 502;
    res.status(status).json({
      error:
        status === 503
          ? 'GEMINI_API_KEY is not configured on the server yet.'
          : err instanceof Error
            ? err.message
            : 'Unable to reach Admin AI assistant.',
    });
  }
});

// ==========================================
// PRIVATE ADMIN AI CHAT & LIVE VOICE ROOM
// Completely isolated from public user AI Help chats
// ==========================================

app.get('/api/admin/private-ai/messages', requireAdmin, (req: AdminAuthedRequest, res) => {
  const messages = db.getAdminPrivateAiMessages(req.admin!.username, 120);
  const snapshot = db.getDailyReportSnapshot();
  const live = realtime.getLiveCounts();
  res.json({ messages, snapshot, live });
});

app.delete('/api/admin/private-ai/messages', requireAdmin, (req: AdminAuthedRequest, res) => {
  const deleted = db.clearAdminPrivateAiMessages(req.admin!.username);
  db.logAudit(req.admin!.username, 'private_ai.cleared', 'admin_private_ai', req.admin!.username, `Deleted ${deleted}`);
  res.json({ ok: true, deleted });
});

app.post('/api/admin/private-ai/daily-report', requireAdmin, async (req: AdminAuthedRequest, res) => {
  const wantVoice = req.body?.speak !== false;
  const config = db.getConfig();
  const liveCounts = realtime.getLiveCounts();
  const snapshot = db.getDailyReportSnapshot();

  const { reportText } = await generateDailyWebsiteVoiceReport({
    config,
    liveCounts,
    snapshot,
  });

  const savedMessage = db.addAdminPrivateAiMessage({
    adminUsername: req.admin!.username,
    role: 'assistant',
    kind: 'daily_report',
    body: reportText,
    actions: [],
  });

  let audioBase64 = '';
  let mimeType = 'audio/wav';
  if (wantVoice && reportText) {
    try {
      const audio = await synthesizeCuteFemaleVoice({
        text: reportText,
        language: 'bn',
        tone: 'sweet',
      });
      audioBase64 = audio.audioBase64;
      mimeType = audio.mimeType;
    } catch {
      // Client gracefully falls back to browser sweet female SpeechSynthesis
    }
  }

  res.json({
    message: savedMessage,
    snapshot,
    live: liveCounts,
    audioBase64,
    mimeType,
  });
});

app.post('/api/admin/private-ai/message', requireAdmin, async (req: AdminAuthedRequest, res) => {
  const message = String(req.body?.message || '').trim().slice(0, 1500);
  const wantVoice = req.body?.speak !== false;
  if (!message) {
    res.status(400).json({ error: 'Message is required.' });
    return;
  }

  const adminUser = req.admin!.username;
  const prior = db.getAdminPrivateAiMessages(adminUser, 14).map((m) => ({
    role: m.role,
    text: m.body,
  }));
  const userMsg = db.addAdminPrivateAiMessage({
    adminUsername: adminUser,
    role: 'admin',
    kind: 'chat',
    body: message,
  });

  try {
    const config = db.getConfig();
    const counts = realtime.getLiveCounts();
    const health = db.getSystemCounts();
    const result = await runAdminAiAssistant({
      config,
      stats: {
        onlineCount: counts.onlineCount,
        activeConversations: counts.activeConversations,
        waitingCount: counts.waitingCount,
        totalVisits: Number(health.totalVisits || 0),
        openReports: Number(health.openReports || 0),
        activeBans: Number(health.activeBans || 0),
        pendingSubscriptions: Number(health.pendingSubscriptions || 0),
        pendingAiHelp: Number(health.pendingAiHelp || 0),
      },
      history: prior,
      message,
    });

    let updatedConfig = config;
    if (result.configPatch && Object.keys(result.configPatch).length > 0) {
      updatedConfig = db.updateConfig(result.configPatch);
      db.logAudit(
        adminUser,
        'private_ai.action',
        'site_config',
        '1',
        (result.actionsApplied || []).map((a) => a.summary).join('; ')
      );
      realtime.broadcastConfigAndNotices();
    }

    const assistantMsg = db.addAdminPrivateAiMessage({
      adminUsername: adminUser,
      role: 'assistant',
      kind: 'chat',
      body: result.reply,
      actions: result.actionsApplied || [],
    });

    let audioBase64 = '';
    let mimeType = 'audio/wav';
    if (wantVoice && result.reply) {
      try {
        const hasBn = /[\u0980-\u09FF]/.test(result.reply);
        const audio = await synthesizeCuteFemaleVoice({
          text: result.reply,
          language: hasBn ? 'bn' : 'en',
          tone: 'sweet',
        });
        audioBase64 = audio.audioBase64;
        mimeType = audio.mimeType;
      } catch {
        // Client falls back smoothly to browser female SpeechSynthesis
      }
    }

    res.json({
      userMessage: userMsg,
      assistantMessage: assistantMsg,
      actionsApplied: result.actionsApplied || [],
      config: updatedConfig,
      audioBase64,
      mimeType,
      snapshot: db.getDailyReportSnapshot(),
      live: realtime.getLiveCounts(),
    });
  } catch (err) {
    const status = (err as { status?: number })?.status || 502;
    const errText =
      status === 503
        ? 'GEMINI_API_KEY is not configured on the server yet.'
        : err instanceof Error
          ? err.message
          : 'Unable to reach Private Admin AI right now.';
    res.status(status).json({ error: errText, userMessage: userMsg });
  }
});

app.post('/api/admin/ai/avatar', requireAdmin, (req: AdminAuthedRequest, res) => {
  const raw = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
  if (!raw.trim()) {
    const updated = db.updateConfig({ aiAssistantAvatar: '' });
    db.logAudit(req.admin!.username, 'ai.avatar.removed', 'site_config', '1', '');
    realtime.broadcastConfigAndNotices();
    res.json({ config: updated });
    return;
  }
  const safe = sanitizeAiAvatar(raw);
  if (!safe) {
    res.status(400).json({ error: 'Invalid image file or image too large (max ~450 KB).' });
    return;
  }
  const updated = db.updateConfig({ aiAssistantAvatar: safe });
  db.logAudit(req.admin!.username, 'ai.avatar.updated', 'site_config', '1', 'Gallery upload');
  realtime.broadcastConfigAndNotices();
  res.json({ config: updated });
});

// ==========================================
// VITE MIDDLEWARE (DEV) OR STATIC (PROD)
// ==========================================

async function startServer() {
  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(async (req, res, next) => {
      if (
        req.method !== 'GET' ||
        req.path.startsWith('/api') ||
        req.path.startsWith('/ws') ||
        req.path.startsWith('/@') ||
        req.path.startsWith('/src/') ||
        req.path.startsWith('/node_modules/') ||
        req.path.startsWith('/assets/') ||
        path.extname(req.path) !== '' ||
        !(req.headers.accept || '').includes('text/html')
      ) {
        return next();
      }
      try {
        const indexPath = path.resolve('index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        const withPresence = injectInitialPresence(transformed, req, res);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(withPresence);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve('dist');
    app.use(express.static(distDir, { index: false }));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) return next();
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        const rawHtml = fs.readFileSync(indexFile, 'utf8');
        const withPresence = injectInitialPresence(rawHtml, req, res);
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(withPresence);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`ZAVORA server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ZAVORA server:', err);
  process.exit(1);
});
