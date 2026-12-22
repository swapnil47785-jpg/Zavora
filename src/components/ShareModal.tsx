import { useEffect, useState } from 'react';
import { Check, Copy, Share2, Volume2, VolumeX, X } from 'lucide-react';
import type { PublicBootstrap } from '../../shared/types.js';
import { apiUrl, parseJsonSafe } from '../lib/api.js';
import { playBase64Audio, speakSweetFemaleFallback, stopActiveVoice } from '../lib/voice.js';
import { AiAvatar } from './HelpCenterAiChat.js';

interface ShareModalProps {
  open: boolean;
  reminderMode?: boolean;
  config: PublicBootstrap['config'];
  onClose: () => void;
  onShared?: () => void;
}

export function ShareModal({
  open,
  reminderMode = false,
  config,
  onClose,
  onShared,
}: ShareModalProps) {
  const [copied, setCopied] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [voiceMuted, setVoiceMuted] = useState(false);

  const siteName = config.siteName || 'ZAVORA';
  const defaultVoiceText = `হাই বন্ধু! ${siteName}-এ চ্যাট করে আর গেম খেলে নিশ্চয়ই অনেক ভালো লাগছে? প্লিজ আমাদের ওয়েবসাইটের লিংকটা তোমার বন্ধুদের সাথে ফেসবুক বা মেসেঞ্জারে শেয়ার করে দাও না, যেন আরও নতুন বন্ধু আমাদের সাথে যোগ দিতে পারে!`;
  const configuredVoiceText = (config.shareVoiceText || '').trim() || defaultVoiceText;
  const [voiceText, setVoiceText] = useState(configuredVoiceText);

  useEffect(() => {
    setVoiceText(configuredVoiceText);
  }, [configuredVoiceText]);

  const fallbackOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const shareUrl = (config.shareLinkUrl || '').trim() || fallbackOrigin;
  const previewTitle =
    (config.sharePreviewTitle || '').trim() ||
    `${siteName} — Anonymous Chat & Live 2-Player Games`;
  const previewDescription =
    (config.sharePreviewDescription || '').trim() ||
    'Talk to one random stranger instantly. Text only, no signup, and live 2-player games inside chat.';
  const previewImageUrl = (config.sharePreviewImage || '').trim()
    ? (config.sharePreviewImage || '').trim().startsWith('http')
      ? (config.sharePreviewImage || '').trim()
      : apiUrl((config.sharePreviewImage || '').trim())
    : apiUrl('/og-preview.jpg');

  const previewHost = (() => {
    try {
      return new URL(shareUrl).hostname.toUpperCase();
    } catch {
      return siteName.toUpperCase();
    }
  })();

  const shareMessage = `${previewTitle}\n${previewDescription}\n${shareUrl}`;

  useEffect(() => {
    if (!open || !reminderMode || voiceMuted) {
      if (!open) {
        stopActiveVoice();
        setSpeaking(false);
      }
      return;
    }

    let cancelled = false;
    setSpeaking(true);

    fetch(apiUrl('/api/public/share-voice'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })
      .then((res) =>
        parseJsonSafe<{
          text?: string;
          audioBase64?: string | null;
          mimeType?: string;
        }>(res)
      )
      .then(({ data }) => {
        if (cancelled) return;
        const text = data?.text || configuredVoiceText;
        if (data?.text) setVoiceText(data.text);
        if (data?.audioBase64) {
          const started = playBase64Audio(data.audioBase64, data.mimeType || 'audio/wav', () => {
            if (!cancelled) setSpeaking(false);
          });
          if (!started) {
            speakSweetFemaleFallback(text, {
              lang: 'bn',
              tone: 'sweet',
              onEnd: () => {
                if (!cancelled) setSpeaking(false);
              },
            });
          }
        } else {
          speakSweetFemaleFallback(text, {
            lang: 'bn',
            tone: 'sweet',
            onEnd: () => {
              if (!cancelled) setSpeaking(false);
            },
          });
        }
      })
      .catch(() => {
        if (cancelled) return;
        speakSweetFemaleFallback(configuredVoiceText, {
          lang: 'bn',
          tone: 'sweet',
          onEnd: () => {
            if (!cancelled) setSpeaking(false);
          },
        });
      });

    return () => {
      cancelled = true;
      stopActiveVoice();
      setSpeaking(false);
    };
  }, [open, reminderMode, voiceMuted, configuredVoiceText]);

  if (!open) return null;

  const markShared = () => {
    try {
      localStorage.setItem('zavora_shared', '1');
    } catch {
      // ignore
    }
    onShared?.();
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = shareUrl;
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch {
        // ignore
      }
      document.body.removeChild(ta);
    }
    setCopied(true);
    markShared();
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: previewTitle,
          text: previewDescription,
          url: shareUrl,
        });
        markShared();
        return;
      } catch {
        // user canceled or unsupported
      }
    }
    handleCopy();
  };

  const encodedUrl = encodeURIComponent(shareUrl);
  const encodedText = encodeURIComponent(shareMessage);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Share website"
    >
      <div className="w-full max-w-sm bg-white dark:bg-[#121A21] border border-[#DEE5E7] dark:border-[#22303B] rounded-[28px] p-5 shadow-2xl animate-zavora-pop max-h-[92dvh] overflow-y-auto">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {reminderMode ? (
              <div className="relative shrink-0">
                <AiAvatar
                  src={config.aiAssistantAvatar}
                  name={config.aiAssistantName || 'AI Assistant'}
                  size={44}
                />
                {speaking && (
                  <span
                    className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-[var(--zavora-accent)] border-2 border-white dark:border-[#121A21] animate-pulse"
                    aria-hidden="true"
                  />
                )}
              </div>
            ) : (
              <div className="w-11 h-11 rounded-2xl bg-[var(--zavora-accent-soft)] text-[var(--zavora-accent)] inline-flex items-center justify-center shrink-0">
                <Share2 className="w-5 h-5" />
              </div>
            )}
            <div className="min-w-0">
              <h2 className="font-display text-lg font-bold text-[#0D1B21] dark:text-[#EDF3F5] truncate">
                {reminderMode ? `${config.aiAssistantName || 'ZAVORA AI'} বলছে` : `Share ${siteName}`}
              </h2>
              <p className="text-xs text-[#53646B] dark:text-[#8B9FA9]">
                {reminderMode
                  ? speaking
                    ? 'কথা বলছে… বন্ধুদের সাথে শেয়ার করুন'
                    : 'বন্ধুদের সাথে সরাসরি লিংক শেয়ার করুন'
                  : 'Invite friends straight to the chat'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {reminderMode && (
              <button
                type="button"
                onClick={() => {
                  if (!voiceMuted) stopActiveVoice();
                  setVoiceMuted((v) => !v);
                }}
                aria-label={voiceMuted ? 'Unmute voice' : 'Mute voice'}
                className="w-8 h-8 rounded-full hover:bg-[#EDF1F2] dark:hover:bg-[#18222B] text-[#53646B] dark:text-[#8B9FA9] inline-flex items-center justify-center"
              >
                {voiceMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4 text-[var(--zavora-accent)]" />}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                stopActiveVoice();
                onClose();
              }}
              aria-label="Close share dialog"
              className="w-8 h-8 rounded-full hover:bg-[#EDF1F2] dark:hover:bg-[#18222B] text-[#53646B] dark:text-[#8B9FA9] inline-flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {reminderMode && (
          <div className="mt-3.5 rounded-2xl bg-[var(--zavora-accent-soft)] border border-[var(--zavora-accent)]/30 px-4 py-2.5 text-[13px] leading-relaxed text-[#0D1B21] dark:text-[#EDF3F5]">
            {voiceText}
          </div>
        )}

        {/* Facebook / Messenger Link Preview Card */}
        <div className="mt-3.5 rounded-2xl overflow-hidden border border-[#DEE5E7] dark:border-[#22303B] bg-[#F2F3F5] dark:bg-[#0D1419]">
          <div className="aspect-[1200/630] bg-[#0D1B21] overflow-hidden">
            <img
              src={previewImageUrl}
              alt={previewTitle}
              className="w-full h-full object-cover"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = apiUrl('/og-preview.jpg');
              }}
            />
          </div>
          <div className="px-3 py-2 space-y-0.5">
            <p className="text-[9.5px] font-semibold tracking-wider text-[#65676B] dark:text-[#8B9FA9] truncate">
              {previewHost}
            </p>
            <p className="text-xs font-bold text-[#0D1B21] dark:text-[#EDF3F5] line-clamp-1">
              {previewTitle}
            </p>
            <p className="text-[11px] text-[#53646B] dark:text-[#8B9FA9] line-clamp-2">
              {previewDescription}
            </p>
          </div>
        </div>

        {/* Direct Link Copy Box */}
        <div className="mt-3.5 flex items-center gap-2 p-1.5 pl-3.5 rounded-full bg-[#F3F6F6] dark:bg-[#0A0F13] border border-[#DEE5E7] dark:border-[#22303B]">
          <span className="flex-1 min-w-0 truncate text-xs font-mono-data text-[#53646B] dark:text-[#8B9FA9]">
            {shareUrl}
          </span>
          <button
            type="button"
            onClick={handleCopy}
            className="h-8 px-3.5 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] text-[#0D1B21] font-semibold text-xs inline-flex items-center gap-1.5 shrink-0"
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>

        {/* Social Share Grid (Facebook, Messenger, WhatsApp, Telegram) */}
        <div className="mt-3 grid grid-cols-2 gap-2">
          <a
            href={`https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={markShared}
            className="h-10 rounded-xl bg-[#EFF6FF] dark:bg-[#122238] text-[#1877F2] dark:text-[#60A5FA] border border-[#BFDBFE] dark:border-[#1E3A5F] text-xs font-semibold flex items-center justify-center hover:opacity-90 transition-opacity"
          >
            Facebook
          </a>
          <a
            href={`fb-messenger://share/?link=${encodedUrl}`}
            onClick={() => {
              markShared();
              handleCopy();
            }}
            className="h-10 rounded-xl bg-[#F0EFFF] dark:bg-[#1E1A36] text-[#6D28D9] dark:text-[#A78BFA] border border-[#DDD6FE] dark:border-[#362C63] text-xs font-semibold flex items-center justify-center hover:opacity-90 transition-opacity"
          >
            Messenger
          </a>
          <a
            href={`https://wa.me/?text=${encodedText}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={markShared}
            className="h-10 rounded-xl bg-[#E8F8EE] dark:bg-[#13291E] text-[#15803D] dark:text-[#4ADE80] border border-[#BBF7D0] dark:border-[#1F4A33] text-xs font-semibold flex items-center justify-center hover:opacity-90 transition-opacity"
          >
            WhatsApp
          </a>
          <a
            href={`https://t.me/share/url?url=${encodedUrl}&text=${encodeURIComponent(previewTitle)}`}
            target="_blank"
            rel="noopener noreferrer"
            onClick={markShared}
            className="h-10 rounded-xl bg-[#E0F2FE] dark:bg-[#102636] text-[#0369A1] dark:text-[#38BDF8] border border-[#BAE6FD] dark:border-[#1B425E] text-xs font-semibold flex items-center justify-center hover:opacity-90 transition-opacity"
          >
            Telegram
          </a>
        </div>

        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={handleNativeShare}
            className="flex-1 h-11 rounded-full bg-[var(--zavora-accent)] hover:bg-[var(--zavora-accent-hover)] text-[#0D1B21] text-sm font-bold inline-flex items-center justify-center gap-2 shadow-xs"
          >
            <Share2 className="w-4 h-4" />
            Share now
          </button>
          {reminderMode && (
            <button
              type="button"
              onClick={() => {
                stopActiveVoice();
                onClose();
              }}
              className="h-11 px-4 rounded-full border border-[#DEE5E7] dark:border-[#22303B] text-xs font-medium text-[#53646B] dark:text-[#8B9FA9]"
            >
              Later
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
