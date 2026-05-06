import type { CSSProperties } from "react";

type LabbookLogoProps = {
  size?: number;
  className?: string;
  style?: CSSProperties;
};

export default function LabbookLogo({
  size = 32,
  className,
  style
}: LabbookLogoProps) {
  return (
    <div
      className={className}
      style={{
        width: size,
        height: size,
        borderRadius: Math.max(8, Math.round(size * 0.22)),
        background: "#0dba76",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        ...style
      }}
    >
      <svg width={Math.round(size * 0.5)} height={Math.round(size * 0.5)} viewBox="0 0 14 14" fill="none" aria-hidden="true">
        <rect x="2" y="2" width="2" height="10" rx="1" fill="white" opacity="0.3" />
        <rect x="6" y="2" width="2" height="10" rx="1" fill="white" opacity="0.3" />
        <rect x="10" y="2" width="2" height="10" rx="1" fill="white" opacity="0.3" />
        <rect x="2" y="4" width="2" height="2.5" rx="0.5" fill="white" />
        <rect x="6" y="6" width="2" height="2" rx="0.5" fill="white" />
        <rect x="10" y="5" width="2" height="3" rx="0.5" fill="white" />
        <rect x="2" y="8" width="2" height="1.5" rx="0.5" fill="white" opacity="0.7" />
        <rect x="6" y="9.5" width="2" height="1" rx="0.5" fill="white" opacity="0.7" />
        <rect x="10" y="9.5" width="2" height="1.5" rx="0.5" fill="white" opacity="0.7" />
      </svg>
    </div>
  );
}
