import { useEffect, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  FolderDown,
  Globe,
  Loader2,
  MessageCircle,
  Share2,
  X,
} from "lucide-react";
import { authFetch } from "../lib/authClient";
import type { UiStrings } from "../lib/i18n";
import type { SavedAppItem } from "../types/stimai";

interface AppShareModalProps {
  open: boolean;
  appItem: SavedAppItem | null;
  strings: UiStrings;
  onClose: () => void;
  onAppPublished?: (updated: SavedAppItem) => void;
}

function buildSafeFileName(title: string): string {
  const clean = title
    .replace(/[^\p{L}\p{N}_-]+/gu, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 42);
  return `${clean || "stimai-app"}.html`;
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

async function copyTextSafe(text: string): Promise<boolean> {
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
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}

export function AppShareModal({
  open,
  appItem,
  strings,
  onClose,
  onAppPublished,
}: AppShareModalProps) {
  const [publishedUrl, setPublishedUrl] = useState<string>("");
  const [isPublishing, setIsPublishing] = useState(false);
  const [publishError, setPublishError] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    if (!open || !appItem) return;
    const isFresh =
      Boolean(appItem.publishedUrl) &&
      appItem.publishedAt === appItem.updatedAt &&
      isSafeHttpUrl(appItem.publishedUrl || "");
    setPublishedUrl(isFresh ? appItem.publishedUrl || "" : "");
    setPublishError("");
    setCopiedLink(false);
    setCopiedCode(false);
    setSavedNotice(false);
  }, [open, appItem]);

  if (!open || !appItem) return null;

  const canShareHtmlFile = (() => {
    try {
      if (typeof navigator.canShare !== "function") return false;
      const testFile = new File([appItem.html], buildSafeFileName(appItem.title), {
        type: "text/html",
      });
      return navigator.canShare({ files: [testFile] });
    } catch {
      return false;
    }
  })();

  const handlePublish = async () => {
    if (isPublishing) return;
    setIsPublishing(true);
    setPublishError("");
    try {
      const res = await authFetch("/api/publish-app", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          html: appItem.html,
          title: appItem.title,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.shareUrl || !isSafeHttpUrl(String(data.shareUrl))) {
        throw new Error(data?.error || strings.appPublishError);
      }
      const nextUrl = String(data.shareUrl);
      setPublishedUrl(nextUrl);
      onAppPublished?.({
        ...appItem,
        publishedUrl: nextUrl,
        publishedAt: appItem.updatedAt,
        publishedId: typeof data.id === "string" ? data.id : appItem.publishedId,
        deleteToken: typeof data.deleteToken === "string" ? data.deleteToken : appItem.deleteToken,
      });
    } catch (err) {
      setPublishError(
        err instanceof Error && err.message ? err.message : strings.appPublishError
      );
    } finally {
      setIsPublishing(false);
    }
  };

  const handleCopyLink = async () => {
    if (!publishedUrl) return;
    const ok = await copyTextSafe(publishedUrl);
    if (ok) {
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    }
  };

  const handleCopyProject = async () => {
    const ok = await copyTextSafe(appItem.html);
    if (ok) {
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 1800);
    }
  };

  const handleSaveToFileManager = async () => {
    const fileName = buildSafeFileName(appItem.title);
    const win = window as unknown as {
      showSaveFilePicker?: (opts: Record<string, unknown>) => Promise<{
        createWritable: () => Promise<{
          write: (data: Blob | string) => Promise<void>;
          close: () => Promise<void>;
        }>;
      }>;
    };

    try {
      if (typeof win.showSaveFilePicker === "function") {
        const handle = await win.showSaveFilePicker({
          suggestedName: fileName,
          types: [
            {
              description: "HTML App",
              accept: { "text/html": [".html"] },
            },
          ],
        });
        const writable = await handle.createWritable();
        await writable.write(appItem.html);
        await writable.close();
        setSavedNotice(true);
        setTimeout(() => setSavedNotice(false), 2200);
        return;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }
      // Fall back to standard download below
    }

    const blob = new Blob([appItem.html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2200);
  };

  const handleShareNativeFile = async () => {
    try {
      const file = new File([appItem.html], buildSafeFileName(appItem.title), {
        type: "text/html",
      });
      await navigator.share({
        title: appItem.title,
        text: `${appItem.title} — STiM Ai`,
        files: [file],
      });
    } catch {
      // User canceled share dialog
    }
  };

  const whatsappHref = publishedUrl
    ? `https://wa.me/?text=${encodeURIComponent(
        `${appItem.title}\n${publishedUrl}`
      )}`
    : "";

  return (
    <div
      dir={strings.dir}
      className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={strings.appShareTitle}
    >
      <div className="relative w-full max-w-md rounded-2xl bg-[#0B1020] border border-[#6366F1]/40 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl luxury-gold-btn text-white flex items-center justify-center shrink-0">
              <Share2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-[#A5B4FC] truncate">
                {strings.appShareTitle}
              </h3>
              <p className="text-xs text-[#A5AEBD] truncate">{appItem.title}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-[#94A3B8] hover:text-[#38BDF8] hover:bg-white/5 transition-colors shrink-0"
            aria-label={strings.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-3">
          {/* 1. Publish Live Link */}
          {!publishedUrl ? (
            <button
              type="button"
              onClick={handlePublish}
              disabled={isPublishing}
              className="w-full min-h-[48px] px-4 rounded-xl luxury-gold-btn text-white font-bold text-sm inline-flex items-center justify-center gap-2 hover:brightness-110 disabled:opacity-60 transition-all"
            >
              {isPublishing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{strings.appPublishing}</span>
                </>
              ) : (
                <>
                  <Globe className="w-4 h-4" />
                  <span>{strings.appPublishBtn}</span>
                </>
              )}
            </button>
          ) : (
            <div className="p-3 rounded-xl bg-[#131722] border border-[#6366F1]/40 space-y-2.5">
              <div className="text-xs font-semibold text-[#A5B4FC]">
                {strings.appPublishedReady}
              </div>
              <div
                dir="ltr"
                className="px-3 py-2 rounded-lg bg-black/50 border border-white/10 text-xs text-[#CBD5E1] truncate font-mono"
              >
                {publishedUrl}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#6366F1]/15 border border-[#6366F1]/45 text-xs font-semibold text-[#A5B4FC] hover:bg-[#6366F1]/25 inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  {copiedLink ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{strings.copiedLink}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>{strings.copyLink}</span>
                    </>
                  )}
                </button>
                <a
                  href={publishedUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 min-h-[38px] px-3 rounded-lg luxury-surface border border-white/15 text-xs font-semibold text-[#E2E8F0] hover:border-[#6366F1]/60 inline-flex items-center justify-center gap-1.5 transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#6366F1]" />
                  <span>{strings.appOpenLink}</span>
                </a>
              </div>
            </div>
          )}

          {publishError && (
            <div className="p-2.5 rounded-xl border border-indigo-400/35 bg-indigo-500/10 text-xs text-sky-200">
              {publishError}
            </div>
          )}

          {/* 2. Send on WhatsApp */}
          {publishedUrl ? (
            <a
              href={whatsappHref}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full min-h-[46px] px-4 rounded-xl bg-[#1E8E4E] hover:bg-[#22A359] text-white font-bold text-sm inline-flex items-center justify-center gap-2 transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span>{strings.appWhatsappSendNow}</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={handlePublish}
              disabled={isPublishing}
              className="w-full min-h-[46px] px-4 rounded-xl bg-[#166534]/85 hover:bg-[#1E8E4E] border border-emerald-400/35 text-emerald-50 font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
            >
              {isPublishing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <MessageCircle className="w-4 h-4" />
              )}
              <span>
                {isPublishing ? strings.appPublishing : strings.appWhatsappPrepare}
              </span>
            </button>
          )}

          {canShareHtmlFile && (
            <button
              type="button"
              onClick={handleShareNativeFile}
              className="w-full min-h-[42px] px-4 rounded-xl luxury-surface border border-emerald-400/30 text-emerald-200 font-semibold text-xs inline-flex items-center justify-center gap-2 hover:border-emerald-400/60 transition-colors"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>{strings.appWhatsappShareFile}</span>
            </button>
          )}

          {/* 3. Copy Project & 4. Save to File Manager */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleCopyProject}
              className="min-h-[44px] px-3 rounded-xl luxury-surface border border-[#CBD5E1]/20 hover:border-[#6366F1]/65 text-xs font-semibold text-[#E2E8F0] inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              {copiedCode ? (
                <>
                  <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="truncate">{strings.appCopyProjectDone}</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4 text-[#6366F1] shrink-0" />
                  <span className="truncate">{strings.appCopyProjectBtn}</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={handleSaveToFileManager}
              className="min-h-[44px] px-3 rounded-xl luxury-surface border border-[#CBD5E1]/20 hover:border-[#6366F1]/65 text-xs font-semibold text-[#E2E8F0] inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              {savedNotice ? (
                <>
                  <Check className="w-4 h-4 text-emerald-400 shrink-0" />
                  <span className="truncate">{strings.appSaveFilesDone}</span>
                </>
              ) : (
                <>
                  <FolderDown className="w-4 h-4 text-[#6366F1] shrink-0" />
                  <span className="truncate">{strings.appSaveFilesBtn}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Click outside to close */}
      <button
        type="button"
        onClick={onClose}
        className="fixed inset-0 -z-10 cursor-default"
        aria-label={strings.close}
      />
    </div>
  );
}
