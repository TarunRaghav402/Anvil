import React from "react";
import { APP_NAME } from "../../../appConfig";

interface AnvilWordmarkProps {
  size?: "sm" | "md" | "lg";
  className?: string;
  showMark?: boolean;
}

/**
 * Sharp precision Anvil emblem matching VS Code x Xcode Dark Modern IDE palette.
 */
export const AnvilMark: React.FC<{ className?: string }> = ({ className = "w-5 h-4" }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 1.5 40 24"
    className={`inline-block shrink-0 ${className}`}
    aria-hidden="true"
  >
    {/* Left horn highlight */}
    <polygon points="1,6 13,4.5 13,11.5 6.5,10.5" fill="#66b2ff" />
    {/* Machined steel deck */}
    <polygon points="13,4.5 38,4.5 34.5,11.8 13,11.8" fill="#ededef" />
    {/* Under-bevel */}
    <polygon points="13,11.8 33,11.8 30,14.5 15,14.5" fill="#9ca0aa" />
    {/* Throat */}
    <polygon points="16.5,14.5 28.5,14.5 27,18.5 18,18.5" fill="#52555f" />
    {/* System Blue plinth */}
    <polygon points="12,18.5 33,18.5 36.5,22.5 8.5,22.5" fill="#007acc" />
    <polygon points="12.5,18.5 32.5,18.5 33.8,20 11.2,20" fill="#0a84ff" />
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
      ? "w-[22px] h-[14px]"
      : size === "lg"
      ? "w-[40px] h-[25px]"
      : "w-[28px] h-[17px]";

  const labelClass =
    size === "sm"
      ? "text-[12.5px] tracking-[0.14em]"
      : size === "lg"
      ? "text-[24px] tracking-[0.16em]"
      : "text-[15.5px] tracking-[0.15em]";

  const barClass =
    size === "sm" ? "h-[2px] mt-[2px]" : size === "lg" ? "h-[2.5px] mt-[4px]" : "h-[2px] mt-[2.5px]";

  return (
    <span className={`inline-flex items-center gap-2 shrink-0 select-none ${className}`}>
      {showMark && <AnvilMark className={iconDims} />}
      <span className="inline-flex flex-col justify-center leading-none">
        <span className={`font-bold text-[#ededef] leading-none pr-0.5 ${labelClass}`}>
          {APP_NAME.toUpperCase()}
        </span>
        <span className={`w-full rounded-[1px] bg-[#0a84ff] ${barClass}`} aria-hidden="true" />
      </span>
    </span>
  );
};

/**
 * Clean architectural IDE backdrop with subtle precision hairline grid.
 */
export const AnvilStudioBackdrop: React.FC = () => (
  <div className="pointer-events-none fixed inset-0 z-0 select-none ide-canvas" aria-hidden="true" />
);
