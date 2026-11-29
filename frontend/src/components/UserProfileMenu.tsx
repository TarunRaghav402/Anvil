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
          className={`inline-flex items-center gap-1 font-semibold uppercase tracking-wider ide-badge bg-[#d29922]/15 border border-[#d29922]/45 text-[#ffd60a] ${
            size === "sm" ? "text-[9px] px-1.5 py-0.5" : "text-[10px] px-2 py-0.5"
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
          className={`inline-flex items-center gap-1 font-semibold uppercase tracking-wider ide-badge bg-[#5e5ce6]/18 border border-[#5e5ce6]/45 text-[#b4b2ff] ${
            size === "sm" ? "text-[9px] px-1.5 py-0.5" : "text-[10px] px-2 py-0.5"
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
        className={`inline-flex items-center gap-1 font-medium uppercase tracking-wider ide-badge bg-[#23252c] border border-[#323540] text-[#8b8f99] ${
          size === "sm" ? "text-[9px] px-1.5 py-0.5" : "text-[10px] px-2 py-0.5"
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
          className={`ide-btn h-7 cursor-pointer ${
            compact ? "px-1.5" : "pl-1.5 pr-2"
          } ${dropdownOpen ? "ide-btn-active text-white" : "ide-btn-secondary"}`}
          title="Account & Profile"
        >
          {/* Compact Monogram Square */}
          <div className="w-[18px] h-[18px] rounded-[3px] bg-[#007acc] text-white font-mono text-[9.5px] font-bold flex items-center justify-center shrink-0">
            {initials}
          </div>

          {!compact && (
            <div className="flex items-center gap-1.5">
              <span className="text-[11.5px] font-mono tracking-tight font-medium max-w-[120px] truncate">
                {user.username}
              </span>
              {renderTierBadge("sm")}
            </div>
          )}

          <ChevronDown
            className={`w-3 h-3 text-[#8b8f99] shrink-0 transition-transform duration-150 ${
              dropdownOpen ? "rotate-180 text-white" : ""
            }`}
          />
        </button>

        {/* Dropdown Menu */}
        {dropdownOpen && (
          <div className="absolute right-0 mt-1.5 w-64 ide-window ide-popover-enter py-1 z-50 overflow-hidden">
            {/* Header snippet */}
            <div className="px-3 py-2 border-b border-[#2b2d34] flex items-center gap-2.5 bg-[#18191d]">
              <div className="w-7 h-7 rounded-[4px] bg-[#007acc] text-white font-mono text-xs font-bold flex items-center justify-center shrink-0">
                {initials}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <div className="text-[12px] font-semibold text-white truncate font-mono">
                    {user.username}
                  </div>
                  {renderTierBadge("sm")}
                </div>
                <div className="text-[11px] text-[#8b8f99] truncate font-sans">
                  {user.email}
                </div>
              </div>
            </div>

            {/* Menu Items */}
            <div className="p-1 space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  setDropdownOpen(false);
                  setIsEditing(false);
                  setEditError(null);
                  setModalOpen(true);
                }}
                className="w-full h-8 px-2.5 rounded-[4px] text-left text-[12px] text-[#d4d6dc] hover:text-white hover:bg-[#007acc] flex items-center gap-2.5 transition-colors cursor-pointer group"
              >
                <User className="w-3.5 h-3.5 text-[#6cb6ff] group-hover:text-white shrink-0 transition-colors" />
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
                className="w-full h-8 px-2.5 rounded-[4px] text-left text-[12px] text-[#d4d6dc] hover:text-white hover:bg-[#007acc] flex items-center gap-2.5 transition-colors cursor-pointer group"
              >
                <Edit2 className="w-3.5 h-3.5 text-[#6cb6ff] group-hover:text-white shrink-0 transition-colors" />
                <span>Edit Profile</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setDropdownOpen(false);
                  setSubscriptionOpen(true);
                }}
                className="w-full h-8 px-2.5 rounded-[4px] text-left text-[12px] text-[#d4d6dc] hover:text-white hover:bg-[#007acc] flex items-center justify-between transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-2.5">
                  <CreditCard className="w-3.5 h-3.5 text-[#7c7aff] group-hover:text-white shrink-0 transition-colors" />
                  <span>Subscription & Plans</span>
                </div>
                {tier === "free" && (
                  <span className="text-[9px] font-semibold uppercase tracking-wider px-1.5 py-0.5 ide-badge bg-[#5e5ce6]/20 border border-[#5e5ce6]/40 text-[#b4b2ff] group-hover:text-white group-hover:border-white/40">
                    $19/mo
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={copyUserId}
                className="w-full h-8 px-2.5 rounded-[4px] text-left text-[12px] text-[#d4d6dc] hover:text-white hover:bg-[#007acc] flex items-center justify-between transition-colors cursor-pointer group"
              >
                <div className="flex items-center gap-2.5">
                  <KeyRound className="w-3.5 h-3.5 text-[#8b8f99] group-hover:text-white shrink-0 transition-colors" />
                  <span>Copy User ID</span>
                </div>
                {copiedId ? (
                  <Check className="w-3.5 h-3.5 text-[#30d158] group-hover:text-white shrink-0" />
                ) : (
                  <Copy className="w-3 h-3 text-[#6d707a] group-hover:text-white shrink-0 transition-colors" />
                )}
              </button>
            </div>

            <div className="border-t border-[#2b2d34] my-1" />

            {/* Sign out */}
            <div className="px-1 pb-0.5">
              <button
                type="button"
                onClick={async () => {
                  setDropdownOpen(false);
                  await onSignOut();
                }}
                className="w-full h-8 px-2.5 rounded-[4px] text-left text-[12px] text-[#ffa198] hover:text-white hover:bg-[#da3633] flex items-center gap-2.5 transition-colors cursor-pointer group"
              >
                <LogOut className="w-3.5 h-3.5 text-[#f85149] group-hover:text-white shrink-0 transition-colors" />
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
              className="fixed inset-0 z-[100] overflow-y-auto bg-black/70 ide-backdrop-enter p-4 sm:p-6"
              onClick={closeProfileModal}
            >
              <div className="min-h-full flex items-center justify-center">
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-label={isEditing ? "Edit Profile Details" : "Account & Profile"}
                  className="w-full max-w-md ide-window ide-sheet-enter overflow-hidden flex flex-col max-h-[calc(100vh-2rem)] sm:max-h-[calc(100vh-3rem)]"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Modal Header */}
                  <div className="h-11 shrink-0 bg-[#18191d] border-b border-[#2b2d34] px-5 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Shield className="w-4 h-4 text-[#0a84ff] shrink-0" />
                      <span className="text-[13px] font-semibold text-white tracking-tight">
                        {isEditing ? "Edit Profile Details" : "Account & Profile"}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={closeProfileModal}
                      title="Close"
                      className="ide-btn ide-btn-ghost h-7 w-7 p-0 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Modal Body */}
                  <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {editSuccess && (
                <div className="flex items-center gap-2 ide-card ide-card-success px-3.5 py-2.5 text-[12px]">
                  <Check className="w-4 h-4 shrink-0" />
                  <span>{editSuccess}</span>
                </div>
              )}

              {editError && (
                <div className="flex items-start gap-2 ide-card ide-card-danger px-3.5 py-2.5 text-[12px]">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{editError}</span>
                </div>
              )}

              {/* Profile Card Header */}
              <div className="flex items-center gap-3.5 p-3.5 ide-card">
                <div className="w-12 h-12 rounded-[6px] bg-[#007acc] text-white font-mono text-lg font-bold flex items-center justify-center shrink-0">
                  {initials}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-[15px] font-bold text-white font-mono truncate">
                      {user.username}
                    </span>
                    {renderTierBadge("md")}
                  </div>
                  <div className="flex items-center gap-1.5 text-[12px] text-[#8b8f99] mt-0.5 truncate">
                    <Mail className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{user.email}</span>
                  </div>
                </div>
              </div>

              {/* Edit Form or View Form */}
              {isEditing ? (
                <form onSubmit={handleSaveProfile} className="space-y-3.5 ide-panel-enter">
                  <div>
                    <label className="block text-[10px] uppercase tracking-wider font-semibold text-[#8b8f99] mb-1">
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
                      className="w-full ide-input h-9 px-3 text-[13px] font-mono"
                    />
                    <span className="text-[10px] text-[#71747e] mt-1 block">
                      Syncs across Firebase Authentication and PostgreSQL database.
                    </span>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-[10px] uppercase tracking-wider font-semibold text-[#8b8f99]">
                        Email Address (Read-Only)
                      </label>
                      <span className="text-[10px] text-[#ff9f0a] flex items-center gap-1">
                        <Lock className="w-3 h-3 shrink-0" /> Cannot be changed
                      </span>
                    </div>
                    <input
                      type="email"
                      readOnly
                      disabled
                      value={user.email}
                      className="w-full h-9 rounded-[5px] bg-[#111215] border border-[#25272d] px-3 text-[13px] text-[#6d707a] font-mono cursor-not-allowed select-none"
                    />
                  </div>

                  <div>
                    <label className="block text-[10px] uppercase tracking-wider font-semibold text-[#8b8f99] mb-1">
                      Workspace Role (Editable)
                    </label>
                    <select
                      value={editRole}
                      onChange={(e) => setEditRole(e.target.value)}
                      className="w-full ide-input h-9 px-3 text-[13px] cursor-pointer"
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
                    <label className="block text-[10px] uppercase tracking-wider font-semibold text-[#8b8f99] mb-1">
                      Account Tier / Status
                    </label>
                    <div className="p-2.5 ide-card flex items-center justify-between text-[12px]">
                      <span className="text-[#d4d6dc]">{tier === "admin" ? "Master Admin" : tier === "pro" ? "Pro Member ($19/mo)" : "Free Member"}</span>
                      <div className="flex items-center gap-2">
                        {renderTierBadge("sm")}
                        <button
                          type="button"
                          onClick={() => {
                            setModalOpen(false);
                            setSubscriptionOpen(true);
                          }}
                          className="text-[11px] text-[#b4b2ff] hover:underline cursor-pointer ml-1"
                        >
                          Change Plan
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Buttons */}
                  <div className="pt-1.5 flex items-center gap-2.5">
                    <button
                      type="submit"
                      disabled={saving}
                      className="flex-1 ide-btn ide-btn-primary disabled:opacity-50 h-9 px-3.5 text-[12px] cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5 shrink-0" />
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
                      className="ide-btn ide-btn-secondary h-9 px-4 text-[12px] cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-3 ide-panel-enter">
                  {/* Account Details Grid */}
                  <div className="space-y-2.5 ide-card p-3.5 text-[12px]">
                    <div className="flex items-center justify-between min-h-[28px] py-1 border-b border-[#25272d]">
                      <span className="text-[#8b8f99]">Unique UID</span>
                      <div className="flex items-center gap-1.5 font-mono text-[#ededef]">
                        <span className="text-[11px] truncate max-w-[180px]">{user.id}</span>
                        <button
                          type="button"
                          onClick={copyUserId}
                          className="ide-btn ide-btn-ghost h-6 w-6 p-0 cursor-pointer"
                          title="Copy UID"
                        >
                          {copiedId ? (
                            <Check className="w-3.5 h-3.5 text-[#30d158]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 min-h-[28px] py-1 border-b border-[#25272d]">
                      <span className="text-[#8b8f99] shrink-0">Email</span>
                      <span
                        className="text-[#ededef] font-mono flex items-center gap-1.5 min-w-0"
                        title="Protected / Cannot be changed"
                      >
                        <span className="truncate">{user.email}</span>
                        <Lock className="w-3 h-3 text-[#6d707a] shrink-0" />
                      </span>
                    </div>

                    <div className="flex items-center justify-between min-h-[28px] py-1 border-b border-[#25272d]">
                      <span className="text-[#8b8f99]">Member Since</span>
                      <span className="text-[#ededef]">
                        {user.createdAt ? new Date(user.createdAt).toLocaleDateString() : "Active Member"}
                      </span>
                    </div>

                    <div className="flex items-center justify-between min-h-[28px] py-1 border-b border-[#25272d]">
                      <span className="text-[#8b8f99]">Subscription Plan</span>
                      <div className="flex items-center gap-2">
                        {renderTierBadge("sm")}
                        <button
                          type="button"
                          onClick={() => {
                            setModalOpen(false);
                            setSubscriptionOpen(true);
                          }}
                          className="ide-btn ide-btn-ghost h-6 px-2 text-[11px] text-[#b4b2ff] hover:text-white cursor-pointer"
                        >
                          Manage Plan
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between min-h-[28px] py-1">
                      <span className="text-[#8b8f99]">Workspace Role</span>
                      <span className="text-[#6cb6ff] font-medium flex items-center gap-1">
                        <Sparkles className="w-3 h-3 shrink-0" />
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
                    className="w-full ide-btn ide-btn-secondary h-9 px-3.5 text-[12px] cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5 text-[#0a84ff] shrink-0" />
                    Edit Profile Details
                  </button>
                </div>
              )}

              {/* Status Note */}
              <div className="text-[11px] text-[#8b8f99] ide-card ide-card-active px-3 py-2 flex items-center gap-2">
                <div className="w-2 h-2 rounded-full bg-[#30d158] shrink-0" />
                <span>
                  Persistent Firebase Authentication session active on this device.
                </span>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="h-12 shrink-0 bg-[#18191d] border-t border-[#2b2d34] px-5 flex items-center justify-between">
              <button
                type="button"
                onClick={async () => {
                  setModalOpen(false);
                  await onSignOut();
                }}
                className="ide-btn ide-btn-danger h-8 px-3.5 text-[12px] cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                Sign Out
              </button>

              <button
                type="button"
                onClick={closeProfileModal}
                className="ide-btn ide-btn-secondary h-8 px-4 text-[12px] cursor-pointer"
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
