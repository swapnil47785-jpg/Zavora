let activeAudioEl: HTMLAudioElement | null = null;

export function stopActiveVoice(): void {
  try {
    if (activeAudioEl) {
      activeAudioEl.pause();
      activeAudioEl.currentTime = 0;
      activeAudioEl = null;
    }
  } catch {
    // ignore
  }
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // ignore
  }
}

export function playBase64Audio(
  base64: string,
  mimeType = 'audio/wav',
  onEnd?: () => void
): boolean {
  if (!base64) return false;
  stopActiveVoice();
  try {
    const cleanMime = mimeType.startsWith('audio/') ? mimeType : 'audio/wav';
    const audio = new Audio(`data:${cleanMime};base64,${base64}`);
    audio.volume = 1;
    activeAudioEl = audio;
    audio.onended = () => {
      if (activeAudioEl === audio) activeAudioEl = null;
      onEnd?.();
    };
    audio.onerror = () => {
      if (activeAudioEl === audio) activeAudioEl = null;
      onEnd?.();
    };
    const p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(() => {
        if (activeAudioEl === audio) activeAudioEl = null;
      });
    }
    return true;
  } catch {
    return false;
  }
}

function pickSweetFemaleVoice(langHint: 'bn' | 'en'): SpeechSynthesisVoice | null {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const femaleHints = /female|woman|girl|kore|zira|aria|jenny|sonia|samantha|victoria|karen|tessa|tanisha|nabanita|priti|riya|aditi|neerja|swara|heera/i;

  if (langHint === 'bn') {
    const bnFemale = voices.find((v) => /^bn/i.test(v.lang) && femaleHints.test(v.name));
    if (bnFemale) return bnFemale;
    const bnAny = voices.find((v) => /^bn/i.test(v.lang));
    if (bnAny) return bnAny;
  }

  const enFemale = voices.find((v) => /^en/i.test(v.lang) && femaleHints.test(v.name));
  if (enFemale) return enFemale;
  return voices.find((v) => /^en/i.test(v.lang)) || voices[0] || null;
}

export function speakSweetFemaleFallback(
  text: string,
  opts?: { lang?: 'bn' | 'en'; tone?: 'sweet' | 'warning' | 'promo'; onEnd?: () => void }
): boolean {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
    opts?.onEnd?.();
    return false;
  }
  const clean = text.trim();
  if (!clean) {
    opts?.onEnd?.();
    return false;
  }
  stopActiveVoice();
  try {
    const hasBn = /[\u0980-\u09FF]/.test(clean);
    const lang: 'bn' | 'en' = opts?.lang || (hasBn ? 'bn' : 'en');
    const utter = new SpeechSynthesisUtterance(clean);
    utter.lang = lang === 'bn' ? 'bn-BD' : 'en-US';
    const voice = pickSweetFemaleVoice(lang);
    if (voice) utter.voice = voice;
    // Cute sweet gentle female pitch/rate tuning
    utter.pitch = opts?.tone === 'warning' ? 1.08 : opts?.tone === 'promo' ? 1.15 : 1.14;
    utter.rate = opts?.tone === 'warning' ? 0.96 : opts?.tone === 'promo' ? 1.0 : 0.98;
    utter.volume = 1;
    utter.onend = () => opts?.onEnd?.();
    utter.onerror = () => opts?.onEnd?.();
    window.speechSynthesis.speak(utter);
    return true;
  } catch {
    opts?.onEnd?.();
    return false;
  }
}

export function base64ToBlob(base64: string, mimeType = 'audio/wav'): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}
