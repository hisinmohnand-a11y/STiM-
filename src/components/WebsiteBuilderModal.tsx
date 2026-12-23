import { useCallback, useEffect, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  ExternalLink,
  Eye,
  FolderDown,
  FolderOpen,
  Globe,
  Loader2,
  MessageCircle,
  Monitor,
  Plus,
  Rocket,
  Smartphone,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { authFetch } from "../lib/authClient";
import type { UiStrings } from "../lib/i18n";
import { deleteAppById, getAllApps, saveAppItem } from "../lib/vaultDb";
import type { LanguageCode, SavedAppItem } from "../types/stimai";

interface WebsiteBuilderModalProps {
  open: boolean;
  onClose: () => void;
  language: LanguageCode;
  strings: UiStrings;
  initialSiteId?: string | null;
  onSiteSaved?: (item: SavedAppItem) => void;
  onSiteDeleted?: (id: string) => void;
}

type SiteTab = "preview" | "publish" | "code" | "saved";
type DeviceView = "desktop" | "mobile";

const CATEGORIES_AR = [
  "شركة / خدمات",
  "متجر إلكتروني",
  "مطعم / كافيه",
  "بورتفوليو شخصي",
  "عيادة / طبيب",
  "تعليم / كورسات",
  "مدونة / مقالات",
  "صفحة هبوط",
];

const CATEGORIES_EN = [
  "Business / Agency",
  "E-Commerce Store",
  "Restaurant / Cafe",
  "Personal Portfolio",
  "Medical Clinic",
  "Courses / Education",
  "Blog / Magazine",
  "Landing Page",
];

const QUICK_SITES_AR = [
  "موقع شركة تسويق رقمي فخم بالألوان الداكنة والذهبية مع قائمة خدمات وطلب عرض سعر",
  "موقع متجر عطور فاخرة يعرض المنتجات والأسعار والتقييمات ونموذج طلب",
  "موقع عيادة أسنان حديثة يشرح التخصصات والأطباء وحجز موعد",
  "موقع بورتفوليو لمصمم جرافيك يعرض معرض الأعمال والتواصل السريع",
];

const QUICK_SITES_EN = [
  "Luxury digital marketing agency website with services, stats & quote form",
  "Modern perfume boutique website showcasing signature scents & pricing",
  "Dental clinic website with treatments, doctors & appointment form",
  "Graphic designer portfolio website with project showcase & contact form",
];

function createSiteId(): string {
  return `site_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function isSafeHttpUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

async function copySafe(text: string): Promise<boolean> {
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

export function WebsiteBuilderModal({
  open,
  onClose,
  language,
  strings,
  initialSiteId,
  onSiteSaved,
  onSiteDeleted,
}: WebsiteBuilderModalProps) {
  const [siteName, setSiteName] = useState("");
  const [category, setCategory] = useState("");
  const [prompt, setPrompt] = useState("");
  const [seoOpen, setSeoOpen] = useState(false);
  const [seoDescription, setSeoDescription] = useState("");
  const [seoKeywords, setSeoKeywords] = useState("");
  const [customSlug, setCustomSlug] = useState("");
  const [googleVerification, setGoogleVerification] = useState("");

  const [activeSite, setActiveSite] = useState<SavedAppItem | null>(null);
  const [savedSites, setSavedSites] = useState<SavedAppItem[]>([]);
  const [tab, setTab] = useState<SiteTab>("preview");
  const [deviceView, setDeviceView] = useState<DeviceView>("desktop");

  const [isBuilding, setIsBuilding] = useState(false);
  const [progressChars, setProgressChars] = useState(0);
  const [isPublishing, setIsPublishing] = useState(false);
  const [errorText, setErrorText] = useState("");

  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedSitemap, setCopiedSitemap] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);

  const loadSites = useCallback(async () => {
    try {
      const list = await getAllApps();
      const sites = list.filter((a) => a.kind === "website");
      setSavedSites(sites);
      if (initialSiteId) {
        const match = sites.find((s) => s.id === initialSiteId) || null;
        setActiveSite(match);
        if (match) {
          setSiteName(match.title);
          setSeoDescription(match.seoDescription || "");
          setSeoKeywords(match.seoKeywords || "");
          setTab("preview");
        }
      } else {
        setActiveSite(null);
      }
    } catch {
      // Ignore IndexedDB error
    }
  }, [initialSiteId]);

  useEffect(() => {
    if (open) {
      loadSites();
      setErrorText("");
    }
  }, [open, loadSites]);

  if (!open) return null;

  const isRtl = strings.dir === "rtl";
  const categories = isRtl ? CATEGORIES_AR : CATEGORIES_EN;
  const quickSites = isRtl ? QUICK_SITES_AR : QUICK_SITES_EN;
  const isEditing = Boolean(activeSite?.html);

  const seoChecks = activeSite
    ? [
        {
          label: isRtl ? "عنوان الصفحة (Title)" : "Page Title (<title>)",
          ok: /<title[^>]*>[^<]{5,}<\/title>/i.test(activeSite.html),
        },
        {
          label: isRtl ? "وصف جوجل (Meta Description)" : "Meta Description",
          ok:
            /<meta\s+name=["']description["']/i.test(activeSite.html) ||
            Boolean(seoDescription.trim()),
        },
        {
          label: isRtl ? "كلمات مفتاحية (Keywords)" : "SEO Keywords",
          ok:
            /<meta\s+name=["']keywords["']/i.test(activeSite.html) ||
            Boolean(seoKeywords.trim()),
        },
        {
          label: isRtl ? "جاهز للهاتف والكمبيوتر" : "Mobile Responsive",
          ok: /name=["']viewport["']/i.test(activeSite.html),
        },
        {
          label: isRtl ? "بيانات جوجل المنظمة (JSON-LD)" : "Schema.org JSON-LD",
          ok: /application\/ld\+json/i.test(activeSite.html),
        },
        {
          label: isRtl ? "مفتوح لفهرسة جوجل (index, follow)" : "Indexable by Google",
          ok: /robots/i.test(activeSite.html) || Boolean(activeSite.publishedUrl),
        },
      ]
    : [];

  const handleBuildWebsite = async (overridePrompt?: string) => {
    const cleanPrompt = (overridePrompt ?? prompt).trim();
    if (!cleanPrompt || isBuilding) return;

    setIsBuilding(true);
    setProgressChars(0);
    setErrorText("");
    setTab("preview");

    try {
      const res = await authFetch("/api/build-website", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: cleanPrompt,
          siteName: siteName.trim(),
          category,
          seoDescription: seoDescription.trim(),
          seoKeywords: seoKeywords.trim(),
          previousHtml: activeSite?.html || "",
          language,
        }),
      });

      if (!res.ok || !res.body) {
        const errJson = await res.json().catch(() => ({}));
        throw new Error(
          errJson?.error || (isRtl ? "تعذر تصميم الموقع حالياً." : "Failed to build website.")
        );
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let builtHtml = "";
      let builtTitle = "";
      let builtDesc = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() || "";

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith("data:")) continue;
          const jsonStr = line.slice(5).trim();
          if (!jsonStr) continue;
          try {
            const evt = JSON.parse(jsonStr);
            if (evt.type === "progress" && typeof evt.chars === "number") {
              setProgressChars(evt.chars);
            } else if (evt.type === "done" && evt.html) {
              builtHtml = evt.html;
              builtTitle = evt.title || siteName.trim() || cleanPrompt.slice(0, 42);
              builtDesc = evt.description || seoDescription.trim();
            } else if (evt.type === "error") {
              throw new Error(evt.message || "تعذر إنشاء الموقع.");
            }
          } catch (innerErr) {
            if (innerErr instanceof Error && !innerErr.message.includes("JSON")) {
              throw innerErr;
            }
          }
        }
      }

      if (!builtHtml) {
        throw new Error(
          isRtl
            ? "لم يتم استلام كود الموقع، يرجى المحاولة مرة أخرى."
            : "No website HTML received, please try again."
        );
      }

      const now = Date.now();
      const nextItem: SavedAppItem = {
        id: activeSite?.id || createSiteId(),
        title: builtTitle,
        prompt: cleanPrompt,
        html: builtHtml,
        createdAt: activeSite?.createdAt || now,
        updatedAt: now,
        kind: "website",
        seoDescription: builtDesc,
        seoKeywords: seoKeywords.trim(),
      };

      await saveAppItem(nextItem).catch(() => {});
      setActiveSite(nextItem);
      setSiteName(builtTitle);
      if (builtDesc && !seoDescription.trim()) setSeoDescription(builtDesc);
      setPrompt("");
      setSavedSites((prev) => {
        const rest = prev.filter((s) => s.id !== nextItem.id);
        return [nextItem, ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
      });
      onSiteSaved?.(nextItem);
    } catch (err) {
      setErrorText(
        err instanceof Error
          ? err.message
          : isRtl
          ? "حدث خطأ غير متوقع أثناء بناء الموقع."
          : "Unexpected error building website."
      );
    } finally {
      setIsBuilding(false);
    }
  };

  const handlePublishToGoogle = async () => {
    if (!activeSite || isPublishing) return;
    setIsPublishing(true);
    setErrorText("");

    try {
      const res = await authFetch("/api/publish-website", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          html: activeSite.html,
          title: siteName.trim() || activeSite.title,
          seoDescription: seoDescription.trim() || activeSite.seoDescription || "",
          seoKeywords: seoKeywords.trim() || activeSite.seoKeywords || "",
          customSlug: customSlug.trim(),
          googleVerification: googleVerification.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.shareUrl || !isSafeHttpUrl(String(data.shareUrl))) {
        throw new Error(data?.error || strings.appPublishError);
      }

      const updated: SavedAppItem = {
        ...activeSite,
        title: siteName.trim() || activeSite.title,
        seoDescription: seoDescription.trim() || activeSite.seoDescription,
        seoKeywords: seoKeywords.trim() || activeSite.seoKeywords,
        publishedUrl: String(data.shareUrl),
        publishedAt: activeSite.updatedAt,
        siteSlug: String(data.slug || ""),
        sitemapUrl: isSafeHttpUrl(String(data.sitemapUrl || ""))
          ? String(data.sitemapUrl)
          : data.slug
          ? `${window.location.origin}/sitemap/${String(data.slug)}.xml`
          : undefined,
        deleteToken:
          typeof data.deleteToken === "string"
            ? data.deleteToken
            : activeSite.deleteToken,
      };

      await saveAppItem(updated).catch(() => {});
      setActiveSite(updated);
      setSavedSites((prev) => {
        const rest = prev.filter((s) => s.id !== updated.id);
        return [updated, ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
      });
      onSiteSaved?.(updated);
      setTab("publish");
    } catch (err) {
      setErrorText(
        err instanceof Error ? err.message : strings.appPublishError
      );
    } finally {
      setIsPublishing(false);
    }
  };

  const handleSaveToFiles = async (item: SavedAppItem) => {
    const safeName =
      `${item.title.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 40) || "website"}.html`;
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
          suggestedName: safeName,
          types: [{ description: "HTML Website", accept: { "text/html": [".html"] } }],
        });
        const w = await handle.createWritable();
        await w.write(item.html);
        await w.close();
        setSavedNotice(true);
        setTimeout(() => setSavedNotice(false), 2000);
        return;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
    }

    const blob = new Blob([item.html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = safeName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2000);
  };

  const handleDeleteSite = async (id: string) => {
    await deleteAppById(id).catch(() => {});
    setSavedSites((prev) => prev.filter((s) => s.id !== id));
    if (activeSite?.id === id) {
      setActiveSite(null);
      setSiteName("");
      setSeoDescription("");
      setSeoKeywords("");
    }
    onSiteDeleted?.(id);
  };

  const handleNewSite = () => {
    if (isBuilding) return;
    setActiveSite(null);
    setSiteName("");
    setCategory("");
    setPrompt("");
    setSeoDescription("");
    setSeoKeywords("");
    setCustomSlug("");
    setErrorText("");
    setTab("preview");
  };

  const progressPct = Math.min(96, Math.round((progressChars / 11000) * 100));
  const publishedUrl =
    activeSite?.publishedUrl && isSafeHttpUrl(activeSite.publishedUrl)
      ? activeSite.publishedUrl
      : "";
  const sitemapUrl =
    activeSite?.sitemapUrl && isSafeHttpUrl(activeSite.sitemapUrl)
      ? activeSite.sitemapUrl
      : "";
  const waHref = publishedUrl
    ? `https://wa.me/?text=${encodeURIComponent(
        `${activeSite?.title || "STiM Ai Website"}\n${publishedUrl}`
      )}`
    : "";

  return (
    <div
      dir={strings.dir}
      className="fixed inset-0 z-50 flex flex-col bg-[#030408]/98 backdrop-blur-xl"
      role="dialog"
      aria-modal="true"
      aria-label={strings.websiteBuilderTitle}
    >
      {/* Header */}
      <header className="h-14 shrink-0 px-3 sm:px-5 flex items-center justify-between border-b border-[#6366F1]/25 bg-[#070A16]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-cyan-400 via-[#3B82F6] to-purple-600 text-white flex items-center justify-center shrink-0">
            <Globe className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-[#A5B4FC] truncate">
              {strings.websiteBuilderTitle}
            </h2>
            {activeSite && (
              <p className="text-[11px] text-[#A8B0BE] truncate">
                {activeSite.title}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {activeSite && (
            <>
              <button
                type="button"
                onClick={handleNewSite}
                disabled={isBuilding}
                className="min-h-[36px] px-2.5 rounded-lg luxury-surface border border-[#CBD5E1]/20 text-xs font-semibold text-[#E2E8F0] hover:border-[#6366F1]/70 inline-flex items-center gap-1 disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5 text-[#6366F1]" />
                <span className="hidden sm:inline">
                  {isRtl ? "موقع جديد" : "New Site"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setTab("publish")}
                className="min-h-[36px] px-3 rounded-lg luxury-gold-btn text-white text-xs font-bold hover:brightness-110 inline-flex items-center gap-1.5"
              >
                <Rocket className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{strings.websitePublishTab}</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-full border border-[#CBD5E1]/20 bg-[#10162C] text-[#E2E8F0] hover:border-[#6366F1]/60 hover:text-[#38BDF8] transition-colors"
            aria-label={strings.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Stage */}
        <section className="flex-1 min-h-0 flex flex-col bg-[#090C18] overflow-hidden order-1 lg:order-2">
          {/* Toolbar */}
          <div className="shrink-0 h-11 px-3 flex items-center justify-between gap-2 border-b border-[#CBD5E1]/10 bg-[#0C1022] overflow-x-auto">
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setTab("preview")}
                className={`h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  tab === "preview"
                    ? "bg-[#6366F1] text-white"
                    : "text-[#94A3B8] hover:text-white hover:bg-white/5"
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                <span>{strings.appBuilderPreviewTab}</span>
              </button>
              <button
                type="button"
                onClick={() => setTab("publish")}
                disabled={!activeSite}
                className={`h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-40 ${
                  tab === "publish"
                    ? "bg-emerald-500 text-[#05100A]"
                    : "text-emerald-300 hover:text-white hover:bg-emerald-500/10"
                }`}
              >
                <Rocket className="w-3.5 h-3.5" />
                <span>{strings.websitePublishTab}</span>
              </button>
              <button
                type="button"
                onClick={() => setTab("code")}
                disabled={!activeSite}
                className={`h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap disabled:opacity-40 ${
                  tab === "code"
                    ? "bg-[#6366F1] text-white"
                    : "text-[#94A3B8] hover:text-white hover:bg-white/5"
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                <span>{strings.appBuilderCodeTab}</span>
              </button>
              <button
                type="button"
                onClick={() => setTab("saved")}
                className={`h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  tab === "saved"
                    ? "bg-[#6366F1] text-white"
                    : "text-[#94A3B8] hover:text-white hover:bg-white/5"
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>
                  {strings.websiteSavedTab} ({savedSites.length})
                </span>
              </button>
            </div>

            {tab === "preview" && activeSite && (
              <div className="hidden sm:flex items-center gap-1 bg-[#131932] p-0.5 rounded-lg border border-white/10 shrink-0">
                <button
                  type="button"
                  onClick={() => setDeviceView("desktop")}
                  className={`h-7 px-2 rounded-md inline-flex items-center ${
                    deviceView === "desktop"
                      ? "bg-[#6366F1]/20 text-[#A5B4FC]"
                      : "text-[#9CA3AF] hover:text-white"
                  }`}
                  aria-label={strings.appBuilderDesktopView}
                >
                  <Monitor className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setDeviceView("mobile")}
                  className={`h-7 px-2 rounded-md inline-flex items-center ${
                    deviceView === "mobile"
                      ? "bg-[#6366F1]/20 text-[#A5B4FC]"
                      : "text-[#9CA3AF] hover:text-white"
                  }`}
                  aria-label={strings.appBuilderPhoneView}
                >
                  <Smartphone className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {tab === "code" && activeSite && (
              <button
                type="button"
                onClick={async () => {
                  const ok = await copySafe(activeSite.html);
                  if (ok) {
                    setCopiedCode(true);
                    setTimeout(() => setCopiedCode(false), 1800);
                  }
                }}
                className="h-8 px-2.5 rounded-lg border border-[#CBD5E1]/20 text-xs font-semibold text-[#E2E8F0] hover:border-[#6366F1]/60 inline-flex items-center gap-1.5 shrink-0"
              >
                {copiedCode ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>{strings.appBuilderCopied}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#6366F1]" />
                    <span>{strings.appBuilderCopyCode}</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Stage Body */}
          <div className="relative flex-1 min-h-0 flex items-center justify-center p-2 sm:p-4 overflow-auto">
            {isBuilding && (
              <div className="absolute inset-0 z-20 bg-[#060812]/90 backdrop-blur-sm flex flex-col items-center justify-center gap-4 px-6 text-center">
                <div className="w-14 h-14 rounded-2xl luxury-surface border border-[#6366F1]/50 flex items-center justify-center">
                  <Loader2 className="w-7 h-7 text-[#6366F1] animate-spin" />
                </div>
                <div className="space-y-2 w-full max-w-xs">
                  <p className="text-sm font-bold text-[#A5B4FC]">
                    {isRtl
                      ? "جاري تصميم الموقع وتجهيزه لمحرك بحث جوجل..."
                      : "Designing your SEO-ready website..."}
                  </p>
                  <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-emerald-400 via-[#6366F1] to-[#F1F5F9] transition-all duration-300"
                      style={{ width: `${Math.max(10, progressPct)}%` }}
                    />
                  </div>
                </div>
              </div>
            )}

            {tab === "preview" &&
              (activeSite ? (
                <div
                  className={`h-full transition-all duration-300 rounded-2xl overflow-hidden border border-[#6366F1]/30 bg-white shadow-2xl ${
                    deviceView === "mobile"
                      ? "w-full max-w-[390px]"
                      : "w-full"
                  }`}
                >
                  <iframe
                    key={`${activeSite.id}-${activeSite.updatedAt}`}
                    title={activeSite.title}
                    sandbox="allow-scripts allow-forms"
                    srcDoc={activeSite.html}
                    className="w-full h-full border-0 bg-white"
                  />
                </div>
              ) : (
                <div className="max-w-md text-center space-y-3 px-4">
                  <div className="w-14 h-14 mx-auto rounded-2xl luxury-surface border border-[#6366F1]/35 flex items-center justify-center">
                    <Globe className="w-7 h-7 text-[#6366F1]" />
                  </div>
                  <p className="text-sm text-[#C4CBD6] leading-relaxed">
                    {isRtl
                      ? "اكتب وصف موقعك بالأسفل واضغط «إنشاء الموقع» لتصميم موقع كامل مهيّأ للظهور على جوجل ونشره برابط مباشر."
                      : "Describe your website below and tap Create Website to build a full SEO-ready site you can publish for Google."}
                  </p>
                </div>
              ))}

            {tab === "publish" && activeSite && (
              <div className="w-full max-w-2xl h-full overflow-y-auto space-y-4 py-2">
                {/* SEO Readiness Checklist */}
                <div className="p-4 rounded-2xl bg-[#0F152A] border border-[#6366F1]/30 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-sm font-bold text-[#A5B4FC]">
                      {isRtl
                        ? "فحص جاهزية الموقع لمحرك بحث جوجل (SEO)"
                        : "Google SEO Readiness Check"}
                    </h3>
                    <span className="text-xs font-bold text-emerald-400 tabular-nums">
                      {seoChecks.filter((c) => c.ok).length}/{seoChecks.length}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {seoChecks.map((check) => (
                      <div
                        key={check.label}
                        className="flex items-center gap-2 text-xs px-2.5 py-2 rounded-lg bg-white/[0.03] border border-white/10"
                      >
                        <CheckCircle2
                          className={`w-4 h-4 shrink-0 ${
                            check.ok ? "text-emerald-400" : "text-[#6B7280]"
                          }`}
                        />
                        <span
                          className={
                            check.ok ? "text-[#E2E8F0]" : "text-[#8E96A5]"
                          }
                        >
                          {check.label}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Publish Controls */}
                <div className="p-4 rounded-2xl bg-[#0F152A] border border-emerald-500/30 space-y-3.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-[#C4CBD6]">
                        {isRtl
                          ? "الرابط المختصر (اختياري، إنجليزي)"
                          : "Custom URL Slug (optional)"}
                      </label>
                      <input
                        dir="ltr"
                        type="text"
                        value={customSlug}
                        onChange={(e) => setCustomSlug(e.target.value)}
                        placeholder="my-brand-site"
                        className="w-full h-10 px-3 rounded-xl bg-[#080C18] border border-white/15 focus:border-[#6366F1]/70 text-xs text-[#F3F4F6] placeholder-[#6B7280] focus:outline-none"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-[11px] font-semibold text-[#C4CBD6]">
                        {isRtl
                          ? "كود تحقق جوجل (اختياري)"
                          : "Google Verification Code (optional)"}
                      </label>
                      <input
                        dir="ltr"
                        type="text"
                        value={googleVerification}
                        onChange={(e) => setGoogleVerification(e.target.value)}
                        placeholder="google-site-verification content..."
                        className="w-full h-10 px-3 rounded-xl bg-[#080C18] border border-white/15 focus:border-[#6366F1]/70 text-xs text-[#F3F4F6] placeholder-[#6B7280] focus:outline-none"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handlePublishToGoogle}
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
                        <Rocket className="w-4 h-4" />
                        <span>
                          {publishedUrl
                            ? isRtl
                              ? "تحديث النشر على جوجل"
                              : "Re-Publish Updated Site"
                            : strings.websitePublishGoogleBtn}
                        </span>
                      </>
                    )}
                  </button>

                  {publishedUrl && (
                    <div className="space-y-3 pt-2 border-t border-white/10">
                      {/* Live Website Link */}
                      <div className="space-y-1.5">
                        <div className="text-xs font-semibold text-emerald-300">
                          {isRtl
                            ? "رابط موقعك المباشر (جاهز للأرشفة):"
                            : "Your Live Website URL:"}
                        </div>
                        <div
                          dir="ltr"
                          className="px-3 py-2 rounded-lg bg-black/50 border border-emerald-500/35 text-xs text-emerald-100 font-mono truncate"
                        >
                          {publishedUrl}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              const ok = await copySafe(publishedUrl);
                              if (ok) {
                                setCopiedUrl(true);
                                setTimeout(() => setCopiedUrl(false), 1800);
                              }
                            }}
                            className="flex-1 min-h-[38px] px-3 rounded-lg bg-[#6366F1]/15 border border-[#6366F1]/45 text-xs font-semibold text-[#A5B4FC] inline-flex items-center justify-center gap-1.5"
                          >
                            {copiedUrl ? (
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
                            className="flex-1 min-h-[38px] px-3 rounded-lg luxury-surface border border-white/15 text-xs font-semibold text-[#E2E8F0] inline-flex items-center justify-center gap-1.5 hover:border-[#6366F1]/60"
                          >
                            <ExternalLink className="w-3.5 h-3.5 text-[#6366F1]" />
                            <span>{strings.appOpenLink}</span>
                          </a>
                          <a
                            href={waHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="min-h-[38px] px-3 rounded-lg bg-[#1E8E4E] hover:bg-[#22A359] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>WhatsApp</span>
                          </a>
                        </div>
                      </div>

                      {/* Auto Sitemap URL */}
                      {sitemapUrl && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-semibold text-[#C4CBD6]">
                            {strings.websiteSitemapLabel}
                          </div>
                          <div className="flex items-center gap-2">
                            <div
                              dir="ltr"
                              className="flex-1 px-3 py-2 rounded-lg bg-black/40 border border-white/10 text-[11px] text-[#D1D5DB] font-mono truncate"
                            >
                              {sitemapUrl}
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                const ok = await copySafe(sitemapUrl);
                                if (ok) {
                                  setCopiedSitemap(true);
                                  setTimeout(() => setCopiedSitemap(false), 1800);
                                }
                              }}
                              className="h-9 px-3 rounded-lg border border-white/15 text-xs font-semibold text-[#A5B4FC] inline-flex items-center gap-1 shrink-0"
                            >
                              {copiedSitemap ? (
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Google Search Console Steps */}
                <div className="p-4 rounded-2xl bg-[#0F152A] border border-white/12 space-y-3">
                  <h4 className="text-sm font-bold text-[#F3F4F6]">
                    {isRtl
                      ? "خطوات إظهار الموقع في نتائج بحث جوجل"
                      : "Submit Your Website to Google Search"}
                  </h4>
                  <ol className="space-y-1.5 text-xs text-[#94A3B8] list-decimal list-inside leading-relaxed">
                    <li>
                      {isRtl
                        ? "اضغط «نشر الموقع على جوجل الآن» وانسخ رابط موقعك المباشر."
                        : "Tap Publish Website to Google and copy your live website URL."}
                    </li>
                    <li>
                      {isRtl
                        ? "افتح Google Search Console وأضف رابط موقعك (يمكنك وضع كود التحقق بالأعلى ثم إعادة النشر)."
                        : "Open Google Search Console, add your URL (paste the optional verification code above and re-publish)."}
                    </li>
                    <li>
                      {isRtl
                        ? "أرسل رابط خريطة الموقع (Sitemap) ليبدأ جوجل في أرشفة موقعك وإظهاره في نتائج البحث."
                        : "Submit the auto-generated Sitemap URL so Google indexes your site."}
                    </li>
                  </ol>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <a
                      href="https://search.google.com/search-console"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 min-h-[42px] px-4 rounded-xl bg-white/10 hover:bg-white/15 border border-[#6366F1]/40 text-xs font-bold text-[#A5B4FC] inline-flex items-center justify-center gap-2 transition-colors"
                    >
                      <ExternalLink className="w-4 h-4 text-[#6366F1]" />
                      <span>{strings.websiteGoogleConsoleBtn}</span>
                    </a>
                    <button
                      type="button"
                      onClick={() => handleSaveToFiles(activeSite)}
                      className="min-h-[42px] px-4 rounded-xl luxury-surface border border-white/15 text-xs font-semibold text-[#E2E8F0] hover:border-[#6366F1]/60 inline-flex items-center justify-center gap-2"
                    >
                      {savedNotice ? (
                        <>
                          <Check className="w-4 h-4 text-emerald-400" />
                          <span>{strings.appSaveFilesDone}</span>
                        </>
                      ) : (
                        <>
                          <FolderDown className="w-4 h-4 text-[#6366F1]" />
                          <span>{strings.appSaveFilesBtn}</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {tab === "code" && activeSite && (
              <pre
                dir="ltr"
                className="w-full h-full overflow-auto rounded-xl bg-[#060812] border border-white/10 p-4 text-xs text-[#D1D5DB] font-mono leading-relaxed text-left whitespace-pre"
              >
                {activeSite.html}
              </pre>
            )}

            {tab === "saved" && (
              <div className="w-full h-full overflow-y-auto">
                {savedSites.length === 0 ? (
                  <p className="text-sm text-[#9CA3AF] text-center py-16 px-4">
                    {isRtl
                      ? "لا توجد مواقع محفوظة بعد. أنشئ أول موقع لك الآن!"
                      : "No saved websites yet. Build your first website now!"}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-3xl mx-auto">
                    {savedSites.map((item) => (
                      <div
                        key={item.id}
                        className={`rounded-xl p-3.5 border transition-colors flex flex-col gap-2.5 ${
                          activeSite?.id === item.id
                            ? "bg-[#161E3B] border-[#6366F1]/60"
                            : "bg-[#10162C] border-white/10 hover:border-[#6366F1]/35"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveSite(item);
                            setSiteName(item.title);
                            setSeoDescription(item.seoDescription || "");
                            setSeoKeywords(item.seoKeywords || "");
                            setTab("preview");
                          }}
                          className="text-start flex-1 space-y-1"
                        >
                          <div className="text-sm font-bold text-[#A5B4FC] truncate">
                            {item.title}
                          </div>
                          <p className="text-xs text-[#9CA3AF] line-clamp-2">
                            {item.seoDescription || item.prompt}
                          </p>
                        </button>
                        <div className="flex items-center justify-between pt-2 border-t border-white/10 text-[11px] text-[#8E96A5]">
                          <span className="tabular-nums">
                            {new Date(item.updatedAt).toLocaleDateString()}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setActiveSite(item);
                                setTab("publish");
                              }}
                              className="h-8 w-8 rounded-lg flex items-center justify-center text-emerald-400 hover:bg-emerald-500/10"
                              aria-label={strings.websitePublishTab}
                            >
                              <Rocket className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSaveToFiles(item)}
                              className="h-8 w-8 rounded-lg flex items-center justify-center text-[#CBD5E1] hover:text-[#38BDF8] hover:bg-white/5"
                              aria-label={strings.appSaveFilesBtn}
                            >
                              <FolderDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSite(item.id)}
                              className="h-8 w-8 rounded-lg flex items-center justify-center text-[#9CA3AF] hover:text-red-400 hover:bg-red-500/10"
                              aria-label={strings.deleteItem}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Left / Prompt & SEO Sidebar */}
        <aside className="shrink-0 lg:w-80 xl:w-96 border-t lg:border-t-0 lg:border-e border-[#6366F1]/20 bg-[#080C18] p-3 sm:p-4 flex flex-col gap-3 order-2 lg:order-1 max-h-[46vh] lg:max-h-none overflow-y-auto">
          {errorText && (
            <div className="p-2.5 rounded-xl border border-indigo-400/40 bg-indigo-500/10 text-xs text-sky-200">
              {errorText}
            </div>
          )}

          {/* Site Name */}
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-[#C4CBD6]">
              {isRtl ? "اسم الموقع" : "Website Name"}
            </label>
            <input
              type="text"
              value={siteName}
              onChange={(e) => setSiteName(e.target.value)}
              disabled={isBuilding}
              placeholder={
                isRtl ? "مثال: متجر النور للعطور" : "e.g., Noor Perfumes Store"
              }
              className="w-full h-10 px-3 rounded-xl luxury-surface border border-[#CBD5E1]/20 focus:border-[#6366F1]/80 text-xs sm:text-sm text-[#F3F4F6] placeholder-[#828A9B] focus:outline-none"
            />
          </div>

          {/* Categories */}
          {!isEditing && (
            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(category === cat ? "" : cat)}
                  className={`px-2 py-1 rounded-lg text-[10px] font-semibold border transition-colors ${
                    category === cat
                      ? "bg-[#6366F1]/25 border-[#6366F1] text-[#A5B4FC]"
                      : "bg-white/5 border-white/10 text-[#94A3B8] hover:border-white/25"
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          )}

          {/* Collapsible SEO Panel */}
          <div className="rounded-xl border border-white/10 bg-white/[0.02] overflow-hidden">
            <button
              type="button"
              onClick={() => setSeoOpen((v) => !v)}
              className="w-full px-3 py-2 flex items-center justify-between text-xs font-semibold text-[#A5B4FC]"
            >
              <span>{strings.websiteSeoSettings}</span>
              {seoOpen ? (
                <ChevronUp className="w-3.5 h-3.5 text-[#6366F1]" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#6366F1]" />
              )}
            </button>
            {seoOpen && (
              <div className="px-3 pb-3 space-y-2 border-t border-white/10 pt-2">
                <textarea
                  rows={2}
                  value={seoDescription}
                  onChange={(e) => setSeoDescription(e.target.value)}
                  placeholder={
                    isRtl
                      ? "وصف الموقع الذي يظهر في بحث جوجل..."
                      : "Short description shown on Google Search..."
                  }
                  className="w-full resize-none rounded-lg bg-[#080C18] border border-white/15 focus:border-[#6366F1]/70 px-2.5 py-1.5 text-xs text-[#E2E8F0] placeholder-[#6B7280] focus:outline-none"
                />
                <input
                  type="text"
                  value={seoKeywords}
                  onChange={(e) => setSeoKeywords(e.target.value)}
                  placeholder={
                    isRtl
                      ? "كلمات مفتاحية مفصولة بفاصلة..."
                      : "Keywords separated by commas..."
                  }
                  className="w-full h-9 rounded-lg bg-[#080C18] border border-white/15 focus:border-[#6366F1]/70 px-2.5 text-xs text-[#E2E8F0] placeholder-[#6B7280] focus:outline-none"
                />
              </div>
            )}
          </div>

          {/* Quick Ideas */}
          {!isEditing && (
            <div className="hidden lg:flex flex-wrap gap-1.5">
              {quickSites.map((idea) => (
                <button
                  key={idea}
                  type="button"
                  disabled={isBuilding}
                  onClick={() => {
                    setPrompt(idea);
                    handleBuildWebsite(idea);
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-white/12 bg-white/5 hover:border-[#6366F1]/50 hover:text-[#A5B4FC] text-[11px] text-[#C9D1DC] text-start transition-colors disabled:opacity-45"
                >
                  {idea}
                </button>
              ))}
            </div>
          )}

          {/* Prompt Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleBuildWebsite();
            }}
            className="flex flex-col gap-2.5 mt-auto"
          >
            <textarea
              rows={isEditing ? 2 : 3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              disabled={isBuilding}
              placeholder={
                isEditing
                  ? isRtl
                    ? "اكتب التعديل المطلوب على الموقع..."
                    : "Describe edits for this website..."
                  : isRtl
                  ? "اوصف موقعك، الأقسام، الألوان، والخدمات بالتفصيل..."
                  : "Describe your website, sections, style & services..."
              }
              className="w-full resize-none rounded-xl luxury-surface border border-[#CBD5E1]/20 focus:border-[#6366F1]/80 px-3.5 py-2.5 text-sm text-[#F3F4F6] placeholder-[#828A9B] focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={isBuilding || !prompt.trim()}
              className="min-h-[44px] w-full rounded-xl luxury-gold-btn text-white font-bold text-sm inline-flex items-center justify-center gap-2 hover:brightness-110 disabled:opacity-40 transition-all"
            >
              {isBuilding ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{isRtl ? "جاري التصميم..." : "Building..."}</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {isEditing
                      ? isRtl
                        ? "تحديث الموقع"
                        : "Update Website"
                      : isRtl
                      ? "إنشاء الموقع"
                      : "Create Website"}
                  </span>
                </>
              )}
            </button>
          </form>
        </aside>
      </div>
    </div>
  );
}
