import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Global click/tap ripple and bounce feedback on every button without clipping badges or dropdowns
if (typeof document !== 'undefined') {
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      const target = event.target as HTMLElement | null;
      const btn = target?.closest('button, [role="button"]') as HTMLButtonElement | HTMLElement | null;
      if (!btn || (btn as HTMLButtonElement).disabled) return;

      // Subtle bounce pulse on the clicked button
      btn.classList.remove('zavora-clicked');
      void btn.offsetWidth;
      btn.classList.add('zavora-clicked');
      window.setTimeout(() => btn.classList.remove('zavora-clicked'), 300);

      // Non-clipping fixed overlay ripple aligned to button bounds
      const rect = btn.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const styles = window.getComputedStyle(btn);
      const size = Math.max(rect.width, rect.height) * 2;
      const x = event.clientX - rect.left - size / 2;
      const y = event.clientY - rect.top - size / 2;

      const host = document.createElement('span');
      host.className = 'zavora-ripple-host';
      host.style.left = `${rect.left}px`;
      host.style.top = `${rect.top}px`;
      host.style.width = `${rect.width}px`;
      host.style.height = `${rect.height}px`;
      host.style.borderRadius = styles.borderRadius;

      const circle = document.createElement('span');
      circle.className = 'zavora-ripple-circle';
      circle.style.width = `${size}px`;
      circle.style.height = `${size}px`;
      circle.style.left = `${x}px`;
      circle.style.top = `${y}px`;

      // Use bright white ripple on dark/accent buttons and soft accent ripple on light/ghost buttons
      const bg = styles.backgroundColor;
      const isTransparent = !bg || bg === 'rgba(0, 0, 0, 0)' || bg === 'transparent';
      circle.style.backgroundColor = isTransparent
        ? 'var(--zavora-accent)'
        : 'rgba(255, 255, 255, 0.55)';

      host.appendChild(circle);
      document.body.appendChild(host);
      window.setTimeout(() => host.remove(), 540);
    },
    { passive: true }
  );
}

createRoot(document.getElementById('root')!).render(<App />);
