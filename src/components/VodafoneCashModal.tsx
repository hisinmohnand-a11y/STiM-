import { useEffect, useRef, useState } from "react";
import {
  Bell,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Crown,
  ImagePlus,
  Loader2,
  Mail,
  ReceiptText,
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
import {
  clearGmailAccessToken,
  getGmailAccessToken,
  initGmailAuth,
  logoutGmail,
  sendPaymentAlertViaGmail,
  signInWithGoogleForGmail,
} from "../lib/gmailClient";
import { loadStoredUserProfile } from "./WelcomeGateModal";
import { OwnerCodeExportCard } from "./OwnerCodeExportCard";
import type { UiStrings } from "../lib/i18n";

interface VodafoneCashModalProps {
  open: boolean;
  onClose: () => void;
  strings: UiStrings;
  account?: UserAccount | null;
  onActiveServicesChange?: (active: Record<string, number>) => void;
  onOpenAccount?: () => void;
  ownerCodeExportAvailable?: boolean;
  onOwnerCodeHidden?: () => void;
}

type ServicePlanId =
  | "characters"
  | "app_builder"
  | "website_builder"
  | "game_builder"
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

type DurationOptionId = "month_1";

interface DurationOptionDef {
  id: DurationOptionId;
  labelAr: string;
  labelEn: string;
  days: number;
  multiplier: number;
}

const DEFAULT_DURATIONS: DurationOptionDef[] = [
  { id: "month_1", labelAr: "شهر واحد", labelEn: "1 Month", days: 30, multiplier: 1 },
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
  emailSent?: boolean;
  gmailSent?: boolean;
  note: string;
  status: "pending" | "approved" | "rejected" | "cancelled";
  adminNote?: string;
  invoiceText?: string;
  mailtoInvoiceUrl?: string;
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
  onOpenAccount,
  ownerCodeExportAvailable = false,
  onOwnerCodeHidden,
}: VodafoneCashModalProps) {
  const isRtl = strings.dir === "rtl";
  const [ownerToken] = useState<string>(() => getOrCreateOwnerToken());
  const [plans, setPlans] = useState<PaymentPlanDef[]>([]);
  const [durationOptions, setDurationOptions] = useState<DurationOptionDef[]>(DEFAULT_DURATIONS);
  const [selectedDurationId, setSelectedDurationId] = useState<DurationOptionId>("month_1");
  const [isOwnerVip, setIsOwnerVip] = useState(false);
  const [merchantNumber, setMerchantNumber] = useState<string>("");
  const [merchantNumberMasked, setMerchantNumberMasked] = useState<string>("•••••••••••");
  const [merchantConfigured, setMerchantConfigured] = useState(false);
  const [autoEmailConfigured, setAutoEmailConfigured] = useState(false);
  const [copiedMerchant, setCopiedMerchant] = useState(false);
  const [copiedInvoice, setCopiedInvoice] = useState(false);
  const [lastInvoice, setLastInvoice] = useState<{
    invoiceText: string;
    mailtoInvoiceUrl: string;
    emailSent?: boolean;
    emailError?: string | null;
    request?: PaymentRequestRecord;
  } | null>(null);
  const [activeServices, setActiveServices] = useState<Record<string, number>>({});
  const [requests, setRequests] = useState<PaymentRequestRecord[]>([]);
  const [adminPending, setAdminPending] = useState<PaymentRequestRecord[]>([]);
  const [adminBusyId, setAdminBusyId] = useState<string | null>(null);
  const [testingEmail, setTestingEmail] = useState(false);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | "unsupported">(() =>
    typeof Notification !== "undefined" ? Notification.permission : "unsupported"
  );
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

  const copyTextSafe = async (text: string): Promise<boolean> => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch {
      // Fallback below
    }
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  };

  const handleCopyMerchant = async () => {
    const target = merchantNumber || "";
    if (!target) return;
    if (await copyTextSafe(target)) {
      setCopiedMerchant(true);
      window.setTimeout(() => setCopiedMerchant(false), 2000);
    }
  };

  const handleCopyInvoice = async () => {
    if (!lastInvoice?.invoiceText) return;
    if (await copyTextSafe(lastInvoice.invoiceText)) {
      setCopiedInvoice(true);
      window.setTimeout(() => setCopiedInvoice(false), 2000);
    }
  };

  // Gmail OAuth notification state (token kept strictly in memory via gmailClient.ts)
  const [gmailEmail, setGmailEmail] = useState<string | null>(null);
  const [gmailTokenReady, setGmailTokenReady] = useState<boolean>(() =>
    Boolean(getGmailAccessToken())
  );
  const [isConnectingGmail, setIsConnectingGmail] = useState(false);
  const [pendingGmailRequest, setPendingGmailRequest] =
    useState<PaymentRequestRecord | null>(null);
  const [isSendingGmail, setIsSendingGmail] = useState(false);

  useEffect(() => {
    const unsubscribe = initGmailAuth(
      (user) => {
        setGmailEmail(user.email || null);
        setGmailTokenReady(true);
      },
      () => {
        setGmailEmail(null);
        setGmailTokenReady(false);
      }
    );
    return unsubscribe;
  }, []);

  const handleConnectGmail = async (autoOpenRequest?: PaymentRequestRecord) => {
    setIsConnectingGmail(true);
    setErrorMsg("");
    try {
      const res = await signInWithGoogleForGmail();
      if (res) {
        setGmailEmail(res.user.email || null);
        setGmailTokenReady(true);
        if (autoOpenRequest) {
          setPendingGmailRequest(autoOpenRequest);
        } else {
          setStatusBanner(
            isRtl
              ? "تم ربط حساب Google بنجاح! اضغط الآن على «إرسال على Gmail المالك» لإرسال الرسالة."
              : "Connected to Google! Tap Send via Gmail to dispatch your alert."
          );
        }
      }
    } catch (err: unknown) {
      const code =
        err && typeof err === "object" && "code" in err
          ? String((err as { code?: unknown }).code || "")
          : "";
      if (code === "auth/popup-blocked") {
        setErrorMsg(
          isRtl
            ? "المتصفح على الموبايل حظر نافذة Google. افتح التطبيق في تبويب جديد أو اسمح بالنوافذ المنبثقة — أو اضغط «فتح تطبيق البريد (Mail)»."
            : "Pop-up blocked by mobile browser. Allow pop-ups or use Open Mail App."
        );
      } else if (code === "auth/unauthorized-domain") {
        setErrorMsg(
          isRtl
            ? "النطاق الحالي يحتاج فتح التطبيق من رابط النشر أو استخدام زر «فتح تطبيق البريد (Mail)»."
            : "Domain not yet authorized for Google popup. Try the Open Mail App button."
        );
      } else {
        setErrorMsg(
          isRtl
            ? "تم إلغاء تسجيل الدخول بحساب Google أو حظره. اسمح بالنوافذ المنبثقة وحاول مجدداً، أو اضغط «فتح تطبيق البريد (Mail)»."
            : "Google sign-in was cancelled or blocked. Please allow pop-ups and try again."
        );
      }
    } finally {
      setIsConnectingGmail(false);
    }
  };

  const handleDisconnectGmail = async () => {
    await logoutGmail().catch(() => {});
    setGmailEmail(null);
    setGmailTokenReady(false);
  };

  const handleConfirmSendGmail = async () => {
    if (!pendingGmailRequest || isSendingGmail) return;
    let tok = getGmailAccessToken();
    if (!tok) {
      setErrorMsg(
        isRtl
          ? "يرجى ربط حساب Google أولاً ثم تأكيد الإرسال على Gmail."
          : "Please sign in with Google first before sending via Gmail."
      );
      setPendingGmailRequest(null);
      return;
    }
    setIsSendingGmail(true);
    setErrorMsg("");
    setStatusBanner("");
    try {
      const res = await sendPaymentAlertViaGmail(tok, pendingGmailRequest.id, ownerToken);
      if (res.status === 401) {
        clearGmailAccessToken();
        setGmailTokenReady(false);
        setErrorMsg(
          res.error ||
            (isRtl
              ? "انتهت جلسة Gmail — أعد تسجيل الدخول بحساب Google وأرسل مرة أخرى."
              : "Gmail session expired. Please sign in with Google again.")
        );
        setPendingGmailRequest(null);
        return;
      }
      if (!res.ok) {
        setErrorMsg(
          res.error ||
            (isRtl ? "تعذر إرسال الرسالة على Gmail." : "Could not send email via Gmail.")
        );
        setPendingGmailRequest(null);
        return;
      }
      setRequests((prev) =>
        prev.map((r) =>
          r.id === pendingGmailRequest.id ? { ...r, gmailSent: true } : r
        )
      );
      setLastInvoice((prev) =>
        prev && prev.request?.id === pendingGmailRequest.id
          ? { ...prev, request: { ...prev.request, gmailSent: true } }
          : prev
      );
      setStatusBanner(
        res.message ||
          (isRtl
            ? "تم إرسال إشعار الدفع على Gmail المالك بنجاح!"
            : "Payment notification sent to the owner via Gmail!")
      );
      setPendingGmailRequest(null);
    } catch {
      setErrorMsg(
        isRtl ? "تعذر الاتصال بالخادم لإرسال البريد." : "Network error sending email."
      );
      setPendingGmailRequest(null);
    } finally {
      setIsSendingGmail(false);
    }
  };

  const applyPayload = (data: Record<string, unknown>) => {
    if (Array.isArray(data.plans)) setPlans(data.plans as PaymentPlanDef[]);
    if (Array.isArray(data.durationOptions) && data.durationOptions.length > 0) {
      setDurationOptions((data.durationOptions as DurationOptionDef[]).slice(0, 1));
    }
    setIsOwnerVip(Boolean(data.isOwnerVip));
    setAutoEmailConfigured(Boolean(data.autoEmailConfigured));
    setMerchantConfigured(Boolean(data.merchantNumberConfigured));
    if (typeof data.merchantNumber === "string") {
      setMerchantNumber(data.merchantNumber);
    }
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

    // Live polling every 4 seconds so owner approval unlocks everything automatically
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
      if (typeof data.invoiceText === "string" && data.invoiceText.trim()) {
        setLastInvoice({
          invoiceText: data.invoiceText,
          mailtoInvoiceUrl: typeof data.mailtoInvoiceUrl === "string" ? data.mailtoInvoiceUrl : "",
          emailSent: Boolean(data.emailSent),
          emailError: typeof data.emailError === "string" ? data.emailError : null,
          request: data.request as PaymentRequestRecord | undefined,
        });
      }
      setStatusBanner(
        data.emailSent
          ? isRtl
            ? "تم إرسال رسالة الدفع تلقائياً من التطبيق إلى Gmail المالك مع رقم الكاش وصورة الفاتورة! أول ما يوافق، التطبيق هيشتغل عندك فوراً لمدة شهر (30 يوم)."
            : "Payment email sent automatically from the app to the owner's Gmail with your wallet number and receipt! Once approved, features unlock for 30 days."
          : isRtl
          ? "تم تسجيل طلب الدفع وإرساله فوراً لحساب المالك داخل التطبيق! يمكنك أيضاً الضغط على «إرسال عبر Gmail» بالأسفل لتأكيد وصول البريد. أول ما يوافق، التطبيق هيشتغل عندك تلقائياً لمدة شهر (30 يوم)."
          : "Request sent straight to the owner's app account! You can also send via Gmail below. As soon as approved, all features unlock for 30 days."
      );
      if (!data.emailSent && data.request && gmailTokenReady && getGmailAccessToken()) {
        setPendingGmailRequest(data.request as PaymentRequestRecord);
      }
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

  const handleTestEmail = async () => {
    if (testingEmail) return;
    setTestingEmail(true);
    setErrorMsg("");
    setStatusBanner("");
    try {
      const res = await authFetch("/api/payments/test-email", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        autoEmailConfigured?: boolean;
        message?: string;
        error?: string;
      };
      if (typeof data.autoEmailConfigured === "boolean") {
        setAutoEmailConfigured(data.autoEmailConfigured);
      }
      if (!res.ok || !data.ok) {
        setErrorMsg(
          data.error ||
            (isRtl
              ? "تعذر إرسال رسالة الاختبار حالياً."
              : "Could not send test email right now.")
        );
        return;
      }
      setStatusBanner(
        data.message ||
          (isRtl ? "تم إرسال رسالة التجربة إلى Gmail بنجاح!" : "Test email sent!")
      );
    } catch {
      setErrorMsg(
        isRtl ? "تعذر الاتصال بالخادم لاختبار البريد." : "Network error testing email."
      );
    } finally {
      setTestingEmail(false);
    }
  };

  const handleEnableNotifications = async () => {
    if (typeof Notification === "undefined") {
      setNotifPerm("unsupported");
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      setNotifPerm(perm);
      if (perm === "granted") {
        setStatusBanner(
          isRtl
            ? "تم تفعيل إشعارات الجهاز الفورية! أول ما أي مشتري يبعت طلب دفع هيظهرلك إشعار فوراً."
            : "Instant browser notifications enabled!"
        );
        try {
          new Notification("STiMAi", {
            body: isRtl
              ? "إشعارات طلبات الدفع مفعّلة بنجاح!"
              : "Payment notifications are now active!",
          });
        } catch {
          // Ignore on restricted browsers
        }
      }
    } catch {
      // Ignore permission request error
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
                ? "حوّل من أي محفظة — التطبيق يرسل طلب الموافقة وصورة الفاتورة مباشرة على Gmail المالك"
                : "Transfer from any wallet — app sends approval & receipt straight to the owner's Gmail"}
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

              {/* Automatic Approval & Gmail Backup Info */}
              <div className="rounded-2xl bg-[#101815] border border-emerald-400/35 px-4 py-3 flex items-start gap-2.5 text-xs text-emerald-100/95">
                <Mail className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span className="leading-relaxed">
                  {isRtl
                    ? "المجاني فقط: الدردشة الكتابية العادية + الدائرة الصوتية. باقي المميزات (مع PDF) مدفوعة — حوّل على رقم اتصالات كاش الظاهر بالأسفل، اكتب رقم الكاش الخاص بك، وارفع صورة الفاتورة. أول ما تضغط إرسال بتوصل رسالة فورية على Gmail المالك وداخل حسابه، ولو وافق الكل يشتغل عندك فوراً لمدة شهر (30 يوم)."
                    : "Free: text chat and live voice circle. All other features (including PDF) are paid. Transfer to the Etisalat Cash number below, enter your wallet number, and upload your receipt photo for instant Gmail and owner review."}
                </span>
              </div>

              {/* Gmail Alert Connection Card (Official Google Sign-In Button) */}
              <div className="rounded-2xl bg-[#0C1324] border border-sky-400/35 p-4 space-y-3">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Mail className="w-5 h-5 text-sky-300 shrink-0 mt-0.5" />
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-xs sm:text-sm font-bold text-sky-100">
                        {isRtl
                          ? "إرسال تأكيد الدفع عبر Gmail"
                          : "Send Payment Confirmation via Gmail"}
                      </div>
                      <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                        {gmailTokenReady
                          ? isRtl
                            ? `متصل بحساب ${gmailEmail || "Google"} — سيتم سؤالك للتأكيد قبل إرسال أي رسالة.`
                            : `Connected as ${gmailEmail || "Google"} — you will confirm before sending any email.`
                          : isRtl
                          ? "اربط حساب Google كخيار إضافي لإرسال بيانات طلب الدفع مباشرة إلى Gmail المالك."
                          : "Connect Google as an option to send payment alerts directly to the owner's Gmail."}
                      </p>
                    </div>
                  </div>
                  {gmailTokenReady ? (
                    <button
                      type="button"
                      onClick={handleDisconnectGmail}
                      className="min-h-[36px] px-3 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-[#CBD5E1] shrink-0"
                    >
                      {isRtl ? "فصل Google" : "Sign out"}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isConnectingGmail}
                      onClick={() => void handleConnectGmail()}
                      className="inline-flex items-center gap-2.5 min-h-[40px] px-4 rounded-lg bg-white hover:bg-gray-100 text-[#1F1F1F] text-xs font-semibold border border-[#747775]/40 shadow-sm transition-colors disabled:opacity-60 shrink-0"
                    >
                      {isConnectingGmail ? (
                        <Loader2 className="w-4 h-4 animate-spin text-[#4285F4]" />
                      ) : (
                        <svg
                          version="1.1"
                          xmlns="http://www.w3.org/2000/svg"
                          viewBox="0 0 48 48"
                          className="w-4 h-4 shrink-0"
                          aria-hidden="true"
                        >
                          <path
                            fill="#EA4335"
                            d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                          />
                          <path
                            fill="#4285F4"
                            d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                          />
                          <path
                            fill="#FBBC05"
                            d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                          />
                          <path
                            fill="#34A853"
                            d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                          />
                        </svg>
                      )}
                      <span>Sign in with Google</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Etisalat Cash Transfer Number Card */}
              <div className="rounded-2xl bg-gradient-to-br from-[#071D17] via-[#0B1520] to-[#0B1022] border border-emerald-500/45 p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="text-xs font-bold text-emerald-200 inline-flex items-center gap-1.5">
                    <Wallet className="w-3.5 h-3.5 text-emerald-300" />
                    <span>
                      {isRtl
                        ? "رقم اتصالات كاش للتحويل (اضغط للنسخ)"
                        : "Etisalat Cash Number (Tap to copy)"}
                    </span>
                  </div>
                  {merchantConfigured && merchantNumber && (
                    <button
                      type="button"
                      onClick={handleCopyMerchant}
                      className="min-h-[32px] px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-emerald-100 text-[11px] font-bold inline-flex items-center gap-1.5 transition-colors"
                    >
                      {copiedMerchant ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-300" />
                          <span>{isRtl ? "تم النسخ" : "Copied"}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>{isRtl ? "نسخ الرقم" : "Copy Number"}</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
                {merchantConfigured ? (
                  <div className="space-y-2">
                    <div
                      dir="ltr"
                      className="rounded-xl bg-black/55 border border-emerald-400/40 px-4 py-3 text-xl sm:text-2xl font-extrabold tracking-[0.18em] text-emerald-100 tabular-nums text-center select-all"
                    >
                      {merchantNumber || merchantNumberMasked}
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

              {/* Fixed 1-Month (30 Days) Subscription Rule */}
              <div className="rounded-2xl bg-[#0E1326] border border-[#6366F1]/35 p-3.5 flex items-center justify-between gap-3">
                <div className="space-y-0.5">
                  <div className="text-xs font-bold text-[#A5B4FC]">
                    {isRtl ? "مدة الاشتراك: شهر واحد فقط (30 يوم)" : "Duration: 1 Month (30 Days)"}
                  </div>
                  <div className="text-[11px] text-[#94A3B8]">
                    {isRtl
                      ? "بعد موافقة المالك يشتغل كل التطبيق لمدة شهر واحد، وبعدها يقفل تلقائياً."
                      : "After owner approval, all features work for 30 days then auto-lock."}
                  </div>
                </div>
                <div className="px-3 py-1.5 rounded-xl luxury-gold-btn text-white text-xs font-bold shrink-0">
                  {isRtl ? "30 يوم" : "30 Days"}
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
                        {isRtl ? "بانتظار موافقة المالك" : "Waiting for owner approval"}
                      </span>
                    ) : (
                      <span className="text-[#94A3B8]">
                        {isRtl
                          ? "يفتح كل المميزات المدفوعة (مع PDF) لمدة شهر واحد بعد موافقة المالك"
                          : "Unlocks all paid features (including PDF) for 30 days upon approval"}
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

              {/* Post-Submit Instant Invoice Card */}
              {lastInvoice && (
                <div className="rounded-2xl bg-gradient-to-br from-[#0A1624] via-[#0B1120] to-[#0C1D1A] border border-emerald-400/50 p-4 space-y-3 shadow-lg">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-xs sm:text-sm font-extrabold text-emerald-200 inline-flex items-center gap-2">
                      <ReceiptText className="w-4 h-4 text-emerald-300 shrink-0" />
                      <span>
                        {isRtl
                          ? "فاتورة الدفع جاهزة — أرسلها للمالك الآن"
                          : "Invoice Ready — Send to Owner Now"}
                      </span>
                    </div>
                    {lastInvoice.request?.shortCode && (
                      <span className="px-2.5 py-1 rounded-lg bg-cyan-500/20 border border-cyan-400/45 text-cyan-200 text-xs font-extrabold tabular-nums">
                        {isRtl ? "كود الطلب:" : "Code:"} #{lastInvoice.request.shortCode}
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={handleCopyInvoice}
                      className="min-h-[32px] px-3 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-bold text-white inline-flex items-center gap-1.5"
                    >
                      {copiedInvoice ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-300" />
                          <span>{isRtl ? "تم النسخ" : "Copied"}</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>{isRtl ? "نسخ بيانات الفاتورة" : "Copy Invoice"}</span>
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="whitespace-pre-wrap rounded-xl bg-black/50 border border-white/10 p-3 text-xs text-[#E2E8F0] font-sans leading-relaxed">
                    {lastInvoice.invoiceText}
                  </pre>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {lastInvoice.request && !lastInvoice.request.gmailSent && !lastInvoice.emailSent && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!gmailTokenReady || !getGmailAccessToken()) {
                            void handleConnectGmail(lastInvoice.request!);
                            return;
                          }
                          setPendingGmailRequest(lastInvoice.request!);
                        }}
                        className="min-h-[42px] px-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 text-sky-100 text-xs font-extrabold inline-flex items-center justify-center gap-2 transition-colors"
                      >
                        <Mail className="w-4 h-4 shrink-0" />
                        <span>
                          {gmailTokenReady
                            ? isRtl
                              ? "إرسال على Gmail المالك الآن"
                              : "Send via Gmail Now"
                            : isRtl
                            ? "ربط Google وإرسال Gmail"
                            : "Connect Google & Send Gmail"}
                        </span>
                      </button>
                    )}
                    {lastInvoice.mailtoInvoiceUrl && (
                      <a
                        href={lastInvoice.mailtoInvoiceUrl}
                        className={`min-h-[42px] px-3 rounded-xl border border-indigo-400/40 bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-100 text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors ${
                          lastInvoice.request && !lastInvoice.request.gmailSent && !lastInvoice.emailSent
                            ? ""
                            : "sm:col-span-2"
                        }`}
                      >
                        <Mail className="w-4 h-4 shrink-0" />
                        <span>
                          {isRtl ? "فتح تطبيق البريد (Mail)" : "Open Mail App"}
                        </span>
                      </a>
                    )}
                  </div>
                </div>
              )}

              {errorMsg && (
                <div className="p-3 rounded-xl bg-red-500/12 border border-red-400/35 text-xs text-red-200 leading-relaxed">
                  {errorMsg}
                </div>
              )}

              {/* Owner Notice if recognized by WelcomeGate only (not signed into personal account yet) */}
              {isOwnerVip && !account?.isOwnerVip && (
                <div className="rounded-2xl bg-amber-500/12 border border-amber-400/40 p-4 space-y-3 text-xs text-amber-100 leading-relaxed">
                  <p>
                    {isRtl
                      ? "لإظهار لوحة مراجعة جميع فواتير المشترين والموافقة عليها + زر تحميل كود التطبيق بالكامل (.zip)، سجّل دخولك بحساب المالك الشخصي."
                      : "Sign into your personal owner account to view/approve buyer invoices and download the full app source code (.zip)."}
                  </p>
                  {onOpenAccount && (
                    <button
                      type="button"
                      onClick={onOpenAccount}
                      className="min-h-[38px] px-4 rounded-xl bg-amber-500 hover:bg-amber-400 text-[#0B0F1A] font-extrabold text-xs inline-flex items-center gap-2 transition-colors"
                    >
                      <span>{isRtl ? "فتح حساب المالك الآن" : "Sign into Owner Account"}</span>
                    </button>
                  )}
                </div>
              )}

              {/* Owner-Only Live Review Panel inside the app */}
              {isOwnerVip && account?.isOwnerVip && (
                <div className="rounded-2xl bg-[#0D1322] border border-cyan-400/35 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-xs font-bold text-cyan-200">
                      {isRtl
                        ? "لوحة مراجعة الفواتير والطلبات (خاصة بالمالك)"
                        : "Owner Payment Review Queue"}
                    </div>
                    <span
                      className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                        autoEmailConfigured
                          ? "bg-emerald-500/20 text-emerald-200"
                          : "bg-indigo-500/20 text-sky-200"
                      }`}
                    >
                      {autoEmailConfigured
                        ? isRtl ? "إرسال Gmail التلقائي مفعّل ✓" : "Auto Gmail Active"
                        : isRtl ? "إشعار داخل التطبيق مفعّل ✓ (Gmail ينتظر كلمة مرور التطبيق)" : "In-App Active · Gmail Pending Secret"}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={testingEmail}
                      onClick={() => void handleTestEmail()}
                      className="min-h-[34px] px-3 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/45 text-sky-100 text-[11px] font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {testingEmail ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                      ) : (
                        <Mail className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span>{isRtl ? "اختبار إرسال رسالة Gmail الآن" : "Send Test Email"}</span>
                    </button>
                    {notifPerm !== "unsupported" && notifPerm !== "granted" && (
                      <button
                        type="button"
                        onClick={() => void handleEnableNotifications()}
                        className="min-h-[34px] px-3 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-emerald-100 text-[11px] font-bold inline-flex items-center gap-1.5"
                      >
                        <Bell className="w-3.5 h-3.5 shrink-0" />
                        <span>{isRtl ? "تفعيل إشعارات الجهاز الفورية" : "Enable Device Alerts"}</span>
                      </button>
                    )}
                    {notifPerm === "granted" && (
                      <span className="min-h-[34px] px-2.5 rounded-lg bg-emerald-500/15 border border-emerald-400/35 text-emerald-200 text-[11px] font-bold inline-flex items-center gap-1.5">
                        <Bell className="w-3.5 h-3.5 shrink-0" />
                        <span>{isRtl ? "إشعارات الجهاز مفعّلة ✓" : "Alerts On ✓"}</span>
                      </span>
                    )}
                  </div>
                  {ownerCodeExportAvailable && onOwnerCodeHidden && (
                    <OwnerCodeExportCard
                      isRtl={isRtl}
                      onHidden={onOwnerCodeHidden}
                      onStatus={(msg) => setStatusBanner(msg)}
                      onError={(msg) => setErrorMsg(msg)}
                    />
                  )}
                  {adminPending.length === 0 ? (
                    <p className="text-xs text-[#94A3B8]">
                      {isRtl ? "لا توجد فواتير دفع من المشترين حالياً." : "No buyer invoices yet."}
                    </p>
                  ) : (
                    <div className="space-y-3 max-h-[28rem] overflow-y-auto">
                      {adminPending.map((item) => (
                        <div
                          key={item.id}
                          className="p-3.5 rounded-xl bg-black/50 border border-white/12 space-y-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2 flex-wrap border-b border-white/10 pb-2">
                            <span className="font-extrabold text-white">
                              🧾 #{item.shortCode || item.id.slice(-6).toUpperCase()} ·{" "}
                              {item.amountEgp} {isRtl ? "ج.م" : "EGP"}
                            </span>
                            <span className="text-[10px] text-cyan-200 font-bold">
                              {isRtl
                                ? `المدة: ${item.durationDays || 30} يوم`
                                : `${item.durationDays || 30} Days`}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px] text-[#CBD5E1]">
                            <div>
                              <span className="text-[#8E96A5]">{isRtl ? "الاسم: " : "Name: "}</span>
                              <span className="font-bold text-white">{item.buyerName || "—"}</span>
                            </div>
                            <div>
                              <span className="text-[#8E96A5]">{isRtl ? "رقم المشتري: " : "Buyer Phone: "}</span>
                              <span dir="ltr" className="tabular-nums font-semibold text-white">
                                {item.buyerPhone || item.senderPhone || "—"}
                              </span>
                            </div>
                            <div>
                              <span className="text-[#8E96A5]">{isRtl ? "رقم المحفظة المرسلة: " : "Sender Wallet: "}</span>
                              <span dir="ltr" className="tabular-nums font-semibold text-emerald-200">
                                {item.senderPhone || "—"}
                              </span>
                            </div>
                            <div>
                              <span className="text-[#8E96A5]">{isRtl ? "رقم العملية: " : "Ref ID: "}</span>
                              <span dir="ltr" className="tabular-nums font-semibold text-sky-200">
                                {item.transactionRef || "—"}
                              </span>
                            </div>
                            <div>
                              <span className="text-[#8E96A5]">{isRtl ? "التاريخ: " : "Date: "}</span>
                              <span className="tabular-nums">
                                {new Date(item.createdAt).toLocaleString(
                                  isRtl ? "ar-EG" : "en-US",
                                  { dateStyle: "short", timeStyle: "short" }
                                )}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              {item.emailSent ? (
                                <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 text-[10px] font-bold">
                                  {isRtl ? "أُرسل على Gmail تلقائياً ✓" : "Auto Gmail ✓"}
                                </span>
                              ) : item.gmailSent ? (
                                <span className="px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 text-[10px] font-bold">
                                  {isRtl ? "Gmail ✓" : "Gmail ✓"}
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-200 text-[10px]">
                                  {isRtl ? "بانتظار البريد" : "Email pending"}
                                </span>
                              )}
                            </div>
                          </div>

                          {item.note && (
                            <div className="text-[11px] text-[#E2E8F0] bg-white/5 rounded-lg p-2">
                              <span className="text-[#8E96A5]">{isRtl ? "ملاحظة: " : "Note: "}</span>
                              {item.note}
                            </div>
                          )}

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
                                className="w-full max-h-56 object-contain rounded-lg border border-white/15 bg-black"
                              />
                            </a>
                          )}
                          {item.status === "pending" && item.ownerHash ? (
                            <div className="flex gap-2 pt-1">
                              <button
                                type="button"
                                disabled={adminBusyId === item.id}
                                onClick={() => handleAdminDecision(item.ownerHash!, item.id, "approved")}
                                className="flex-1 min-h-[38px] rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs disabled:opacity-50"
                              >
                                {isRtl ? "موافق وتفعيل شهر (30 يوم) ✅" : "Approve (30 Days)"}
                              </button>
                              <button
                                type="button"
                                disabled={adminBusyId === item.id}
                                onClick={() => handleAdminDecision(item.ownerHash!, item.id, "rejected")}
                                className="flex-1 min-h-[38px] rounded-lg bg-red-600/80 hover:bg-red-500 text-white font-bold text-xs disabled:opacity-50"
                              >
                                {isRtl ? "رفض ❌" : "Reject"}
                              </button>
                            </div>
                          ) : (
                            <div className="text-[11px] font-bold text-[#94A3B8]">
                              {item.status === "approved"
                                ? isRtl ? "تمت الموافقة والتفعيل لمدة 30 يوم ✅" : "Approved (30 days)"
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
                              {isRtl ? "شهر واحد (30 يوم)" : "1 Month (30 Days)"}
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
                          <span className="font-bold text-cyan-200">
                            {isRtl ? "كود الطلب:" : "Code:"} #{req.shortCode || req.id.slice(-6).toUpperCase()}
                          </span>
                          <span>
                            {isRtl ? "من رقم:" : "From:"} {req.senderPhone}
                          </span>
                          <span>
                            {isRtl ? "رقم العملية:" : "Ref:"} {req.transactionRef}
                          </span>
                          {req.emailSent && (
                            <span className="text-emerald-300">
                              {isRtl ? "أُرسل تلقائياً على Gmail ✓" : "Auto-sent to Gmail ✓"}
                            </span>
                          )}
                          {req.gmailSent && !req.emailSent && (
                            <span className="text-sky-300">
                              {isRtl ? "أُرسل على Gmail المالك ✓" : "Sent via Gmail ✓"}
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
                          <div className="mt-1 flex flex-wrap gap-2">
                            {!req.gmailSent && !req.emailSent && (
                              <button
                                type="button"
                                disabled={isConnectingGmail}
                                onClick={() => {
                                  if (!gmailTokenReady || !getGmailAccessToken()) {
                                    void handleConnectGmail(req);
                                    return;
                                  }
                                  setPendingGmailRequest(req);
                                }}
                                className="min-h-[32px] px-3 rounded-lg border border-sky-400/45 bg-sky-500/15 text-sky-100 text-[11px] font-bold inline-flex items-center gap-1.5 hover:bg-sky-500/25 disabled:opacity-60"
                              >
                                {isConnectingGmail ? (
                                  <Loader2 className="w-3 h-3 animate-spin" />
                                ) : (
                                  <Mail className="w-3 h-3" />
                                )}
                                <span>
                                  {gmailTokenReady
                                    ? isRtl
                                      ? "إرسال على Gmail المالك"
                                      : "Send via Gmail"
                                    : isRtl
                                    ? "اربط Google وأرسل على Gmail"
                                    : "Connect Google & Send"}
                                </span>
                              </button>
                            )}
                            {req.mailtoInvoiceUrl && (
                              <a
                                href={req.mailtoInvoiceUrl}
                                className="min-h-[32px] px-3 rounded-lg border border-indigo-400/45 bg-indigo-500/15 text-indigo-100 text-[11px] font-bold inline-flex items-center gap-1.5 hover:bg-indigo-500/25"
                              >
                                <Mail className="w-3 h-3" />
                                <span>{isRtl ? "فتح تطبيق Gmail / Mail" : "Open Mail App"}</span>
                              </a>
                            )}
                            <button
                              type="button"
                              disabled={cancellingId === req.id}
                              onClick={() => handleCancelRequest(req.id)}
                              className="min-h-[32px] px-3 rounded-lg border border-red-400/35 bg-red-500/10 text-red-200 text-[11px] font-semibold inline-flex items-center gap-1.5 hover:bg-red-500/20"
                            >
                              {cancellingId === req.id && (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              )}
                              <span>{isRtl ? "إلغاء الطلب" : "Cancel Request"}</span>
                            </button>
                          </div>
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

      {/* Explicit Confirmation Dialog Before Sending Email via User's Gmail */}
      {pendingGmailRequest && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md rounded-2xl bg-[#0C1324] border border-sky-400/45 p-5 space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <Mail className="w-6 h-6 text-sky-300 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-extrabold text-white">
                  {isRtl
                    ? "تأكيد إرسال رسالة الدفع عبر Gmail"
                    : "Confirm Sending Payment Email via Gmail"}
                </h3>
                <p className="text-xs text-[#94A3B8] leading-relaxed">
                  {isRtl
                    ? "هل توافق على إرسال رسالة بريد إلكتروني من حساب Google الخاص بك إلى بريد صاحب التطبيق بالبيانات التالية؟"
                    : "Do you confirm sending an email from your Google account to the app owner with these details?"}
                </p>
              </div>
            </div>
            <div className="rounded-xl bg-black/45 border border-white/10 p-3 text-xs text-[#E2E8F0] space-y-1 leading-relaxed">
              <div>
                <strong>{isRtl ? "الاسم:" : "Name:"}</strong>{" "}
                {pendingGmailRequest.buyerName || "مشتري STiMAi"}
              </div>
              <div>
                <strong>{isRtl ? "الرقم المرسل:" : "Sender Phone:"}</strong>{" "}
                <span dir="ltr">{pendingGmailRequest.senderPhone}</span>
              </div>
              <div>
                <strong>{isRtl ? "المبلغ:" : "Amount:"}</strong>{" "}
                {pendingGmailRequest.amountEgp} {isRtl ? "ج.م (30 يوم)" : "EGP (30 days)"}
              </div>
              <div>
                <strong>{isRtl ? "رقم العملية:" : "Reference:"}</strong>{" "}
                <span dir="ltr">{pendingGmailRequest.transactionRef}</span>
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={isSendingGmail}
                onClick={handleConfirmSendGmail}
                className="flex-1 min-h-[42px] rounded-xl bg-sky-500 hover:bg-sky-400 text-[#041018] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {isSendingGmail && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{isRtl ? "تأكيد الإرسال الآن" : "Confirm & Send"}</span>
              </button>
              <button
                type="button"
                disabled={isSendingGmail}
                onClick={() => setPendingGmailRequest(null)}
                className="min-h-[42px] px-4 rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 text-xs font-semibold text-[#CBD5E1]"
              >
                {isRtl ? "إلغاء" : "Cancel"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
