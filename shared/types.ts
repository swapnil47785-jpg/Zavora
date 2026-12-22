export type MatchScope = 'global' | 'region';
export type ChatLanguage = 'any' | 'en' | 'bn' | 'banglish';
export type GenderSelf = 'unspecified' | 'male' | 'female';
export type GenderTarget = 'any' | 'male' | 'female';
export type ThemeMode = 'light' | 'dark';

export interface SiteConfig {
  siteEnabled: boolean;
  chatEnabled: boolean;
  matchmakingEnabled: boolean;
  maintenanceMode: boolean;
  maintenanceMessage: string;
  siteName: string;
  logoPreset: 'aperture' | 'bridge' | 'monogram' | 'custom';
  logoUrl: string;
  defaultTheme: ThemeMode;
  accentColor: string;
  accentColorDark: string;
  heroHeadline: string;
  heroSubheadline: string;
  announcementBanner: string;
  officialWarning: string;
  allowRegionMatching: boolean;
  allowGenderFilter: boolean;
  defaultRegionCode: string;
  defaultRegionName: string;
  maxMessageLength: number;
  rateLimitPerMinute: number;
  sessionTtlMinutes: number;
  requireAgeConfirm: boolean;
  autoFilterLinks: boolean;
  autoFilterPhones: boolean;
  autoFilterEmails: boolean;
  autoFilterHandles: boolean;
  bannedWords: string[];
  reportRetentionDays: number;
  autoBanEnabled: boolean;
  autoBanPermanent: boolean;
  autoBanWarningThreshold: number;
  subscriptionEnabled: boolean;
  dailyFreeMessageLimit: number;
  subscriptionAutoUnlock: boolean;
  bkashNumber: string;
  bkashInstructions: string;
  subscriptionPlans: SubscriptionPlan[];
  aiHelpEnabled: boolean;
  aiAssistantName: string;
  aiAssistantAvatar: string;
  aiAssistantGreeting: string;
  aiAssistantInstructions: string;
  gamesEnabled: boolean;
  gamesPremiumOnly: boolean;
  icebreakersEnabled: boolean;
  icebreakersPremiumOnly: boolean;
  pollsEnabled: boolean;
  pollsPremiumOnly: boolean;
  chatGames: ChatGameItem[];
  serverShutdown: boolean;
  serverShutdownTitle: string;
  serverShutdownMessage: string;
  tickerEnabled: boolean;
  tickerText: string;
  tickerSpeed: 'slow' | 'normal' | 'fast';
  voiceWarningEnabled: boolean;
  adminAutoRecognize: boolean;
  adminProfileName: string;
  adminProfileNickname: string;
  adminAiTone: 'best_friend' | 'loyal_partner' | 'respectful_assistant';
  adminAiLanguage: 'auto' | 'bn' | 'banglish' | 'en';
  adminProfileNotes: string;
  playableGamesEnabled: boolean;
  playableGamesPremiumOnly: boolean;
  shareEnabled: boolean;
  shareLinkUrl: string;
  sharePreviewTitle: string;
  sharePreviewDescription: string;
  sharePreviewImage: string;
  shareVoiceText: string;
  shareReminderEnabled: boolean;
  shareReminderThreshold: number;
  adminChatName: string;
  adminChatAvatar: string;
  adminChatShowName: boolean;
  adminChatShowVerified: boolean;
  adminChatShowAvatar: boolean;
}

export type UploadedGameKind = 'apk' | 'html' | 'url';

export interface UploadedGameItem {
  id: string;
  title: string;
  emoji: string;
  description: string;
  kind: UploadedGameKind;
  fileUrl: string;
  fileSizeBytes: number;
  downloadCount: number;
  enabled: boolean;
  premiumOnly: boolean;
  locked?: boolean;
  createdAt: string;
  updatedAt: string;
}

export type ChatGameType =
  | 'tic_tac_toe'
  | 'rps'
  | 'number_guess'
  | 'truth_or_dare'
  | 'would_you_rather'
  | 'custom_prompt';

export interface ChatGameItem {
  id: string;
  title: string;
  emoji: string;
  description: string;
  type: ChatGameType;
  enabled: boolean;
  premiumOnly: boolean;
  prompts?: string[];
}

export interface ActiveGameState {
  id: string;
  gameId: string;
  title: string;
  emoji: string;
  type: ChatGameType;
  status: 'pending' | 'active' | 'finished';
  initiatedByMe: boolean;
  myRole: 'A' | 'B';
  turn: 'A' | 'B' | null;
  round: number;
  scores: { me: number; stranger: number; draws: number };
  board?: (null | 'A' | 'B')[];
  winLine?: number[] | null;
  myPick?: string | null;
  partnerPicked?: boolean;
  partnerPick?: string | null;
  luckyNumber?: number | null;
  promptText?: string;
  optionA?: string;
  optionB?: string;
  roundResult?: 'win' | 'lose' | 'draw' | null;
  resultText?: string;
}

export interface ActiveUploadedGameState {
  id: string;
  title: string;
  emoji: string;
  description: string;
  kind: UploadedGameKind;
  fileUrl: string;
  fileSizeBytes: number;
  startedByMe: boolean;
  premiumOnly: boolean;
  locked?: boolean;
}

export interface SubscriptionPlan {
  id: string;
  label: string;
  days: number;
  priceBdt: number;
}

export interface PublicSubscriptionStatus {
  active: boolean;
  planLabel: string | null;
  expiresAt: string | null;
  messagesUsedToday: number;
  dailyLimit: number;
  resetAt: string;
  pendingPayment: boolean;
}

export interface NoticeItem {
  id: string;
  title: string;
  body: string;
  noticeType: 'banner' | 'popup' | 'center';
  audience: 'all' | 'active_chat';
  severity: 'info' | 'warning' | 'urgent';
  published: boolean;
  startsAt: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PublicBootstrap {
  config: Pick<
    SiteConfig,
    | 'siteEnabled'
    | 'chatEnabled'
    | 'matchmakingEnabled'
    | 'maintenanceMode'
    | 'maintenanceMessage'
    | 'siteName'
    | 'logoPreset'
    | 'logoUrl'
    | 'defaultTheme'
    | 'accentColor'
    | 'accentColorDark'
    | 'heroHeadline'
    | 'heroSubheadline'
    | 'announcementBanner'
    | 'officialWarning'
    | 'allowRegionMatching'
    | 'allowGenderFilter'
    | 'defaultRegionCode'
    | 'defaultRegionName'
    | 'maxMessageLength'
    | 'requireAgeConfirm'
    | 'reportRetentionDays'
    | 'subscriptionEnabled'
    | 'dailyFreeMessageLimit'
    | 'subscriptionAutoUnlock'
    | 'bkashNumber'
    | 'bkashInstructions'
    | 'subscriptionPlans'
    | 'aiHelpEnabled'
    | 'aiAssistantName'
    | 'aiAssistantAvatar'
    | 'aiAssistantGreeting'
    | 'gamesEnabled'
    | 'gamesPremiumOnly'
    | 'icebreakersEnabled'
    | 'icebreakersPremiumOnly'
    | 'pollsEnabled'
    | 'pollsPremiumOnly'
    | 'chatGames'
    | 'serverShutdown'
    | 'serverShutdownTitle'
    | 'serverShutdownMessage'
    | 'tickerEnabled'
    | 'tickerText'
    | 'tickerSpeed'
    | 'voiceWarningEnabled'
    | 'adminAutoRecognize'
    | 'playableGamesEnabled'
    | 'playableGamesPremiumOnly'
    | 'shareEnabled'
    | 'shareLinkUrl'
    | 'sharePreviewTitle'
    | 'sharePreviewDescription'
    | 'sharePreviewImage'
    | 'shareVoiceText'
    | 'shareReminderEnabled'
    | 'shareReminderThreshold'
  >;
  isAdmin?: boolean;
  visitorCountryCode: string;
  visitorCountryName: string;
  onlineCount: number;
  strangersOnlineCount: number;
  activeConversations: number;
  waitingCount: number;
  totalVisitors?: number;
  totalChats?: number;
  totalMessages?: number;
  notices: NoticeItem[];
  ban: ActiveBanInfo | null;
  subscription: PublicSubscriptionStatus;
}

export interface ActiveBanInfo {
  banId: string;
  reason: string;
  banType: 'temporary' | 'permanent';
  expiresAt: string | null;
  createdAt: string;
}

export interface MatchPreferences {
  scope: MatchScope;
  language: ChatLanguage;
  selfGender: GenderSelf;
  targetGender: GenderTarget;
  fallbackToAny: boolean;
  ageConfirmed: boolean;
  interests: string[];
  university: string;
}

export interface ChatMessage {
  id: string;
  clientId?: string;
  sender: 'self' | 'stranger' | 'system';
  body: string;
  createdAt: number;
  status?: 'sending' | 'sent' | 'delivered' | 'read' | 'blocked';
  replyTo?: { id: string; snippet: string; sender: 'self' | 'stranger' } | null;
  reactions: Record<string, ('self' | 'stranger')[]>;
}

export type ChatPhase =
  | 'idle'
  | 'searching'
  | 'connected'
  | 'partner_left'
  | 'ended'
  | 'reconnecting'
  | 'banned';

export interface PartnerMeta {
  countryCode: string;
  countryName: string;
  showCountry: boolean;
  language: ChatLanguage;
  sharedInterests: string[];
  sharedUniversity: string | null;
  displayName?: string | null;
  avatarUrl?: string | null;
  isVerified?: boolean;
}

export interface AdminStatsSummary {
  range: '24h' | '7d' | '30d' | 'all';
  totalUniqueVisitors: number;
  totalVisits: number;
  currentlyOnline: number;
  activeSessions: number;
  dailyVisitors: number;
  weeklyVisitors: number;
  monthlyVisitors: number;
  totalConnections: number;
  completedConversations: number;
  activeConversations: number;
  messagesSent: number;
  messagesReceived: number;
  avgDurationSeconds: number;
  avgMessagesPerConversation: number;
  skippedConversations: number;
  disconnectedConversations: number;
  reportedConversations: number;
  hourlyActivity: { hour: string; visits: number; conversations: number; messages: number }[];
  dailySeries: { date: string; visitors: number; conversations: number; messages: number }[];
  countryStats: { code: string; name: string; visits: number }[];
}

export interface AdminSessionRecord {
  id: string;
  shortId: string;
  online: boolean;
  inChat: boolean;
  inQueue: boolean;
  countryCode: string;
  countryName: string;
  firstVisit: string;
  lastActive: string;
  conversationCount: number;
  messageCount: number;
  reportCount: number;
  warningCount: number;
  moderationStatus: 'clear' | 'warned' | 'banned_temp' | 'banned_perm';
}

export interface AdminReportRecord {
  id: string;
  conversationId: string;
  reporterSessionShort: string;
  reportedSessionId: string;
  reportedSessionShort: string;
  reason: string;
  details: string;
  status: 'open' | 'reviewing' | 'resolved' | 'dismissed';
  messageCount: number;
  createdAt: string;
  resolvedAt: string | null;
  resolutionNote: string | null;
}

export interface AdminAppealRecord {
  id: string;
  banId: string;
  reason: string;
  contactNote: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  reviewedAt: string | null;
  reviewNote: string | null;
}

export interface AdminSupportTicket {
  id: string;
  category: string;
  subject: string;
  message: string;
  replyRef: string;
  status: 'open' | 'resolved';
  createdAt: string;
}

export interface AdminAuditLog {
  id: string;
  adminUsername: string;
  action: string;
  targetType: string;
  targetId: string;
  metadata: string;
  createdAt: string;
}

export interface AdminFlaggedUser {
  id: string;
  sessionId: string;
  sessionShort: string;
  deviceShort: string;
  deviceHash: string;
  ipHash: string;
  visitorHash: string;
  countryName: string;
  violationCount: number;
  lastRule: string;
  lastReason: string;
  lastExcerpt: string;
  status: 'flagged' | 'banned' | 'cleared';
  banId: string | null;
  firstFlaggedAt: string;
  lastFlaggedAt: string;
}

export interface AdminSubscriptionPayment {
  id: string;
  deviceHash: string;
  deviceShort: string;
  sessionShort: string;
  planId: string;
  planLabel: string;
  days: number;
  priceBdt: number;
  senderNumber: string;
  transactionId: string;
  status: 'active' | 'pending' | 'expired' | 'revoked' | 'rejected';
  createdAt: string;
  expiresAt: string | null;
}

export interface AiHelpMessage {
  id: string;
  chatId: string;
  role: 'user' | 'assistant' | 'admin';
  body: string;
  createdAt: string;
}

export interface AiHelpSessionSummary {
  id: string;
  sessionId: string;
  sessionShort: string;
  deviceShort: string;
  countryName: string;
  status: 'active' | 'needs_permission' | 'resolved';
  needsPermission: boolean;
  permissionRequest: string;
  adminDecision: 'pending' | 'approved' | 'rejected' | null;
  adminNote: string;
  messageCount: number;
  lastMessage: string;
  createdAt: string;
  updatedAt: string;
}

export interface AiHelpSessionDetail extends AiHelpSessionSummary {
  messages: AiHelpMessage[];
}

export interface PromoVideoScene {
  durationSec: number;
  headline: string;
  subline: string;
  badge: string;
  visualType: 'hero' | 'chat' | 'games' | 'privacy' | 'cta';
}

export interface PromoVideoScript {
  title: string;
  totalDurationSec: number;
  voiceoverBn: string;
  ctaLabel: string;
  cinematicPrompt?: string;
  scenes: PromoVideoScene[];
}

export interface AdminAiActionResult {
  type:
    | 'set_shutdown'
    | 'set_ticker'
    | 'update_theme'
    | 'update_site_text'
    | 'toggle_feature'
    | 'generate_promo_video';
  summary: string;
}

