import { GoogleGenAI } from '@google/genai';
import type { AiHelpMessage, SiteConfig } from '../shared/types.js';

export function isGeminiConfigured(): boolean {
  return Boolean((process.env.GEMINI_API_KEY || '').trim());
}

function getClient(): GoogleGenAI | null {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

const ESCALATE_TAG_RE = /\[ADMIN_PERMISSION:\s*([^\]]+)\]/i;

export async function generateHelpAssistantReply(params: {
  config: SiteConfig;
  history: AiHelpMessage[];
  userMessage: string;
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

  const { config, history, userMessage } = params;
  const recent = history.slice(-14);

  const systemInstruction = [
    `You are "${config.aiAssistantName}", the official Help Center AI assistant for "${config.siteName}", an anonymous text-only 1-to-1 random chat platform.`,
    'Key platform facts:',
    '- Users chat anonymously 1-to-1 with no signup and zero chat history for casual chats (only reported chats are kept for safety review).',
    '- Two strangers can click Next to meet a different person (anti-repeat rotation is built in).',
    `- Automated safety filters: links=${config.autoFilterLinks ? 'blocked' : 'allowed'}, phone numbers=${config.autoFilterPhones ? 'blocked' : 'allowed'}, emails=${config.autoFilterEmails ? 'blocked' : 'allowed'}, social handles=${config.autoFilterHandles ? 'blocked' : 'allowed'}.`,
    config.subscriptionEnabled
      ? `- Subscriptions are currently ENABLED (daily free message limit: ${config.dailyFreeMessageLimit}, bKash number: ${config.bkashNumber || 'not set yet'}).`
      : '- Subscriptions are currently OFF (messaging is unlimited and free for everyone).',
    'Permission & Admin Escalation Rule:',
    '- NEVER pretend to approve bans, unbans, refunds, bKash payments, subscriptions, or backend changes yourself.',
    '- Whenever the user asks for an admin action, reports a bug/problem, appeals a ban, asks about a payment/unlock, or requests something that needs admin permission, explain kindly that you have saved and forwarded the request to the admin for permission/review, and append this exact single tag at the very end of your message:',
    '  [ADMIN_PERMISSION: <short 1-sentence summary of what the user needs>]',
    '- Respond concisely, warmly, and clearly in the SAME language the user writes in (Bengali, Banglish, or English).',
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
    store: false,
  });

  const rawText = (interaction.output_text || '').trim();
  if (!rawText) {
    throw new Error('The AI assistant returned an empty response. Please try again.');
  }

  let permissionRequest: string | null = null;
  const match = rawText.match(ESCALATE_TAG_RE);
  if (match && match[1]) {
    permissionRequest = match[1].trim().slice(0, 400);
  }
  const cleaned = rawText.replace(ESCALATE_TAG_RE, '').trim();

  return {
    reply: cleaned || 'I have forwarded your request to the administrator for review.',
    permissionRequest,
  };
}
