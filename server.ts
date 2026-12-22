import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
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
    playableGamesEnabled: config.playableGamesEnabled !== false,
    playableGamesPremiumOnly: Boolean(config.playableGamesPremiumOnly),
    shareEnabled: config.shareEnabled !== false,
    shareLinkUrl: config.shareLinkUrl || '',
    sharePreviewTitle: config.sharePreviewTitle || '',
    sharePreviewDescription: config.sharePreviewDescription || '',
    sharePreviewImage: config.sharePreviewImage || '',
    shareVoiceText: config.shareVoiceText || '',
    shareReminderEnabled: config.shareReminderEnabled !== false,
    shareReminderThreshold: Number(config.shareReminderThreshold || 8),
  };
}

const SHARE_UPLOAD_DIR = path.resolve('./uploads/share');
if (!fs.existsSync(SHARE_UPLOAD_DIR)) {
  fs.mkdirSync(SHARE_UPLOAD_DIR, { recursive: true });
}

function getUploadedShareImageFile(): { path: string; mime: string } | null {
  try {
    const files = fs.readdirSync(SHARE_UPLOAD_DIR);
    const match = files.find((f) => /^preview\.(png|jpg|jpeg|webp)$/i.test(f));
    if (!match) return null;
    const ext = path.extname(match).toLowerCase();
    const mime =
      ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
    return { path: path.join(SHARE_UPLOAD_DIR, match), mime };
  } catch {
    return null;
  }
}

function clearUploadedShareImages(): void {
  try {
    for (const f of fs.readdirSync(SHARE_UPLOAD_DIR)) {
      if (/^preview\.(png|jpg|jpeg|webp)$/i.test(f)) {
        fs.unlinkSync(path.join(SHARE_UPLOAD_DIR, f));
      }
    }
  } catch {
    // ignore cleanup error
  }
}

function escapeHtmlAttr(val: string): string {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function resolvePublicOrigin(req: Request): string {
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (/^https?:\/\//i.test(envUrl)) return envUrl;
  const protoHeader = String(req.headers['x-forwarded-proto'] || req.protocol || 'https')
    .split(',')[0]
    .trim();
  const proto = protoHeader === 'http' ? 'http' : 'https';
  const hostHeader = String(req.headers['x-forwarded-host'] || req.get('host') || '')
    .split(',')[0]
    .trim();
  if (!hostHeader) return '';
  return `${proto}://${hostHeader}`;
}

const GAMES_UPLOAD_DIR = path.resolve('./uploads/games');
if (!fs.existsSync(GAMES_UPLOAD_DIR)) {
  fs.mkdirSync(GAMES_UPLOAD_DIR, { recursive: true });
}

function resolveSafeGamePath(storedFilename: string): string | null {
  if (!storedFilename) return null;
  const safeName = path.basename(storedFilename);
  if (safeName !== storedFilename || !/^[a-zA-Z0-9._-]+$/.test(safeName)) return null;
  const full = path.resolve(GAMES_UPLOAD_DIR, safeName);
  if (!full.startsWith(GAMES_UPLOAD_DIR + path.sep)) return null;
  return full;
}

function decodeHeaderValue(raw: unknown, fallback = ''): string {
  if (typeof raw !== 'string') return fallback;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function getDeviceHashFromRequest(req: Request): string {
  const cookieDevice = parseCookieValue(req.headers.cookie, 'zavora_did') || '';
  if (/^[a-zA-Z0-9_-]{16,96}$/.test(cookieDevice)) {
    return hashIdentifier(`dev:${cookieDevice}`);
  }
  return '';
}

function canAccessPremiumGame(config: SiteConfig, deviceHash: string, gamePremiumOnly: boolean): boolean {
  if (!config.subscriptionEnabled) return true;
  if (!config.playableGamesPremiumOnly && !gamePremiumOnly) return true;
  if (!deviceHash) return false;
  if (db.isAdminBypassDevice(deviceHash)) return true;
  return db.getSubscriptionStatus(deviceHash).active;
}

// In-memory cache for the unified sweet female share reminder voice ('Kore')
let cachedShareVoice: { siteName: string; text: string; audioBase64: string; mimeType: string; cachedAt: number } | null = null;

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
    accentColor: sanitizeHexColor(cfg.accentColor, '#00F0FF'),
    accentColorDark: sanitizeHexColor(cfg.accentColorDark, '#00E5F5'),
    updatedAt: db.getConfigUpdatedAt(),
  };
  const safeAvatar = sanitizeAiAvatar(cfg.aiAssistantAvatar || '');
  const safeJson = JSON.stringify(initialPalette).replace(/</g, '\\u003c');
  const safeAvatarJson = JSON.stringify(safeAvatar).replace(/</g, '\\u003c');
  const script = `<script>window.__ZAVORA_INITIAL_ONLINE__=${online};window.__ZAVORA_INITIAL_PALETTE__=${safeJson};window.__ZAVORA_INITIAL_AI_AVATAR__=${safeAvatarJson};</script>`;

  // Inject dynamic Facebook / Messenger / Twitter OpenGraph tags server-side (crawlers do not execute JS)
  const origin = resolvePublicOrigin(req);
  const siteName = cfg.siteName || 'ZAVORA';
  const ogTitle =
    (cfg.sharePreviewTitle || '').trim() ||
    `${siteName} — Anonymous Chat & Live 2-Player Games`;
  const ogDesc =
    (cfg.sharePreviewDescription || '').trim() ||
    'Talk to one random stranger instantly. Text only, no signup, zero chat history, and live 2-player games directly inside chat.';
  const rawShareLink = sanitizeUrl((cfg.shareLinkUrl || '').trim());
  const ogUrl =
    rawShareLink && /^https?:\/\//i.test(rawShareLink)
      ? rawShareLink
      : origin
        ? `${origin}/`
        : '';
  const rawImg = sanitizeUrl((cfg.sharePreviewImage || '').trim());
  const ogImage = rawImg
    ? /^https?:\/\//i.test(rawImg)
      ? rawImg
      : origin
        ? `${origin}${rawImg.startsWith('/') ? '' : '/'}${rawImg}`
        : rawImg
    : origin
      ? `${origin}/og-preview.jpg`
      : '/og-preview.jpg';

  const socialMeta = [
    `<title>${escapeHtmlAttr(ogTitle)}</title>`,
    `<meta name="description" content="${escapeHtmlAttr(ogDesc)}" />`,
    `<meta property="og:site_name" content="${escapeHtmlAttr(siteName)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:title" content="${escapeHtmlAttr(ogTitle)}" />`,
    `<meta property="og:description" content="${escapeHtmlAttr(ogDesc)}" />`,
    ogUrl ? `<meta property="og:url" content="${escapeHtmlAttr(ogUrl)}" />` : '',
    ogUrl ? `<link rel="canonical" href="${escapeHtmlAttr(ogUrl)}" />` : '',
    `<meta property="og:image" content="${escapeHtmlAttr(ogImage)}" />`,
    ogImage.startsWith('https://')
      ? `<meta property="og:image:secure_url" content="${escapeHtmlAttr(ogImage)}" />`
      : '',
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${escapeHtmlAttr(ogTitle)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtmlAttr(ogTitle)}" />`,
    `<meta name="twitter:description" content="${escapeHtmlAttr(ogDesc)}" />`,
    `<meta name="twitter:image" content="${escapeHtmlAttr(ogImage)}" />`,
    `<script type="application/ld+json">${JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'WebApplication',
      name: siteName,
      url: ogUrl || undefined,
      applicationCategory: 'SocialNetworkingApplication',
      operatingSystem: 'All',
      description: ogDesc,
      image: ogImage,
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
    }).replace(/</g, '\\u003c')}</script>`,
  ]
    .filter(Boolean)
    .join('\n    ');

  let out = html
    .replace(/<title>[\s\S]*?<\/title>/i, '')
    .replace(/<meta\s+name=["']description["'][^>]*>\s*/gi, '')
    .replace(/<meta\s+property=["']og:[^"']+["'][^>]*>\s*/gi, '')
    .replace(/<meta\s+name=["']twitter:[^"']+["'][^>]*>\s*/gi, '')
    .replace(/<link\s+rel=["']canonical["'][^>]*>\s*/gi, '')
    .replace(/<script\s+type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>\s*/gi, '');

  // Insert dynamic meta + initial state script before inline theme script so first paint and social crawlers both get live DB values
  if (out.includes('<script>')) {
    return out.replace('<script>', `${socialMeta}\n    ${script}\n    <script>`);
  }
  if (out.includes('</head>')) {
    return out.replace('</head>', `${socialMeta}\n    ${script}\n  </head>`);
  }
  return `${socialMeta}${script}${out}`;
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
  const publicStats = db.getPublicStats();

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
    ...publicStats,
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

app.get('/api/public/stats', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.json({
    ...realtime.getLiveCounts(),
    ...db.getPublicStats(),
  });
});

app.get('/api/public/games', (req, res) => {
  const config = db.getConfig();
  if (config.playableGamesEnabled === false) {
    res.json({ enabled: false, games: [] });
    return;
  }
  const deviceHash = getDeviceHashFromRequest(req);
  const rows = db.listUploadedGames(false);
  const games = rows.map((g) => {
    const unlocked = canAccessPremiumGame(config, deviceHash, g.premiumOnly);
    return {
      id: g.id,
      title: g.title,
      emoji: g.emoji,
      description: g.description,
      kind: g.kind,
      fileUrl: unlocked ? g.fileUrl : '',
      fileSizeBytes: g.fileSizeBytes,
      downloadCount: g.downloadCount,
      enabled: g.enabled,
      premiumOnly: g.premiumOnly || Boolean(config.subscriptionEnabled && config.playableGamesPremiumOnly),
      locked: !unlocked,
      createdAt: g.createdAt,
      updatedAt: g.updatedAt,
    };
  });
  res.setHeader('Cache-Control', 'no-store');
  res.json({ enabled: true, games });
});

app.get('/api/public/games/:id/file', (req, res) => {
  const id = String(req.params.id || '').trim();
  const config = db.getConfig();
  if (config.playableGamesEnabled === false) {
    res.status(404).send('Games are currently disabled.');
    return;
  }
  const game = db.getUploadedGame(id);
  if (!game || !game.enabled) {
    res.status(404).send('Game not found.');
    return;
  }
  const deviceHash = getDeviceHashFromRequest(req);
  if (!canAccessPremiumGame(config, deviceHash, game.premiumOnly)) {
    res.status(403).send('Active subscription required to access this game.');
    return;
  }
  if (game.kind === 'url') {
    const safeUrl = sanitizeUrl(game.externalUrl);
    if (!safeUrl) {
      res.status(404).send('Invalid game URL.');
      return;
    }
    db.incrementUploadedGameDownload(game.id);
    res.redirect(302, safeUrl);
    return;
  }
  const safePath = resolveSafeGamePath(game.storedFilename);
  if (!safePath || !fs.existsSync(safePath)) {
    res.status(404).send('Game file not found on server.');
    return;
  }

  db.incrementUploadedGameDownload(game.id);
  if (game.kind === 'html') {
    // Isolate uploaded HTML5 game inside a strict sandbox so it cannot read app cookies/localStorage/DOM
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader(
      'Content-Security-Policy',
      "sandbox allow-scripts allow-pointer-lock allow-popups; default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: https:;"
    );
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    fs.createReadStream(safePath).pipe(res);
    return;
  }

  // Public APK downloads are disabled; web browsers cannot run Android .apk binaries directly.
  res.setHeader('Cache-Control', 'no-store');
  res.status(403).send(
    'Direct APK download is disabled. Android .apk files cannot run natively inside a web browser — upload an HTML5 (.html) game or Web Game URL to play directly inside chat.'
  );
});

app.get('/api/public/share-image', (_req, res) => {
  const uploaded = getUploadedShareImageFile();
  if (uploaded && fs.existsSync(uploaded.path)) {
    res.setHeader('Content-Type', uploaded.mime);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(uploaded.path).pipe(res);
    return;
  }
  const fallbackPublic = path.resolve('./public/og-preview.jpg');
  if (fs.existsSync(fallbackPublic)) {
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    fs.createReadStream(fallbackPublic).pipe(res);
    return;
  }
  res.status(404).end();
});

app.post(
  '/api/admin/share-preview/image',
  requireAdmin,
  express.raw({ type: ['image/png', 'image/jpeg', 'image/webp', 'application/octet-stream'], limit: '6mb' }),
  (req: AdminAuthedRequest, res) => {
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.length < 32) {
      res.status(400).json({ error: 'Please select a valid PNG, JPG, or WebP image.' });
      return;
    }
    if (buf.length > 5 * 1024 * 1024) {
      res.status(413).json({ error: 'Preview image must be under 5 MB.' });
      return;
    }
    // Verify image signature bytes so arbitrary files cannot be uploaded
    const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const isJpg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    const isWebp =
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP';
    const ext = isPng ? 'png' : isWebp ? 'webp' : isJpg ? 'jpg' : null;
    if (!ext) {
      res.status(400).json({ error: 'Only PNG, JPG, or WebP images are allowed.' });
      return;
    }

    clearUploadedShareImages();
    const target = path.join(SHARE_UPLOAD_DIR, `preview.${ext}`);
    fs.writeFileSync(target, buf);
    const imageUrl = `/api/public/share-image?v=${Date.now()}`;
    const updated = db.updateConfig({ sharePreviewImage: imageUrl });
    db.logAudit(req.admin!.username, 'share.image.updated', 'site_config', '1', `Uploaded ${ext.toUpperCase()} preview`);
    realtime.broadcastConfigAndNotices();
    res.json({ config: updated, imageUrl });
  }
);

app.delete('/api/admin/share-preview/image', requireAdmin, (req: AdminAuthedRequest, res) => {
  clearUploadedShareImages();
  const updated = db.updateConfig({ sharePreviewImage: '' });
  db.logAudit(req.admin!.username, 'share.image.removed', 'site_config', '1', 'Reset to default preview image');
  realtime.broadcastConfigAndNotices();
  res.json({ config: updated });
});

app.post('/api/public/share-voice', async (req, res) => {
  const ipHash = hashIdentifier(extractClientIp(req));
  const rate = checkRateLimit(`sharevoice:${ipHash}`, 12, 60_000);
  if (!rate.allowed) {
    res.status(429).json({ error: 'Too many requests.' });
    return;
  }
  const config = db.getConfig();
  const siteName = config.siteName || 'ZAVORA';
  const defaultShareText = `হাই বন্ধু! ${siteName}-এ চ্যাট করে আর গেম খেলে নিশ্চয়ই অনেক ভালো লাগছে? প্লিজ আমাদের ওয়েবসাইটের লিংকটা তোমার বন্ধুদের সাথে ফেসবুক বা মেসেঞ্জারে শেয়ার করে দাও না, যেন আরও নতুন বন্ধু আমাদের সাথে যোগ দিতে পারে!`;
  const shareText = (config.shareVoiceText || '').trim() || defaultShareText;

  if (
    cachedShareVoice &&
    cachedShareVoice.siteName === siteName &&
    cachedShareVoice.text === shareText &&
    Date.now() - cachedShareVoice.cachedAt < 24 * 3600_000
  ) {
    res.json({
      text: cachedShareVoice.text,
      audioBase64: cachedShareVoice.audioBase64,
      mimeType: cachedShareVoice.mimeType,
      cached: true,
    });
    return;
  }

  if (!isGeminiConfigured()) {
    res.json({ text: shareText, audioBase64: null, mimeType: 'audio/wav', fallback: true });
    return;
  }

  try {
    // Exact same sweet female voice ('Kore') used in safety ban warnings
    const audio = await synthesizeCuteFemaleVoice({
      text: shareText,
      language: 'bn',
      tone: 'sweet',
    });
    cachedShareVoice = {
      siteName,
      text: shareText,
      audioBase64: audio.audioBase64,
      mimeType: audio.mimeType,
      cachedAt: Date.now(),
    };
    res.json({
      text: shareText,
      audioBase64: audio.audioBase64,
      mimeType: audio.mimeType,
    });
  } catch {
    res.json({ text: shareText, audioBase64: null, mimeType: 'audio/wav', fallback: true });
  }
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
    ...(typeof body.accentColor === 'string' ? { accentColor: sanitizeHexColor(body.accentColor, '#00F0FF') } : {}),
    ...(typeof body.accentColorDark === 'string'
      ? { accentColorDark: sanitizeHexColor(body.accentColorDark, '#00E5F5') }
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
    ...(typeof body.playableGamesEnabled === 'boolean'
      ? { playableGamesEnabled: body.playableGamesEnabled }
      : {}),
    ...(typeof body.playableGamesPremiumOnly === 'boolean'
      ? { playableGamesPremiumOnly: body.playableGamesPremiumOnly }
      : {}),
    ...(typeof body.shareEnabled === 'boolean' ? { shareEnabled: body.shareEnabled } : {}),
    ...(typeof body.shareLinkUrl === 'string'
      ? { shareLinkUrl: body.shareLinkUrl.trim() ? sanitizeUrl(body.shareLinkUrl.trim()).slice(0, 400) : '' }
      : {}),
    ...(typeof body.sharePreviewTitle === 'string'
      ? { sharePreviewTitle: body.sharePreviewTitle.trim().slice(0, 90) }
      : {}),
    ...(typeof body.sharePreviewDescription === 'string'
      ? { sharePreviewDescription: body.sharePreviewDescription.trim().slice(0, 220) }
      : {}),
    ...(typeof body.sharePreviewImage === 'string'
      ? {
          sharePreviewImage: body.sharePreviewImage.trim()
            ? sanitizeUrl(body.sharePreviewImage.trim()).slice(0, 400)
            : '',
        }
      : {}),
    ...(typeof body.shareVoiceText === 'string'
      ? { shareVoiceText: body.shareVoiceText.trim().slice(0, 400) }
      : {}),
    ...(typeof body.shareReminderEnabled === 'boolean'
      ? { shareReminderEnabled: body.shareReminderEnabled }
      : {}),
    ...(body.shareReminderThreshold !== undefined
      ? { shareReminderThreshold: Number(body.shareReminderThreshold) }
      : {}),
    ...(typeof body.adminChatName === 'string'
      ? { adminChatName: body.adminChatName.trim().slice(0, 40) }
      : {}),
    ...(typeof body.adminChatShowName === 'boolean'
      ? { adminChatShowName: body.adminChatShowName }
      : {}),
    ...(typeof body.adminChatShowVerified === 'boolean'
      ? { adminChatShowVerified: body.adminChatShowVerified }
      : {}),
    ...(typeof body.adminChatShowAvatar === 'boolean'
      ? { adminChatShowAvatar: body.adminChatShowAvatar }
      : {}),
  };

  if (typeof safePatch.shareVoiceText === 'string' || typeof safePatch.siteName === 'string') {
    cachedShareVoice = null;
  }

  const updated = db.updateConfig(safePatch);
  db.logAudit(
    req.admin!.username,
    'config.updated',
    'site_config',
    '1',
    `Keys: ${Object.keys(safePatch).join(', ')}`
  );
  realtime.broadcastConfigAndNotices();
  realtime.updateActiveAdminPartners();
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
    const deferVoice = Boolean(req.body?.deferVoice);
    if (wantVoice && !deferVoice && result.reply) {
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
  const deferVoice = Boolean(req.body?.deferVoice);
  if (wantVoice && !deferVoice && reportText) {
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
    const deferVoice = Boolean(req.body?.deferVoice);
    if (wantVoice && !deferVoice && result.reply) {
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

app.post('/api/admin/chat-profile/avatar', requireAdmin, (req: AdminAuthedRequest, res) => {
  const raw = typeof req.body?.dataUrl === 'string' ? req.body.dataUrl : '';
  if (!raw.trim()) {
    const updated = db.updateConfig({ adminChatAvatar: '' });
    db.logAudit(req.admin!.username, 'admin.chat_avatar.removed', 'site_config', '1', '');
    realtime.updateActiveAdminPartners();
    res.json({ config: updated });
    return;
  }
  const safe = sanitizeAiAvatar(raw);
  if (!safe) {
    res.status(400).json({ error: 'Invalid image file or image too large (max ~450 KB).' });
    return;
  }
  const updated = db.updateConfig({ adminChatAvatar: safe });
  db.logAudit(req.admin!.username, 'admin.chat_avatar.updated', 'site_config', '1', 'Gallery upload');
  realtime.updateActiveAdminPartners();
  res.json({ config: updated });
});

// ==========================================
// ADMIN UPLOADED GAMES (APK / HTML5 / WEB URL)
// ==========================================

app.get('/api/admin/games', requireAdmin, (_req, res) => {
  res.json({
    games: db.listUploadedGames(true).map(({ storedFilename: _s, ...pub }) => pub),
  });
});

app.post(
  '/api/admin/games/upload',
  requireAdmin,
  express.raw({ type: 'application/octet-stream', limit: '65mb' }),
  (req: AdminAuthedRequest, res) => {
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || buf.length === 0) {
      res.status(400).json({ error: 'No game file uploaded.' });
      return;
    }
    const rawFilename = decodeHeaderValue(req.headers['x-game-filename'], '').trim();
    const ext = path.extname(rawFilename).toLowerCase();
    const headerKind = decodeHeaderValue(req.headers['x-game-kind'], '').toLowerCase();
    const kind: 'apk' | 'html' | null =
      ext === '.apk' || headerKind === 'apk'
        ? ext === '.apk'
          ? 'apk'
          : null
        : ext === '.html' || ext === '.htm' || headerKind === 'html'
          ? ext === '.html' || ext === '.htm'
            ? 'html'
            : null
          : null;

    if (!kind) {
      res.status(400).json({ error: 'Only .apk (Android) or .html (in-browser web game) files are allowed.' });
      return;
    }

    const maxBytes = kind === 'apk' ? 60 * 1024 * 1024 : 5 * 1024 * 1024;
    if (buf.length > maxBytes) {
      res.status(413).json({
        error: kind === 'apk' ? 'APK file exceeds 60 MB limit.' : 'HTML5 game exceeds 5 MB limit.',
      });
      return;
    }

    const title = decodeHeaderValue(req.headers['x-game-title'], '')
      .trim()
      .slice(0, 64) || rawFilename.replace(/\.[^.]+$/, '').slice(0, 64) || 'Uploaded Game';
    const emoji = decodeHeaderValue(req.headers['x-game-emoji'], '🎮').trim().slice(0, 8) || '🎮';
    const description = decodeHeaderValue(req.headers['x-game-description'], '').trim().slice(0, 200);
    const premiumOnly = decodeHeaderValue(req.headers['x-game-premium'], '0') === '1';
    const enabled = decodeHeaderValue(req.headers['x-game-enabled'], '1') !== '0';

    const storedFilename = `${Date.now()}_${crypto.randomBytes(8).toString('hex')}.${kind}`;
    const targetPath = resolveSafeGamePath(storedFilename);
    if (!targetPath) {
      res.status(500).json({ error: 'Invalid upload destination.' });
      return;
    }

    try {
      fs.writeFileSync(targetPath, buf);
    } catch {
      res.status(500).json({ error: 'Could not save uploaded game file.' });
      return;
    }

    const created = db.createUploadedGame({
      title,
      emoji,
      description,
      kind,
      storedFilename,
      fileSizeBytes: buf.length,
      enabled,
      premiumOnly,
    });
    db.logAudit(req.admin!.username, 'game.uploaded', 'uploaded_game', created.id, `${kind.toUpperCase()}: ${title}`);
    realtime.broadcastConfigAndNotices();
    const { storedFilename: _s, ...pub } = created;
    res.status(201).json({ game: pub });
  }
);

function isSafePublicGameHost(hostname: string): boolean {
  const host = (hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return false;
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return false;
  }
  if (/^127\./.test(host) || /^10\./.test(host) || /^169\.254\./.test(host) || /^192\.168\./.test(host)) {
    return false;
  }
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return false;
  if (/^fc00:|^fd[0-9a-f]{2}:|^fe80:/i.test(host)) return false;
  return true;
}

function extractGameUrl(raw: string): string {
  let text = String(raw || '').trim();
  if (!text) return '';
  // If user pasted an HTML <iframe> embed snippet, pull out its src attribute automatically
  const iframeMatch = text.match(/<iframe[^>]*\bsrc\s*=\s*(?:"([^"]+)"|'([^']+)'|([^\s>]+))/i);
  if (iframeMatch) {
    text = (iframeMatch[1] || iframeMatch[2] || iframeMatch[3] || '').trim();
  }
  // Decode basic HTML entities often present in embed codes
  text = text.replace(/&amp;/gi, '&');
  if (text.startsWith('//')) {
    text = `https:${text}`;
  } else if (!/^https?:\/\//i.test(text) && /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(text)) {
    text = `https://${text}`;
  }
  const safe = sanitizeUrl(text);
  if (!safe || safe.startsWith('/')) return '';
  try {
    const parsed = new URL(safe);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    if (!isSafePublicGameHost(parsed.hostname)) return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

async function checkGameUrlEmbeddable(rawUrl: string): Promise<{
  finalUrl: string;
  embeddable: boolean;
  reason: string;
  extractedTitle: string;
}> {
  const cleanUrl = extractGameUrl(rawUrl);
  if (!cleanUrl) {
    return {
      finalUrl: '',
      embeddable: false,
      reason: 'Please enter a valid public https:// game URL or <iframe> embed code.',
      extractedTitle: '',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch(cleanUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; ZavoraEmbedCheck/1.0)',
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
      },
    });
    const finalUrl = extractGameUrl(resp.url || cleanUrl) || cleanUrl;
    const xfo = (resp.headers.get('x-frame-options') || '').toLowerCase();
    const csp = (resp.headers.get('content-security-policy') || '').toLowerCase();
    let blockedByHeader = '';
    if (xfo.includes('deny') || xfo.includes('sameorigin')) {
      blockedByHeader = `X-Frame-Options: ${xfo.toUpperCase()}`;
    } else if (/frame-ancestors\s+([^;]+)/i.test(csp)) {
      const m = csp.match(/frame-ancestors\s+([^;]+)/i);
      const val = (m?.[1] || '').trim();
      if (val && !val.includes('*') && (val.includes("'none'") || val.includes("'self'"))) {
        blockedByHeader = 'Site policy blocks iframe embedding';
      }
    }

    let extractedTitle = '';
    let snippet = '';
    const ct = (resp.headers.get('content-type') || '').toLowerCase();
    if (ct.includes('text/html') && resp.body) {
      const reader = resp.body.getReader();
      const decoder = new TextDecoder('utf-8', { fatal: false });
      let bytes = 0;
      while (bytes < 48_000) {
        const { done, value } = await reader.read();
        if (done || !value) break;
        bytes += value.byteLength;
        snippet += decoder.decode(value, { stream: true });
      }
      reader.cancel().catch(() => {});
      const ogTitle = snippet.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']{1,80})["']/i);
      const docTitle = snippet.match(/<title[^>]*>([^<]{1,80})<\/title>/i);
      extractedTitle = (ogTitle?.[1] || docTitle?.[1] || '').replace(/\s+/g, ' ').trim().slice(0, 64);
    }

    if (blockedByHeader) {
      return {
        finalUrl,
        embeddable: false,
        reason: `${blockedByHeader} — users can still launch it using the open-in-new-tab button.`,
        extractedTitle,
      };
    }

    return {
      finalUrl,
      embeddable: true,
      reason: 'Ready to play directly inside chat!',
      extractedTitle,
    };
  } catch {
    return {
      finalUrl: cleanUrl,
      embeddable: true,
      reason: 'Saved (could not verify headers automatically — test inside chat after adding).',
      extractedTitle: '',
    };
  } finally {
    clearTimeout(timer);
  }
}

app.post('/api/admin/games/check-url', requireAdmin, async (req: AdminAuthedRequest, res) => {
  const raw = String(req.body?.url || '').trim();
  if (!raw) {
    res.status(400).json({ error: 'Paste a game URL or <iframe> embed code first.' });
    return;
  }
  const result = await checkGameUrlEmbeddable(raw);
  if (!result.finalUrl) {
    res.status(400).json({ error: result.reason });
    return;
  }
  res.json(result);
});

app.post('/api/admin/games/url', requireAdmin, async (req: AdminAuthedRequest, res) => {
  const rawInput = String(req.body?.url || '').trim();
  const safeUrl = extractGameUrl(rawInput);
  if (!safeUrl) {
    res.status(400).json({ error: 'Enter a valid public https:// game URL or <iframe> embed code.' });
    return;
  }

  let title = String(req.body?.title || '').trim().slice(0, 64);
  const emoji = String(req.body?.emoji || '🎮').trim().slice(0, 8) || '🎮';
  const description = String(req.body?.description || '').trim().slice(0, 200);
  const premiumOnly = Boolean(req.body?.premiumOnly);
  const enabled = req.body?.enabled !== false;

  const embedCheck = await checkGameUrlEmbeddable(safeUrl);
  const resolvedUrl = embedCheck.finalUrl || safeUrl;
  if (!title) {
    title = embedCheck.extractedTitle || (() => {
      try {
        return new URL(resolvedUrl).hostname.replace(/^www\./, '').slice(0, 48);
      } catch {
        return 'Web Game';
      }
    })();
  }

  const created = db.createUploadedGame({
    title,
    emoji,
    description,
    kind: 'url',
    externalUrl: resolvedUrl,
    fileSizeBytes: 0,
    enabled,
    premiumOnly,
  });
  db.logAudit(req.admin!.username, 'game.url.added', 'uploaded_game', created.id, title);
  realtime.broadcastConfigAndNotices();
  const { storedFilename: _s, ...pub } = created;
  res.status(201).json({ game: pub, embedCheck });
});

app.patch('/api/admin/games/:id', requireAdmin, (req: AdminAuthedRequest, res) => {
  const id = String(req.params.id || '').trim();
  const body = (req.body || {}) as Record<string, unknown>;
  const patch: Parameters<typeof db.updateUploadedGame>[1] = {};
  if (typeof body.title === 'string') patch.title = body.title;
  if (typeof body.emoji === 'string') patch.emoji = body.emoji;
  if (typeof body.description === 'string') patch.description = body.description;
  if (typeof body.enabled === 'boolean') patch.enabled = body.enabled;
  if (typeof body.premiumOnly === 'boolean') patch.premiumOnly = body.premiumOnly;
  if (typeof body.url === 'string') {
    const safeUrl = extractGameUrl(body.url.trim());
    if (!safeUrl) {
      res.status(400).json({ error: 'Enter a valid public https:// game URL or <iframe> embed code.' });
      return;
    }
    patch.externalUrl = safeUrl;
  }
  const updated = db.updateUploadedGame(id, patch);
  if (!updated) {
    res.status(404).json({ error: 'Game not found.' });
    return;
  }
  db.logAudit(req.admin!.username, 'game.updated', 'uploaded_game', id, Object.keys(patch).join(', '));
  realtime.broadcastConfigAndNotices();
  const { storedFilename: _s, ...pub } = updated;
  res.json({ game: pub });
});

app.delete('/api/admin/games/:id', requireAdmin, (req: AdminAuthedRequest, res) => {
  const id = String(req.params.id || '').trim();
  const removed = db.deleteUploadedGame(id);
  if (!removed) {
    res.status(404).json({ error: 'Game not found.' });
    return;
  }
  if (removed.storedFilename) {
    const safePath = resolveSafeGamePath(removed.storedFilename);
    if (safePath && fs.existsSync(safePath)) {
      try {
        fs.unlinkSync(safePath);
      } catch {
        // ignore cleanup error
      }
    }
  }
  db.logAudit(req.admin!.username, 'game.deleted', 'uploaded_game', id, removed.title);
  realtime.broadcastConfigAndNotices();
  res.json({ ok: true });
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
        (Boolean(req.headers.accept) &&
          !req.headers.accept!.includes('text/html') &&
          !req.headers.accept!.includes('*/*'))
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
