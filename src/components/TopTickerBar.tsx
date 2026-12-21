import { Megaphone } from 'lucide-react';

interface TopTickerBarProps {
  enabled: boolean;
  text: string;
  speed?: 'slow' | 'normal' | 'fast';
}

export function TopTickerBar({ enabled, text, speed = 'normal' }: TopTickerBarProps) {
  const clean = (text || '').trim();
  if (!enabled || !clean) return null;

  const duration = speed === 'slow' ? '34s' : speed === 'fast' ? '14s' : '22s';
  const segment = `${clean}`;

  return (
    <div
      role="status"
      aria-live="polite"
      className="sticky top-0 z-40 w-full h-7 bg-[var(--zavora-accent)] text-white flex items-center overflow-hidden border-b border-black/10 select-none shrink-0"
    >
      <div className="h-full px-2.5 bg-black/20 flex items-center gap-1.5 shrink-0 z-10 text-[10px] font-bold uppercase tracking-wider">
        <Megaphone className="w-3 h-3" />
        <span>Notice</span>
      </div>
      <div className="flex-1 min-w-0 overflow-hidden">
        <div
          className="animate-zavora-ticker text-[12px] font-medium tracking-wide"
          style={{ '--zavora-ticker-duration': duration } as React.CSSProperties}
        >
          <span className="px-10">{segment}</span>
          <span className="px-4 opacity-55">•</span>
          <span className="px-10">{segment}</span>
          <span className="px-4 opacity-55">•</span>
          <span className="px-10">{segment}</span>
          <span className="px-4 opacity-55">•</span>
          <span className="px-10">{segment}</span>
        </div>
      </div>
    </div>
  );
}
