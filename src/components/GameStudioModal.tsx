import { useEffect, useRef, useState } from "react";
import {
  Crosshair,
  Download,
  Flame,
  Gamepad2,
  Loader2,
  Maximize2,
  Minimize2,
  RefreshCw,
  Send,
  Sparkles,
  Trophy,
  X,
  Zap,
} from "lucide-react";
import { authFetch } from "../lib/authClient";
import type { UiStrings } from "../lib/i18n";
import { saveAppItem } from "../lib/vaultDb";
import type { LanguageCode, SavedAppItem } from "../types/stimai";

interface GameStudioModalProps {
  open: boolean;
  onClose: () => void;
  language: LanguageCode;
  strings: UiStrings;
  initialGame?: SavedAppItem | null;
  onGameSaved: (item: SavedAppItem) => void;
}

type GameGenre = "shooter" | "football" | "wrestling" | "racing" | "custom";

const GENRE_OPTIONS: {
  id: GameGenre;
  labelAr: string;
  labelEn: string;
  descAr: string;
  descEn: string;
  sampleAr: string;
  sampleEn: string;
  icon: typeof Crosshair;
}[] = [
  {
    id: "shooter",
    labelAr: "أكشن ومسدسات",
    labelEn: "Tactical Shooter",
    descAr: "جنود محترفين بتحركات واقعية وتصويب وانفجارات",
    descEn: "Articulated soldiers, tactical movement & VFX",
    sampleAr: "لعبة أكشن ومسدسات ثلاثية الأبعاد المظهر مع جنود محترفين يتحركون برشاقة، نظام تصويب دقيق، ذخيرة وموجات أعداء وزعيم ضخم وتأثيرات شرار وانفجارات ومؤثرات صوتية",
    sampleEn: "Tactical shooter with articulated soldiers, crisp aiming, waves of enemies, boss battle, sparks, explosions and synthesized gun SFX",
    icon: Crosshair,
  },
  {
    id: "football",
    labelAr: "كرة قدم احترافية",
    labelEn: "Pro Football",
    descAr: "ملعب مضاء، مراوغة، تمرير وتسديد أهداف",
    descEn: "Lit stadium, dribbling, passes & curve shots",
    sampleAr: "مباراة كرة قدم احترافية في ملعب ليلي مضاء مع لاعبين بتحركات سلسة، مراوغة، تمرير، تسديد صاروخي، حارس مرمى ذكي، جمهور ومتجر وقت ونقاط",
    sampleEn: "Pro night-stadium football match with articulated players, dribbling, passing, power shots, smart goalkeeper, scoreboard and timer",
    icon: Trophy,
  },
  {
    id: "wrestling",
    labelAr: "مصارعة وقتال",
    labelEn: "Wrestling Arena",
    descAr: "حلبة حقيقية، ضربات قاضية وكومبو وذكاء اصطناعي",
    descEn: "Ring combat, combos, specials & smart AI",
    sampleAr: "لعبة مصارعة احترافية داخل حلبة مضاءة مع مصارعين متحركين، لكمات، ركلات، صد، حركات قاضية، شريط طاقة وحماس ومؤثرات اصطدام قوية",
    sampleEn: "Pro wrestling arena game with articulated fighters, punches, kicks, blocking, special finishers, stamina & health bars and impact FX",
    icon: Flame,
  },
  {
    id: "racing",
    labelAr: "سباق سيارات",
    labelEn: "Hyper Racing",
    descAr: "سرعة فائقة، نيترو، منعطفات وتجاوز",
    descEn: "High speed, nitro boost, corners & overtaking",
    sampleAr: "سباق سيارات فائق السرعة في طريق ليلي نيون وذهب، نيترو، تجاوز منافسين، عداد سرعة حقيقي، مؤثرات شرار وانجراف وصوت محرك",
    sampleEn: "High-speed night highway racing with nitro boost, traffic overtaking, speedometer HUD, drift sparks and engine sound",
    icon: Zap,
  },
  {
    id: "custom",
    labelAr: "فكرة مخصصة",
    labelEn: "Custom Game",
    descAr: "اوصف أي لعبة في خيالك نصممها لك 5K",
    descEn: "Describe any game idea for custom 5K build",
    sampleAr: "لعبة مغامرات ومنصات سينمائية ببطل خارق يقفز بين المباني الذهبية ويجمع الجواهر ويهرب من الفخاخ",
    sampleEn: "Cinematic rooftop parkour platformer with a hero leaping across golden skyscrapers collecting gems and dodging traps",
    icon: Sparkles,
  },
];

function createGameId(): string {
  return `game_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function GameStudioModal({
  open,
  onClose,
  language,
  strings,
  initialGame,
  onGameSaved,
}: GameStudioModalProps) {
  const isRtl = strings.dir === "rtl";
  const [genre, setGenre] = useState<GameGenre>("shooter");
  const [prompt, setPrompt] = useState("");
  const [editPrompt, setEditPrompt] = useState("");
  const [currentGame, setCurrentGame] = useState<SavedAppItem | null>(null);
  const [isBuilding, setIsBuilding] = useState(false);
  const [buildProgress, setBuildProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [isFullscreen, setIsFullscreen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const progressTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!open) return;
    if (initialGame) {
      setCurrentGame(initialGame);
      setPrompt(initialGame.prompt || "");
      const g = initialGame.gameGenre as GameGenre | undefined;
      if (g && ["shooter", "football", "wrestling", "racing", "custom"].includes(g)) {
        setGenre(g);
      }
      setErrorMsg("");
    }
  }, [open, initialGame]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      if (progressTimerRef.current) window.clearInterval(progressTimerRef.current);
    };
  }, []);

  if (!open) return null;

  const stopProgressTimer = () => {
    if (progressTimerRef.current) {
      window.clearInterval(progressTimerRef.current);
      progressTimerRef.current = null;
    }
  };

  const runBuild = async (requestPrompt: string, previous?: SavedAppItem | null) => {
    const cleanPrompt = requestPrompt.trim();
    if (!cleanPrompt || isBuilding) return;

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsBuilding(true);
    setErrorMsg("");
    setBuildProgress(10);
    stopProgressTimer();
    let chars = 0;

    progressTimerRef.current = window.setInterval(() => {
      setBuildProgress((p) => (p >= 92 ? p : p + 2));
    }, 350);

    try {
      const response = await authFetch("/api/build-game", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          prompt: cleanPrompt,
          genre,
          previousHtml: previous?.html || undefined,
          language,
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const errData = await response.json().catch(() => null);
        throw new Error(
          errData?.error || (isRtl ? "تعذر بناء اللعبة حالياً." : "Could not build the game right now.")
        );
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finalHtml = "";
      let finalTitle = previous?.title || (isRtl ? "لعبة STiM Ai 5K" : "STiM Ai 5K Game");

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split("\n\n");
        buffer = events.pop() || "";

        for (const rawEvent of events) {
          const line = rawEvent.split("\n").find((l) => l.startsWith("data:"));
          if (!line) continue;
          const payloadStr = line.slice(5).trim();
          if (!payloadStr) continue;
          let evt: {
            type?: string;
            text?: string;
            html?: string;
            title?: string;
            message?: string;
          };
          try {
            evt = JSON.parse(payloadStr);
          } catch {
            continue;
          }

          if (evt.type === "delta" && evt.text) {
            chars += evt.text.length;
            setBuildProgress(Math.min(94, 12 + Math.floor(chars / 220)));
          } else if (evt.type === "done" && evt.html) {
            finalHtml = evt.html;
            if (evt.title) finalTitle = evt.title;
          } else if (evt.type === "error") {
            throw new Error(
              evt.message || (isRtl ? "حدث خطأ أثناء تصميم اللعبة." : "Game build failed.")
            );
          }
        }
      }

      if (!finalHtml) {
        throw new Error(
          isRtl ? "لم يصل ملف اللعبة كاملاً، جرّب وصفاً أوضح." : "Game HTML was empty, please retry."
        );
      }

      const now = Date.now();
      const saved: SavedAppItem = {
        id: previous?.id || createGameId(),
        title: finalTitle,
        prompt: previous ? `${previous.prompt}\n+ ${cleanPrompt}` : cleanPrompt,
        html: finalHtml,
        createdAt: previous?.createdAt || now,
        updatedAt: now,
        kind: "game",
        gameGenre: genre,
      };
      await saveAppItem(saved);
      setCurrentGame(saved);
      onGameSaved(saved);
      setEditPrompt("");
      setBuildProgress(100);
    } catch (err: unknown) {
      if ((err as { name?: string })?.name !== "AbortError") {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : isRtl
            ? "تعذر تصميم اللعبة الآن."
            : "Could not design game."
        );
      }
    } finally {
      stopProgressTimer();
      setIsBuilding(false);
    }
  };

  const handleDownloadGame = () => {
    if (!currentGame) return;
    const blob = new Blob([currentGame.html], { type: "text/html;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safeName =
      currentGame.title.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 40) || "stimai-5k-game";
    a.download = `${safeName}.html`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleNewGame = () => {
    abortRef.current?.abort();
    stopProgressTimer();
    setIsBuilding(false);
    setCurrentGame(null);
    setErrorMsg("");
    setBuildProgress(0);
    setIsFullscreen(false);
  };

  return (
    <div
      dir={strings.dir}
      className="fixed inset-0 z-50 flex flex-col bg-[#030408]/98 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={isRtl ? "استوديو الألعاب 5K" : "5K Game Studio"}
    >
      {/* Top Bar */}
      <header className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-[#6366F1]/25 bg-[#090C18]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#A5B4FC] via-[#6366F1] to-[#7C3AED] text-white flex items-center justify-center shrink-0 shadow-[0_0_24px_rgba(99, 102, 241,0.35)]">
            <Gamepad2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-sm sm:text-base font-bold text-[#F1F5F9] truncate">
                {currentGame
                  ? currentGame.title
                  : isRtl
                  ? "استوديو الألعاب 5K الاحترافي"
                  : "5K Pro Game Studio"}
              </h2>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-[#6366F1]/20 text-[#A5B4FC] border border-[#6366F1]/40 shrink-0">
                5K HD
              </span>
            </div>
            <p className="text-[11px] text-[#9CA3AF] truncate">
              {isRtl
                ? "تصميم ألعاب احترافية جاهزة للعب الفوري ومحفوظة في السجل"
                : "High-DPI playable games saved directly to your vault"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {currentGame && (
            <>
              <button
                type="button"
                onClick={() => setIsFullscreen((v) => !v)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-white/15 bg-white/5 text-[#E5E7EB] hover:border-[#6366F1]/60 hover:text-[#A5B4FC]"
                title={isRtl ? "ملء الشاشة" : "Fullscreen"}
              >
                {isFullscreen ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={handleDownloadGame}
                className="min-h-[40px] px-3 rounded-xl border border-white/15 bg-white/5 text-[#E5E7EB] hover:border-[#6366F1]/60 hover:text-[#A5B4FC] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{isRtl ? "تحميل" : "Download"}</span>
              </button>
              <button
                type="button"
                onClick={handleNewGame}
                className="min-h-[40px] px-3 rounded-xl border border-[#6366F1]/35 bg-[#6366F1]/10 text-[#A5B4FC] hover:bg-[#6366F1]/20 text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{isRtl ? "لعبة جديدة" : "New"}</span>
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => {
              abortRef.current?.abort();
              onClose();
            }}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#94A3B8] hover:text-[#38BDF8] hover:bg-white/5"
            aria-label={strings.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Body */}
      {!currentGame ? (
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
          <div className="max-w-3xl mx-auto space-y-6">
            {/* Genre Picker */}
            <div className="space-y-2.5">
              <div className="text-xs font-bold uppercase tracking-wider text-[#6366F1]">
                {isRtl ? "اختر نوع اللعبة" : "Choose Game Genre"}
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                {GENRE_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = genre === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setGenre(opt.id);
                        if (!prompt.trim()) {
                          setPrompt(isRtl ? opt.sampleAr : opt.sampleEn);
                        }
                      }}
                      className={`p-3 rounded-2xl border text-start transition-all flex flex-col gap-1.5 min-h-[104px] ${
                        active
                          ? "bg-gradient-to-b from-[#0F142B] to-[#0F1528] border-[#6366F1] shadow-[0_0_24px_rgba(99, 102, 241,0.22)]"
                          : "bg-[#0E1326] border-white/10 hover:border-[#6366F1]/45"
                      }`}
                    >
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center ${
                          active
                            ? "bg-[#6366F1] text-white"
                            : "bg-white/8 text-[#6366F1]"
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="text-xs font-bold text-[#F3F4F6] leading-tight">
                        {isRtl ? opt.labelAr : opt.labelEn}
                      </div>
                      <div className="text-[10px] text-[#9CA3AF] leading-snug line-clamp-2">
                        {isRtl ? opt.descAr : opt.descEn}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Prompt Box */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-[#E5E7EB]">
                  {isRtl ? "اوصف اللعبة التي تتخيلها" : "Describe your dream game"}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const selected = GENRE_OPTIONS.find((o) => o.id === genre);
                    if (selected) {
                      setPrompt(isRtl ? selected.sampleAr : selected.sampleEn);
                    }
                  }}
                  className="text-[11px] font-semibold text-[#A5B4FC] hover:underline"
                >
                  {isRtl ? "استخدام وصف احترافي جاهز" : "Use pro preset"}
                </button>
              </div>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={4}
                placeholder={
                  isRtl
                    ? "مثال: لعبة مسدسات مع جنود محترفين بتحركات واقعية وتصويب وانفجارات وموجات أعداء وزعيم..."
                    : "e.g., Tactical shooter with articulated soldiers, crisp aiming, explosions, waves and boss fight..."
                }
                className="w-full rounded-2xl bg-[#0E1326] border border-[#CBD5E1]/15 focus:border-[#6366F1] p-4 text-sm text-[#F3F4F6] placeholder-[#6B7280] focus:outline-none resize-none leading-relaxed"
              />
            </div>

            {errorMsg && (
              <div className="p-3.5 rounded-xl bg-red-500/12 border border-red-400/35 text-xs text-red-200">
                {errorMsg}
              </div>
            )}

            {isBuilding ? (
              <div className="p-5 rounded-2xl bg-[#0F152A] border border-[#6366F1]/40 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-sm font-bold text-[#F1F5F9]">
                    <Loader2 className="w-4 h-4 animate-spin text-[#6366F1]" />
                    <span>
                      {isRtl
                        ? "جاري هندسة اللعبة وتجهيز الشخصيات والرسومات 5K..."
                        : "Engineering your 5K game, physics & visuals..."}
                    </span>
                  </div>
                  <span className="text-xs font-bold text-[#6366F1] tabular-nums">
                    {buildProgress}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#9333EA] via-[#A5B4FC] to-[#6366F1] transition-all duration-300"
                    style={{ width: `${buildProgress}%` }}
                  />
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={!prompt.trim()}
                onClick={() => runBuild(prompt, null)}
                className="w-full min-h-[52px] rounded-2xl luxury-gold-btn text-white font-bold text-sm inline-flex items-center justify-center gap-2 hover:brightness-110 disabled:opacity-40 disabled:cursor-not-allowed transition-all shadow-[0_12px_36px_rgba(99, 102, 241,0.28)]"
              >
                <Sparkles className="w-4 h-4" />
                <span>
                  {isRtl ? "اصنع اللعبة الآن بجودة 5K" : "Build 5K Game Now"}
                </span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col min-h-0">
          {/* Playable Sandboxed Viewport */}
          <div className="flex-1 relative bg-black min-h-0">
            <iframe
              key={`${currentGame.id}_${currentGame.updatedAt}`}
              title={currentGame.title}
              srcDoc={currentGame.html}
              sandbox="allow-scripts allow-same-origin"
              className="w-full h-full border-0 bg-black"
            />
            {isBuilding && (
              <div className="absolute inset-0 bg-black/75 backdrop-blur-sm flex flex-col items-center justify-center gap-3 p-6">
                <Loader2 className="w-8 h-8 animate-spin text-[#6366F1]" />
                <div className="text-sm font-bold text-[#F1F5F9] text-center">
                  {isRtl
                    ? `جاري تطوير وترقية اللعبة... ${buildProgress}%`
                    : `Upgrading your game... ${buildProgress}%`}
                </div>
              </div>
            )}
          </div>

          {/* Iterative Upgrade Bar */}
          {!isFullscreen && (
            <div className="shrink-0 p-3 sm:px-6 border-t border-[#6366F1]/20 bg-[#090C18] space-y-2">
              {errorMsg && (
                <div className="text-xs text-red-300 px-1">{errorMsg}</div>
              )}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  runBuild(editPrompt, currentGame);
                }}
                className="flex items-center gap-2 max-w-4xl mx-auto"
              >
                <input
                  type="text"
                  value={editPrompt}
                  onChange={(e) => setEditPrompt(e.target.value)}
                  disabled={isBuilding}
                  placeholder={
                    isRtl
                      ? "طوّر اللعبة: أضف سلاح جديد، زعيم، تحكم لمس، مؤثرات أقوى..."
                      : "Upgrade game: add boss, better graphics, touch controls, SFX..."
                  }
                  className="flex-1 min-h-[44px] rounded-xl bg-[#10162C] border border-[#CBD5E1]/15 focus:border-[#6366F1] px-3.5 text-sm text-[#F3F4F6] placeholder-[#6B7280] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={isBuilding || !editPrompt.trim()}
                  className="min-h-[44px] px-4 rounded-xl luxury-gold-btn text-white text-xs font-bold inline-flex items-center gap-1.5 hover:brightness-110 disabled:opacity-40 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isRtl ? "ترقية" : "Upgrade"}</span>
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
