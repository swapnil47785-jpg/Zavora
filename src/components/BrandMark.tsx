import { useState } from 'react';
import type { SiteConfig } from '../../shared/types.js';

interface BrandMarkProps {
  preset?: SiteConfig['logoPreset'];
  logoUrl?: string;
  size?: number;
  className?: string;
}

export function BrandMark({ preset = 'aperture', logoUrl = '', size = 26, className = '' }: BrandMarkProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (preset === 'custom' && logoUrl && !imgFailed) {
    return (
      <img
        src={logoUrl}
        alt="Brand logo"
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        width={size}
        height={size}
        className={`rounded-md object-cover shrink-0 ${className}`}
      />
    );
  }

  if (preset === 'bridge') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <rect x="2" y="2" width="28" height="28" rx="8" fill="var(--zavora-accent)" />
        <path
          d="M8.5 20.5C11 12.5 21 12.5 23.5 20.5"
          stroke="white"
          strokeWidth="2.4"
          strokeLinecap="round"
        />
        <circle cx="9.5" cy="12" r="2.2" fill="white" />
        <circle cx="22.5" cy="12" r="2.2" fill="white" fillOpacity="0.72" />
      </svg>
    );
  }

  if (preset === 'monogram') {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className={`shrink-0 ${className}`}
      >
        <rect x="2" y="2" width="28" height="28" rx="8" fill="var(--zavora-accent)" />
        <path
          d="M10 10.5H22L10 21.5H22"
          stroke="white"
          strokeWidth="2.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }

  // Default original ZAVORA 'aperture' mark: two intersecting anonymous dialogue arcs
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 ${className}`}
    >
      <rect x="2" y="2" width="28" height="28" rx="8" fill="var(--zavora-accent)" />
      <path
        d="M9 12.5C9 10.567 10.567 9 12.5 9H17.5C19.433 9 21 10.567 21 12.5V15.5"
        stroke="white"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
      <path
        d="M23 19.5C23 21.433 21.433 23 19.5 23H14.5C12.567 23 11 21.433 11 19.5V16.5"
        stroke="white"
        strokeOpacity="0.82"
        strokeWidth="2.3"
        strokeLinecap="round"
      />
      <line x1="11" y1="20.5" x2="21" y2="11.5" stroke="white" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}
