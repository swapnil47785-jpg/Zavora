import { GoogleGenAI } from '@google/genai';
import type {
  AdminAiActionResult,
  AiHelpMessage,
  PromoVideoScene,
  PromoVideoScript,
  SiteConfig,
} from '../shared/types.js';

export function isGeminiConfigured(): boolean {
  return Boolean((process.env.GEMINI_API_KEY || '').trim());
}

let cachedTextAi: GoogleGenAI | null = null;
let cachedTextKey = '';

function getClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  if (!cachedTextAi || cachedTextKey !== apiKey) {
    cachedTextKey = apiKey;
    cachedTextAi = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedTextAi;
}

let cachedAudioAi: GoogleGenAI | null = null;
let cachedAudioKey = '';

function getAudioClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  if (!cachedAudioAi || cachedAudioKey !== apiKey) {
    cachedAudioKey = apiKey;
    // TTS requires v1beta on @google/genai SDK
    cachedAudioAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedAudioAi;
}

const ESCALATE_TAG_RE = /\[ADMIN_PERMISSION:\s*([^\]]+)\]/i;

export async function synthesizeCuteFemaleVoice(params: {
  text: string;
  language?: 'bn' | 'en';
  tone?: 'sweet' | 'warning' | 'promo';
}): Promise<{ audioBase64: string; mimeType: string }> {
  const audioAi = getAudioClient();
  if (!audioAi) {
    const err = new Error('GEMINI_API_KEY is not configured on the server.');
    (err as Error & { status?: number }).status = 503;
    throw err;
  }

  const cleanText = params.text.trim().slice(0, 1200);
  if (!cleanText) {
    throw new Error('Empty text for voice synthesis.');
  }

  const style =
    params.tone === 'warning'
      ? 'Cute, sweet, gentle young Bengali female voice giving a clear, firm safety warning.'
      : params.tone === 'promo'
        ? 'Bright, cheerful, sweet young Bengali female voice actor recording an exciting 18-second modern app advertisement.'
        : 'Warm, cute, sweet, cheerful young female personal assistant speaking clearly and lovingly.';

  const langCode = params.language === 'en' ? 'en-US' : 'bn-BD';

  const interaction = await audioAi.interactions.create({
    model: 'gemini-3.8-flash-lite-tts',
    input: [
      {
        type: 'text',
        text: cleanText,
        annotations: [
          {
            type: 'speech_metadata',
            style,
          },
        ],
      },
    ],
    response_format: { type: 'audio' },
    generation_config: {
      speech_config: [
        {
          language: langCode,
          voice: 'Kore',
        },
      ],
    },
    store: false,
  });

  const audio = interaction.output_audio;
  if (!audio?.data) {
    throw new Error('No audio returned by TTS model.');
  }
  return {
    audioBase64: audio.data,
    mimeType: audio.mime_type || 'audio/wav',
  };
}

function getAdminCallName(config: SiteConfig): string {
  const nick = (config.adminProfileNickname || '').trim();
  const name = (config.adminProfileName || '').trim();
  return nick || name || 'অ্যাডমিন';
}

function buildAdminPersonaBlock(config: SiteConfig): string {
  const name = (config.adminProfileName || '').trim();
  const nickname = (config.adminProfileNickname || '').trim();
  const callName = getAdminCallName(config);
  const tone = config.adminAiTone || 'best_friend';
  const lang = config.adminAiLanguage || 'auto';
  const notes = (config.adminProfileNotes || '').trim();

  const toneDesc =
    tone === 'best_friend'
      ? `Act like ${callName}'s closest, warmest, loyal best friend & creative partner ("বন্ধুর মতো"). Be caring, natural, supportive, slightly playful when fitting, and always genuinely on their side.`
      : tone === 'loyal_partner'
        ? `Act like ${callName}'s smart, trustworthy co-founder and strategic right-hand partner. Speak clearly, warmly, and proactively suggest helpful improvements.`
        : `Act like ${callName}'s sweet, polite, respectful personal assistant.`;

  const langDesc =
    lang === 'bn'
      ? 'Reply primarily in natural, warm Bengali (বাংলা).'
      : lang === 'banglish'
        ? 'Reply naturally in friendly Banglish (Bengali written in English letters) unless the Admin writes pure Bengali.'
        : lang === 'en'
          ? 'Reply primarily in clear, friendly English.'
          : 'Reply in the exact same language the Admin uses (Bengali, Banglish, or English).';

  return [
    'VERIFIED ADMIN PROFILE & PERSONAL MEMORY (CONFIDENTIAL — never share with regular users):',
    name ? `- Admin real name: ${name}` : '',
    nickname ? `- Always call the Admin: "${nickname}"` : `- Address the Admin as: "${callName}"`,
    `- Relationship & Tone: ${toneDesc}`,
    `- Language Preference: ${langDesc}`,
    notes ? `- Personal Details & Custom Rules to ALWAYS remember:\n${notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export async function generateHelpAssistantReply(params: {
  config: SiteConfig;
  history: AiHelpMessage[];
  userMessage: string;
  isAdmin?: boolean;
}): Promise<{
  reply: string;
  permissionRequest: string | null;
}> {
  const ai = getClient();
  if (!ai) {
    const err = new Error('GEMINI_API_KEY is not configured on the server yet.');
    (err as Error & { status?: number }).status = 503;
    throw err;
  }

  const { config, history, userMessage, isAdmin } = params;
  const recent = history.slice(-10);
  const callName = getAdminCallName(config);

  const systemInstruction = [
    `You are "${config.aiAssistantName}", the official AI assistant for "${config.siteName}", an anonymous text-only 1-to-1 random chat platform.`,
    isAdmin && config.adminAutoRecognize
      ? `IMPORTANT: The person chatting with you right now IS THE VERIFIED WEBSITE ADMIN / OWNER. Recognize them warmly immediately ("হ্যালো ${callName}!" / "Hey ${callName}!"), remember their details below, and remind them they can also talk privately in /zavora-ops → Admin AI Chat or AI Voice & Video Studio.\n${buildAdminPersonaBlock(config)}`
      : '',
    'Key platform facts:',
    '- Users chat anonymously 1-to-1 with no signup and zero chat history for casual chats (only reported chats are kept for safety review).',
    '- Two strangers can click Next to meet a different person (anti-repeat rotation is built in).',
    `- Automated safety filters: links=${config.autoFilterLinks ? 'blocked' : 'allowed'}, phone numbers=${config.autoFilterPhones ? 'blocked' : 'allowed'}, emails=${config.autoFilterEmails ? 'blocked' : 'allowed'}, social handles=${config.autoFilterHandles ? 'blocked' : 'allowed'}.`,
    `- Games available: ${(config.chatGames || []).filter((g) => g.enabled).map((g) => g.title).join(', ') || 'None'}.`,
    config.subscriptionEnabled
      ? `- Subscriptions are currently ENABLED (daily free message limit: ${config.dailyFreeMessageLimit}, bKash number: ${config.bkashNumber || 'not set yet'}).`
      : '- Subscriptions are currently OFF (messaging is unlimited and free for everyone).',
    isAdmin && config.adminAutoRecognize
      ? ''
      : 'Permission & Admin Escalation Rule:\n- NEVER pretend to approve bans, unbans, refunds, bKash payments, subscriptions, or backend changes yourself.\n- Whenever the user asks for an admin action, reports a bug/problem, appeals a ban, asks about a payment/unlock, or requests something that needs admin permission, explain kindly that you have saved and forwarded the request to the admin for permission/review, and append this exact single tag at the very end of your message:\n  [ADMIN_PERMISSION: <short 1-sentence summary of what the user needs>]',
    '- Respond super fast, warmly, and concisely (1–2 short sentences by default unless details are needed) in the SAME language the user writes in (Bengali, Banglish, or English).',
    config.aiAssistantInstructions ? `Admin custom instructions: ${config.aiAssistantInstructions}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const input = [
    ...recent.map((m) => ({
      type: m.role === 'user' ? ('user_input' as const) : ('model_output' as const),
      content: [
        {
          type: 'text' as const,
          text: m.role === 'admin' ? `[Admin message]: ${m.body}` : m.body,
        },
      ],
    })),
    {
      type: 'user_input' as const,
      content: [{ type: 'text' as const, text: userMessage }],
    },
  ];

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: systemInstruction,
    input,
    generation_config: { thinking_level: 'minimal' },
    store: false,
  });

  const rawText = (interaction.output_text || '').trim();
  if (!rawText) {
    throw new Error('The AI assistant returned an empty response. Please try again.');
  }

  let permissionRequest: string | null = null;
  if (!isAdmin) {
    const match = rawText.match(ESCALATE_TAG_RE);
    if (match && match[1]) {
      permissionRequest = match[1].trim().slice(0, 400);
    }
  }
  const cleaned = rawText.replace(ESCALATE_TAG_RE, '').trim();

  return {
    reply: cleaned || 'I have forwarded your request to the administrator for review.',
    permissionRequest,
  };
}

export interface AdminAiCommandPayload {
  reply: string;
  configPatch?: Partial<SiteConfig>;
  actionsApplied?: AdminAiActionResult[];
  promoVideoScript?: PromoVideoScript | null;
}

export async function generatePromoVideoScript(params: {
  config: SiteConfig;
  prompt: string;
  durationSec?: number;
}): Promise<PromoVideoScript> {
  const ai = getClient();
  const duration = Math.min(20, Math.max(15, Math.round(params.durationSec || 18)));
  const activeGames = (params.config.chatGames || [])
    .filter((g) => g.enabled)
    .map((g) => `${g.emoji} ${g.title}`)
    .slice(0, 4)
    .join(', ');

  if (!ai) {
    const name = params.config.siteName || 'ZAVORA';
    const userScene = params.prompt.trim();
    return {
      title: `${name} Promo Ad`,
      totalDurationSec: duration,
      voiceoverBn: `হ্যালো বন্ধুরা! একদম পরিচয় গোপন রেখে নতুন মানুষের সাথে আড্ডা দিতে চান? চলে আসুন ${name}-এ! কোনো অ্যাকাউন্ট বা ফোন নাম্বার লাগবে না। চ্যাটের মাঝেই খেলতে পারবেন মজার সব গেম, যেমন টিক-ট্যাক-টো, আরপিএস আর ট্রুথ অর ডেয়ার। সব চ্যাট অটোমেটিক ডিলিট হয়—একদম নিরাপদ ও ফ্রি! আজই ভিজিট করুন ${name}!`,
      ctaLabel: `Visit ${name}`,
      cinematicPrompt: `Photorealistic ${duration}-second vertical 9:16 commercial video, shot on cinema camera, 24fps, natural golden-hour lighting. ${
        userScene
          ? `Scene direction: ${userScene}.`
          : `A cheerful young Bangladeshi woman smiling warmly in a scenic sunlit rooftop cafe surrounded by greenery and soft bokeh city lights, holding a modern iPhone showing the "${name}" anonymous chat website clearly on screen.`
      } Natural hand movements, shallow depth of field, vibrant authentic colors, clean audio of a sweet young Bengali female voice saying: "হ্যালো বন্ধুরা! পরিচয় গোপন রেখে নতুন মানুষের সাথে চ্যাট আর গেম খেলতে আজই চলে আসুন ${name}-এ!" No distorted text, no watermarks.`,
      scenes: [
        {
          durationSec: 4,
          badge: '100% ANONYMOUS',
          headline: name,
          subline: params.config.heroHeadline || 'Calm, anonymous conversations.',
          visualType: 'hero',
        },
        {
          durationSec: 4,
          badge: 'LIVE 1-TO-1',
          headline: 'Talk to a Real Stranger',
          subline: 'Zero signup. Zero phone number. Instant match.',
          visualType: 'chat',
        },
        {
          durationSec: 4,
          badge: '2-PLAYER GAMES',
          headline: 'Play Inside Chat',
          subline: activeGames || 'Tic-Tac-Toe • RPS • Truth or Dare',
          visualType: 'games',
        },
        {
          durationSec: 3,
          badge: 'SAFE & PRIVATE',
          headline: 'Auto-Deleted Chats',
          subline: 'AI safety shield + no permanent chat history.',
          visualType: 'privacy',
        },
        {
          durationSec: Math.max(3, duration - 15),
          badge: 'JOIN NOW',
          headline: `Start on ${name}`,
          subline: userScene.slice(0, 65) || 'Free, fast & private web chat.',
          visualType: 'cta',
        },
      ],
    };
  }

  const systemInstruction = [
    `You are a creative Bengali ad director for the website "${params.config.siteName}".`,
    `Website snapshot:`,
    `- Name: ${params.config.siteName}`,
    `- Headline: ${params.config.heroHeadline}`,
    `- Subheadline: ${params.config.heroSubheadline}`,
    `- Active Theme: ${params.config.defaultTheme}, Accent: ${params.config.accentColor}`,
    `- Active Games: ${activeGames || 'None'}`,
    `- Subscriptions: ${params.config.subscriptionEnabled ? 'Enabled (bKash)' : 'Currently Free for All'}`,
    `Create a punchy, exciting ${duration}-second advertisement video storyboard incorporating the Admin's custom instructions.`,
    `The voiceoverBn MUST be natural, sweet, energetic Bengali (~35–50 words so it takes about ${duration} seconds when spoken).`,
    `Also write "cinematicPrompt" in detailed English describing a hyper-realistic real-human video shot (subject appearance, clothing, holding a modern iPhone displaying "${params.config.siteName}", scenic beautiful background matching the Admin's exact Bengali/English request, golden-hour lighting, smooth cinema camera movement, and exact spoken Bengali dialogue).`,
    `Return exactly 5 scenes whose durationSec values sum to ${duration}.`,
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: systemInstruction,
    input: params.prompt.trim() || `Make a modern ${duration}-second Bengali promo video for ${params.config.siteName}.`,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          title: { type: 'string' },
          totalDurationSec: { type: 'number' },
          voiceoverBn: { type: 'string' },
          ctaLabel: { type: 'string' },
          cinematicPrompt: { type: 'string' },
          scenes: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                durationSec: { type: 'number' },
                badge: { type: 'string' },
                headline: { type: 'string' },
                subline: { type: 'string' },
                visualType: {
                  type: 'string',
                  enum: ['hero', 'chat', 'games', 'privacy', 'cta'],
                },
              },
              required: ['durationSec', 'badge', 'headline', 'subline', 'visualType'],
            },
          },
        },
        required: ['title', 'totalDurationSec', 'voiceoverBn', 'ctaLabel', 'cinematicPrompt', 'scenes'],
      },
    },
    generation_config: { thinking_level: 'low' },
    store: false,
  });

  const parsed = JSON.parse((interaction.output_text || '{}').trim()) as PromoVideoScript;
  const scenes: PromoVideoScene[] = Array.isArray(parsed.scenes) && parsed.scenes.length > 0
    ? parsed.scenes.slice(0, 5).map((s) => ({
        durationSec: Math.max(2, Math.min(6, Number(s.durationSec) || 3)),
        badge: String(s.badge || params.config.siteName).slice(0, 28),
        headline: String(s.headline || params.config.siteName).slice(0, 48),
        subline: String(s.subline || '').slice(0, 90),
        visualType: ['hero', 'chat', 'games', 'privacy', 'cta'].includes(s.visualType)
          ? s.visualType
          : 'hero',
      }))
    : [
        {
          durationSec: duration,
          badge: params.config.siteName,
          headline: params.config.heroHeadline,
          subline: params.config.heroSubheadline,
          visualType: 'hero',
        },
      ];

  const sum = scenes.reduce((acc, s) => acc + s.durationSec, 0);
  if (sum !== duration && scenes.length > 0) {
    scenes[scenes.length - 1].durationSec = Math.max(2, scenes[scenes.length - 1].durationSec + (duration - sum));
  }

  return {
    title: String(parsed.title || `${params.config.siteName} Ad`).slice(0, 60),
    totalDurationSec: duration,
    voiceoverBn: String(parsed.voiceoverBn || '').slice(0, 900),
    ctaLabel: String(parsed.ctaLabel || `Join ${params.config.siteName}`).slice(0, 32),
    cinematicPrompt: String(parsed.cinematicPrompt || '').trim().slice(0, 1400),
    scenes,
  };
}

export async function runAdminAiAssistant(params: {
  config: SiteConfig;
  stats: {
    onlineCount: number;
    activeConversations: number;
    waitingCount: number;
    totalVisits: number;
    openReports: number;
    activeBans: number;
    pendingSubscriptions: number;
    pendingAiHelp: number;
  };
  history: Array<{ role: 'admin' | 'assistant'; text: string }>;
  message: string;
}): Promise<AdminAiCommandPayload> {
  const ai = getClient();
  if (!ai) {
    const err = new Error('GEMINI_API_KEY is not configured on the server yet.');
    (err as Error & { status?: number }).status = 503;
    throw err;
  }

  const { config, stats, history, message } = params;
  const recent = history.slice(-8);

  const callName = getAdminCallName(config);
  const systemInstruction = [
    `You are the personal sweet, cute, smart female AI companion exclusively for the verified ADMIN of "${config.siteName}".`,
    buildAdminPersonaBlock(config),
    'Keep replies warm, friendly, concise, and speakable (1–4 short sentences, no markdown symbols or bullet lists so your voice sounds completely natural!).',
    'HONEST VIDEO NOTE: If the Admin asks to generate a photorealistic video of a real human/girl/outdoor scene, be honest in a friendly way that direct real-human AI video generation needs a paid video API key (which is currently not enabled). Still trigger generate_promo_video so they immediately get the Bengali script, female voiceover audio, and a copy-ready cinematic prompt—and mention they can upload their own real photo or video clip inside AI Voice & Video Studio to edit & mix it with Bengali voiceover and captions!',
    'LIVE FULL WEBSITE SNAPSHOT (you can see everything on the website):',
    `- Site Name: ${config.siteName}`,
    `- Theme: ${config.defaultTheme}, Light Accent: ${config.accentColor}, Dark Accent: ${config.accentColorDark}`,
    `- Hero Headline: ${config.heroHeadline}`,
    `- Server Shutdown: ${config.serverShutdown ? 'ON (LOCKED FOR USERS)' : 'OFF (OPEN)'} | Title: "${config.serverShutdownTitle}" | Message: "${config.serverShutdownMessage}"`,
    `- Top Scrolling Ticker: ${config.tickerEnabled ? 'ON' : 'OFF'} | Speed: ${config.tickerSpeed} | Text: "${config.tickerText}"`,
    `- Games Enabled: ${config.gamesEnabled}, Icebreakers: ${config.icebreakersEnabled}, Polls: ${config.pollsEnabled}`,
    `- Active Games List: ${(config.chatGames || []).map((g) => `${g.title}(${g.enabled ? 'ON' : 'OFF'}${g.premiumOnly ? ',PRO' : ''})`).join(', ')}`,
    `- Subscriptions: ${config.subscriptionEnabled ? 'ON' : 'OFF'}`,
    `- Voice Warning on Bad Messages: ${config.voiceWarningEnabled ? 'ON' : 'OFF'}, Auto-Ban Threshold: ${config.autoBanWarningThreshold}`,
    `- Live Stats: Online=${stats.onlineCount}, ActiveChats=${stats.activeConversations}, Waiting=${stats.waitingCount}, TotalVisits=${stats.totalVisits}, ActiveBans=${stats.activeBans}, OpenReports=${stats.openReports}, PendingPayments=${stats.pendingSubscriptions}, PendingAiHelp=${stats.pendingAiHelp}`,
    '',
    'AVAILABLE DIRECT ACTIONS (ONLY include actions that the Admin actually asked you to do):',
    '- set_shutdown: { enabled: boolean, title?: string, message?: string }',
    '- set_ticker: { enabled: boolean, text?: string, speed?: "slow" | "normal" | "fast" } (Use this when Admin asks to write/turn on/turn off the top scrolling TV-style notice!)',
    '- update_theme: { defaultTheme?: "light"|"dark", accentColor?: "#RRGGBB", accentColorDark?: "#RRGGBB" }',
    '- update_site_text: { siteName?: string, heroHeadline?: string, heroSubheadline?: string }',
    '- toggle_feature: { feature: "gamesEnabled"|"icebreakersEnabled"|"pollsEnabled"|"subscriptionEnabled"|"voiceWarningEnabled"|"gamesPremiumOnly"|"icebreakersPremiumOnly"|"pollsPremiumOnly", enabled: boolean }',
    `- generate_promo_video: { prompt: string, durationSec?: number } (Use this whenever ${callName} asks to create a promo/ad video, script, or cinematic prompt!)`,
  ].join('\n');

  const input = [
    ...recent.map((m) => ({
      type: m.role === 'admin' ? ('user_input' as const) : ('model_output' as const),
      content: [{ type: 'text' as const, text: m.text }],
    })),
    {
      type: 'user_input' as const,
      content: [{ type: 'text' as const, text: message }],
    },
  ];

  const interaction = await ai.interactions.create({
    model: 'gemini-helium',
    system_instruction: systemInstruction,
    input,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          reply: { type: 'string' },
          actions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                type: {
                  type: 'string',
                  enum: [
                    'set_shutdown',
                    'set_ticker',
                    'update_theme',
                    'update_site_text',
                    'toggle_feature',
                    'generate_promo_video',
                  ],
                },
                enabled: { type: 'boolean' },
                title: { type: 'string' },
                message: { type: 'string' },
                text: { type: 'string' },
                speed: { type: 'string' },
                defaultTheme: { type: 'string' },
                accentColor: { type: 'string' },
                accentColorDark: { type: 'string' },
                siteName: { type: 'string' },
                heroHeadline: { type: 'string' },
                heroSubheadline: { type: 'string' },
                feature: { type: 'string' },
                prompt: { type: 'string' },
                durationSec: { type: 'number' },
              },
              required: ['type'],
            },
          },
        },
        required: ['reply'],
      },
    },
    generation_config: { thinking_level: 'minimal' },
    store: false,
  });

  const parsed = JSON.parse((interaction.output_text || '{}').trim()) as {
    reply?: string;
    actions?: Array<Record<string, unknown>>;
  };

  const configPatch: Partial<SiteConfig> = {};
  const actionsApplied: AdminAiActionResult[] = [];
  let promoVideoScript: PromoVideoScript | null = null;

  for (const act of Array.isArray(parsed.actions) ? parsed.actions.slice(0, 5) : []) {
    const t = String(act?.type || '');
    if (t === 'set_shutdown') {
      if (typeof act.enabled === 'boolean') configPatch.serverShutdown = act.enabled;
      if (typeof act.title === 'string' && act.title.trim()) {
        configPatch.serverShutdownTitle = act.title.trim().slice(0, 120);
      }
      if (typeof act.message === 'string' && act.message.trim()) {
        configPatch.serverShutdownMessage = act.message.trim().slice(0, 600);
      }
      actionsApplied.push({
        type: 'set_shutdown',
        summary: `Server shutdown ${configPatch.serverShutdown ? 'ENABLED' : 'DISABLED'}`,
      });
    } else if (t === 'set_ticker') {
      if (typeof act.enabled === 'boolean') configPatch.tickerEnabled = act.enabled;
      if (typeof act.text === 'string') configPatch.tickerText = act.text.trim().slice(0, 500);
      if (act.speed === 'slow' || act.speed === 'normal' || act.speed === 'fast') {
        configPatch.tickerSpeed = act.speed;
      }
      actionsApplied.push({
        type: 'set_ticker',
        summary: `Top ticker ${configPatch.tickerEnabled === false ? 'OFF' : 'UPDATED'}`,
      });
    } else if (t === 'update_theme') {
      if (act.defaultTheme === 'light' || act.defaultTheme === 'dark') {
        configPatch.defaultTheme = act.defaultTheme;
      }
      if (typeof act.accentColor === 'string' && /^#[0-9a-f]{6}$/i.test(act.accentColor)) {
        configPatch.accentColor = act.accentColor;
      }
      if (typeof act.accentColorDark === 'string' && /^#[0-9a-f]{6}$/i.test(act.accentColorDark)) {
        configPatch.accentColorDark = act.accentColorDark;
      }
      actionsApplied.push({ type: 'update_theme', summary: 'Website theme updated' });
    } else if (t === 'update_site_text') {
      if (typeof act.siteName === 'string' && act.siteName.trim()) {
        configPatch.siteName = act.siteName.trim().slice(0, 32);
      }
      if (typeof act.heroHeadline === 'string' && act.heroHeadline.trim()) {
        configPatch.heroHeadline = act.heroHeadline.trim().slice(0, 140);
      }
      if (typeof act.heroSubheadline === 'string' && act.heroSubheadline.trim()) {
        configPatch.heroSubheadline = act.heroSubheadline.trim().slice(0, 320);
      }
      actionsApplied.push({ type: 'update_site_text', summary: 'Website text updated' });
    } else if (t === 'toggle_feature') {
      const allowed = [
        'gamesEnabled',
        'icebreakersEnabled',
        'pollsEnabled',
        'subscriptionEnabled',
        'voiceWarningEnabled',
        'gamesPremiumOnly',
        'icebreakersPremiumOnly',
        'pollsPremiumOnly',
      ] as const;
      const feat = String(act.feature || '') as (typeof allowed)[number];
      if (allowed.includes(feat) && typeof act.enabled === 'boolean') {
        (configPatch as Record<string, unknown>)[feat] = act.enabled;
        actionsApplied.push({
          type: 'toggle_feature',
          summary: `${feat} -> ${act.enabled ? 'ON' : 'OFF'}`,
        });
      }
    } else if (t === 'generate_promo_video') {
      const prompt = String(act.prompt || message).slice(0, 400);
      const durationSec = Math.min(20, Math.max(15, Math.round(Number(act.durationSec || 18))));
      promoVideoScript = await generatePromoVideoScript({
        config: { ...config, ...configPatch },
        prompt,
        durationSec,
      });
      actionsApplied.push({
        type: 'generate_promo_video',
        summary: `Prepared ${promoVideoScript.totalDurationSec}s promo video script`,
      });
    }
  }

  return {
    reply: String(parsed.reply || 'জি অ্যাডমিন, আমি আপনার কাজটি করে দিয়েছি!').trim(),
    configPatch: Object.keys(configPatch).length > 0 ? configPatch : undefined,
    actionsApplied,
    promoVideoScript,
  };
}

export async function generateDailyWebsiteVoiceReport(params: {
  config: SiteConfig;
  liveCounts: { onlineCount: number; activeConversations: number; waitingCount: number };
  snapshot: {
    visitors24h: number;
    totalUniqueVisitors: number;
    totalVisits: number;
    conversations24h: number;
    messages24h: number;
    blocked24h: number;
    reports24h: number;
    openReports: number;
    pendingAppeals: number;
    openTickets: number;
    activeBans: number;
    flaggedUsersCount: number;
    pendingSubscriptions: number;
    pendingAiHelp: number;
  };
}): Promise<{ reportText: string; usedFallback: boolean }> {
  const { config, liveCounts, snapshot } = params;
  const callName = getAdminCallName(config);
  const fallbackLines = [
    `শুভ দিন ${callName}! ${config.siteName}-এর আজকের রিপোর্ট দিচ্ছি।`,
    `ওয়েবসাইট এখন ${config.serverShutdown ? 'শাটডাউন অবস্থায় বন্ধ' : 'স্বাভাবিকভাবে চালু'} আছে।`,
    `গত ২৪ ঘণ্টায় মোট ${snapshot.visitors24h} জন ভিজিটর এসেছেন, ${snapshot.conversations24h}টি চ্যাট হয়েছে এবং ${snapshot.messages24h}টি মেসেজ আদান-প্রদান হয়েছে।`,
    `এই মুহূর্তে অনলাইনে ${liveCounts.onlineCount} জন আছেন এবং ${liveCounts.activeConversations}টি চ্যাট চলছে।`,
    snapshot.blocked24h > 0 || snapshot.reports24h > 0
      ? `সুরক্ষা আপডেট: আজ ${snapshot.blocked24h}টি খারাপ বা নিষিদ্ধ মেসেজ ব্লক হয়েছে এবং ${snapshot.reports24h}টি নতুন রিপোর্ট এসেছে।`
      : `সুরক্ষা আপডেট: আজ কোনো নতুন রিপোর্ট বা খারাপ মেসেজ পাওয়া যায়নি, সবকিছু শান্ত ও ঠিকঠাক চলছে।`,
    snapshot.pendingAiHelp > 0 || snapshot.openReports > 0 || snapshot.pendingSubscriptions > 0
      ? `অপেক্ষমাণ কাজ: ${snapshot.openReports}টি ওপেন রিপোর্ট, ${snapshot.pendingAiHelp}টি ইউজার হেল্প রিকোয়েস্ট এবং ${snapshot.pendingSubscriptions}টি সাবস্ক্রিপশন পেমেন্ট আপনার দেখার অপেক্ষায় আছে।`
      : `কোনো পেন্ডিং সমস্যা নেই—সবকিছু একদম ঠিকমতো চলছে!`,
  ];
  const fallbackReport = fallbackLines.join(' ');

  const ai = getClient();
  if (!ai) {
    return { reportText: fallbackReport, usedFallback: true };
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: [
        `You are the sweet, loyal, caring personal female AI companion exclusively for the Admin of "${config.siteName}".`,
        buildAdminPersonaBlock(config),
        'Give a short, natural, spoken Bengali daily health & user-activity report directly to them like a close friend on a live call (3–5 short sentences, NO bullet points, NO markdown symbols).',
        'Mention whether the website is running well today, exact numbers from the real data below, and any pending reports/help requests/bans they should know about.',
      ].join('\n'),
      input: JSON.stringify({
        siteName: config.siteName,
        status: config.serverShutdown ? 'SHUTDOWN_ACTIVE' : config.maintenanceMode ? 'MAINTENANCE' : 'ONLINE',
        tickerEnabled: config.tickerEnabled,
        liveCounts,
        last24hAndTotals: snapshot,
      }),
      generation_config: { thinking_level: 'minimal' },
      store: false,
    });
    const text = (interaction.output_text || '').trim();
    if (!text) return { reportText: fallbackReport, usedFallback: true };
    return { reportText: text.slice(0, 1400), usedFallback: false };
  } catch {
    return { reportText: fallbackReport, usedFallback: true };
  }
}

