import { useEffect, useRef, useState } from "react";
import { BellRing, Check, Loader2, Phone, ReceiptText, X } from "lucide-react";
import { authFetch, type AccountPaymentOrder } from "../lib/authClient";
import type { UiStrings } from "../lib/i18n";

interface OwnerApprovalAlertModalProps {
  pendingRequests: AccountPaymentOrder[];
  strings: UiStrings;
  onDecisionDone: (requestId: string, decision: "approved" | "rejected") => void;
  onSnooze: (requestId: string) => void;
}

function playSoftNotificationChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.14, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };
    playTone(660, 0, 0.16);
    playTone(880, 0.14, 0.24);
    window.setTimeout(() => {
      ctx.close().catch(() => {});
    }, 600);
  } catch {
    // Ignore audio autoplay blocks
  }
}

export function OwnerApprovalAlertModal({
  pendingRequests,
  strings,
  onDecisionDone,
  onSnooze,
}: OwnerApprovalAlertModalProps) {
  const isRtl = strings.dir === "rtl";
  const [busyDecision, setBusyDecision] = useState<"approved" | "rejected" | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const lastAlertedIdRef = useRef<string | null>(null);

  const current = pendingRequests[0];

  useEffect(() => {
    if (!current) {
      lastAlertedIdRef.current = null;
      return;
    }
    if (lastAlertedIdRef.current !== current.id) {
      lastAlertedIdRef.current = current.id;
      setErrorMsg("");
      playSoftNotificationChime();
    }
  }, [current]);

  if (!current) return null;

  const displayName = current.buyerName?.trim() || (isRtl ? "مستخدم جديد" : "New User");
  const displayPhone = current.buyerPhone?.trim() || current.senderPhone || "—";
  const showSeparateWallet =
    current.senderPhone && current.buyerPhone && current.senderPhone !== current.buyerPhone;

  const handleDecision = async (decision: "approved" | "rejected") => {
    if (!current.ownerHash || busyDecision) return;
    setBusyDecision(decision);
    setErrorMsg("");
    try {
      const res = await authFetch("/api/payments/admin-verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ownerHash: current.ownerHash,
          requestId: current.id,
          decision,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          data?.error ||
            (isRtl ? "تعذر حفظ القرار الآن، حاول مرة أخرى." : "Could not save decision.")
        );
      }
      onDecisionDone(current.id, decision);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isRtl
          ? "حدث خطأ غير متوقع."
          : "Unexpected error."
      );
    } finally {
      setBusyDecision(null);
    }
  };

  return (
    <div
      dir={strings.dir}
      className="fixed inset-0 z-[90] flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
      role="alertdialog"
      aria-modal="true"
      aria-label={isRtl ? "طلب تشغيل التطبيق لمستخدم جديد" : "New App Activation Request"}
    >
      <div className="w-full max-w-md rounded-3xl bg-gradient-to-b from-[#0E172A] to-[#080C18] border border-emerald-400/55 shadow-[0_0_50px_rgba(16,185,129,0.25)] overflow-hidden">
        {/* Alert Header */}
        <div className="px-5 py-4 bg-gradient-to-r from-emerald-500/20 via-cyan-500/15 to-indigo-500/20 border-b border-white/10 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/25 border border-emerald-400/50 text-emerald-200 flex items-center justify-center shrink-0">
              <BellRing className="w-5 h-5 animate-pulse" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold text-white truncate">
                {isRtl ? "رسالة جديدة لحساب المالك" : "New Owner Request"}
              </div>
              <div className="text-[11px] text-emerald-200/90 tabular-nums">
                {pendingRequests.length > 1
                  ? isRtl
                    ? `طلب 1 من ${pendingRequests.length} بانتظار قرارك`
                    : `1 of ${pendingRequests.length} pending requests`
                  : isRtl
                  ? `كود الطلب: #${current.shortCode || current.id.slice(-6).toUpperCase()}`
                  : `Order #${current.shortCode || current.id.slice(-6).toUpperCase()}`}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onSnooze(current.id)}
            className="min-h-[34px] px-2.5 rounded-lg bg-white/8 hover:bg-white/15 text-[#CBD5E1] text-[11px] font-semibold shrink-0"
          >
            {isRtl ? "لاحقاً" : "Later"}
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          {/* Big Clear Question */}
          <div className="text-center space-y-2 py-2">
            <h3 className="text-lg sm:text-xl font-extrabold text-white leading-snug">
              {isRtl
                ? `هل تريد تشغيل التطبيق لـ`
                : `Activate the app for`}
            </h3>
            <div className="text-xl sm:text-2xl font-black text-emerald-300 break-words">
              {displayName}
            </div>
            <div
              dir="ltr"
              className="inline-flex items-center gap-2 px-4 py-1.5 rounded-xl bg-black/50 border border-cyan-400/40 text-cyan-200 text-base font-extrabold tabular-nums select-all"
            >
              <Phone className="w-4 h-4 text-cyan-300 shrink-0" />
              <span>{displayPhone}</span>
            </div>
          </div>

          {/* All Request Details */}
          <div className="rounded-2xl bg-black/45 border border-white/10 p-3.5 space-y-1.5 text-xs text-[#CBD5E1]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#8E96A5] inline-flex items-center gap-1">
                <ReceiptText className="w-3.5 h-3.5" />
                {isRtl ? "المبلغ والمدة:" : "Plan:"}
              </span>
              <span className="font-bold text-white tabular-nums">
                {current.amountEgp} {isRtl ? "ج.م · شهر واحد (30 يوم)" : "EGP · 30 Days"}
              </span>
            </div>
            {showSeparateWallet && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#8E96A5]">{isRtl ? "محفظة التحويل:" : "Wallet:"}</span>
                <span dir="ltr" className="font-semibold text-emerald-200 tabular-nums">
                  {current.senderPhone}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#8E96A5]">{isRtl ? "رقم العملية:" : "Reference:"}</span>
              <span dir="ltr" className="font-semibold text-sky-200 tabular-nums">
                {current.transactionRef || "—"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#8E96A5]">{isRtl ? "كود الطلب:" : "Code:"}</span>
              <span className="font-bold text-cyan-200 tabular-nums">
                #{current.shortCode || current.id.slice(-6).toUpperCase()}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[#8E96A5]">{isRtl ? "الوقت:" : "Time:"}</span>
              <span className="tabular-nums">
                {new Date(current.createdAt).toLocaleString(
                  isRtl ? "ar-EG" : "en-US",
                  { dateStyle: "short", timeStyle: "short" }
                )}
              </span>
            </div>
            {current.note && (
              <div className="pt-1.5 mt-1.5 border-t border-white/10 text-[#E2E8F0]">
                <span className="text-[#8E96A5]">{isRtl ? "ملاحظة: " : "Note: "}</span>
                {current.note}
              </div>
            )}
          </div>

          {/* Receipt Preview if Uploaded */}
          {current.hasReceipt && current.receiptUrl && (
            <a
              href={current.receiptUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="block rounded-xl overflow-hidden border border-white/15 bg-black"
            >
              <img
                src={current.receiptUrl}
                alt={isRtl ? "صورة إيصال الدفع" : "Payment Receipt"}
                className="w-full max-h-48 object-contain"
              />
            </a>
          )}

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-red-500/15 border border-red-400/40 text-xs text-red-200 text-center">
              {errorMsg}
            </div>
          )}

          {/* YES / NO Big Action Buttons */}
          <div className="grid grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              disabled={Boolean(busyDecision)}
              onClick={() => void handleDecision("approved")}
              className="min-h-[52px] px-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-lg shadow-emerald-900/40 disabled:opacity-50 transition-all"
            >
              {busyDecision === "approved" ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <Check className="w-5 h-5 shrink-0" />
              )}
              <span>{isRtl ? "نعم (تشغيل شهر)" : "Yes (30 Days)"}</span>
            </button>

            <button
              type="button"
              disabled={Boolean(busyDecision)}
              onClick={() => void handleDecision("rejected")}
              className="min-h-[52px] px-3 rounded-2xl bg-red-600 hover:bg-red-500 text-white font-extrabold text-sm inline-flex items-center justify-center gap-2 shadow-lg shadow-red-900/40 disabled:opacity-50 transition-all"
            >
              {busyDecision === "rejected" ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <X className="w-5 h-5 shrink-0" />
              )}
              <span>{isRtl ? "لا (رفض)" : "No (Reject)"}</span>
            </button>
          </div>
          <p className="text-[11px] text-[#94A3B8] text-center leading-relaxed">
            {isRtl
              ? "لو دوست نعم: كل مميزات التطبيق هتشتغل عنده تلقائياً لمدة شهر واحد (30 يوم) وبعدها تقفل. لو دوست لا: مش هيشتغل عنده."
              : "Yes unlocks all features automatically for 30 days. No keeps the app locked."}
          </p>
        </div>
      </div>
    </div>
  );
}
