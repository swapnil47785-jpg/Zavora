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

// Comprehensive Bangladeshi / Bengali, Banglish & English abuse, vulgarity, sexual harassment,
// family abuse, hate speech, and violent threat terms (word-boundary checked where short/ambiguous).
const BENGALI_STRICT_WORDS: readonly string[] = [
  // Short or ambiguous Bengali words that MUST respect Bengali word boundaries
  // so polite words like "বালিকা", "বালিশ", "বালি", "ধন্যবাদ", "বাড়ি" are NEVER flagged.
  'বাল',
  'বালের',
  'বাঁড়া',
  'বাড়া',
  'ধোন',
  'ধন',
  'চুদা',
  'চোদা',
  'চুদ',
  'চোদ',
  'চোদে',
  'চুদব',
  'চুদবো',
  'চুদি',
  'চোদি',
  'চুদির',
  'চুদাই',
  'মাগী',
  'মাগি',
  'মাগির',
  'ভোদা',
  'ভোদাই',
  'পোঁদ',
  'পোদ',
  'পুটকি',
  'পুটকী',
  'পাছা',
  'পাঁছা',
  'নুনু',
  'গুদ',
  'গুদের',
  'যোনি',
  'লিঙ্গ',
  'মাল',
  'বেশ্যা',
  'বেশ্যার',
  'রেন্ডি',
  'রান্ডি',
  'রান্ডী',
  'ছিনাল',
  'ছিনা',
  'পতিতা',
  'হারামি',
  'হারামী',
  'হারামজাদা',
  'হারামজাদী',
  'হারামখোর',
  'জারজ',
  'বেজন্মা',
  'কুত্তা',
  'কুত্তার',
  'কুকুর',
  'কুকুরের',
  'শুয়োর',
  'শুওর',
  'শুয়োরের',
  'শুওরের',
  'শালা',
  'শালী',
  'সালি',
  'মাদারচোদ',
  'মাদারচুদ',
  'বাইনচোদ',
  'বোনচোদ',
  'বানচোদ',
  'বেহেনচোদ',
  'খানকি',
  'খানকী',
  'খানকির',
  'চুদানির',
  'চুদিরভাই',
  'চুদনা',
  'চোদনা',
  'নটি',
  'নটী',
  'খাঁকি',
  'খেমটা',
  'হিজড়া',
  'ধর্ষণ',
  'ধর্ষক',
  'হস্তমৈথুন',
  'বীর্য',
  'মাস্টারবেট',
  'আত্মহত্যা',
  'গাধা',
  'ছাগল',
  'বলদ',
  'হাউয়া',
  'ফালতু',
  'বদমাশ',
  'লুচ্চা',
  'বখাটে',
  'দালাল',
  'চামচা',
  'মালখোর',
  'গাঁজাখোর',
  'মদখোর',
  'ইতর',
  'অভদ্র',
  'অসভ্য',
  'নপুংসক',
];

const BENGALI_SUBSTRING_PHRASES: readonly string[] = [
  'মাদারচোদ',
  'মাদারচুদ',
  'বাইনচোদ',
  'বাইনচুদ',
  'বোনচোদ',
  'বোনচুদ',
  'বানচোদ',
  'বেহেনচোদ',
  'খানকির পোলা',
  'খানকির বাচ্চা',
  'খানকি মাগি',
  'খানকি মাগী',
  'মাগির পোলা',
  'মাগির বাচ্চা',
  'চুদির ভাই',
  'চুদানির পো',
  'কুত্তার বাচ্চা',
  'কুকুরের বাচ্চা',
  'শুয়োরের বাচ্চা',
  'শুওরের বাচ্চা',
  'হারামির বাচ্চা',
  'মরে যা',
  'মরে যাও',
  'খুন করব',
  'মেরে ফেলব',
  'মেরে ফেলবো',
  'গলা কেটে',
  'চোদাচুদি',
  'চুদাচুদি',
  'তোমার মাকে',
  'তোর মাকে',
  'তোর বোনকে',
  'তোর মারে',
  'তোর বোনেরে',
  'নিজের মারে',
  'ধর্ষণ করব',
  'রেপ করব',
  'নগ্ন ছবি',
  'নুড দাও',
  'সেক্স কর',
  'চুষে দে',
  'চুষে খা',
  'মাল ফেলা',
  'বাল ফালা',
  'বালের কথা',
  'ধোন খা',
  'গুদ মার',
  'পুটকি মার',
  'পোঁদ মার',
  'গালি দে',
  'চোদার',
  'চুদবি',
  'চোদবি',
];

const ROMAN_BOUNDARY_WORDS: readonly string[] = [
  // Banglish BD slurs & profanity
  'madarchod',
  'madarchud',
  'madrchod',
  'mdrchod',
  'maderchod',
  'madarcod',
  'mc',
  'banchod',
  'bainchod',
  'bainchud',
  'bonchod',
  'behenchod',
  'bhenchod',
  'benchod',
  'bhosdike',
  'bhosdi',
  'bc',
  'khanki',
  'khankir',
  'khankimagi',
  'khankipola',
  'magi',
  'magir',
  'magipola',
  'choda',
  'chuda',
  'chudi',
  'chodi',
  'chod',
  'chud',
  'chodna',
  'chudna',
  'chudbo',
  'chodbo',
  'chudai',
  'chodai',
  'chudir',
  'chudirbhai',
  'chudli',
  'chudbi',
  'chodbi',
  'chodachudi',
  'chudachudi',
  'boda',
  'bhoda',
  'vodai',
  'buda',
  'voda',
  'gude',
  'gud',
  'guder',
  'bara',
  'banra',
  'bal',
  'baal',
  'baler',
  'dhon',
  'dhoner',
  'nunu',
  'putki',
  'pond',
  'pacha',
  'besha',
  'bessha',
  'beshya',
  'randi',
  'rendi',
  'chinal',
  'potita',
  'noti',
  'harami',
  'haramjada',
  'haramjadi',
  'haramkhor',
  'jaroj',
  'bejonma',
  'kutta',
  'kuttar',
  'kukur',
  'kukurer',
  'shuyor',
  'shuyorer',
  'suor',
  'suorer',
  'sala',
  'shala',
  'shali',
  'sali',
  'luchcha',
  'lucca',
  'bodmash',
  'bokhate',
  'hijra',
  'gandu',
  'gaandu',
  'chutiya',
  'chutia',
  'loda',
  'lauda',
  'lavda',
  'lund',
  'jhat',
  'kutta',
  'kutti',
  'gadha',
  'chagol',
  'bolod',
  'itor',
  'nude',
  'nudes',
  'sex',
  'sexy',
  'porn',
  'porno',
  'xxx',
  'boob',
  'boobs',
  'tits',
  'nipple',
  'blowjob',
  'handjob',
  'dildo',
  'vagina',
  'penis',
  'dick',
  'cock',
  'pussy',
  'cunt',
  'bastard',
  'bitch',
  'bitches',
  'fuck',
  'fucker',
  'fucking',
  'fucked',
  'fck',
  'fuk',
  'motherfucker',
  'mofo',
  'mf',
  'asshole',
  'arsehole',
  'slut',
  'whore',
  'hoe',
  'skank',
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'rape',
  'rapist',
  'kys',
  'stfu',
  'wtf',
  'bullshit',
  'shithead',
  'dickhead',
  'dumbass',
  'jackass',
  'sonofabitch',
  'pervert',
  'pedo',
  'pedophile',
  'cp',
];

const ROMAN_PHRASES: readonly string[] = [
  'kill yourself',
  'go die',
  'i will kill you',
  'kuttar baccha',
  'kuttarr baccha',
  'kukurer baccha',
  'shuyorer baccha',
  'suorer baccha',
  'haramir baccha',
  'khankir pola',
  'khankir baccha',
  'khanki magi',
  'magir pola',
  'magir baccha',
  'chudir bhai',
  'chudanir po',
  'tor mare',
  'tor bonere',
  'tor ma ke',
  'tor bon ke',
  'send nudes',
  'suck my',
  'lick my',
  'son of a bitch',
  'piece of shit',
  'fuck you',
  'fuck off',
  'f u c k',
  'more ja',
  'mere felbo',
  'khun korbo',
  'rape korbo',
  'gud mar',
  'putki mar',
  'pond mar',
  'dhon kha',
  'bal fal',
  'baler kotha',
];

// Severe multi-char words checked even when broken up with dots/spaces/dashes (e.g. "m.a.d.a.r.c.h.o.d", "f_u_c_k")
const SKELETON_SEVERE_WORDS: readonly string[] = [
  'madarchod',
  'madarchud',
  'maderchod',
  'bainchod',
  'behenchod',
  'banchod',
  'motherfucker',
  'khankirpola',
  'khankimagi',
  'magirpola',
  'chudirbhai',
  'kuttarbaccha',
  'kukurerbaccha',
  'shuyorerbaccha',
  'suorerbaccha',
  'haramjada',
  'haramkhor',
  'bhosdike',
  'asshole',
  'bastard',
  'nigger',
  'faggot',
  'blowjob',
  'handjob',
  'fuckyou',
  'killyourself',
  'sendnudes',
  'মাদারচোদ',
  'মাদারচুদ',
  'বাইনচোদ',
  'বোনচোদ',
  'বানচোদ',
  'বেহেনচোদ',
  'খানকিরপোলা',
  'খানকিমাগি',
  'খানকিমাগী',
  'মাগিরপোলা',
  'কুত্তারবাচ্চা',
  'শুয়োরেরবাচ্চা',
  'হারামজাদা',
  'হারামখোর',
];

function stripInvisible(input: string): string {
  return input.replace(/[\u200B-\u200D\uFEFF\u00AD]/g, '');
}

function normalizeText(input: string): string {
  return stripInvisible(input)
    .toLowerCase()
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim();
}

function collapseRepeats(input: string): string {
  // Collapse 3+ repeated latin/bengali chars to 1 (e.g., "fuuuuck" -> "fuck", "মাগীীী" -> "মাগী")
  // and 2 repeated vowels/chars handled gently for romanized words
  return input.replace(/([a-z\u0980-\u09FF])\1{2,}/g, '$1');
}

function normalizeLeet(input: string): string {
  return input
    .replace(/@/g, 'a')
    .replace(/4/g, 'a')
    .replace(/3/g, 'e')
    .replace(/1/g, 'i')
    .replace(/!/g, 'i')
    .replace(/0/g, 'o')
    .replace(/\$/g, 's')
    .replace(/5/g, 's')
    .replace(/7/g, 't')
    .replace(/ph/g, 'f');
}

function makeSkeleton(input: string): string {
  return collapseRepeats(normalizeLeet(normalizeText(input))).replace(/[^a-z\u0980-\u09FF]/g, '');
}

function isBengaliChar(ch: string | undefined): boolean {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return code >= 0x0980 && code <= 0x09ff;
}

function hasBengaliWordMatch(text: string, term: string): boolean {
  let idx = text.indexOf(term);
  while (idx !== -1) {
    const before = idx > 0 ? text[idx - 1] : undefined;
    const after = idx + term.length < text.length ? text[idx + term.length] : undefined;
    if (!isBengaliChar(before) && !isBengaliChar(after)) {
      return true;
    }
    idx = text.indexOf(term, idx + 1);
  }
  return false;
}

function matchesRomanWord(text: string, word: string): boolean {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`, 'i').test(text);
}

const TOKEN_SKELETON_WORDS: ReadonlySet<string> = new Set([
  'fuck',
  'fucker',
  'fucking',
  'bitch',
  'slut',
  'whore',
  'cunt',
  'rape',
  'rapist',
  'nude',
  'nudes',
  'porn',
  'dick',
  'cock',
  'pussy',
  'boobs',
  'madarchod',
  'madarchud',
  'banchod',
  'bainchod',
  'behenchod',
  'khanki',
  'magi',
  'choda',
  'chuda',
  'chudi',
  'chodi',
  'chodna',
  'chudna',
  'vodai',
  'bhoda',
  'putki',
  'besha',
  'bessha',
  'randi',
  'rendi',
  'chinal',
  'harami',
  'haramjada',
  'kutta',
  'shuyor',
  'suor',
  'gandu',
  'chutiya',
  'baler',
  'dhon',
  'মাদারচোদ',
  'মাদারচুদ',
  'বাইনচোদ',
  'বোনচোদ',
  'খানকি',
  'খানকী',
  'মাগী',
  'মাগি',
  'চুদা',
  'চোদা',
  'ভোদাই',
  'ভোদা',
  'পুটকি',
  'বেশ্যা',
  'রান্ডি',
  'রেন্ডি',
  'ছিনাল',
  'হারামি',
  'হারামজাদা',
  'কুত্তা',
  'ধর্ষণ',
]);

function checkAbusiveContent(raw: string, customBannedWords: string[]): FilterResult | null {
  const base = normalizeText(raw);
  const collapsed = collapseRepeats(base);
  const leet = normalizeLeet(collapsed);
  const skeleton = makeSkeleton(raw);
  const tokenSkeletons = base.split(/\s+/).map((tok) => makeSkeleton(tok)).filter(Boolean);

  // 1. Check Bengali exact multi-word / unmistakable phrases
  for (const phrase of BENGALI_SUBSTRING_PHRASES) {
    if (base.includes(phrase) || collapsed.includes(phrase)) {
      return {
        allowed: false,
        rule: 'abusive',
        reason: 'Abusive language or profanity is strictly forbidden here.',
        warningBn:
          'সতর্কতা! আপনি খারাপ কথা বা গালি দিয়েছেন। এখানে কাউকে গালি দেওয়া বা খারাপ কথা বলা সম্পূর্ণ নিষেধ।',
      };
    }
  }

  // 2. Check Bengali single words with strict Bengali boundary matching
  for (const word of BENGALI_STRICT_WORDS) {
    if (hasBengaliWordMatch(base, word) || hasBengaliWordMatch(collapsed, word)) {
      return {
        allowed: false,
        rule: 'abusive',
        reason: 'Abusive language or profanity is strictly forbidden here.',
        warningBn:
          'সতর্কতা! আপনি খারাপ কথা বা গালি দিয়েছেন। এখানে কাউকে গালি দেওয়া বা খারাপ কথা বলা সম্পূর্ণ নিষেধ।',
      };
    }
  }

  // 3. Check Romanized Banglish / English phrases
  for (const phrase of ROMAN_PHRASES) {
    if (base.includes(phrase) || collapsed.includes(phrase) || leet.includes(phrase)) {
      return {
        allowed: false,
        rule: 'abusive',
        reason: 'Abusive language or profanity is strictly forbidden here.',
        warningBn:
          'সতর্কতা! আপনি খারাপ কথা বা গালি দিয়েছেন। এখানে কাউকে গালি দেওয়া বা খারাপ কথা বলা সম্পূর্ণ নিষেধ।',
      };
    }
  }

  // 4. Check Romanized Banglish / English single words with strict word boundaries
  for (const word of ROMAN_BOUNDARY_WORDS) {
    if (
      matchesRomanWord(base, word) ||
      matchesRomanWord(collapsed, word) ||
      matchesRomanWord(leet, word)
    ) {
      return {
        allowed: false,
        rule: 'abusive',
        reason: 'Abusive language or profanity is strictly forbidden here.',
        warningBn:
          'সতর্কতা! আপনি খারাপ কথা বা গালি দিয়েছেন। এখানে কাউকে গালি দেওয়া বা খারাপ কথা বলা সম্পূর্ণ নিষেধ।',
      };
    }
  }

  // 5. Anti-evasion per-token skeleton check (catches "f_u_c_k", "m.a.g.i", "খ_া_ন_ক_ি" without false positives)
  for (const tok of tokenSkeletons) {
    if (TOKEN_SKELETON_WORDS.has(tok)) {
      return {
        allowed: false,
        rule: 'abusive',
        reason: 'Abusive language or profanity is strictly forbidden here.',
        warningBn:
          'সতর্কতা! আপনি খারাপ কথা বা গালি দিয়েছেন। এখানে কাউকে গালি দেওয়া বা খারাপ কথা বলা সম্পূর্ণ নিষেধ।',
      };
    }
  }

  // 6. Anti-evasion full-message skeleton check for spaced/dotted/symbol-split severe slurs
  for (const severe of SKELETON_SEVERE_WORDS) {
    if (skeleton.includes(severe)) {
      return {
        allowed: false,
        rule: 'abusive',
        reason: 'Abusive language or profanity is strictly forbidden here.',
        warningBn:
          'সতর্কতা! আপনি খারাপ কথা বা গালি দিয়েছেন। এখানে কাউকে গালি দেওয়া বা খারাপ কথা বলা সম্পূর্ণ নিষেধ।',
      };
    }
  }

  // 6. Admin-configured custom banned words list
  for (const word of customBannedWords) {
    const target = normalizeText(word);
    if (!target) continue;
    const isAscii = /^[a-z0-9]+$/i.test(target);
    const isBnSingle = /^[\u0980-\u09FF]+$/.test(target);
    const hit = isAscii
      ? matchesRomanWord(base, target) || matchesRomanWord(collapsed, target) || matchesRomanWord(leet, target)
      : isBnSingle
        ? hasBengaliWordMatch(base, target) || hasBengaliWordMatch(collapsed, target)
        : base.includes(target) || collapsed.includes(target);
    if (hit) {
      return {
        allowed: false,
        rule: 'banned_word',
        reason: 'This message contains language restricted by community safety rules.',
        warningBn:
          'সতর্কতা! আপনি নিষিদ্ধ বা খারাপ ভাষা ব্যবহার করেছেন। নিরাপত্তার জন্য এটি সম্পূর্ণ নিষিদ্ধ।',
      };
    }
  }

  return null;
}

export function filterOutgoingMessage(rawText: string, config: SiteConfig): FilterResult {
  const cleaned = stripInvisible(rawText).trim();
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

  // Always check profanity / abuse FIRST so even messages containing links + slurs trigger the abusive ban rule immediately
  const abusiveHit = checkAbusiveContent(cleaned, config.bannedWords || []);
  if (abusiveHit) return abusiveHit;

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

  return { allowed: true };
}
