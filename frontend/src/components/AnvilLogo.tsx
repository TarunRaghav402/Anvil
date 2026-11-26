import React from "react";
import { APP_NAME } from "../../../appConfig";

interface AnvilWordmarkProps {
  size?: "sm" | "md" | "lg";
  className?: string;
  showMark?: boolean;
}

/**
 * Milled Titanium Anvil emblem matching Design 2's Precision Minimalist IDE palette.
 */
export const AnvilMark: React.FC<{ className?: string }> = ({ className = "w-5 h-4" }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 40 24"
    className={`inline-block shrink-0 ${className}`}
    aria-hidden="true"
  >
    {/* Left horn highlight */}
    <polygon points="1,6 13,4.5 13,11.5 6.5,10.5" fill="#7dd3fc" />
    {/* Milled titanium steel deck */}
    <polygon points="13,4.5 38,4.5 34.5,11.8 13,11.8" fill="#f1f5f9" />
    {/* Subtle under-bevel */}
    <polygon points="13,11.8 33,11.8 30,14.5 15,14.5" fill="#94a3b8" />
    {/* Slate throat */}
    <polygon points="16.5,14.5 28.5,14.5 27,18.5 18,18.5" fill="#475569" />
    {/* Precision Cyan Plinth */}
    <polygon points="12,18.5 33,18.5 36.5,22.5 8.5,22.5" fill="#0284c7" />
    <polygon points="12.5,18.5 32.5,18.5 33.8,20 11.2,20" fill="#38bdf8" />
  </svg>
);

/**
 * Design 2 Precision Minimalist IDE wordmark with titanium emblem and hairline underline.
 */
export const AnvilWordmark: React.FC<AnvilWordmarkProps> = ({
  size = "md",
  className = "",
  showMark = true,
}) => {
  const iconDims =
    size === "sm"
      ? "w-[22px] h-[13px]"
      : size === "lg"
      ? "w-[40px] h-[24px]"
      : "w-[28px] h-[17px]";

  const textDims =
    size === "sm"
      ? { width: 58, height: 18, fontSize: 12.5 }
      : size === "lg"
      ? { width: 124, height: 34, fontSize: 25 }
      : { width: 78, height: 22, fontSize: 15.5 };

  return (
    <span className={`inline-flex items-center gap-2 shrink-0 ${className}`}>
      {showMark && <AnvilMark className={iconDims} />}
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width={textDims.width}
        height={textDims.height}
        viewBox={`0 0 ${textDims.width} ${textDims.height}`}
        role="img"
        aria-label={APP_NAME}
        className="inline-block shrink-0"
      >
        <rect
          x="0"
          y={textDims.height - 2}
          width={textDims.width}
          height="2"
          rx="1"
          fill="#0ea5e9"
        />
        <text
          x="0"
          y={textDims.height - 5.5}
          fill="#f1f5f9"
          fontFamily="-apple-system, BlinkMacSystemFont, 'Inter', 'Segoe UI', sans-serif"
          fontSize={textDims.fontSize}
          fontWeight="700"
          letterSpacing="0.09em"
        >
          {APP_NAME.toUpperCase()}
        </text>
      </svg>
    </span>
  );
};

/**
 * Design 2 Precision Dot-Grid Backdrop with subtle overhead titanium glow.
 */
export const AnvilStudioBackdrop: React.FC = () => (
  <div className="pointer-events-none fixed inset-0 z-0 select-none d2-dot-grid" aria-hidden="true" />
);
