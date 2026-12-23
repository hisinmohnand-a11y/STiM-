import { useEffect, useRef, useState } from "react";
import {
  BellPlus,
  Briefcase,
  Check,
  Copy,
  ExternalLink,
  Instagram,
  Loader2,
  MessageCircle,
  Phone,
  PowerOff,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { authFetch } from "../lib/authClient";
import type { UiStrings } from "../lib/i18n";
import type { LanguageCode } from "../types/stimai";

interface SocialAutoReplyModalProps {
  open: boolean;
  onClose: () => void;
  language: LanguageCode;
  strings: UiStrings;
}

interface SocialUpdateItem {
  id: string;
  text: string;
  createdAt: number;
}

type SocialPlatformId = "whatsapp" | "facebook" | "instagram" | "twitter";

interface SocialConfigState {
  consentAccepted: boolean;
  consentAt: number | null;
  whatsappEnabled: boolean;
  whatsappNumber: string;
  facebookEnabled: boolean;
  instagramEnabled: boolean;
  twitterEnabled: boolean;
  replyTone: "friendly" | "professional" | "sales" | "brief";
  businessName: string;
  businessField: string;
  customInstructions: string;
  awayMessage: string;
  updates: SocialUpdateItem[];
  updatedAt?: number;
}

interface MetaReadyState {
  whatsappServerReady: boolean;
  facebookServerReady: boolean;
  instagramServerReady: boolean;
  twitterServerReady: boolean;
  webhookVerifyReady: boolean;
}

type MatchedSource = "updates" | "business" | "instructions" | "away" | "general";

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

export function SocialAutoReplyModal({
  open,
  onClose,
  language,
  strings,
}: SocialAutoReplyModalProps) {
  const isRtl = strings.dir === "rtl";
  const [ownerToken] = useState<string>(() => getOrCreateOwnerToken());
  const onboardingRef = useRef<HTMLDivElement | null>(null);
  const [config, setConfig] = useState<SocialConfigState>({
    consentAccepted: false,
    consentAt: null,
    whatsappEnabled: false,
    whatsappNumber: "",
    facebookEnabled: false,
    instagramEnabled: false,
    twitterEnabled: false,
    replyTone: "friendly",
    businessName: "",
    businessField: "",
    customInstructions: "",
    awayMessage: "",
    updates: [],
  });
  const [metaReady, setMetaReady] = useState<MetaReadyState>({
    whatsappServerReady: false,
    facebookServerReady: false,
    instagramServerReady: false,
    twitterServerReady: false,
    webhookVerifyReady: false,
  });
  const [webhookUrl, setWebhookUrl] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [connectingPlatform, setConnectingPlatform] = useState<SocialPlatformId | null>(null);
  const [statusBanner, setStatusBanner] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [copiedWebhook, setCopiedWebhook] = useState(false);

  // Meta live authorization check state
  const [metaCheckLoading, setMetaCheckLoading] = useState(false);
  const [metaCheckInfo, setMetaCheckInfo] = useState<{
    connected: boolean;
    verifiedName?: string;
    qualityRating?: string;
    message?: string;
  } | null>(null);

  // Direct WhatsApp outbound send state
  const [waRecipient, setWaRecipient] = useState("");
  const [waText, setWaText] = useState("");
  const [isSendingWa, setIsSendingWa] = useState(false);
  const [waSendFeedback, setWaSendFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);

  // Dynamic updates / announcements state
  const [newUpdateText, setNewUpdateText] = useState("");
  const [isPostingUpdate, setIsPostingUpdate] = useState(false);

  // Read-first simulator state
  const [simPlatform, setSimPlatform] = useState<SocialPlatformId>("whatsapp");
  const [simMessage, setSimMessage] = useState("");
  const [simReply, setSimReply] = useState("");
  const [simSource, setSimSource] = useState<MatchedSource | null>(null);
  const [isSimulating, setIsSimulating] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setIsLoading(true);
    setErrorMsg("");
    fetch(`/api/social-status?ownerToken=${encodeURIComponent(ownerToken)}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active) return;
        if (data?.config) {
          setConfig({
            consentAccepted: Boolean(data.config.consentAccepted),
            consentAt: data.config.consentAt ?? null,
            whatsappEnabled: Boolean(data.config.whatsappEnabled),
            whatsappNumber: data.config.whatsappNumber || "",
            facebookEnabled: Boolean(data.config.facebookEnabled),
            instagramEnabled: Boolean(data.config.instagramEnabled),
            twitterEnabled: Boolean(data.config.twitterEnabled),
            replyTone: data.config.replyTone || "friendly",
            businessName: data.config.businessName || "",
            businessField: data.config.businessField || "",
            customInstructions: data.config.customInstructions || "",
            awayMessage: data.config.awayMessage || "",
            updates: Array.isArray(data.config.updates) ? data.config.updates : [],
            updatedAt: data.config.updatedAt,
          });
        }
        if (data?.metaConnected) setMetaReady(data.metaConnected);
        if (data?.webhookUrl) setWebhookUrl(data.webhookUrl);
      })
      .catch(() => {
        if (active) {
          setErrorMsg(
            isRtl ? "تعذر تحميل إعدادات الربط." : "Could not load auto-reply settings."
          );
        }
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, ownerToken, isRtl]);

  if (!open) return null;

  const hasBusinessField = config.businessField.trim().length > 0;
  const canActivateChannels = config.consentAccepted && hasBusinessField;

  const saveConfig = async (next: SocialConfigState, banner?: string) => {
    setIsSaving(true);
    setErrorMsg("");
    setStatusBanner("");
    try {
      const res = await authFetch("/api/social-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerToken, ...next }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || (isRtl ? "تعذر حفظ الإعدادات." : "Save failed."));
      }
      if (data?.config) {
        setConfig({
          ...next,
          ...data.config,
          businessField: data.config.businessField || "",
          updates: Array.isArray(data.config.updates) ? data.config.updates : next.updates,
        });
      }
      if (data?.activationBlockedReason === "business_field_required") {
        setErrorMsg(
          isRtl
            ? "قبل ربط الحساب، اكتب أنت شغال إيه الأول علشان خدمة العملاء ترد بدقة."
            : "Please describe your work/business first before connecting a channel."
        );
      } else if (banner) {
        setStatusBanner(banner);
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Error");
    } finally {
      setIsSaving(false);
    }
  };

  // One-tap smart auto-connect for WhatsApp, Facebook, Instagram, or Twitter
  const handleQuickConnect = async (platform: SocialPlatformId) => {
    setErrorMsg("");
    setStatusBanner("");
    if (!config.consentAccepted || !hasBusinessField) {
      setErrorMsg(
        isRtl
          ? "قبل الربط التلقائي: فعّل الموافقة الصريحة واكتب إنت شغال إيه بالأسفل ثم اضغط الزر تاني وهيتوصل تلقائي فوراً."
          : "Before auto-connecting: approve consent and fill in your business field below, then tap again."
      );
      onboardingRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }

    const key = `${platform}Enabled` as
      | "whatsappEnabled"
      | "facebookEnabled"
      | "instagramEnabled"
      | "twitterEnabled";
    const nextVal = !config[key];
    const next: SocialConfigState = { ...config, [key]: nextVal };
    setConnectingPlatform(platform);
    setSimPlatform(platform);
    setConfig(next);

    const names: Record<SocialPlatformId, string> = isRtl
      ? {
          whatsapp: "واتساب",
          facebook: "فيسبوك",
          instagram: "إنستقرام",
          twitter: "تويتر (X)",
        }
      : {
          whatsapp: "WhatsApp",
          facebook: "Facebook",
          instagram: "Instagram",
          twitter: "Twitter (X)",
        };

    const serverReadyMap: Record<SocialPlatformId, boolean> = {
      whatsapp: metaReady.whatsappServerReady,
      facebook: metaReady.facebookServerReady,
      instagram: metaReady.instagramServerReady,
      twitter: metaReady.twitterServerReady,
    };
    const isLiveReady = serverReadyMap[platform] && metaReady.webhookVerifyReady;

    try {
      await saveConfig(
        next,
        nextVal
          ? isLiveReady
            ? isRtl
              ? `تم ربط وتفعيل حساب ${names[platform]} بالكامل! الذكاء يرد على عملائك تلقائياً الآن.`
              : `${names[platform]} connected & live!`
            : isRtl
            ? `تم حفظ إعدادات الرد التلقائي لـ ${names[platform]}! باقي خطوة واحدة فقط: أضف مفاتيح الربط الرسمية في إعدادات الخادم (Secrets) وانسخ رابط الـ Webhook بالأسفل لتشتغل الرسائل الحية.`
            : `${names[platform]} reply settings saved! Live replies require completing Meta server setup below.`
          : isRtl
          ? `تم فصل وإيقاف ${names[platform]}.`
          : `${names[platform]} disconnected.`
      );
    } finally {
      setConnectingPlatform(null);
    }
  };

  const handleAddUpdate = async () => {
    const text = newUpdateText.trim();
    if (!text || isPostingUpdate) return;
    setIsPostingUpdate(true);
    setErrorMsg("");
    setStatusBanner("");
    try {
      const res = await authFetch("/api/social-updates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerToken, text }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || (isRtl ? "تعذر إرسال التحديث." : "Could not add update."));
      }
      if (Array.isArray(data?.updates)) {
        setConfig((prev) => ({ ...prev, updates: data.updates }));
      }
      setNewUpdateText("");
      setStatusBanner(
        isRtl
          ? "تم إضافة التحديث — أي عميل يبعت رسالة دلوقتي الذكاء هيبلغه بيه تلقائياً."
          : "Update saved — AI will inform incoming customers automatically."
      );
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Error");
    } finally {
      setIsPostingUpdate(false);
    }
  };

  const handleDeleteUpdate = async (id: string) => {
    setErrorMsg("");
    try {
      const res = await authFetch("/api/social-updates/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerToken, id }),
      });
      const data = await res.json();
      if (res.ok && Array.isArray(data?.updates)) {
        setConfig((prev) => ({ ...prev, updates: data.updates }));
      }
    } catch {
      setErrorMsg(isRtl ? "تعذر حذف التحديث." : "Could not delete update.");
    }
  };

  const handleDisconnect = async () => {
    setIsSaving(true);
    setErrorMsg("");
    setStatusBanner("");
    try {
      await authFetch("/api/social-disconnect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerToken }),
      });
      setConfig({
        consentAccepted: false,
        consentAt: null,
        whatsappEnabled: false,
        whatsappNumber: "",
        facebookEnabled: false,
        instagramEnabled: false,
        twitterEnabled: false,
        replyTone: "friendly",
        businessName: "",
        businessField: "",
        customInstructions: "",
        awayMessage: "",
        updates: [],
      });
      setSimReply("");
      setSimSource(null);
      setStatusBanner(
        isRtl
          ? "تم إلغاء الخدمة وإيقاف ربط جميع الحسابات فوراً."
          : "Service cancelled and all platforms disconnected."
      );
    } catch {
      setErrorMsg(isRtl ? "تعذر إلغاء الخدمة." : "Could not disconnect.");
    } finally {
      setIsSaving(false);
    }
  };

  const handleSimulate = async () => {
    if (!simMessage.trim() || isSimulating) return;
    if (!hasBusinessField) {
      setErrorMsg(
        isRtl
          ? "لازم تكتب إنت شغال إيه الأول قبل تجربة الرد."
          : "Save your business field first before running the simulator."
      );
      return;
    }
    setIsSimulating(true);
    setSimReply("");
    setSimSource(null);
    setErrorMsg("");
    try {
      await authFetch("/api/social-config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerToken, ...config }),
      });
      const res = await authFetch("/api/social-preview-reply", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerToken,
          platform: simPlatform,
          message: simMessage.trim(),
          language,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data?.error ||
            (isRtl
              ? "يرجى الموافقة وتحديد مجال عملك أولاً."
              : "Please approve consent and add your business field first.")
        );
      }
      setSimReply(data.reply || "");
      setSimSource(data.matchedSource || "general");
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Error");
    } finally {
      setIsSimulating(false);
    }
  };

  const handleMetaCheck = async () => {
    setMetaCheckLoading(true);
    setMetaCheckInfo(null);
    try {
      const res = await authFetch("/api/social-meta-check");
      const data = await res.json();
      setMetaCheckInfo({
        connected: Boolean(data?.connected),
        verifiedName: data?.verifiedName,
        qualityRating: data?.qualityRating,
        message: data?.message || data?.error,
      });
    } catch {
      setMetaCheckInfo({
        connected: false,
        message: isRtl ? "تعذر فحص الربط مع Meta الآن." : "Could not check Meta connection.",
      });
    } finally {
      setMetaCheckLoading(false);
    }
  };

  const toWaMeDigits = (raw: string): string => {
    const digits = raw.replace(/\D/g, "");
    if (/^01[0125]\d{8}$/.test(digits)) return `20${digits.slice(1)}`;
    if (/^\d{10,15}$/.test(digits)) return digits;
    return "";
  };

  const handleSendWhatsApp = async () => {
    const toPhone = waRecipient.trim();
    const message = waText.trim();
    if (!toPhone || !message || isSendingWa) return;
    setIsSendingWa(true);
    setWaSendFeedback(null);
    try {
      const res = await authFetch("/api/social-send-whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ownerToken, toPhone, message }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setWaSendFeedback({
          ok: false,
          text:
            data?.error ||
            (isRtl ? "رفضت Meta إرسال الرسالة." : "Meta rejected the message."),
        });
      } else {
        setWaSendFeedback({
          ok: true,
          text:
            data?.message ||
            (isRtl
              ? "تم إرسال الرسالة عبر Meta WhatsApp بنجاح!"
              : "Message sent via Meta WhatsApp!"),
        });
      }
    } catch {
      setWaSendFeedback({
        ok: false,
        text: isRtl ? "تعذر الاتصال بالخادم لإرسال الرسالة." : "Network error while sending.",
      });
    } finally {
      setIsSendingWa(false);
    }
  };

  const copyWebhook = async () => {
    if (!webhookUrl) return;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(webhookUrl);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const ta = document.createElement("textarea");
        ta.value = webhookUrl;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        copied = document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }
    if (copied) {
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 1800);
    }
  };

  const formatSourceLabel = (src: MatchedSource): string => {
    if (isRtl) {
      switch (src) {
        case "updates":
          return "قرأت الرسالة وأجبت بدقة من: التحديثات الجديدة";
        case "business":
          return "قرأت الرسالة وأجبت بدقة من: مجال شغلك";
        case "instructions":
          return "قرأت الرسالة وأجبت بدقة من: تعليماتك";
        case "away":
          return "قرأت الرسالة وأجبت بدقة من: رسالة الترحيب";
        default:
          return "قرأت الرسالة وأجبت برد خدمة عملاء مهذّب";
      }
    }
    switch (src) {
      case "updates":
        return "Read message → Answered from: Latest Updates";
      case "business":
        return "Read message → Answered from: Your Business";
      case "instructions":
        return "Read message → Answered from: Custom Instructions";
      case "away":
        return "Read message → Answered from: Away Note";
      default:
        return "Read message → Polite customer-service reply";
    }
  };

  const platformCards: Array<{
    id: SocialPlatformId;
    labelAr: string;
    labelEn: string;
    enabled: boolean;
    serverReady: boolean;
    gradient: string;
    activeBorder: string;
    badgeText: string;
  }> = [
    {
      id: "whatsapp",
      labelAr: "واتساب",
      labelEn: "WhatsApp",
      enabled: config.whatsappEnabled,
      serverReady: metaReady.whatsappServerReady,
      gradient: "from-[#25D366] to-emerald-600",
      activeBorder: "border-[#25D366] bg-[#25D366]/15",
      badgeText: "WA",
    },
    {
      id: "facebook",
      labelAr: "فيسبوك",
      labelEn: "Facebook",
      enabled: config.facebookEnabled,
      serverReady: metaReady.facebookServerReady,
      gradient: "from-[#1877F2] to-blue-700",
      activeBorder: "border-[#1877F2] bg-[#1877F2]/15",
      badgeText: "f",
    },
    {
      id: "instagram",
      labelAr: "إنستقرام",
      labelEn: "Instagram",
      enabled: config.instagramEnabled,
      serverReady: metaReady.instagramServerReady,
      gradient: "from-[#F58529] via-[#DD2A7B] to-[#8134AF]",
      activeBorder: "border-[#DD2A7B] bg-[#DD2A7B]/15",
      badgeText: "IG",
    },
    {
      id: "twitter",
      labelAr: "تويتر (X)",
      labelEn: "Twitter (X)",
      enabled: config.twitterEnabled,
      serverReady: metaReady.twitterServerReady,
      gradient: "from-zinc-200 to-zinc-500",
      activeBorder: "border-white/70 bg-white/10",
      badgeText: "𝕏",
    },
  ];

  return (
    <div
      dir={strings.dir}
      className="fixed inset-0 z-50 flex flex-col bg-[#030408]/98 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={isRtl ? "خدمة العملاء وربط الحسابات" : "Customer Service & Auto-Reply"}
    >
      <header className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-[#6366F1]/25 bg-[#090C18]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-400 via-[#25D366] to-[#1877F2] text-[#050C08] flex items-center justify-center shrink-0">
            <MessageCircle className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-[#F1F5F9] truncate">
              {isRtl
                ? "خدمة العملاء الذكية — ربط حساباتك تلقائياً"
                : "Smart Customer Service — Auto-Connect Accounts"}
            </h2>
            <p className="text-[11px] text-[#9CA3AF] truncate">
              {isRtl
                ? "واتساب · فيسبوك · إنستقرام · تويتر — اضغط على المنصة للربط الفوري"
                : "WhatsApp · Facebook · Instagram · Twitter — tap to connect"}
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
              <span>{isRtl ? "جاري تحميل الإعدادات..." : "Loading settings..."}</span>
            </div>
          ) : (
            <>
              {/* Prominent One-Tap Account Link Hub */}
              <div className="rounded-2xl bg-[#0D1224] border border-[#6366F1]/40 p-4 space-y-3">
                <div className="space-y-1">
                  <h3 className="text-sm sm:text-base font-extrabold text-[#F1F5F9]">
                    {isRtl
                      ? "ربط حسابك على فيسبوك وواتساب وإنستقرام وتويتر"
                      : "Connect your Facebook, WhatsApp, Instagram & Twitter"}
                  </h3>
                  <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                    {isRtl
                      ? "اضغط على أي منصة (مثل واتساب) ليتم ربطها وتفعيل الرد التلقائي الذكي لها لوحده فوراً بدون أي خطوات معقدة."
                      : "Tap any platform (e.g., WhatsApp) to connect and enable smart auto-reply automatically."}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {platformCards.map((p) => {
                    const isBusy = connectingPlatform === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={isBusy || isSaving}
                        onClick={() => handleQuickConnect(p.id)}
                        className={`p-3 rounded-2xl border text-start transition-all flex items-center gap-2.5 hover:brightness-110 disabled:opacity-60 ${
                          p.enabled
                            ? p.activeBorder
                            : "bg-black/35 border-white/12 hover:border-[#6366F1]/45"
                        }`}
                      >
                        <div
                          className={`w-10 h-10 rounded-xl bg-gradient-to-br ${p.gradient} flex items-center justify-center shrink-0 font-extrabold text-sm ${
                            p.id === "twitter" ? "text-black" : "text-white"
                          }`}
                        >
                          {p.id === "instagram" ? (
                            <Instagram className="w-5 h-5" />
                          ) : p.id === "whatsapp" ? (
                            <MessageCircle className="w-5 h-5" />
                          ) : (
                            <span>{p.badgeText}</span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs sm:text-sm font-bold text-white truncate">
                            {isRtl ? `ربط ${p.labelAr}` : `Connect ${p.labelEn}`}
                          </div>
                          <div
                            className={`text-[10px] font-semibold flex items-center gap-1 ${
                              p.enabled
                                ? p.serverReady && metaReady.webhookVerifyReady
                                  ? "text-emerald-300"
                                  : "text-amber-300"
                                : "text-[#9CA3AF]"
                            }`}
                          >
                            {isBusy ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin" />
                                <span>{isRtl ? "جاري الحفظ..." : "Saving..."}</span>
                              </>
                            ) : p.enabled ? (
                              p.serverReady && metaReady.webhookVerifyReady ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  <span>{isRtl ? "مربوط وشغال لايف" : "Live & ON"}</span>
                                </>
                              ) : (
                                <span>
                                  {isRtl ? "محفوظ — يحتاج إعداد Meta" : "Saved — Setup Meta"}
                                </span>
                              )
                            ) : p.serverReady && metaReady.webhookVerifyReady ? (
                              <span>{isRtl ? "جاهز للربط الفوري" : "Ready to enable"}</span>
                            ) : (
                              <span>{isRtl ? "اضغط لتجهيز الرد" : "Tap to configure"}</span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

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

              {/* WhatsApp Number Binding & Meta Authorization Card */}
              <div className="rounded-2xl bg-[#0A1813] border border-[#25D366]/45 p-4 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <Phone className="w-5 h-5 text-[#25D366] shrink-0 mt-0.5" />
                    <div className="space-y-1 min-w-0">
                      <h3 className="text-sm font-extrabold text-emerald-100">
                        {isRtl
                          ? "رقم الواتساب وتصريح Meta للرد نيابةً عنك"
                          : "Your WhatsApp Number & Meta Authorization"}
                      </h3>
                      <p className="text-[11px] text-emerald-100/75 leading-relaxed">
                        {isRtl
                          ? "اكتب رقم الواتساب الخاص بك هنا لحفظه وربطه بالرد التلقائي، واضغط «فحص تصريح Meta» للتأكد إن شركة ميتا سامحة للتطبيق يرد بدل منك."
                          : "Save your WhatsApp number for auto-reply matching and check live Meta authorization."}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={metaCheckLoading}
                    onClick={handleMetaCheck}
                    className="min-h-[36px] px-3 rounded-xl bg-[#25D366]/20 border border-[#25D366]/50 text-[#86EFAC] text-[11px] font-bold inline-flex items-center gap-1.5 hover:bg-[#25D366]/30 disabled:opacity-60 shrink-0"
                  >
                    {metaCheckLoading ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    )}
                    <span>{isRtl ? "فحص تصريح Meta" : "Verify Meta"}</span>
                  </button>
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="tel"
                    dir="ltr"
                    inputMode="tel"
                    value={config.whatsappNumber}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        whatsappNumber: e.target.value.replace(/[^\d+]/g, "").slice(0, 20),
                      }))
                    }
                    placeholder={
                      isRtl
                        ? "مثال: 010xxxxxxxx أو 2010xxxxxxxx"
                        : "e.g., +2010xxxxxxxx"
                    }
                    className="flex-1 min-h-[44px] rounded-xl bg-black/45 border border-[#25D366]/40 focus:border-[#25D366] px-3 text-sm text-white focus:outline-none text-left"
                  />
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() =>
                      saveConfig(
                        config,
                        config.whatsappNumber.trim()
                          ? isRtl
                            ? "تم حفظ رقم الواتساب الخاص بك وربطه بإعدادات الرد التلقائي."
                            : "WhatsApp number saved for auto-reply."
                          : isRtl
                          ? "تم مسح رقم الواتساب."
                          : "WhatsApp number cleared."
                      )
                    }
                    className="min-h-[44px] px-5 rounded-xl bg-[#25D366] text-[#04140B] text-xs font-extrabold inline-flex items-center justify-center gap-1.5 hover:brightness-110 disabled:opacity-50 shrink-0"
                  >
                    {isSaving ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Check className="w-4 h-4" />
                    )}
                    <span>{isRtl ? "حفظ الرقم" : "Save Number"}</span>
                  </button>
                </div>

                {metaCheckInfo && (
                  <div
                    className={`p-3 rounded-xl border text-xs leading-relaxed ${
                      metaCheckInfo.connected
                        ? "bg-emerald-500/15 border-emerald-400/40 text-emerald-100"
                        : "bg-amber-500/15 border-amber-400/40 text-amber-100"
                    }`}
                  >
                    {metaCheckInfo.connected ? (
                      <span>
                        {isRtl
                          ? `Meta متصلة ومصرّح لها ✅ — الاسم الموثق: ${metaCheckInfo.verifiedName || "WhatsApp Business"} (الجودة: ${metaCheckInfo.qualityRating || "OK"}).`
                          : `Meta Authorized ✅ — Verified Name: ${metaCheckInfo.verifiedName || "WhatsApp Business"} (${metaCheckInfo.qualityRating || "OK"}).`}
                      </span>
                    ) : (
                      <span>{metaCheckInfo.message}</span>
                    )}
                  </div>
                )}

                <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-emerald-100/75">
                  <span>
                    {isRtl
                      ? "ملاحظة: لتصريح Meta بالرد بدل منك تلقائياً، أضف رابط الـ Webhook بالأسفل وفعّل الاشتراك في messages."
                      : "To allow Meta to auto-reply, paste the Webhook URL below and subscribe to messages."}
                  </span>
                  <a
                    href="https://developers.facebook.com/apps/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[#86EFAC] hover:underline font-bold shrink-0"
                  >
                    <span>{isRtl ? "فتح Meta Developers" : "Open Meta Developers"}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>

              {/* Send Real WhatsApp Message to Another Phone */}
              <div className="rounded-2xl bg-[#0C1426] border border-sky-400/40 p-4 space-y-3">
                <div className="space-y-1">
                  <h3 className="text-sm font-extrabold text-sky-100 flex items-center gap-2">
                    <Send className="w-4 h-4 text-[#38BDF8]" />
                    <span>
                      {isRtl
                        ? "إرسال رسالة واتساب إلى هاتف آخر"
                        : "Send WhatsApp Message to Another Phone"}
                    </span>
                  </h3>
                  <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                    {isRtl
                      ? "اكتب رقم الهاتف الآخر والرسالة وابعتها مباشرة عبر تصريح Meta الرسمي (أو افتح واتساب مباشرة على جهازك لو الرقم خارج نافذة الـ 24 ساعة)."
                      : "Type the recipient's phone number and send directly via Meta WhatsApp Cloud API (or open WhatsApp directly)."}
                  </p>
                </div>

                <input
                  type="tel"
                  dir="ltr"
                  inputMode="tel"
                  value={waRecipient}
                  onChange={(e) => setWaRecipient(e.target.value.replace(/[^\d+]/g, "").slice(0, 20))}
                  placeholder={
                    isRtl
                      ? "رقم الهاتف المستلم (مثال: 010xxxxxxxx أو رقم دولي)"
                      : "Recipient phone (e.g., +2010xxxxxxxx)"
                  }
                  className="w-full min-h-[42px] rounded-xl bg-black/45 border border-white/15 focus:border-[#38BDF8] px-3 text-sm text-white focus:outline-none text-left"
                />

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-[#CBD5E1]">
                      {isRtl ? "نص الرسالة" : "Message Text"}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setWaText(
                          config.awayMessage.trim() ||
                            (config.businessField.trim()
                              ? isRtl
                                ? `أهلاً بك! ${config.businessName ? `معاك ${config.businessName} — ` : ""}${config.businessField.trim()}`
                                : `Hello! ${config.businessField.trim()}`
                              : isRtl
                              ? "أهلاً بك! تم تفعيل خدمة الرد التلقائي الذكي بنجاح."
                              : "Hello! Smart auto-reply is now active.")
                        )
                      }
                      className="text-[11px] font-bold text-[#38BDF8] hover:underline"
                    >
                      {isRtl ? "تعبئة رسالة تلقائية" : "Auto-fill greeting"}
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    value={waText}
                    onChange={(e) => setWaText(e.target.value)}
                    placeholder={
                      isRtl ? "اكتب الرسالة التي تريد إرسالها..." : "Type your message..."
                    }
                    className="w-full rounded-xl bg-black/45 border border-white/15 focus:border-[#38BDF8] p-3 text-sm text-white focus:outline-none resize-none"
                  />
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    disabled={isSendingWa || !waRecipient.trim() || !waText.trim()}
                    onClick={handleSendWhatsApp}
                    className="flex-1 min-h-[44px] px-4 rounded-xl bg-gradient-to-r from-[#25D366] to-emerald-500 text-[#04140B] text-xs font-extrabold inline-flex items-center justify-center gap-2 hover:brightness-110 disabled:opacity-45"
                  >
                    {isSendingWa ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    <span>
                      {isRtl ? "إرسال عبر Meta WhatsApp" : "Send via Meta WhatsApp"}
                    </span>
                  </button>
                  {toWaMeDigits(waRecipient) && (
                    <a
                      href={`https://wa.me/${toWaMeDigits(waRecipient)}${
                        waText.trim() ? `?text=${encodeURIComponent(waText.trim())}` : ""
                      }`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[44px] px-4 rounded-xl border border-[#25D366]/50 bg-[#25D366]/10 text-[#86EFAC] text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-[#25D366]/20 shrink-0"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>{isRtl ? "فتح في واتساب" : "Open WhatsApp"}</span>
                    </a>
                  )}
                </div>

                {waSendFeedback && (
                  <div
                    className={`p-3 rounded-xl border text-xs leading-relaxed ${
                      waSendFeedback.ok
                        ? "bg-emerald-500/15 border-emerald-400/40 text-emerald-100"
                        : "bg-amber-500/15 border-amber-400/40 text-amber-100"
                    }`}
                  >
                    {waSendFeedback.text}
                  </div>
                )}
              </div>

              {/* Step 1: Strict Consent + Step 2: Mandatory Business Onboarding */}
              <div ref={onboardingRef} className="space-y-4">
                <div className="rounded-2xl bg-[#0F1714] border border-emerald-400/35 p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <ShieldCheck className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                    <div className="space-y-1.5 flex-1">
                      <div className="text-sm font-bold text-emerald-100">
                        {isRtl
                          ? "الموافقة الصريحة قبل التفعيل"
                          : "Explicit Approval Required"}
                      </div>
                      <p className="text-xs text-emerald-100/80 leading-relaxed">
                        {isRtl
                          ? "لن يرد الذكاء الاصطناعي على أي عميل إلا بعد موافقتك وكتابة طبيعة شغلك. ولا نطلب كلمة مرور حسابك أبداً."
                          : "AI will never reply to customers without your approval and work info. Zero passwords ever requested."}
                      </p>
                    </div>
                  </div>
                  <label className="flex items-center gap-3 pt-2 border-t border-emerald-400/20 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.consentAccepted}
                      onChange={(e) => {
                        const approved = e.target.checked;
                        const next: SocialConfigState = {
                          ...config,
                          consentAccepted: approved,
                          whatsappEnabled:
                            approved && hasBusinessField ? config.whatsappEnabled : false,
                          facebookEnabled:
                            approved && hasBusinessField ? config.facebookEnabled : false,
                          instagramEnabled:
                            approved && hasBusinessField ? config.instagramEnabled : false,
                          twitterEnabled:
                            approved && hasBusinessField ? config.twitterEnabled : false,
                        };
                        setConfig(next);
                        saveConfig(
                          next,
                          approved
                            ? hasBusinessField
                              ? isRtl
                                ? "تم تسجيل موافقتك — اضغط أي منصة بالأعلى للربط التلقائي."
                                : "Consent saved — tap any platform above to connect."
                              : isRtl
                              ? "تم تسجيل موافقتك — اكتب الآن إنت شغال إيه بالأسفل ثم اضغط المنصة."
                              : "Consent saved — enter your business below."
                            : isRtl
                            ? "تم سحب الموافقة وإيقاف الرد التلقائي."
                            : "Consent revoked and auto-reply paused."
                        );
                      }}
                      className="w-5 h-5 accent-emerald-400 rounded shrink-0"
                    />
                    <span className="text-xs font-bold text-white">
                      {isRtl
                        ? "أوافق على أن يرد STiM Ai نيابةً عني على الرسائل الواردة وفق شغلي وتعليماتي"
                        : "I approve STiM Ai to reply on my behalf using my business info"}
                    </span>
                  </label>
                </div>

                <div className="rounded-2xl bg-[#090D1E] border border-[#6366F1]/45 p-4 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <Briefcase className="w-5 h-5 text-[#38BDF8] shrink-0 mt-0.5" />
                    <div className="space-y-1 flex-1">
                      <div className="flex items-center flex-wrap gap-2">
                        <span className="text-sm font-bold text-[#F1F5F9]">
                          {isRtl
                            ? "إنت شغال إيه؟ (إلزامي قبل التفعيل)"
                            : "What is your work / business? (Required)"}
                        </span>
                        {!hasBusinessField && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-500/20 text-sky-200 border border-indigo-400/40">
                            {isRtl ? "مطلوب" : "Required"}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#94A3B8] leading-relaxed">
                        {isRtl
                          ? "اكتب مجال شغلك، خدماتك، أسعارك الأساسية، مكانك ومواعيدك علشان خدمة العملاء ترد بدقة عالية على كل عميل."
                          : "Describe your services, prices, location, and hours for high-accuracy replies."}
                      </p>
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    value={config.businessField}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, businessField: e.target.value }))
                    }
                    placeholder={
                      isRtl
                        ? "مثال: عندي محل ملابس رجالي في مدينة نصر، بنبيع جواكت وتيشرتات، الشحن لكل المحافظات، ومواعيد العمل من 11 الصبح لـ 11 بالليل..."
                        : "e.g., Men's clothing store in Cairo, nationwide shipping, open 11am–11pm..."
                    }
                    className="w-full rounded-xl bg-black/45 border border-[#6366F1]/35 focus:border-[#38BDF8] p-3 text-sm text-white focus:outline-none resize-none"
                  />
                </div>
              </div>

              {/* Dynamic Updates & Announcements Feed */}
              <div className="rounded-2xl bg-[#0F152A] border border-sky-400/35 p-4 space-y-3">
                <div className="flex items-start gap-2.5">
                  <BellPlus className="w-5 h-5 text-sky-300 shrink-0 mt-0.5" />
                  <div className="space-y-1 flex-1">
                    <div className="text-sm font-bold text-sky-100">
                      {isRtl
                        ? "تحديثات وإبلاغات جديدة للناس"
                        : "Live Updates & Announcements"}
                    </div>
                    <p className="text-[11px] text-sky-100/75 leading-relaxed">
                      {isRtl
                        ? "ابعت هنا أي عرض أو خبر أو تغيير جديد — والذكاء بيقرأ الرسالة الأول ويبلغ الناس بأحدث تحديث عندك تلقائياً!"
                        : "Post offers or news anytime — AI reads each incoming message first and shares your latest update automatically!"}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newUpdateText}
                    onChange={(e) => setNewUpdateText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleAddUpdate();
                      }
                    }}
                    placeholder={
                      isRtl
                        ? "مثال: النهاردة خصم 25% على كل الطلبات لحد بالليل!"
                        : "e.g., 25% off all orders today!"
                    }
                    className="flex-1 min-h-[42px] rounded-xl bg-black/40 border border-white/15 focus:border-sky-400 px-3 text-sm text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={isPostingUpdate || !newUpdateText.trim()}
                    onClick={handleAddUpdate}
                    className="min-h-[42px] px-4 rounded-xl bg-sky-500 text-[#041018] text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40 shrink-0 hover:brightness-110 transition-all"
                  >
                    {isPostingUpdate ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>{isRtl ? "إرسال التحديث" : "Post"}</span>
                  </button>
                </div>

                {config.updates.length === 0 ? (
                  <p className="text-[11px] text-[#8E96A5] text-center py-2">
                    {isRtl
                      ? "لا توجد تحديثات حالياً — أضف أول عرض أو خبر ليبلغ بها العملاء."
                      : "No updates yet."}
                  </p>
                ) : (
                  <ul className="space-y-2 max-h-44 overflow-y-auto pr-1">
                    {config.updates.map((upd) => (
                      <li
                        key={upd.id}
                        className="flex items-start justify-between gap-2 p-2.5 rounded-xl bg-black/35 border border-sky-400/20"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-xs text-white leading-relaxed">{upd.text}</p>
                          <span className="text-[10px] text-[#8E96A5] tabular-nums">
                            {new Date(upd.createdAt).toLocaleString(
                              isRtl ? "ar-EG" : "en-US",
                              { dateStyle: "short", timeStyle: "short" }
                            )}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteUpdate(upd.id)}
                          className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-red-400 hover:bg-red-500/10 shrink-0"
                          aria-label={isRtl ? "حذف التحديث" : "Delete update"}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Extra Details & Tone Form */}
              <div className="rounded-2xl bg-[#0E1326] border border-white/12 p-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="space-y-1.5">
                    <span className="text-xs font-semibold text-[#CBD5E1]">
                      {isRtl ? "اسمك أو اسم النشاط" : "Your Name / Business"}
                    </span>
                    <input
                      type="text"
                      value={config.businessName}
                      onChange={(e) =>
                        setConfig((prev) => ({ ...prev, businessName: e.target.value }))
                      }
                      placeholder={isRtl ? "مثال: متجر النور" : "e.g., My Store"}
                      className="w-full min-h-[42px] rounded-xl bg-black/35 border border-white/12 focus:border-[#6366F1] px-3 text-sm text-white focus:outline-none"
                    />
                  </label>

                  <label className="space-y-1.5">
                    <span className="text-xs font-semibold text-[#CBD5E1]">
                      {isRtl ? "أسلوب خدمة العملاء" : "Reply Tone"}
                    </span>
                    <select
                      value={config.replyTone}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          replyTone: e.target.value as SocialConfigState["replyTone"],
                        }))
                      }
                      className="w-full min-h-[42px] rounded-xl bg-[#090D1A] border border-white/12 focus:border-[#6366F1] px-3 text-sm text-white focus:outline-none"
                    >
                      <option value="friendly">{isRtl ? "ودي ومحترم" : "Friendly"}</option>
                      <option value="professional">{isRtl ? "رسمي واحترافي" : "Professional"}</option>
                      <option value="sales">{isRtl ? "مبيعات وخدمة عملاء" : "Sales & Support"}</option>
                      <option value="brief">{isRtl ? "مختصر وسريع" : "Brief & Direct"}</option>
                    </select>
                  </label>
                </div>

                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-[#CBD5E1]">
                    {isRtl ? "تعليمات إضافية لخدمة العملاء" : "Extra Reply Instructions"}
                  </span>
                  <textarea
                    rows={2}
                    value={config.customInstructions}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        customInstructions: e.target.value,
                      }))
                    }
                    placeholder={
                      isRtl
                        ? "مثال: اطلب رقم التليفون والعنوان لتأكيد أي طلب..."
                        : "e.g., Ask for phone & address to confirm orders..."
                    }
                    className="w-full rounded-xl bg-black/35 border border-white/12 focus:border-[#6366F1] p-3 text-sm text-white focus:outline-none resize-none"
                  />
                </label>

                <label className="block space-y-1.5">
                  <span className="text-xs font-semibold text-[#CBD5E1]">
                    {isRtl ? "رسالة الترحيب / الغياب" : "Away / Greeting Note"}
                  </span>
                  <input
                    type="text"
                    value={config.awayMessage}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, awayMessage: e.target.value }))
                    }
                    placeholder={
                      isRtl
                        ? "مثال: أهلاً بك، سيتم الرد عليك فوراً..."
                        : "e.g., Hi! I'll respond shortly..."
                    }
                    className="w-full min-h-[42px] rounded-xl bg-black/35 border border-white/12 focus:border-[#6366F1] px-3 text-sm text-white focus:outline-none"
                  />
                </label>

                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() =>
                    saveConfig(
                      config,
                      isRtl ? "تم حفظ إعدادات ومجال شغلك بنجاح." : "Settings saved."
                    )
                  }
                  className="w-full min-h-[44px] rounded-xl luxury-gold-btn text-white text-xs font-bold inline-flex items-center justify-center gap-2 hover:brightness-110 disabled:opacity-40"
                >
                  {isSaving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{isRtl ? "حفظ الإعدادات ومجال الشغل" : "Save Business Info & Settings"}</span>
                </button>
              </div>

              {/* Live Read-First Test Simulator across all 4 platforms */}
              <div className="rounded-2xl bg-[#0E1326] border border-[#6366F1]/30 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-[#F1F5F9] flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#6366F1]" />
                    <span>
                      {isRtl
                        ? "جرّب دقة رد خدمة العملاء قبل التفعيل"
                        : "Test Customer Service Accuracy"}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        { id: "whatsapp", label: "WA" },
                        { id: "facebook", label: "FB" },
                        { id: "instagram", label: "IG" },
                        { id: "twitter", label: "X" },
                      ] as const
                    ).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setSimPlatform(p.id)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold ${
                          simPlatform === p.id
                            ? "bg-[#6366F1] text-white"
                            : "bg-white/5 text-[#9CA3AF]"
                        }`}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={simMessage}
                    onChange={(e) => setSimMessage(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        handleSimulate();
                      }
                    }}
                    placeholder={
                      isRtl
                        ? "اكتب رسالة عميل: السلام عليكم، في عروض النهاردة؟"
                        : "Type a customer message: Hi, any offers today?"
                    }
                    className="flex-1 min-h-[42px] rounded-xl bg-black/35 border border-white/12 px-3 text-sm text-white focus:outline-none focus:border-[#6366F1]"
                  />
                  <button
                    type="button"
                    disabled={isSimulating || !simMessage.trim() || !canActivateChannels}
                    onClick={handleSimulate}
                    className="min-h-[42px] px-4 rounded-xl bg-[#6366F1] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40 shrink-0"
                  >
                    {isSimulating ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>{isRtl ? "جرّب" : "Test"}</span>
                  </button>
                </div>
                {simReply && (
                  <div className="rounded-xl bg-emerald-500/10 border border-emerald-400/30 p-3 space-y-2">
                    {simSource && (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-[10px] font-bold text-emerald-200">
                        <Check className="w-3 h-3" />
                        <span>{formatSourceLabel(simSource)}</span>
                      </div>
                    )}
                    <div className="text-sm text-emerald-100 whitespace-pre-wrap leading-relaxed">
                      {simReply}
                    </div>
                  </div>
                )}
              </div>

              {/* Webhook Endpoint Info (no secrets or keys!) */}
              {webhookUrl && (
                <div className="rounded-2xl bg-[#0E1326] border border-white/12 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-[#A5B4FC]">
                      {isRtl ? "رابط الربط الرسمي (Webhook)" : "Official Webhook URL"}
                    </div>
                    <span
                      className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                        metaReady.webhookVerifyReady &&
                        (metaReady.whatsappServerReady || metaReady.facebookServerReady)
                          ? "bg-emerald-500/15 border-emerald-400/40 text-emerald-200"
                          : "bg-amber-500/15 border-amber-400/40 text-amber-200"
                      }`}
                    >
                      {metaReady.webhookVerifyReady &&
                      (metaReady.whatsappServerReady || metaReady.facebookServerReady)
                        ? isRtl
                          ? "متصل بـ Meta ✅"
                          : "Meta Live ✅"
                        : isRtl
                        ? "بانتظار إعداد Meta على الخادم"
                        : "Waiting for Meta Setup"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <code
                      dir="ltr"
                      className="flex-1 min-w-0 truncate rounded-xl bg-black/50 border border-white/10 px-3 py-2 text-[11px] text-[#CBD5E1]"
                    >
                      {webhookUrl}
                    </code>
                    <button
                      type="button"
                      onClick={copyWebhook}
                      className="min-h-[38px] px-3 rounded-xl border border-[#6366F1]/40 text-[#A5B4FC] text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                    >
                      {copiedWebhook ? (
                        <Check className="w-3.5 h-3.5" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedWebhook ? (isRtl ? "تم" : "Copied") : isRtl ? "نسخ" : "Copy"}</span>
                    </button>
                  </div>
                  {(!metaReady.webhookVerifyReady ||
                    !metaReady.whatsappServerReady ||
                    !metaReady.facebookServerReady) && (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-400/30 p-3 text-[11px] text-amber-100 leading-relaxed space-y-1">
                      <div className="font-bold">
                        {isRtl
                          ? "ليه الواتس والفيس لسه مش بيردوا لايف؟"
                          : "Why live WhatsApp & Facebook replies aren't firing yet:"}
                      </div>
                      <p>
                        {isRtl
                          ? "عشان Meta تقبل تبعت الرسائل للتطبيق ويرد لوحده، لازم تتضاف مفاتيح الربط الرسمية في إعدادات الخادم (Secrets): توكن التحقق وبيانات واتساب بيزنس / صفحة فيسبوك، وبعدها تتحط رابط الـ Webhook اللي فوق ده جوه Meta Developers وتفعّل الاشتراك في messages."
                          : "Meta requires your official server secrets (Verify Token + WhatsApp Cloud / Facebook Page tokens) plus pasting the HTTPS Webhook URL above into Meta Developers and subscribing to messages."}
                      </p>
                    </div>
                  )}
                  <p className="text-[11px] text-[#9CA3AF] leading-relaxed">
                    {isRtl
                      ? "لا نطلب كلمة مرور حساباتك أبداً. توصيل الرسائل الحية لحساباتك الحقيقية يتم بأمان عبر إعدادات المنصات الرسمية (Meta / X) على الخادم."
                      : "We never ask for passwords. Live message delivery connects securely via official platform APIs on the server."}
                  </p>
                </div>
              )}

              {/* One-Click Cancel & Disconnect */}
              <button
                type="button"
                disabled={isSaving}
                onClick={handleDisconnect}
                className="w-full min-h-[46px] rounded-2xl border border-red-400/40 bg-red-500/10 hover:bg-red-500/20 text-red-200 text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <PowerOff className="w-4 h-4" />
                <span>
                  {isRtl
                    ? "إلغاء الخدمة وإيقاف ربط جميع الحسابات"
                    : "Cancel Service & Disconnect All"}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
