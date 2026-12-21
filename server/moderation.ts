import type { SiteConfig } from '../shared/types.js';

export interface FilterResult {
  allowed: boolean;
  reason?: string;
  warningBn?: string;
  rule?: 'length' | 'link' | 'phone' | 'email' | 'handle' | 'banned_word' | 'abusive' | 'empty';
}

const URL_REGEX =
  /(?:https?:\/\/|www\.)\S+|\b[a-z0-9][a-z0-9-]{1,61}\.(?:com|net|org|io|bd|me|co|xyz|info|biz|app|dev|gg|ly|link|live|shop|site|online|uk|in|us|tv|cc)\b(?:\/\S*)?/i;

const EMAIL_REGEX = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

// Catches common international and local phone formats (7+ digits with optional separators)
const PHONE_REGEX = /(?:\+?\d[\s\-().]*){7,15}\b/;

const HANDLE_REGEX =
  /(?:^|\s)@[a-z0-9_.]{3,30}\b|\b(?:whatsapp|telegram|insta(?:gram)?|snapchat|discord|facebook|fb\.com|t\.me|wa\.me)\b/i;

// Built-in safety terms for severe abuse/profanity in English, Banglish, and Bengali
const BUILTIN_ABUSIVE_TERMS = [
  'fuck',
  'fucker',
  'motherfucker',
  'bitch',
  'asshole',
  'bastard',
  'slut',
  'whore',
  'rape',
  'rapist',
  'kill yourself',
  'kys',
  'madarchod',
  'magir',
  'khanki',
  'choda',
  'chod',
  'banchod',
  'behenchod',
  'bal',
  'harami',
  'kuttar baccha',
  'মাদারচোদ',
  'খানকি',
  'মাগী',
  'চুদা',
  'বাল',
  'হারামি',
  'কুত্তার বাচ্চা',
  'ধর্ষণ',
  'মরে যা',
];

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
      warningBn: `আপনার মেসেজটি খুব বড়। সর্বোচ্চ ${config.maxMessageLength} অক্ষর লেখা যাবে।`,
    };
  }

  if (config.autoFilterEmails && EMAIL_REGEX.test(cleaned)) {
    return {
      allowed: false,
      rule: 'email',
      reason: 'Sharing email addresses is blocked to protect your privacy.',
      warningBn: 'সতর্কতা! ইমেইল ঠিকানা শেয়ার করা সম্পূর্ণ নিষেধ। নিরাপত্তার জন্য আপনার মেসেজটি ব্লক করা হয়েছে।',
    };
  }

  if (config.autoFilterLinks && URL_REGEX.test(cleaned)) {
    return {
      allowed: false,
      rule: 'link',
      reason: 'External links and domains are blocked to prevent spam and phishing.',
      warningBn: 'সতর্কতা! এখানে কোনো ওয়েবসাইট লিংক দেওয়া সম্পূর্ণ নিষেধ।',
    };
  }

  if (config.autoFilterPhones && PHONE_REGEX.test(cleaned)) {
    return {
      allowed: false,
      rule: 'phone',
      reason: 'Sharing phone numbers is blocked to keep conversations anonymous.',
      warningBn: 'সতর্কতা! ফোন নাম্বার শেয়ার করা সম্পূর্ণ নিষেধ। পরিচয় গোপন রাখুন।',
    };
  }

  if (config.autoFilterHandles && HANDLE_REGEX.test(cleaned)) {
    return {
      allowed: false,
      rule: 'handle',
      reason: 'Social handles and external messaging contact details are not allowed.',
      warningBn: 'সতর্কতা! সোশ্যাল মিডিয়া আইডি বা যোগাযোগের ঠিকানা দেওয়া নিষেধ।',
    };
  }

  const normalized = normalizeForMatch(cleaned);
  for (const word of BUILTIN_ABUSIVE_TERMS) {
    const target = normalizeForMatch(word);
    if (!target) continue;
    if (normalized.includes(target)) {
      const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const boundary = /^[a-z0-9]+$/i.test(target) ? new RegExp(`\\b${escaped}\\b`, 'i') : null;
      if (!boundary || boundary.test(normalized)) {
        return {
          allowed: false,
          rule: 'abusive',
          reason: 'Abusive language or profanity is strictly forbidden here.',
          warningBn:
            'সতর্কতা! আপনি খারাপ কথা বা গালি দিয়েছেন। এখানে কাউকে খারাপ কথা বলা বা গালি দেওয়া সম্পূর্ণ নিষেধ।',
        };
      }
    }
  }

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
          warningBn:
            'সতর্কতা! আপনি নিষিদ্ধ বা খারাপ ভাষা ব্যবহার করেছেন। নিরাপত্তার জন্য এটি সম্পূর্ণ নিষিদ্ধ।',
        };
      }
    }
  }

  return { allowed: true };
}

