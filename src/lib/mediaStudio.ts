import type { ImageEditPlan, VideoPlan } from "../types/stimai";

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    // Never set crossOrigin on blob:/data: URLs — Safari & Android WebViews can reject SVG blobs
    if (/^https?:/i.test(src)) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("تعذر تحميل الصورة للمعالجة."));
    img.src = src;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType = "image/png"): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("تعذر تصدير الصورة."));
      },
      mimeType,
      0.95
    );
  });
}

function drawStWatermark(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number
): void {
  const minSide = Math.min(width, height);
  const fontSize = Math.max(12, Math.round(minSide * 0.022));
  const padX = Math.max(14, Math.round(width * 0.024));
  const padY = Math.max(10, Math.round(height * 0.022));
  ctx.save();
  ctx.font = `700 ${fontSize}px Outfit, Cairo, sans-serif`;
  ctx.textAlign = "right";
  ctx.textBaseline = "bottom";
  ctx.shadowColor = "rgba(0, 0, 0, 0.72)";
  ctx.shadowBlur = 6;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 1;
  ctx.fillStyle = "rgba(226, 232, 240, 0.58)";
  ctx.fillText("ST", width - padX, height - padY);
  ctx.restore();
}

export async function renderEditedImage(sourceUrl: string, plan: ImageEditPlan): Promise<Blob> {
  const img = await loadImageElement(sourceUrl);
  const maxDim = 1440;
  let width = img.naturalWidth || 1024;
  let height = img.naturalHeight || 1024;
  if (width > maxDim || height > maxDim) {
    const ratio = Math.min(maxDim / width, maxDim / height);
    width = Math.round(width * ratio);
    height = Math.round(height * ratio);
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable");

  const brightness = Math.max(40, Math.min(180, plan.brightness || 100));
  const contrast = Math.max(50, Math.min(180, plan.contrast || 100));
  const saturate = Math.max(0, Math.min(220, plan.saturate || 100));
  const sepia = Math.max(0, Math.min(100, plan.sepia || 0));
  const grayscale = Math.max(0, Math.min(100, plan.grayscale || 0));
  const hueRotate = plan.hueRotate || 0;
  const blur = Math.max(0, Math.min(8, plan.blur || 0));

  ctx.filter = `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturate}%) sepia(${sepia}%) grayscale(${grayscale}%) hue-rotate(${hueRotate}deg) blur(${blur}px)`;
  ctx.drawImage(img, 0, 0, width, height);
  ctx.filter = "none";

  // Warmth or Gold glow overlay
  if (plan.warmth > 0) {
    ctx.fillStyle = `rgba(99, 102, 241, ${Math.min(0.28, plan.warmth * 0.003)})`;
    ctx.fillRect(0, 0, width, height);
  } else if (plan.warmth < 0) {
    ctx.fillStyle = `rgba(148, 163, 184, ${Math.min(0.25, Math.abs(plan.warmth) * 0.003)})`;
    ctx.fillRect(0, 0, width, height);
  }

  if (plan.glowGold) {
    const radial = ctx.createRadialGradient(
      width * 0.5,
      height * 0.35,
      width * 0.05,
      width * 0.5,
      height * 0.5,
      width * 0.7
    );
    radial.addColorStop(0, "rgba(56, 189, 248, 0.16)");
    radial.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, width, height);
  }

  // Vignette
  if (plan.vignette > 0) {
    const alpha = Math.min(0.75, plan.vignette * 0.008);
    const vig = ctx.createRadialGradient(
      width / 2,
      height / 2,
      Math.min(width, height) * 0.3,
      width / 2,
      height / 2,
      Math.max(width, height) * 0.72
    );
    vig.addColorStop(0, "rgba(0,0,0,0)");
    vig.addColorStop(1, `rgba(0,0,0,${alpha})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);
  }

  // Luxury Frame
  if (plan.frameStyle === "gold" || plan.frameStyle === "silver") {
    const border = Math.max(8, Math.round(Math.min(width, height) * 0.025));
    ctx.strokeStyle = plan.frameStyle === "gold" ? "#6366F1" : "#CBD5E1";
    ctx.lineWidth = border;
    ctx.strokeRect(border / 2, border / 2, width - border, height - border);
  } else if (plan.frameStyle === "cinema") {
    const bar = Math.round(height * 0.08);
    ctx.fillStyle = "#030408";
    ctx.fillRect(0, 0, width, bar);
    ctx.fillRect(0, height - bar, width, bar);
  }

  // Text Overlay
  if (plan.overlayText && plan.overlayText.trim()) {
    const fontSize = Math.max(24, Math.round(width * 0.055));
    ctx.font = `700 ${fontSize}px Cairo, Outfit, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const y =
      plan.textPosition === "top"
        ? height * 0.14
        : plan.textPosition === "center"
        ? height * 0.5
        : height * 0.86;
    ctx.shadowColor = "rgba(0,0,0,0.8)";
    ctx.shadowBlur = 16;
    ctx.fillStyle = plan.textColor || "#38BDF8";
    ctx.fillText(plan.overlayText.trim(), width / 2, y, width * 0.88);
    ctx.shadowBlur = 0;
  }

  drawStWatermark(ctx, width, height);

  return canvasToBlob(canvas, "image/png");
}

function defaultFallbackSvg(title = "STiM Ai"): string {
  const safeTitle = title.replace(/[<>&"']/g, "").slice(0, 28) || "STiM Ai";
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024"><defs><radialGradient id="bg" cx="50%" cy="42%" r="60%"><stop offset="0%" stop-color="#6366F1" stop-opacity="0.38"/><stop offset="55%" stop-color="#141B35"/><stop offset="100%" stop-color="#060812"/></radialGradient><linearGradient id="gold" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="#F1F5F9"/><stop offset="50%" stop-color="#6366F1"/><stop offset="100%" stop-color="#7C3AED"/></linearGradient></defs><rect width="1024" height="1024" fill="url(#bg)"/><circle cx="512" cy="460" r="245" fill="none" stroke="url(#gold)" stroke-width="10"/><circle cx="512" cy="460" r="195" fill="none" stroke="#E5E7EB" stroke-opacity="0.45" stroke-width="3" stroke-dasharray="16 12"/><polygon points="512,300 555,415 675,415 578,486 614,600 512,530 410,600 446,486 349,415 469,415" fill="url(#gold)" opacity="0.92"/><text x="512" y="810" text-anchor="middle" fill="#F1F5F9" font-family="Cairo, Outfit, sans-serif" font-size="56" font-weight="700">${safeTitle}</text></svg>`;
}

function sanitizeSvg(svgRaw: string, fallbackTitle?: string): string {
  let clean = (svgRaw || "").trim();
  // Extract strictly <svg>...</svg> block if surrounded by commentary or fences
  const match = clean.match(/<svg[\s\S]*<\/svg>/i);
  if (match) {
    clean = match[0];
  } else {
    clean = defaultFallbackSvg(fallbackTitle);
  }
  clean = clean.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, "");
  clean = clean.replace(/<foreignObject[\s\S]*?>[\s\S]*?<\/foreignObject>/gi, "");
  clean = clean.replace(/\son\w+="[^"]*"/gi, "");
  clean = clean.replace(/\son\w+='[^']*'/gi, "");
  // Escape bare ampersands that break XML SVG parsers
  clean = clean.replace(/&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/g, "&amp;");
  if (!/xmlns\s*=/i.test(clean)) {
    clean = clean.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }
  if (!/width\s*=/i.test(clean.slice(0, 260))) {
    clean = clean.replace(/<svg/i, '<svg width="1024" height="1024"');
  }
  return clean;
}

function drawFallbackArtworkCanvas(title = "STiM Ai"): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 1024;
  canvas.height = 1024;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("Canvas context unavailable"));

  const bg = ctx.createRadialGradient(512, 420, 40, 512, 512, 680);
  bg.addColorStop(0, "rgba(99, 102, 241, 0.42)");
  bg.addColorStop(0.55, "#141B35");
  bg.addColorStop(1, "#030408");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1024, 1024);

  ctx.strokeStyle = "#6366F1";
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(512, 460, 240, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "rgba(229,231,235,0.45)";
  ctx.lineWidth = 3;
  ctx.setLineDash([14, 12]);
  ctx.beginPath();
  ctx.arc(512, 460, 190, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = "#F1F5F9";
  ctx.font = "700 62px Cairo, Outfit, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(title.slice(0, 26) || "Artwork", 512, 460, 420);

  drawStWatermark(ctx, 1024, 1024);

  return canvasToBlob(canvas, "image/png");
}

export async function renderSvgToPng(svgCode: string, fallbackTitle?: string): Promise<Blob> {
  const safeSvg = sanitizeSvg(svgCode, fallbackTitle);
  const encoded = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(safeSvg);
  try {
    const img = await loadImageElement(encoded);
    const canvas = document.createElement("canvas");
    canvas.width = 1024;
    canvas.height = 1024;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas context unavailable");
    ctx.fillStyle = "#030408";
    ctx.fillRect(0, 0, 1024, 1024);
    ctx.drawImage(img, 0, 0, 1024, 1024);
    drawStWatermark(ctx, 1024, 1024);
    return await canvasToBlob(canvas, "image/png");
  } catch {
    // Guaranteed crisp fallback artwork if SVG XML is malformed
    return await drawFallbackArtworkCanvas(fallbackTitle);
  }
}

function pickSupportedVideoMime(): string {
  if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) {
    return "";
  }
  const candidates = [
    "video/webm;codecs=vp9",
    "video/webm;codecs=vp8",
    "video/webm",
    "video/mp4;codecs=avc1.42E01E",
    "video/mp4",
  ];
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c)) return c;
    } catch {
      // Ignore
    }
  }
  return "";
}

export async function renderVideoFromPlan(
  plan: VideoPlan,
  sourceMedia?: { kind: "image" | "video"; url: string }
): Promise<Blob> {
  const width = 960;
  const height = 540;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas context unavailable");

  const mimeType = pickSupportedVideoMime();
  if (!mimeType || typeof canvas.captureStream !== "function") {
    throw new Error(
      "المتصفح الحالي لا يدعم تصدير الفيديو المباشر — جرّب متصفح Chrome أو Safari الحديث."
    );
  }

  let sourceImg: HTMLImageElement | null = null;
  let sourceVideo: HTMLVideoElement | null = null;

  if (sourceMedia?.kind === "image") {
    sourceImg = await loadImageElement(sourceMedia.url).catch(() => null);
  } else if (sourceMedia?.kind === "video") {
    sourceVideo = document.createElement("video");
    sourceVideo.src = sourceMedia.url;
    sourceVideo.muted = true;
    sourceVideo.playsInline = true;
    await new Promise<void>((resolve) => {
      if (!sourceVideo) return resolve();
      const timeout = window.setTimeout(resolve, 2500);
      sourceVideo.onloadeddata = () => {
        window.clearTimeout(timeout);
        resolve();
      };
      sourceVideo.onerror = () => {
        window.clearTimeout(timeout);
        sourceVideo = null;
        resolve();
      };
    });
  }

  // Clamp cleanly to 4–7 seconds so rendering is fast on phones and never hangs
  const durationMs = Math.max(4000, Math.min(7000, (plan.durationSec || 5) * 1000));
  const stream = canvas.captureStream(25);
  const recorderOptions: MediaRecorderOptions = {
    mimeType,
    videoBitsPerSecond: 2_200_000,
  };
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, recorderOptions);
  } catch {
    recorder = new MediaRecorder(stream);
  }

  const outputMime = (recorder.mimeType || mimeType || "video/webm").split(";")[0];
  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (e) => {
    if (e.data && e.data.size > 0) chunks.push(e.data);
  };

  const recordingFinished = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      if (chunks.length === 0) {
        reject(new Error("تعذر تسجيل إطارات الفيديو — أعد المحاولة."));
        return;
      }
      resolve(new Blob(chunks, { type: outputMime }));
    };
    recorder.onerror = () => {
      reject(new Error("حدث خطأ أثناء تسجيل الفيديو."));
    };
  });

  const particles = Array.from({ length: 28 }, (_, i) => ({
    x: ((i * 137) % 100) / 100,
    y: ((i * 293) % 100) / 100,
    r: 1.5 + (i % 4),
    speed: 0.02 + (i % 5) * 0.012,
  }));

  const scenes =
    plan.scenes && plan.scenes.length > 0
      ? plan.scenes
      : [
          {
            headline: plan.overlayTitle || "",
            subtext: plan.overlaySubtitle || "",
            bgStart: "#030408",
            bgEnd: "#0F1630",
          },
        ];

  const renderFrame = (progress: number) => {
    const sceneIdx = Math.min(
      scenes.length - 1,
      Math.floor(progress * scenes.length)
    );
    const scene = scenes[sceneIdx];

    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    bgGrad.addColorStop(0, scene.bgStart || "#030408");
    bgGrad.addColorStop(1, scene.bgEnd || "#0B1022");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);

    if (sourceImg) {
      ctx.save();
      ctx.filter = plan.filterCss || "contrast(110%) saturate(112%)";
      const scale =
        plan.motionStyle === "ken_burns_pan" ? 1.12 : 1.04 + progress * 0.14;
      const offsetX =
        plan.motionStyle === "ken_burns_pan" ? (progress - 0.5) * 60 : 0;
      const drawW = width * scale;
      const drawH = height * scale;
      const imgAspect = sourceImg.naturalWidth / Math.max(1, sourceImg.naturalHeight);
      const canvasAspect = drawW / drawH;
      let sx = 0,
        sy = 0,
        sw = sourceImg.naturalWidth,
        sh = sourceImg.naturalHeight;
      if (imgAspect > canvasAspect) {
        sw = sourceImg.naturalHeight * canvasAspect;
        sx = (sourceImg.naturalWidth - sw) / 2;
      } else {
        sh = sourceImg.naturalWidth / canvasAspect;
        sy = (sourceImg.naturalHeight - sh) / 2;
      }
      ctx.drawImage(
        sourceImg,
        sx,
        sy,
        sw,
        sh,
        (width - drawW) / 2 + offsetX,
        (height - drawH) / 2,
        drawW,
        drawH
      );
      ctx.restore();
    } else if (sourceVideo && sourceVideo.readyState >= 2) {
      ctx.save();
      ctx.filter = plan.filterCss || "contrast(108%) saturate(110%)";
      ctx.drawImage(sourceVideo, 0, 0, width, height);
      ctx.restore();
    }

    const scrim = ctx.createLinearGradient(0, 0, 0, height);
    scrim.addColorStop(0, "rgba(7,7,9,0.32)");
    scrim.addColorStop(0.5, "rgba(7,7,9,0.16)");
    scrim.addColorStop(1, "rgba(7,7,9,0.82)");
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 0, width, height);

    const accent = plan.accentColor || "#6366F1";
    ctx.save();
    for (const p of particles) {
      const px = ((p.x + progress * p.speed * 4) % 1) * width;
      const py = ((p.y - progress * p.speed * 3 + 1) % 1) * height;
      ctx.beginPath();
      ctx.arc(px, py, p.r, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(56, 189, 248, 0.42)";
      ctx.fill();
    }

    if (!sourceImg && !sourceVideo) {
      ctx.translate(width / 2, height * 0.42);
      ctx.rotate(progress * Math.PI * 0.85);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, 120 + Math.sin(progress * Math.PI * 4) * 10, 0, Math.PI * 1.65);
      ctx.stroke();
      ctx.strokeStyle = "rgba(212, 216, 224, 0.5)";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, 92, Math.PI * 0.25, Math.PI * 1.85);
      ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = "rgba(99, 102, 241, 0.5)";
    ctx.lineWidth = 2;
    ctx.strokeRect(18, 18, width - 36, height - 36);

    const titleText = scene.headline || plan.overlayTitle || "";
    const subText = scene.subtext || plan.overlaySubtitle || "";
    if (titleText) {
      ctx.save();
      ctx.textAlign = "center";
      ctx.fillStyle = "#E0F2FE";
      ctx.shadowColor = "rgba(0,0,0,0.85)";
      ctx.shadowBlur = 18;
      ctx.font = "700 34px Cairo, Outfit, sans-serif";
      ctx.fillText(titleText, width / 2, height - 108, width - 110);
      if (subText) {
        ctx.fillStyle = "#CBD5E1";
        ctx.font = "400 20px Cairo, Outfit, sans-serif";
        ctx.fillText(subText, width / 2, height - 64, width - 120);
      }
      ctx.restore();
    }

    drawStWatermark(ctx, width, height);
  };

  // Paint initial frame before starting recorder so frame 0 is never black
  renderFrame(0);
  recorder.start(200);
  if (sourceVideo) {
    sourceVideo.currentTime = 0;
    await sourceVideo.play().catch(() => {});
  }

  const start = performance.now();
  await new Promise<void>((resolve) => {
    const interval = window.setInterval(() => {
      const elapsed = performance.now() - start;
      const progress = Math.min(1, elapsed / durationMs);
      renderFrame(progress);
      if (elapsed >= durationMs) {
        window.clearInterval(interval);
        if (sourceVideo) sourceVideo.pause();
        try {
          if (recorder.state !== "inactive") recorder.stop();
        } catch {
          // Ignore stop race
        }
        resolve();
      }
    }, 40);
  });

  return recordingFinished;
}
