import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Crown,
  EyeOff,
  ImagePlus,
  Loader2,
  MessageCircle,
  ShieldCheck,
  Trash2,
  Wallet,
  X,
  XCircle,
} from "lucide-react";
import {
  authFetch,
  compressReceiptImage,
  type UserAccount,
} from "../lib/authClient";
import { loadStoredUserProfile } from "./WelcomeGateModal";
import type { UiStrings } from "../lib/i18n";

interface VodafoneCashModalProps {
  open: boolean;
  onClose: () => void;
  strings: UiStrings;
  account?: UserAccount | null;
  onActiveServicesChange?: (active: Record<string, number>) => void;
}

type ServicePlanId =
  | "characters"
  | "app_builder"
  | "website_builder"
  | "game_builder"
  | "social_auto_reply"
  | "songs"
  | "images"
  | "vip_all";

interface PaymentPlanDef {
  id: ServicePlanId;
  titleAr: string;
  titleEn: string;
  descAr: string;
  descEn: string;
  priceEgp: number;
  durationDays: number;
  unlocks: Exclude<ServicePlanId, "vip_all">[];
}

type DurationOptionId = "month_1" | "month_2" | "year_1";

interface DurationOptionDef {
  id: DurationOptionId;
  labelAr: string;
  labelEn: string;
  days: number;
  multiplier: number;
}

const DEFAULT_DURATIONS: DurationOptionDef[] = [
  { id: "month_1", labelAr: "شهر واحد", labelEn: "1 Month", days: 30, multiplier: 1 },
  { id: "month_2", labelAr: "شهرين", labelEn: "2 Months", days: 60, multiplier: 2 },
  { id: "year_1", labelAr: "سنة كاملة", labelEn: "1 Year", days: 365, multiplier: 12 },
];

interface PaymentRequestRecord {
  id: string;
  shortCode?: string;
  ownerHash?: string;
  buyerName?: string;
  buyerPhone?: string;
  planId: ServicePlanId;
  durationId?: DurationOptionId;
  durationDays?: number;
  amountEgp: number;
  senderPhone: string;
  transactionRef: string;
  hasReceipt?: boolean;
  receiptUrl?: string;
  whatsappSent?: boolean;
  note: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  adminNote?: string;
  createdAt: number;
  updatedAt: number;
}

const OWNER_TOKEN_KEY = "stimai_social_owner_token";

function getOrCreateOwnerToken(): string {
  try {
    const existing = localStorage.getItem(OWNER_TOKEN_KEY);
    if (existing && existing.length >= 16) return existing;
    const arr = new Uint8Array(24);
    crypto.getRandomValues(arr);
    const token = Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
    localStorage.setItem(OWNER_TOKEN_KEY, token);
    return token;
  } catch {
    return `fallback_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
  }
}

export function VodafoneCashModal({
  open,
  onClose,
  strings,
  account,
  onActiveServicesChange,
}: VodafoneCashModalProps) {
  const isRtl = strings.dir === "rtl";
  const [ownerToken] = useState<string>(() => getOrCreateOwnerToken());
  const [plans, setPlans] = useState<PaymentPlanDef[]>([]);
  const [durationOptions, setDurationOptions] = useState<DurationOptionDef[]>(DEFAULT_DURATIONS);
  const [selectedDurationId, setSelectedDurationId] = useState<DurationOptionId>("month_1");
  const [isOwnerVip, setIsOwnerVip] = useState(false);
  const [merchantNumberMasked, setMerchantNumberMasked] = useState<string>("•••••••••••");
  const [merchantConfigured, setMerchantConfigured] = useState(false);
  const [whatsappConfigured, setWhatsappConfigured] = useState(false);
  const [activeServices, setActiveServices] = useState<Record<string, number>>({});
  const [requests, setRequests] = useState<PaymentRequestRecord[]>([]);
  const [adminPending, setAdminPending] = useState<PaymentRequestRecord[]>([]);
  const [adminBusyId, setAdminBusyId] = useState<string | null>(null);
  const selectedPlanId: ServicePlanId = "vip_all";

  const [buyerName, setBuyerName] = useState("");
  const [senderPhone, setSenderPhone] = useState("");
  const [transactionRef, setTransactionRef] = useState("");
  const [receiptData, setReceiptData] = useState<{
    mimeType: string;
    data: string;
    previewUrl: string;
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [isLoading, setIsLoading] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const applyPayload = (data: Record<string, unknown>) => {
    if (Array.isArray(data.plans)) setPlans(data.plans as PaymentPlanDef[]);
    if (Array.isArray(data.durationOptions) && data.durationOptions.length > 0) {
      setDurationOptions(data.durationOptions as DurationOptionDef[]);
    }
    setIsOwnerVip(Boolean(data.isOwnerVip));
    setWhatsappConfigured(Boolean(data.whatsappAutoNotifyConfigured));
    setMerchantConfigured(Boolean(data.merchantNumberConfigured));
    if (typeof data.merchantNumberMasked === "string") {
      setMerchantNumberMasked(data.merchantNumberMasked);
    }
    if (data.activeServices && typeof data.activeServices === "object") {
      const nextActive = data.activeServices as Record<string, number>;
      setActiveServices(nextActive);
      onActiveServicesChange?.(nextActive);
    }
    if (Array.isArray(data.requests)) setRequests(data.requests as PaymentRequestRecord[]);
  };

  const fetchAdminPending = () => {
    authFetch("/api/payments/admin-pending")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.requests)) {
          setAdminPending(data.requests as PaymentRequestRecord[]);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (!open) return;
    let active = true;
    const savedProfile = loadStoredUserProfile();
    setBuyerName((prev) => prev || account?.name || savedProfile?.name || "");
    setSenderPhone((prev) => prev || account?.phone || savedProfile?.phone || "");
    setIsLoading(true);
    setErrorMsg("");
    setStatusBanner("");
    authFetch(`/api/payments/status?ownerToken=${encodeURIComponent(ownerToken)}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active || !data) return;
        applyPayload(data);
        if (data.isOwnerVip && account?.isOwnerVip) {
          fetchAdminPending();
        }
      })
      .catch(() => {
        if (active) {
          setErrorMsg(
            isRtl ? "تعذر تحميل بيانات الاشتراكات." : "Could not load subscription plans."
          );
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });

    // Live polling every 4 seconds so WhatsApp approval unlocks everything automatically
    const poll = window.setInterval(() => {
      authFetch(`/api/payments/status?ownerToken=${encodeURIComponent(ownerToken)}`)
        .then((r) => r.json())
        .then((data) => {
          if (active && data) {
            applyPayload(data);
            if (data.isOwnerVip && account?.isOwnerVip) {
              fetchAdminPending();
            }
          }
        })
        .catch(() => {});
    }, 4000);

    return () => {
      active = false;
      window.clearInterval(poll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, ownerToken, isRtl, account?.id, account?.isOwnerVip]);

  if (!open) return null;

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) || plans[0];

  const isPlanActive = (plan: PaymentPlanDef) =>
    plan.unlocks.every((svc) => Boolean(activeServices[svc]));

  const hasPendingForPlan = (planId: ServicePlanId) =>
    requests.some((r) => r.planId === planId && r.status === "pending");

  const handleReceiptPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setErrorMsg("");
    try {
      const compressed = await compressReceiptImage(file);
      setReceiptData(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "تعذر قراءة صورة الإيصال.");
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPlan || isSubmitting) return;
    if (!receiptData && transactionRef.trim().length < 4) {
      setErrorMsg(
        isRtl
          ? "من فضلك ارفع صورة إثبات الدفع أو اكتب رقم العملية من رسالة التحويل."
          : "Please upload your payment receipt screenshot or enter the transfer reference."
      );
      return;
    }
    setIsSubmitting(true);
    setErrorMsg("");
    setStatusBanner("");
    try {
      const res = await authFetch("/api/payments/submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerToken,
          buyerName: buyerName.trim(),
          buyerPhone: senderPhone.trim(),
          planId: selectedPlan.id,
          durationId: selectedDurationId,
          senderPhone: senderPhone.trim(),
          transactionRef: transactionRef.trim(),
          receiptImage: receiptData
            ? { mimeType: receiptData.mimeType, data: receiptData.data }
            : undefined,
          note: "",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || (isRtl ? "تعذر إرسال طلب الدفع." : "Submission failed."));
      }
      applyPayload(data);
      setTransactionRef("");
      setReceiptData(null);
      setStatusBanner(
        data.whatsappSent
          ? isRtl
            ? "تم استلام طلبك وصورة الدفع، والسيستم بعت الطلب تلقائياً لصاحب التطبيق على واتساب! مش محتاج تبعت أي حاجة بنفسك — أول ما يضغط موافق هيتفتحلك العرض تلقائياً هنا."
            : "Receipt received and automatically sent to the owner on WhatsApp! Everything unlocks here as soon as approved."
          : isRtl
          ? "تم حفظ طلبك وصورة الدفع في سجل المراجعة! أول ما صاحب التطبيق يوافق عليه هيتفتحلك العرض تلقائياً هنا بدون تحديث الصفحة."
          : "Your order and receipt are saved for owner approval and will auto-unlock once approved!"
      );
      if (isOwnerVip && account?.isOwnerVip) {
        fetchAdminPending();
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Error");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelRequest = async (requestId: string) => {
    setCancellingId(requestId);
    setErrorMsg("");
    try {
      const res = await authFetch("/api/payments/cancel", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerToken, requestId }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || (isRtl ? "تعذر إلغاء الطلب." : "Could not cancel."));
      }
      applyPayload(data);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Error");
    } finally {
      setCancellingId(null);
    }
  };

  const handleAdminDecision = async (
    targetOwnerHash: string,
    requestId: string,
    decision: "approved" | "rejected"
  ) => {
    setAdminBusyId(requestId);
    setErrorMsg("");
    try {
      const res = await authFetch("/api/payments/admin-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerHash: targetOwnerHash,
          requestId,
          decision,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "تعذر تحديث حالة الطلب.");
      }
      fetchAdminPending();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "خطأ غير متوقع.");
    } finally {
      setAdminBusyId(null);
    }
  };

  const getPlanTitle = (planId: ServicePlanId) => {
    const found = plans.find((p) => p.id === planId);
    if (!found) return planId;
    return isRtl ? found.titleAr : found.titleEn;
  };

  const allUnlocked =
    plans.length > 0 &&
    plans
      .find((p) => p.id === "vip_all")
      ?.unlocks.every((svc) => Boolean(activeServices[svc]));

  const buildReceiptDisplayUrl = (url?: string) => {
    if (!url) return "";
    const sep = url.includes("?") ? "&" : "?";
    return `${url}${sep}ownerToken=${encodeURIComponent(ownerToken)}`;
  };

  return (
    <div
      dir={strings.dir}
      className="fixed inset-0 z-50 flex flex-col bg-[#030408]/98 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={isRtl ? "الدفع عبر اتصالات كاش" : "Etisalat Cash Subscriptions"}
    >
      <header className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-emerald-500/30 bg-[#071110]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500 via-teal-500 to-[#6366F1] text-white flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-[#F1F5F9] truncate">
              {isRtl ? "اتصالات كاش / الباقة الكاملة 40 ج.م" : "Etisalat Cash / Full Bundle 40 EGP"}
            </h2>
            <p className="text-[11px] text-[#94A3B8] truncate">
              {isRtl
                ? "تحويل من أي محافظة وأي محفظة — والسيستم يبعت على واتساب تلقائياً"
                : "Transfer from any governorate & wallet — auto-sent to WhatsApp"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#94A3B8] hover:text-[#38BDF8] hover:bg-white/5"
          aria-label={strings.close}
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
        <div className="max-w-3xl mx-auto space-y-5">
          {isLoading ? (
            <div className="py-12 flex items-center justify-center gap-2 text-sm text-[#6366F1]">
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>{isRtl ? "جاري تحميل الباقات..." : "Loading plans..."}</span>
            </div>
          ) : (
            <>
              {allUnlocked && (
                <div className="rounded-2xl bg-emerald-500/15 border border-emerald-400/50 p-4 flex items-center gap-3 text-emerald-100">
                  <CheckCircle2 className="w-6 h-6 text-emerald-400 shrink-0" />
                  <div className="text-xs sm:text-sm font-bold leading-relaxed">
                    {isRtl
                      ? "تم تفعيل اشتراكك الكامل! الشخصيات وكل الخدمات مفتوحة لك الآن تلقائياً."
                      : "Your complete VIP subscription is active — all features are unlocked!"}
                  </div>
                </div>
              )}

              {/* Automatic WhatsApp Approval Info */}
              <div className="rounded-2xl bg-[#101815] border border-emerald-400/35 px-4 py-3 flex items-start gap-2.5 text-xs text-emerald-100/95">
                <MessageCircle className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">
                  {isRtl
                    ? "مش محتاج تبعت أي حاجة على واتساب بنفسك! اكتب اسمك ورقمك وارفع صورة الدفع، والسيستم نفسه هيبعت الطلب لصاحب التطبيق على واتساب بأزرار موافقة — وأول ما يضغط موافق هيتفتحلك العرض لوحده."
                    : "You don't send anything on WhatsApp yourself! Upload your receipt and our system automatically messages the owner with Approve/Reject buttons."}
                </span>
              </div>

              {/* Hidden Merchant Etisalat Cash Number Card */}
              <div className="rounded-2xl bg-gradient-to-br from-[#071D17] via-[#0B1520] to-[#0B1022] border border-emerald-500/40 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-xs font-bold text-emerald-200 inline-flex items-center gap-1.5">
                    <EyeOff className="w-3.5 h-3.5 text-emerald-300" />
                    <span>
                      {isRtl
                        ? "رقم اتصالات كاش e& money (مخفي بالكامل)"
                        : "Etisalat Cash Number (Completely Hidden)"}
                    </span>
                  </div>
                </div>
                {merchantConfigured ? (
                  <div className="space-y-2">
                    <div
                      dir="ltr"
                      className="rounded-xl bg-black/50 border border-emerald-500/30 px-4 py-3 text-lg font-bold tracking-[0.25em] text-[#F1F5F9] tabular-nums text-center select-none"
                    >
                      {merchantNumberMasked}
                    </div>
                    <p className="text-[11px] text-emerald-200/85 text-center leading-relaxed">
                      {isRtl
                        ? "تقدر تحوّل بسهولة من أي محافظة في مصر ومن أي محفظة (اتصالات كاش · فودافون كاش · أورانج كاش · WE Pay)."
                        : "Accepts instant transfers from any Egyptian governorate & wallet (Etisalat Cash · Vodafone Cash · Orange Cash · WE Pay)."}
                    </p>
                  </div>
                ) : (
                  <div className="rounded-xl bg-black/40 border border-indigo-400/35 p-3 text-xs text-sky-200 leading-relaxed">
                    {isRtl ? "رقم التحويل غير مفعّل حالياً." : "Transfer number not configured yet."}
                  </div>
                )}
              </div>

              {/* Owner VIP Free Access Banner */}
              {isOwnerVip && (
                <div className="rounded-2xl bg-gradient-to-r from-emerald-500/20 via-cyan-500/15 to-indigo-500/20 border border-emerald-400/45 p-4 flex items-center gap-3">
                  <ShieldCheck className="w-6 h-6 text-emerald-300 shrink-0" />
                  <div className="text-xs sm:text-sm font-bold text-emerald-100 leading-relaxed">
                    {isRtl
                      ? "حساب المالك مفعّل مجاناً — كل الشخصيات وكل المميزات مفتوحة لك بالكامل."
                      : "Owner account active — all characters and features are unlocked for free."}
                  </div>
                </div>
              )}

              {/* Duration Selector */}
              <div className="rounded-2xl bg-[#0E1326] border border-[#6366F1]/30 p-3.5 space-y-2.5">
                <div className="text-xs font-bold text-[#A5B4FC]">
                  {isRtl ? "اختر مدة الاشتراك:" : "Choose subscription duration:"}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {durationOptions.map((dur) => {
                    const activeDur = selectedDurationId === dur.id;
                    return (
                      <button
                        key={dur.id}
                        type="button"
                        onClick={() => setSelectedDurationId(dur.id)}
                        className={`min-h-[44px] px-2.5 rounded-xl border text-xs font-bold transition-all flex flex-col items-center justify-center ${
                          activeDur
                            ? "luxury-gold-btn text-white border-transparent"
                            : "bg-black/35 text-[#CBD5E1] border-white/12 hover:border-[#6366F1]/60"
                        }`}
                      >
                        <span>{isRtl ? dur.labelAr : dur.labelEn}</span>
                        <span
                          className={`text-[10px] font-medium ${
                            activeDur ? "text-white/85" : "text-[#94A3B8]"
                          }`}
                        >
                          {isRtl ? `${dur.days} يوم` : `${dur.days} days`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Single Unified 40 EGP Plan Card */}
              {selectedPlan && (
                <div className="rounded-2xl bg-gradient-to-r from-[#0F142B] via-[#1C1214] to-[#0F142B] border border-[#38BDF8]/70 p-4 shadow-lg shadow-[#6366F1]/15 space-y-2.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl luxury-gold-btn text-white flex items-center justify-center shrink-0">
                        <Crown className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#F1F5F9]">
                          {isRtl ? selectedPlan.titleAr : selectedPlan.titleEn}
                        </div>
                        <div className="text-[11px] text-[#94A3B8] leading-snug">
                          {isRtl ? selectedPlan.descAr : selectedPlan.descEn}
                        </div>
                      </div>
                    </div>
                    <div className="text-end shrink-0">
                      <div className="text-lg font-extrabold text-white tabular-nums">
                        {selectedPlan.priceEgp *
                          (durationOptions.find((d) => d.id === selectedDurationId)?.multiplier || 1)}{" "}
                        {isRtl ? "ج.م" : "EGP"}
                      </div>
                      <div className="text-[10px] text-[#94A3B8]">
                        /{" "}
                        {isRtl
                          ? durationOptions.find((d) => d.id === selectedDurationId)?.labelAr || "شهر"
                          : durationOptions.find((d) => d.id === selectedDurationId)?.labelEn || "month"}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between pt-1.5 border-t border-white/10 text-[11px]">
                    {isPlanActive(selectedPlan) ? (
                      <span className="inline-flex items-center gap-1 text-emerald-300 font-bold">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {isRtl ? "مفعّل تلقائياً" : "Active"}
                      </span>
                    ) : hasPendingForPlan(selectedPlan.id) ? (
                      <span className="inline-flex items-center gap-1 text-cyan-300 font-bold">
                        <Clock className="w-3.5 h-3.5" />
                        {isRtl ? "بانتظار موافقة المالك على واتساب" : "Waiting for approval"}
                      </span>
                    ) : (
                      <span className="text-[#94A3B8]">
                        {isRtl
                          ? "يفتح جميع المميزات الـ 7 تلقائياً بعد موافقة المالك"
                          : "Unlocks all 7 features automatically upon approval"}
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Transfer Form with Screenshot Upload */}
              {selectedPlan && (
                <form
                  onSubmit={handleSubmit}
                  className="rounded-2xl bg-[#0E1326] border border-[#6366F1]/35 p-4 space-y-3.5"
                >
                  <div className="pb-2 border-b border-white/10">
                    <div className="text-xs font-bold text-[#F1F5F9]">
                      {isRtl ? "تأكيد تحويل اتصالات كاش:" : "Submit Payment Proof:"}{" "}
                      {isRtl ? selectedPlan.titleAr : selectedPlan.titleEn}
                    </div>
                    <div className="text-[11px] text-[#9CA3AF]">
                      {(() => {
                        const dur =
                          durationOptions.find((d) => d.id === selectedDurationId) ||
                          durationOptions[0];
                        const total = selectedPlan.priceEgp * (dur?.multiplier || 1);
                        return isRtl
                          ? `المبلغ المطلوب: ${total} جنيه مصري (${dur?.labelAr || "شهر"})`
                          : `Amount due: ${total} EGP (${dur?.labelEn || "1 Month"})`;
                      })()}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="space-y-1.5">
                      <span className="text-xs font-semibold text-[#CBD5E1]">
                        {isRtl ? "اسمك الكامل" : "Your Full Name"}
                      </span>
                      <input
                        type="text"
                        required
                        value={buyerName}
                        onChange={(e) => setBuyerName(e.target.value)}
                        placeholder={isRtl ? "اكتب اسمك" : "Enter your name"}
                        className="w-full min-h-[42px] rounded-xl bg-black/40 border border-white/15 focus:border-emerald-400 px-3 text-sm text-white focus:outline-none"
                      />
                    </label>

                    <label className="space-y-1.5">
                      <span className="text-xs font-semibold text-[#CBD5E1]">
                        {isRtl
                          ? "رقم الموبايل / المحفظة (11 رقم)"
                          : "Mobile / Wallet Phone (11 digits)"}
                      </span>
                      <input
                        type="tel"
                        dir="ltr"
                        required
                        value={senderPhone}
                        onChange={(e) => setSenderPhone(e.target.value)}
                        placeholder="01xxxxxxxxx"
                        className="w-full min-h-[42px] rounded-xl bg-black/40 border border-white/15 focus:border-emerald-400 px-3 text-sm text-white focus:outline-none tabular-nums"
                      />
                    </label>
                  </div>

                  {/* Receipt Screenshot Upload */}
                  <div className="space-y-1.5">
                    <span className="text-xs font-semibold text-[#CBD5E1] block">
                      {isRtl ? "صورة إثبات الدفع (اسكرين شوت التحويل)" : "Payment Receipt Screenshot"}
                    </span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      className="hidden"
                      onChange={handleReceiptPick}
                    />
                    {receiptData ? (
                      <div className="relative rounded-xl border border-emerald-400/40 bg-black/40 p-2 flex items-center gap-3">
                        <img
                          src={receiptData.previewUrl}
                          alt="صورة الدفع"
                          className="w-20 h-20 rounded-lg object-cover border border-white/10 shrink-0"
                        />
                        <div className="flex-1 min-w-0 text-xs text-emerald-200 font-semibold">
                          {isRtl ? "تم إرفاق صورة إثبات الدفع بنجاح" : "Receipt image attached"}
                        </div>
                        <button
                          type="button"
                          onClick={() => setReceiptData(null)}
                          className="min-h-[36px] min-w-[36px] rounded-lg bg-red-500/15 hover:bg-red-500/25 text-red-200 flex items-center justify-center shrink-0"
                          aria-label={isRtl ? "حذف الصورة" : "Remove image"}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full min-h-[76px] rounded-xl border border-dashed border-emerald-400/45 bg-emerald-500/5 hover:bg-emerald-500/10 text-emerald-200 text-xs font-bold flex flex-col items-center justify-center gap-1.5 transition-colors"
                      >
                        <ImagePlus className="w-5 h-5 text-emerald-400" />
                        <span>
                          {isRtl ? "اضغط هنا لرفع صورة إيصال الدفع" : "Tap to upload receipt screenshot"}
                        </span>
                      </button>
                    )}
                  </div>

                  <label className="space-y-1.5 block">
                    <span className="text-xs font-semibold text-[#CBD5E1]">
                      {isRtl
                        ? "رقم العملية / الإيصال (اختياري لو رفعت الصورة)"
                        : "Transfer Reference ID (optional if screenshot uploaded)"}
                    </span>
                    <input
                      type="text"
                      dir="ltr"
                      value={transactionRef}
                      onChange={(e) => setTransactionRef(e.target.value)}
                      placeholder="e.g. 928374651"
                      className="w-full min-h-[42px] rounded-xl bg-black/40 border border-white/15 focus:border-emerald-400 px-3 text-sm text-white focus:outline-none tabular-nums"
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full min-h-[46px] rounded-xl bg-gradient-to-r from-emerald-600 via-teal-500 to-[#6366F1] text-white text-sm font-bold inline-flex items-center justify-center gap-2 hover:brightness-110 disabled:opacity-45"
                  >
                    {isSubmitting ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Wallet className="w-4 h-4" />
                    )}
                    <span>
                      {(() => {
                        const dur =
                          durationOptions.find((d) => d.id === selectedDurationId) ||
                          durationOptions[0];
                        const total = selectedPlan.priceEgp * (dur?.multiplier || 1);
                        return isRtl
                          ? `إرسال تلقائي للموافقة (${total} ج.م · ${dur?.labelAr || "شهر"})`
                          : `Auto-Send for Approval (${total} EGP · ${dur?.labelEn || "1 Month"})`;
                      })()}
                    </span>
                  </button>
                </form>
              )}

              {statusBanner && (
                <div className="p-3 rounded-xl bg-emerald-500/15 border border-emerald-400/35 text-xs font-semibold text-emerald-200 leading-relaxed">
                  {statusBanner}
                </div>
              )}
              {errorMsg && (
                <div className="p-3 rounded-xl bg-red-500/12 border border-red-400/35 text-xs text-red-200 leading-relaxed">
                  {errorMsg}
                </div>
              )}

              {/* Owner-Only Live Review Panel inside the app */}
              {isOwnerVip && account?.isOwnerVip && (
                <div className="rounded-2xl bg-[#0D1322] border border-cyan-400/35 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-xs font-bold text-cyan-200">
                      {isRtl
                        ? "لوحة مراجعة طلبات المشترين (خاصة بالمالك)"
                        : "Owner Payment Review Queue"}
                    </div>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                        whatsappConfigured
                          ? "bg-emerald-500/20 text-emerald-200"
                          : "bg-indigo-500/20 text-sky-200"
                      }`}
                    >
                      {whatsappConfigured
                        ? isRtl ? "واتساب التلقائي مفعّل" : "WhatsApp Auto Active"
                        : isRtl ? "بانتظار مفاتيح واتساب" : "Set WhatsApp Keys"}
                    </span>
                  </div>
                  {adminPending.length === 0 ? (
                    <p className="text-xs text-[#94A3B8]">
                      {isRtl ? "لا توجد طلبات دفع من المشترين حالياً." : "No buyer orders yet."}
                    </p>
                  ) : (
                    <div className="space-y-2.5 max-h-80 overflow-y-auto">
                      {adminPending.map((item) => (
                        <div
                          key={item.id}
                          className="p-3 rounded-xl bg-black/45 border border-white/10 space-y-2 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap">
                            <span className="font-bold text-white">
                              {item.buyerName || "مشتري"} · {item.amountEgp} ج.م (#{item.shortCode || item.id.slice(-6).toUpperCase()})
                            </span>
                            <span className="text-[10px] text-[#94A3B8] tabular-nums">
                              {item.senderPhone}
                            </span>
                          </div>
                          {item.hasReceipt && item.receiptUrl && (
                            <a
                              href={buildReceiptDisplayUrl(item.receiptUrl)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="block"
                            >
                              <img
                                src={buildReceiptDisplayUrl(item.receiptUrl)}
                                alt="إيصال"
                                className="w-full max-h-48 object-contain rounded-lg border border-white/15 bg-black"
                              />
                            </a>
                          )}
                          {item.status === "pending" && item.ownerHash ? (
                            <div className="flex gap-2">
                              <button
                                type="button"
                                disabled={adminBusyId === item.id}
                                onClick={() => handleAdminDecision(item.ownerHash!, item.id, "approved")}
                                className="flex-1 min-h-[36px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs disabled:opacity-50"
                              >
                                {isRtl ? "موافق وتفعيل ✅" : "Approve"}
                              </button>
                              <button
                                type="button"
                                disabled={adminBusyId === item.id}
                                onClick={() => handleAdminDecision(item.ownerHash!, item.id, "rejected")}
                                className="flex-1 min-h-[36px] rounded-lg bg-red-600/80 hover:bg-red-500 text-white font-bold text-xs disabled:opacity-50"
                              >
                                {isRtl ? "رفض ❌" : "Reject"}
                              </button>
                            </div>
                          ) : (
                            <div className="text-[11px] font-bold text-[#94A3B8]">
                              {item.status === "approved"
                                ? isRtl ? "تمت الموافقة والتفعيل ✅" : "Approved"
                                : item.status === "rejected"
                                ? isRtl ? "مرفوض ❌" : "Rejected"
                                : isRtl ? "ملغى" : "Cancelled"}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* User Payment History */}
              <div className="rounded-2xl bg-[#0E1326] border border-white/12 p-4 space-y-3">
                <div className="text-xs font-bold text-[#F3F4F6]">
                  {isRtl ? "سجل طلبات التحويل الخاصة بك" : "Your Payment Requests"}
                </div>
                {requests.length === 0 ? (
                  <p className="text-xs text-[#8E96A5] text-center py-4">
                    {isRtl
                      ? "لا توجد طلبات دفع حتى الآن."
                      : "No payment requests submitted yet."}
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {requests.map((req) => (
                      <div
                        key={req.id}
                        className="p-3 rounded-xl bg-black/35 border border-white/10 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="text-xs font-bold text-[#F1F5F9]">
                            {getPlanTitle(req.planId)} ·{" "}
                            <span className="text-cyan-300">
                              {req.durationDays === 365
                                ? isRtl ? "سنة" : "1 Year"
                                : req.durationDays === 60
                                ? isRtl ? "شهرين" : "2 Months"
                                : isRtl ? "شهر" : "1 Month"}
                            </span>{" "}
                            ·{" "}
                            <span className="tabular-nums">
                              {req.amountEgp} {isRtl ? "ج.م" : "EGP"}
                            </span>
                          </div>
                          {req.status === "approved" && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 text-[10px] font-bold">
                              <CheckCircle2 className="w-3 h-3" />
                              {isRtl ? "مقبول ومفعّل" : "Approved"}
                            </span>
                          )}
                          {req.status === "pending" && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-indigo-500/20 text-sky-200 text-[10px] font-bold">
                              <Clock className="w-3 h-3" />
                              {isRtl ? "قيد الموافقة" : "Pending"}
                            </span>
                          )}
                          {req.status === "rejected" && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/20 text-red-200 text-[10px] font-bold">
                              <XCircle className="w-3 h-3" />
                              {isRtl ? "مرفوض" : "Rejected"}
                            </span>
                          )}
                          {req.status === "cancelled" && (
                            <span className="px-2 py-0.5 rounded-full bg-white/10 text-[#9CA3AF] text-[10px] font-bold">
                              {isRtl ? "ملغى" : "Cancelled"}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[#9CA3AF] flex flex-wrap gap-x-3 gap-y-0.5 tabular-nums">
                          <span>
                            {isRtl ? "من رقم:" : "From:"} {req.senderPhone}
                          </span>
                          <span>
                            {isRtl ? "رقم العملية:" : "Ref:"} {req.transactionRef}
                          </span>
                          {req.whatsappSent && (
                            <span className="text-emerald-300">
                              {isRtl ? "أُرسل تلقائياً على واتساب المالك ✓" : "Sent via WhatsApp ✓"}
                            </span>
                          )}
                          <span>
                            {new Date(req.createdAt).toLocaleString(
                              isRtl ? "ar-EG" : "en-US",
                              { dateStyle: "short", timeStyle: "short" }
                            )}
                          </span>
                        </div>
                        {req.hasReceipt && req.receiptUrl && (
                          <img
                            src={buildReceiptDisplayUrl(req.receiptUrl)}
                            alt="إيصال الدفع"
                            className="w-24 h-24 rounded-lg object-cover border border-white/15 mt-1"
                          />
                        )}
                        {req.adminNote && (
                          <div className="text-[11px] text-sky-200/90">
                            {isRtl ? "ملاحظة المراجعة:" : "Note:"} {req.adminNote}
                          </div>
                        )}
                        {req.status === "pending" && (
                          <button
                            type="button"
                            disabled={cancellingId === req.id}
                            onClick={() => handleCancelRequest(req.id)}
                            className="mt-1 min-h-[32px] px-3 rounded-lg border border-red-400/35 bg-red-500/10 text-red-200 text-[11px] font-semibold inline-flex items-center gap-1.5 hover:bg-red-500/20"
                          >
                            {cancellingId === req.id && (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            )}
                            <span>{isRtl ? "إلغاء الطلب" : "Cancel Request"}</span>
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
