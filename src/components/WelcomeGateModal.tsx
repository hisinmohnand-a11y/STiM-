import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  KeyRound,
  Loader2,
  Phone,
  ShieldCheck,
  User,
} from "lucide-react";
import {
  authFetch,
  setMemorySessionToken,
  type AccountPaymentOrder,
  type UserAccount,
} from "../lib/authClient";
import type { UiStrings } from "../lib/i18n";
import { LAUNCH_LOGO_SRC } from "./LaunchSplashScreen";

export interface StoredUserProfile {
  name: string;
  phone: string;
  registeredAt: number;
}

export const USER_PROFILE_KEY = "stimai_user_profile";
export const REGISTERED_ONCE_KEY = "stimai_registered_once";
const OWNER_TOKEN_KEY = "stimai_social_owner_token";
const OWNER_COOKIE_NAME = "stimai_owner_tok";
const REGISTERED_COOKIE_NAME = "stimai_reg_once";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 365 * 10; // 10 years

function readCookie(name: string): string {
  try {
    const pattern = new RegExp(`(?:^|;\\s*)${name}=([^;]+)`);
    const match = document.cookie.match(pattern);
    return match ? decodeURIComponent(match[1]) : "";
  } catch {
    return "";
  }
}

function writeCookie(name: string, value: string): void {
  try {
    document.cookie = `${name}=${encodeURIComponent(value)}; Max-Age=${COOKIE_MAX_AGE}; Path=/; SameSite=Lax`;
  } catch {
    // Ignore cookie errors in restricted contexts
  }
}

export function getExistingOwnerToken(): string | null {
  try {
    const local = localStorage.getItem(OWNER_TOKEN_KEY);
    if (local && local.length >= 16) return local;
  } catch {
    // Ignore storage error
  }
  const cookieTok = readCookie(OWNER_COOKIE_NAME);
  if (cookieTok && cookieTok.length >= 16) {
    try {
      localStorage.setItem(OWNER_TOKEN_KEY, cookieTok);
    } catch {
      // Ignore storage error
    }
    return cookieTok;
  }
  return null;
}

function getOrCreateOwnerToken(): string {
  const existing = getExistingOwnerToken();
  if (existing) {
    writeCookie(OWNER_COOKIE_NAME, existing);
    return existing;
  }
  try {
    const arr = new Uint8Array(24);
    crypto.getRandomValues(arr);
    const token = Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(OWNER_TOKEN_KEY, token);
    writeCookie(OWNER_COOKIE_NAME, token);
    return token;
  } catch {
    return `fallback_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  }
}

export function persistUserProfileOnce(profile: StoredUserProfile): void {
  try {
    localStorage.setItem(USER_PROFILE_KEY, JSON.stringify(profile));
    localStorage.setItem(REGISTERED_ONCE_KEY, "1");
  } catch {
    // Ignore storage errors
  }
  writeCookie(REGISTERED_COOKIE_NAME, "1");
}

export function hasRegisteredBefore(): boolean {
  try {
    if (localStorage.getItem(REGISTERED_ONCE_KEY) === "1") return true;
    if (localStorage.getItem(USER_PROFILE_KEY)) return true;
  } catch {
    // Ignore storage errors
  }
  return readCookie(REGISTERED_COOKIE_NAME) === "1";
}

export function loadStoredUserProfile(): StoredUserProfile | null {
  try {
    const raw = localStorage.getItem(USER_PROFILE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredUserProfile>;
      if (parsed?.name && parsed?.phone) {
        return {
          name: String(parsed.name),
          phone: String(parsed.phone),
          registeredAt: Number(parsed.registeredAt || Date.now()),
        };
      }
    }
  } catch {
    // Ignore parse error
  }
  if (readCookie(REGISTERED_COOKIE_NAME) === "1") {
    return { name: "", phone: "", registeredAt: Date.now() };
  }
  return null;
}

export async function syncServerUserProfileOnce(): Promise<StoredUserProfile | null> {
  const existingLocal = loadStoredUserProfile();
  if (existingLocal?.name && existingLocal?.phone) return existingLocal;

  const ownerToken = getExistingOwnerToken();
  if (!ownerToken) return existingLocal;

  try {
    const res = await fetch(`/api/user-profile?ownerToken=${encodeURIComponent(ownerToken)}`);
    if (!res.ok) return existingLocal;
    const data = (await res.json()) as { profile?: StoredUserProfile | null };
    if (data?.profile?.name && data?.profile?.phone) {
      persistUserProfileOnce(data.profile);
      return data.profile;
    }
  } catch {
    // Ignore network error during splash check
  }
  return existingLocal;
}

interface WelcomeGateModalProps {
  open: boolean;
  strings: UiStrings;
  onComplete: (
    profile: StoredUserProfile,
    account?: UserAccount | null,
    activeServices?: Record<string, number>,
    orders?: AccountPaymentOrder[]
  ) => void;
}

type GateMode = "register" | "login" | "recover";

export function WelcomeGateModal({ open, strings, onComplete }: WelcomeGateModalProps) {
  const isRtl = strings.dir === "rtl";
  const [mode, setMode] = useState<GateMode>("register");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [recoveryPin, setRecoveryPin] = useState("");

  const [recStep, setRecStep] = useState<1 | 2>(1);
  const [recCode, setRecCode] = useState("");
  const [recPinInput, setRecPinInput] = useState("");
  const [recNewPassword, setRecNewPassword] = useState("");
  const [recInfo, setRecInfo] = useState("");
  const [recMeta, setRecMeta] = useState<{ sentViaWhatsApp?: boolean; hasRecoveryPin?: boolean }>({});

  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  if (!open) return null;

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanPhone = phone.replace(/[\s\-()]/g, "").trim();
    if (cleanName.length < 2) {
      setErrorMsg(isRtl ? "من فضلك اكتب اسمك (حرفين على الأقل)." : "Please enter your name.");
      return;
    }
    if (!/^(?:\+?\d{10,15}|01[0125]\d{8})$/.test(cleanPhone)) {
      setErrorMsg(isRtl ? "من فضلك اكتب رقم موبايل صحيح (11 رقم)." : "Please enter a valid phone number.");
      return;
    }
    if (password.length < 6) {
      setErrorMsg(isRtl ? "كلمة المرور يجب أن تكون 6 حروف أو أرقام على الأقل." : "Password must be at least 6 characters.");
      return;
    }

    setIsSaving(true);
    setErrorMsg("");
    const ownerToken = getOrCreateOwnerToken();

    try {
      const res = await authFetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerToken,
          name: cleanName,
          phone: cleanPhone,
          password,
          recoveryPin: recoveryPin.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || (isRtl ? "تعذر إنشاء الحساب." : "Could not register."));
      }
      if (data.sessionToken) setMemorySessionToken(String(data.sessionToken));
      const acc = data.account as UserAccount;
      const saved: StoredUserProfile = {
        name: acc.name,
        phone: acc.phone,
        registeredAt: acc.createdAt,
      };
      persistUserProfileOnce(saved);
      onComplete(saved, acc, data.activeServices || {}, data.requests || []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "خطأ غير متوقع.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setErrorMsg("");
    const ownerToken = getOrCreateOwnerToken();
    try {
      const res = await authFetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerToken,
          phone: phone.trim(),
          password,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "رقم الموبايل أو كلمة المرور غير صحيحة.");
      }
      if (data.sessionToken) setMemorySessionToken(String(data.sessionToken));
      const acc = data.account as UserAccount;
      const saved: StoredUserProfile = {
        name: acc.name,
        phone: acc.phone,
        registeredAt: acc.createdAt,
      };
      persistUserProfileOnce(saved);
      onComplete(saved, acc, data.activeServices || {}, data.requests || []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "خطأ غير متوقع.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleRecoverRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setErrorMsg("");
    setRecInfo("");
    try {
      const res = await authFetch("/api/auth/recovery/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phone.trim() }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "تعذر استرجاع الحساب.");
      setRecMeta({
        sentViaWhatsApp: Boolean(data.sentViaWhatsApp),
        hasRecoveryPin: Boolean(data.hasRecoveryPin),
      });
      setRecInfo(String(data.message || ""));
      setRecStep(2);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "خطأ غير متوقع.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleRecoverReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);
    setErrorMsg("");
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
      const saved: StoredUserProfile = {
        name: acc.name,
        phone: acc.phone,
        registeredAt: acc.createdAt,
      };
      persistUserProfileOnce(saved);
      onComplete(saved, acc, data.activeServices || {}, data.requests || []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "خطأ غير متوقع.");
    } finally {
      setIsSaving(false);
    }
  };

  const ArrowIcon = isRtl ? ArrowLeft : ArrowRight;

  return (
    <div
      dir={strings.dir}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-between p-4 bg-[#030408] overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label={isRtl ? "مرحباً بك في STiMAI" : "Welcome to STiMAI"}
    >
      <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_50%_20%,rgba(56,130,246,0.16),rgba(139,92,246,0.08)_42%,transparent_72%)]" />

      <div className="h-4 shrink-0" />

      <div className="relative w-full max-w-md rounded-3xl bg-[#0A0D16]/95 border border-indigo-400/25 p-6 sm:p-8 shadow-2xl shadow-black/80 space-y-5 my-auto backdrop-blur-sm">
        <div className="text-center space-y-2.5">
          <img
            src={LAUNCH_LOGO_SRC}
            alt="STiMAI"
            className="mx-auto w-20 h-20 rounded-2xl object-contain shadow-[0_0_40px_rgba(79,70,229,0.3)]"
          />
          <h1 className="text-2xl font-extrabold tracking-wide text-white">STiMAI</h1>
          <p className="text-xs sm:text-sm text-[#94A3B8] leading-relaxed">
            {isRtl
              ? "اعمل حسابك باسمك ورقمك وكلمة مرور — عشان طلباتك وباقاتك تفضل محفوظة حتى لو غيّرت الموبايل."
              : "Create your account so your orders & plans stay saved even if you switch phones."}
          </p>
        </div>

        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-black/45 border border-white/10">
          {(
            [
              ["register", isRtl ? "حساب جديد" : "Register"],
              ["login", isRtl ? "دخول" : "Sign In"],
              ["recover", isRtl ? "استرجاع" : "Recover"],
            ] as [GateMode, string][]
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                setMode(key);
                setRecStep(1);
                setErrorMsg("");
                setRecInfo("");
              }}
              className={`min-h-[36px] rounded-lg text-[11px] font-bold transition-all ${
                mode === key
                  ? "bg-gradient-to-r from-[#22d3ee] via-[#6366f1] to-[#a855f7] text-white"
                  : "text-[#94A3B8] hover:text-white"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {mode === "register" && (
          <form onSubmit={handleRegister} className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-[#E2E8F0] inline-flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-[#38bdf8]" />
                <span>{isRtl ? "الاسم الكامل" : "Your Name"}</span>
              </span>
              <input
                type="text"
                required
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={isRtl ? "مثال: أحمد محمد" : "e.g., Ahmed Mohamed"}
                className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/15 focus:border-[#6366f1] px-4 text-sm text-white placeholder:text-[#6B7280] focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-[#E2E8F0] inline-flex items-center gap-1.5">
                <Phone className="w-3.5 h-3.5 text-[#a855f7]" />
                <span>{isRtl ? "رقم الموبايل" : "Phone Number"}</span>
              </span>
              <input
                type="tel"
                dir="ltr"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="01xxxxxxxxx"
                className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/15 focus:border-[#6366f1] px-4 text-sm text-white placeholder:text-[#6B7280] focus:outline-none tabular-nums"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-[#E2E8F0] inline-flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-indigo-400" />
                <span>{isRtl ? "كلمة المرور (6 أحرف/أرقام على الأقل)" : "Password"}</span>
              </span>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••"
                className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/15 focus:border-[#6366f1] px-4 text-sm text-white focus:outline-none"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-bold text-[#E2E8F0] inline-flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>{isRtl ? "رمز أمان للاسترجاع (اختياري)" : "Recovery PIN (optional)"}</span>
              </span>
              <input
                type="password"
                value={recoveryPin}
                onChange={(e) => setRecoveryPin(e.target.value)}
                placeholder={isRtl ? "4 أرقام تحفظهم لاسترجاع حسابك لو نسيت الباسورد" : "4 digits to recover account"}
                className="w-full min-h-[42px] rounded-xl bg-black/50 border border-white/15 focus:border-[#6366f1] px-4 text-xs text-white focus:outline-none"
              />
            </label>

            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-500/12 border border-red-400/35 text-xs text-red-200">
                {errorMsg}
              </div>
            )}

            <button
              type="submit"
              disabled={isSaving}
              className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#22d3ee] via-[#6366f1] to-[#a855f7] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 hover:brightness-110 transition-all disabled:opacity-50 shadow-lg shadow-indigo-500/25"
            >
              {isSaving ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <span>{isRtl ? "إنشاء الحساب وفتح التطبيق" : "Create Account & Enter"}</span>
                  <ArrowIcon className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        )}

        {mode === "login" && (
          <form onSubmit={handleLogin} className="space-y-3">
            <label className="block space-y-1">
              <span className="text-xs font-bold text-[#E2E8F0]">
                {isRtl ? "رقم الموبايل" : "Phone Number"}
              </span>
              <input
                type="tel"
                dir="ltr"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="01xxxxxxxxx"
                className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/15 focus:border-[#6366f1] px-4 text-sm text-white focus:outline-none tabular-nums"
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
                className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/15 focus:border-[#6366f1] px-4 text-sm text-white focus:outline-none"
              />
            </label>
            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-500/12 border border-red-400/35 text-xs text-red-200">
                {errorMsg}
              </div>
            )}
            <button
              type="submit"
              disabled={isSaving}
              className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#22d3ee] via-[#6366f1] to-[#a855f7] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>{isRtl ? "تسجيل الدخول" : "Sign In"}</span>}
            </button>
          </form>
        )}

        {mode === "recover" && recStep === 1 && (
          <form onSubmit={handleRecoverRequest} className="space-y-3">
            <p className="text-xs text-[#94A3B8] leading-relaxed">
              {isRtl
                ? "اكتب رقم موبايلك المسجل عشان ترجع حسابك وكل باقاتك وطلباتك."
                : "Enter your phone number to recover your account."}
            </p>
            <input
              type="tel"
              dir="ltr"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="01xxxxxxxxx"
              className="w-full min-h-[44px] rounded-xl bg-black/50 border border-white/15 focus:border-[#6366f1] px-4 text-sm text-white focus:outline-none tabular-nums"
            />
            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-500/12 border border-red-400/35 text-xs text-red-200">
                {errorMsg}
              </div>
            )}
            <button
              type="submit"
              disabled={isSaving}
              className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#22d3ee] via-[#6366f1] to-[#a855f7] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>{isRtl ? "متابعة استرجاع الحساب" : "Continue"}</span>}
            </button>
          </form>
        )}

        {mode === "recover" && recStep === 2 && (
          <form onSubmit={handleRecoverReset} className="space-y-3">
            {recInfo && (
              <div className="p-3 rounded-xl bg-cyan-500/12 border border-cyan-400/35 text-xs text-cyan-100 leading-relaxed">
                {recInfo}
              </div>
            )}
            {recMeta.sentViaWhatsApp && (
              <input
                type="text"
                dir="ltr"
                value={recCode}
                onChange={(e) => setRecCode(e.target.value)}
                placeholder={isRtl ? "كود واتساب" : "WhatsApp code"}
                className="w-full min-h-[42px] rounded-xl bg-black/50 border border-white/15 px-4 text-sm text-white tabular-nums"
              />
            )}
            {recMeta.hasRecoveryPin && (
              <input
                type="password"
                value={recPinInput}
                onChange={(e) => setRecPinInput(e.target.value)}
                placeholder={isRtl ? "رمز الأمان للاسترجاع" : "Recovery PIN"}
                className="w-full min-h-[42px] rounded-xl bg-black/50 border border-white/15 px-4 text-sm text-white"
              />
            )}
            <input
              type="password"
              required
              minLength={6}
              value={recNewPassword}
              onChange={(e) => setRecNewPassword(e.target.value)}
              placeholder={isRtl ? "كلمة المرور الجديدة" : "New password"}
              className="w-full min-h-[42px] rounded-xl bg-black/50 border border-white/15 px-4 text-sm text-white"
            />
            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-500/12 border border-red-400/35 text-xs text-red-200">
                {errorMsg}
              </div>
            )}
            <button
              type="submit"
              disabled={isSaving}
              className="w-full min-h-[48px] rounded-xl bg-gradient-to-r from-[#22d3ee] via-[#6366f1] to-[#a855f7] text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {isSaving ? <Loader2 className="w-4 h-4 animate-spin" /> : <span>{isRtl ? "تغيير كلمة المرور والدخول" : "Reset & Sign In"}</span>}
            </button>
          </form>
        )}

        <div className="flex items-center justify-center gap-1.5 text-[11px] text-emerald-300/85 pt-1">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          <span>
            {isRtl
              ? "حسابك محفوظ بالكامل — لو غيّرت موبايلك ارجعه برقمك."
              : "Your account & packages stay safe across devices."}
          </span>
        </div>
      </div>

      <footer className="relative pt-4 pb-3 text-center">
        <p className="text-[11px] font-medium tracking-[0.12em] text-[#94A3B8]/80" dir="ltr">
          Developed by Mohannad Hussein
        </p>
      </footer>
    </div>
  );
}
