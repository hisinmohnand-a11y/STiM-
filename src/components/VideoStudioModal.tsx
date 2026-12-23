import { useEffect, useRef, useState } from "react";
import {
  Download,
  Film,
  ImagePlus,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";
import type { UiStrings } from "../lib/i18n";
import { renderVideoFromPlan } from "../lib/mediaStudio";
import { saveMediaItem } from "../lib/vaultDb";
import type {
  LanguageCode,
  MediaPlanResponse,
  SavedMediaItem,
} from "../types/stimai";

interface VideoStudioModalProps {
  open: boolean;
  onClose: () => void;
  language: LanguageCode;
  strings: UiStrings;
  onVideoSaved: (item: SavedMediaItem) => void;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = String(reader.result || "");
      const idx = str.indexOf(",");
      resolve(idx >= 0 ? str.slice(idx + 1) : str);
    };
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function createVidId(): string {
  return `video_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function VideoStudioModal({
  open,
  onClose,
  language,
  strings,
  onVideoSaved,
}: VideoStudioModalProps) {
  const isRtl = strings.dir === "rtl";
  const [prompt, setPrompt] = useState("");
  const [sourceImg, setSourceImg] = useState<{
    data: string;
    mimeType: string;
    previewUrl: string;
    name: string;
  } | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [stageText, setStageText] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [outputUrl, setOutputUrl] = useState<string | null>(null);
  const [outputItem, setOutputItem] = useState<SavedMediaItem | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sourcePreviewUrlRef = useRef<string | null>(null);
  const outputUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (sourcePreviewUrlRef.current) URL.revokeObjectURL(sourcePreviewUrlRef.current);
      if (outputUrlRef.current) URL.revokeObjectURL(outputUrlRef.current);
    };
  }, []);

  if (!open) return null;

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const base64 = await fileToBase64(file);
    if (sourcePreviewUrlRef.current) {
      URL.revokeObjectURL(sourcePreviewUrlRef.current);
    }
    const previewUrl = URL.createObjectURL(file);
    sourcePreviewUrlRef.current = previewUrl;
    setSourceImg({
      data: base64,
      mimeType: file.type || "image/jpeg",
      previewUrl,
      name: file.name,
    });
  };

  const clearSourceImage = () => {
    if (sourcePreviewUrlRef.current) {
      URL.revokeObjectURL(sourcePreviewUrlRef.current);
      sourcePreviewUrlRef.current = null;
    }
    setSourceImg(null);
  };

  const handleGenerate = async () => {
    if (!prompt.trim() || isGenerating) return;
    setIsGenerating(true);
    setErrorMsg("");
    setStageText(
      isRtl
        ? "جاري تصميم مشاهد الفيديو..."
        : "Planning cinematic video scenes..."
    );

    try {
      const res = await fetch("/api/media-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: prompt.trim(),
          modeHint: sourceImg ? "video_edit" : "video_create",
          language,
          media: sourceImg
            ? {
                kind: "image",
                mimeType: sourceImg.mimeType,
                data: sourceImg.data,
              }
            : undefined,
        }),
      });
      const planData = (await res.json()) as MediaPlanResponse & { error?: string };
      if (!res.ok) {
        throw new Error(
          planData?.error ||
            (isRtl ? "تعذر تصميم خطة الفيديو الآن." : "Could not plan video.")
        );
      }

      const safePlan = planData.videoPlan || {
        title: prompt.trim().slice(0, 36) || "STiM Ai Video",
        durationSec: 5,
        motionStyle: "luxury_reveal" as const,
        filterCss: "contrast(110%) saturate(115%)",
        overlayTitle: prompt.trim().slice(0, 42),
        overlaySubtitle: "",
        accentColor: "#6366F1",
        scenes: [
          {
            headline: prompt.trim().slice(0, 42),
            subtext: "",
            bgStart: "#030408",
            bgEnd: "#0D1226",
          },
        ],
      };

      setStageText(
        isRtl
          ? "جاري إخراج وتسجيل الفيديو (حوالي 5 ثوانٍ)..."
          : "Rendering video (~5 seconds)..."
      );

      const videoBlob = await renderVideoFromPlan(
        safePlan,
        sourceImg ? { kind: "image", url: sourceImg.previewUrl } : undefined
      );

      const saved: SavedMediaItem = {
        id: createVidId(),
        kind: "video",
        title: safePlan.title || prompt.trim().slice(0, 36),
        source: sourceImg ? "edited" : "created",
        mimeType: videoBlob.type || "video/webm",
        blob: videoBlob,
        createdAt: Date.now(),
      };
      await saveMediaItem(saved);
      onVideoSaved(saved);

      if (outputUrlRef.current) URL.revokeObjectURL(outputUrlRef.current);
      const url = URL.createObjectURL(videoBlob);
      outputUrlRef.current = url;
      setOutputUrl(url);
      setOutputItem(saved);
      setStageText("");
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isRtl
          ? "تعذر إنشاء الفيديو."
          : "Could not create video."
      );
      setStageText("");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownload = () => {
    if (!outputUrl || !outputItem) return;
    const ext = (outputItem.mimeType || "").includes("mp4") ? "mp4" : "webm";
    const a = document.createElement("a");
    a.href = outputUrl;
    a.download = `${outputItem.title.replace(/[^\p{L}\p{N}_-]+/gu, "_") || "stimai-video"}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  return (
    <div
      dir={strings.dir}
      className="fixed inset-0 z-50 flex flex-col bg-[#030408]/98 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={isRtl ? "استوديو فيديوهات الذكاء الاصطناعي" : "AI Video Studio"}
    >
      <header className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-[#6366F1]/25 bg-[#090C18]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 via-[#6366F1] to-purple-500 text-white flex items-center justify-center shrink-0">
            <Film className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-[#F1F5F9] truncate">
              {isRtl ? "استوديو فيديوهات الذكاء الاصطناعي" : "AI Video Studio"}
            </h2>
            <p className="text-[11px] text-[#9CA3AF] truncate">
              {isRtl
                ? "حوّل الوصف أو الصورة إلى فيديو متحرك يُحفظ في السجل"
                : "Turn a prompt or photo into a downloadable motion video"}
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
          <div className="rounded-2xl bg-[#0E1326] border border-[#CBD5E1]/15 p-4 space-y-3">
            {sourceImg && (
              <div className="flex items-center justify-between gap-3 p-2 rounded-xl bg-black/40 border border-[#6366F1]/35">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={sourceImg.previewUrl}
                    alt={sourceImg.name}
                    className="w-14 h-14 rounded-lg object-cover bg-black shrink-0"
                  />
                  <span className="text-xs text-[#E5E7EB] truncate">{sourceImg.name}</span>
                </div>
                <button
                  type="button"
                  onClick={clearSourceImage}
                  className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-[#9CA3AF] hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              placeholder={
                isRtl
                  ? "مثال: فيديو إعلاني فخم لبراند عطور ذهبي مع حركة كاميرا بطيئة ونصوص أنيقة..."
                  : "e.g., Luxury golden perfume promo video with slow cinematic zoom and elegant titles..."
              }
              className="w-full bg-transparent text-sm text-[#F3F4F6] placeholder-[#6B7280] focus:outline-none resize-none leading-relaxed"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleImagePick}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[40px] px-3.5 rounded-xl border border-white/15 bg-white/5 text-[#E5E7EB] hover:border-[#6366F1]/60 text-xs font-semibold inline-flex items-center gap-2"
              >
                <ImagePlus className="w-4 h-4 text-[#6366F1]" />
                <span>{isRtl ? "إرفاق صورة (اختياري)" : "Attach Photo (optional)"}</span>
              </button>
              <button
                type="button"
                disabled={isGenerating || !prompt.trim()}
                onClick={handleGenerate}
                className="min-h-[42px] px-5 rounded-xl luxury-gold-btn text-white text-xs font-bold inline-flex items-center gap-2 hover:brightness-110 disabled:opacity-40"
              >
                {isGenerating ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>{isRtl ? "صمّم الفيديو الآن" : "Generate Video"}</span>
              </button>
            </div>
          </div>

          {stageText && (
            <div className="p-4 rounded-xl bg-[#10162C] border border-[#6366F1]/35 flex items-center gap-3 text-xs font-bold text-[#F1F5F9]">
              <Loader2 className="w-4 h-4 animate-spin text-[#6366F1] shrink-0" />
              <span>{stageText}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-500/12 border border-red-400/35 text-xs text-red-200">
              {errorMsg}
            </div>
          )}

          {outputUrl && outputItem && (
            <div className="rounded-2xl overflow-hidden bg-[#0E1326] border border-[#6366F1]/40">
              <video
                src={outputUrl}
                controls
                playsInline
                muted
                autoPlay
                className="w-full aspect-video bg-black"
              />
              <div className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#F1F5F9] truncate">
                    {outputItem.title}
                  </div>
                  <div className="text-[11px] text-[#9CA3AF]">
                    {isRtl ? "تم الحفظ في السجل (الفيديوهات)" : "Saved in Vault (Videos)"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="min-h-[40px] px-4 rounded-xl luxury-gold-btn text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                >
                  <Download className="w-4 h-4" />
                  <span>{isRtl ? "تحميل" : "Download"}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
