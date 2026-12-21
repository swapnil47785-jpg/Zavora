import type { SiteConfig } from '../shared/types.js';

export interface FilterResult {
  allowed: boolean;
  reason?: string;
  rule?: 'length' | 'link' | 'phone' | 'email' | 'handle' | 'banned_word' | 'empty';
}

const URL_REGEX =
  /(?:https?:\/\/|www\.)\S+|\b[a-z0-9][a-z0-9-]{1,61}\.(?:com|net|org|io|bd|me|co|xyz|info|biz|app|dev|gg|ly|link|live|shop|site|online|uk|in|us|tv|cc)\b(?:\/\S*)?/i;

const EMAIL_REGEX = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

// Catches common international and local phone formats (7+ digits with optional separators)
const PHONE_REGEX = /(?:\+?\d[\s\-().]*){7,15}\b/;

const HANDLE_REGEX =
  /(?:^|\s)@[a-z0-9_.]{3,30}\b|\b(?:whatsapp|telegram|insta(?:gram)?|snapchat|discord|facebook|fb\.com|t\.me|wa\.me)\b/i;

function normalizeForMatch(input: string): string {
  return input
    .toLowerCase()
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function filterOutgoingMessage(rawText: string, config: SiteConfig): FilterResult {
  const cleaned = rawText.replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  if (!cleaned) {
    return { allowed: false, rule: 'empty', reason: 'Message cannot be empty.' };
  }

  if (config.maxMessageLength > 0 && cleaned.length > config.maxMessageLength) {
    return {
      allowed: false,
      rule: 'length',
      reason: `Messages are limited to ${config.maxMessageLength} characters.`,
    };
  }

  if (config.autoFilterEmails && EMAIL_REGEX.test(cleaned)) {
    return {
      allowed: false,
      rule: 'email',
      reason: 'Sharing email addresses is blocked to protect your privacy.',
    };
  }

  if (config.autoFilterLinks && URL_REGEX.test(cleaned)) {
    return {
      allowed: false,
      rule: 'link',
      reason: 'External links and domains are blocked to prevent spam and phishing.',
    };
  }

  if (config.autoFilterPhones && PHONE_REGEX.test(cleaned)) {
    return {
      allowed: false,
      rule: 'phone',
      reason: 'Sharing phone numbers is blocked to keep conversations anonymous.',
    };
  }

  if (config.autoFilterHandles && HANDLE_REGEX.test(cleaned)) {
    return {
      allowed: false,
      rule: 'handle',
      reason: 'Social handles and external messaging contact details are not allowed.',
    };
  }

  const normalized = normalizeForMatch(cleaned);
  for (const word of config.bannedWords) {
    const target = normalizeForMatch(word);
    if (!target) continue;
    if (normalized.includes(target)) {
      const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const boundary = /^[a-z0-9]+$/i.test(target) ? new RegExp(`\\b${escaped}\\b`, 'i') : null;
      if (!boundary || boundary.test(normalized)) {
        return {
          allowed: false,
          rule: 'banned_word',
          reason: 'This message contains language restricted by community safety rules.',
        };
      }
    }
  }

  return { allowed: true };
}
