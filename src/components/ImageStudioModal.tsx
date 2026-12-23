import { useEffect, useRef, useState } from "react";
import {
  Download,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";
import type { UiStrings } from "../lib/i18n";
import { renderEditedImage, renderSvgToPng } from "../lib/mediaStudio";
import { saveMediaItem } from "../lib/vaultDb";
import type {
  LanguageCode,
  MediaPlanResponse,
  SavedMediaItem,
} from "../types/stimai";

interface ImageStudioModalProps {
  open: boolean;
  onClose: () => void;
  language: LanguageCode;
  strings: UiStrings;
  onImageSaved: (item: SavedMediaItem) => void;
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

function createImgId(): string {
  return `image_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function ImageStudioModal({
  open,
  onClose,
  language,
  strings,
  onImageSaved,
}: ImageStudioModalProps) {
  const isRtl = strings.dir === "rtl";
  const [prompt, setPrompt] = useState("");
  const [sourceImg, setSourceImg] = useState<{
    data: string;
    mimeType: string;
    previewUrl: string;
    name: string;
  } | null>(null);
  const [isWorking, setIsWorking] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [outputUrl, setOutputUrl] = useState<string | null>(null);
  const [outputItem, setOutputItem] = useState<SavedMediaItem | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const sourcePreviewRef = useRef<string | null>(null);
  const outputUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (sourcePreviewRef.current) URL.revokeObjectURL(sourcePreviewRef.current);
      if (outputUrlRef.current) URL.revokeObjectURL(outputUrlRef.current);
    };
  }, []);

  if (!open) return null;

  const handlePickPhoto = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const base64 = await fileToBase64(file);
    if (sourcePreviewRef.current) URL.revokeObjectURL(sourcePreviewRef.current);
    const previewUrl = URL.createObjectURL(file);
    sourcePreviewRef.current = previewUrl;
    setSourceImg({
      data: base64,
      mimeType: file.type || "image/jpeg",
      previewUrl,
      name: file.name,
    });
  };

  const clearPhoto = () => {
    if (sourcePreviewRef.current) {
      URL.revokeObjectURL(sourcePreviewRef.current);
      sourcePreviewRef.current = null;
    }
    setSourceImg(null);
  };

  const handleGenerate = async () => {
    if (!prompt.trim() || isWorking) return;
    setIsWorking(true);
    setErrorMsg("");

    try {
      const res = await fetch("/api/media-plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: prompt.trim(),
          modeHint: sourceImg ? "image_edit" : "image_create",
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
            (isRtl ? "تعذر تصميم الصورة الآن." : "Could not create artwork.")
        );
      }

      let pngBlob: Blob;
      let title = prompt.trim().slice(0, 38) || "Artwork";
      let source: "created" | "edited" = "created";

      if (sourceImg && planData.imageEdit) {
        source = "edited";
        title = sourceImg.name.replace(/\.[^/.]+$/, "");
        pngBlob = await renderEditedImage(sourceImg.previewUrl, planData.imageEdit);
      } else {
        title = planData.svgArtwork?.title || title;
        pngBlob = await renderSvgToPng(
          planData.svgArtwork?.svgCode || "",
          title
        );
      }

      const saved: SavedMediaItem = {
        id: createImgId(),
        kind: "image",
        title,
        source,
        mimeType: "image/png",
        blob: pngBlob,
        createdAt: Date.now(),
      };
      await saveMediaItem(saved);
      onImageSaved(saved);

      if (outputUrlRef.current) URL.revokeObjectURL(outputUrlRef.current);
      const url = URL.createObjectURL(pngBlob);
      outputUrlRef.current = url;
      setOutputUrl(url);
      setOutputItem(saved);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isRtl
          ? "حدث خطأ أثناء تصميم الصورة."
          : "Image creation failed."
      );
    } finally {
      setIsWorking(false);
    }
  };

  const handleDownload = () => {
    if (!outputUrl || !outputItem) return;
    const a = document.createElement("a");
    a.href = outputUrl;
    a.download = `${
      outputItem.title.replace(/[^\p{L}\p{N}_-]+/gu, "_") || "image"
    }.png`;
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
      aria-label={isRtl ? "استوديو الصور والتصاميم" : "AI Image Studio"}
    >
      <header className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-[#6366F1]/25 bg-[#090C18]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 via-[#6366F1] to-purple-500 text-white flex items-center justify-center shrink-0">
            <ImageIcon className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-[#F1F5F9] truncate">
              {isRtl ? "استوديو الصور والتصاميم" : "AI Image Studio"}
            </h2>
            <p className="text-[11px] text-[#9CA3AF] truncate">
              {isRtl
                ? "تصميم شعارات ورسومات فنية مجانية + تعديل صورك بعلامة ST صغيرة تحت"
                : "Free vector/artwork designs & real photo edits with a subtle ST mark"}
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
                  onClick={clearPhoto}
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
                sourceImg
                  ? isRtl
                    ? "اوصف التعديل: إضاءة ذهبية، إطار سينمائي، كتابة اسم على الصورة..."
                    : "Describe edit: gold glow, cinema frame, text overlay..."
                  : isRtl
                  ? "مثال: شعار ذهبي فخم أو رسمة لغروب الشمس فوق الأهرامات..."
                  : "e.g., Luxury golden emblem logo or sunset over the pyramids artwork..."
              }
              className="w-full bg-transparent text-sm text-[#F3F4F6] placeholder-[#6B7280] focus:outline-none resize-none leading-relaxed"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handlePickPhoto}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="min-h-[40px] px-3.5 rounded-xl border border-white/15 bg-white/5 text-[#E5E7EB] hover:border-[#6366F1]/60 text-xs font-semibold inline-flex items-center gap-2"
              >
                <ImagePlus className="w-4 h-4 text-[#6366F1]" />
                <span>{isRtl ? "تعديل صورة من جهازك" : "Upload Photo to Edit"}</span>
              </button>
              <button
                type="button"
                disabled={isWorking || !prompt.trim()}
                onClick={handleGenerate}
                className="min-h-[42px] px-5 rounded-xl luxury-gold-btn text-white text-xs font-bold inline-flex items-center gap-2 hover:brightness-110 disabled:opacity-40"
              >
                {isWorking ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>
                  {isWorking
                    ? isRtl
                      ? "جاري التصميم..."
                      : "Creating..."
                    : isRtl
                    ? "صمّم الصورة الآن"
                    : "Create Image"}
                </span>
              </button>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-white/5 border border-white/10 text-[11px] text-[#94A3B8] leading-relaxed">
            {isRtl
              ? "ملاحظة: في الوضع المجاني يقدّم الاستوديو تصميمات فنية وشعارات مرسومة بجودة عالية + تعديل صورك الحقيقية، مع علامة ST صغيرة في الأسفل على جنب فقط."
              : "Note: Free mode creates crisp illustrated artwork/logos plus full photo editing on your uploaded images, with only a small ST corner mark."}
          </div>

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-500/12 border border-red-400/35 text-xs text-red-200">
              {errorMsg}
            </div>
          )}

          {outputUrl && outputItem && (
            <div className="rounded-2xl overflow-hidden bg-[#0E1326] border border-[#6366F1]/40">
              <img
                src={outputUrl}
                alt={outputItem.title}
                className="w-full max-h-[60vh] object-contain bg-black"
              />
              <div className="p-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-[#F1F5F9] truncate">
                    {outputItem.title}
                  </div>
                  <div className="text-[11px] text-[#9CA3AF]">
                    {isRtl ? "تم الحفظ في السجل بعلامة ST صغيرة" : "Saved in Vault with small ST mark"}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleDownload}
                  className="min-h-[40px] px-4 rounded-xl luxury-gold-btn text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0"
                >
                  <Download className="w-4 h-4" />
                  <span>{isRtl ? "تحميل PNG" : "Download PNG"}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
