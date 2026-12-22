import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Info,
  Loader2,
  Megaphone,
  Mic,
  MicOff,
  Play,
  PowerOff,
  Send,
  Sparkles,
  Square,
  Upload,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AdminAiActionResult, PromoVideoScene, PromoVideoScript, SiteConfig } from '../../shared/types.js';
import { base64ToBlob, playBase64Audio, speakSweetFemaleFallback, stopActiveVoice } from '../lib/voice.js';
import { AdminProfileCard } from './AdminProfileCard.js';

interface AdminAiStudioTabProps {
  config: SiteConfig | null;
  authFetch: (path: string, init?: RequestInit) => Promise<Response>;
  onConfigUpdated: (next: SiteConfig) => void;
  showToast: (kind: 'ok' | 'err', text: string) => void;
}

interface StudioMessage {
  id: string;
  role: 'admin' | 'assistant';
  text: string;
  actions?: AdminAiActionResult[];
  audioBase64?: string;
  mimeType?: string;
}

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecLike;
    webkitSpeechRecognition?: new () => SpeechRecLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawWrappedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines = 3
) {
  const words = text.split(/\s+/);
  let line = '';
  const lines: string[] = [];
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
      if (lines.length === maxLines - 1) break;
    } else {
      line = test;
    }
  }
  if (line && lines.length < maxLines) lines.push(line);
  const startY = y - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((l, i) => ctx.fillText(l, x, startY + i * lineHeight));
}

type MediaFilterMode = 'natural' | 'warm' | 'cool' | 'contrast';

function drawCoverMedia(
  ctx: CanvasRenderingContext2D,
  source: HTMLImageElement | HTMLVideoElement,
  srcW: number,
  srcH: number,
  canvasW: number,
  canvasH: number,
  zoom: number
) {
  if (!srcW || !srcH) return;
  const scale = Math.max(canvasW / srcW, canvasH / srcH) * zoom;
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const dx = (canvasW - drawW) / 2;
  const dy = (canvasH - drawH) / 2;
  ctx.drawImage(source, dx, dy, drawW, drawH);
}

function drawSceneFrame(params: {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  t: number; // 0..totalDuration
  totalDuration: number;
  scene: PromoVideoScene;
  sceneProgress: number; // 0..1
  config: SiteConfig;
  ctaLabel: string;
  bgImage?: HTMLImageElement | null;
  bgVideo?: HTMLVideoElement | null;
  mediaFilter?: MediaFilterMode;
  showCardOverlay?: boolean;
}) {
  const {
    ctx,
    w,
    h,
    t,
    totalDuration,
    scene,
    sceneProgress,
    config,
    ctaLabel,
    bgImage,
    bgVideo,
    mediaFilter = 'natural',
    showCardOverlay = true,
  } = params;
  const accent = config.accentColor || '#00F0FF';
  const accentDark = config.accentColorDark || '#00E5F5';
  const siteName = config.siteName || 'ZAVORA';
  const isVertical = h > w;
  const hasRealMedia = Boolean(bgImage || (bgVideo && bgVideo.readyState >= 2));

  if (hasRealMedia) {
    ctx.save();
    if (mediaFilter === 'warm') ctx.filter = 'contrast(1.06) saturate(1.18) sepia(0.14)';
    else if (mediaFilter === 'cool') ctx.filter = 'contrast(1.08) saturate(1.12) hue-rotate(-10deg)';
    else if (mediaFilter === 'contrast') ctx.filter = 'contrast(1.2) brightness(0.9) saturate(1.08)';
    else ctx.filter = 'none';

    const zoom = bgImage ? 1.0 + (t / Math.max(1, totalDuration)) * 0.14 : 1.02;
    if (bgVideo && bgVideo.readyState >= 2) {
      drawCoverMedia(ctx, bgVideo, bgVideo.videoWidth, bgVideo.videoHeight, w, h, zoom);
    } else if (bgImage) {
      drawCoverMedia(ctx, bgImage, bgImage.naturalWidth, bgImage.naturalHeight, w, h, zoom);
    }
    ctx.restore();

    // Soft readability gradient scrim over real media so text stays crisp
    const scrim = ctx.createLinearGradient(0, 0, 0, h);
    scrim.addColorStop(0, 'rgba(6, 12, 18, 0.42)');
    scrim.addColorStop(0.45, 'rgba(6, 12, 18, 0.18)');
    scrim.addColorStop(1, 'rgba(6, 12, 18, 0.78)');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, w, h);
  } else {
    // Dynamic website-matched backdrop gradient
    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#071015');
    grad.addColorStop(0.5, '#0D1E26');
    grad.addColorStop(1, '#071317');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Subtle moving dot grid matching the real website dot background
    const dotSpacing = isVertical ? 36 : 40;
    const offsetX = (t * 14) % dotSpacing;
    const offsetY = (t * 10) % dotSpacing;
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    for (let gx = -dotSpacing + offsetX; gx < w + dotSpacing; gx += dotSpacing) {
      for (let gy = -dotSpacing + offsetY; gy < h + dotSpacing; gy += dotSpacing) {
        ctx.beginPath();
        ctx.arc(gx, gy, 1.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Soft glowing orb using the exact live website accent color
    const orbX = w * (0.5 + 0.18 * Math.sin(t * 0.7));
    const orbY = h * (0.38 + 0.08 * Math.cos(t * 0.55));
    const rad = Math.max(w, h) * 0.55;
    const orb = ctx.createRadialGradient(orbX, orbY, 10, orbX, orbY, rad);
    orb.addColorStop(0, `${accentDark}55`);
    orb.addColorStop(0.45, `${accent}24`);
    orb.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = orb;
    ctx.fillRect(0, 0, w, h);
  }

  // Smooth fade/scale entrance per scene
  const ease = Math.min(1, sceneProgress * 4.2);
  const fadeOut = sceneProgress > 0.88 ? Math.max(0, (1 - sceneProgress) / 0.12) : 1;
  const alpha = Math.min(ease, fadeOut);
  const liftY = (1 - ease) * 32;

  ctx.save();
  ctx.globalAlpha = Math.max(0.02, alpha);
  ctx.translate(0, liftY);

  // Top brand chip
  const chipW = isVertical ? 260 : 230;
  const chipH = 52;
  const chipX = (w - chipW) / 2;
  const chipY = isVertical ? h * 0.1 : h * 0.1;
  roundRect(ctx, chipX, chipY, chipW, chipH, 26);
  ctx.fillStyle = 'rgba(255,255,255,0.09)';
  ctx.fill();
  ctx.strokeStyle = `${accentDark}88`;
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = accentDark;
  ctx.beginPath();
  ctx.arc(chipX + 28, chipY + chipH / 2, 7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${isVertical ? 22 : 20}px Outfit, system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(siteName, chipX + chipW / 2 + 8, chipY + chipH / 2);

  // Visual mockup card mirroring the real website UI (optional when real uploaded media is used)
  if (showCardOverlay && !hasRealMedia) {
    const cardW = isVertical ? w * 0.78 : w * 0.56;
    const cardH = isVertical ? h * 0.28 : h * 0.34;
    const cardX = (w - cardW) / 2;
    const cardY = isVertical ? h * 0.22 : h * 0.23;

    roundRect(ctx, cardX, cardY, cardW, cardH, 32);
    ctx.fillStyle = 'rgba(18, 26, 33, 0.88)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 2;
    ctx.stroke();

    if (scene.visualType === 'chat') {
      const bubbles = [
        { left: true, w: cardW * 0.52, text: 'Hello stranger! 👋', yOff: 0.28 },
        { left: false, w: cardW * 0.56, text: 'Hey! Let’s play a game? 😊', yOff: 0.54 },
        { left: true, w: cardW * 0.44, text: 'Tic-Tac-Toe ready! 🎮', yOff: 0.79 },
      ];
      bubbles.forEach((b, idx) => {
        const appear = Math.max(0, Math.min(1, sceneProgress * 3.5 - idx * 0.45));
        if (appear <= 0) return;
        ctx.save();
        ctx.globalAlpha = appear * alpha;
        const bx = b.left ? cardX + 28 : cardX + cardW - b.w - 28;
        const by = cardY + cardH * b.yOff - 22;
        roundRect(ctx, bx, by, b.w, 48, 20);
        ctx.fillStyle = b.left ? 'rgba(255,255,255,0.12)' : accent;
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.font = `500 ${isVertical ? 20 : 18}px DM Sans, system-ui, sans-serif`;
        ctx.textAlign = 'left';
        ctx.fillText(b.text, bx + 18, by + 25);
        ctx.restore();
      });
    } else if (scene.visualType === 'games') {
      const gridSize = Math.min(cardW, cardH) * 0.68;
      const gx = (w - gridSize) / 2;
      const gy = cardY + (cardH - gridSize) / 2;
      const cell = gridSize / 3;
      const marks = ['X', 'O', 'X', '', 'X', 'O', 'O', '', 'X'];
      for (let i = 0; i < 9; i++) {
        const cx = gx + (i % 3) * cell + 5;
        const cy = gy + Math.floor(i / 3) * cell + 5;
        roundRect(ctx, cx, cy, cell - 10, cell - 10, 12);
        const isWin = i === 0 || i === 4 || i === 8;
        ctx.fillStyle = isWin ? `${accent}AA` : 'rgba(255,255,255,0.08)';
        ctx.fill();
        if (marks[i] && sceneProgress * 9 > i * 0.65) {
          ctx.fillStyle = marks[i] === 'X' ? '#FFFFFF' : accentDark;
          ctx.font = `800 ${Math.round(cell * 0.52)}px Outfit, sans-serif`;
          ctx.textAlign = 'center';
          ctx.fillText(marks[i], cx + (cell - 10) / 2, cy + (cell - 10) / 2 + 2);
        }
      }
    } else if (scene.visualType === 'privacy') {
      const cx = w / 2;
      const cy = cardY + cardH / 2;
      const pulse = 1 + 0.08 * Math.sin(t * 5);
      ctx.beginPath();
      ctx.arc(cx, cy, Math.min(cardW, cardH) * 0.25 * pulse, 0, Math.PI * 2);
      ctx.fillStyle = `${accentDark}33`;
      ctx.fill();
      ctx.strokeStyle = accentDark;
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.fillStyle = '#FFFFFF';
      ctx.font = `700 ${isVertical ? 54 : 44}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText('🛡️', cx, cy + 4);
    } else {
      const bars = 9;
      const bw = 12;
      const gap = 14;
      const totalW = bars * bw + (bars - 1) * gap;
      const bx0 = (w - totalW) / 2;
      const cy = cardY + cardH / 2;
      for (let i = 0; i < bars; i++) {
        const bh = 28 + Math.abs(Math.sin(t * 4.5 + i * 0.7)) * (cardH * 0.48);
        roundRect(ctx, bx0 + i * (bw + gap), cy - bh / 2, bw, bh, 6);
        ctx.fillStyle = i % 2 === 0 ? accentDark : accent;
        ctx.fill();
      }
    }
  }

  // Scene Badge
  const badgeY = isVertical ? h * 0.565 : h * 0.65;
  ctx.font = `700 ${isVertical ? 20 : 16}px IBM Plex Mono, monospace`;
  ctx.fillStyle = accentDark;
  ctx.textAlign = 'center';
  ctx.fillText(scene.badge.toUpperCase(), w / 2, badgeY);

  // Scene Headline
  const headY = isVertical ? h * 0.64 : h * 0.74;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `800 ${isVertical ? 52 : 42}px Outfit, system-ui, sans-serif`;
  drawWrappedText(ctx, scene.headline, w / 2, headY, w * 0.84, isVertical ? 60 : 48, 2);

  // Scene Subline
  const subY = isVertical ? h * 0.74 : h * 0.845;
  ctx.fillStyle = 'rgba(237, 243, 245, 0.82)';
  ctx.font = `500 ${isVertical ? 28 : 22}px DM Sans, system-ui, sans-serif`;
  drawWrappedText(ctx, scene.subline, w / 2, subY, w * 0.82, isVertical ? 36 : 28, 2);

  // CTA pill on final scene
  if (scene.visualType === 'cta') {
    const bw = isVertical ? 340 : 280;
    const bh = isVertical ? 68 : 54;
    const bx = (w - bw) / 2;
    const by = isVertical ? h * 0.82 : h * 0.90;
    roundRect(ctx, bx, by, bw, bh, bh / 2);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.font = `700 ${isVertical ? 26 : 21}px Outfit, system-ui, sans-serif`;
    ctx.fillText(ctaLabel || `Start on ${siteName}`, w / 2, by + bh / 2 + 1);
  }

  ctx.restore();

  // Thin bottom video progress bar
  const prog = Math.min(1, Math.max(0, t / Math.max(1, totalDuration)));
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(0, h - 10, w, 10);
  ctx.fillStyle = accentDark;
  ctx.fillRect(0, h - 10, w * prog, 10);
}

export function AdminAiStudioTab({
  config,
  authFetch,
  onConfigUpdated,
  showToast,
}: AdminAiStudioTabProps) {
  const [shutdownTitle, setShutdownTitle] = useState(config?.serverShutdownTitle || '');
  const [shutdownMsg, setShutdownMsg] = useState(config?.serverShutdownMessage || '');
  const [tickerText, setTickerText] = useState(config?.tickerText || '');
  const [tickerSpeed, setTickerSpeed] = useState<'slow' | 'normal' | 'fast'>(config?.tickerSpeed || 'normal');
  const [savingCtrl, setSavingCtrl] = useState(false);

  // Voice AI assistant state
  const [messages, setMessages] = useState<StudioMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: `হ্যালো অ্যাডমিন! আমি আপনার পার্সোনাল AI অ্যাসিস্ট্যান্ট। আমি পুরো ওয়েবসাইট দেখতে পারি। মুখে বলে বা লিখে আমাকে শাটডাউন অন/অফ করতে, উপরের নিউজ নোটিশ লিখতে, কালার বদলাতে বা ১৫–২০ সেকেন্ডের বিজ্ঞাপন ভিডিও বানাতে বলুন!`,
    },
  ]);
  const [input, setInput] = useState('');
  const [voiceReplyOn, setVoiceReplyOn] = useState(true);
  const [micLang, setMicLang] = useState<'bn-BD' | 'en-US'>('bn-BD');
  const [listening, setListening] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const recRef = useRef<SpeechRecLike | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Promo Video Studio state
  const [videoPrompt, setVideoPrompt] = useState('');
  const [videoDuration, setVideoDuration] = useState<15 | 18 | 20>(18);
  const [videoAspect, setVideoAspect] = useState<'9:16' | '16:9'>('9:16');
  const [scriptBusy, setScriptBusy] = useState(false);
  const [script, setScript] = useState<PromoVideoScript | null>(null);
  const [voiceAudioBase64, setVoiceAudioBase64] = useState('');
  const [voiceMimeType, setVoiceMimeType] = useState('audio/wav');
  const [rendering, setRendering] = useState(false);
  const [renderProgress, setRenderProgress] = useState(0);
  const [videoUrl, setVideoUrl] = useState('');
  const [videoExt, setVideoExt] = useState<'webm' | 'mp4'>('webm');
  const [posterUrl, setPosterUrl] = useState('');
  const [mediaFileUrl, setMediaFileUrl] = useState('');
  const [mediaType, setMediaType] = useState<'none' | 'image' | 'video'>('none');
  const [mediaName, setMediaName] = useState('');
  const [mediaFilter, setMediaFilter] = useState<MediaFilterMode>('natural');
  const [showCaptions, setShowCaptions] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mediaInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!config) return;
    setShutdownTitle(config.serverShutdownTitle || '');
    setShutdownMsg(config.serverShutdownMessage || '');
    setTickerText(config.tickerText || '');
    setTickerSpeed(config.tickerSpeed || 'normal');
  }, [config?.serverShutdownTitle, config?.serverShutdownMessage, config?.tickerText, config?.tickerSpeed]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, aiBusy]);

  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
      if (posterUrl) URL.revokeObjectURL(posterUrl);
      if (mediaFileUrl) URL.revokeObjectURL(mediaFileUrl);
      stopActiveVoice();
    };
  }, [videoUrl, posterUrl, mediaFileUrl]);

  if (!config) return null;

  const patchConfig = async (patch: Partial<SiteConfig>, okLabel: string) => {
    setSavingCtrl(true);
    try {
      const res = await authFetch('/api/admin/config', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('err', data.error || 'Could not update setting.');
        return;
      }
      onConfigUpdated(data.config);
      showToast('ok', okLabel);
    } catch {
      showToast('err', 'Network error while saving.');
    } finally {
      setSavingCtrl(false);
    }
  };

  const speakText = (text: string, audioBase64?: string, mimeType?: string) => {
    if (!voiceReplyOn) return;
    if (audioBase64) {
      playBase64Audio(audioBase64, mimeType || 'audio/wav');
    } else {
      speakSweetFemaleFallback(text, { tone: 'sweet' });
    }
  };

  const sendToAdminAi = async (rawText: string) => {
    const text = rawText.trim();
    if (!text || aiBusy) return;
    setInput('');
    const userMsg: StudioMessage = { id: `u_${Date.now()}`, role: 'admin', text };
    const nextHist = [...messages, userMsg];
    setMessages(nextHist);
    setAiBusy(true);
    try {
      const res = await authFetch('/api/admin/ai/assistant', {
        method: 'POST',
        body: JSON.stringify({
          message: text,
          speak: voiceReplyOn,
          deferVoice: true,
          history: nextHist.slice(-8).map((m) => ({ role: m.role, text: m.text })),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        const errText = data.error || 'Unable to reach AI assistant.';
        setMessages((prev) => [
          ...prev,
          { id: `a_${Date.now()}`, role: 'assistant', text: errText },
        ]);
        showToast('err', errText);
        return;
      }

      if (data.config) {
        onConfigUpdated(data.config);
      }
      const replyText = String(data.reply || 'জি অ্যাডমিন, কাজটি হয়ে গেছে!');
      const msgId = `a_${Date.now()}`;
      const assistantMsg: StudioMessage = {
        id: msgId,
        role: 'assistant',
        text: replyText,
        actions: Array.isArray(data.actionsApplied) ? data.actionsApplied : [],
        audioBase64: data.audioBase64 || '',
        mimeType: data.mimeType || 'audio/wav',
      };
      setMessages((prev) => [...prev, assistantMsg]);

      if (voiceReplyOn && replyText) {
        if (data.audioBase64) {
          speakText(replyText, data.audioBase64, data.mimeType);
        } else {
          const hasBn = /[\u0980-\u09FF]/.test(replyText);
          void authFetch('/api/admin/ai/tts', {
            method: 'POST',
            body: JSON.stringify({
              text: replyText.slice(0, 1200),
              language: hasBn ? 'bn' : 'en',
              tone: 'sweet',
            }),
          })
            .then(async (ttsRes) => {
              if (!ttsRes.ok) throw new Error('tts_failed');
              const audio = (await ttsRes.json()) as { audioBase64?: string; mimeType?: string };
              if (!audio.audioBase64) throw new Error('tts_empty');
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === msgId
                    ? { ...m, audioBase64: audio.audioBase64, mimeType: audio.mimeType || 'audio/wav' }
                    : m
                )
              );
              speakText(replyText, audio.audioBase64, audio.mimeType || 'audio/wav');
            })
            .catch(() => speakText(replyText));
        }
      }

      if (data.promoVideoScript) {
        setScript(data.promoVideoScript);
        setVideoPrompt(text);
        showToast('ok', 'Promo video script ready below! Tap Render Video.');
      }
    } catch {
      showToast('err', 'Network error talking to Admin AI.');
    } finally {
      setAiBusy(false);
    }
  };

  const toggleMic = () => {
    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      showToast('err', 'Voice mic is not supported in this browser. Type your message instead.');
      return;
    }
    stopActiveVoice();
    const rec = new Ctor();
    rec.lang = micLang;
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript || '';
      if (transcript.trim()) {
        setInput(transcript.trim());
        void sendToAdminAi(transcript.trim());
      }
    };
    rec.onerror = () => {
      setListening(false);
      showToast('err', 'Could not capture voice. Please try again.');
    };
    rec.onend = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const handleGenerateScript = async () => {
    setScriptBusy(true);
    try {
      const res = await authFetch('/api/admin/ai/promo-script', {
        method: 'POST',
        body: JSON.stringify({ prompt: videoPrompt.trim(), durationSec: videoDuration }),
      });
      const data = await res.json();
      if (!res.ok) {
        showToast('err', data.error || 'Could not generate video script.');
        return;
      }
      setScript(data.script);
      setVoiceAudioBase64(data.audioBase64 || '');
      setVoiceMimeType(data.mimeType || 'audio/wav');
      showToast(
        'ok',
        data.audioBase64
          ? 'Script + Bengali female voiceover ready!'
          : 'Script ready! (Browser audio fallback will accompany video).'
      );
    } catch {
      showToast('err', 'Network error generating promo script.');
    } finally {
      setScriptBusy(false);
    }
  };

  const handlePickMedia = (file: File | null) => {
    if (!file) return;
    if (mediaFileUrl) URL.revokeObjectURL(mediaFileUrl);
    const nextUrl = URL.createObjectURL(file);
    if (file.type.startsWith('image/')) {
      setMediaType('image');
      setMediaFileUrl(nextUrl);
      setMediaName(file.name);
      showToast('ok', 'Real photo loaded! It will animate smoothly behind your Bengali voiceover.');
    } else if (file.type.startsWith('video/')) {
      setMediaType('video');
      setMediaFileUrl(nextUrl);
      setMediaName(file.name);
      showToast('ok', 'Real video clip loaded! It will be edited with captions & voiceover.');
    } else {
      URL.revokeObjectURL(nextUrl);
      showToast('err', 'Please choose a photo (JPG/PNG) or video (MP4/MOV/WebM) file.');
    }
  };

  const clearMedia = () => {
    if (mediaFileUrl) URL.revokeObjectURL(mediaFileUrl);
    setMediaFileUrl('');
    setMediaType('none');
    setMediaName('');
    if (mediaInputRef.current) mediaInputRef.current.value = '';
  };

  const loadBgImage = (): Promise<HTMLImageElement | null> =>
    new Promise((resolve) => {
      if (mediaType !== 'image' || !mediaFileUrl) return resolve(null);
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = mediaFileUrl;
    });

  const handleSavePoster = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !script) return;
    const isVert = videoAspect === '9:16';
    canvas.width = isVert ? 1080 : 1280;
    canvas.height = isVert ? 1920 : 720;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const bgImage = await loadBgImage();
    drawSceneFrame({
      ctx,
      w: canvas.width,
      h: canvas.height,
      t: 2,
      totalDuration: script.totalDurationSec,
      scene: script.scenes[0],
      sceneProgress: 0.65,
      config,
      ctaLabel: script.ctaLabel,
      bgImage,
      mediaFilter,
      showCardOverlay: showCaptions,
    });
    canvas.toBlob((blob) => {
      if (!blob) return;
      if (posterUrl) URL.revokeObjectURL(posterUrl);
      const url = URL.createObjectURL(blob);
      setPosterUrl(url);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(config.siteName || 'zavora').toLowerCase().replace(/\s+/g, '-')}-poster.png`;
      a.click();
      showToast('ok', 'Promo poster PNG saved!');
    }, 'image/png');
  };

  const handleRenderVideo = async () => {
    const canvas = canvasRef.current;
    if (!canvas || !script || rendering) return;
    if (typeof MediaRecorder === 'undefined') {
      showToast('err', 'Video recording is not supported on this browser.');
      return;
    }

    stopActiveVoice();
    setRendering(true);
    setRenderProgress(0);
    if (videoUrl) {
      URL.revokeObjectURL(videoUrl);
      setVideoUrl('');
    }

    const isVert = videoAspect === '9:16';
    const w = isVert ? 720 : 1280;
    const h = isVert ? 1280 : 720;
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      setRendering(false);
      return;
    }

    const totalSec = Math.min(20, Math.max(15, script.totalDurationSec || videoDuration));
    const bgImage = await loadBgImage();
    let bgVideo: HTMLVideoElement | null = null;
    if (mediaType === 'video' && mediaFileUrl) {
      bgVideo = document.createElement('video');
      bgVideo.src = mediaFileUrl;
      bgVideo.muted = true;
      bgVideo.loop = true;
      bgVideo.playsInline = true;
      bgVideo.crossOrigin = 'anonymous';
      await new Promise<void>((resolve) => {
        if (!bgVideo) return resolve();
        bgVideo.onloadeddata = () => resolve();
        bgVideo.onerror = () => resolve();
        bgVideo.load();
      });
      try {
        await bgVideo.play();
      } catch {
        // continue gracefully even if autoplay blocked
      }
    }

    const canvasStream = canvas.captureStream(30);

    // Mix pleasant ambient synth music + Gemini Bengali female voiceover directly into the video file!
    let audioCtx: AudioContext | null = null;
    let voiceSource: AudioBufferSourceNode | null = null;
    const combinedTracks: MediaStreamTrack[] = [...canvasStream.getVideoTracks()];

    try {
      audioCtx = new AudioContext();
      const dest = audioCtx.createMediaStreamDestination();
      const masterGain = audioCtx.createGain();
      masterGain.gain.value = 0.85;
      masterGain.connect(dest);

      // Gentle modern background pad chord loop (soft & uplifting)
      const musicGain = audioCtx.createGain();
      musicGain.gain.value = 0.08;
      musicGain.connect(masterGain);
      const chordFreqs = [261.63, 329.63, 392.0, 493.88];
      chordFreqs.forEach((f, idx) => {
        if (!audioCtx) return;
        const osc = audioCtx.createOscillator();
        osc.type = idx % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = f;
        osc.connect(musicGain);
        osc.start();
        osc.stop(audioCtx.currentTime + totalSec + 0.5);
      });

      // Attach Bengali female TTS voiceover if available
      if (voiceAudioBase64) {
        try {
          const blob = base64ToBlob(voiceAudioBase64, voiceMimeType || 'audio/wav');
          const arr = await blob.arrayBuffer();
          const decoded = await audioCtx.decodeAudioData(arr);
          voiceSource = audioCtx.createBufferSource();
          voiceSource.buffer = decoded;
          const vGain = audioCtx.createGain();
          vGain.gain.value = 1.0;
          voiceSource.connect(vGain);
          vGain.connect(masterGain);
          voiceSource.start(audioCtx.currentTime + 0.25);
        } catch {
          // keep soft music if decode fails
        }
      }

      dest.stream.getAudioTracks().forEach((tr) => combinedTracks.push(tr));
    } catch {
      // proceed with video-only stream if AudioContext blocked
    }

    const finalStream = new MediaStream(combinedTracks);
    const preferredTypes = [
      'video/mp4;codecs=avc1,mp4a.40.2',
      'video/mp4',
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm',
    ];
    const pickedMime = preferredTypes.find((mt) => MediaRecorder.isTypeSupported(mt)) || '';
    const recorder = pickedMime
      ? new MediaRecorder(finalStream, { mimeType: pickedMime, videoBitsPerSecond: 2_800_000 })
      : new MediaRecorder(finalStream);

    const chunks: BlobPart[] = [];
    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) chunks.push(ev.data);
    };

    const donePromise = new Promise<void>((resolve) => {
      recorder.onstop = () => resolve();
    });

    recorder.start(200);
    const startTs = performance.now();

    const step = (now: number) => {
      const elapsedSec = (now - startTs) / 1000;
      const clampedT = Math.min(totalSec, elapsedSec);

      // Find active scene
      let acc = 0;
      let activeScene = script.scenes[0];
      let sceneStart = 0;
      for (const s of script.scenes) {
        if (clampedT <= acc + s.durationSec) {
          activeScene = s;
          sceneStart = acc;
          break;
        }
        acc += s.durationSec;
        activeScene = s;
        sceneStart = Math.max(0, acc - s.durationSec);
      }
      const sp = Math.max(0, Math.min(1, (clampedT - sceneStart) / Math.max(0.5, activeScene.durationSec)));

      drawSceneFrame({
        ctx,
        w,
        h,
        t: clampedT,
        totalDuration: totalSec,
        scene: activeScene,
        sceneProgress: sp,
        config,
        ctaLabel: script.ctaLabel,
        bgImage,
        bgVideo,
        mediaFilter,
        showCardOverlay: showCaptions,
      });

      setRenderProgress(Math.round((clampedT / totalSec) * 100));

      if (elapsedSec < totalSec) {
        requestAnimationFrame(step);
      } else {
        recorder.stop();
      }
    };

    requestAnimationFrame(step);
    await donePromise;

    try {
      bgVideo?.pause();
      voiceSource?.stop();
      await audioCtx?.close();
    } catch {
      // ignore
    }

    const outMime = pickedMime || 'video/webm';
    const ext: 'mp4' | 'webm' = outMime.includes('mp4') ? 'mp4' : 'webm';
    const blob = new Blob(chunks, { type: outMime });
    const nextUrl = URL.createObjectURL(blob);
    setVideoUrl(nextUrl);
    setVideoExt(ext);
    setRenderProgress(100);
    setRendering(false);
    showToast('ok', `Video (${totalSec}s) ready! Tap Save to Gallery.`);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-xl font-semibold">AI Voice &amp; Video Studio</h1>
        <p className="text-xs text-[#556070] dark:text-[#8FA0B2] mt-0.5">
          Control Server Shutdown, Top TV-Style Ticker Notice, talk to your personal AI friend, and edit promo videos with your own real photos/clips &amp; Bengali voiceover.
        </p>
      </div>

      {/* Private Admin Profile & Friend Memory */}
      <AdminProfileCard
        config={config}
        authFetch={authFetch}
        onConfigUpdated={onConfigUpdated}
        showToast={showToast}
      />

      {/* 1. SERVER SHUTDOWN + TOP TICKER CONTROLS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Hard Server Shutdown */}
        <div
          className={`rounded-2xl border p-5 transition-colors ${
            config.serverShutdown
              ? 'bg-[#FEF2F2] dark:bg-[#2A1114] border-[#DC2626]/50'
              : 'bg-white dark:bg-[#131A22] border-[#E2E6EC] dark:border-[#232E3B]'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold flex items-center gap-2">
                <PowerOff className={`w-4 h-4 ${config.serverShutdown ? 'text-[#DC2626]' : 'text-[#556070]'}`} />
                Server Shutdown Lock
              </h2>
              <p className="text-[11px] text-[#556070] dark:text-[#8FA0B2] mt-0.5">
                Blocks ALL regular users (new &amp; returning) from entering the website. <strong>You (Admin) bypass automatically.</strong>
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={Boolean(config.serverShutdown)}
                onChange={(e) =>
                  patchConfig(
                    {
                      serverShutdown: e.target.checked,
                      serverShutdownTitle: shutdownTitle.trim() || 'Server is temporarily shut down',
                      serverShutdownMessage: shutdownMsg.trim(),
                    },
                    e.target.checked ? 'Server Shutdown ENABLED (Users locked out)' : 'Server Reopened!'
                  )
                }
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-[#CBD5E1] dark:bg-[#2D3A47] rounded-full peer-checked:bg-[#DC2626] after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-transform peer-checked:after:translate-x-5" />
            </label>
          </div>
          <div className="mt-4 space-y-2.5">
            <input
              type="text"
              value={shutdownTitle}
              onChange={(e) => setShutdownTitle(e.target.value)}
              placeholder="Shutdown heading..."
              className="w-full h-9 px-3 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#0D131A] text-xs"
            />
            <textarea
              rows={2}
              value={shutdownMsg}
              onChange={(e) => setShutdownMsg(e.target.value)}
              placeholder="Write the shutdown notice shown to users..."
              className="w-full p-2.5 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#0D131A] text-xs resize-none"
            />
            <button
              type="button"
              disabled={savingCtrl}
              onClick={() =>
                patchConfig(
                  { serverShutdownTitle: shutdownTitle, serverShutdownMessage: shutdownMsg },
                  'Shutdown notice saved.'
                )
              }
              className="h-8 px-4 rounded-lg bg-[#0D1B21] dark:bg-[#EDF3F5] text-white dark:text-[#0D1B21] text-xs font-semibold disabled:opacity-50"
            >
              Save Shutdown Notice
            </button>
          </div>
        </div>

        {/* Top Scrolling TV-News Style Ticker */}
        <div className="rounded-2xl border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#131A22] p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold flex items-center gap-2">
                <Megaphone className="w-4 h-4 text-[var(--zavora-accent)]" />
                Top Scrolling Notice Bar
              </h2>
              <p className="text-[11px] text-[#556070] dark:text-[#8FA0B2] mt-0.5">
                Thin TV-news marquee strip at the very top of the site. Separate from Shutdown notice.
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={Boolean(config.tickerEnabled)}
                onChange={(e) =>
                  patchConfig(
                    { tickerEnabled: e.target.checked, tickerText, tickerSpeed },
                    e.target.checked ? 'Top scrolling notice ON' : 'Top scrolling notice OFF'
                  )
                }
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-[#CBD5E1] dark:bg-[#2D3A47] rounded-full peer-checked:bg-[var(--zavora-accent)] after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:bg-white after:rounded-full after:h-5 after:w-5 after:transition-transform peer-checked:after:translate-x-5" />
            </label>
          </div>
          <div className="mt-4 space-y-2.5">
            <textarea
              rows={2}
              value={tickerText}
              onChange={(e) => setTickerText(e.target.value)}
              placeholder="Write long scrolling notice text (e.g. আমাদের ওয়েবসাইটে স্বাগতম! নতুন গেম যোগ করা হয়েছে...)"
              className="w-full p-2.5 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F8FAFB] dark:bg-[#0D131A] text-xs resize-none"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <select
                value={tickerSpeed}
                onChange={(e) => setTickerSpeed(e.target.value as 'slow' | 'normal' | 'fast')}
                className="h-8 px-2.5 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F8FAFB] dark:bg-[#0D131A] text-xs"
              >
                <option value="slow">Slow scroll</option>
                <option value="normal">Normal scroll</option>
                <option value="fast">Fast scroll</option>
              </select>
              <button
                type="button"
                disabled={savingCtrl}
                onClick={() =>
                  patchConfig(
                    { tickerText, tickerSpeed },
                    'Top scrolling notice updated.'
                  )
                }
                className="h-8 px-4 rounded-lg bg-[var(--zavora-accent)] text-white text-xs font-semibold disabled:opacity-50"
              >
                Save Ticker
              </button>
            </div>
            {tickerText.trim() && (
              <div className="h-6 rounded-md overflow-hidden bg-[var(--zavora-accent)] text-white flex items-center text-[11px]">
                <div className="animate-zavora-ticker px-4" style={{ '--zavora-ticker-duration': '18s' } as React.CSSProperties}>
                  <span className="px-6">{tickerText}</span>
                  <span className="px-6">{tickerText}</span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 2. VOICE WARNING & ADMIN RECOGNITION TOGGLES */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#131A22] cursor-pointer text-xs">
          <span>
            <strong className="block text-sm">Cute Female Voice Warning in Chat</strong>
            <span className="text-[#556070] dark:text-[#8FA0B2]">Speaks warning in red modal before instant ban.</span>
          </span>
          <input
            type="checkbox"
            checked={config.voiceWarningEnabled !== false}
            onChange={(e) => patchConfig({ voiceWarningEnabled: e.target.checked }, 'Voice warning updated.')}
            className="w-4 h-4 accent-[var(--zavora-accent)]"
          />
        </label>
        <label className="flex items-center justify-between gap-3 px-4 py-3 rounded-xl border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#131A22] cursor-pointer text-xs">
          <span>
            <strong className="block text-sm">AI Recognizes Admin Everywhere</strong>
            <span className="text-[#556070] dark:text-[#8FA0B2]">Skips shutdown &amp; auto-ban on your logged-in device.</span>
          </span>
          <input
            type="checkbox"
            checked={config.adminAutoRecognize !== false}
            onChange={(e) => patchConfig({ adminAutoRecognize: e.target.checked }, 'Admin recognition updated.')}
            className="w-4 h-4 accent-[var(--zavora-accent)]"
          />
        </label>
      </div>

      {/* 3. ADMIN AI VOICE ASSISTANT */}
      <div className="rounded-2xl border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#131A22] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--zavora-accent)]" />
              Personal Admin AI (Voice + Live Control)
            </h2>
            <p className="text-[11px] text-[#556070] dark:text-[#8FA0B2]">
              Speak or type in Bengali/English. AI knows your entire website &amp; replies in a sweet cute female voice.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={micLang}
              onChange={(e) => setMicLang(e.target.value as 'bn-BD' | 'en-US')}
              className="h-8 px-2.5 rounded-lg border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F8FAFB] dark:bg-[#0D131A] text-xs"
            >
              <option value="bn-BD">বাংলা Mic</option>
              <option value="en-US">English Mic</option>
            </select>
            <button
              type="button"
              onClick={() => {
                setVoiceReplyOn((v) => !v);
                stopActiveVoice();
              }}
              className={`h-8 px-3 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border ${
                voiceReplyOn
                  ? 'border-[var(--zavora-accent)]/40 bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)]'
                  : 'border-[#E2E6EC] dark:border-[#232E3B] text-[#556070]'
              }`}
            >
              {voiceReplyOn ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              Voice {voiceReplyOn ? 'ON' : 'OFF'}
            </button>
          </div>
        </div>

        <div className="h-64 overflow-y-auto rounded-xl bg-[#F4F7F8] dark:bg-[#0B1016] border border-[#E2E6EC] dark:border-[#232E3B] p-3.5 space-y-3">
          {messages.map((m) => (
            <div key={m.id} className={`flex ${m.role === 'admin' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                  m.role === 'admin'
                    ? 'bg-[var(--zavora-accent)] text-white rounded-br-md'
                    : 'bg-white dark:bg-[#16202A] border border-[#E2E6EC] dark:border-[#232E3B] text-[#0D1B21] dark:text-[#EDF3F5] rounded-bl-md'
                }`}
              >
                <p>{m.text}</p>
                {m.actions && m.actions.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {m.actions.map((a, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        {a.summary}
                      </span>
                    ))}
                  </div>
                )}
                {m.role === 'assistant' && (
                  <button
                    type="button"
                    onClick={() => speakText(m.text, m.audioBase64, m.mimeType)}
                    className="mt-1.5 inline-flex items-center gap-1 text-[10px] font-semibold text-[var(--zavora-accent)] hover:underline"
                  >
                    <Volume2 className="w-3 h-3" /> Play voice
                  </button>
                )}
              </div>
            </div>
          ))}
          {aiBusy && (
            <div className="flex items-center gap-2 text-xs text-[#556070] dark:text-[#8FA0B2]">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> AI thinking &amp; preparing voice...
            </div>
          )}
          <div ref={chatEndRef} />
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleMic}
            aria-label="Speak to AI"
            className={`w-11 h-11 rounded-full inline-flex items-center justify-center shrink-0 transition-all ${
              listening
                ? 'bg-[#DC2626] text-white animate-pulse'
                : 'bg-[#0D1B21] dark:bg-[#EDF3F5] text-white dark:text-[#0D1B21]'
            }`}
          >
            {listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          </button>
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void sendToAdminAi(input);
            }}
            placeholder="যেমন: উপরের নোটিশ চালু করো / শাটডাউন অন করো / ১৮ সেকেন্ডের বিজ্ঞাপন বানাও..."
            className="flex-1 min-w-0 h-11 px-4 rounded-full border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F8FAFB] dark:bg-[#0D131A] text-sm focus:outline-none"
          />
          <button
            type="button"
            disabled={aiBusy || !input.trim()}
            onClick={() => void sendToAdminAi(input)}
            className="w-11 h-11 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-45 text-white inline-flex items-center justify-center shrink-0"
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* 4. 15–20s PROMO VIDEO EDITOR & CINEMATIC PROMPT STUDIO */}
      <div className="rounded-2xl border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#131A22] p-5 space-y-4">
        <div>
          <h2 className="font-display text-base font-semibold flex items-center gap-2">
            <Film className="w-4 h-4 text-[var(--zavora-accent)]" />
            Promo Video Editor &amp; Cinematic Prompt Studio (Bengali Voice)
          </h2>
          <p className="text-[11px] text-[#556070] dark:text-[#8FA0B2] mt-0.5">
            Upload your own real photo or video clip to edit with animated captions, mood filters &amp; Bengali female voiceover — or copy the generated cinematic prompt for AI video tools.
          </p>
        </div>

        {/* Honest capability note */}
        <div className="flex items-start gap-2.5 p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-500/30 text-[11px] text-amber-900 dark:text-amber-200">
          <Info className="w-4 h-4 shrink-0 mt-0.5" />
          <p>
            <strong>Note:</strong> Generating brand-new photorealistic videos of real people directly requires a paid video API key (not currently enabled). You can <strong>upload any real photo or video clip below</strong> to edit &amp; mix with AI Bengali voiceover right here, or copy the <strong>Cinematic Video Prompt</strong> Gemini builds for you!
          </p>
        </div>

        {/* Real Photo / Video Clip Uploader */}
        <div className="rounded-xl border border-dashed border-[#CBD5E1] dark:border-[#334155] bg-[#F8FAFB] dark:bg-[#0D131A] p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs font-semibold flex items-center gap-1.5">
              <Upload className="w-3.5 h-3.5 text-[var(--zavora-accent)]" />
              {mediaType === 'none'
                ? 'Optional: Upload Real Photo or Video Clip'
                : `Loaded (${mediaType}): ${mediaName}`}
            </p>
            <p className="text-[11px] text-[#556070] dark:text-[#8FA0B2] mt-0.5">
              {mediaType === 'none'
                ? 'Add a photo (with smooth zoom motion) or short video clip as your background.'
                : 'Your real media will play behind the brand chip, captions & Bengali AI voiceover.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={mediaInputRef}
              type="file"
              accept="image/*,video/*"
              className="hidden"
              onChange={(e) => handlePickMedia(e.target.files?.[0] || null)}
            />
            <button
              type="button"
              onClick={() => mediaInputRef.current?.click()}
              className="h-8 px-3.5 rounded-full bg-[#0D1B21] dark:bg-[#EDF3F5] text-white dark:text-[#0D1B21] text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              {mediaType === 'none' ? 'Choose Photo/Video' : 'Change'}
            </button>
            {mediaType !== 'none' && (
              <>
                <select
                  value={mediaFilter}
                  onChange={(e) => setMediaFilter(e.target.value as MediaFilterMode)}
                  className="h-8 px-2.5 rounded-full border border-[#E2E6EC] dark:border-[#232E3B] bg-white dark:bg-[#131A22] text-[11px]"
                >
                  <option value="natural">Natural Look</option>
                  <option value="warm">Warm Cinematic</option>
                  <option value="cool">Cool Teal</option>
                  <option value="contrast">Dark Contrast</option>
                </select>
                <button
                  type="button"
                  onClick={clearMedia}
                  className="h-8 w-8 rounded-full border border-[#E2E6EC] dark:border-[#232E3B] inline-flex items-center justify-center text-[#DC2626]"
                  aria-label="Remove uploaded media"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <textarea
            rows={3}
            value={videoPrompt}
            onChange={(e) => setVideoPrompt(e.target.value)}
            placeholder="কী ভিডিও চান লিখুন (যেমন: একটি মেয়ে হাতে iPhone নিয়ে সুন্দর জায়গায় দাঁড়িয়ে বাংলায় আমাদের ওয়েবসাইট সম্পর্কে বলছে)..."
            className="md:col-span-2 p-3 rounded-xl border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F8FAFB] dark:bg-[#0D131A] text-sm resize-none"
          />
          <div className="space-y-2.5">
            <select
              value={videoDuration}
              onChange={(e) => setVideoDuration(Number(e.target.value) as 15 | 18 | 20)}
              className="w-full h-10 px-3 rounded-xl border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F8FAFB] dark:bg-[#0D131A] text-xs font-medium"
            >
              <option value={15}>15 seconds</option>
              <option value={18}>18 seconds (Recommended)</option>
              <option value={20}>20 seconds</option>
            </select>
            <select
              value={videoAspect}
              onChange={(e) => setVideoAspect(e.target.value as '9:16' | '16:9')}
              className="w-full h-10 px-3 rounded-xl border border-[#E2E6EC] dark:border-[#232E3B] bg-[#F8FAFB] dark:bg-[#0D131A] text-xs font-medium"
            >
              <option value="9:16">9:16 Vertical (Reels / TikTok / Shorts)</option>
              <option value="16:9">16:9 Landscape (YouTube / Facebook)</option>
            </select>
            <label className="flex items-center gap-2 text-[11px] text-[#556070] dark:text-[#8FA0B2] cursor-pointer px-1">
              <input
                type="checkbox"
                checked={showCaptions}
                onChange={(e) => setShowCaptions(e.target.checked)}
                className="w-3.5 h-3.5 accent-[var(--zavora-accent)]"
              />
              Show animated UI card (when no photo/video)
            </label>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={scriptBusy || rendering}
            onClick={() => void handleGenerateScript()}
            className="h-10 px-5 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-2"
          >
            {scriptBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            1. Generate Ad Script &amp; Voice
          </button>

          {script && (
            <>
              <button
                type="button"
                disabled={rendering}
                onClick={() => void handleRenderVideo()}
                className="h-10 px-5 rounded-full bg-[#0D1B21] dark:bg-[#EDF3F5] text-white dark:text-[#0D1B21] disabled:opacity-50 text-xs font-semibold inline-flex items-center gap-2"
              >
                {rendering ? (
                  <>
                    <Square className="w-3.5 h-3.5 animate-pulse" /> Recording {renderProgress}%
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5" /> 2. Render {script.totalDurationSec}s Video
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={rendering}
                onClick={handleSavePoster}
                className="h-10 px-4 rounded-full border border-[#E2E6EC] dark:border-[#232E3B] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <ImageIcon className="w-3.5 h-3.5" /> Save Poster Photo
              </button>
            </>
          )}
        </div>

        {script && (
          <div className="rounded-xl bg-[#F4F7F8] dark:bg-[#0B1016] border border-[#E2E6EC] dark:border-[#232E3B] p-3.5 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <strong className="text-sm">{script.title} ({script.totalDurationSec}s)</strong>
              <button
                type="button"
                onClick={() => speakText(script.voiceoverBn, voiceAudioBase64, voiceMimeType)}
                className="inline-flex items-center gap-1 font-semibold text-[var(--zavora-accent)] hover:underline"
              >
                <Volume2 className="w-3.5 h-3.5" /> Preview Bengali Voice
              </button>
            </div>
            <p className="text-[#556070] dark:text-[#8FA0B2] leading-relaxed">{script.voiceoverBn}</p>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 pt-1">
              {script.scenes.map((s, i) => (
                <div
                  key={i}
                  className="p-2 rounded-lg bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B]"
                >
                  <p className="font-mono-data text-[10px] text-[var(--zavora-accent)]">
                    Scene {i + 1} • {s.durationSec}s
                  </p>
                  <p className="font-semibold mt-0.5 truncate">{s.headline}</p>
                </div>
              ))}
            </div>
            {script.cinematicPrompt && (
              <div className="mt-2 pt-2 border-t border-[#E2E6EC] dark:border-[#232E3B] space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[11px]">
                    Copy-Ready Photorealistic AI Video Prompt
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(script.cinematicPrompt || '');
                      showToast('ok', 'Cinematic prompt copied! Paste into any AI video tool.');
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] text-[10px] font-semibold hover:opacity-85"
                  >
                    <Copy className="w-3 h-3" /> Copy Prompt
                  </button>
                </div>
                <p className="p-2.5 rounded-lg bg-white dark:bg-[#131A22] border border-[#E2E6EC] dark:border-[#232E3B] text-[11px] leading-relaxed text-[#374151] dark:text-[#CBD5E1]">
                  {script.cinematicPrompt}
                </p>
              </div>
            )}
          </div>
        )}

        {/* Hidden/Preview Canvas for real-time 30fps video rendering */}
        <canvas
          ref={canvasRef}
          className={`${rendering ? 'block max-h-[340px] mx-auto rounded-xl border border-[#E2E6EC] dark:border-[#232E3B]' : 'hidden'}`}
        />

        {videoUrl && (
          <div className="space-y-3 pt-1">
            <video
              src={videoUrl}
              controls
              playsInline
              className="w-full max-h-[420px] rounded-2xl bg-black border border-[#E2E6EC] dark:border-[#232E3B]"
            />
            <a
              href={videoUrl}
              download={`${(config.siteName || 'zavora').toLowerCase().replace(/\s+/g, '-')}-promo-${videoDuration}s.${videoExt}`}
              className="h-11 px-6 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold inline-flex items-center gap-2 transition-colors"
            >
              <Download className="w-4 h-4" />
              Save Video to Phone / Gallery (.{videoExt})
            </a>
          </div>
        )}
      </div>
    </div>
  );
}
