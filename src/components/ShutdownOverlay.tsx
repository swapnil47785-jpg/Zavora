import { PowerOff, RefreshCw } from 'lucide-react';
import { BrandMark } from './BrandMark.js';

interface ShutdownOverlayProps {
  siteName: string;
  logoPreset: 'aperture' | 'bridge' | 'monogram' | 'custom';
  logoUrl: string;
  title: string;
  message: string;
  onRetry: () => void;
}

export function ShutdownOverlay({
  siteName,
  logoPreset,
  logoUrl,
  title,
  message,
  onRetry,
}: ShutdownOverlayProps) {
  return (
    <div className="fixed inset-0 z-[100] zavora-dot-bg flex items-center justify-center p-5">
      <div className="max-w-md w-full bg-white dark:bg-[#121A21] border border-[#C4322B]/30 rounded-3xl p-7 sm:p-8 text-center shadow-2xl animate-zavora-pop">
        <div className="flex justify-center mb-4">
          <div className="relative">
            <BrandMark preset={logoPreset} logoUrl={logoUrl} size={46} />
            <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-[#C4322B] text-white flex items-center justify-center border-2 border-white dark:border-[#121A21]">
              <PowerOff className="w-3 h-3" />
            </span>
          </div>
        </div>
        <p className="font-mono-data text-[11px] font-semibold uppercase tracking-widest text-[#C4322B] dark:text-[#F0716A]">
          {siteName} • Server Offline
        </p>
        <h1 className="mt-2 font-display text-2xl font-semibold text-[#0D1B21] dark:text-[#EDF3F5]">
          {title || 'Server is temporarily shut down'}
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#53646B] dark:text-[#8B9FA9] whitespace-pre-line">
          {message ||
            'We are updating the website right now. Please check back shortly — access will reopen soon.'}
        </p>
        <button
          type="button"
          onClick={onRetry}
          className="mt-6 h-10 px-6 rounded-full bg-[#0D1B21] dark:bg-[#EDF3F5] text-white dark:text-[#0D1B21] text-sm font-semibold inline-flex items-center gap-2 hover:opacity-90 transition-opacity"
        >
          <RefreshCw className="w-4 h-4" />
          Check again
        </button>
      </div>
    </div>
  );
}
