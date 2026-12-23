import { useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Crown,
  KeyRound,
  Loader2,
  LogOut,
  Phone,
  ShieldCheck,
  User,
  UserCheck,
  X,
  XCircle,
} from "lucide-react";
import {
  authFetch,
  setMemorySessionToken,
  type AccountPaymentOrder,
  type UserAccount,
} from "../lib/authClient";
import { getExistingOwnerToken, persistUserProfileOnce } from "./WelcomeGateModal";
import type { UiStrings } from "../lib/i18n";

interface AccountAuthModalProps {
  open: boolean;
  onClose: () => void;
  strings: UiStrings;
  account: UserAccount | null;
  activeServices: Record<string, number>;
  onAccountChanged: (
    account: UserAccount | null,
    activeServices?: Record<string, number>,
    orders?: AccountPaymentOrder[]
  ) => void;
  onOpenPayments: () => void;
}

type AuthTab = "login" | "register" | "recover";

export function AccountAuthModal({
  open,
  onClose,
  strings,
  account,
  activeServices,
  onAccountChanged,
  onOpenPayments,
}: AccountAuthModalProps) {
  const isRtl = strings.dir === "rtl";
  const [tab, setTab] = useState<AuthTab>("register");

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [recoveryPin, setRecoveryPin] = useState("");

  // Recovery step state
  const [recStep, setRecStep] = useState<1 | 2>(1);
  const [recCode, setRecCode] = useState("");
  const [recPinInput, setRecPinInput] = useState("");
  const [recNewPassword, setRecNewPassword] = useState("");
  const [recInfo, setRecInfo] = useState("");
  const [recMeta, setRecMeta] = useState<{ sentViaWhatsApp?: boolean; hasRecoveryPin?: boolean }>({});

  // Logged-in account state
  const [orders, setOrders] = useState<AccountPaymentOrder[]>([]);
  const [pinUpdateVal, setPinUpdateVal] = useState("");
  const [pinUpdateDone, setPinUpdateDone] = useState("");

  const [isLoading, setIsLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  useEffect(() => {
    if (!open || !account) return;
    let active = true;
    setIsLoading(true);
    authFetch("/api/auth/me")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data?.authenticated) return;
        if (Array.isArray(data.requests)) setOrders(data.requests as AccountPaymentOrder[]);
        if (data.account) {
          onAccountChanged(
            data.account as UserAccount,
            data.activeServices as Record<string, number>,
            data.requests as AccountPaymentOrder[]
          );
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, account?.id]);

  if (!open) return null;

  const resetMessages = () => {
    setErrorMsg("");
    setSuccessMsg("");
    setRecInfo("");
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setIsLoading(true);
    try {
      const res = await authFetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          phone: phone.trim(),
          password,
          recoveryPin: recoveryPin.trim(),
          ownerToken: getExistingOwnerToken() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "تعذر إنشاء الحساب.");
      if (data.sessionToken) setMemorySessionToken(String(data.sessionToken));
      const acc = data.account as UserAccount;
      persistUserProfileOnce({ name: acc.name, phone: acc.phone, registeredAt: acc.createdAt });
      setOrders(Array.isArray(data.requests) ? data.requests : []);
      onAccountChanged(acc, data.activeServices || {}, data.requests || []);
      setSuccessMsg("تم إنشاء حسابك وحفظ جميع بياناتك بنجاح!");
      setPassword("");
      setRecoveryPin("");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "خطأ غير متوقع.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setIsLoading(true);
    try {
      const res = await authFetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: phone.trim(),
          password,
          ownerToken: getExistingOwnerToken() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "فشل تسجيل الدخول.");
      if (data.sessionToken) setMemorySessionToken(String(data.sessionToken));
      const acc = data.account as UserAccount;
      persistUserProfileOnce({ name: acc.name, phone: acc.phone, registeredAt: acc.createdAt });
      setOrders(Array.isArray(data.requests) ? data.requests : []);
      onAccountChanged(acc, data.activeServices || {}, data.requests || []);
      setSuccessMsg("تم تسجيل الدخول واسترجاع كل طلباتك وباقاتك!");
      setPassword("");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "خطأ غير متوقع.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleRecoveryRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setIsLoading(true);
    try {
      const res = await authFetch("/api/auth/recovery/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phone.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "تعذر إرسال طلب الاسترجاع.");
      setRecMeta({
        sentViaWhatsApp: Boolean(data.sentViaWhatsApp),
        hasRecoveryPin: Boolean(data.hasRecoveryPin),
      });
      setRecInfo(String(data.message || ""));
      setRecStep(2);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "خطأ غير متوقع.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleRecoveryReset = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setIsLoading(true);
    try {
      const res = await authFetch("/api/auth/recovery/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone: phone.trim(),
          code: recCode.trim(),
          recoveryPin: recPinInput.trim(),
          newPassword: recNewPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "تعذر إعادة تعيين كلمة المرور.");
      if (data.sessionToken) setMemorySessionToken(String(data.sessionToken));
      const acc = data.account as UserAccount;
      persistUserProfileOnce({ name: acc.name, phone: acc.phone, registeredAt: acc.createdAt });
      setOrders(Array.isArray(data.requests) ? data.requests : []);
      onAccountChanged(acc, data.activeServices || {}, data.requests || []);
      setRecStep(1);
      setRecCode("");
      setRecPinInput("");
      setRecNewPassword("");
      setSuccessMsg("تم تغيير كلمة المرور واسترجاع حسابك بالكامل!");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "خطأ غير متوقع.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleUpdatePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setPinUpdateDone("");
    setErrorMsg("");
    try {
      const res = await authFetch("/api/auth/update-recovery-pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ recoveryPin: pinUpdateVal.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "تعذر حفظ رمز الأمان.");
      setPinUpdateVal("");
      setPinUpdateDone("تم حفظ رمز الأمان للاسترجاع بنجاح.");
      if (data.account) onAccountChanged(data.account as UserAccount);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "خطأ غير متوقع.");
    }
  };

  const handleLogout = async () => {
    setIsLoading(true);
    try {
      await authFetch("/api/auth/logout", { method: "POST" });
    } catch {
      // Clear local session regardless
    } finally {
      setMemorySessionToken(null);
      onAccountChanged(null, {}, []);
      setOrders([]);
      setIsLoading(false);
    }
  };

  const maxExpiry = Math.max(0, ...Object.values(activeServices || {}));
  const hasActiveVip = Boolean(account?.isOwnerVip || maxExpiry > Date.now());

  return (
    <div
      dir={strings.dir}
      className="fixed inset-0 z-[70] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={isRtl ? "حسابي الشخصي" : "My Account"}
    >
      <div className="relative w-full max-w-md max-h-[90vh] flex flex-col rounded-3xl bg-[#0A0D16] border border-indigo-400/35 shadow-2xl overflow-hidden">
        <div className="shrink-0 flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl luxury-gold-btn text-white flex items-center justify-center shrink-0">
              {account ? <UserCheck className="w-4 h-4" /> : <User className="w-4 h-4" />}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold text-white truncate">
                {account
                  ? isRtl ? "حسابي الشخصي" : "My Account"
                  : isRtl ? "إنشاء حساب / تسجيل الدخول" : "Account & Sign In"}
              </h2>
              <p className="text-[11px] text-[#94A3B8] truncate">
                {isRtl
                  ? "كل طلباتك وباقاتك محفوظة حتى لو غيّرت الموبايل"
                  : "All your orders & subscriptions stay saved across devices"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] min-w-[38px] rounded-xl text-[#94A3B8] hover:text-white hover:bg-white/5 flex items-center justify-center"
            aria-label={strings.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {account ? (
            <>
              <div className="rounded-2xl bg-gradient-to-br from-[#0F172A] via-[#111834] to-[#1D1233] border border-indigo-400/35 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-base font-extrabold text-white truncate">{account.name}</div>
                    <div dir="ltr" className="text-xs text-[#94A3B8] tabular-nums text-start">
                      {account.phone}
                    </div>
                  </div>
                  {hasActiveVip ? (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[11px] font-bold shrink-0">
                      <Crown className="w-3.5 h-3.5" />
                      {account.isOwnerVip ? (isRtl ? "المالك VIP" : "Owner VIP") : (isRtl ? "مفعّل VIP" : "VIP Active")}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenPayments();
                      }}
                      className="px-3 py-1.5 rounded-xl luxury-gold-btn text-white text-[11px] font-bold shrink-0"
                    >
                      {isRtl ? "تفعيل الباقة" : "Upgrade"}
                    </button>
                  )}
                </div>
                {hasActiveVip && !account.isOwnerVip && maxExpiry > Date.now() && (
                  <div className="text-[11px] text-emerald-300/90 pt-1 border-t border-white/10">
                    {isRtl ? "صالح حتى:" : "Valid until:"}{" "}
                    {new Date(maxExpiry).toLocaleDateString(isRtl ? "ar-EG" : "en-US")}
                  </div>
                )}
              </div>

              <div className="rounded-2xl bg-[#0D1120] border border-white/10 p-4 space-y-2.5">
                <div className="text-xs font-bold text-white flex items-center justify-between">
                  <span>{isRtl ? "الطلبات والباقات المحفوظة على حسابك" : "Saved Orders & Packages"}</span>
                  <span className="text-[11px] text-[#94A3B8]">{orders.length}</span>
                </div>
                {isLoading ? (
                  <div className="py-4 flex justify-center">
                    <Loader2 className="w-4 h-4 animate-spin text-indigo-400" />
                  </div>
                ) : orders.length === 0 ? (
                  <p className="text-xs text-[#8E96A5] text-center py-3">
                    {isRtl ? "لا توجد طلبات دفع مسجلة بعد." : "No orders saved yet."}
                  </p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {orders.map((ord) => (
                      <div
                        key={ord.id}
                        className="p-2.5 rounded-xl bg-black/40 border border-white/10 text-[11px] space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-white tabular-nums">
                            #{ord.shortCode || ord.id.slice(-6).toUpperCase()} · {ord.amountEgp} {isRtl ? "ج.م" : "EGP"}
                          </span>
                          {ord.status === "approved" && (
                            <span className="inline-flex items-center gap-1 text-emerald-300 font-bold">
                              <CheckCircle2 className="w-3 h-3" /> {isRtl ? "مفعّل" : "Approved"}
                            </span>
                          )}
                          {ord.status === "pending" && (
                            <span className="inline-flex items-center gap-1 text-cyan-300 font-bold">
                              <Clock className="w-3 h-3" /> {isRtl ? "قيد الموافقة" : "Pending"}
                            </span>
                          )}
                          {ord.status === "rejected" && (
                            <span className="inline-flex items-center gap-1 text-red-300 font-bold">
                              <XCircle className="w-3 h-3" /> {isRtl ? "مرفوض" : "Rejected"}
                            </span>
                          )}
                          {ord.status === "cancelled" && (
                            <span className="text-[#94A3B8]">{isRtl ? "ملغى" : "Cancelled"}</span>
                          )}
                        </div>
                        <div className="text-[#94A3B8] tabular-nums">
                          {new Date(ord.createdAt).toLocaleString(isRtl ? "ar-EG" : "en-US", {
                            dateStyle: "short",
                            timeStyle: "short",
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <form
                onSubmit={handleUpdatePin}
                className="rounded-2xl bg-[#0D1120] border border-white/10 p-3.5 space-y-2"
              >
                <div className="text-xs font-bold text-[#E2E8F0] flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-cyan-400" />
                  <span>
                    {account.hasRecoveryPin
                      ? isRtl ? "تحديث رمز الأمان لاسترجاع الحساب" : "Update Recovery PIN"
                      : isRtl ? "أضف رمز أمان لاسترجاع حسابك لو نسيت كلمة المرور" : "Add Recovery PIN"}
                  </span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={pinUpdateVal}
                    onChange={(e) => setPinUpdateVal(e.target.value)}
                    placeholder={isRtl ? "4 أرقام أو حروف على الأقل" : "Min 4 characters"}
                    className="flex-1 min-h-[38px] rounded-xl bg-black/45 border border-white/15 px-3 text-xs text-white focus:border-indigo-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={pinUpdateVal.trim().length < 4}
                    className="px-3.5 min-h-[38px] rounded-xl bg-indigo-600/90 hover:bg-indigo-500 text-white text-xs font-bold disabled:opacity-45"
                  >
                    {isRtl ? "حفظ" : "Save"}
                  </button>
                </div>
                {pinUpdateDone && <div className="text-[11px] text-emerald-300">{pinUpdateDone}</div>}
              </form>

              <button
                type="button"
                onClick={handleLogout}
                disabled={isLoading}
                className="w-full min-h-[42px] rounded-xl border border-red-400/35 bg-red-500/10 hover:bg-red-500/20 text-red-200 text-xs font-bold inline-flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                <span>{isRtl ? "تسجيل الخروج" : "Sign Out"}</span>
              </button>
            </>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-black/45 border border-white/10">
                {(
                  [
                    ["register", isRtl ? "حساب جديد" : "Register"],
                    ["login", isRtl ? "دخول" : "Sign In"],
                    ["recover", isRtl ? "نسيت الكلمة؟" : "Recover"],
                  ] as [AuthTab, string][]
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setTab(key);
                      setRecStep(1);
                      resetMessages();
                    }}
                    className={`min-h-[36px] rounded-lg text-[11px] font-bold transition-all ${
                      tab === key
                        ? "luxury-gold-btn text-white"
                        : "text-[#94A3B8] hover:text-white"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {tab === "register" && (
                <form onSubmit={handleRegister} className="space-y-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#E2E8F0] inline-flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-cyan-400" />
                      {isRtl ? "الاسم الكامل" : "Full Name"}
                    </span>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={isRtl ? "اكتب اسمك الكامل" : "Your full name"}
                      className="w-full min-h-[44px] rounded-xl bg-black/45 border border-white/15 px-3.5 text-sm text-white focus:border-indigo-400 focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#E2E8F0] inline-flex items-center gap-1.5">
                      <Phone className="w-3.5 h-3.5 text-purple-400" />
                      {isRtl ? "رقم الموبايل" : "Mobile Number"}
                    </span>
                    <input
                      type="tel"
                      dir="ltr"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="01xxxxxxxxx"
                      className="w-full min-h-[44px] rounded-xl bg-black/45 border border-white/15 px-3.5 text-sm text-white tabular-nums focus:border-indigo-400 focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#E2E8F0] inline-flex items-center gap-1.5">
                      <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
                      {isRtl ? "كلمة المرور (6 أحرف/أرقام على الأقل)" : "Password (min 6 chars)"}
                    </span>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••"
                      className="w-full min-h-[44px] rounded-xl bg-black/45 border border-white/15 px-3.5 text-sm text-white focus:border-indigo-400 focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#E2E8F0] inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                      {isRtl ? "رمز أمان لاسترجاع الحساب (موصى به)" : "Recovery PIN (optional)"}
                    </span>
                    <input
                      type="password"
                      value={recoveryPin}
                      onChange={(e) => setRecoveryPin(e.target.value)}
                      placeholder={isRtl ? "مثال: 4 أرقام تحفظهم لاسترجاع حسابك" : "e.g. 4 digits"}
                      className="w-full min-h-[42px] rounded-xl bg-black/45 border border-white/15 px-3.5 text-xs text-white focus:border-indigo-400 focus:outline-none"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full min-h-[46px] rounded-xl luxury-gold-btn text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{isRtl ? "إنشاء الحساب وحفظ بياناتي" : "Create Account"}</span>
                  </button>
                </form>
              )}

              {tab === "login" && (
                <form onSubmit={handleLogin} className="space-y-3">
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#E2E8F0]">
                      {isRtl ? "رقم الموبايل" : "Mobile Number"}
                    </span>
                    <input
                      type="tel"
                      dir="ltr"
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="01xxxxxxxxx"
                      className="w-full min-h-[44px] rounded-xl bg-black/45 border border-white/15 px-3.5 text-sm text-white tabular-nums focus:border-indigo-400 focus:outline-none"
                    />
                  </label>
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#E2E8F0]">
                      {isRtl ? "كلمة المرور" : "Password"}
                    </span>
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••"
                      className="w-full min-h-[44px] rounded-xl bg-black/45 border border-white/15 px-3.5 text-sm text-white focus:border-indigo-400 focus:outline-none"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full min-h-[46px] rounded-xl luxury-gold-btn text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{isRtl ? "تسجيل الدخول واسترجاع حسابي" : "Sign In"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTab("recover");
                      setRecStep(1);
                      resetMessages();
                    }}
                    className="w-full text-center text-xs text-cyan-300 hover:underline"
                  >
                    {isRtl ? "نسيت كلمة المرور؟ استرجع حسابك برقم موبايلك" : "Forgot password?"}
                  </button>
                </form>
              )}

              {tab === "recover" && recStep === 1 && (
                <form onSubmit={handleRecoveryRequest} className="space-y-3">
                  <p className="text-xs text-[#94A3B8] leading-relaxed">
                    {isRtl
                      ? "اكتب رقم موبايلك المسجل عشان نسترجع حسابك وكل طلباتك."
                      : "Enter your registered phone number to recover your account."}
                  </p>
                  <input
                    type="tel"
                    dir="ltr"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="01xxxxxxxxx"
                    className="w-full min-h-[44px] rounded-xl bg-black/45 border border-white/15 px-3.5 text-sm text-white tabular-nums focus:border-indigo-400 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full min-h-[46px] rounded-xl luxury-gold-btn text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{isRtl ? "متابعة استرجاع الحساب" : "Continue"}</span>
                  </button>
                </form>
              )}

              {tab === "recover" && recStep === 2 && (
                <form onSubmit={handleRecoveryReset} className="space-y-3">
                  {recInfo && (
                    <div className="p-3 rounded-xl bg-cyan-500/12 border border-cyan-400/35 text-xs text-cyan-100 leading-relaxed">
                      {recInfo}
                    </div>
                  )}
                  {recMeta.sentViaWhatsApp && (
                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-[#E2E8F0]">
                        {isRtl ? "كود التحقق من واتساب" : "WhatsApp Verification Code"}
                      </span>
                      <input
                        type="text"
                        dir="ltr"
                        value={recCode}
                        onChange={(e) => setRecCode(e.target.value)}
                        placeholder="123456"
                        className="w-full min-h-[42px] rounded-xl bg-black/45 border border-white/15 px-3.5 text-sm text-white tabular-nums focus:border-indigo-400 focus:outline-none"
                      />
                    </label>
                  )}
                  {recMeta.hasRecoveryPin && (
                    <label className="block space-y-1">
                      <span className="text-xs font-bold text-[#E2E8F0]">
                        {isRtl ? "رمز الأمان للاسترجاع" : "Recovery PIN"}
                      </span>
                      <input
                        type="password"
                        value={recPinInput}
                        onChange={(e) => setRecPinInput(e.target.value)}
                        placeholder="••••"
                        className="w-full min-h-[42px] rounded-xl bg-black/45 border border-white/15 px-3.5 text-sm text-white focus:border-indigo-400 focus:outline-none"
                      />
                    </label>
                  )}
                  <label className="block space-y-1">
                    <span className="text-xs font-bold text-[#E2E8F0]">
                      {isRtl ? "كلمة المرور الجديدة" : "New Password"}
                    </span>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={recNewPassword}
                      onChange={(e) => setRecNewPassword(e.target.value)}
                      placeholder="••••••"
                      className="w-full min-h-[42px] rounded-xl bg-black/45 border border-white/15 px-3.5 text-sm text-white focus:border-indigo-400 focus:outline-none"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="w-full min-h-[46px] rounded-xl luxury-gold-btn text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
                    <span>{isRtl ? "تعيين كلمة المرور والدخول" : "Reset & Sign In"}</span>
                  </button>
                </form>
              )}
            </>
          )}

          {successMsg && (
            <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-xs text-emerald-200">
              {successMsg}
            </div>
          )}
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-500/12 border border-red-400/35 text-xs text-red-200">
              {errorMsg}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
