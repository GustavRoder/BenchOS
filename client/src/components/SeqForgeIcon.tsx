type SeqForgeIconProps = {
  size?: number | string;
  strokeWidth?: number | string;
  className?: string;
};

export default function SeqForgeIcon({
  size = 24,
  strokeWidth = 1.9,
  className
}: SeqForgeIconProps) {
  const stroke = Number(strokeWidth) || 1.9;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={stroke}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M8 5.5c1.7-1.6 3.6-2.4 5.8-2.4 2.8 0 5.3 1.4 6.7 3.8" />
      <path d="M16 18.5c-1.7 1.6-3.6 2.4-5.8 2.4-2.8 0-5.3-1.4-6.7-3.8" />
      <path d="M7.2 9.2 16.8 14.8" />
      <path d="M16.8 9.2 7.2 14.8" opacity="0.55" />
      <circle cx="6" cy="7.5" r="2.1" />
      <circle cx="18" cy="7.5" r="2.1" />
      <circle cx="12" cy="12" r="2.1" />
      <circle cx="6" cy="16.5" r="2.1" />
      <circle cx="18" cy="16.5" r="2.1" />
    </svg>
  );
}
