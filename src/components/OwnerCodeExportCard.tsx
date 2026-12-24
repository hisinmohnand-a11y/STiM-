import { useState } from "react";
import { Check, Code2, Copy, Download, FileText, Loader2 } from "lucide-react";
import { authFetch } from "../lib/authClient";

interface OwnerCodeExportCardProps {
  isRtl: boolean;
  onHidden: () => void;
  onStatus?: (message: string) => void;
  onError?: (message: string) => void;
}

function escapeHtmlSafe(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function triggerBlobDownload(content: string, mimeType: string, filename: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

async function copyLargeText(text: string): Promise<boolean> {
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
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    ta.style.top = "0";
    ta.style.left = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export function OwnerCodeExportCard({
  isRtl,
  onHidden,
  onStatus,
  onError,
}: OwnerCodeExportCardProps) {
  const [copying, setCopying] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [downloadingDoc, setDownloadingDoc] = useState(false);
  const [copiedJustNow, setCopiedJustNow] = useState(false);
  const [localError, setLocalError] = useState("");

  const fetchCodeBundle = async (): Promise<{ text: string; fileCount: number } | null> => {
    const res = await authFetch("/api/owner/export-code-bundle");
    const data = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      text?: string;
      fileCount?: number;
      error?: string;
    };
    if (res.status === 410) {
      onHidden();
      return null;
    }
    if (!res.ok || !data.text) {
      throw new Error(
        data.error ||
          (isRtl
            ? "تعذر جلب كود التطبيق — تأكد من تسجيل الدخول بحساب المالك."
            : "Could not fetch app source code.")
      );
    }
    return { text: data.text, fileCount: data.fileCount || 0 };
  };

  const handleCopyAndHide = async () => {
    if (copying) return;
    setCopying(true);
    setLocalError("");
    try {
      const bundle = await fetchCodeBundle();
      if (!bundle) return;

      const copied = await copyLargeText(bundle.text);
      if (!copied) {
        triggerBlobDownload(
          bundle.text,
          "text/plain;charset=utf-8",
          "stimai-full-source.txt"
        );
        throw new Error(
          isRtl
            ? "المتصفح منع النسخ التلقائي لحجم الكود الكبير — تم تحميل ملف stimai-full-source.txt تلقائياً! افتحه وانسخه كاملاً."
            : "Clipboard blocked by browser for large text — downloaded stimai-full-source.txt instead."
        );
      }

      setCopiedJustNow(true);
      await authFetch("/api/owner/hide-code-export", { method: "POST" }).catch(() => {});
      onStatus?.(
        isRtl
          ? `تم نسخ كود التطبيق كامل (${bundle.fileCount} ملف) وإخفاؤه من التطبيق نهائياً!`
          : `Full app source code copied and permanently hidden from the app!`
      );
      window.setTimeout(() => {
        onHidden();
      }, 900);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : isRtl
          ? "حدث خطأ أثناء نسخ الكود."
          : "Error copying code.";
      setLocalError(msg);
      onError?.(msg);
    } finally {
      setCopying(false);
    }
  };

  const handleDownloadPrintableDoc = async () => {
    if (downloadingDoc) return;
    setDownloadingDoc(true);
    setLocalError("");
    try {
      const bundle = await fetchCodeBundle();
      if (!bundle) return;

      const printableHtml = `<!doctype html>
<html lang="ar" dir="ltr">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>STiMAi Full Source Code (${bundle.fileCount} files)</title>
<style>
  body { margin: 0; padding: 24px; background: #ffffff; color: #0f172a; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 11px; line-height: 1.45; }
  .toolbar { position: sticky; top: 0; background: #0b1020; color: #f8fafc; padding: 12px 16px; border-radius: 10px; margin-bottom: 16px; display: flex; align-items: center; justify-content: space-between; gap: 12px; font-family: system-ui, sans-serif; }
  .btn { background: #10b981; color: #fff; border: 0; border-radius: 8px; padding: 8px 14px; font-weight: 700; cursor: pointer; font-size: 12px; }
  pre { white-space: pre-wrap; word-break: break-word; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 16px; }
  @media print { .toolbar { display: none; } body { padding: 0; font-size: 9px; } pre { border: 0; background: #fff; padding: 0; } }
</style>
</head>
<body>
  <div class="toolbar">
    <strong>STiMAi — Full Source Code (${bundle.fileCount} files)</strong>
    <button class="btn" onclick="window.print()">حفظ كـ PDF / Print</button>
  </div>
  <pre>${escapeHtmlSafe(bundle.text)}</pre>
</body>
</html>`;

      triggerBlobDownload(
        printableHtml,
        "text/html;charset=utf-8",
        "stimai-full-source-pdf.html"
      );
      onStatus?.(
        isRtl
          ? "تم تحميل ملف الكود الجاهز للحفظ كـ PDF (stimai-full-source-pdf.html) — افتحه واضغط حفظ كـ PDF!"
          : "Downloaded printable PDF-ready HTML file!"
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : isRtl
          ? "تعذر تجهيز ملف الكود حالياً."
          : "Could not export file.";
      setLocalError(msg);
      onError?.(msg);
    } finally {
      setDownloadingDoc(false);
    }
  };

  const handleDownloadZip = async () => {
    if (downloadingZip) return;
    setDownloadingZip(true);
    setLocalError("");
    try {
      const res = await authFetch("/api/owner/export-code");
      if (res.status === 410) {
        onHidden();
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(
          data?.error ||
            (isRtl ? "تعذر تحميل ملف ZIP حالياً." : "Could not download ZIP.")
        );
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "stimai-full-source.zip";
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      onStatus?.(
        isRtl
          ? "تم تحميل كود التطبيق بالكامل (stimai-full-source.zip)!"
          : "Full source code ZIP downloaded!"
      );
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : isRtl
          ? "تعذر تحميل الكود حالياً."
          : "Download failed.";
      setLocalError(msg);
      onError?.(msg);
    } finally {
      setDownloadingZip(false);
    }
  };

  return (
    <div className="rounded-2xl bg-gradient-to-br from-indigo-500/18 via-cyan-500/12 to-purple-600/18 border border-cyan-400/50 p-3.5 space-y-2.5">
      <div className="flex items-start gap-2.5">
        <div className="w-8 h-8 rounded-lg bg-cyan-500/20 border border-cyan-400/40 text-cyan-200 flex items-center justify-center shrink-0">
          <Code2 className="w-4 h-4" />
        </div>
        <div className="min-w-0 space-y-0.5">
          <div className="text-xs font-extrabold text-white">
            {isRtl ? "كود التطبيق الكامل (للمالك فقط — مرة واحدة)" : "Full App Code (Owner One-Time)"}
          </div>
          <p className="text-[11px] text-cyan-100/90 leading-snug">
            {isRtl
              ? "أول ما تضغط «نسخ الكود كامل»، هيتنسخ عندك فوراً وهيختفي من التطبيق. (المفاتيح السرية تبقى آمنة في Settings → Secrets ولا تُضمّن بالكود)."
              : "Tapping Copy copies all source files and permanently hides this card. Secrets stay safe in Settings → Secrets."}
          </p>
        </div>
      </div>

      {localError && (
        <div className="text-[11px] text-amber-100 bg-amber-500/15 border border-amber-400/35 rounded-lg px-2.5 py-1.5 leading-snug">
          {localError}
        </div>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={copying || copiedJustNow}
          onClick={() => void handleCopyAndHide()}
          className="flex-1 min-w-[140px] min-h-[38px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-60 transition-colors"
        >
          {copying ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          ) : copiedJustNow ? (
            <Check className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <Copy className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>
            {copiedJustNow
              ? isRtl
                ? "تم النسخ! جاري الإخفاء..."
                : "Copied! Hiding..."
              : isRtl
              ? "نسخ الكود كامل"
              : "Copy Full Code"}
          </span>
        </button>

        <button
          type="button"
          disabled={downloadingDoc || copying}
          onClick={() => void handleDownloadPrintableDoc()}
          className="min-h-[38px] px-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/45 text-sky-100 text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors shrink-0"
        >
          {downloadingDoc ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          ) : (
            <FileText className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{isRtl ? "ملف / PDF" : "PDF"}</span>
        </button>

        <button
          type="button"
          disabled={downloadingZip || copying}
          onClick={() => void handleDownloadZip()}
          className="min-h-[38px] px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/20 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors shrink-0"
        >
          {downloadingZip ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
          ) : (
            <Download className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>ZIP</span>
        </button>
      </div>
    </div>
  );
}
