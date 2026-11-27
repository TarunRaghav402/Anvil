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
      className="fixed inset-0 z-[100] overflow-y-auto bg-black/75 backdrop-blur-sm p-4 sm:p-6 animate-in fade-in duration-150"
      onClick={onClose}
    >
      <div className="min-h-full flex items-center justify-center">
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Anvil Subscription & Plans"
          className="w-full max-w-2xl d2-panel overflow-hidden flex flex-col max-h-[calc(100vh-2rem)] sm:max-h-[calc(100vh-3rem)]"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="h-12 shrink-0 bg-[#12151c]/80 border-b border-[#252a35] px-5 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Sparkles className="w-4 h-4 text-violet-400" />
              <span className="text-[13px] font-semibold text-white tracking-tight">
                Anvil Subscription & Plans
              </span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="d2-pill d2-pill-ghost p-1.5 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Content */}
          <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Messages */}
          {success && (
            <div className="flex items-center gap-2 d2-card d2-card-success px-3.5 py-2.5 text-[12px] animate-in fade-in">
              <Check className="w-4 h-4 shrink-0" />
              <span>{success}</span>
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 d2-card d2-card-danger px-3.5 py-2.5 text-[12px] animate-in fade-in">
              <Shield className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Admin Notice */}
          {currentTier === "admin" && (
            <div className="p-3.5 d2-card d2-card-gold flex items-center gap-3 text-[12px]">
              <Crown className="w-5 h-5 text-amber-400 shrink-0" />
              <div>
                <span className="font-semibold text-amber-300">Master Admin Account: </span>
                <span className="text-[#cbd5e1]">
                  Your account ({user.email}) has permanent administrator privileges and unlimited access across all Anvil features.
                </span>
              </div>
            </div>
          )}

          {/* Cards Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Free Plan Card */}
            <div
              className={`p-5 d2-card flex flex-col justify-between ${
                currentTier === "free" ? "d2-card-cyan" : ""
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-[14px] font-bold text-white font-mono">Free Plan</h3>
                  {currentTier === "free" && (
                    <span className="text-[10px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#0ea5e9]/15 text-[#38bdf8] border border-[#0ea5e9]/40">
                      Active
                    </span>
                  )}
                </div>

                <div className="flex items-baseline gap-1 my-3">
                  <span className="text-3xl font-extrabold text-white font-mono">$0</span>
                  <span className="text-[12px] text-[#7b8799]">/ forever</span>
                </div>

                <p className="text-[12px] text-[#94a3b8] mb-4">
                  Essential cloud editor tools for personal side projects and exploration.
                </p>

                <ul className="space-y-2 text-[12px] text-[#cbd5e1] mb-6">
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-[#34d399] shrink-0" />
                    <span>Basic cloud workspace creation</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-[#34d399] shrink-0" />
                    <span>Live multi-file editor</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-[#34d399] shrink-0" />
                    <span>In-browser HTML5 live preview</span>
                  </li>
                  <li className="flex items-center gap-2 text-[#64748b]">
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
                    className="w-full d2-pill d2-pill-secondary opacity-70 py-2 px-3 text-[12px] font-medium cursor-default text-center"
                  >
                    Current Plan
                  </button>
                ) : currentTier === "admin" ? (
                  <button
                    type="button"
                    disabled
                    className="w-full d2-pill d2-pill-secondary opacity-70 py-2 px-3 text-[12px] font-medium cursor-default text-center"
                  >
                    Included in Admin
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSubscribe("free")}
                    disabled={loadingTier !== null}
                    className="w-full d2-pill d2-pill-secondary py-2 px-3 text-[12px] font-medium cursor-pointer"
                  >
                    {loadingTier === "free" ? "Switching..." : "Switch to Free"}
                  </button>
                )}
              </div>
            </div>

            {/* Pro Plan Card */}
            <div
              className={`p-5 d2-card relative flex flex-col justify-between ${
                currentTier === "pro" ? "d2-card-pro" : "d2-card-pro-idle"
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-1.5">
                    <Zap className="w-4 h-4 text-violet-400" />
                    <h3 className="text-[14px] font-bold text-white font-mono">Pro Plan</h3>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {currentTier === "pro" ? (
                      <span className="text-[10px] font-semibold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-violet-500/20 text-violet-300 border border-violet-400/45">
                        Active
                      </span>
                    ) : (
                      <span className="text-[9px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-gradient-to-r from-violet-600 to-purple-600 text-white border border-violet-300/35">
                        Recommended
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex items-baseline gap-1 my-3">
                  <span className="text-3xl font-extrabold text-white font-mono">$19</span>
                  <span className="text-[12px] text-[#7b8799]">/ month</span>
                </div>

                <p className="text-[12px] text-violet-200/80 mb-4">
                  Full power collaborative cloud coding suite for ambitious developers.
                </p>

                <ul className="space-y-2 text-[12px] text-[#e2d8f2] mb-6">
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                    <span>Unlimited private cloud projects</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                    <span>Real-time multi-peer live collaboration</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                    <span>Instant Git branch & commit tracking</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                    <span>Interactive console & live canvas runner</span>
                  </li>
                  <li className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-violet-400 shrink-0" />
                    <span>Dedicated Pro badge & premium cloud quota</span>
                  </li>
                </ul>
              </div>

              <div>
                {currentTier === "pro" ? (
                  <div className="flex items-center justify-between rounded-full bg-violet-950/60 border border-violet-500/50 text-violet-100 py-2 px-4 text-[12px] font-medium">
                    <span className="flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 text-violet-300" />
                      Active Pro Subscription
                    </span>
                    <span className="text-[11px] text-violet-300">$19/mo</span>
                  </div>
                ) : currentTier === "admin" ? (
                  <button
                    type="button"
                    disabled
                    className="w-full d2-pill d2-pill-secondary opacity-70 py-2 px-3 text-[12px] font-medium cursor-default text-center"
                  >
                    Included with Admin Tier
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSubscribe("pro")}
                    disabled={loadingTier !== null}
                    className="w-full d2-pill d2-pill-pro py-2.5 px-4 text-[13px] font-semibold cursor-pointer flex items-center justify-center gap-2 group"
                  >
                    <Zap className="w-4 h-4 fill-white" />
                    <span>
                      {loadingTier === "pro" ? "Activating Pro..." : "Upgrade to Pro ($19)"}
                    </span>
                    <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

          {/* Footer */}
          <div className="shrink-0 bg-[#12151c]/80 border-t border-[#252a35] px-6 py-3.5 flex items-center justify-between text-[11px] text-[#7b8799]">
            <span>Cancel or switch plans anytime. Billed monthly.</span>
            <button
              type="button"
              onClick={onClose}
              className="d2-pill d2-pill-secondary px-4 py-1.5 text-[12px] font-medium cursor-pointer"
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
