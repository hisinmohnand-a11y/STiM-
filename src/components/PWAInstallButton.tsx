import { useState } from "react";
import { Check, Copy, Download, ExternalLink, Smartphone, X } from "lucide-react";
import { useOnlineStatus, usePWAInstall } from "../hooks/usePWAInstall";
import type { UiStrings } from "../lib/i18n";

interface PWAInstallButtonProps {
  strings: UiStrings;
}

export function PWAInstallButton({ strings }: PWAInstallButtonProps) {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isInIframe,
    wantsAutoInstall,
    install,
  } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) {
    return null;
  }

  const standaloneInstallUrl =
    typeof window !== "undefined"
      ? `${window.location.origin}/?install=1`
      : "/?install=1";

  const handleClick = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (!accepted) {
        setShowGuide(true);
      }
      return;
    }
    setShowGuide(true);
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(
        typeof window !== "undefined" ? window.location.origin : ""
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="min-h-[40px] px-2.5 sm:px-3 rounded-xl luxury-gold-btn text-white text-xs font-bold inline-flex items-center gap-1.5 hover:brightness-110 transition-all whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#A5B4FC]"
        aria-label={strings.installApp}
        title={strings.installApp}
      >
        <Download className="w-3.5 h-3.5 shrink-0" />
        <span className="hidden sm:inline">{strings.installApp}</span>
      </button>

      {/* One-tap floating prompt when opened outside iframe with ?install=1 and native prompt is ready */}
      {wantsAutoInstall && isInstallable && !showGuide && (
        <div className="fixed top-20 inset-x-4 z-50 flex justify-center pointer-events-none">
          <div className="pointer-events-auto w-full max-w-md rounded-2xl luxury-surface border border-[#6366F1]/60 p-4 shadow-2xl flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src="/pwa-192x192.png"
                alt="STiM Ai"
                className="w-11 h-11 rounded-xl border border-[#6366F1]/50 shrink-0"
              />
              <div className="min-w-0">
                <div className="text-sm font-bold text-[#A5B4FC] truncate">
                  STiM Ai
                </div>
                <div className="text-xs text-[#CBD5E1]">
                  {strings.readyToInstallHint}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={handleClick}
              className="min-h-[42px] px-4 rounded-xl luxury-gold-btn text-white text-xs font-bold whitespace-nowrap shrink-0 hover:brightness-110 transition-all"
            >
              {strings.installNow}
            </button>
          </div>
        </div>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
          onClick={() => setShowGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl luxury-surface border border-[#6366F1]/45 p-5 shadow-2xl space-y-4 text-[#E2E8F0]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <img
                  src="/pwa-192x192.png"
                  alt="STiM Ai"
                  className="w-11 h-11 rounded-xl border border-[#6366F1]/45 object-cover"
                />
                <h3 className="text-base font-bold text-[#A5B4FC]">
                  {strings.installModalTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white hover:bg-white/10"
                aria-label={strings.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isInIframe && (
              <div className="space-y-2">
                <a
                  href={standaloneInstallUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[44px] px-4 rounded-xl luxury-gold-btn text-white text-sm font-bold flex items-center justify-center gap-2 hover:brightness-110 transition-all"
                >
                  <ExternalLink className="w-4 h-4 shrink-0" />
                  <span>{strings.openExternalInstall}</span>
                </a>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="w-full min-h-[40px] px-4 rounded-xl bg-[#030408] border border-[#CBD5E1]/20 text-xs font-semibold text-[#CBD5E1] hover:border-[#6366F1]/60 hover:text-[#A5B4FC] flex items-center justify-center gap-2 transition-colors"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#6366F1]" />
                      <span>{strings.copiedLink}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-[#6366F1]" />
                      <span>{strings.copyLink}</span>
                    </>
                  )}
                </button>
              </div>
            )}

            <div className="rounded-xl bg-[#030408]/85 border border-[#CBD5E1]/15 p-3.5 text-sm leading-relaxed whitespace-pre-line text-[#CBD5E1] flex items-start gap-2.5">
              <Smartphone className="w-4 h-4 text-[#6366F1] shrink-0 mt-1" />
              <span>
                {isIOS ? strings.installIOSDesc : strings.installAndroidDesc}
              </span>
            </div>

            {!isInIframe && (
              <button
                type="button"
                onClick={handleCopy}
                className="w-full min-h-[40px] px-4 rounded-xl bg-[#030408] border border-[#CBD5E1]/20 text-xs font-semibold text-[#CBD5E1] hover:border-[#6366F1]/60 hover:text-[#A5B4FC] flex items-center justify-center gap-2 transition-colors"
              >
                {copied ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#6366F1]" />
                    <span>{strings.copiedLink}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#6366F1]" />
                    <span>{strings.copyLink}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}

export function OfflineIndicator({ strings }: { strings: UiStrings }) {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed bottom-20 start-4 z-40 flex items-center gap-2 rounded-xl bg-[#0B1022]/95 border border-[#6366F1]/50 px-3 py-1.5 text-xs font-medium text-[#A5B4FC] shadow-lg backdrop-blur-md">
      <span className="h-2 w-2 rounded-full bg-[#6366F1] animate-pulse" />
      <span>{strings.offlineNotice}</span>
    </div>
  );
}
