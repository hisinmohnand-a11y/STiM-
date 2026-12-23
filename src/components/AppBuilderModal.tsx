import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Code2,
  Copy,
  Download,
  Eye,
  FolderOpen,
  Layers,
  Loader2,
  Monitor,
  Plus,
  Share2,
  Smartphone,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { authFetch } from "../lib/authClient";
import type { UiStrings } from "../lib/i18n";
import { deleteAppById, getAllApps, saveAppItem } from "../lib/vaultDb";
import type { LanguageCode, SavedAppItem } from "../types/stimai";

interface AppBuilderModalProps {
  open: boolean;
  onClose: () => void;
  language: LanguageCode;
  strings: UiStrings;
  initialAppId?: string | null;
  onAppSaved?: (item: SavedAppItem) => void;
  onAppDeleted?: (id: string) => void;
  onShareApp?: (item: SavedAppItem) => void;
}

type BuilderTab = "preview" | "code" | "saved";
type DeviceView = "desktop" | "mobile";

const QUICK_IDEAS_AR = [
  "آلة حاسبة علمية فخمة باللون الأسود والذهبي",
  "لعبة X-O تفاعلية ضد الكمبيوتر مع عداد نقاط",
  "تطبيق إدارة مهام يومية مع فلتر وإضافة وحذف",
  "مؤقت مذاكرة بومودورو 25 دقيقة مع تنبيه صوتي هادئ",
  "حاسبة مصاريف وميزانية شهرية مع رسم بياني بسيط",
  "لعبة الثعبان الكلاسيكية تعمل بالأسهم ولمس الشاشة",
];

const QUICK_IDEAS_EN = [
  "Luxury dark-gold scientific calculator",
  "Interactive Tic-Tac-Toe game vs AI with scoreboard",
  "Daily task manager with add, complete, filter & delete",
  "25-minute Pomodoro study timer with gentle sound",
  "Monthly budget & expense tracker with bar chart",
  "Classic Snake game with keyboard & touch controls",
];

function createAppId(): string {
  return `app_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function AppBuilderModal({
  open,
  onClose,
  language,
  strings,
  initialAppId,
  onAppSaved,
  onAppDeleted,
  onShareApp,
}: AppBuilderModalProps) {
  const [prompt, setPrompt] = useState("");
  const [activeApp, setActiveApp] = useState<SavedAppItem | null>(null);
  const [savedApps, setSavedApps] = useState<SavedAppItem[]>([]);
  const [tab, setTab] = useState<BuilderTab>("preview");
  const [deviceView, setDeviceView] = useState<DeviceView>("desktop");
  const [isBuilding, setIsBuilding] = useState(false);
  const [progressChars, setProgressChars] = useState(0);
  const [errorText, setErrorText] = useState("");
  const [copied, setCopied] = useState(false);

  const loadSavedApps = useCallback(async () => {
    try {
      const list = await getAllApps();
      setSavedApps(list);
      if (initialAppId) {
        const match = list.find((a) => a.id === initialAppId) || null;
        setActiveApp(match);
        setTab("preview");
      } else {
        setActiveApp(null);
      }
    } catch {
      // Ignore IndexedDB unavailability
    }
  }, [initialAppId]);

  useEffect(() => {
    if (open) {
      loadSavedApps();
      setErrorText("");
    }
  }, [open, loadSavedApps]);

  if (!open) return null;

  const isArabic = language === "ar";
  const quickIdeas = isArabic ? QUICK_IDEAS_AR : QUICK_IDEAS_EN;
  const isEditing = Boolean(activeApp?.html);

  const handleBuild = async (overridePrompt?: string) => {
    const cleanPrompt = (overridePrompt ?? prompt).trim();
    if (!cleanPrompt || isBuilding) return;

    setIsBuilding(true);
    setProgressChars(0);
    setErrorText("");
    setTab("preview");

    try {
      const res = await authFetch("/api/build-app", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: cleanPrompt,
          previousHtml: activeApp?.html || "",
          language,
        }),
      });

      if (!res.ok || !res.body) {
        let msg = "تعذر الاتصال بخدمة تصميم التطبيقات حالياً.";
        try {
          const data = await res.json();
          if (data?.error) msg = data.error;
        } catch {
          // Ignore parse error
        }
        throw new Error(msg);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let builtHtml = "";
      let builtTitle = "";

      while (true) {
        const { value, done } = await reader.read();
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
              builtTitle = evt.title || cleanPrompt.slice(0, 42);
            } else if (evt.type === "error") {
              throw new Error(evt.message || "تعذر إنشاء التطبيق.");
            }
          } catch (innerErr) {
            if (innerErr instanceof Error && innerErr.message && !innerErr.message.includes("JSON")) {
              throw innerErr;
            }
          }
        }
      }

      if (!builtHtml) {
        throw new Error("لم يتم استلام كود التطبيق، يرجى المحاولة مرة أخرى.");
      }

      const now = Date.now();
      const nextItem: SavedAppItem = {
        id: activeApp?.id || createAppId(),
        title: builtTitle,
        prompt: cleanPrompt,
        html: builtHtml,
        createdAt: activeApp?.createdAt || now,
        updatedAt: now,
      };

      await saveAppItem(nextItem).catch(() => {});
      setActiveApp(nextItem);
      setPrompt("");
      setSavedApps((prev) => {
        const rest = prev.filter((a) => a.id !== nextItem.id);
        return [nextItem, ...rest].sort((a, b) => b.updatedAt - a.updatedAt);
      });
      onAppSaved?.(nextItem);
    } catch (err) {
      setErrorText(
        err instanceof Error ? err.message : "حدث خطأ غير متوقع أثناء بناء التطبيق."
      );
    } finally {
      setIsBuilding(false);
    }
  };

  const handleNewApp = () => {
    if (isBuilding) return;
    setActiveApp(null);
    setPrompt("");
    setErrorText("");
    setTab("preview");
  };

  const handleDownload = (item: SavedAppItem) => {
    const blob = new Blob([item.html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safeName = item.title.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 40) || "stimai-app";
    a.download = `${safeName}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleCopyCode = async () => {
    if (!activeApp?.html) return;
    try {
      await navigator.clipboard.writeText(activeApp.html);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleDeleteApp = async (id: string) => {
    await deleteAppById(id).catch(() => {});
    setSavedApps((prev) => prev.filter((a) => a.id !== id));
    if (activeApp?.id === id) {
      setActiveApp(null);
    }
    onAppDeleted?.(id);
  };

  const progressPct = Math.min(96, Math.round((progressChars / 9000) * 100));

  return (
    <div
      dir={strings.dir}
      className="fixed inset-0 z-50 flex flex-col bg-[#030408]/98 backdrop-blur-xl"
      role="dialog"
      aria-modal="true"
      aria-label={strings.appBuilderTitle}
    >
      {/* Top Bar */}
      <header className="h-14 shrink-0 px-3 sm:px-5 flex items-center justify-between border-b border-[#6366F1]/25 bg-[#070A16]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-lg luxury-gold-btn text-white flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-[#A5B4FC] truncate">
              {strings.appBuilderTitle}
            </h2>
            {activeApp && (
              <p className="text-[11px] text-[#A8B0BE] truncate">
                {activeApp.title}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {activeApp && (
            <>
              <button
                type="button"
                onClick={handleNewApp}
                disabled={isBuilding}
                className="min-h-[36px] px-2.5 rounded-lg luxury-surface border border-[#CBD5E1]/20 text-xs font-semibold text-[#E2E8F0] hover:border-[#6366F1]/70 inline-flex items-center gap-1 disabled:opacity-40"
              >
                <Plus className="w-3.5 h-3.5 text-[#6366F1]" />
                <span className="hidden sm:inline">{strings.appBuilderNewBtn}</span>
              </button>
              {onShareApp && (
                <button
                  type="button"
                  onClick={() => onShareApp(activeApp)}
                  className="min-h-[36px] px-2.5 rounded-lg luxury-gold-btn text-white text-xs font-bold hover:brightness-110 inline-flex items-center gap-1"
                  aria-label={strings.appShareBtn}
                >
                  <Share2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{strings.appShareBtn}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleDownload(activeApp)}
                className="min-h-[36px] px-2.5 rounded-lg luxury-surface border border-[#6366F1]/40 text-xs font-semibold text-[#A5B4FC] hover:border-[#6366F1] inline-flex items-center gap-1"
                aria-label={strings.appBuilderDownload}
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{strings.appBuilderDownload}</span>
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

      {/* Main Workspace */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Preview / Code / Saved Apps Stage */}
        <section className="flex-1 min-h-0 flex flex-col bg-[#090C18] overflow-hidden order-1 lg:order-2">
          {/* View Tabs Toolbar */}
          <div className="shrink-0 h-11 px-3 flex items-center justify-between gap-2 border-b border-[#CBD5E1]/10 bg-[#0C1022]">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setTab("preview")}
                className={`h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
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
                onClick={() => setTab("code")}
                disabled={!activeApp}
                className={`h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-40 ${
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
                className={`h-8 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                  tab === "saved"
                    ? "bg-[#6366F1] text-white"
                    : "text-[#94A3B8] hover:text-white hover:bg-white/5"
                }`}
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>
                  {strings.appBuilderSavedTab} ({savedApps.length})
                </span>
              </button>
            </div>

            {tab === "preview" && activeApp && (
              <div className="hidden sm:flex items-center gap-1 bg-[#131932] p-0.5 rounded-lg border border-white/10">
                <button
                  type="button"
                  onClick={() => setDeviceView("desktop")}
                  className={`h-7 px-2 rounded-md inline-flex items-center gap-1 text-[11px] font-semibold ${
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
                  className={`h-7 px-2 rounded-md inline-flex items-center gap-1 text-[11px] font-semibold ${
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

            {tab === "code" && activeApp && (
              <button
                type="button"
                onClick={handleCopyCode}
                className="h-8 px-2.5 rounded-lg border border-[#CBD5E1]/20 text-xs font-semibold text-[#E2E8F0] hover:border-[#6366F1]/60 inline-flex items-center gap-1.5"
              >
                {copied ? (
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
                    {strings.appBuilderBuilding}
                  </p>
                  <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-[#6366F1] to-[#F1F5F9] transition-all duration-300"
                      style={{ width: `${Math.max(10, progressPct)}%` }}
                    />
                  </div>
                </div>
              </div>
            )}

            {tab === "preview" &&
              (activeApp ? (
                <div
                  className={`h-full transition-all duration-300 rounded-2xl overflow-hidden border border-[#6366F1]/30 bg-white shadow-2xl ${
                    deviceView === "mobile"
                      ? "w-full max-w-[390px]"
                      : "w-full"
                  }`}
                >
                  <iframe
                    key={`${activeApp.id}-${activeApp.updatedAt}`}
                    title={activeApp.title}
                    sandbox="allow-scripts allow-forms"
                    srcDoc={activeApp.html}
                    className="w-full h-full border-0 bg-white"
                  />
                </div>
              ) : (
                <div className="max-w-md text-center space-y-3 px-4">
                  <div className="w-14 h-14 mx-auto rounded-2xl luxury-surface border border-[#6366F1]/35 flex items-center justify-center">
                    <Sparkles className="w-7 h-7 text-[#6366F1]" />
                  </div>
                  <p className="text-sm text-[#C4CBD6] leading-relaxed">
                    {strings.appBuilderEmptyPreview}
                  </p>
                </div>
              ))}

            {tab === "code" && activeApp && (
              <pre
                dir="ltr"
                className="w-full h-full overflow-auto rounded-xl bg-[#060812] border border-white/10 p-4 text-xs text-[#D1D5DB] font-mono leading-relaxed text-left whitespace-pre"
              >
                {activeApp.html}
              </pre>
            )}

            {tab === "saved" && (
              <div className="w-full h-full overflow-y-auto">
                {savedApps.length === 0 ? (
                  <p className="text-sm text-[#9CA3AF] text-center py-16 px-4">
                    {strings.appBuilderEmptySaved}
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-3xl mx-auto">
                    {savedApps.map((item) => {
                      const isCurrent = activeApp?.id === item.id;
                      return (
                        <div
                          key={item.id}
                          className={`rounded-xl p-3.5 border transition-colors flex flex-col gap-2.5 ${
                            isCurrent
                              ? "bg-[#161E3B] border-[#6366F1]/60"
                              : "bg-[#10162C] border-white/10 hover:border-[#6366F1]/35"
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setActiveApp(item);
                              setTab("preview");
                            }}
                            className="text-start flex-1 space-y-1"
                          >
                            <div className="text-sm font-bold text-[#A5B4FC] truncate">
                              {item.title}
                            </div>
                            <p className="text-xs text-[#9CA3AF] line-clamp-2">
                              {item.prompt}
                            </p>
                          </button>
                          <div className="flex items-center justify-between pt-2 border-t border-white/10 text-[11px] text-[#8E96A5]">
                            <span className="tabular-nums">
                              {new Date(item.updatedAt).toLocaleDateString()}
                            </span>
                            <div className="flex items-center gap-1">
                              {onShareApp && (
                                <button
                                  type="button"
                                  onClick={() => onShareApp(item)}
                                  className="h-8 w-8 rounded-lg flex items-center justify-center text-[#A5B4FC] hover:bg-[#6366F1]/15"
                                  aria-label={strings.appShareBtn}
                                  title={strings.appShareBtn}
                                >
                                  <Share2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDownload(item)}
                                className="h-8 w-8 rounded-lg flex items-center justify-center text-[#CBD5E1] hover:text-[#38BDF8] hover:bg-white/5"
                                aria-label={strings.appBuilderDownload}
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteApp(item.id)}
                                className="h-8 w-8 rounded-lg flex items-center justify-center text-[#9CA3AF] hover:text-red-400 hover:bg-red-500/10"
                                aria-label={strings.deleteItem}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* Prompt & Ideas Panel */}
        <aside className="shrink-0 lg:w-80 xl:w-96 border-t lg:border-t-0 lg:border-e border-[#6366F1]/20 bg-[#080C18] p-3 sm:p-4 flex flex-col gap-3 order-2 lg:order-1 max-h-[44vh] lg:max-h-none overflow-y-auto">
          {errorText && (
            <div className="p-2.5 rounded-xl border border-indigo-400/40 bg-indigo-500/10 text-xs text-sky-200">
              {errorText}
            </div>
          )}

          {/* Quick-Start Idea Chips (shown when starting fresh) */}
          {!isEditing && (
            <div className="hidden sm:flex lg:flex flex-wrap gap-1.5">
              {quickIdeas.map((idea) => (
                <button
                  key={idea}
                  type="button"
                  disabled={isBuilding}
                  onClick={() => {
                    setPrompt(idea);
                    handleBuild(idea);
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-white/12 bg-white/5 hover:border-[#6366F1]/50 hover:text-[#A5B4FC] text-[11px] text-[#C9D1DC] text-start transition-colors disabled:opacity-45"
                >
                  {idea}
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleBuild();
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
                  ? isArabic
                    ? "اكتب التعديل المطلوب (مثل: غير اللون للأزرق، ضيف زر إعادة)..."
                    : "Describe changes to apply to this app..."
                  : strings.appBuilderPromptPlaceholder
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
                  <span>{strings.appBuilderBuilding}</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-4 h-4" />
                  <span>
                    {isEditing
                      ? strings.appBuilderEditBtn
                      : strings.appBuilderCreateBtn}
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
