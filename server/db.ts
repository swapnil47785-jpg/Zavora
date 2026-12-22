import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import type {
  ActiveBanInfo,
  AdminAppealRecord,
  AdminAuditLog,
  AdminReportRecord,
  AdminSessionRecord,
  AdminStatsSummary,
  AdminSubscriptionPayment,
  AdminSupportTicket,
  AiHelpMessage,
  AiHelpSessionDetail,
  AiHelpSessionSummary,
  ChatGameItem,
  ChatGameType,
  NoticeItem,
  PublicSubscriptionStatus,
  SiteConfig,
  SubscriptionPlan,
  UploadedGameItem,
  UploadedGameKind,
} from '../shared/types.js';
import { shortSessionLabel } from './security.js';

const DEFAULT_CONFIG: SiteConfig = {
  siteEnabled: true,
  chatEnabled: true,
  matchmakingEnabled: true,
  maintenanceMode: false,
  maintenanceMessage:
    'ZAVORA is undergoing brief scheduled maintenance. Conversations will resume shortly.',
  siteName: 'ZAVORA',
  logoPreset: 'aperture',
  logoUrl: '',
  defaultTheme: 'light',
  accentColor: '#00F0FF',
  accentColorDark: '#00E5F5',
  heroHeadline: 'Calm, anonymous conversations without an account.',
  heroSubheadline:
    'Meet one real stranger at a time in a strictly text-only space. No profiles, no phone numbers, and no permanent chat history.',
  announcementBanner: '',
  officialWarning:
    'ZAVORA operates strictly as a web platform. We do not publish mobile apps on Google Play or the App Store.',
  allowRegionMatching: true,
  allowGenderFilter: true,
  defaultRegionCode: 'BD',
  defaultRegionName: 'Bangladesh',
  maxMessageLength: 0,
  rateLimitPerMinute: 0,
  sessionTtlMinutes: 120,
  requireAgeConfirm: true,
  autoFilterLinks: true,
  autoFilterPhones: true,
  autoFilterEmails: true,
  autoFilterHandles: true,
  bannedWords: [
    'cp',
    'kill yourself',
    'kys',
    'doxx',
    'blackmail',
    'scam link',
    'send nudes',
    'onlyfans',
    'crypto giveaway',
  ],
  reportRetentionDays: 90,
  autoBanEnabled: true,
  autoBanPermanent: true,
  autoBanWarningThreshold: 1,
  subscriptionEnabled: false,
  dailyFreeMessageLimit: 20,
  subscriptionAutoUnlock: true,
  bkashNumber: '',
  bkashInstructions:
    'Send Money (Personal) to the bKash number above, then enter your sender bKash number and Transaction ID (TrxID) below to unlock unlimited messaging.',
  subscriptionPlans: [
    { id: 'plan_7d', label: '7 Days Unlimited', days: 7, priceBdt: 50 },
    { id: 'plan_30d', label: '30 Days Unlimited', days: 30, priceBdt: 150 },
  ],
  aiHelpEnabled: true,
  aiAssistantName: 'ZAVORA Assistant',
  aiAssistantAvatar: '',
  aiAssistantGreeting:
    'Hello! I am your Help Center assistant. Ask me anything about chatting, safety, or subscriptions — and if you need admin action, I can forward your request for admin approval.',
  aiAssistantInstructions:
    'Be warm, brief, and helpful. Reply in the same language the user writes in (Bengali, Banglish, or English).',
  gamesEnabled: true,
  gamesPremiumOnly: false,
  icebreakersEnabled: true,
  icebreakersPremiumOnly: false,
  pollsEnabled: true,
  pollsPremiumOnly: false,
  chatGames: [
    {
      id: 'game_tictactoe',
      title: 'Tic-Tac-Toe',
      emoji: '❌',
      description: 'Classic 3×3 live grid duel with score & rematch.',
      type: 'tic_tac_toe',
      enabled: true,
      premiumOnly: false,
    },
    {
      id: 'game_rps',
      title: 'Rock Paper Scissors',
      emoji: '✊',
      description: 'Secret simultaneous pick, revealed together!',
      type: 'rps',
      enabled: true,
      premiumOnly: false,
    },
    {
      id: 'game_number',
      title: 'Lucky Number Duel',
      emoji: '🎲',
      description: 'Pick 1–10 — closest to the lucky number wins!',
      type: 'number_guess',
      enabled: true,
      premiumOnly: false,
    },
    {
      id: 'game_tod',
      title: 'Truth or Dare',
      emoji: '🎯',
      description: 'Fun, safe, anonymous Truth or Dare prompts.',
      type: 'truth_or_dare',
      enabled: true,
      premiumOnly: false,
      prompts: [
        'TRUTH: What is a tiny thing that instantly makes your day better?',
        'TRUTH: What is the funniest misunderstanding you have ever had?',
        'TRUTH: Which movie or song could you replay 100 times?',
        'TRUTH: What is one secret talent nobody knows about?',
        'TRUTH: If you could teleport anywhere right now, where would you go?',
        'DARE: Describe your mood right now using only 3 emojis.',
        'DARE: Send the weirdest harmless fun fact you know.',
        'DARE: Give your chat partner a completely random compliment.',
        'DARE: Type a 5-word story about today.',
        'DARE: Share your dream midnight snack.',
      ],
    },
    {
      id: 'game_wyr',
      title: 'Would You Rather',
      emoji: '⚖️',
      description: 'Vote privately — both choices reveal together!',
      type: 'would_you_rather',
      enabled: true,
      premiumOnly: false,
      prompts: [
        'Never use coffee/tea again | Never use late-night snacks again',
        'Travel to the future 50 years | Visit the past 50 years',
        'Only listen to music | Only watch movies',
        'Read minds for 1 day | Turn invisible for 1 day',
        'Rainy evening with books | Sunny morning at the beach',
        'Always be 10 mins early | Always be 10 mins late',
        'Free flights forever | Free favorite food forever',
      ],
    },
  ],
  serverShutdown: false,
  serverShutdownTitle: 'Server is temporarily shut down',
  serverShutdownMessage:
    'We are updating the website right now. Please check back shortly — access will reopen soon.',
  tickerEnabled: false,
  tickerText: '',
  tickerSpeed: 'normal',
  voiceWarningEnabled: true,
  adminAutoRecognize: true,
  adminProfileName: '',
  adminProfileNickname: '',
  adminAiTone: 'best_friend',
  adminAiLanguage: 'auto',
  adminProfileNotes: '',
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
  adminChatName: 'Admin',
  adminChatAvatar: '',
  adminChatShowName: true,
  adminChatShowVerified: true,
  adminChatShowAvatar: true,
};

export interface DbAdminUser {
  id: string;
  username: string;
  passwordHash: string;
  totpEnabled: boolean;
  totpSecret: string | null;
  recoveryCodesHash: string[];
  createdAt: string;
  lastLoginAt: string | null;
}

class ZavoraDatabase {
  public db: DatabaseSync;
  public dbPath: string;

  constructor() {
    const configuredPath = process.env.SQLITE_DB_PATH || './data/zavora.sqlite';
    this.dbPath = path.resolve(configuredPath);
    const dir = path.dirname(this.dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    this.db = new DatabaseSync(this.dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.migrate();
  }

  private migrate() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS site_config (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        config_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS visitor_sessions (
        id TEXT PRIMARY KEY,
        visitor_hash TEXT NOT NULL,
        ip_hash TEXT NOT NULL,
        country_code TEXT NOT NULL DEFAULT 'UN',
        country_name TEXT NOT NULL DEFAULT 'Global',
        first_visit TEXT NOT NULL,
        last_active TEXT NOT NULL,
        is_online INTEGER NOT NULL DEFAULT 0,
        conversation_count INTEGER NOT NULL DEFAULT 0,
        message_count INTEGER NOT NULL DEFAULT 0,
        warning_count INTEGER NOT NULL DEFAULT 0,
        report_count INTEGER NOT NULL DEFAULT 0,
        is_active INTEGER NOT NULL DEFAULT 1
      );
      CREATE INDEX IF NOT EXISTS idx_sessions_visitor ON visitor_sessions(visitor_hash);
      CREATE INDEX IF NOT EXISTS idx_sessions_last_active ON visitor_sessions(last_active);
      CREATE INDEX IF NOT EXISTS idx_sessions_ip ON visitor_sessions(ip_hash);

      CREATE TABLE IF NOT EXISTS conversations (
        id TEXT PRIMARY KEY,
        session_a TEXT NOT NULL,
        session_b TEXT NOT NULL,
        scope TEXT NOT NULL DEFAULT 'global',
        language TEXT NOT NULL DEFAULT 'any',
        started_at TEXT NOT NULL,
        ended_at TEXT,
        end_reason TEXT,
        duration_seconds INTEGER NOT NULL DEFAULT 0,
        message_count INTEGER NOT NULL DEFAULT 0,
        reported INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_conv_started ON conversations(started_at);

      CREATE TABLE IF NOT EXISTS message_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id TEXT NOT NULL,
        sender_session TEXT NOT NULL,
        recipient_session TEXT NOT NULL,
        created_at TEXT NOT NULL,
        blocked INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_msgev_created ON message_events(created_at);

      CREATE TABLE IF NOT EXISTS visit_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        visitor_hash TEXT NOT NULL,
        session_id TEXT NOT NULL,
        country_code TEXT NOT NULL DEFAULT 'UN',
        country_name TEXT NOT NULL DEFAULT 'Global',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_visit_created ON visit_events(created_at);

      CREATE TABLE IF NOT EXISTS reports (
        id TEXT PRIMARY KEY,
        conversation_id TEXT NOT NULL,
        reporter_session TEXT NOT NULL,
        reported_session TEXT NOT NULL,
        reason TEXT NOT NULL,
        details TEXT NOT NULL DEFAULT '',
        snapshot_json TEXT NOT NULL,
        message_count INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'open',
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        resolved_at TEXT,
        resolution_note TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status);

      CREATE TABLE IF NOT EXISTS bans (
        id TEXT PRIMARY KEY,
        session_id TEXT,
        ip_hash TEXT,
        visitor_hash TEXT,
        device_hash TEXT,
        reason TEXT NOT NULL,
        ban_type TEXT NOT NULL DEFAULT 'temporary',
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        expires_at TEXT,
        created_by TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_bans_active ON bans(active);

      CREATE TABLE IF NOT EXISTS flagged_users (
        id TEXT PRIMARY KEY,
        session_id TEXT NOT NULL,
        device_hash TEXT NOT NULL,
        ip_hash TEXT NOT NULL,
        visitor_hash TEXT NOT NULL,
        country_name TEXT NOT NULL DEFAULT 'Global',
        violation_count INTEGER NOT NULL DEFAULT 1,
        last_rule TEXT NOT NULL DEFAULT 'banned_word',
        last_reason TEXT NOT NULL DEFAULT '',
        last_excerpt TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'flagged',
        first_flagged_at TEXT NOT NULL,
        last_flagged_at TEXT NOT NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_flagged_device ON flagged_users(device_hash);
      CREATE INDEX IF NOT EXISTS idx_flagged_status ON flagged_users(status);

      CREATE TABLE IF NOT EXISTS daily_message_usage (
        device_hash TEXT NOT NULL,
        usage_date TEXT NOT NULL,
        count INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (device_hash, usage_date)
      );

      CREATE TABLE IF NOT EXISTS device_subscriptions (
        device_hash TEXT PRIMARY KEY,
        plan_id TEXT NOT NULL,
        plan_label TEXT NOT NULL,
        days INTEGER NOT NULL,
        price_bdt INTEGER NOT NULL,
        active INTEGER NOT NULL DEFAULT 1,
        started_at TEXT NOT NULL,
        expires_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS subscription_payments (
        id TEXT PRIMARY KEY,
        device_hash TEXT NOT NULL,
        session_id TEXT NOT NULL,
        plan_id TEXT NOT NULL,
        plan_label TEXT NOT NULL,
        days INTEGER NOT NULL,
        price_bdt INTEGER NOT NULL,
        sender_number TEXT NOT NULL,
        transaction_id TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'active',
        created_at TEXT NOT NULL,
        expires_at TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_subpay_created ON subscription_payments(created_at);
      CREATE INDEX IF NOT EXISTS idx_subpay_device ON subscription_payments(device_hash);

      CREATE TABLE IF NOT EXISTS ban_appeals (
        id TEXT PRIMARY KEY,
        ban_id TEXT NOT NULL,
        reason TEXT NOT NULL,
        contact_note TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL,
        reviewed_at TEXT,
        review_note TEXT
      );

      CREATE TABLE IF NOT EXISTS notices (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        body TEXT NOT NULL,
        notice_type TEXT NOT NULL DEFAULT 'center',
        audience TEXT NOT NULL DEFAULT 'all',
        severity TEXT NOT NULL DEFAULT 'info',
        published INTEGER NOT NULL DEFAULT 1,
        starts_at TEXT,
        expires_at TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS support_tickets (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        subject TEXT NOT NULL,
        message TEXT NOT NULL,
        reply_ref TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS admin_users (
        id TEXT PRIMARY KEY,
        username TEXT UNIQUE NOT NULL,
        password_hash TEXT NOT NULL,
        totp_enabled INTEGER NOT NULL DEFAULT 0,
        totp_secret TEXT,
        recovery_codes_json TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL,
        last_login_at TEXT
      );

      CREATE TABLE IF NOT EXISTS admin_sessions (
        token_hash TEXT PRIMARY KEY,
        admin_id TEXT NOT NULL,
        username TEXT NOT NULL,
        ip_hash TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        FOREIGN KEY (admin_id) REFERENCES admin_users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        admin_username TEXT NOT NULL,
        action TEXT NOT NULL,
        target_type TEXT NOT NULL,
        target_id TEXT NOT NULL DEFAULT '',
        metadata TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
    `);

    const existingConfig = this.db.prepare('SELECT id FROM site_config WHERE id = 1').get();
    if (!existingConfig) {
      this.db
        .prepare('INSERT INTO site_config (id, config_json, updated_at) VALUES (1, ?, ?)')
        .run(JSON.stringify(DEFAULT_CONFIG), new Date().toISOString());
    }

    const migrationCheck = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 1')
      .get();
    if (!migrationCheck) {
      this.db
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (1, ?)')
        .run(new Date().toISOString());
    }

    const migrationV2 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 2')
      .get();
    if (!migrationV2) {
      const cfgRow = this.db.prepare('SELECT config_json FROM site_config WHERE id = 1').get();
      if (cfgRow && typeof cfgRow.config_json === 'string') {
        try {
          const parsed = JSON.parse(cfgRow.config_json) as Partial<SiteConfig>;
          parsed.maxMessageLength = 0;
          parsed.rateLimitPerMinute = 0;
          this.db
            .prepare('UPDATE site_config SET config_json = ?, updated_at = ? WHERE id = 1')
            .run(JSON.stringify(parsed), new Date().toISOString());
        } catch {
          // ignore malformed config
        }
      }
      this.db
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (2, ?)')
        .run(new Date().toISOString());
    }

    const migrationV3 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 3')
      .get();
    if (!migrationV3) {
      const cols = this.db.prepare('PRAGMA table_info(bans)').all();
      const hasDeviceHash = cols.some((c) => String(c.name) === 'device_hash');
      if (!hasDeviceHash) {
        this.db.exec('ALTER TABLE bans ADD COLUMN device_hash TEXT;');
      }
      this.db
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (3, ?)')
        .run(new Date().toISOString());
    }

    const migrationV4 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 4')
      .get();
    if (!migrationV4) {
      this.db
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (4, ?)')
        .run(new Date().toISOString());
    }

    const migrationV5 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 5')
      .get();
    if (!migrationV5) {
      const vsCols = this.db.prepare('PRAGMA table_info(visitor_sessions)').all();
      const hasVsDeviceHash = vsCols.some((c) => String(c.name) === 'device_hash');
      if (!hasVsDeviceHash) {
        this.db.exec('ALTER TABLE visitor_sessions ADD COLUMN device_hash TEXT;');
      }
      this.db.exec('CREATE INDEX IF NOT EXISTS idx_vs_visitor ON visitor_sessions(visitor_hash);');
      this.db.exec('CREATE INDEX IF NOT EXISTS idx_vs_device ON visitor_sessions(device_hash);');
      this.db
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (5, ?)')
        .run(new Date().toISOString());
    }

    const migrationV6 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 6')
      .get();
    if (!migrationV6) {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS ai_help_sessions (
          id TEXT PRIMARY KEY,
          session_id TEXT NOT NULL,
          device_hash TEXT NOT NULL,
          country_name TEXT NOT NULL DEFAULT 'Unknown',
          status TEXT NOT NULL DEFAULT 'active',
          needs_permission INTEGER NOT NULL DEFAULT 0,
          permission_request TEXT NOT NULL DEFAULT '',
          admin_decision TEXT,
          admin_note TEXT NOT NULL DEFAULT '',
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_ai_help_device ON ai_help_sessions(device_hash);
        CREATE INDEX IF NOT EXISTS idx_ai_help_status ON ai_help_sessions(status);
        CREATE TABLE IF NOT EXISTS ai_help_messages (
          id TEXT PRIMARY KEY,
          chat_id TEXT NOT NULL,
          role TEXT NOT NULL,
          body TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_ai_help_msgs_chat ON ai_help_messages(chat_id);
      `);
      this.db
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (6, ?)')
        .run(new Date().toISOString());
    }

    const migrationV7 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 7')
      .get();
    if (!migrationV7) {
      const cfgRow = this.db.prepare('SELECT config_json FROM site_config WHERE id = 1').get();
      if (cfgRow && typeof cfgRow.config_json === 'string') {
        try {
          const parsed = JSON.parse(cfgRow.config_json) as Partial<SiteConfig>;
          if (typeof parsed.autoBanWarningThreshold !== 'number' || parsed.autoBanWarningThreshold >= 3) {
            parsed.autoBanWarningThreshold = 2;
          }
          parsed.autoBanEnabled = true;
          parsed.autoBanPermanent = true;
          this.db
            .prepare('UPDATE site_config SET config_json = ?, updated_at = ? WHERE id = 1')
            .run(JSON.stringify(parsed), new Date().toISOString());
        } catch {
          // ignore malformed config
        }
      }
      this.db
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (7, ?)')
        .run(new Date().toISOString());
    }

    const migrationV8 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 8')
      .get();
    if (!migrationV8) {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS admin_bypass_devices (
          device_hash TEXT PRIMARY KEY,
          username TEXT NOT NULL,
          created_at TEXT NOT NULL,
          expires_at TEXT NOT NULL
        );
      `);
      const cfgRow = this.db.prepare('SELECT config_json FROM site_config WHERE id = 1').get();
      if (cfgRow && typeof cfgRow.config_json === 'string') {
        try {
          const parsed = JSON.parse(cfgRow.config_json) as Partial<SiteConfig>;
          parsed.autoBanEnabled = true;
          parsed.autoBanPermanent = true;
          parsed.autoBanWarningThreshold = 1;
          if (typeof parsed.serverShutdown !== 'boolean') parsed.serverShutdown = false;
          if (typeof parsed.serverShutdownTitle !== 'string') {
            parsed.serverShutdownTitle = 'Server is temporarily shut down';
          }
          if (typeof parsed.serverShutdownMessage !== 'string') {
            parsed.serverShutdownMessage =
              'We are updating the website right now. Please check back shortly — access will reopen soon.';
          }
          if (typeof parsed.tickerEnabled !== 'boolean') parsed.tickerEnabled = false;
          if (typeof parsed.tickerText !== 'string') parsed.tickerText = '';
          if (!['slow', 'normal', 'fast'].includes(String(parsed.tickerSpeed))) {
            parsed.tickerSpeed = 'normal';
          }
          if (typeof parsed.voiceWarningEnabled !== 'boolean') parsed.voiceWarningEnabled = true;
          if (typeof parsed.adminAutoRecognize !== 'boolean') parsed.adminAutoRecognize = true;
          this.db
            .prepare('UPDATE site_config SET config_json = ?, updated_at = ? WHERE id = 1')
            .run(JSON.stringify(parsed), new Date().toISOString());
        } catch {
          // ignore malformed config
        }
      }
      this.db
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (8, ?)')
        .run(new Date().toISOString());
    }

    const migrationV9 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 9')
      .get();
    if (!migrationV9) {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS admin_private_ai_messages (
          id TEXT PRIMARY KEY,
          admin_username TEXT NOT NULL,
          role TEXT NOT NULL,
          kind TEXT NOT NULL DEFAULT 'chat',
          body TEXT NOT NULL,
          actions_json TEXT NOT NULL DEFAULT '[]',
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_admin_private_ai_user ON admin_private_ai_messages(admin_username, created_at);
      `);
      this.db
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (9, ?)')
        .run(new Date().toISOString());
    }

    const migrationV10 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 10')
      .get();
    if (!migrationV10) {
      const cfgRow = this.db.prepare('SELECT config_json FROM site_config WHERE id = 1').get();
      if (cfgRow && typeof cfgRow.config_json === 'string') {
        try {
          const parsed = JSON.parse(cfgRow.config_json) as Record<string, unknown>;
          if (typeof parsed.adminProfileName !== 'string') parsed.adminProfileName = '';
          if (typeof parsed.adminProfileNickname !== 'string') parsed.adminProfileNickname = '';
          if (!['best_friend', 'loyal_partner', 'respectful_assistant'].includes(String(parsed.adminAiTone))) {
            parsed.adminAiTone = 'best_friend';
          }
          if (!['auto', 'bn', 'banglish', 'en'].includes(String(parsed.adminAiLanguage))) {
            parsed.adminAiLanguage = 'auto';
          }
          if (typeof parsed.adminProfileNotes !== 'string') parsed.adminProfileNotes = '';
          this.db
            .prepare('UPDATE site_config SET config_json = ?, updated_at = ? WHERE id = 1')
            .run(JSON.stringify(parsed), new Date().toISOString());
        } catch {
          // ignore malformed config
        }
      }
      this.db
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (10, ?)')
        .run(new Date().toISOString());
    }

    const migrationV11 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 11')
      .get();
    if (!migrationV11) {
      this.db.exec(`
        CREATE TABLE IF NOT EXISTS uploaded_games (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          emoji TEXT NOT NULL DEFAULT '🎮',
          description TEXT NOT NULL DEFAULT '',
          kind TEXT NOT NULL DEFAULT 'apk',
          stored_filename TEXT NOT NULL DEFAULT '',
          external_url TEXT NOT NULL DEFAULT '',
          file_size_bytes INTEGER NOT NULL DEFAULT 0,
          download_count INTEGER NOT NULL DEFAULT 0,
          enabled INTEGER NOT NULL DEFAULT 1,
          premium_only INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_uploaded_games_enabled ON uploaded_games(enabled, created_at);
      `);
      const cfgRow = this.db.prepare('SELECT config_json FROM site_config WHERE id = 1').get();
      if (cfgRow && typeof cfgRow.config_json === 'string') {
        try {
          const parsed = JSON.parse(cfgRow.config_json) as Record<string, unknown>;
          // Lock the vivid electric aqua/cyan theme from the user's reference screenshot
          parsed.defaultTheme = 'light';
          parsed.accentColor = '#00F0FF';
          parsed.accentColorDark = '#00E5F5';
          if (typeof parsed.playableGamesEnabled !== 'boolean') parsed.playableGamesEnabled = true;
          if (typeof parsed.playableGamesPremiumOnly !== 'boolean') parsed.playableGamesPremiumOnly = false;
          if (typeof parsed.shareReminderEnabled !== 'boolean') parsed.shareReminderEnabled = true;
          if (typeof parsed.shareReminderThreshold !== 'number' || parsed.shareReminderThreshold < 2) {
            parsed.shareReminderThreshold = 8;
          }
          this.db
            .prepare('UPDATE site_config SET config_json = ?, updated_at = ? WHERE id = 1')
            .run(JSON.stringify(parsed), new Date().toISOString());
        } catch {
          // ignore malformed config
        }
      }
      this.db
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (11, ?)')
        .run(new Date().toISOString());
    }

    const migrationV12 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 12')
      .get();
    if (!migrationV12) {
      const cfgRow = this.db.prepare('SELECT config_json FROM site_config WHERE id = 1').get();
      if (cfgRow && typeof cfgRow.config_json === 'string') {
        try {
          const parsed = JSON.parse(cfgRow.config_json) as Record<string, unknown>;
          if (typeof parsed.adminChatName !== 'string') parsed.adminChatName = 'Admin';
          if (typeof parsed.adminChatAvatar !== 'string') parsed.adminChatAvatar = '';
          if (typeof parsed.adminChatShowName !== 'boolean') parsed.adminChatShowName = true;
          if (typeof parsed.adminChatShowVerified !== 'boolean') parsed.adminChatShowVerified = true;
          if (typeof parsed.adminChatShowAvatar !== 'boolean') parsed.adminChatShowAvatar = true;
          this.db
            .prepare('UPDATE site_config SET config_json = ?, updated_at = ? WHERE id = 1')
            .run(JSON.stringify(parsed), new Date().toISOString());
        } catch {
          // ignore malformed config
        }
      }
      this.db
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (12, ?)')
        .run(new Date().toISOString());
    }

    const migrationV13 = this.db
      .prepare('SELECT version FROM schema_migrations WHERE version = 13')
      .get();
    if (!migrationV13) {
      const cfgRow = this.db.prepare('SELECT config_json FROM site_config WHERE id = 1').get();
      if (cfgRow && typeof cfgRow.config_json === 'string') {
        try {
          const parsed = JSON.parse(cfgRow.config_json) as Record<string, unknown>;
          if (typeof parsed.shareEnabled !== 'boolean') parsed.shareEnabled = true;
          if (typeof parsed.shareLinkUrl !== 'string') parsed.shareLinkUrl = '';
          if (typeof parsed.sharePreviewTitle !== 'string') parsed.sharePreviewTitle = '';
          if (typeof parsed.sharePreviewDescription !== 'string') parsed.sharePreviewDescription = '';
          if (typeof parsed.sharePreviewImage !== 'string') parsed.sharePreviewImage = '';
          if (typeof parsed.shareVoiceText !== 'string') parsed.shareVoiceText = '';
          this.db
            .prepare('UPDATE site_config SET config_json = ?, updated_at = ? WHERE id = 1')
            .run(JSON.stringify(parsed), new Date().toISOString());
        } catch {
          // ignore malformed config
        }
      }
      this.db
        .prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (13, ?)')
        .run(new Date().toISOString());
    }

    // Reset stale online flags on server boot and run retention cleanup
    this.db.prepare('UPDATE visitor_sessions SET is_online = 0').run();
    this.runRetentionCleanup();
  }

  getConfig(): SiteConfig {
    const row = this.db.prepare('SELECT config_json FROM site_config WHERE id = 1').get();
    if (!row || typeof row.config_json !== 'string') return { ...DEFAULT_CONFIG };
    try {
      const parsed = JSON.parse(row.config_json) as Partial<SiteConfig>;
      return { ...DEFAULT_CONFIG, ...parsed };
    } catch {
      return { ...DEFAULT_CONFIG };
    }
  }

  getConfigUpdatedAt(): string {
    const row = this.db.prepare('SELECT updated_at FROM site_config WHERE id = 1').get();
    return row && typeof row.updated_at === 'string' ? row.updated_at : '';
  }

  updateConfig(patch: Partial<SiteConfig>): SiteConfig {
    const current = this.getConfig();
    const merged: SiteConfig = {
      ...current,
      ...patch,
      bannedWords: Array.isArray(patch.bannedWords)
        ? patch.bannedWords.map((w) => String(w).trim()).filter(Boolean).slice(0, 500)
        : current.bannedWords,
      maxMessageLength: (() => {
        const val = Number(patch.maxMessageLength ?? current.maxMessageLength);
        return !Number.isFinite(val) || val <= 0 ? 0 : Math.min(100000, Math.max(20, Math.floor(val)));
      })(),
      rateLimitPerMinute: (() => {
        const val = Number(patch.rateLimitPerMinute ?? current.rateLimitPerMinute);
        return !Number.isFinite(val) || val <= 0 ? 0 : Math.min(10000, Math.max(1, Math.floor(val)));
      })(),
      sessionTtlMinutes: Math.min(1440, Math.max(15, Number(patch.sessionTtlMinutes ?? current.sessionTtlMinutes))),
      reportRetentionDays: Math.min(365, Math.max(7, Number(patch.reportRetentionDays ?? current.reportRetentionDays))),
      autoBanWarningThreshold: Math.min(20, Math.max(1, Number(patch.autoBanWarningThreshold ?? current.autoBanWarningThreshold))),
      dailyFreeMessageLimit: Math.min(100000, Math.max(1, Math.floor(Number(patch.dailyFreeMessageLimit ?? current.dailyFreeMessageLimit) || 20))),
      bkashNumber: String(patch.bkashNumber ?? current.bkashNumber).trim().slice(0, 32),
      bkashInstructions: String(patch.bkashInstructions ?? current.bkashInstructions).trim().slice(0, 600),
      subscriptionPlans: Array.isArray(patch.subscriptionPlans)
        ? patch.subscriptionPlans
            .map((p, idx): SubscriptionPlan | null => {
              const label = String(p?.label || '').trim().slice(0, 60);
              const days = Math.max(1, Math.min(3650, Math.floor(Number(p?.days || 0))));
              const priceBdt = Math.max(1, Math.min(100000, Math.floor(Number(p?.priceBdt || 0))));
              if (!label || !Number.isFinite(days) || !Number.isFinite(priceBdt)) return null;
              const id = String(p?.id || `plan_${days}d_${idx}`).trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || `plan_${idx}`;
              return { id, label, days, priceBdt };
            })
            .filter((p): p is SubscriptionPlan => p !== null)
            .slice(0, 8)
        : current.subscriptionPlans,
      chatGames: Array.isArray(patch.chatGames)
        ? patch.chatGames
            .map((g, idx): ChatGameItem | null => {
              const allowedTypes: ChatGameType[] = [
                'tic_tac_toe',
                'rps',
                'number_guess',
                'truth_or_dare',
                'would_you_rather',
                'custom_prompt',
              ];
              const title = String(g?.title || '').trim().slice(0, 48);
              const type = allowedTypes.includes(g?.type as ChatGameType)
                ? (g.type as ChatGameType)
                : 'custom_prompt';
              if (!title) return null;
              const rawId = String(g?.id || `game_${Date.now()}_${idx}`)
                .trim()
                .replace(/[^a-zA-Z0-9_-]/g, '')
                .slice(0, 40);
              const prompts = Array.isArray(g?.prompts)
                ? g.prompts
                    .map((p) => String(p || '').trim().slice(0, 220))
                    .filter(Boolean)
                    .slice(0, 60)
                : undefined;
              return {
                id: rawId || `game_${idx}`,
                title,
                emoji: String(g?.emoji || '🎮').trim().slice(0, 8) || '🎮',
                description: String(g?.description || '').trim().slice(0, 120),
                type,
                enabled: g?.enabled !== false,
                premiumOnly: Boolean(g?.premiumOnly),
                ...(prompts && prompts.length > 0 ? { prompts } : {}),
              };
            })
            .filter((g): g is ChatGameItem => g !== null)
            .slice(0, 30)
        : current.chatGames,
      serverShutdown:
        typeof patch.serverShutdown === 'boolean' ? patch.serverShutdown : current.serverShutdown,
      serverShutdownTitle: String(patch.serverShutdownTitle ?? current.serverShutdownTitle)
        .trim()
        .slice(0, 120),
      serverShutdownMessage: String(patch.serverShutdownMessage ?? current.serverShutdownMessage)
        .trim()
        .slice(0, 600),
      tickerEnabled:
        typeof patch.tickerEnabled === 'boolean' ? patch.tickerEnabled : current.tickerEnabled,
      tickerText: String(patch.tickerText ?? current.tickerText).trim().slice(0, 500),
      tickerSpeed:
        patch.tickerSpeed === 'slow' || patch.tickerSpeed === 'normal' || patch.tickerSpeed === 'fast'
          ? patch.tickerSpeed
          : current.tickerSpeed,
      voiceWarningEnabled:
        typeof patch.voiceWarningEnabled === 'boolean'
          ? patch.voiceWarningEnabled
          : current.voiceWarningEnabled,
      adminAutoRecognize:
        typeof patch.adminAutoRecognize === 'boolean'
          ? patch.adminAutoRecognize
          : current.adminAutoRecognize,
      adminProfileName: String(patch.adminProfileName ?? current.adminProfileName ?? '')
        .trim()
        .slice(0, 60),
      adminProfileNickname: String(patch.adminProfileNickname ?? current.adminProfileNickname ?? '')
        .trim()
        .slice(0, 40),
      adminAiTone:
        patch.adminAiTone === 'best_friend' ||
        patch.adminAiTone === 'loyal_partner' ||
        patch.adminAiTone === 'respectful_assistant'
          ? patch.adminAiTone
          : current.adminAiTone || 'best_friend',
      adminAiLanguage:
        patch.adminAiLanguage === 'auto' ||
        patch.adminAiLanguage === 'bn' ||
        patch.adminAiLanguage === 'banglish' ||
        patch.adminAiLanguage === 'en'
          ? patch.adminAiLanguage
          : current.adminAiLanguage || 'auto',
      adminProfileNotes: String(patch.adminProfileNotes ?? current.adminProfileNotes ?? '')
        .trim()
        .slice(0, 1200),
      playableGamesEnabled:
        typeof patch.playableGamesEnabled === 'boolean'
          ? patch.playableGamesEnabled
          : current.playableGamesEnabled !== false,
      playableGamesPremiumOnly:
        typeof patch.playableGamesPremiumOnly === 'boolean'
          ? patch.playableGamesPremiumOnly
          : Boolean(current.playableGamesPremiumOnly),
      shareEnabled:
        typeof patch.shareEnabled === 'boolean'
          ? patch.shareEnabled
          : current.shareEnabled !== false,
      shareLinkUrl: String(patch.shareLinkUrl ?? current.shareLinkUrl ?? '')
        .trim()
        .slice(0, 400),
      sharePreviewTitle: String(patch.sharePreviewTitle ?? current.sharePreviewTitle ?? '')
        .trim()
        .slice(0, 90),
      sharePreviewDescription: String(
        patch.sharePreviewDescription ?? current.sharePreviewDescription ?? ''
      )
        .trim()
        .slice(0, 220),
      sharePreviewImage: String(patch.sharePreviewImage ?? current.sharePreviewImage ?? '')
        .trim()
        .slice(0, 400),
      shareVoiceText: String(patch.shareVoiceText ?? current.shareVoiceText ?? '')
        .trim()
        .slice(0, 400),
      shareReminderEnabled:
        typeof patch.shareReminderEnabled === 'boolean'
          ? patch.shareReminderEnabled
          : current.shareReminderEnabled !== false,
      shareReminderThreshold: Math.min(
        100,
        Math.max(2, Math.floor(Number(patch.shareReminderThreshold ?? current.shareReminderThreshold ?? 8) || 8))
      ),
      adminChatName: String(patch.adminChatName ?? current.adminChatName ?? 'Admin')
        .trim()
        .slice(0, 40),
      adminChatAvatar: String(patch.adminChatAvatar ?? current.adminChatAvatar ?? ''),
      adminChatShowName:
        typeof patch.adminChatShowName === 'boolean'
          ? patch.adminChatShowName
          : current.adminChatShowName !== false,
      adminChatShowVerified:
        typeof patch.adminChatShowVerified === 'boolean'
          ? patch.adminChatShowVerified
          : current.adminChatShowVerified !== false,
      adminChatShowAvatar:
        typeof patch.adminChatShowAvatar === 'boolean'
          ? patch.adminChatShowAvatar
          : current.adminChatShowAvatar !== false,
    };
    this.db
      .prepare('UPDATE site_config SET config_json = ?, updated_at = ? WHERE id = 1')
      .run(JSON.stringify(merged), new Date().toISOString());
    try {
      this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {
      try {
        this.db.exec('PRAGMA wal_checkpoint(FULL);');
      } catch {
        // ignore if checkpoint is temporarily busy
      }
    }
    return merged;
  }

  upsertVisitorSession(params: {
    sessionId: string;
    visitorHash: string;
    deviceHash?: string;
    ipHash: string;
    countryCode: string;
    countryName: string;
    recordVisit: boolean;
  }) {
    const now = new Date().toISOString();
    const existing = this.db
      .prepare('SELECT id FROM visitor_sessions WHERE id = ?')
      .get(params.sessionId);

    if (!existing) {
      this.db
        .prepare(
          `INSERT INTO visitor_sessions (id, visitor_hash, device_hash, ip_hash, country_code, country_name, first_visit, last_active, is_online)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)`
        )
        .run(
          params.sessionId,
          params.visitorHash,
          params.deviceHash || null,
          params.ipHash,
          params.countryCode,
          params.countryName,
          now,
          now
        );
    } else {
      this.db
        .prepare(
          `UPDATE visitor_sessions
           SET last_active = ?, ip_hash = ?, visitor_hash = ?,
               device_hash = COALESCE(?, device_hash),
               country_code = ?, country_name = ?
           WHERE id = ?`
        )
        .run(
          now,
          params.ipHash,
          params.visitorHash,
          params.deviceHash || null,
          params.countryCode,
          params.countryName,
          params.sessionId
        );
    }

    if (params.recordVisit) {
      this.db
        .prepare(
          `INSERT INTO visit_events (visitor_hash, session_id, country_code, country_name, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(params.visitorHash, params.sessionId, params.countryCode, params.countryName, now);
    }
  }

  setSessionOnline(sessionId: string, online: boolean) {
    this.db
      .prepare('UPDATE visitor_sessions SET is_online = ?, last_active = ? WHERE id = ?')
      .run(online ? 1 : 0, new Date().toISOString(), sessionId);
  }

  touchSession(sessionId: string) {
    this.db
      .prepare('UPDATE visitor_sessions SET last_active = ? WHERE id = ?')
      .run(new Date().toISOString(), sessionId);
  }

  incrementSessionWarning(sessionId: string): number {
    this.db
      .prepare('UPDATE visitor_sessions SET warning_count = warning_count + 1 WHERE id = ?')
      .run(sessionId);
    const row = this.db
      .prepare('SELECT warning_count FROM visitor_sessions WHERE id = ?')
      .get(sessionId);
    return Number(row?.warning_count || 0);
  }

  createConversation(id: string, sessionA: string, sessionB: string, scope: string, language: string) {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO conversations (id, session_a, session_b, scope, language, started_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(id, sessionA, sessionB, scope, language, now);
    this.db
      .prepare('UPDATE visitor_sessions SET conversation_count = conversation_count + 1 WHERE id IN (?, ?)')
      .run(sessionA, sessionB);
  }

  recordMessageEvent(conversationId: string, sender: string, recipient: string, blocked: boolean) {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO message_events (conversation_id, sender_session, recipient_session, created_at, blocked)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(conversationId, sender, recipient, now, blocked ? 1 : 0);

    if (!blocked) {
      this.db
        .prepare('UPDATE conversations SET message_count = message_count + 1 WHERE id = ?')
        .run(conversationId);
      this.db
        .prepare('UPDATE visitor_sessions SET message_count = message_count + 1, last_active = ? WHERE id = ?')
        .run(now, sender);
    }
  }

  endConversation(conversationId: string, reason: 'ended' | 'skipped' | 'disconnected' | 'reported' | 'admin_closed') {
    const row = this.db
      .prepare('SELECT started_at, ended_at FROM conversations WHERE id = ?')
      .get(conversationId);
    if (!row || row.ended_at) return;
    const nowMs = Date.now();
    const startMs = Date.parse(String(row.started_at)) || nowMs;
    const durationSeconds = Math.max(0, Math.round((nowMs - startMs) / 1000));
    this.db
      .prepare('UPDATE conversations SET ended_at = ?, end_reason = ?, duration_seconds = ? WHERE id = ?')
      .run(new Date(nowMs).toISOString(), reason, durationSeconds, conversationId);
  }

  getActiveBan(params: {
    sessionId?: string;
    ipHash?: string;
    visitorHash?: string;
    deviceHash?: string;
  }): ActiveBanInfo | null {
    const now = new Date().toISOString();
    // Auto-expire past temporary bans
    this.db
      .prepare(
        `UPDATE bans SET active = 0
         WHERE active = 1 AND ban_type = 'temporary' AND expires_at IS NOT NULL AND expires_at <= ?`
      )
      .run(now);

    const conditions: string[] = [];
    const args: unknown[] = [];
    if (params.sessionId) {
      conditions.push('session_id = ?');
      args.push(params.sessionId);
    }
    if (params.ipHash) {
      conditions.push('ip_hash = ?');
      args.push(params.ipHash);
    }
    if (params.visitorHash) {
      conditions.push('visitor_hash = ?');
      args.push(params.visitorHash);
    }
    if (params.deviceHash) {
      conditions.push('device_hash = ?');
      args.push(params.deviceHash);
    }
    if (conditions.length === 0) return null;

    const row = this.db
      .prepare(
        `SELECT id, reason, ban_type, expires_at, created_at
         FROM bans
         WHERE active = 1 AND (${conditions.join(' OR ')})
         ORDER BY created_at DESC LIMIT 1`
      )
      .get(...args);

    if (!row) return null;
    return {
      banId: String(row.id),
      reason: String(row.reason),
      banType: row.ban_type === 'permanent' ? 'permanent' : 'temporary',
      expiresAt: row.expires_at ? String(row.expires_at) : null,
      createdAt: String(row.created_at),
    };
  }

  createBan(params: {
    sessionId?: string | null;
    ipHash?: string | null;
    visitorHash?: string | null;
    deviceHash?: string | null;
    reason: string;
    banType: 'temporary' | 'permanent';
    durationHours?: number;
    createdBy: string;
  }): ActiveBanInfo {
    const id = `BAN-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const now = new Date();
    const expiresAt =
      params.banType === 'temporary'
        ? new Date(now.getTime() + Math.max(1, params.durationHours || 24) * 3600 * 1000).toISOString()
        : null;

    this.db
      .prepare(
        `INSERT INTO bans (id, session_id, ip_hash, visitor_hash, device_hash, reason, ban_type, active, created_at, expires_at, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
      )
      .run(
        id,
        params.sessionId || null,
        params.ipHash || null,
        params.visitorHash || null,
        params.deviceHash || null,
        params.reason,
        params.banType,
        now.toISOString(),
        expiresAt,
        params.createdBy
      );

    if (params.deviceHash) {
      this.db
        .prepare("UPDATE flagged_users SET status = 'banned' WHERE device_hash = ?")
        .run(params.deviceHash);
    }

    return {
      banId: id,
      reason: params.reason,
      banType: params.banType,
      expiresAt,
      createdAt: now.toISOString(),
    };
  }

  recordFlaggedUser(params: {
    sessionId: string;
    deviceHash: string;
    ipHash: string;
    visitorHash: string;
    countryName: string;
    rule: string;
    reason: string;
    excerpt: string;
  }): number {
    const now = new Date().toISOString();
    const existing = this.db
      .prepare('SELECT id, violation_count FROM flagged_users WHERE device_hash = ?')
      .get(params.deviceHash);

    if (existing) {
      const nextCount = Number(existing.violation_count || 0) + 1;
      this.db
        .prepare(
          `UPDATE flagged_users
           SET session_id = ?, ip_hash = ?, visitor_hash = ?, country_name = ?,
               violation_count = ?, last_rule = ?, last_reason = ?, last_excerpt = ?,
               status = CASE WHEN status = 'banned' THEN 'banned' ELSE 'flagged' END,
               last_flagged_at = ?
           WHERE device_hash = ?`
        )
        .run(
          params.sessionId,
          params.ipHash,
          params.visitorHash,
          params.countryName,
          nextCount,
          params.rule,
          params.reason.slice(0, 260),
          params.excerpt.slice(0, 180),
          now,
          params.deviceHash
        );
      return nextCount;
    }

    const id = `FLG-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    this.db
      .prepare(
        `INSERT INTO flagged_users (id, session_id, device_hash, ip_hash, visitor_hash, country_name, violation_count, last_rule, last_reason, last_excerpt, status, first_flagged_at, last_flagged_at)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, 'flagged', ?, ?)`
      )
      .run(
        id,
        params.sessionId,
        params.deviceHash,
        params.ipHash,
        params.visitorHash,
        params.countryName,
        params.rule,
        params.reason.slice(0, 260),
        params.excerpt.slice(0, 180),
        now,
        now
      );
    return 1;
  }

  getFlaggedUsers() {
    const rows = this.db
      .prepare('SELECT * FROM flagged_users ORDER BY CASE status WHEN \'flagged\' THEN 0 WHEN \'banned\' THEN 1 ELSE 2 END, last_flagged_at DESC LIMIT 200')
      .all();

    return rows.map((r) => {
      const deviceHash = String(r.device_hash);
      const ipHash = String(r.ip_hash);
      const visitorHash = String(r.visitor_hash);
      const sessionId = String(r.session_id);
      const ban = this.getActiveBan({ sessionId, ipHash, visitorHash, deviceHash });
      return {
        id: String(r.id),
        sessionId,
        sessionShort: shortSessionLabel(sessionId),
        deviceShort: `dev_${deviceHash.slice(0, 8)}`,
        deviceHash,
        ipHash,
        visitorHash,
        countryName: String(r.country_name || 'Global'),
        violationCount: Number(r.violation_count || 1),
        lastRule: String(r.last_rule || 'banned_word'),
        lastReason: String(r.last_reason || ''),
        lastExcerpt: String(r.last_excerpt || ''),
        status: (ban ? 'banned' : String(r.status || 'flagged')) as 'flagged' | 'banned' | 'cleared',
        banId: ban?.banId || null,
        firstFlaggedAt: String(r.first_flagged_at),
        lastFlaggedAt: String(r.last_flagged_at),
      };
    });
  }

  getFlaggedUserById(id: string) {
    const r = this.db.prepare('SELECT * FROM flagged_users WHERE id = ?').get(id);
    if (!r) return null;
    return {
      id: String(r.id),
      sessionId: String(r.session_id),
      deviceHash: String(r.device_hash),
      ipHash: String(r.ip_hash),
      visitorHash: String(r.visitor_hash),
    };
  }

  clearFlaggedUser(id: string) {
    this.db.prepare("UPDATE flagged_users SET status = 'cleared' WHERE id = ?").run(id);
  }

  liftBansForFlaggedUser(id: string) {
    const row = this.getFlaggedUserById(id);
    if (!row) return;
    this.db
      .prepare('UPDATE bans SET active = 0 WHERE device_hash = ? OR visitor_hash = ? OR ip_hash = ? OR session_id = ?')
      .run(row.deviceHash, row.visitorHash, row.ipHash, row.sessionId);
    this.db.prepare("UPDATE flagged_users SET status = 'cleared' WHERE id = ?").run(id);
  }

  getDeviceHashForSession(sessionId: string): string | null {
    const vsRow = this.db
      .prepare('SELECT device_hash FROM visitor_sessions WHERE id = ? AND device_hash IS NOT NULL AND device_hash != \'\' LIMIT 1')
      .get(sessionId);
    if (vsRow && vsRow.device_hash) return String(vsRow.device_hash);
    const flaggedRow = this.db
      .prepare('SELECT device_hash FROM flagged_users WHERE session_id = ? ORDER BY last_flagged_at DESC LIMIT 1')
      .get(sessionId);
    if (flaggedRow && flaggedRow.device_hash) return String(flaggedRow.device_hash);
    const banRow = this.db
      .prepare('SELECT device_hash FROM bans WHERE session_id = ? AND device_hash IS NOT NULL AND device_hash != \'\' ORDER BY created_at DESC LIMIT 1')
      .get(sessionId);
    return banRow && banRow.device_hash ? String(banRow.device_hash) : null;
  }

  liftBansForSession(sessionId: string) {
    const session = this.db
      .prepare('SELECT ip_hash, visitor_hash, device_hash FROM visitor_sessions WHERE id = ?')
      .get(sessionId);
    const deviceHash =
      (session && session.device_hash ? String(session.device_hash) : null) ||
      this.getDeviceHashForSession(sessionId);
    if (session && deviceHash) {
      this.db
        .prepare('UPDATE bans SET active = 0 WHERE session_id = ? OR visitor_hash = ? OR ip_hash = ? OR device_hash = ?')
        .run(sessionId, session.visitor_hash, session.ip_hash, deviceHash);
      this.db.prepare("UPDATE flagged_users SET status = 'cleared' WHERE device_hash = ?").run(deviceHash);
    } else if (session) {
      this.db
        .prepare('UPDATE bans SET active = 0 WHERE session_id = ? OR visitor_hash = ? OR ip_hash = ?')
        .run(sessionId, session.visitor_hash, session.ip_hash);
      this.db.prepare("UPDATE flagged_users SET status = 'cleared' WHERE session_id = ?").run(sessionId);
    } else {
      this.db.prepare('UPDATE bans SET active = 0 WHERE session_id = ?').run(sessionId);
      this.db.prepare("UPDATE flagged_users SET status = 'cleared' WHERE session_id = ?").run(sessionId);
    }
  }

  liftBanById(banId: string) {
    const ban = this.db.prepare('SELECT device_hash, session_id FROM bans WHERE id = ?').get(banId);
    this.db.prepare('UPDATE bans SET active = 0 WHERE id = ?').run(banId);
    if (ban?.device_hash) {
      this.db.prepare("UPDATE flagged_users SET status = 'cleared' WHERE device_hash = ?").run(String(ban.device_hash));
    } else if (ban?.session_id) {
      this.db.prepare("UPDATE flagged_users SET status = 'cleared' WHERE session_id = ?").run(String(ban.session_id));
    }
  }

  createReport(params: {
    conversationId: string;
    reporterSession: string;
    reportedSession: string;
    reason: string;
    details: string;
    snapshot: { senderRole: 'reporter' | 'reported'; body: string; createdAt: number }[];
  }): string {
    const id = `RPT-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const config = this.getConfig();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + config.reportRetentionDays * 86400 * 1000).toISOString();
    const trimmed = params.snapshot.slice(-50);

    this.db
      .prepare(
        `INSERT INTO reports (id, conversation_id, reporter_session, reported_session, reason, details, snapshot_json, message_count, status, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`
      )
      .run(
        id,
        params.conversationId,
        params.reporterSession,
        params.reportedSession,
        params.reason,
        params.details.slice(0, 600),
        JSON.stringify(trimmed),
        trimmed.length,
        now.toISOString(),
        expiresAt
      );

    this.db
      .prepare('UPDATE conversations SET reported = 1 WHERE id = ?')
      .run(params.conversationId);
    this.db
      .prepare('UPDATE visitor_sessions SET report_count = report_count + 1 WHERE id = ?')
      .run(params.reportedSession);

    return id;
  }

  getActiveNotices(audienceFilter?: 'all' | 'active_chat'): NoticeItem[] {
    const now = new Date().toISOString();
    const rows = this.db
      .prepare(
        `SELECT * FROM notices
         WHERE published = 1
           AND (starts_at IS NULL OR starts_at = '' OR starts_at <= ?)
           AND (expires_at IS NULL OR expires_at = '' OR expires_at > ?)
         ORDER BY created_at DESC`
      )
      .all(now, now);

    return rows
      .map(this.mapNoticeRow)
      .filter((n) => (audienceFilter ? n.audience === audienceFilter || n.audience === 'all' : true));
  }

  getAllNotices(): NoticeItem[] {
    const rows = this.db.prepare('SELECT * FROM notices ORDER BY created_at DESC').all();
    return rows.map(this.mapNoticeRow);
  }

  private mapNoticeRow(row: Record<string, unknown>): NoticeItem {
    return {
      id: String(row.id),
      title: String(row.title),
      body: String(row.body),
      noticeType: (row.notice_type as NoticeItem['noticeType']) || 'center',
      audience: (row.audience as NoticeItem['audience']) || 'all',
      severity: (row.severity as NoticeItem['severity']) || 'info',
      published: Number(row.published) === 1,
      startsAt: row.starts_at ? String(row.starts_at) : null,
      expiresAt: row.expires_at ? String(row.expires_at) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  upsertNotice(input: Partial<NoticeItem> & { title: string; body: string }): NoticeItem {
    const now = new Date().toISOString();
    if (input.id) {
      this.db
        .prepare(
          `UPDATE notices
           SET title = ?, body = ?, notice_type = ?, audience = ?, severity = ?, published = ?, starts_at = ?, expires_at = ?, updated_at = ?
           WHERE id = ?`
        )
        .run(
          input.title.slice(0, 140),
          input.body.slice(0, 2000),
          input.noticeType || 'center',
          input.audience || 'all',
          input.severity || 'info',
          input.published === false ? 0 : 1,
          input.startsAt || null,
          input.expiresAt || null,
          now,
          input.id
        );
      const updated = this.db.prepare('SELECT * FROM notices WHERE id = ?').get(input.id);
      if (updated) return this.mapNoticeRow(updated);
    }

    const id = `NTC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    this.db
      .prepare(
        `INSERT INTO notices (id, title, body, notice_type, audience, severity, published, starts_at, expires_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        id,
        input.title.slice(0, 140),
        input.body.slice(0, 2000),
        input.noticeType || 'center',
        input.audience || 'all',
        input.severity || 'info',
        input.published === false ? 0 : 1,
        input.startsAt || null,
        input.expiresAt || null,
        now,
        now
      );
    const created = this.db.prepare('SELECT * FROM notices WHERE id = ?').get(id);
    return this.mapNoticeRow(created!);
  }

  deleteNotice(id: string) {
    this.db.prepare('DELETE FROM notices WHERE id = ?').run(id);
  }

  createAppeal(banId: string, reason: string, contactNote: string): string {
    const id = `APL-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    this.db
      .prepare(
        `INSERT INTO ban_appeals (id, ban_id, reason, contact_note, status, created_at)
         VALUES (?, ?, ?, ?, 'pending', ?)`
      )
      .run(id, banId.trim().toUpperCase(), reason.slice(0, 1200), contactNote.slice(0, 200), new Date().toISOString());
    return id;
  }

  getAppeals(): AdminAppealRecord[] {
    const rows = this.db.prepare('SELECT * FROM ban_appeals ORDER BY created_at DESC LIMIT 200').all();
    return rows.map((r) => ({
      id: String(r.id),
      banId: String(r.ban_id),
      reason: String(r.reason),
      contactNote: String(r.contact_note || ''),
      status: (r.status as AdminAppealRecord['status']) || 'pending',
      createdAt: String(r.created_at),
      reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
      reviewNote: r.review_note ? String(r.review_note) : null,
    }));
  }

  reviewAppeal(id: string, status: 'approved' | 'rejected', note: string) {
    const appeal = this.db.prepare('SELECT ban_id FROM ban_appeals WHERE id = ?').get(id);
    if (!appeal) return false;
    this.db
      .prepare('UPDATE ban_appeals SET status = ?, reviewed_at = ?, review_note = ? WHERE id = ?')
      .run(status, new Date().toISOString(), note.slice(0, 400), id);
    if (status === 'approved') {
      this.liftBanById(String(appeal.ban_id));
    }
    return true;
  }

  createSupportTicket(category: string, subject: string, message: string): { id: string; replyRef: string } {
    const id = `SUP-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const replyRef = crypto.randomBytes(3).toString('hex').toUpperCase();
    this.db
      .prepare(
        `INSERT INTO support_tickets (id, category, subject, message, reply_ref, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'open', ?)`
      )
      .run(id, category.slice(0, 60), subject.slice(0, 140), message.slice(0, 2000), replyRef, new Date().toISOString());
    return { id, replyRef };
  }

  getSupportTickets(): AdminSupportTicket[] {
    const rows = this.db.prepare('SELECT * FROM support_tickets ORDER BY created_at DESC LIMIT 200').all();
    return rows.map((r) => ({
      id: String(r.id),
      category: String(r.category),
      subject: String(r.subject),
      message: String(r.message),
      replyRef: String(r.reply_ref),
      status: r.status === 'resolved' ? 'resolved' : 'open',
      createdAt: String(r.created_at),
    }));
  }

  resolveSupportTicket(id: string, status: 'open' | 'resolved') {
    this.db.prepare('UPDATE support_tickets SET status = ? WHERE id = ?').run(status, id);
  }

  // Admin accounts
  countAdmins(): number {
    const row = this.db.prepare('SELECT COUNT(*) as cnt FROM admin_users').get();
    return Number(row?.cnt || 0);
  }

  getAdminByUsername(username: string): DbAdminUser | null {
    const row = this.db
      .prepare('SELECT * FROM admin_users WHERE lower(username) = lower(?)')
      .get(username.trim());
    return row ? this.mapAdminRow(row) : null;
  }

  getAdminById(id: string): DbAdminUser | null {
    const row = this.db.prepare('SELECT * FROM admin_users WHERE id = ?').get(id);
    return row ? this.mapAdminRow(row) : null;
  }

  private mapAdminRow(row: Record<string, unknown>): DbAdminUser {
    let codes: string[] = [];
    try {
      codes = JSON.parse(String(row.recovery_codes_json || '[]'));
    } catch {
      codes = [];
    }
    return {
      id: String(row.id),
      username: String(row.username),
      passwordHash: String(row.password_hash),
      totpEnabled: Number(row.totp_enabled) === 1,
      totpSecret: row.totp_secret ? String(row.totp_secret) : null,
      recoveryCodesHash: Array.isArray(codes) ? codes : [],
      createdAt: String(row.created_at),
      lastLoginAt: row.last_login_at ? String(row.last_login_at) : null,
    };
  }

  createAdmin(username: string, passwordHash: string): DbAdminUser {
    const id = `ADM-${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO admin_users (id, username, password_hash, totp_enabled, totp_secret, recovery_codes_json, created_at)
         VALUES (?, ?, ?, 0, NULL, '[]', ?)`
      )
      .run(id, username.trim(), passwordHash, now);
    return this.getAdminById(id)!;
  }

  updateAdminLogin(id: string) {
    this.db
      .prepare('UPDATE admin_users SET last_login_at = ? WHERE id = ?')
      .run(new Date().toISOString(), id);
  }

  updateAdminPassword(id: string, passwordHash: string) {
    this.db.prepare('UPDATE admin_users SET password_hash = ? WHERE id = ?').run(passwordHash, id);
  }

  setAdminTotp(id: string, enabled: boolean, secret: string | null, recoveryCodesHash: string[]) {
    this.db
      .prepare(
        'UPDATE admin_users SET totp_enabled = ?, totp_secret = ?, recovery_codes_json = ? WHERE id = ?'
      )
      .run(enabled ? 1 : 0, secret, JSON.stringify(recoveryCodesHash), id);
  }

  createAdminSession(tokenHash: string, adminId: string, username: string, ipHash: string, hours = 12) {
    const now = new Date();
    const expires = new Date(now.getTime() + hours * 3600 * 1000);
    this.db
      .prepare(
        `INSERT INTO admin_sessions (token_hash, admin_id, username, ip_hash, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .run(tokenHash, adminId, username, ipHash, now.toISOString(), expires.toISOString());
  }

  getAdminSession(tokenHash: string): { adminId: string; username: string; expiresAt: string } | null {
    const now = new Date().toISOString();
    const row = this.db
      .prepare('SELECT admin_id, username, expires_at FROM admin_sessions WHERE token_hash = ? AND expires_at > ?')
      .get(tokenHash, now);
    if (!row) return null;
    return {
      adminId: String(row.admin_id),
      username: String(row.username),
      expiresAt: String(row.expires_at),
    };
  }

  deleteAdminSession(tokenHash: string) {
    this.db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash);
  }

  logAudit(adminUsername: string, action: string, targetType: string, targetId = '', metadata = '') {
    const id = `AUD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    this.db
      .prepare(
        `INSERT INTO audit_logs (id, admin_username, action, target_type, target_id, metadata, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, adminUsername, action, targetType, targetId, metadata.slice(0, 600), new Date().toISOString());
  }

  getAuditLogs(limit = 150): AdminAuditLog[] {
    const rows = this.db
      .prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ?')
      .all(limit);
    return rows.map((r) => ({
      id: String(r.id),
      adminUsername: String(r.admin_username),
      action: String(r.action),
      targetType: String(r.target_type),
      targetId: String(r.target_id || ''),
      metadata: String(r.metadata || ''),
      createdAt: String(r.created_at),
    }));
  }

  getReports(statusFilter?: string): AdminReportRecord[] {
    const rows =
      statusFilter && statusFilter !== 'all'
        ? this.db
            .prepare('SELECT * FROM reports WHERE status = ? ORDER BY created_at DESC LIMIT 200')
            .all(statusFilter)
        : this.db.prepare('SELECT * FROM reports ORDER BY created_at DESC LIMIT 200').all();

    return rows.map((r) => ({
      id: String(r.id),
      conversationId: String(r.conversation_id),
      reporterSessionShort: shortSessionLabel(String(r.reporter_session)),
      reportedSessionId: String(r.reported_session),
      reportedSessionShort: shortSessionLabel(String(r.reported_session)),
      reason: String(r.reason),
      details: String(r.details || ''),
      status: (r.status as AdminReportRecord['status']) || 'open',
      messageCount: Number(r.message_count || 0),
      createdAt: String(r.created_at),
      resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
      resolutionNote: r.resolution_note ? String(r.resolution_note) : null,
    }));
  }

  getReportSnapshot(id: string): {
    report: AdminReportRecord;
    messages: { senderRole: 'reporter' | 'reported'; body: string; createdAt: number }[];
  } | null {
    const r = this.db.prepare('SELECT * FROM reports WHERE id = ?').get(id);
    if (!r) return null;
    let messages: { senderRole: 'reporter' | 'reported'; body: string; createdAt: number }[] = [];
    try {
      messages = JSON.parse(String(r.snapshot_json || '[]'));
    } catch {
      messages = [];
    }
    return {
      report: {
        id: String(r.id),
        conversationId: String(r.conversation_id),
        reporterSessionShort: shortSessionLabel(String(r.reporter_session)),
        reportedSessionId: String(r.reported_session),
        reportedSessionShort: shortSessionLabel(String(r.reported_session)),
        reason: String(r.reason),
        details: String(r.details || ''),
        status: (r.status as AdminReportRecord['status']) || 'open',
        messageCount: Number(r.message_count || 0),
        createdAt: String(r.created_at),
        resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
        resolutionNote: r.resolution_note ? String(r.resolution_note) : null,
      },
      messages,
    };
  }

  updateReportStatus(id: string, status: AdminReportRecord['status'], note: string) {
    const resolvedAt = status === 'resolved' || status === 'dismissed' ? new Date().toISOString() : null;
    this.db
      .prepare('UPDATE reports SET status = ?, resolved_at = ?, resolution_note = ? WHERE id = ?')
      .run(status, resolvedAt, note.slice(0, 500), id);
  }

  getSessionsForAdmin(
    liveState: Map<string, { inChat: boolean; inQueue: boolean }>
  ): AdminSessionRecord[] {
    const rows = this.db
      .prepare('SELECT * FROM visitor_sessions ORDER BY last_active DESC LIMIT 500')
      .all();

    // Group rows by unique device_hash (when known) or visitor_hash so one user always appears once
    const groups = new Map<
      string,
      {
        repRow: Record<string, unknown>;
        repLive: { inChat: boolean; inQueue: boolean } | null;
        online: boolean;
        inChat: boolean;
        inQueue: boolean;
        firstVisit: string;
        lastActive: string;
        conversationCount: number;
        messageCount: number;
        reportCount: number;
        warningCount: number;
        deviceHash: string | null;
        visitorHash: string;
        ipHash: string;
      }
    >();

    for (const r of rows) {
      const id = String(r.id);
      const visitorHash = String(r.visitor_hash);
      const rawDeviceHash = r.device_hash ? String(r.device_hash) : '';
      const deviceHash = rawDeviceHash || this.getDeviceHashForSession(id) || null;
      const groupKey = deviceHash ? `d:${deviceHash}` : `v:${visitorHash}`;
      const live = liveState.get(id) || null;
      const firstVisit = String(r.first_visit);
      const lastActive = String(r.last_active);
      const existing = groups.get(groupKey);

      if (!existing) {
        groups.set(groupKey, {
          repRow: r,
          repLive: live,
          online: Boolean(live),
          inChat: Boolean(live?.inChat),
          inQueue: Boolean(live?.inQueue),
          firstVisit,
          lastActive,
          conversationCount: Number(r.conversation_count || 0),
          messageCount: Number(r.message_count || 0),
          reportCount: Number(r.report_count || 0),
          warningCount: Number(r.warning_count || 0),
          deviceHash,
          visitorHash,
          ipHash: String(r.ip_hash),
        });
      } else {
        // Prefer currently-live session as representative row so ban/disconnect targets live socket
        if (!existing.repLive && live) {
          existing.repRow = r;
          existing.repLive = live;
          existing.ipHash = String(r.ip_hash);
        }
        if (live) {
          existing.online = true;
          if (live.inChat) existing.inChat = true;
          if (live.inQueue) existing.inQueue = true;
        }
        if (firstVisit < existing.firstVisit) existing.firstVisit = firstVisit;
        if (lastActive > existing.lastActive) existing.lastActive = lastActive;
        if (!existing.deviceHash && deviceHash) existing.deviceHash = deviceHash;
        existing.conversationCount += Number(r.conversation_count || 0);
        existing.messageCount += Number(r.message_count || 0);
        existing.reportCount += Number(r.report_count || 0);
        existing.warningCount += Number(r.warning_count || 0);
      }
    }

    const result: AdminSessionRecord[] = [];
    for (const g of groups.values()) {
      const id = String(g.repRow.id);
      const ban = this.getActiveBan({
        sessionId: id,
        ipHash: g.ipHash,
        visitorHash: g.visitorHash,
        deviceHash: g.deviceHash || undefined,
      });
      let moderationStatus: AdminSessionRecord['moderationStatus'] = 'clear';
      if (ban) moderationStatus = ban.banType === 'permanent' ? 'banned_perm' : 'banned_temp';
      else if (g.warningCount > 0) moderationStatus = 'warned';

      result.push({
        id,
        shortId: shortSessionLabel(id),
        online: g.online,
        inChat: g.inChat,
        inQueue: g.inQueue,
        countryCode: String(g.repRow.country_code || 'UN'),
        countryName: String(g.repRow.country_name || 'Global'),
        firstVisit: g.firstVisit,
        lastActive: g.lastActive,
        conversationCount: g.conversationCount,
        messageCount: g.messageCount,
        reportCount: g.reportCount,
        warningCount: g.warningCount,
        moderationStatus,
      });
    }

    result.sort((a, b) => {
      if (a.online !== b.online) return a.online ? -1 : 1;
      return b.lastActive.localeCompare(a.lastActive);
    });
    return result.slice(0, 200);
  }

  getSessionRow(sessionId: string): { id: string; ipHash: string; visitorHash: string; deviceHash: string | null } | null {
    const row = this.db
      .prepare('SELECT id, ip_hash, visitor_hash, device_hash FROM visitor_sessions WHERE id = ?')
      .get(sessionId);
    if (!row) return null;
    return {
      id: String(row.id),
      ipHash: String(row.ip_hash),
      visitorHash: String(row.visitor_hash),
      deviceHash: row.device_hash ? String(row.device_hash) : null,
    };
  }

  getAnalytics(
    range: AdminStatsSummary['range'],
    liveMetrics: { onlineCount: number; activeConversations: number; waitingCount: number }
  ): AdminStatsSummary {
    const now = new Date();
    let sinceIso = '1970-01-01T00:00:00.000Z';
    if (range === '24h') sinceIso = new Date(now.getTime() - 24 * 3600 * 1000).toISOString();
    else if (range === '7d') sinceIso = new Date(now.getTime() - 7 * 86400 * 1000).toISOString();
    else if (range === '30d') sinceIso = new Date(now.getTime() - 30 * 86400 * 1000).toISOString();

    const dayAgo = new Date(now.getTime() - 86400 * 1000).toISOString();
    const weekAgo = new Date(now.getTime() - 7 * 86400 * 1000).toISOString();
    const monthAgo = new Date(now.getTime() - 30 * 86400 * 1000).toISOString();

    const totalUnique = Number(
      this.db.prepare('SELECT COUNT(DISTINCT visitor_hash) AS c FROM visit_events WHERE created_at >= ?').get(sinceIso)?.c || 0
    );
    const totalVisits = Number(
      this.db.prepare('SELECT COUNT(*) AS c FROM visit_events WHERE created_at >= ?').get(sinceIso)?.c || 0
    );
    const activeSessions = Number(
      this.db.prepare('SELECT COUNT(*) AS c FROM visitor_sessions WHERE last_active >= ?').get(new Date(now.getTime() - 15 * 60 * 1000).toISOString())?.c || 0
    );
    const dailyVisitors = Number(
      this.db.prepare('SELECT COUNT(DISTINCT visitor_hash) AS c FROM visit_events WHERE created_at >= ?').get(dayAgo)?.c || 0
    );
    const weeklyVisitors = Number(
      this.db.prepare('SELECT COUNT(DISTINCT visitor_hash) AS c FROM visit_events WHERE created_at >= ?').get(weekAgo)?.c || 0
    );
    const monthlyVisitors = Number(
      this.db.prepare('SELECT COUNT(DISTINCT visitor_hash) AS c FROM visit_events WHERE created_at >= ?').get(monthAgo)?.c || 0
    );

    const convStats = this.db
      .prepare(
        `SELECT
           COUNT(*) AS total,
           SUM(CASE WHEN end_reason = 'ended' THEN 1 ELSE 0 END) AS completed,
           SUM(CASE WHEN end_reason = 'skipped' THEN 1 ELSE 0 END) AS skipped,
           SUM(CASE WHEN end_reason = 'disconnected' THEN 1 ELSE 0 END) AS disconnected,
           SUM(CASE WHEN reported = 1 THEN 1 ELSE 0 END) AS reported,
           AVG(CASE WHEN ended_at IS NOT NULL THEN duration_seconds END) AS avg_dur,
           AVG(message_count) AS avg_msgs
         FROM conversations WHERE started_at >= ?`
      )
      .get(sinceIso);

    const msgSent = Number(
      this.db
        .prepare('SELECT COUNT(*) AS c FROM message_events WHERE blocked = 0 AND created_at >= ?')
        .get(sinceIso)?.c || 0
    );

    // Hourly activity over last 24h (real DB records)
    const hourlyBuckets = new Map<string, { visits: number; conversations: number; messages: number }>();
    for (let i = 23; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 3600 * 1000);
      const key = `${String(d.getUTCHours()).padStart(2, '0')}:00`;
      hourlyBuckets.set(key, { visits: 0, conversations: 0, messages: 0 });
    }
    const visitHourRows = this.db
      .prepare("SELECT strftime('%H:00', created_at) AS h, COUNT(*) AS c FROM visit_events WHERE created_at >= ? GROUP BY h")
      .all(dayAgo);
    for (const r of visitHourRows) {
      const b = hourlyBuckets.get(String(r.h));
      if (b) b.visits = Number(r.c || 0);
    }
    const convHourRows = this.db
      .prepare("SELECT strftime('%H:00', started_at) AS h, COUNT(*) AS c FROM conversations WHERE started_at >= ? GROUP BY h")
      .all(dayAgo);
    for (const r of convHourRows) {
      const b = hourlyBuckets.get(String(r.h));
      if (b) b.conversations = Number(r.c || 0);
    }
    const msgHourRows = this.db
      .prepare("SELECT strftime('%H:00', created_at) AS h, COUNT(*) AS c FROM message_events WHERE blocked = 0 AND created_at >= ? GROUP BY h")
      .all(dayAgo);
    for (const r of msgHourRows) {
      const b = hourlyBuckets.get(String(r.h));
      if (b) b.messages = Number(r.c || 0);
    }

    // Daily series over last 7 days
    const dailyBuckets = new Map<string, { visitors: number; conversations: number; messages: number }>();
    const daysBack = range === '30d' ? 30 : 7;
    for (let i = daysBack - 1; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400 * 1000);
      const key = d.toISOString().slice(0, 10);
      dailyBuckets.set(key, { visitors: 0, conversations: 0, messages: 0 });
    }
    const seriesStart = new Date(now.getTime() - daysBack * 86400 * 1000).toISOString();
    const dVisits = this.db
      .prepare("SELECT substr(created_at, 1, 10) AS d, COUNT(DISTINCT visitor_hash) AS c FROM visit_events WHERE created_at >= ? GROUP BY d")
      .all(seriesStart);
    for (const r of dVisits) {
      const b = dailyBuckets.get(String(r.d));
      if (b) b.visitors = Number(r.c || 0);
    }
    const dConvs = this.db
      .prepare("SELECT substr(started_at, 1, 10) AS d, COUNT(*) AS c FROM conversations WHERE started_at >= ? GROUP BY d")
      .all(seriesStart);
    for (const r of dConvs) {
      const b = dailyBuckets.get(String(r.d));
      if (b) b.conversations = Number(r.c || 0);
    }
    const dMsgs = this.db
      .prepare("SELECT substr(created_at, 1, 10) AS d, COUNT(*) AS c FROM message_events WHERE blocked = 0 AND created_at >= ? GROUP BY d")
      .all(seriesStart);
    for (const r of dMsgs) {
      const b = dailyBuckets.get(String(r.d));
      if (b) b.messages = Number(r.c || 0);
    }

    const countryRows = this.db
      .prepare(
        `SELECT country_code, country_name, COUNT(*) AS visits
         FROM visit_events WHERE created_at >= ?
         GROUP BY country_code, country_name
         ORDER BY visits DESC LIMIT 12`
      )
      .all(sinceIso);

    return {
      range,
      totalUniqueVisitors: totalUnique,
      totalVisits,
      currentlyOnline: liveMetrics.onlineCount,
      activeSessions: Math.max(activeSessions, liveMetrics.onlineCount),
      dailyVisitors,
      weeklyVisitors,
      monthlyVisitors,
      totalConnections: Number(convStats?.total || 0),
      completedConversations: Number(convStats?.completed || 0),
      activeConversations: liveMetrics.activeConversations,
      messagesSent: msgSent,
      messagesReceived: msgSent,
      avgDurationSeconds: Math.round(Number(convStats?.avg_dur || 0)),
      avgMessagesPerConversation: Number(Number(convStats?.avg_msgs || 0).toFixed(1)),
      skippedConversations: Number(convStats?.skipped || 0),
      disconnectedConversations: Number(convStats?.disconnected || 0),
      reportedConversations: Number(convStats?.reported || 0),
      hourlyActivity: Array.from(hourlyBuckets.entries()).map(([hour, v]) => ({ hour, ...v })),
      dailySeries: Array.from(dailyBuckets.entries()).map(([date, v]) => ({ date, ...v })),
      countryStats: countryRows.map((r) => ({
        code: String(r.country_code),
        name: String(r.country_name),
        visits: Number(r.visits || 0),
      })),
    };
  }

  runRetentionCleanup() {
    const now = new Date().toISOString();
    // Purge expired reported snapshots per privacy policy
    this.db.prepare('DELETE FROM reports WHERE expires_at <= ?').run(now);
    // Purge expired admin sessions
    this.db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').run(now);
    // Deactivate expired temp bans
    this.db
      .prepare(
        "UPDATE bans SET active = 0 WHERE active = 1 AND ban_type = 'temporary' AND expires_at IS NOT NULL AND expires_at <= ?"
      )
      .run(now);
    // Expire elapsed device subscriptions
    this.db
      .prepare('UPDATE device_subscriptions SET active = 0 WHERE active = 1 AND expires_at <= ?')
      .run(now);
    this.db
      .prepare("UPDATE subscription_payments SET status = 'expired' WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at <= ?")
      .run(now);
    // Auto-delete AI Help Center conversations older than 24 hours
    this.purgeExpiredAiHelpChats();
  }

  private purgeExpiredAiHelpChats() {
    const cutoff24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    this.db
      .prepare(
        'DELETE FROM ai_help_messages WHERE chat_id IN (SELECT id FROM ai_help_sessions WHERE updated_at <= ?)'
      )
      .run(cutoff24h);
    this.db.prepare('DELETE FROM ai_help_sessions WHERE updated_at <= ?').run(cutoff24h);
  }

  private getTodayDateKey(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private getNextResetIso(): string {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1, 0, 0, 0, 0)).toISOString();
  }

  getDailyMessageCount(deviceHash: string): number {
    const dateKey = this.getTodayDateKey();
    const row = this.db
      .prepare('SELECT count FROM daily_message_usage WHERE device_hash = ? AND usage_date = ?')
      .get(deviceHash, dateKey);
    return Number(row?.count || 0);
  }

  incrementDailyMessageCount(deviceHash: string): number {
    const dateKey = this.getTodayDateKey();
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO daily_message_usage (device_hash, usage_date, count, updated_at)
         VALUES (?, ?, 1, ?)
         ON CONFLICT(device_hash, usage_date) DO UPDATE SET count = count + 1, updated_at = excluded.updated_at`
      )
      .run(deviceHash, dateKey, now);
    return this.getDailyMessageCount(deviceHash);
  }

  getSubscriptionStatus(deviceHash: string): PublicSubscriptionStatus {
    const config = this.getConfig();
    const nowIso = new Date().toISOString();
    this.db
      .prepare('UPDATE device_subscriptions SET active = 0 WHERE active = 1 AND device_hash = ? AND expires_at <= ?')
      .run(deviceHash, nowIso);
    this.db
      .prepare("UPDATE subscription_payments SET status = 'expired' WHERE status = 'active' AND device_hash = ? AND expires_at IS NOT NULL AND expires_at <= ?")
      .run(deviceHash, nowIso);

    const sub = this.db
      .prepare('SELECT plan_label, expires_at FROM device_subscriptions WHERE device_hash = ? AND active = 1 AND expires_at > ?')
      .get(deviceHash, nowIso);
    const pending = this.db
      .prepare("SELECT id FROM subscription_payments WHERE device_hash = ? AND status = 'pending' LIMIT 1")
      .get(deviceHash);

    return {
      active: Boolean(sub),
      planLabel: sub ? String(sub.plan_label) : null,
      expiresAt: sub ? String(sub.expires_at) : null,
      messagesUsedToday: this.getDailyMessageCount(deviceHash),
      dailyLimit: Math.max(1, config.dailyFreeMessageLimit || 20),
      resetAt: this.getNextResetIso(),
      pendingPayment: Boolean(pending),
    };
  }

  createSubscriptionPayment(params: {
    deviceHash: string;
    sessionId: string;
    plan: SubscriptionPlan;
    senderNumber: string;
    transactionId: string;
    autoUnlock: boolean;
  }): { paymentId: string; status: PublicSubscriptionStatus; duplicate?: boolean } {
    const trx = params.transactionId.trim().toUpperCase();
    const existingTrx = this.db
      .prepare('SELECT id FROM subscription_payments WHERE upper(transaction_id) = ?')
      .get(trx);
    if (existingTrx) {
      return { paymentId: '', status: this.getSubscriptionStatus(params.deviceHash), duplicate: true };
    }

    const now = new Date();
    const paymentId = `PAY-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    let expiresAt: string | null = null;

    if (params.autoUnlock) {
      const currentSub = this.db
        .prepare('SELECT expires_at FROM device_subscriptions WHERE device_hash = ? AND active = 1 AND expires_at > ?')
        .get(params.deviceHash, now.toISOString());
      const baseMs = currentSub ? new Date(String(currentSub.expires_at)).getTime() : now.getTime();
      expiresAt = new Date(baseMs + params.plan.days * 86400 * 1000).toISOString();

      this.db
        .prepare(
          `INSERT INTO device_subscriptions (device_hash, plan_id, plan_label, days, price_bdt, active, started_at, expires_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?)
           ON CONFLICT(device_hash) DO UPDATE SET
             plan_id = excluded.plan_id,
             plan_label = excluded.plan_label,
             days = excluded.days,
             price_bdt = excluded.price_bdt,
             active = 1,
             started_at = excluded.started_at,
             expires_at = excluded.expires_at`
        )
        .run(
          params.deviceHash,
          params.plan.id,
          params.plan.label,
          params.plan.days,
          params.plan.priceBdt,
          now.toISOString(),
          expiresAt
        );
    }

    this.db
      .prepare(
        `INSERT INTO subscription_payments (id, device_hash, session_id, plan_id, plan_label, days, price_bdt, sender_number, transaction_id, status, created_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        paymentId,
        params.deviceHash,
        params.sessionId,
        params.plan.id,
        params.plan.label,
        params.plan.days,
        params.plan.priceBdt,
        params.senderNumber,
        trx,
        params.autoUnlock ? 'active' : 'pending',
        now.toISOString(),
        expiresAt
      );

    return { paymentId, status: this.getSubscriptionStatus(params.deviceHash) };
  }

  getSubscriptionPayments(): AdminSubscriptionPayment[] {
    const nowIso = new Date().toISOString();
    this.db
      .prepare('UPDATE device_subscriptions SET active = 0 WHERE active = 1 AND expires_at <= ?')
      .run(nowIso);
    this.db
      .prepare("UPDATE subscription_payments SET status = 'expired' WHERE status = 'active' AND expires_at IS NOT NULL AND expires_at <= ?")
      .run(nowIso);

    const rows = this.db
      .prepare('SELECT * FROM subscription_payments ORDER BY created_at DESC LIMIT 200')
      .all();

    return rows.map((r) => ({
      id: String(r.id),
      deviceHash: String(r.device_hash),
      deviceShort: `dev_${String(r.device_hash).slice(0, 8)}`,
      sessionShort: shortSessionLabel(String(r.session_id)),
      planId: String(r.plan_id),
      planLabel: String(r.plan_label),
      days: Number(r.days || 1),
      priceBdt: Number(r.price_bdt || 0),
      senderNumber: String(r.sender_number),
      transactionId: String(r.transaction_id),
      status: (String(r.status) as AdminSubscriptionPayment['status']) || 'pending',
      createdAt: String(r.created_at),
      expiresAt: r.expires_at ? String(r.expires_at) : null,
    }));
  }

  updateSubscriptionPaymentAction(
    id: string,
    action: 'approve' | 'revoke' | 'reject'
  ): { deviceHash: string; status: PublicSubscriptionStatus } | null {
    const row = this.db.prepare('SELECT * FROM subscription_payments WHERE id = ?').get(id);
    if (!row) return null;
    const deviceHash = String(row.device_hash);
    const now = new Date();

    if (action === 'approve') {
      const currentSub = this.db
        .prepare('SELECT expires_at FROM device_subscriptions WHERE device_hash = ? AND active = 1 AND expires_at > ?')
        .get(deviceHash, now.toISOString());
      const baseMs = currentSub ? new Date(String(currentSub.expires_at)).getTime() : now.getTime();
      const expiresAt = new Date(baseMs + Number(row.days || 1) * 86400 * 1000).toISOString();

      this.db
        .prepare(
          `INSERT INTO device_subscriptions (device_hash, plan_id, plan_label, days, price_bdt, active, started_at, expires_at)
           VALUES (?, ?, ?, ?, ?, 1, ?, ?)
           ON CONFLICT(device_hash) DO UPDATE SET
             plan_id = excluded.plan_id,
             plan_label = excluded.plan_label,
             days = excluded.days,
             price_bdt = excluded.price_bdt,
             active = 1,
             started_at = excluded.started_at,
             expires_at = excluded.expires_at`
        )
        .run(
          deviceHash,
          String(row.plan_id),
          String(row.plan_label),
          Number(row.days || 1),
          Number(row.price_bdt || 0),
          now.toISOString(),
          expiresAt
        );
      this.db
        .prepare("UPDATE subscription_payments SET status = 'active', expires_at = ? WHERE id = ?")
        .run(expiresAt, id);
    } else if (action === 'revoke') {
      this.db.prepare('UPDATE device_subscriptions SET active = 0 WHERE device_hash = ?').run(deviceHash);
      this.db.prepare("UPDATE subscription_payments SET status = 'revoked' WHERE id = ?").run(id);
    } else {
      this.db.prepare("UPDATE subscription_payments SET status = 'rejected' WHERE id = ?").run(id);
    }

    return { deviceHash, status: this.getSubscriptionStatus(deviceHash) };
  }

  getSystemCounts() {
    this.purgeExpiredAiHelpChats();
    const dbSizeBytes = fs.existsSync(this.dbPath) ? fs.statSync(this.dbPath).size : 0;
    return {
      dbSizeBytes,
      sessionsTotal: Number(this.db.prepare("SELECT COUNT(DISTINCT COALESCE(NULLIF(device_hash, ''), visitor_hash)) AS c FROM visitor_sessions").get()?.c || 0),
      totalVisits: Number(this.db.prepare('SELECT COUNT(*) AS c FROM visit_events').get()?.c || 0),
      conversationsTotal: Number(this.db.prepare('SELECT COUNT(*) AS c FROM conversations').get()?.c || 0),
      openReports: Number(this.db.prepare("SELECT COUNT(*) AS c FROM reports WHERE status = 'open'").get()?.c || 0),
      pendingAppeals: Number(this.db.prepare("SELECT COUNT(*) AS c FROM ban_appeals WHERE status = 'pending'").get()?.c || 0),
      openTickets: Number(this.db.prepare("SELECT COUNT(*) AS c FROM support_tickets WHERE status = 'open'").get()?.c || 0),
      activeBans: Number(this.db.prepare('SELECT COUNT(*) AS c FROM bans WHERE active = 1').get()?.c || 0),
      flaggedUsersCount: Number(this.db.prepare("SELECT COUNT(*) AS c FROM flagged_users WHERE status = 'flagged'").get()?.c || 0),
      activeSubscriptions: Number(this.db.prepare('SELECT COUNT(*) AS c FROM device_subscriptions WHERE active = 1 AND expires_at > ?').get(new Date().toISOString())?.c || 0),
      pendingSubscriptions: Number(this.db.prepare("SELECT COUNT(*) AS c FROM subscription_payments WHERE status = 'pending'").get()?.c || 0),
      pendingAiHelp: Number(this.db.prepare("SELECT COUNT(*) AS c FROM ai_help_sessions WHERE needs_permission = 1 AND (admin_decision IS NULL OR admin_decision = 'pending')").get()?.c || 0),
      publishedNotices: Number(this.db.prepare('SELECT COUNT(*) AS c FROM notices WHERE published = 1').get()?.c || 0),
    };
  }

  private mapAiHelpSummary(row: Record<string, unknown>): AiHelpSessionSummary {
    const id = String(row.id);
    const lastRow = this.db
      .prepare('SELECT body FROM ai_help_messages WHERE chat_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1')
      .get(id);
    const countRow = this.db
      .prepare('SELECT COUNT(*) AS c FROM ai_help_messages WHERE chat_id = ?')
      .get(id);
    return {
      id,
      sessionId: String(row.session_id || ''),
      sessionShort: shortSessionLabel(String(row.session_id || id)),
      deviceShort: String(row.device_hash || '').slice(0, 8).toUpperCase(),
      countryName: String(row.country_name || 'Unknown'),
      status:
        row.status === 'needs_permission' || row.status === 'resolved'
          ? row.status
          : 'active',
      needsPermission: Boolean(row.needs_permission),
      permissionRequest: String(row.permission_request || ''),
      adminDecision:
        row.admin_decision === 'pending' ||
        row.admin_decision === 'approved' ||
        row.admin_decision === 'rejected'
          ? row.admin_decision
          : null,
      adminNote: String(row.admin_note || ''),
      messageCount: Number(countRow?.c || 0),
      lastMessage: lastRow ? String(lastRow.body || '').slice(0, 120) : '',
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }

  getOrCreateAiHelpSession(params: {
    sessionId: string;
    deviceHash: string;
    countryName: string;
    forceNew?: boolean;
  }): AiHelpSessionDetail {
    this.purgeExpiredAiHelpChats();
    const now = new Date().toISOString();
    let row = !params.forceNew
      ? (this.db
          .prepare(
            `SELECT * FROM ai_help_sessions
             WHERE device_hash = ?
             ORDER BY updated_at DESC LIMIT 1`
          )
          .get(params.deviceHash) as Record<string, unknown> | undefined)
      : undefined;

    if (!row) {
      const id = `hlp_${crypto.randomBytes(8).toString('hex')}`;
      this.db
        .prepare(
          `INSERT INTO ai_help_sessions (id, session_id, device_hash, country_name, status, needs_permission, permission_request, admin_decision, admin_note, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'active', 0, '', NULL, '', ?, ?)`
        )
        .run(id, params.sessionId, params.deviceHash, params.countryName || 'Unknown', now, now);
      row = this.db.prepare('SELECT * FROM ai_help_sessions WHERE id = ?').get(id) as Record<string, unknown>;
    }

    const summary = this.mapAiHelpSummary(row);
    return {
      ...summary,
      messages: this.getAiHelpMessages(summary.id),
    };
  }

  getAiHelpSessionByDevice(chatId: string, deviceHash: string): AiHelpSessionDetail | null {
    const row = this.db
      .prepare('SELECT * FROM ai_help_sessions WHERE id = ? AND device_hash = ?')
      .get(chatId, deviceHash) as Record<string, unknown> | undefined;
    if (!row) return null;
    const summary = this.mapAiHelpSummary(row);
    return {
      ...summary,
      messages: this.getAiHelpMessages(summary.id),
    };
  }

  getAiHelpMessages(chatId: string): AiHelpMessage[] {
    const rows = this.db
      .prepare('SELECT id, chat_id, role, body, created_at FROM ai_help_messages WHERE chat_id = ? ORDER BY created_at ASC, rowid ASC')
      .all(chatId) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: String(r.id),
      chatId: String(r.chat_id),
      role: r.role === 'assistant' || r.role === 'admin' ? r.role : 'user',
      body: String(r.body),
      createdAt: String(r.created_at),
    }));
  }

  addAiHelpMessage(chatId: string, role: 'user' | 'assistant' | 'admin', body: string): AiHelpMessage {
    const id = `hm_${crypto.randomBytes(8).toString('hex')}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO ai_help_messages (id, chat_id, role, body, created_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(id, chatId, role, body.slice(0, 4000), now);
    this.db
      .prepare('UPDATE ai_help_sessions SET updated_at = ? WHERE id = ?')
      .run(now, chatId);
    return { id, chatId, role, body: body.slice(0, 4000), createdAt: now };
  }

  markAiHelpPermissionRequest(chatId: string, summaryText: string) {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE ai_help_sessions
         SET status = 'needs_permission', needs_permission = 1, permission_request = ?, admin_decision = 'pending', updated_at = ?
         WHERE id = ?`
      )
      .run(summaryText.slice(0, 500), now, chatId);
  }

  getAiHelpSessionsForAdmin(filter = 'all'): AiHelpSessionSummary[] {
    this.purgeExpiredAiHelpChats();
    let sql = 'SELECT * FROM ai_help_sessions';
    const args: unknown[] = [];
    if (filter === 'needs_permission') {
      sql += " WHERE status = 'needs_permission' OR (needs_permission = 1 AND admin_decision = 'pending')";
    } else if (filter === 'active') {
      sql += " WHERE status = 'active'";
    } else if (filter === 'resolved') {
      sql += " WHERE status = 'resolved'";
    }
    sql += ' ORDER BY needs_permission DESC, updated_at DESC LIMIT 200';
    const rows = this.db.prepare(sql).all(...args) as Record<string, unknown>[];
    return rows.map((r) => this.mapAiHelpSummary(r));
  }

  getAiHelpSessionDetailForAdmin(chatId: string): AiHelpSessionDetail | null {
    this.purgeExpiredAiHelpChats();
    const row = this.db
      .prepare('SELECT * FROM ai_help_sessions WHERE id = ?')
      .get(chatId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const summary = this.mapAiHelpSummary(row);
    return {
      ...summary,
      messages: this.getAiHelpMessages(summary.id),
    };
  }

  deleteAiHelpSession(chatId: string): boolean {
    const existing = this.db.prepare('SELECT id FROM ai_help_sessions WHERE id = ?').get(chatId);
    if (!existing) return false;
    this.db.prepare('DELETE FROM ai_help_messages WHERE chat_id = ?').run(chatId);
    this.db.prepare('DELETE FROM ai_help_sessions WHERE id = ?').run(chatId);
    return true;
  }

  clearAllAiHelpSessions(): number {
    const countRow = this.db.prepare('SELECT COUNT(*) AS c FROM ai_help_sessions').get();
    const deleted = Number(countRow?.c || 0);
    this.db.prepare('DELETE FROM ai_help_messages').run();
    this.db.prepare('DELETE FROM ai_help_sessions').run();
    return deleted;
  }

  decideAiHelpPermission(params: {
    chatId: string;
    decision: 'approved' | 'rejected' | 'resolved' | 'reply';
    note: string;
  }): AiHelpSessionDetail | null {
    const existing = this.db
      .prepare('SELECT * FROM ai_help_sessions WHERE id = ?')
      .get(params.chatId) as Record<string, unknown> | undefined;
    if (!existing) return null;

    const now = new Date().toISOString();
    const note = params.note.trim().slice(0, 1500);

    if (params.decision === 'approved' || params.decision === 'rejected') {
      this.db
        .prepare(
          `UPDATE ai_help_sessions
           SET admin_decision = ?, admin_note = ?, status = 'resolved', needs_permission = 0, updated_at = ?
           WHERE id = ?`
        )
        .run(params.decision, note, now, params.chatId);
      const label = params.decision === 'approved' ? 'Admin Approved' : 'Admin Declined';
      const replyText = note ? `[${label}] ${note}` : `[${label}] Your request has been reviewed by the administrator.`;
      this.addAiHelpMessage(params.chatId, 'admin', replyText);
    } else if (params.decision === 'resolved') {
      this.db
        .prepare(
          `UPDATE ai_help_sessions
           SET status = 'resolved', needs_permission = 0, admin_note = COALESCE(NULLIF(?, ''), admin_note), updated_at = ?
           WHERE id = ?`
        )
        .run(note, now, params.chatId);
      if (note) {
        this.addAiHelpMessage(params.chatId, 'admin', note);
      }
    } else if (note) {
      this.addAiHelpMessage(params.chatId, 'admin', note);
      this.db
        .prepare('UPDATE ai_help_sessions SET admin_note = ?, updated_at = ? WHERE id = ?')
        .run(note, now, params.chatId);
    }

    return this.getAiHelpSessionDetailForAdmin(params.chatId);
  }

  registerAdminBypassDevice(deviceHash: string, username: string, ttlHours = 720): void {
    if (!deviceHash) return;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlHours * 3600_000).toISOString();
    this.db
      .prepare(
        `INSERT INTO admin_bypass_devices (device_hash, username, created_at, expires_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(device_hash) DO UPDATE SET username = excluded.username, expires_at = excluded.expires_at`
      )
      .run(deviceHash, username.slice(0, 64), now.toISOString(), expiresAt);
  }

  isAdminBypassDevice(deviceHash: string): boolean {
    if (!deviceHash) return false;
    const row = this.db
      .prepare('SELECT expires_at FROM admin_bypass_devices WHERE device_hash = ?')
      .get(deviceHash) as { expires_at?: string } | undefined;
    if (!row || typeof row.expires_at !== 'string') return false;
    if (Date.parse(row.expires_at) <= Date.now()) {
      this.db.prepare('DELETE FROM admin_bypass_devices WHERE device_hash = ?').run(deviceHash);
      return false;
    }
    return true;
  }

  removeAdminBypassDevice(deviceHash: string): void {
    if (!deviceHash) return;
    this.db.prepare('DELETE FROM admin_bypass_devices WHERE device_hash = ?').run(deviceHash);
  }

  getAdminPrivateAiMessages(adminUsername: string, limit = 120): Array<{
    id: string;
    role: 'admin' | 'assistant';
    kind: 'chat' | 'daily_report';
    body: string;
    actions: Array<{ type: string; summary: string }>;
    createdAt: string;
  }> {
    const safeLimit = Math.min(200, Math.max(10, Math.floor(limit)));
    const rows = this.db
      .prepare(
        `SELECT id, role, kind, body, actions_json, created_at
         FROM admin_private_ai_messages
         WHERE admin_username = ?
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .all(adminUsername, safeLimit) as Array<Record<string, unknown>>;

    return rows.reverse().map((r) => {
      let actions: Array<{ type: string; summary: string }> = [];
      try {
        const parsed = JSON.parse(String(r.actions_json || '[]'));
        if (Array.isArray(parsed)) actions = parsed;
      } catch {
        actions = [];
      }
      return {
        id: String(r.id || ''),
        role: r.role === 'assistant' ? 'assistant' : 'admin',
        kind: r.kind === 'daily_report' ? 'daily_report' : 'chat',
        body: String(r.body || ''),
        actions,
        createdAt: String(r.created_at || ''),
      };
    });
  }

  addAdminPrivateAiMessage(params: {
    adminUsername: string;
    role: 'admin' | 'assistant';
    kind?: 'chat' | 'daily_report';
    body: string;
    actions?: Array<{ type: string; summary: string }>;
  }) {
    const id = `pai_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const createdAt = new Date().toISOString();
    const kind = params.kind === 'daily_report' ? 'daily_report' : 'chat';
    const body = params.body.trim().slice(0, 4000);
    const actionsJson = JSON.stringify(Array.isArray(params.actions) ? params.actions.slice(0, 8) : []);
    this.db
      .prepare(
        `INSERT INTO admin_private_ai_messages (id, admin_username, role, kind, body, actions_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(id, params.adminUsername, params.role, kind, body, actionsJson, createdAt);
    return {
      id,
      role: params.role,
      kind,
      body,
      actions: Array.isArray(params.actions) ? params.actions.slice(0, 8) : [],
      createdAt,
    };
  }

  clearAdminPrivateAiMessages(adminUsername: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS c FROM admin_private_ai_messages WHERE admin_username = ?')
      .get(adminUsername);
    const deleted = Number(row?.c || 0);
    this.db
      .prepare('DELETE FROM admin_private_ai_messages WHERE admin_username = ?')
      .run(adminUsername);
    return deleted;
  }

  getDailyReportSnapshot() {
    const since24h = new Date(Date.now() - 24 * 3600_000).toISOString();
    const sys = this.getSystemCounts();
    const visitors24h = Number(
      this.db
        .prepare('SELECT COUNT(DISTINCT visitor_hash) AS c FROM visit_events WHERE created_at >= ?')
        .get(since24h)?.c || 0
    );
    const conversations24h = Number(
      this.db
        .prepare('SELECT COUNT(*) AS c FROM conversations WHERE started_at >= ?')
        .get(since24h)?.c || 0
    );
    const msgRow = this.db
      .prepare(
        `SELECT COUNT(*) AS total, SUM(CASE WHEN blocked = 1 THEN 1 ELSE 0 END) AS blocked
         FROM message_events WHERE created_at >= ?`
      )
      .get(since24h);
    const messages24h = Number(msgRow?.total || 0);
    const blocked24h = Number(msgRow?.blocked || 0);
    const reports24h = Number(
      this.db
        .prepare('SELECT COUNT(*) AS c FROM reports WHERE created_at >= ?')
        .get(since24h)?.c || 0
    );

    return {
      generatedAt: new Date().toISOString(),
      visitors24h,
      totalUniqueVisitors: Number(sys.sessionsTotal || 0),
      totalVisits: Number(sys.totalVisits || 0),
      conversations24h,
      messages24h,
      blocked24h,
      reports24h,
      openReports: Number(sys.openReports || 0),
      pendingAppeals: Number(sys.pendingAppeals || 0),
      openTickets: Number(sys.openTickets || 0),
      activeBans: Number(sys.activeBans || 0),
      flaggedUsersCount: Number(sys.flaggedUsersCount || 0),
      pendingSubscriptions: Number(sys.pendingSubscriptions || 0),
      pendingAiHelp: Number(sys.pendingAiHelp || 0),
    };
  }

  // Real public counts from SQLite (ZERO fake data)
  getPublicStats(): { totalVisitors: number; totalChats: number; totalMessages: number } {
    const visitorsRow = this.db.prepare('SELECT COUNT(DISTINCT visitor_hash) AS c FROM visitor_sessions').get();
    const chatsRow = this.db.prepare('SELECT COUNT(*) AS c FROM conversations').get();
    const messagesRow = this.db.prepare('SELECT COUNT(*) AS c FROM message_events').get();
    return {
      totalVisitors: Number(visitorsRow?.c || 0),
      totalChats: Number(chatsRow?.c || 0),
      totalMessages: Number(messagesRow?.c || 0),
    };
  }

  private mapUploadedGameRow(row: Record<string, unknown>): UploadedGameItem & {
    storedFilename: string;
    externalUrl: string;
  } {
    const id = String(row.id);
    const kind: UploadedGameKind =
      row.kind === 'html' ? 'html' : row.kind === 'url' ? 'url' : 'apk';
    const externalUrl = String(row.external_url || '');
    const storedFilename = String(row.stored_filename || '');
    return {
      id,
      title: String(row.title || 'Game'),
      emoji: String(row.emoji || '🎮'),
      description: String(row.description || ''),
      kind,
      fileUrl: kind === 'url' ? externalUrl : `/api/public/games/${encodeURIComponent(id)}/file`,
      fileSizeBytes: Number(row.file_size_bytes || 0),
      downloadCount: Number(row.download_count || 0),
      enabled: Number(row.enabled) === 1,
      premiumOnly: Number(row.premium_only) === 1,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      storedFilename,
      externalUrl,
    };
  }

  listUploadedGames(includeDisabled = false): Array<
    UploadedGameItem & { storedFilename: string; externalUrl: string }
  > {
    const sql = includeDisabled
      ? 'SELECT * FROM uploaded_games ORDER BY created_at DESC'
      : 'SELECT * FROM uploaded_games WHERE enabled = 1 ORDER BY created_at DESC';
    const rows = this.db.prepare(sql).all() as Array<Record<string, unknown>>;
    return rows.map((r) => this.mapUploadedGameRow(r));
  }

  getUploadedGame(id: string): (UploadedGameItem & { storedFilename: string; externalUrl: string }) | null {
    const row = this.db.prepare('SELECT * FROM uploaded_games WHERE id = ?').get(id) as
      | Record<string, unknown>
      | undefined;
    return row ? this.mapUploadedGameRow(row) : null;
  }

  createUploadedGame(params: {
    title: string;
    emoji?: string;
    description?: string;
    kind: UploadedGameKind;
    storedFilename?: string;
    externalUrl?: string;
    fileSizeBytes?: number;
    enabled?: boolean;
    premiumOnly?: boolean;
  }) {
    const id = `ug_${crypto.randomBytes(6).toString('hex')}`;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO uploaded_games (id, title, emoji, description, kind, stored_filename, external_url, file_size_bytes, download_count, enabled, premium_only, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`
      )
      .run(
        id,
        params.title.trim().slice(0, 64),
        (params.emoji || '🎮').trim().slice(0, 8) || '🎮',
        (params.description || '').trim().slice(0, 200),
        params.kind,
        (params.storedFilename || '').slice(0, 180),
        (params.externalUrl || '').slice(0, 600),
        Math.max(0, Math.floor(Number(params.fileSizeBytes || 0))),
        params.enabled === false ? 0 : 1,
        params.premiumOnly ? 1 : 0,
        now,
        now
      );
    return this.getUploadedGame(id)!;
  }

  updateUploadedGame(
    id: string,
    patch: Partial<{
      title: string;
      emoji: string;
      description: string;
      externalUrl: string;
      enabled: boolean;
      premiumOnly: boolean;
    }>
  ) {
    const existing = this.getUploadedGame(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    this.db
      .prepare(
        `UPDATE uploaded_games
         SET title = ?, emoji = ?, description = ?, external_url = ?, enabled = ?, premium_only = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        (patch.title !== undefined ? patch.title : existing.title).trim().slice(0, 64) || existing.title,
        (patch.emoji !== undefined ? patch.emoji : existing.emoji).trim().slice(0, 8) || '🎮',
        (patch.description !== undefined ? patch.description : existing.description).trim().slice(0, 200),
        (patch.externalUrl !== undefined ? patch.externalUrl : existing.externalUrl).trim().slice(0, 600),
        patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : existing.enabled ? 1 : 0,
        patch.premiumOnly !== undefined ? (patch.premiumOnly ? 1 : 0) : existing.premiumOnly ? 1 : 0,
        now,
        id
      );
    return this.getUploadedGame(id);
  }

  incrementUploadedGameDownload(id: string): void {
    this.db
      .prepare('UPDATE uploaded_games SET download_count = download_count + 1 WHERE id = ?')
      .run(id);
  }

  deleteUploadedGame(id: string): (UploadedGameItem & { storedFilename: string; externalUrl: string }) | null {
    const existing = this.getUploadedGame(id);
    if (!existing) return null;
    this.db.prepare('DELETE FROM uploaded_games WHERE id = ?').run(id);
    return existing;
  }
}

export const db = new ZavoraDatabase();
