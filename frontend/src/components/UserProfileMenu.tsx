import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertCircle,
  Check,
  ChevronDown,
  Copy,
  Crown,
  CreditCard,
  Edit2,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  Save,
  Shield,
  Sparkles,
  User,
  Zap,
  X,
} from "lucide-react";
import type { AnvilUser } from "../types/anvil";
import { resolveUserPlanTier } from "../../../appConfig";
import { api } from "../services/api";
import { SubscriptionModal } from "./SubscriptionModal";

interface UserProfileMenuProps {
  user: AnvilUser;
  onSignOut: () => Promise<void>;
  onUserUpdated?: (updated: AnvilUser) => void;
  compact?: boolean;
}

export const UserProfileMenu: React.FC<UserProfileMenuProps> = ({
  user,
  onSignOut,
  onUserUpdated,
  compact = false,
}) => {
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [subscriptionOpen, setSubscriptionOpen] = useState(false);
  const [copiedId, setCopiedId] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Edit Mode state
  const [isEditing, setIsEditing] = useState(false);
  const [editUsername, setEditUsername] = useState(user.username);
  const [editRole, setEditRole] = useState(user.role || "Developer");
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [editSuccess, setEditSuccess] = useState<string | null>(null);

  // Sync edit fields if user prop changes
  useEffect(() => {
    setEditUsername(user.username);
    setEditRole(user.role || "Developer");
  }, [user.username, user.role]);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setDropdownOpen(false);
      }
    }
    if (dropdownOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [dropdownOpen]);

  useEffect(() => {
    if (!modalOpen && !dropdownOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDropdownOpen(false);
        setModalOpen(false);
        setIsEditing(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [modalOpen, dropdownOpen]);

  const copyUserId = () => {
    void navigator.clipboard.writeText(user.id);
    setCopiedId(true);
    setTimeout(() => setCopiedId(false), 2000);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setEditError(null);
    setEditSuccess(null);

    const cleanUser = editUsername.trim();
    const cleanRole = editRole.trim();

    if (!cleanUser) {
      setEditError("Username cannot be empty.");
      return;
    }
    if (cleanUser.length < 3 || cleanUser.length > 30) {
      setEditError("Username must be between 3 and 30 characters.");
      return;
    }
    if (!/^[a-zA-Z0-9_.-]+$/.test(cleanUser)) {
      setEditError("Username can only contain letters, numbers, underscores, and hyphens.");
      return;
    }

    if (cleanUser === user.username && cleanRole === (user.role || "Developer")) {
      setIsEditing(false);
      return;
    }

    setSaving(true);
    try {
      const res = await api.updateProfile({ username: cleanUser, role: cleanRole });
      if (res.user) {
        onUserUpdated?.(res.user);
      }
      setEditSuccess("Profile saved and updated in Firebase!");
      setIsEditing(false);
      setTimeout(() => setEditSuccess(null), 3000);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : "Failed to update profile.");
    } finally {
      setSaving(false);
    }
  };

  const initials = user.username.slice(0, 2).toUpperCase() || "AN";
  const tier = resolveUserPlanTier({ username: user.username, email: user.email }, user.planTier);

  const renderTierBadge = (size: "sm" | "md" = "sm") => {
    if (tier === "admin") {
      return (
        <span
          className={`inline-flex items-center gap-1 font-semibold uppercase tracking-wider rounded-full bg-amber-500/12 border border-amber-400/40 text-amber-300 ${
            size === "sm" ? "text-[9px] px-2 py-0.5" : "text-[10px] px-2.5 py-0.5"
          }`}
          title="Admin - Full Unlimited Workspace Access"
        >
          <Crown className={size === "sm" ? "w-2.5 h-2.5" : "w-3 h-3"} />
          Admin
        </span>
      );
    }
    if (tier === "pro") {
      return (
        <span
          className={`inline-flex items-center gap-1 font-semibold uppercase tracking-wider rounded-full bg-violet-500/15 border border-violet-400/40 text-violet-300 ${
            size === "sm" ? "text-[9px] px-2 py-0.5" : "text-[10px] px-2.5 py-0.5"
          }`}
          title="Pro Member"
        >
          <Zap className={size === "sm" ? "w-2.5 h-2.5" : "w-3 h-3"} />
          Pro
        </span>
      );
    }
    return (
      <span
        className={`inline-flex items-center gap-1 font-medium uppercase tracking-wider rounded-full bg-[#1e232d] border border-[#2d3442] text-[#94a3b8] ${
          size === "sm" ? "text-[9px] px-2 py-0.5" : "text-[10px] px-2.5 py-0.5"
        }`}
        title="Basic Plan"
      >
        Free
      </span>
    );
  };

  return (
    <>
      <div className="relative" ref={menuRef}>
        <button
          type="button"
          onClick={() => setDropdownOpen((prev) => !prev)}
          className={`d2-pill flex items-center gap-2 pl-1.5 pr-2.5 py-1 cursor-pointer ${
            dropdownOpen
              ? "d2-pill-active text-white"
              : "bg-[#1a1e27] border-[#29303d] hover:border-[#3b4456] hover:bg-[#202531] text-[#e2e8f0]"
          }`}
          title="Account & Profile"
        >
          {/* Capsule Avatar */}
          <div className="w-5 h-5 rounded-full bg-gradient-to-tr from-[#0284c7] to-[#38bdf8] text-white font-mono text-[10px] font-bold flex items-center justify-center shadow-inner">
            {initials}
          </div>

          {!compact && (
            <div className="flex items-center gap-1.5">
              <span className="text-[12px] font-mono tracking-tight font-medium max-w-[120px] truncate">
                {user.username}
              </span>
              {renderTierBadge("sm")}
            </div>
          )}

          <ChevronDown
            className={`w-3 h-3 text-[#7b8799] transition-transform duration-200 ${
              dropdownOpen ? "rotate-180 text-white" : ""
            }`}
          />
        </button>

        {/* Dropdown Menu */}
        {dropdownOpen && (
          <div className="absolute right-0 mt-2 w-64 d2-panel py-1.5 z-50 overflow-hidden animate-in fade-in slide-in-from-top-1 duration-150">
            {/* Header snippet */}
            <div className="px-3.5 py-2.5 border-b border-[#252a35] flex items-center gap-2.5 bg-[#12151c]/70">
              <div className="w-8 h-8 rounded-full bg-gradient-to-tr from-[#0284c7] to-[#38bdf8] text-white font-mono text-xs font-bold flex items-center justify-center shrink-0">
                {initials}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <div className="text-[13px] font-semibold text-white truncate font-mono">
                    {user.username}
                  </div>
                  {renderTierBadge("sm")}
                </div>
                <div className="text-[11px] text-[#7b8799] truncate font-sans">
                  {user.email}
                </div>
              </div>
            </div>

            {/* Menu Items */}
            <div className="p-1.5 space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setDropdownOpen(false);
                  setIsEditing(false);
                  setEditError(null);
                  setModalOpen(true);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg text-left text-[12px] text-[#cbd5e1] hover:text-white hover:bg-[#232936] flex items-center gap-2.5 transition-colors cursor-pointer group"
              >
                <User className="w-3.5 h-3.5 text-[#38bdf8] group-hover:text-white transition-colors" />
                <span>Profile Details</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDropdownOpen(false);
                  setIsEditing(true);
                  setEditError(null);
                  setModalOpen(true);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg text-left text-[12px] text-[#cbd5e1] hover:text-white hover:bg-[#232936] flex items-center gap-2.5 transition-colors cursor-pointer group"
              >
                <Edit2 className="w-3.5 h-3.5 text-[#7dd3fc] group-hover:text-white transition-colors" />
                <span>Edit Profile</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDropdownOpen(false);
                  setSubscriptionOpen(true);
                }}
                className="w-full px-2.5 py-1.5 rounded-lg text-left text-[12px] text-[#cbd5e1] hover:text-white hover:bg-[#232936] flex items-center justify-between transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-2.5">
                  <CreditCard className="w-3.5 h-3.5 text-violet-400 group-hover:text-white transition-colors" />
                  <span>Subscription & Plans</span>
                </div>
                {tier === "free" && (
                  <span className="text-[9px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-400/35 text-violet-300">
                    $19/mo
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={copyUserId}
                className="w-full px-2.5 py-1.5 rounded-lg text-left text-[12px] text-[#cbd5e1] hover:text-white hover:bg-[#232936] flex items-center justify-between transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-2.5">
                  <KeyRound className="w-3.5 h-3.5 text-[#7b8799] group-hover:text-white transition-colors" />
                  <span>Copy User ID</span>
                </div>
                {copiedId ? (
                  <Check className="w-3.5 h-3.5 text-[#34d399]" />
                ) : (
                  <Copy className="w-3 h-3 text-[#64748b] group-hover:text-white transition-colors" />
                )}
              </button>
            </div>

            <div className="border-t border-[#252a35] my-1" />

            {/* Sign out */}
            <div className="px-1.5 pb-0.5">
              <button
                type="button"
                onClick={async () => {
                  setDropdownOpen(false);
                  await onSignOut();
                }}
                className="w-full px-2.5 py-1.5 rounded-lg text-left text-[12px] text-[#fca5a5] hover:text-white hover:bg-red-900/45 flex items-center gap-2.5 transition-colors cursor-pointer group"
              >
                <LogOut className="w-3.5 h-3.5 text-[#f87171] group-hover:text-white transition-colors" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Profile Details & Edit Modal (portaled outside sticky/blurred headers) */}
      {modalOpen &&
        (() => {
          const closeProfileModal = () => {
            setModalOpen(false);
            setIsEditing(false);
          };
          const profileModalContent = (
            <div
              className="fixed inset-0 z-[100] overflow-y-auto bg-black/70 backdrop-blur-sm p-4 sm:p-6 animate-in fade-in duration-150"
              onClick={closeProfileModal}
            >
              <div className="min-h-full flex items-center justify-center">
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label={isEditing ? "Edit Profile Details" : "Account & Profile"}
                  className="w-full max-w-md d2-panel overflow-hidden flex flex-col max-h-[calc(100vh-2rem)] sm:max-h-[calc(100vh-3rem)]"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Modal Header */}
                  <div className="h-11 shrink-0 bg-[#12151c]/80 border-b border-[#252a35] px-5 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Shield className="w-4 h-4 text-[#38bdf8]" />
                      <span className="text-[13px] font-semibold text-white tracking-tight">
                        {isEditing ? "Edit Profile Details" : "Account & Profile"}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={closeProfileModal}
                      className="d2-pill d2-pill-ghost p-1.5 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Modal Body */}
                  <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {editSuccess && (
                <div className="flex items-center gap-2 d2-card d2-card-success px-3.5 py-2.5 text-[12px] animate-in fade-in">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{editSuccess}</span>
                </div>
              )}

              {editError && (
                <div className="flex items-start gap-2 d2-card d2-card-danger px-3.5 py-2.5 text-[12px] animate-in fade-in">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{editError}</span>
                </div>
              )}

              {/* Profile Card Header */}
              <div className="flex items-center gap-4 p-4 d2-card">
                <div className="w-14 h-14 rounded-full bg-gradient-to-tr from-[#0284c7] to-[#38bdf8] text-white font-mono text-xl font-bold flex items-center justify-center shadow-lg shrink-0">
                  {initials}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[16px] font-bold text-white font-mono truncate">
                      {user.username}
                    </span>
                    {renderTierBadge("md")}
                  </div>
                  <div className="flex items-center gap-1.5 text-[12px] text-[#7b8799] mt-1 truncate">
                    <Mail className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{user.email}</span>
                  </div>
                </div>
              </div>

              {/* Edit Form or View Form */}
              {isEditing ? (
                <form onSubmit={handleSaveProfile} className="space-y-4">
                  <div>
                    <label className="block text-[11px] uppercase tracking-wider font-medium text-[#94a3b8] mb-1.5">
                      Username (Editable)
                    </label>
                    <input
                      type="text"
                      required
                      minLength={3}
                      maxLength={30}
                      value={editUsername}
                      onChange={(e) => setEditUsername(e.target.value)}
                      placeholder="Enter new username"
                      className="w-full d2-input px-3.5 py-2 text-[13px] font-mono"
                    />
                    <span className="text-[10px] text-[#64748b] mt-1 block">
                      Syncs across Firebase Authentication and PostgreSQL database.
                    </span>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label className="block text-[11px] uppercase tracking-wider font-medium text-[#94a3b8]">
                        Email Address (Read-Only)
                      </label>
                      <span className="text-[10px] text-amber-400 flex items-center gap-1">
                        <Lock className="w-3 h-3" /> Cannot be changed
                      </span>
                    </div>
                    <input
                      type="email"
                      readOnly
                      disabled
                      value={user.email}
                      className="w-full rounded-xl bg-[#11141a] border border-[#222732] px-3.5 py-2 text-[13px] text-[#64748b] font-mono cursor-not-allowed select-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] uppercase tracking-wider font-medium text-[#94a3b8] mb-1.5">
                      Workspace Role (Editable)
                    </label>
                    <select
                      value={editRole}
                      onChange={(e) => setEditRole(e.target.value)}
                      className="w-full d2-input px-3.5 py-2 text-[13px] cursor-pointer"
                    >
                      <option value="Lead Developer">Lead Developer</option>
                      <option value="Developer">Developer</option>
                      <option value="Designer">Designer</option>
                      <option value="Product Architect">Product Architect</option>
                      <option value="Game Engineer">Game Engineer</option>
                      <option value="Animator">Animator</option>
                      <option value="QA / Tester">QA / Tester</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] uppercase tracking-wider font-medium text-[#94a3b8] mb-1.5">
                      Account Tier / Status
                    </label>
                    <div className="p-3 d2-card flex items-center justify-between text-[12px]">
                      <span className="text-[#cbd5e1]">{tier === "admin" ? "Master Admin" : tier === "pro" ? "Pro Member ($19/mo)" : "Free Member"}</span>
                      <div className="flex items-center gap-2">
                        {renderTierBadge("sm")}
                        <button
                          type="button"
                          onClick={() => {
                            setModalOpen(false);
                            setSubscriptionOpen(true);
                          }}
                          className="text-[11px] text-violet-300 hover:underline cursor-pointer ml-1"
                        >
                          Change Plan
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Buttons */}
                  <div className="pt-2 flex items-center gap-2.5">
                    <button
                      type="submit"
                      disabled={saving}
                      className="flex-1 d2-pill d2-pill-primary disabled:opacity-50 py-2 px-4 text-[13px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {saving ? "Saving to Firebase..." : "Save Changes"}
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => {
                        setIsEditing(false);
                        setEditUsername(user.username);
                        setEditError(null);
                      }}
                      className="d2-pill d2-pill-secondary py-2 px-4 text-[13px] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-4">
                  {/* Account Details Grid */}
                  <div className="space-y-3 d2-card p-4 text-[12px]">
                    <div className="flex items-center justify-between py-1 border-b border-[#222732]">
                      <span className="text-[#7b8799]">Unique UID</span>
                      <div className="flex items-center gap-1.5 font-mono text-[#e2e8f0]">
                        <span className="text-[11px] truncate max-w-[180px]">{user.id}</span>
                        <button
                          type="button"
                          onClick={copyUserId}
                          className="d2-pill d2-pill-ghost p-1 cursor-pointer"
                          title="Copy UID"
                        >
                          {copiedId ? (
                            <Check className="w-3.5 h-3.5 text-[#34d399]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 py-1 border-b border-[#222732]">
                      <span className="text-[#7b8799] shrink-0">Email</span>
                      <span
                        className="text-[#e2e8f0] font-mono flex items-center gap-1.5 min-w-0"
                        title="Protected / Cannot be changed"
                      >
                        <span className="truncate">{user.email}</span>
                        <Lock className="w-3 h-3 text-[#64748b] shrink-0" />
                      </span>
                    </div>

                    <div className="flex items-center justify-between py-1 border-b border-[#222732]">
                      <span className="text-[#7b8799]">Member Since</span>
                      <span className="text-[#e2e8f0]">
                        {user.createdAt ? new Date(user.createdAt).toLocaleDateString() : "Active Member"}
                      </span>
                    </div>

                    <div className="flex items-center justify-between py-1 border-b border-[#222732]">
                      <span className="text-[#7b8799]">Subscription Plan</span>
                      <div className="flex items-center gap-2">
                        {renderTierBadge("sm")}
                        <button
                          type="button"
                          onClick={() => {
                            setModalOpen(false);
                            setSubscriptionOpen(true);
                          }}
                          className="text-[11px] text-violet-300 hover:text-violet-200 hover:underline cursor-pointer"
                        >
                          Manage Plan
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between py-1">
                      <span className="text-[#7b8799]">Workspace Role</span>
                      <span className="text-[#38bdf8] font-medium flex items-center gap-1">
                        <Sparkles className="w-3 h-3" />
                        {user.role || "Developer"}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setIsEditing(true);
                      setEditError(null);
                    }}
                    className="w-full d2-pill d2-pill-secondary py-2 px-4 text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5 text-[#38bdf8]" />
                    Edit Profile Details
                  </button>
                </div>
              )}

              {/* Status Note */}
              <div className="text-[11px] text-[#94a3b8] d2-card d2-card-cyan px-3.5 py-2.5 flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-[#34d399] animate-pulse shrink-0" />
                <span>
                  Persistent Firebase Authentication session active on this device.
                </span>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="shrink-0 bg-[#12151c]/80 border-t border-[#252a35] px-6 py-3 flex items-center justify-between">
              <button
                type="button"
                onClick={async () => {
                  setModalOpen(false);
                  await onSignOut();
                }}
                className="d2-pill d2-pill-danger flex items-center gap-1.5 text-[12px] px-3.5 py-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>

              <button
                type="button"
                onClick={closeProfileModal}
                className="d2-pill d2-pill-secondary px-4 py-1.5 text-[12px] font-medium cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
          );

          return typeof document !== "undefined"
            ? createPortal(profileModalContent, document.body)
            : profileModalContent;
        })()}

      {/* Subscription Plans Modal */}
      <SubscriptionModal
        user={user}
        isOpen={subscriptionOpen}
        onClose={() => setSubscriptionOpen(false)}
        onUserUpdated={onUserUpdated}
      />
    </>
  );
};
