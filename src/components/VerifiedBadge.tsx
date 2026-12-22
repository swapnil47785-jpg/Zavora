interface VerifiedBadgeProps {
  size?: number;
  title?: string;
  className?: string;
}

/**
 * Facebook-style official blue verified checkmark badge (#1877F2)
 */
export function VerifiedBadge({
  size = 16,
  title = 'Verified Admin',
  className = '',
}: VerifiedBadgeProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      role="img"
      aria-label={title}
      className={`inline-block shrink-0 align-middle ${className}`}
    >
      <title>{title}</title>
      <circle cx="12" cy="12" r="10.5" fill="#1877F2" />
      <path
        d="M9.9 16.4L5.9 12.4L7.4 10.9L9.9 13.4L16.6 6.7L18.1 8.2L9.9 16.4Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}
