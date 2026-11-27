import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Crown, Sparkles, X, Zap, Shield, ArrowRight } from "lucide-react";
import type { AnvilUser } from "../types/anvil";
import { resolveUserPlanTier } from "../../../appConfig";
import { api } from "../services/api";

interface SubscriptionModalProps {
  user: AnvilUser;
  isOpen: boolean;
  onClose: () => void;
  onUserUpdated?: (updated: AnvilUser) => void;
}

export const SubscriptionModal: React.FC<SubscriptionModalProps> = ({
  user,
  isOpen,
  onClose,
  onUserUpdated,
}) => {
  const [loadingTier, setLoadingTier] = useState<"pro" | "free" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const currentTier = resolveUserPlanTier(
    { username: user.username, email: user.email },
    user.planTier
  );

  const handleSubscribe = async (tier: "pro" | "free") => {
    setError(null);
    setSuccess(null);
    setLoadingTier(tier);

    try {
      const res = await api.subscribe(tier);
      if (res.user) {
        onUserUpdated?.(res.user);
      }
      setSuccess(
        tier === "pro"
          ? "🎉 Upgraded to Pro Plan ($19/mo)! Full Pro features are now unlocked."
          : "Switched to Free Plan."
      );
      setTimeout(() => {
        setSuccess(null);
      }, 3500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update subscription.");
    } finally {
      setLoadingTier(null);
    }
  };

  const modalContent = (
    <div
      className="fixed inset-0 z-[100] overflow-y-auto bg-black/70 ide-backdrop-enter p-4 sm:p-6"
      onClick={onClose}
    >
      <div className="min-h-full flex items-center justify-center">
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Anvil Subscription & Plans"
          className="w-full max-w-2xl ide-window ide-sheet-enter overflow-hidden flex flex-col max-h-[calc(100vh-2rem)] sm:max-h-[calc(100vh-3rem)]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="h-11 shrink-0 bg-[#18191d] border-b border-[#2b2d34] px-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[#7c7aff]" />
              <span className="text-[13px] font-semibold text-white tracking-tight">
                Anvil Subscription & Plans
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="ide-btn ide-btn-ghost p-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Messages */}
          {success && (
            <div className="flex items-center gap-2 ide-card ide-card-success px-3.5 py-2.5 text-[12px]">
              <Check className="w-4 h-4 shrink-0" />
              <span>{success}</span>
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 ide-card ide-card-danger px-3.5 py-2.5 text-[12px]">
              <Shield className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Admin Notice */}
          {currentTier === "admin" && (
            <div className="p-3 ide-card ide-card-gold flex items-center gap-3 text-[12px]">
              <Crown className="w-4 h-4 text-[#ffd60a] shrink-0" />
              <div>
                <span className="font-semibold text-[#ffd60a]">Master Admin Account: </span>
                <span className="text-[#d4d6dc]">
                  Your account ({user.email}) has permanent administrator privileges and unlimited access across all Anvil features.
                </span>
              </div>
            </div>
          )}

          {/* Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Free Plan Card */}
            <div
              className={`p-4 ide-card flex flex-col justify-between ${
                currentTier === "free" ? "ide-card-active" : ""
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-[14px] font-semibold text-white font-mono">Free Plan</h3>
                  {currentTier === "free" && (
                    <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 ide-badge bg-[#0a84ff]/15 text-[#6cb6ff] border border-[#0a84ff]/40">
                      Active
                    </span>
                  )}
                </div>

                <div className="flex items-baseline gap-1 my-2.5">
                  <span className="text-2xl font-bold text-white font-mono">$0</span>
                  <span className="text-[12px] text-[#71747e]">/ forever</span>
                </div>

                <p className="text-[12px] text-[#8b8f99] mb-3.5">
                  Essential cloud editor tools for personal side projects and exploration.
                </p>

                <ul className="space-y-1.5 text-[12px] text-[#d4d6dc] mb-5">
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-[#30d158] shrink-0" />
                    <span>Basic cloud workspace creation</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-[#30d158] shrink-0" />
                    <span>Live multi-file editor</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-[#30d158] shrink-0" />
                    <span>In-browser HTML5 live preview</span>
                  </li>
                  <li className="flex items-center gap-2 text-[#6d707a]">
                    <span className="w-3.5 text-center text-xs">―</span>
                    <span>Community support</span>
                  </li>
                </ul>
              </div>

              <div>
                {currentTier === "free" ? (
                  <button
                    type="button"
                    disabled
                    className="w-full ide-btn ide-btn-secondary opacity-70 py-1.5 px-3 text-[12px] font-medium cursor-default text-center"
                  >
                    Current Plan
                  </button>
                ) : currentTier === "admin" ? (
                  <button
                    type="button"
                    disabled
                    className="w-full ide-btn ide-btn-secondary opacity-70 py-1.5 px-3 text-[12px] font-medium cursor-default text-center"
                  >
                    Included in Admin
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSubscribe("free")}
                    disabled={loadingTier !== null}
                    className="w-full ide-btn ide-btn-secondary py-1.5 px-3 text-[12px] font-medium cursor-pointer"
                  >
                    {loadingTier === "free" ? "Switching..." : "Switch to Free"}
                  </button>
                )}
              </div>
            </div>

            {/* Pro Plan Card */}
            <div
              className={`p-4 ide-card relative flex flex-col justify-between ${
                currentTier === "pro" ? "ide-card-pro" : "ide-card-pro-idle"
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1.5">
                    <Zap className="w-4 h-4 text-[#7c7aff]" />
                    <h3 className="text-[14px] font-semibold text-white font-mono">Pro Plan</h3>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {currentTier === "pro" ? (
                      <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 ide-badge bg-[#5e5ce6]/20 text-[#b4b2ff] border border-[#5e5ce6]/45">
                        Active
                      </span>
                    ) : (
                      <span className="text-[9px] font-semibold uppercase tracking-wider px-2 py-0.5 ide-badge bg-[#5e5ce6] text-white">
                        Recommended
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-baseline gap-1 my-2.5">
                  <span className="text-2xl font-bold text-white font-mono">$19</span>
                  <span className="text-[12px] text-[#71747e]">/ month</span>
                </div>

                <p className="text-[12px] text-[#a5a7c0] mb-3.5">
                  Full power collaborative cloud coding suite for ambitious developers.
                </p>

                <ul className="space-y-1.5 text-[12px] text-[#dcdde8] mb-5">
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-[#7c7aff] shrink-0" />
                    <span>Unlimited private cloud projects</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-[#7c7aff] shrink-0" />
                    <span>Real-time multi-peer live collaboration</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-[#7c7aff] shrink-0" />
                    <span>Instant Git branch & commit tracking</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-[#7c7aff] shrink-0" />
                    <span>Interactive console & live canvas runner</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-[#7c7aff] shrink-0" />
                    <span>Dedicated Pro badge & premium cloud quota</span>
                  </li>
                </ul>
              </div>

              <div>
                {currentTier === "pro" ? (
                  <div className="flex items-center justify-between rounded-[5px] bg-[#5e5ce6]/20 border border-[#5e5ce6]/50 text-[#e4e3ff] py-1.5 px-3 text-[12px] font-medium">
                    <span className="flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 text-[#b4b2ff]" />
                      Active Pro Subscription
                    </span>
                    <span className="text-[11px] text-[#b4b2ff]">$19/mo</span>
                  </div>
                ) : currentTier === "admin" ? (
                  <button
                    type="button"
                    disabled
                    className="w-full ide-btn ide-btn-secondary opacity-70 py-1.5 px-3 text-[12px] font-medium cursor-default text-center"
                  >
                    Included with Admin Tier
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSubscribe("pro")}
                    disabled={loadingTier !== null}
                    className="w-full ide-btn ide-btn-pro py-2 px-4 text-[12px] font-semibold cursor-pointer flex items-center justify-center gap-2 group"
                  >
                    <Zap className="w-3.5 h-3.5 fill-white" />
                    <span>
                      {loadingTier === "pro" ? "Activating Pro..." : "Upgrade to Pro ($19)"}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                  </button>
                )}
              </div>
            </div>
          </div>
          </div>

          {/* Footer */}
          <div className="shrink-0 bg-[#18191d] border-t border-[#2b2d34] px-5 py-3 flex items-center justify-between text-[11px] text-[#8b8f99]">
            <span>Cancel or switch plans anytime. Billed monthly.</span>
            <button
              type="button"
              onClick={onClose}
              className="ide-btn ide-btn-secondary px-3.5 py-1 text-[12px] font-medium cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== "undefined" ? createPortal(modalContent, document.body) : modalContent;
};
