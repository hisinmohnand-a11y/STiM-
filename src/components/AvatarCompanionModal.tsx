import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRightLeft,
  Crown,
  Eraser,
  Lock,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Pause,
  PenTool,
  PhoneOff,
  Play,
  Volume2,
  Wind,
  X,
} from "lucide-react";
import malePortraitUrl from "../assets/images/companion_male_1797599297604.jpg";
import femalePortraitUrl from "../assets/images/companion_female_1797599298272.jpg";
import yaraPortraitUrl from "../assets/images/companion_yara_1797610965186.jpg";
import teacherPortraitUrl from "../assets/images/companion_teacher_1797631058777.jpg";
import doctorPortraitUrl from "../assets/images/companion_doctor_v3_1797631489793.jpg";
import psychologistPortraitUrl from "../assets/images/companion_psychologist_v3_1797632657132.jpg";
import { readStoredOwnerToken } from "../lib/authClient";
import type { UiStrings } from "../lib/i18n";
import type { LanguageCode } from "../types/stimai";

export type CompanionGender =
  | "male"
  | "female"
  | "yara"
  | "teacher"
  | "doctor"
  | "psychologist";
type PsyTheme = "teal" | "amber" | "sage" | "indigo";
type CallStatus = "idle" | "connecting" | "listening" | "speaking" | "error";

interface AvatarCompanionModalProps {
  open: boolean;
  onClose: () => void;
  language: LanguageCode;
  strings: UiStrings;
  isUnlocked: boolean;
  onRequirePayment: () => void;
}

interface HandBox {
  x: number;
  y: number;
  w: number;
  h: number;
  pivotX: number;
  pivotY: number;
  dir: -1 | 1;
}

interface EyeBox {
  x: number;
  y: number;
  rx: number;
  ry: number;
  lidSampleOffset?: number;
  solidEyelid?: {
    creaseRgb: string;
    midRgb: string;
    lowerRgb: string;
    lashAlpha?: number;
  };
}

interface PortraitLandmarks {
  leftEye: EyeBox;
  rightEye: EyeBox;
  mouth: { x: number; y: number; halfW: number; cornerLift: number };
  chinEndY: number;
  browCenter: { x: number; y: number };
  cheeks: { leftX: number; rightX: number; y: number };
  faceDirtyBox: { x: number; y: number; w: number; h: number };
  leftHand: HandBox;
  rightHand: HandBox;
  handsDirtyBox: { x: number; y: number; w: number; h: number };
  backdropHex: string;
  hasHands?: boolean;
  blinkIntervalMinMs?: number;
  blinkIntervalJitterMs?: number;
  blinkDurationMs?: number;
}

// Half-res (448x600) pixel-measured coordinates
const PORTRAIT_CONFIG: Record<
  CompanionGender,
  { src: string; landmarks: PortraitLandmarks }
> = {
  male: {
    src: malePortraitUrl,
    landmarks: {
      leftEye: {
        x: 204.0,
        y: 122.0,
        rx: 10.4,
        ry: 3.6,
        solidEyelid: {
          creaseRgb: "rgb(112, 80, 62)",
          midRgb: "rgb(164, 128, 108)",
          lowerRgb: "rgb(142, 108, 90)",
          lashAlpha: 0.9,
        },
      },
      rightEye: {
        x: 243.5,
        y: 121.0,
        rx: 10.4,
        ry: 3.6,
        solidEyelid: {
          creaseRgb: "rgb(92, 64, 48)",
          midRgb: "rgb(126, 94, 74)",
          lowerRgb: "rgb(108, 78, 60)",
          lashAlpha: 0.9,
        },
      },
      mouth: { x: 224.5, y: 168.5, halfW: 18, cornerLift: -1.3 },
      chinEndY: 206,
      browCenter: { x: 224, y: 112 },
      cheeks: { leftX: 196, rightX: 252, y: 145 },
      faceDirtyBox: { x: 170, y: 102, w: 108, h: 114 },
      leftHand: { x: 52, y: 465, w: 78, h: 135, pivotX: 86, pivotY: 472, dir: -1 },
      rightHand: { x: 314, y: 465, w: 80, h: 135, pivotX: 356, pivotY: 472, dir: 1 },
      handsDirtyBox: { x: 40, y: 446, w: 368, h: 154 },
      backdropHex: "#090D1A",
      hasHands: true,
      blinkIntervalMinMs: 1700,
      blinkIntervalJitterMs: 0,
      blinkDurationMs: 300,
    },
  },
  female: {
    src: femalePortraitUrl,
    landmarks: {
      leftEye: {
        x: 196.0,
        y: 127.5,
        rx: 11.8,
        ry: 3.9,
        solidEyelid: {
          creaseRgb: "rgb(138, 96, 76)",
          midRgb: "rgb(186, 140, 116)",
          lowerRgb: "rgb(164, 118, 96)",
          lashAlpha: 0.9,
        },
      },
      rightEye: {
        x: 255.0,
        y: 127.0,
        rx: 11.8,
        ry: 3.9,
        solidEyelid: {
          creaseRgb: "rgb(112, 76, 60)",
          midRgb: "rgb(156, 116, 96)",
          lowerRgb: "rgb(134, 96, 78)",
          lashAlpha: 0.9,
        },
      },
      mouth: { x: 225.5, y: 182.0, halfW: 21.5, cornerLift: -2.8 },
      chinEndY: 226,
      browCenter: { x: 225, y: 114 },
      cheeks: { leftX: 192, rightX: 260, y: 152 },
      faceDirtyBox: { x: 166, y: 104, w: 120, h: 130 },
      leftHand: { x: 106, y: 500, w: 118, h: 100, pivotX: 116, pivotY: 572, dir: -1 },
      rightHand: { x: 222, y: 500, w: 118, h: 100, pivotX: 328, pivotY: 572, dir: 1 },
      handsDirtyBox: { x: 88, y: 476, w: 270, h: 124 },
      backdropHex: "#0B1020",
      hasHands: true,
      blinkIntervalMinMs: 1700,
      blinkIntervalJitterMs: 0,
      blinkDurationMs: 300,
    },
  },
  yara: {
    src: yaraPortraitUrl,
    landmarks: {
      leftEye: {
        x: 188.5,
        y: 199.5,
        rx: 14.2,
        ry: 5.5,
        lidSampleOffset: 7.0,
        solidEyelid: {
          creaseRgb: "rgb(142, 102, 86)",
          midRgb: "rgb(196, 156, 138)",
          lowerRgb: "rgb(178, 136, 118)",
          lashAlpha: 0.9,
        },
      },
      rightEye: {
        x: 260.5,
        y: 198.5,
        rx: 14.2,
        ry: 5.5,
        lidSampleOffset: 7.0,
        solidEyelid: {
          creaseRgb: "rgb(124, 86, 74)",
          midRgb: "rgb(180, 140, 124)",
          lowerRgb: "rgb(162, 122, 108)",
          lashAlpha: 0.9,
        },
      },
      mouth: { x: 225.0, y: 274.8, halfW: 26.5, cornerLift: -1.2 },
      chinEndY: 320,
      browCenter: { x: 225, y: 184 },
      cheeks: { leftX: 185, rightX: 266, y: 238 },
      faceDirtyBox: { x: 155, y: 170, w: 140, h: 158 },
      leftHand: { x: 0, y: 468, w: 112, h: 132, pivotX: 84, pivotY: 482, dir: -1 },
      rightHand: { x: 336, y: 468, w: 112, h: 132, pivotX: 364, pivotY: 482, dir: 1 },
      handsDirtyBox: { x: 0, y: 446, w: 448, h: 154 },
      backdropHex: "#020b11",
      hasHands: true,
      blinkIntervalMinMs: 1700,
      blinkIntervalJitterMs: 0,
      blinkDurationMs: 300,
    },
  },
  teacher: {
    src: teacherPortraitUrl,
    landmarks: {
      leftEye: {
        x: 202.0,
        y: 209.0,
        rx: 11.2,
        ry: 3.8,
        solidEyelid: {
          creaseRgb: "rgb(112, 76, 56)",
          midRgb: "rgb(168, 122, 98)",
          lowerRgb: "rgb(146, 102, 80)",
          lashAlpha: 0.9,
        },
      },
      rightEye: {
        x: 244.5,
        y: 208.0,
        rx: 11.2,
        ry: 3.8,
        solidEyelid: {
          creaseRgb: "rgb(92, 62, 46)",
          midRgb: "rgb(142, 100, 78)",
          lowerRgb: "rgb(122, 84, 64)",
          lashAlpha: 0.9,
        },
      },
      mouth: { x: 224.0, y: 253.5, halfW: 22.0, cornerLift: -2.0 },
      chinEndY: 289,
      browCenter: { x: 224, y: 196 },
      cheeks: { leftX: 196, rightX: 252, y: 230 },
      faceDirtyBox: { x: 170, y: 185, w: 110, h: 112 },
      leftHand: { x: 30, y: 452, w: 100, h: 148, pivotX: 88, pivotY: 472, dir: -1 },
      rightHand: { x: 318, y: 452, w: 100, h: 148, pivotX: 360, pivotY: 472, dir: 1 },
      handsDirtyBox: { x: 22, y: 438, w: 404, h: 162 },
      backdropHex: "#12191c",
      hasHands: true,
      blinkIntervalMinMs: 1700,
      blinkIntervalJitterMs: 0,
      blinkDurationMs: 300,
    },
  },
  doctor: {
    src: doctorPortraitUrl,
    landmarks: {
      leftEye: {
        x: 198.0,
        y: 121.5,
        rx: 11.2,
        ry: 4.0,
        solidEyelid: {
          creaseRgb: "rgb(122, 82, 64)",
          midRgb: "rgb(176, 130, 108)",
          lowerRgb: "rgb(154, 110, 88)",
          lashAlpha: 0.92,
        },
      },
      rightEye: {
        x: 249.0,
        y: 119.5,
        rx: 11.5,
        ry: 4.0,
        solidEyelid: {
          creaseRgb: "rgb(108, 74, 58)",
          midRgb: "rgb(158, 116, 96)",
          lowerRgb: "rgb(138, 98, 80)",
          lashAlpha: 0.92,
        },
      },
      mouth: { x: 225.0, y: 167.8, halfW: 26.0, cornerLift: -3.8 },
      chinEndY: 204,
      browCenter: { x: 224, y: 109 },
      cheeks: { leftX: 192, rightX: 256, y: 145 },
      faceDirtyBox: { x: 165, y: 98, w: 120, h: 118 },
      leftHand: { x: 0, y: 0, w: 1, h: 1, pivotX: 0, pivotY: 0, dir: -1 },
      rightHand: { x: 0, y: 0, w: 1, h: 1, pivotX: 0, pivotY: 0, dir: 1 },
      handsDirtyBox: { x: 0, y: 0, w: 1, h: 1 },
      backdropHex: "#10181b",
      hasHands: false,
      blinkIntervalMinMs: 1700,
      blinkIntervalJitterMs: 0,
      blinkDurationMs: 300,
    },
  },
  psychologist: {
    src: psychologistPortraitUrl,
    landmarks: {
      leftEye: {
        x: 202.0,
        y: 161.8,
        rx: 10.6,
        ry: 3.8,
        solidEyelid: {
          creaseRgb: "rgb(118, 84, 66)",
          midRgb: "rgb(174, 130, 106)",
          lowerRgb: "rgb(154, 112, 88)",
          lashAlpha: 0.92,
        },
      },
      rightEye: {
        x: 250.0,
        y: 160.2,
        rx: 10.6,
        ry: 3.8,
        solidEyelid: {
          creaseRgb: "rgb(110, 76, 58)",
          midRgb: "rgb(162, 120, 98)",
          lowerRgb: "rgb(142, 102, 80)",
          lashAlpha: 0.92,
        },
      },
      mouth: { x: 226.0, y: 208.2, halfW: 22.8, cornerLift: -3.4 },
      chinEndY: 245,
      browCenter: { x: 226, y: 149 },
      cheeks: { leftX: 196, rightX: 256, y: 185 },
      faceDirtyBox: { x: 170, y: 138, w: 116, h: 116 },
      leftHand: { x: 0, y: 0, w: 1, h: 1, pivotX: 0, pivotY: 0, dir: -1 },
      rightHand: { x: 0, y: 0, w: 1, h: 1, pivotX: 0, pivotY: 0, dir: 1 },
      handsDirtyBox: { x: 0, y: 0, w: 1, h: 1 },
      backdropHex: "#091418",
      hasHands: false,
      blinkIntervalMinMs: 1700,
      blinkIntervalJitterMs: 0,
      blinkDurationMs: 300,
    },
  },
};

const PSY_THEME_STYLES: Record<
  PsyTheme,
  {
    border: string;
    bg: string;
    orbOuter: string;
    orbInner: string;
    dot: string;
    accentText: string;
  }
> = {
  teal: {
    border: "border-teal-300/35",
    bg: "bg-[#081519]/95",
    orbOuter: "bg-teal-400/15 border-teal-300/40",
    orbInner: "from-teal-300/45 via-cyan-400/25 to-slate-900/40",
    dot: "bg-teal-300",
    accentText: "text-teal-200",
  },
  amber: {
    border: "border-indigo-400/35",
    bg: "bg-[#0B1022]/95",
    orbOuter: "bg-indigo-500/15 border-indigo-400/40",
    orbInner: "from-cyan-400/45 via-orange-300/25 to-stone-900/40",
    dot: "bg-cyan-300",
    accentText: "text-sky-200",
  },
  sage: {
    border: "border-emerald-300/35",
    bg: "bg-[#091511]/95",
    orbOuter: "bg-emerald-400/15 border-emerald-300/40",
    orbInner: "from-emerald-200/45 via-teal-400/20 to-stone-900/40",
    dot: "bg-emerald-300",
    accentText: "text-emerald-200",
  },
  indigo: {
    border: "border-indigo-300/35",
    bg: "bg-[#0d1020]/95",
    orbOuter: "bg-indigo-400/15 border-indigo-300/40",
    orbInner: "from-indigo-200/45 via-violet-400/25 to-slate-950/40",
    dot: "bg-indigo-300",
    accentText: "text-indigo-200",
  },
};

const HAPPY_REGEX =
  /(اضحك|ابتسم|ابتسام|افرح|فرح|سعيد|مبسوط|ضحك|ههه|أهلا|اهلا|مرحبا|السلام عليكم|صباح|مساء|مبروك|جميل|رائع|ممتاز|حلو|منور|تحت أمرك|يسعدني|بكل سرور|الحمد لله|شكرا|حبيبي|حبيبتي|بحبك|قلبي|روحي|عيوني|عمري|وحشتني|وحشتيني|حنين|حنيه|حنون|غالي|غاليه|نور عيني|يا قمر|happy|glad|great|smile|welcome|haha|awesome|wonderful|love|sweetheart|darling)/i;
const SAD_REGEX =
  /(ازعل|زعل|زعلان|حزن|حزين|آسف|اسف|معلش|تعبان|مشكلة|مشاكل|صعب|قلق|خايف|وجع|ألم|فقد|خسارة|للأسف|بعتذر|ضايق|مخنوق|ابكي|عابس|تكشر|كشر|غاضب|غضب|متعصب|متضايق|sad|sorry|unfortunately|hard|pain|upset|worried|cry|bad|angry|frown)/i;

function detectMoodFromText(text: string): number | null {
  if (!text.trim()) return null;
  if (SAD_REGEX.test(text)) return -1;
  if (HAPPY_REGEX.test(text)) return 1;
  return null;
}

function appendTranscriptSmart(prev: string, incoming: string): string {
  const chunk = incoming.replace(/\r/g, "");
  if (!chunk.trim()) return prev;
  if (!prev) return chunk.trimStart();
  if (chunk.trim().startsWith(prev.trim()) && chunk.length >= prev.length) {
    return chunk.trimStart();
  }
  const needsSpace =
    !/\s$/.test(prev) && !/^\s/.test(chunk) && !/^[،,.!?؟:;)]/.test(chunk);
  return prev + (needsSpace ? " " : "") + chunk;
}

function splitBoardLines(raw: string): string[] {
  const cleaned = raw.trim();
  if (!cleaned) return [];
  const pieces = cleaned
    .replace(/(أولاً|ثانياً|ثالثاً|رابعاً|خامساً|الخطوة\s*\d+|النتيجة|القاعدة|القانون|المثال|الحل)\s*[:\-]?/g, "\n$1:")
    .replace(/([.!?؟])\s+/g, "$1\n")
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return pieces;
}

function resampleTo16k(input: Float32Array, inputRate: number): Float32Array {
  if (inputRate === 16000 || inputRate <= 0) return input;
  const ratio = inputRate / 16000;
  const newLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const srcIdx = i * ratio;
    const idx0 = Math.floor(srcIdx);
    const idx1 = Math.min(input.length - 1, idx0 + 1);
    const frac = srcIdx - idx0;
    output[i] = input[idx0] * (1 - frac) + input[idx1] * frac;
  }
  return output;
}

function float32ToPcm16Base64(float32: Float32Array): string {
  const int16 = new Int16Array(float32.length);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    int16[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  const bytes = new Uint8Array(int16.buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

const SILENT_WAV_DATA_URL =
  "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

interface WavQueueItem {
  url: string;
  env: Float32Array;
  durationSec: number;
  caption: string;
  isTurnStart: boolean;
  resetBoard: boolean;
}

const SAMPLE_RATE_24K = 24000;
const ENV_FRAME_SAMPLES = 480; // 20ms at 24kHz (50Hz lip-sync envelope)

function concatPcmChunksEven(chunks: Uint8Array[]): Uint8Array {
  let totalBytes = 0;
  for (const c of chunks) {
    totalBytes += c.byteLength - (c.byteLength % 2);
  }
  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const c of chunks) {
    const usable = c.byteLength - (c.byteLength % 2);
    merged.set(c.subarray(0, usable), offset);
    offset += usable;
  }
  return merged;
}

// Finds a quiet low-energy cut point near the tail of the buffer so chunks never chop mid-word
function findSilenceSplitByte(
  merged: Uint8Array,
  minKeepBytes: number,
  searchTailBytes: number
): number {
  const totalBytes = merged.byteLength - (merged.byteLength % 2);
  if (totalBytes <= minKeepBytes) return totalBytes;
  const searchStart = Math.max(
    minKeepBytes,
    totalBytes - Math.min(searchTailBytes, totalBytes - minKeepBytes)
  );
  const frameBytes = 480; // 10ms window
  const view = new DataView(merged.buffer, merged.byteOffset, totalBytes);
  let bestByte = totalBytes;
  let bestRms = Infinity;
  for (let b = totalBytes - frameBytes; b >= searchStart; b -= frameBytes) {
    let sumSq = 0;
    let count = 0;
    for (let i = b; i < b + frameBytes && i + 1 < totalBytes; i += 4) {
      const s = view.getInt16(i, true) / 32768;
      sumSq += s * s;
      count++;
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 1;
    if (rms < bestRms) {
      bestRms = rms;
      bestByte = b + frameBytes / 2;
      if (rms < 0.012) break; // crisp natural silence pause
    }
  }
  // Prefer clean silence gap; align to 2-byte sample boundary
  if (bestRms < 0.045) {
    return bestByte - (bestByte % 2);
  }
  return totalBytes;
}

function buildWavPacketFromPcm24k(
  pcmBytes: Uint8Array,
  gain = 1.08
): { blob: Blob; env: Float32Array; durationSec: number } {
  const totalBytes = pcmBytes.byteLength - (pcmBytes.byteLength % 2);
  const wavBuffer = new ArrayBuffer(44 + totalBytes);
  const view = new DataView(wavBuffer);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + totalBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE_24K, true);
  view.setUint32(28, SAMPLE_RATE_24K * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, totalBytes, true);

  const totalSamples = totalBytes / 2;
  const fadeSamples = Math.min(36, Math.floor(totalSamples / 10)); // ~1.5ms click-free ramp
  const frameCount = Math.max(1, Math.ceil(totalSamples / ENV_FRAME_SAMPLES));
  const env = new Float32Array(frameCount);
  const inView = new DataView(pcmBytes.buffer, pcmBytes.byteOffset, totalBytes);

  let outOffset = 44;
  let frameIdx = 0;
  let frameSumSq = 0;
  let frameSamples = 0;

  for (let sampleIdx = 0; sampleIdx < totalSamples; sampleIdx++) {
    let fade = 1.0;
    if (fadeSamples > 0) {
      if (sampleIdx < fadeSamples) {
        fade = sampleIdx / fadeSamples;
      } else if (sampleIdx >= totalSamples - fadeSamples) {
        fade = Math.max(0, (totalSamples - 1 - sampleIdx) / fadeSamples);
      }
    }
    const rawNorm = inView.getInt16(sampleIdx * 2, true) / 32768;
    const limited = Math.tanh(rawNorm * gain * fade);
    view.setInt16(outOffset, Math.round(limited * 32000), true);
    outOffset += 2;

    frameSumSq += rawNorm * rawNorm;
    frameSamples++;
    if (frameSamples >= ENV_FRAME_SAMPLES) {
      const rms = Math.sqrt(frameSumSq / frameSamples);
      // Map natural Arabic speech RMS (~0.02..0.24) smoothly to 0..1 mouth opening
      const mapped = rms < 0.016 ? 0 : Math.min(1, Math.pow((rms - 0.016) / 0.16, 0.72));
      env[frameIdx++] = mapped;
      frameSumSq = 0;
      frameSamples = 0;
    }
  }
  if (frameSamples > 0 && frameIdx < frameCount) {
    const rms = Math.sqrt(frameSumSq / frameSamples);
    env[frameIdx] = rms < 0.016 ? 0 : Math.min(1, Math.pow((rms - 0.016) / 0.16, 0.72));
  }

  return {
    blob: new Blob([wavBuffer], { type: "audio/wav" }),
    env,
    durationSec: totalSamples / SAMPLE_RATE_24K,
  };
}

function createAudioContextPreferred(sampleRate?: number): AudioContext {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) {
    throw new Error("AudioContext not supported");
  }
  if (sampleRate) {
    try {
      return new AudioCtx({ sampleRate });
    } catch {
      return new AudioCtx();
    }
  }
  return new AudioCtx();
}

function buildGreetingPrompt(
  gender: CompanionGender,
  language: LanguageCode
): string {
  if (/^ar/i.test(language)) {
    switch (gender) {
      case "male":
        return "أول ما المكالمة تفتح، رحّب فوراً بجملة مصرية محترمة جداً وذوق كآدم (6–9 كلمات) زي: أهلاً بحضرتك أنا آدم، تحت أمر حضرتك في أي سؤال.";
      case "female":
        return "أول ما المكالمة تفتح، رحّبي فوراً بجملة مصرية محترمة جداً وذوق كلينا (6–9 كلمات) زي: أهلاً بحضرتك أنا لينا، إزاي أقدر أساعد حضرتك؟";
      case "yara":
        return "أول ما المكالمة تفتح، رحّبي فوراً بجملة مصرية محترمة جداً وراقية كياره (6–9 كلمات) زي: أهلاً بحضرتك أنا ياره، تحت أمر حضرتك.";
      case "teacher":
        return "أول ما المكالمة تفتح، رحّب فوراً بجملة مصرية محترمة جداً كأستاذ كريم (6–9 كلمات) وقول إنك جاهز تشرح أي سؤال بدقة.";
      case "doctor":
        return "أول ما المكالمة تفتح، رحّبي فوراً بجملة مصرية محترمة ومطمئنة كدكتورة مريم (6–9 كلمات) وقولي إنك سامعة حضرتك.";
      case "psychologist":
        return "أول ما المكالمة تفتح، رحّبي فوراً بجملة مصرية هادية ومحترمة جداً كدكتورة سارة (6–9 كلمات) وقولي إنك سامعة حضرتك بكل اهتمام.";
    }
  }
  return "Greet me immediately in one short, extraordinarily polite and respectful sentence confirming you can hear me and are ready to help accurately.";
}

export function AvatarCompanionModal({
  open,
  onClose,
  language,
  strings,
  isUnlocked,
  onRequirePayment,
}: AvatarCompanionModalProps) {
  const [selectedGender, setSelectedGender] = useState<CompanionGender | null>(
    null
  );
  const [status, setStatus] = useState<CallStatus>("idle");
  const [errorText, setErrorText] = useState("");
  const [isMuted, setIsMuted] = useState(false);
  const [isHearingVoice, setIsHearingVoice] = useState(false);
  const [userTranscript, setUserTranscript] = useState("");
  const [aiTranscript, setAiTranscript] = useState("");
  const [boardText, setBoardText] = useState("");
  const [boardQuestion, setBoardQuestion] = useState("");
  const [boardExpanded, setBoardExpanded] = useState(false);
  const [psyTheme, setPsyTheme] = useState<PsyTheme>("teal");
  const [isBreathing, setIsBreathing] = useState(true);
  const [breathTick, setBreathTick] = useState(0);
  const [isAudioLocked, setIsAudioLocked] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const boardScrollRef = useRef<HTMLDivElement | null>(null);
  const resetBoardOnNextAiRef = useRef<boolean>(false);
  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const outputInputNodeRef = useRef<AudioNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const standbyAudioElRef = useRef<HTMLAudioElement | null>(null);
  const preloadedUrlRef = useRef<string>("");
  const turnChunkCountRef = useRef<number>(0);
  const pcmTurnChunksRef = useRef<Uint8Array[]>([]);
  const pcmTurnBytesRef = useRef<number>(0);
  const wavQueueRef = useRef<WavQueueItem[]>([]);
  const activeItemRef = useRef<WavQueueItem | null>(null);
  const activeChunkStartPerfRef = useRef<number>(0);
  const pendingCaptionRef = useRef<string>("");
  const isTurnStartRef = useRef<boolean>(true);
  const pendingBoardResetRef = useRef<boolean>(false);
  const shownCaptionRef = useRef<string>("");
  const shownBoardBaseRef = useRef<string>("");
  const lastBoardChunkUrlRef = useRef<string>("");
  const idleFlushTimerRef = useRef<number>(0);
  const handoffTriggeredForUrlRef = useRef<string>("");
  const streamIdRef = useRef<string>("");
  const streamModeRef = useRef<boolean>(false);
  const streamConfirmedRef = useRef<boolean>(false);
  const envTimelineRef = useRef<Array<{ t0: number; t1: number; env: number[] }>>([]);
  const lastAudioMetaMsRef = useRef<number>(0);
  const captionTimelineRef = useRef<
    Array<{ text: string; t0: number; isTurnStart: boolean; resetBoard: boolean }>
  >([]);
  const currentWavUrlRef = useRef<string>("");
  const lastTurnWavUrlRef = useRef<string>("");
  const isAudioPlayingRef = useRef<boolean>(false);
  const lastSpeakStartMsRef = useRef<number>(0);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const isCallActiveRef = useRef<boolean>(false);
  const isMutedRef = useRef<boolean>(false);
  const isHearingVoiceRef = useRef<boolean>(false);
  const hasConnectedRef = useRef<boolean>(false);
  const hasGreetedRef = useRef<boolean>(false);
  const reconnectCountRef = useRef<number>(0);
  const reconnectTimerRef = useRef<number>(0);
  const heartbeatTimerRef = useRef<number>(0);
  const voiceHoldTimerRef = useRef<number>(0);
  const audioEndTimerRef = useRef<number>(0);
  const userSpokeInBurstRef = useRef<boolean>(false);
  const userSpeechFramesRef = useRef<number>(0);
  const noiseFloorRef = useRef<number>(0.01);
  const audioEndCooldownUntilRef = useRef<number>(0);
  const speakingEndTimerRef = useRef<number>(0);
  const moodResetTimerRef = useRef<number>(0);

  const statusRef = useRef<CallStatus>("idle");
  const speechFastEnvRef = useRef<number>(0);
  const speechSlowEnvRef = useRef<number>(0);
  const mouthSmoothRef = useRef<number>(0);
  const handSmoothRef = useRef<number>(0);
  const targetMoodRef = useRef<number>(0.24); // subtle warm affection default, -1 sad, +1 happy
  const moodSmoothRef = useRef<number>(0.24);
  const nextBlinkAtRef = useRef<number>(performance.now() + 1700);
  const blinkStartAtRef = useRef<number>(-1);
  const nextWinkAtRef = useRef<number>(performance.now() + 2600);
  const winkStartAtRef = useRef<number>(-1);

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    isMutedRef.current = isMuted;
    if (isMuted) {
      isHearingVoiceRef.current = false;
      setIsHearingVoice(false);
    }
  }, [isMuted]);

  const updateMoodFromTranscript = useCallback((text: string) => {
    const detected = detectMoodFromText(text);
    if (detected !== null) {
      targetMoodRef.current = detected;
      if (moodResetTimerRef.current) {
        window.clearTimeout(moodResetTimerRef.current);
      }
      moodResetTimerRef.current = window.setTimeout(() => {
        targetMoodRef.current = 0.24;
      }, 6500);
    }
  }, []);

  const stopPlaybackQueue = useCallback(() => {
    if (speakingEndTimerRef.current) {
      window.clearTimeout(speakingEndTimerRef.current);
      speakingEndTimerRef.current = 0;
    }
    if (idleFlushTimerRef.current) {
      window.clearTimeout(idleFlushTimerRef.current);
      idleFlushTimerRef.current = 0;
    }
    pcmTurnChunksRef.current = [];
    pcmTurnBytesRef.current = 0;
    turnChunkCountRef.current = 0;
    pendingCaptionRef.current = "";
    isTurnStartRef.current = true;
    activeItemRef.current = null;
    handoffTriggeredForUrlRef.current = "";
    for (const item of wavQueueRef.current) {
      if (item.url && item.url !== lastTurnWavUrlRef.current) {
        URL.revokeObjectURL(item.url);
      }
    }
    wavQueueRef.current = [];
    preloadedUrlRef.current = "";
    for (const el of [audioElRef.current, standbyAudioElRef.current]) {
      if (!el) continue;
      try {
        el.onended = null;
        el.onerror = null;
        el.onplay = null;
        el.pause();
        el.removeAttribute("src");
        el.load();
      } catch {
        // Ignore media reset errors
      }
    }
    if (currentWavUrlRef.current && currentWavUrlRef.current !== lastTurnWavUrlRef.current) {
      URL.revokeObjectURL(currentWavUrlRef.current);
    }
    currentWavUrlRef.current = "";
    isAudioPlayingRef.current = false;
    for (const src of activeSourcesRef.current) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Ignore stopped source
      }
    }
    envTimelineRef.current = [];
    captionTimelineRef.current = [];
    streamModeRef.current = false;
    streamConfirmedRef.current = false;
    streamIdRef.current = "";
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
  }, []);

  const endCall = useCallback(() => {
    isCallActiveRef.current = false;
    hasConnectedRef.current = false;
    hasGreetedRef.current = false;
    reconnectCountRef.current = 0;
    streamModeRef.current = false;
    streamConfirmedRef.current = false;
    streamIdRef.current = "";
    envTimelineRef.current = [];
    captionTimelineRef.current = [];
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = 0;
    }
    if (heartbeatTimerRef.current) {
      window.clearInterval(heartbeatTimerRef.current);
      heartbeatTimerRef.current = 0;
    }
    if (voiceHoldTimerRef.current) {
      window.clearTimeout(voiceHoldTimerRef.current);
      voiceHoldTimerRef.current = 0;
    }
    if (audioEndTimerRef.current) {
      window.clearTimeout(audioEndTimerRef.current);
      audioEndTimerRef.current = 0;
    }
    userSpokeInBurstRef.current = false;
    userSpeechFramesRef.current = 0;
    if (speakingEndTimerRef.current) {
      window.clearTimeout(speakingEndTimerRef.current);
      speakingEndTimerRef.current = 0;
    }
    if (moodResetTimerRef.current) {
      window.clearTimeout(moodResetTimerRef.current);
      moodResetTimerRef.current = 0;
    }
    isHearingVoiceRef.current = false;
    setIsHearingVoice(false);
    stopPlaybackQueue();
    if (lastTurnWavUrlRef.current) {
      URL.revokeObjectURL(lastTurnWavUrlRef.current);
      lastTurnWavUrlRef.current = "";
    }

    if (processorRef.current) {
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore
      }
      processorRef.current.onaudioprocess = null;
      processorRef.current = null;
    }

    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }

    if (inputCtxRef.current) {
      inputCtxRef.current.close().catch(() => {});
      inputCtxRef.current = null;
    }

    if (outputInputNodeRef.current) {
      try {
        outputInputNodeRef.current.disconnect();
      } catch {
        // Ignore
      }
      outputInputNodeRef.current = null;
    }

    if (analyserRef.current) {
      try {
        analyserRef.current.disconnect();
      } catch {
        // Ignore
      }
      analyserRef.current = null;
    }

    if (outputCtxRef.current) {
      outputCtxRef.current.close().catch(() => {});
      outputCtxRef.current = null;
    }

    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // Ignore
      }
      wsRef.current = null;
    }

    speechFastEnvRef.current = 0;
    speechSlowEnvRef.current = 0;
    mouthSmoothRef.current = 0;
    handSmoothRef.current = 0;
    targetMoodRef.current = 0.24;
    moodSmoothRef.current = 0.24;
    setIsAudioLocked(false);
    setStatus("idle");
  }, [stopPlaybackQueue]);

  useEffect(() => {
    if (!open) {
      endCall();
      setSelectedGender(null);
      setIsMuted(false);
      setUserTranscript("");
      setAiTranscript("");
      setBoardText("");
      setBoardQuestion("");
      setBoardExpanded(false);
      resetBoardOnNextAiRef.current = false;
      setErrorText("");
    }
  }, [open, endCall]);

  useEffect(() => {
    return () => {
      endCall();
    };
  }, [endCall]);

  const preloadStandby = useCallback(() => {
    const standby = standbyAudioElRef.current;
    const nextItem = wavQueueRef.current[0];
    if (!standby || !nextItem || preloadedUrlRef.current === nextItem.url) return;
    try {
      preloadedUrlRef.current = nextItem.url;
      standby.src = nextItem.url;
      standby.muted = false;
      standby.volume = 1.0;
      standby.load();
    } catch {
      // Ignore preload errors
    }
  }, []);

  const playNextWav = useCallback(() => {
    if (!isCallActiveRef.current) return;
    const el = audioElRef.current;
    if (!el) return;
    if (isAudioPlayingRef.current) {
      preloadStandby();
      return;
    }
    const nextItem = wavQueueRef.current.shift();
    if (!nextItem) {
      activeItemRef.current = null;
      isAudioPlayingRef.current = false;
      if (isCallActiveRef.current) {
        statusRef.current = "listening";
        setStatus("listening");
      }
      return;
    }

    // Swap dual audio elements when the next chunk is already preloaded in standby
    let activeEl = el;
    if (
      standbyAudioElRef.current &&
      preloadedUrlRef.current === nextItem.url
    ) {
      const prevPrimary = el;
      audioElRef.current = standbyAudioElRef.current;
      standbyAudioElRef.current = prevPrimary;
      activeEl = audioElRef.current;
      preloadedUrlRef.current = "";
    }

    if (
      currentWavUrlRef.current &&
      currentWavUrlRef.current !== lastTurnWavUrlRef.current &&
      currentWavUrlRef.current !== nextItem.url
    ) {
      URL.revokeObjectURL(currentWavUrlRef.current);
    }
    currentWavUrlRef.current = nextItem.url;
    activeItemRef.current = nextItem;
    handoffTriggeredForUrlRef.current = "";
    if (activeEl.src !== nextItem.url) {
      activeEl.src = nextItem.url;
    }
    activeEl.muted = false;
    activeEl.volume = 1.0;

    const finishCurrentChunk = () => {
      if (currentWavUrlRef.current !== nextItem.url) return;
      // Ensure the final word(s) of the just-played phrase appear cleanly once heard
      const fullCap = nextItem.caption.trim();
      if (fullCap && isAudioPlayingRef.current) {
        shownCaptionRef.current = fullCap;
        if (lastBoardChunkUrlRef.current !== nextItem.url) {
          shownBoardBaseRef.current = appendTranscriptSmart(
            shownBoardBaseRef.current,
            fullCap
          );
          lastBoardChunkUrlRef.current = nextItem.url;
          setBoardText(shownBoardBaseRef.current);
        }
      }
      isAudioPlayingRef.current = false;
      activeItemRef.current = null;
      if (nextItem.url !== lastTurnWavUrlRef.current) {
        URL.revokeObjectURL(nextItem.url);
      }
      currentWavUrlRef.current = "";
      if (wavQueueRef.current.length > 0 && isCallActiveRef.current) {
        playNextWav();
      } else if (isCallActiveRef.current) {
        statusRef.current = "listening";
        setStatus("listening");
      }
    };

    activeEl.onplay = () => {
      isAudioPlayingRef.current = true;
      activeChunkStartPerfRef.current = performance.now();
      lastSpeakStartMsRef.current = Date.now();
      setIsAudioLocked(false);
      // Clear stale text immediately so voice ALWAYS starts FIRST before new words write below
      if (nextItem.isTurnStart) {
        shownCaptionRef.current = "";
      }
      if (nextItem.resetBoard) {
        shownBoardBaseRef.current = "";
        setBoardText("");
      }
      statusRef.current = "speaking";
      setStatus("speaking");
      preloadStandby();
    };
    activeEl.onended = finishCurrentChunk;
    activeEl.onerror = finishCurrentChunk;

    const p = activeEl.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        isAudioPlayingRef.current = false;
        activeItemRef.current = null;
        wavQueueRef.current.unshift(nextItem);
        setIsAudioLocked(true);
      });
    }
  }, [preloadStandby]);

  const flushPcmTurn = useCallback(
    (force = false) => {
      if (idleFlushTimerRef.current) {
        window.clearTimeout(idleFlushTimerRef.current);
        idleFlushTimerRef.current = 0;
      }
      if (pcmTurnBytesRef.current === 0) return;

      const isFirstChunk = turnChunkCountRef.current === 0;
      // Gemini emits ~370ms then pauses ~547ms before streaming continuously ahead of real-time.
      // Buffering 0.50s for chunk 1 bridges that gap completely so speech never pauses mid-word!
      // Subsequent chunks buffer 1.4s–2.4s so chunk N+1 is always preloaded before chunk N ends.
      const minBytes = isFirstChunk
        ? SAMPLE_RATE_24K * 2 * 0.5
        : SAMPLE_RATE_24K * 2 * 1.4;
      const maxBytes = isFirstChunk
        ? SAMPLE_RATE_24K * 2 * 0.95
        : SAMPLE_RATE_24K * 2 * 2.4;

      if (!force && pcmTurnBytesRef.current < minBytes) return;

      const merged = concatPcmChunksEven(pcmTurnChunksRef.current);
      if (merged.byteLength < 4) {
        pcmTurnChunksRef.current = [];
        pcmTurnBytesRef.current = 0;
        return;
      }

      let splitByte = merged.byteLength;
      if (!force && !isFirstChunk && merged.byteLength >= maxBytes) {
        splitByte = findSilenceSplitByte(
          merged,
          Math.floor(minBytes * 0.8),
          SAMPLE_RATE_24K * 2 * 0.35
        );
      } else if (!force && !isFirstChunk) {
        const candidate = findSilenceSplitByte(
          merged,
          Math.floor(minBytes * 0.72),
          SAMPLE_RATE_24K * 2 * 0.16
        );
        // Only split early if we found a real pause; otherwise let it gather up to maxBytes
        if (candidate < merged.byteLength) {
          splitByte = candidate;
        } else {
          return;
        }
      }

      const emitBytes = merged.subarray(0, splitByte);
      const remainder =
        splitByte < merged.byteLength ? merged.slice(splitByte) : null;

      pcmTurnChunksRef.current = remainder && remainder.byteLength > 0 ? [remainder] : [];
      pcmTurnBytesRef.current = remainder ? remainder.byteLength : 0;

      const { blob, env, durationSec } = buildWavPacketFromPcm24k(emitBytes, 1.08);
      const url = URL.createObjectURL(blob);
      if (
        lastTurnWavUrlRef.current &&
        lastTurnWavUrlRef.current !== currentWavUrlRef.current
      ) {
        URL.revokeObjectURL(lastTurnWavUrlRef.current);
      }
      lastTurnWavUrlRef.current = url;

      const caption = pendingCaptionRef.current;
      pendingCaptionRef.current = "";
      const isTurnStart = isTurnStartRef.current;
      isTurnStartRef.current = false;
      const resetBoard = pendingBoardResetRef.current;
      pendingBoardResetRef.current = false;
      turnChunkCountRef.current += 1;

      wavQueueRef.current.push({
        url,
        env,
        durationSec,
        caption,
        isTurnStart,
        resetBoard,
      });
      if (!isAudioPlayingRef.current) {
        playNextWav();
      } else {
        preloadStandby();
      }
    },
    [playNextWav, preloadStandby]
  );

  const playOutputChunk = useCallback((base64Pcm: string) => {
    if (!isCallActiveRef.current) return;
    const outCtx = outputCtxRef.current;
    if (!outCtx) return;
    try {
      if (outCtx.state === "suspended") {
        outCtx.resume().catch(() => {});
      }
      const bytes = base64ToUint8Array(base64Pcm);
      if (bytes.byteLength < 2) return;
      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const samples = Math.floor(bytes.byteLength / 2);
      const float32 = new Float32Array(samples);
      for (let i = 0; i < samples; i++) {
        float32[i] = view.getInt16(i * 2, true) / 32768;
      }

      const buffer = outCtx.createBuffer(1, samples, SAMPLE_RATE_24K);
      buffer.copyToChannel(float32, 0);

      const source = outCtx.createBufferSource();
      source.buffer = buffer;
      const destNode = outputInputNodeRef.current ?? outCtx.destination;
      source.connect(destNode);

      const now = outCtx.currentTime;
      // Exact same gapless scheduler as LiveStiMAiModal ("الديرة") — plays in 15ms with ZERO stalls!
      const startAt = Math.max(now + 0.015, nextStartTimeRef.current);
      nextStartTimeRef.current = startAt + buffer.duration;

      activeSourcesRef.current.add(source);
      isAudioPlayingRef.current = true;
      lastSpeakStartMsRef.current = Date.now();
      lastAudioMetaMsRef.current = Date.now();
      setIsAudioLocked(false);
      if (statusRef.current !== "speaking") {
        statusRef.current = "speaking";
        setStatus("speaking");
      }

      source.onended = () => {
        activeSourcesRef.current.delete(source);
        if (activeSourcesRef.current.size === 0 && isCallActiveRef.current) {
          isAudioPlayingRef.current = false;
          if (statusRef.current === "speaking") {
            statusRef.current = "listening";
            setStatus("listening");
          }
        }
      };

      source.start(startAt);
    } catch {
      // Ignore malformed PCM chunk
    }
  }, []);

  const unlockAndPlayAudio = useCallback(() => {
    inputCtxRef.current?.resume().catch(() => {});
    const outCtx = outputCtxRef.current;
    if (outCtx) {
      outCtx
        .resume()
        .then(() => {
          try {
            const b = outCtx.createBuffer(1, 1, SAMPLE_RATE_24K);
            const s = outCtx.createBufferSource();
            s.buffer = b;
            s.connect(outCtx.destination);
            s.start(0);
          } catch {
            // Ignore unlock error
          }
          setIsAudioLocked(false);
        })
        .catch(() => setIsAudioLocked(true));
    }
  }, []);

  const attachMicStream = useCallback(
    (inputCtx: AudioContext, micStream: MediaStream) => {
      if (!isCallActiveRef.current || processorRef.current) return;
      if (inputCtx.state === "suspended") {
        inputCtx.resume().catch(() => {});
      }
      const source = inputCtx.createMediaStreamSource(micStream);
      // Same lightweight 4096 buffer as LiveStiMAiModal ("الديرة") — ultra-smooth CPU & zero jank
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      processor.onaudioprocess = (e) => {
        const activeWs = wsRef.current;
        if (
          !isCallActiveRef.current ||
          !activeWs ||
          activeWs.readyState !== WebSocket.OPEN ||
          isMutedRef.current
        ) {
          return;
        }

        const rawChannel = e.inputBuffer.getChannelData(0);

        let peak = 0;
        for (let i = 0; i < rawChannel.length; i += 32) {
          const v = Math.abs(rawChannel[i]);
          if (v > peak) peak = v;
        }
        const assistantSpeaking =
          statusRef.current === "speaking" ||
          Date.now() - lastAudioMetaMsRef.current < 480;
        // Adaptive room noise floor + strong speaker-echo guard while the character is talking
        const baseThreshold = Math.max(0.024, noiseFloorRef.current * 2.5);
        const speechThreshold = assistantSpeaking
          ? Math.max(0.095, baseThreshold * 3.0)
          : baseThreshold;
        if (!assistantSpeaking && peak <= baseThreshold) {
          noiseFloorRef.current = Math.min(
            0.04,
            Math.max(0.008, noiseFloorRef.current * 0.96 + peak * 0.04)
          );
        }
        if (peak > speechThreshold) {
          userSpeechFramesRef.current += 1;
          if (userSpeechFramesRef.current >= 2) {
            userSpokeInBurstRef.current = true;
          }
          if (!isHearingVoiceRef.current) {
            isHearingVoiceRef.current = true;
            setIsHearingVoice(true);
          }
          if (voiceHoldTimerRef.current) {
            window.clearTimeout(voiceHoldTimerRef.current);
          }
          if (audioEndTimerRef.current) {
            window.clearTimeout(audioEndTimerRef.current);
            audioEndTimerRef.current = 0;
          }
          voiceHoldTimerRef.current = window.setTimeout(() => {
            isHearingVoiceRef.current = false;
            setIsHearingVoice(false);
          }, 220);
          // After 220ms of quiet following real user speech, flush Gemini immediately for ~1s replies!
          if (userSpokeInBurstRef.current) {
            audioEndTimerRef.current = window.setTimeout(() => {
              audioEndTimerRef.current = 0;
              if (!userSpokeInBurstRef.current) return;
              userSpokeInBurstRef.current = false;
              userSpeechFramesRef.current = 0;
              const sock = wsRef.current;
              if (sock && sock.readyState === WebSocket.OPEN && isCallActiveRef.current) {
                try {
                  audioEndCooldownUntilRef.current = Date.now() + 600;
                  sock.send(JSON.stringify({ audioEnd: 1 }));
                } catch {
                  // Ignore send error
                }
              }
            }, 220);
          }
        }

        // Prevent loudspeaker echo during the character's voice from interrupting/stalling Gemini mid-sentence
        if (assistantSpeaking && peak <= speechThreshold) {
          return;
        }
        // Brief cooldown after audioEnd ignores faint ambient room noise so Gemini replies cleanly (~1s!)
        if (peak <= speechThreshold && Date.now() < audioEndCooldownUntilRef.current) {
          return;
        }
        if (peak > speechThreshold) {
          audioEndCooldownUntilRef.current = 0;
        }

        if (activeWs.bufferedAmount < 131072) {
          const pcm16k = resampleTo16k(rawChannel, inputCtx.sampleRate);
          const b64 = float32ToPcm16Base64(pcm16k);
          activeWs.send(JSON.stringify({ audio: b64 }));
        }
      };

      const silentSink = inputCtx.createGain();
      silentSink.gain.value = 0;
      source.connect(processor);
      processor.connect(silentSink);
      silentSink.connect(inputCtx.destination);
    },
    []
  );

  const connectLiveSocket = useCallback(
    (
      gender: CompanionGender,
      inputCtx: AudioContext,
      micStream: MediaStream | null
    ) => {
      if (!isCallActiveRef.current) return;

      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const apiGender =
        gender === "male" || gender === "teacher" ? "male" : "female";
      const ownerTok = readStoredOwnerToken();
      const ws = new WebSocket(
        `${proto}//${window.location.host}/live?lang=${encodeURIComponent(
          language
        )}&gender=${encodeURIComponent(apiGender)}&character=${encodeURIComponent(
          gender
        )}${ownerTok ? `&ownerToken=${encodeURIComponent(ownerTok)}` : ""}`
      );
      wsRef.current = ws;

      const scheduleReconnect = () => {
        if (!isCallActiveRef.current || reconnectTimerRef.current) return;
        if (reconnectCountRef.current >= 6) {
          // Keep trying gently rather than silently exiting the user's call
          reconnectCountRef.current = 3;
        }
        const delays = [250, 500, 900, 1500, 2200, 3000];
        const delay = delays[Math.min(reconnectCountRef.current, delays.length - 1)];
        reconnectCountRef.current += 1;
        setStatus("connecting");
        reconnectTimerRef.current = window.setTimeout(() => {
          reconnectTimerRef.current = 0;
          if (isCallActiveRef.current && inputCtxRef.current) {
            connectLiveSocket(gender, inputCtxRef.current, streamRef.current);
          }
        }, delay);
      };

      ws.onopen = () => {
        if (!isCallActiveRef.current) {
          ws.close();
          return;
        }
        if (inputCtx.state === "suspended") {
          inputCtx.resume().catch(() => {});
        }
        if (heartbeatTimerRef.current) {
          window.clearInterval(heartbeatTimerRef.current);
        }
        heartbeatTimerRef.current = window.setInterval(() => {
          if (wsRef.current?.readyState === WebSocket.OPEN) {
            try {
              wsRef.current.send(JSON.stringify({ ping: 1 }));
            } catch {
              // Ignore ping errors
            }
          }
        }, 10000);

        const activeMic = micStream ?? streamRef.current;
        if (activeMic) {
          attachMicStream(inputCtx, activeMic);
        }
      };

      ws.onmessage = (event) => {
        if (!isCallActiveRef.current) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg.pong) return;
          if (msg.ready) {
            hasConnectedRef.current = true;
            reconnectCountRef.current = 0;
            if (!isAudioPlayingRef.current) {
              setStatus("listening");
            }
            if (streamConfirmedRef.current && ws.readyState === WebSocket.OPEN) {
              try {
                ws.send(JSON.stringify({ streamOk: 1 }));
              } catch {
                // Ignore send error
              }
            }
            if (!hasGreetedRef.current && ws.readyState === WebSocket.OPEN) {
              hasGreetedRef.current = true;
              turnChunkCountRef.current = 0;
              ws.send(
                JSON.stringify({ text: buildGreetingPrompt(gender, language) })
              );
            }
          } else if (msg.audioMeta) {
            lastAudioMetaMsRef.current = Date.now();
            const { t0, t1, env } = msg.audioMeta as {
              t0: number;
              t1: number;
              env: number[];
            };
            const curEl = audioElRef.current;
            const curT = curEl ? curEl.currentTime : 0;
            if (Array.isArray(env) && Number.isFinite(t0) && Number.isFinite(t1)) {
              envTimelineRef.current.push({ t0, t1, env });
              // Prune old envelope entries
              while (
                envTimelineRef.current.length > 2 &&
                envTimelineRef.current[0].t1 < curT - 0.6
              ) {
                envTimelineRef.current.shift();
              }
            }
            if (curEl && curEl.paused && streamModeRef.current) {
              curEl
                .play()
                .then(() => {
                  isAudioPlayingRef.current = true;
                  setIsAudioLocked(false);
                })
                .catch(() => setIsAudioLocked(true));
            }
          } else if (msg.audio) {
            playOutputChunk(msg.audio);
          } else if (msg.interrupted) {
            if (
              isHearingVoiceRef.current ||
              Date.now() - lastSpeakStartMsRef.current > 1200
            ) {
              stopPlaybackQueue();
              setStatus("listening");
            }
          } else if (msg.inputTranscript) {
            updateMoodFromTranscript(msg.inputTranscript);
            if (gender === "teacher" || gender === "psychologist") {
              setBoardQuestion((prev) =>
                resetBoardOnNextAiRef.current
                  ? msg.inputTranscript.trim()
                  : appendTranscriptSmart(prev, msg.inputTranscript)
              );
              resetBoardOnNextAiRef.current = true;
            }
          } else if (msg.outputTranscript) {
            updateMoodFromTranscript(msg.outputTranscript);
            if (gender === "teacher" || gender === "psychologist") {
              const incoming = String(msg.outputTranscript);
              if (resetBoardOnNextAiRef.current) {
                shownBoardBaseRef.current = incoming.trim();
                resetBoardOnNextAiRef.current = false;
              } else {
                shownBoardBaseRef.current = appendTranscriptSmart(
                  shownBoardBaseRef.current,
                  incoming
                );
              }
              setBoardText(shownBoardBaseRef.current);
            }
          } else if (msg.turnComplete) {
            isTurnStartRef.current = true;
            if (gender === "teacher" || gender === "psychologist") {
              resetBoardOnNextAiRef.current = true;
            }
          } else if (msg.error) {
            // Show notice briefly and reconnect smoothly instead of exiting the call
            setErrorText(msg.error);
            scheduleReconnect();
          } else if (msg.closed) {
            scheduleReconnect();
          }
        } catch {
          // Ignore malformed message
        }
      };

      ws.onerror = () => {
        // Let onclose handle seamless automatic reconnection without exiting the call
      };

      ws.onclose = () => {
        if (!isCallActiveRef.current || wsRef.current !== ws) return;
        scheduleReconnect();
      };
    },
    [
      attachMicStream,
      flushPcmTurn,
      language,
      playOutputChunk,
      stopPlaybackQueue,
      updateMoodFromTranscript,
    ]
  );

  const startCompanionCall = useCallback(
    async (gender: CompanionGender) => {
      if (!isUnlocked) {
        onRequirePayment();
        return;
      }
      endCall();
      setSelectedGender(gender);
      setIsMuted(false);
      isMutedRef.current = false;
      setErrorText("");
      setUserTranscript("");
      setAiTranscript("");
      setBoardText("");
      setBoardQuestion("");
      setBoardExpanded(false);
      resetBoardOnNextAiRef.current = false;
      setStatus("connecting");
      isCallActiveRef.current = true;

      try {
        // Exact same ultra-fast gapless Web Audio engine as LiveStiMAiModal ("الديرة"):
        // Created & unlocked SYNCHRONOUSLY inside user tap so mobile speakers play loudly immediately!
        streamIdRef.current = "";
        streamModeRef.current = false;
        streamConfirmedRef.current = false;
        envTimelineRef.current = [];
        captionTimelineRef.current = [];
        isTurnStartRef.current = true;
        shownCaptionRef.current = "";
        shownBoardBaseRef.current = "";

        const inputCtx = createAudioContextPreferred(16000);
        const outputCtx = createAudioContextPreferred(SAMPLE_RATE_24K);
        inputCtx.resume().catch(() => {});
        outputCtx.resume().catch(() => {});
        inputCtxRef.current = inputCtx;
        outputCtxRef.current = outputCtx;
        nextStartTimeRef.current = outputCtx.currentTime;

        const gainNode = outputCtx.createGain();
        gainNode.gain.value = 1.15;
        const analyser = outputCtx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.42;
        gainNode.connect(analyser);
        analyser.connect(outputCtx.destination);
        outputInputNodeRef.current = gainNode;
        analyserRef.current = analyser;

        // Play 1-sample silent buffer synchronously to unlock Web Audio on iOS/Android
        try {
          const silentBuf = outputCtx.createBuffer(1, 1, SAMPLE_RATE_24K);
          const silentSrc = outputCtx.createBufferSource();
          silentSrc.buffer = silentBuf;
          silentSrc.connect(outputCtx.destination);
          silentSrc.start(0);
        } catch {
          // Ignore unlock error
        }
        setIsAudioLocked(false);

        // Connect voice socket immediately so greeting starts fast without waiting for mic prompt
        connectLiveSocket(gender, inputCtx, null);

        // Open microphone in parallel so the character hears the user right away
        navigator.mediaDevices
          .getUserMedia({
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
          })
          .then(async (micStream) => {
            if (!isCallActiveRef.current) {
              for (const t of micStream.getTracks()) t.stop();
              return;
            }
            await inputCtx.resume().catch(() => {});
            streamRef.current = micStream;
            attachMicStream(inputCtx, micStream);
          })
          .catch(() => {
            if (isCallActiveRef.current) {
              setErrorText(strings.liveMicDenied);
            }
          });
      } catch {
        isCallActiveRef.current = false;
        setErrorText(strings.liveMicDenied);
        endCall();
        setStatus("error");
      }
    },
    [attachMicStream, connectLiveSocket, endCall, isUnlocked, onRequirePayment, strings.liveMicDenied]
  );

  // Transparent Facial Overlay (448x600, exact 896x1200 3:4 aspect ratio):
  // - Original high-resolution portrait <img> stays 100% STILL, sharp, and unbroken (zero head/hand movement).
  // - Smooth 2-second eye blinks (+ Adam's subtle wink while speaking).
  // - Real PCM-envelope lip-sync mouth movement ONLY while audio is actually playing, with feathered real lower-lip
  //   motion & softly recessed ivory-warm upper teeth — clears cleanly to transparent the moment speech stops.
  // - Drives audio-first synchronized captions starting 120ms AFTER real speaker playback begins.
  useEffect(() => {
    if (!open || !selectedGender) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const cfg = PORTRAIT_CONFIG[selectedGender];
    const lm = cfg.landmarks;
    const W = 448;
    const H = 600;
    canvas.width = W;
    canvas.height = H;
    ctx.clearRect(0, 0, W, H);

    // Offscreen-only portrait read to extract a tiny feathered lower-lip crescent & natural lip color
    // (never drawn as a full face over the crisp <img>).
    const lowerLipCanvas = document.createElement("canvas");
    const lipPatchW = Math.round(lm.mouth.halfW * 2.24);
    const lipPatchH = 18;
    lowerLipCanvas.width = lipPatchW;
    lowerLipCanvas.height = lipPatchH;
    let lipPatchReady = false;
    let sampledLipRgb = "rgba(128, 72, 68, 0.45)";

    const offImg = new Image();
    if (/^https?:\/\//i.test(cfg.src) && !cfg.src.startsWith(window.location.origin)) {
      offImg.crossOrigin = "anonymous";
    }
    const extractLowerLipPatch = () => {
      try {
        const lCtx = lowerLipCanvas.getContext("2d");
        if (!lCtx) return;
        const srcX = (lm.mouth.x - lipPatchW / 2) * 2;
        const srcY = (lm.mouth.y - 1) * 2;
        lCtx.clearRect(0, 0, lipPatchW, lipPatchH);
        lCtx.drawImage(
          offImg,
          srcX,
          srcY,
          lipPatchW * 2,
          lipPatchH * 2,
          0,
          0,
          lipPatchW,
          lipPatchH
        );
        const imgData = lCtx.getImageData(0, 0, lipPatchW, lipPatchH);
        const d = imgData.data;
        // Sample average natural lip tint from center row
        let rSum = 0;
        let gSum = 0;
        let bSum = 0;
        let count = 0;
        const midX = Math.floor(lipPatchW / 2);
        for (let px = midX - 6; px <= midX + 6; px++) {
          const idx = (3 * lipPatchW + px) * 4;
          rSum += d[idx];
          gSum += d[idx + 1];
          bSum += d[idx + 2];
          count++;
        }
        if (count > 0) {
          sampledLipRgb = `rgba(${Math.round(rSum / count)}, ${Math.round(
            gSum / count
          )}, ${Math.round(bSum / count)}, 0.42)`;
        }
        // Heavy smooth cosine feathering so zero rectangular seam ever shows
        const cx = lipPatchW / 2;
        for (let py = 0; py < lipPatchH; py++) {
          const yNorm = py / Math.max(1, lipPatchH - 1);
          const yFade =
            yNorm < 0.14
              ? yNorm / 0.14
              : Math.cos(Math.min(1, (yNorm - 0.14) / 0.86) * (Math.PI / 2));
          for (let px = 0; px < lipPatchW; px++) {
            const xNorm = Math.min(1, Math.abs(px - cx) / cx);
            const xFade = Math.cos(xNorm * (Math.PI / 2));
            const alpha = Math.pow(Math.max(0, xFade), 1.3) * Math.pow(Math.max(0, yFade), 0.9);
            const idx = (py * lipPatchW + px) * 4 + 3;
            d[idx] = Math.round(d[idx] * alpha);
          }
        }
        lCtx.putImageData(imgData, 0, 0);
        lipPatchReady = true;
      } catch {
        lipPatchReady = false;
      }
    };
    offImg.onload = extractLowerLipPatch;
    offImg.src = cfg.src;
    if (offImg.complete && offImg.naturalWidth > 0) {
      extractLowerLipPatch();
    }

    let rafId = 0;
    let cancelled = false;
    let wasDirty = false;
    let clockInitialized = false;
    let lastDrawMs = 0;
    let lastCaptionUpdateMs = 0;

    const drawEyelidBlink = (eye: EyeBox, blinkAmt: number) => {
      if (blinkAmt <= 0.03 || !eye.solidEyelid) return;
      const { creaseRgb, midRgb, lowerRgb, lashAlpha = 0.9 } = eye.solidEyelid;
      const leftX = eye.x - eye.rx;
      const rightX = eye.x + eye.rx;
      const topY = eye.y - eye.ry * 1.25;
      const botY = eye.y + eye.ry * 1.15;
      const midLineY = topY + blinkAmt * (botY - topY);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(leftX, eye.y + 0.5);
      ctx.quadraticCurveTo(eye.x, topY - eye.ry * 0.85, rightX, eye.y + 0.5);
      ctx.quadraticCurveTo(eye.x, botY + eye.ry * 0.9, leftX, eye.y + 0.5);
      ctx.closePath();
      ctx.clip();

      const grad = ctx.createLinearGradient(
        eye.x,
        topY - 2,
        eye.x,
        Math.max(topY + 1, midLineY + 2)
      );
      grad.addColorStop(0, creaseRgb);
      grad.addColorStop(0.55, midRgb);
      grad.addColorStop(1, lowerRgb);
      ctx.globalAlpha = Math.min(1, 0.9 + 0.1 * blinkAmt);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(leftX - 2, topY - 6);
      ctx.lineTo(rightX + 2, topY - 6);
      ctx.lineTo(rightX + 2, eye.y + 1.4);
      ctx.quadraticCurveTo(eye.x, midLineY + 2.2, leftX - 2, eye.y + 1.4);
      ctx.closePath();
      ctx.fill();

      ctx.globalAlpha = 0.32 * blinkAmt;
      ctx.strokeStyle = "rgba(74, 44, 34, 0.7)";
      ctx.lineWidth = 1.0;
      ctx.beginPath();
      ctx.moveTo(leftX + 2, eye.y - eye.ry * 0.55);
      ctx.quadraticCurveTo(
        eye.x,
        eye.y - eye.ry * 1.15 + blinkAmt * 2.2,
        rightX - 2,
        eye.y - eye.ry * 0.55
      );
      ctx.stroke();

      ctx.globalAlpha = Math.min(1, (0.62 + 0.38 * blinkAmt) * lashAlpha);
      ctx.strokeStyle = "rgba(28, 17, 15, 0.92)";
      ctx.lineWidth = 1.55 + 0.4 * blinkAmt;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(leftX + 0.8, eye.y + 0.6);
      ctx.quadraticCurveTo(eye.x, midLineY + 0.8, rightX - 0.8, eye.y + 0.6);
      ctx.stroke();

      ctx.restore();
    };

    const drawNaturalMouth = (openAmt: number) => {
      if (openAmt <= 0.04) return;
      // Improved natural mouth rendering: smooth Cupid's bow upper arch, soft feathered interior,
      // gentle recessed ivory upper teeth, and subtle organic lip width modulation across vowels.
      const maxDrop =
        selectedGender === "yara"
          ? 8.8
          : selectedGender === "female"
          ? 8.4
          : selectedGender === "male" || selectedGender === "teacher"
          ? 8.2
          : 7.8;
      const jawDrop = openAmt * maxDrop;
      const mx = lm.mouth.x;
      const my = lm.mouth.y;
      const halfW = lm.mouth.halfW * (0.84 + 0.1 * Math.sin(openAmt * Math.PI * 0.65));
      const cornerY = my + lm.mouth.cornerLift * 0.72;
      const topMidY = my - 0.55 - openAmt * 0.45;
      const topCtrlY = 2 * topMidY - cornerY;
      const botMidY = topMidY + jawDrop;
      const botCtrlY = 2 * botMidY - cornerY;

      // 1) Shift the real feathered lower-lip crescent smoothly down with soft elastic fade
      if (lipPatchReady) {
        ctx.save();
        ctx.globalAlpha = Math.min(0.98, 0.72 + openAmt * 0.28);
        ctx.drawImage(
          lowerLipCanvas,
          0,
          0,
          lipPatchW,
          lipPatchH,
          mx - lipPatchW / 2,
          my - 0.8 + jawDrop * 0.86,
          lipPatchW,
          Math.max(lipPatchH * 0.88, lipPatchH - jawDrop * 0.12)
        );
        ctx.restore();
      }

      // 2) Soft natural mouth interior clipped tightly inside real curved lip contour
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(mx - halfW, cornerY);
      ctx.bezierCurveTo(
        mx - halfW * 0.45,
        topMidY - 0.5,
        mx + halfW * 0.45,
        topMidY - 0.5,
        mx + halfW,
        cornerY
      );
      ctx.bezierCurveTo(
        mx + halfW * 0.52,
        botMidY + 0.4,
        mx - halfW * 0.52,
        botMidY + 0.4,
        mx - halfW,
        cornerY
      );
      ctx.closePath();
      ctx.clip();

      const cavGrad = ctx.createRadialGradient(
        mx,
        topMidY + jawDrop * 0.44,
        0.5,
        mx,
        topMidY + jawDrop * 0.44,
        halfW * 1.06
      );
      cavGrad.addColorStop(0, "rgba(32, 10, 12, 0.96)");
      cavGrad.addColorStop(0.62, "rgba(58, 22, 24, 0.9)");
      cavGrad.addColorStop(1, sampledLipRgb);
      ctx.fillStyle = cavGrad;
      ctx.fillRect(
        mx - halfW - 1,
        Math.min(cornerY, topMidY) - 2,
        halfW * 2 + 2,
        jawDrop + Math.abs(cornerY - topMidY) + 6
      );

      // Soft warm tongue depth on wider open vowels
      if (jawDrop > 2.4) {
        const tAlpha = Math.min(0.42, (jawDrop - 2.4) * 0.11);
        const tGrad = ctx.createRadialGradient(
          mx,
          botMidY - jawDrop * 0.16,
          0.4,
          mx,
          botMidY,
          halfW * 0.58
        );
        tGrad.addColorStop(0, `rgba(154, 76, 82, ${tAlpha})`);
        tGrad.addColorStop(1, "rgba(58, 22, 24, 0)");
        ctx.fillStyle = tGrad;
        ctx.beginPath();
        ctx.ellipse(
          mx,
          botMidY - 0.15,
          halfW * 0.52,
          jawDrop * 0.34,
          0,
          0,
          Math.PI * 2
        );
        ctx.fill();
      }

      // 3) Soft recessed ivory-warm upper teeth arch (smooth enamel sheen, zero harsh grid lines)
      if (jawDrop > 0.9) {
        const teethAlpha = Math.min(0.86, 0.32 + (jawDrop - 0.9) * 0.18);
        const teethSpan = halfW * 0.68;
        const teethDepth = Math.min(3.1, 0.72 + jawDrop * 0.38);
        const upperYAt = (ox: number) => {
          const u = Math.min(1, Math.abs(ox) / Math.max(1, halfW));
          return topMidY + (cornerY - topMidY) * (u * u);
        };
        const tGrad = ctx.createLinearGradient(
          mx,
          topMidY - 0.4,
          mx,
          topMidY + teethDepth + 0.5
        );
        tGrad.addColorStop(0, `rgba(126, 94, 88, ${teethAlpha * 0.72})`);
        tGrad.addColorStop(0.28, `rgba(246, 240, 232, ${teethAlpha})`);
        tGrad.addColorStop(0.84, `rgba(234, 226, 216, ${teethAlpha * 0.95})`);
        tGrad.addColorStop(1, `rgba(196, 182, 172, ${teethAlpha * 0.65})`);
        ctx.fillStyle = tGrad;
        ctx.beginPath();
        ctx.moveTo(mx - teethSpan, upperYAt(-teethSpan) - 0.25);
        ctx.quadraticCurveTo(mx, topMidY - 0.45, mx + teethSpan, upperYAt(teethSpan) - 0.25);
        ctx.lineTo(mx + teethSpan * 0.92, upperYAt(teethSpan) + teethDepth * 0.52);
        ctx.quadraticCurveTo(
          mx,
          topMidY + teethDepth + 0.2,
          mx - teethSpan * 0.92,
          upperYAt(-teethSpan) + teethDepth * 0.52
        );
        ctx.closePath();
        ctx.fill();

        // Subtle curved enamel highlight
        ctx.strokeStyle = `rgba(255, 253, 248, ${0.38 * teethAlpha})`;
        ctx.lineWidth = 0.75;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(mx - teethSpan * 0.46, topMidY + teethDepth * 0.46);
        ctx.quadraticCurveTo(
          mx,
          topMidY + teethDepth * 0.58,
          mx + teethSpan * 0.46,
          topMidY + teethDepth * 0.46
        );
        ctx.stroke();

        // Soft upper-lip cast shadow inside the arch
        ctx.strokeStyle = "rgba(40, 14, 16, 0.42)";
        ctx.lineWidth = 1.15;
        ctx.beginPath();
        ctx.moveTo(mx - halfW, cornerY);
        ctx.quadraticCurveTo(mx, topCtrlY, mx + halfW, cornerY);
        ctx.stroke();
      }

      // Soft lower-lip feathered parting blend matching sampled lip color
      ctx.strokeStyle = sampledLipRgb;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(mx - halfW, cornerY);
      ctx.quadraticCurveTo(mx, botCtrlY, mx + halfW, cornerY);
      ctx.stroke();

      ctx.restore();
    };

    const renderFrame = (nowMs: number) => {
      if (cancelled) return;
      rafId = requestAnimationFrame(renderFrame);

      const blinkDuration = lm.blinkDurationMs ?? 300;
      const blinkMin = lm.blinkIntervalMinMs ?? 1700;
      const blinkJitter = lm.blinkIntervalJitterMs ?? 0;

      if (!clockInitialized) {
        clockInitialized = true;
        blinkStartAtRef.current = -1;
        winkStartAtRef.current = -1;
        nextBlinkAtRef.current = nowMs + blinkMin;
        nextWinkAtRef.current = nowMs + 2800;
      }

      if (blinkStartAtRef.current < 0 && nowMs >= nextBlinkAtRef.current) {
        blinkStartAtRef.current = nowMs;
      }
      let blinkAmt = 0;
      if (blinkStartAtRef.current >= 0) {
        const p = (nowMs - blinkStartAtRef.current) / blinkDuration;
        if (p < 0.34) {
          blinkAmt = Math.sin((p / 0.34) * (Math.PI / 2));
        } else if (p < 0.54) {
          blinkAmt = 1;
        } else if (p < 1) {
          blinkAmt = Math.cos(((p - 0.54) / 0.46) * (Math.PI / 2));
        } else {
          blinkStartAtRef.current = -1;
          nextBlinkAtRef.current =
            nowMs + blinkMin + (blinkJitter > 0 ? Math.random() * blinkJitter : 0);
        }
      }

      const analyser = analyserRef.current;
      let isPlayingRealAudio = false;
      let targetMouth = 0;

      if (analyser && activeSourcesRef.current.size > 0) {
        isPlayingRealAudio = true;
        const timeData = new Uint8Array(analyser.fftSize);
        analyser.getByteTimeDomainData(timeData);
        let sumSq = 0;
        for (let i = 0; i < timeData.length; i += 2) {
          const v = (timeData[i] - 128) / 128;
          sumSq += v * v;
        }
        const rms = Math.sqrt(sumSq / (timeData.length / 2));
        targetMouth = rms < 0.015 ? 0 : Math.min(1, Math.pow((rms - 0.015) / 0.14, 0.62));
      }

      const rate = targetMouth > mouthSmoothRef.current ? 0.58 : 0.38;
      mouthSmoothRef.current += (targetMouth - mouthSmoothRef.current) * rate;
      if (!isPlayingRealAudio && mouthSmoothRef.current < 0.04) {
        mouthSmoothRef.current = 0;
      }
      const mouthOpen = mouthSmoothRef.current > 0.04 ? mouthSmoothRef.current : 0;

      // No winking ever — natural 2-second blinks only (friendly companion mode)
      const isVisualActive = blinkAmt > 0.03 || mouthOpen > 0.04;
      if (!isVisualActive && !wasDirty) return;
      // Smooth 30fps canvas cap cuts GPU/CPU work in half on phones with zero visual chop
      if (isVisualActive && nowMs - lastDrawMs < 32) return;
      lastDrawMs = nowMs;

      ctx.clearRect(0, 0, W, H);
      if (isVisualActive) {
        drawEyelidBlink(lm.leftEye, blinkAmt);
        drawEyelidBlink(lm.rightEye, blinkAmt);
        drawNaturalMouth(mouthOpen);
        wasDirty = true;
      } else {
        wasDirty = false;
      }
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, W, H);
    };
  }, [open, selectedGender]);

  useEffect(() => {
    if (selectedGender !== "teacher" && selectedGender !== "psychologist") return;
    const el = boardScrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [boardText, boardQuestion, selectedGender]);

  useEffect(() => {
    if (!open || selectedGender !== "psychologist" || !isBreathing) return;
    const id = window.setInterval(() => {
      setBreathTick((prev) => (prev + 1) % 14);
    }, 1000);
    return () => window.clearInterval(id);
  }, [open, selectedGender, isBreathing]);

  const sendQuickTopic = useCallback((promptText: string) => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    setUserTranscript(promptText);
    setBoardQuestion(promptText);
    resetBoardOnNextAiRef.current = true;
    ws.send(JSON.stringify({ text: promptText }));
  }, []);

  if (!open) return null;

  const isActive =
    status === "connecting" || status === "listening" || status === "speaking";

  const statusLabel =
    status === "connecting"
      ? strings.liveConnecting
      : status === "listening"
      ? strings.liveListening
      : status === "speaking"
      ? strings.liveSpeaking
      : status === "error"
      ? errorText
      : strings.companionTapToCall;

  const activeName =
    selectedGender === "male"
      ? strings.companionMaleName
      : selectedGender === "yara"
      ? strings.companionYaraName
      : selectedGender === "teacher"
      ? strings.companionTeacherName
      : selectedGender === "doctor"
      ? strings.companionDoctorName
      : selectedGender === "psychologist"
      ? strings.companionPsyName
      : strings.companionFemaleName;

  const boardLines = splitBoardLines(boardText);
  const isTeacher = selectedGender === "teacher";
  const isPsychologist = selectedGender === "psychologist";
  const hasSidePanel = isTeacher || isPsychologist;
  const psyStyle = PSY_THEME_STYLES[psyTheme];

  // 4-4-6 breathing cycle (14 seconds total)
  const breathPhase =
    breathTick < 4
      ? { label: strings.psyInhale, count: 4 - breathTick, expanded: true, dur: "duration-[3800ms]" }
      : breathTick < 8
      ? { label: strings.psyHold, count: 8 - breathTick, expanded: true, dur: "duration-[600ms]" }
      : { label: strings.psyExhale, count: 14 - breathTick, expanded: false, dur: "duration-[5500ms]" };

  return (
    <div
      dir={strings.dir}
      className="fixed inset-0 z-50 flex flex-col bg-[#030408]/98 backdrop-blur-xl"
      role="dialog"
      aria-modal="true"
      aria-label={strings.companionTitle}
    >
      <audio
        ref={audioElRef}
        playsInline
        preload="auto"
        className="hidden"
        aria-hidden="true"
      />
      <audio
        ref={standbyAudioElRef}
        playsInline
        preload="auto"
        className="hidden"
        aria-hidden="true"
      />
      {/* Top Bar */}
      <header className="h-14 shrink-0 px-4 sm:px-6 flex items-center justify-between border-b border-[#6366F1]/20 bg-[#070A16]/90">
        <div className="flex items-center gap-2.5">
          <span
            dir="ltr"
            className="font-display text-base font-bold bg-gradient-to-r from-[#F1F5F9] via-[#6366F1] to-[#E2E8F0] bg-clip-text text-transparent"
          >
            STiM Ai
          </span>
          <span className="text-xs text-[#9CA3AF]">·</span>
          <span className="text-xs sm:text-sm font-semibold text-[#E2E8F0]">
            {strings.companionTitle}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {selectedGender && (
            <button
              type="button"
              onClick={() => {
                endCall();
                setSelectedGender(null);
              }}
              className="min-h-[38px] px-3 rounded-xl luxury-surface border border-[#CBD5E1]/20 text-xs font-semibold text-[#E2E8F0] hover:border-[#6366F1]/65 hover:text-[#A5B4FC] inline-flex items-center gap-1.5 transition-colors"
            >
              <ArrowRightLeft className="w-3.5 h-3.5 text-[#6366F1]" />
              <span>{strings.companionSwitch}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              endCall();
              onClose();
            }}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full border border-[#CBD5E1]/20 bg-[#10162C] text-[#E2E8F0] hover:border-[#6366F1]/60 hover:text-[#38BDF8] transition-colors"
            aria-label={strings.close}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Stage 1: Select Male or Female */}
      {!selectedGender ? (
        <main className="flex-1 overflow-y-auto px-3 sm:px-6 py-4 flex flex-col items-center">
          <div className="max-w-4xl w-full my-auto space-y-4 sm:space-y-6 text-center">
            <div className="space-y-1.5">
              <h2 className="text-xl sm:text-3xl font-bold bg-gradient-to-b from-white via-[#E5E7EB] to-[#6366F1] bg-clip-text text-transparent">
                {strings.companionChooseTitle}
              </h2>
              <p className="text-xs sm:text-sm text-[#A8B0BE]">
                {strings.companionChooseSubtitle}
              </p>
            </div>

            {!isUnlocked && (
              <div className="rounded-2xl bg-[#0F142B]/90 border border-[#6366F1]/45 p-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-start">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl luxury-gold-btn text-white flex items-center justify-center shrink-0">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="text-sm font-bold text-white">
                      {strings.dir === "rtl"
                        ? "جميع الشخصيات مقفولة حتى تفعيل الاشتراك"
                        : "All characters are locked until subscription is active"}
                    </div>
                    <div className="text-[11px] text-[#94A3B8]">
                      {strings.dir === "rtl"
                        ? "اشترك عبر اتصالات كاش (من أي محافظة وأي محفظة مصرية — شهر أو شهرين أو سنة) وكل الشخصيات والمميزات تتفتح تلقائياً."
                        : "Subscribe via Etisalat Cash (any governorate & Egyptian wallet — 1m, 2m, or 1y) to auto-unlock all features."}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onRequirePayment}
                  className="min-h-[42px] px-4 rounded-xl luxury-gold-btn text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 hover:brightness-110"
                >
                  <Crown className="w-4 h-4" />
                  <span>{strings.dir === "rtl" ? "فتح الشخصيات الآن" : "Unlock Now"}</span>
                </button>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 sm:gap-4">
              {/* Male Character Card */}
              <button
                type="button"
                onClick={() => startCompanionCall("male")}
                className="group relative rounded-2xl overflow-hidden luxury-surface border border-[#CBD5E1]/20 hover:border-[#6366F1]/80 transition-all duration-300 text-start shadow-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]"
              >
                <div className="relative aspect-[3/4] w-full bg-[#070A16] overflow-hidden">
                  <img
                    src={malePortraitUrl}
                    alt={strings.companionMaleName}
                    className={`w-full h-full object-cover object-top transition-transform duration-500 ${
                      isUnlocked ? "group-hover:scale-[1.03]" : "grayscale brightness-50 blur-[1px]"
                    }`}
                  />
                  {!isUnlocked && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#030408]/45 gap-1.5">
                      <div className="w-11 h-11 rounded-2xl bg-[#0C1022]/90 border border-[#6366F1]/55 flex items-center justify-center text-[#38BDF8]">
                        <Lock className="w-5 h-5" />
                      </div>
                      <span className="text-[10px] font-bold text-white/90 px-2 py-0.5 rounded-full bg-black/60 border border-white/15">
                        {strings.dir === "rtl" ? "مقفولة" : "Locked"}
                      </span>
                    </div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-[#060812] via-[#060812]/75 to-transparent" />
                  <div className="absolute bottom-0 inset-x-0 p-2.5 sm:p-3 space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-sm sm:text-base font-bold text-[#A5B4FC] truncate">
                        {strings.companionMaleName}
                      </span>
                      <span className="px-2 py-0.5 rounded-full luxury-gold-btn text-white text-[10px] font-bold whitespace-nowrap shrink-0">
                        {strings.companionTapToCall}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#CBD5E1] line-clamp-2">
                      {strings.companionMaleDesc}
                    </p>
                  </div>
                </div>
              </button>

              {/* Female Character Card (Lina) */}
              <button
                type="button"
                onClick={() => startCompanionCall("female")}
                className="group relative rounded-2xl overflow-hidden luxury-surface border border-[#CBD5E1]/20 hover:border-[#6366F1]/80 transition-all duration-300 text-start shadow-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]"
              >
                <div className="relative aspect-[3/4] w-full bg-[#070A16] overflow-hidden">
                  <img
                    src={femalePortraitUrl}
                    alt={strings.companionFemaleName}
                    className={`w-full h-full object-cover object-top transition-transform duration-500 ${
                      isUnlocked ? "group-hover:scale-[1.03]" : "grayscale brightness-50 blur-[1px]"
                    }`}
                  />
                  {!isUnlocked && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#030408]/45 gap-1.5">
                      <div className="w-11 h-11 rounded-2xl bg-[#0C1022]/90 border border-[#6366F1]/55 flex items-center justify-center text-[#38BDF8]">
                        <Lock className="w-5 h-5" />
                      </div>
                      <span className="text-[10px] font-bold text-white/90 px-2 py-0.5 rounded-full bg-black/60 border border-white/15">
                        {strings.dir === "rtl" ? "مقفولة" : "Locked"}
                      </span>
                    </div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-[#060812] via-[#060812]/75 to-transparent" />
                  <div className="absolute bottom-0 inset-x-0 p-2.5 sm:p-3 space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-sm sm:text-base font-bold text-[#A5B4FC] truncate">
                        {strings.companionFemaleName}
                      </span>
                      <span className="px-2 py-0.5 rounded-full luxury-gold-btn text-white text-[10px] font-bold whitespace-nowrap shrink-0">
                        {strings.companionTapToCall}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#CBD5E1] line-clamp-2">
                      {strings.companionFemaleDesc}
                    </p>
                  </div>
                </div>
              </button>

              {/* Female Character Card (Yara) */}
              <button
                type="button"
                onClick={() => startCompanionCall("yara")}
                className="group relative rounded-2xl overflow-hidden luxury-surface border border-[#CBD5E1]/20 hover:border-[#6366F1]/80 transition-all duration-300 text-start shadow-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]"
              >
                <div className="relative aspect-[3/4] w-full bg-[#070A16] overflow-hidden">
                  <img
                    src={yaraPortraitUrl}
                    alt={strings.companionYaraName}
                    className={`w-full h-full object-cover object-top transition-transform duration-500 ${
                      isUnlocked ? "group-hover:scale-[1.03]" : "grayscale brightness-50 blur-[1px]"
                    }`}
                  />
                  {!isUnlocked && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#030408]/45 gap-1.5">
                      <div className="w-11 h-11 rounded-2xl bg-[#0C1022]/90 border border-[#6366F1]/55 flex items-center justify-center text-[#38BDF8]">
                        <Lock className="w-5 h-5" />
                      </div>
                      <span className="text-[10px] font-bold text-white/90 px-2 py-0.5 rounded-full bg-black/60 border border-white/15">
                        {strings.dir === "rtl" ? "مقفولة" : "Locked"}
                      </span>
                    </div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-[#060812] via-[#060812]/75 to-transparent" />
                  <div className="absolute bottom-0 inset-x-0 p-2.5 sm:p-3 space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-sm sm:text-base font-bold text-[#A5B4FC] truncate">
                        {strings.companionYaraName}
                      </span>
                      <span className="px-2 py-0.5 rounded-full luxury-gold-btn text-white text-[10px] font-bold whitespace-nowrap shrink-0">
                        {strings.companionTapToCall}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#CBD5E1] line-clamp-2">
                      {strings.companionYaraDesc}
                    </p>
                  </div>
                </div>
              </button>

              {/* Teacher Character Card (Mr. Karim) */}
              <button
                type="button"
                onClick={() => startCompanionCall("teacher")}
                className="group relative rounded-2xl overflow-hidden luxury-surface border border-cyan-400/25 hover:border-cyan-300/80 transition-all duration-300 text-start shadow-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
              >
                <div className="relative aspect-[3/4] w-full bg-[#070A16] overflow-hidden">
                  <img
                    src={teacherPortraitUrl}
                    alt={strings.companionTeacherName}
                    className={`w-full h-full object-cover object-top transition-transform duration-500 ${
                      isUnlocked ? "group-hover:scale-[1.03]" : "grayscale brightness-50 blur-[1px]"
                    }`}
                  />
                  {!isUnlocked && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#030408]/45 gap-1.5">
                      <div className="w-11 h-11 rounded-2xl bg-[#0C1022]/90 border border-[#6366F1]/55 flex items-center justify-center text-[#38BDF8]">
                        <Lock className="w-5 h-5" />
                      </div>
                      <span className="text-[10px] font-bold text-white/90 px-2 py-0.5 rounded-full bg-black/60 border border-white/15">
                        {strings.dir === "rtl" ? "مقفولة" : "Locked"}
                      </span>
                    </div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-[#060812] via-[#060812]/78 to-transparent" />
                  <div className="absolute bottom-0 inset-x-0 p-2.5 sm:p-3 space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-sm sm:text-base font-bold text-[#E0F7FA] truncate">
                        {strings.companionTeacherName}
                      </span>
                      <span className="px-2 py-0.5 rounded-full luxury-gold-btn text-white text-[10px] font-bold whitespace-nowrap shrink-0">
                        {strings.companionTapToCall}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#CBD5E1] line-clamp-2">
                      {strings.companionTeacherDesc}
                    </p>
                  </div>
                </div>
              </button>

              {/* Doctor Character Card (Dr. Mariam) */}
              <button
                type="button"
                onClick={() => startCompanionCall("doctor")}
                className="group relative rounded-2xl overflow-hidden luxury-surface border border-emerald-400/25 hover:border-emerald-300/80 transition-all duration-300 text-start shadow-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
              >
                <div className="relative aspect-[3/4] w-full bg-[#070A16] overflow-hidden">
                  <img
                    src={doctorPortraitUrl}
                    alt={strings.companionDoctorName}
                    className={`w-full h-full object-cover object-top transition-transform duration-500 ${
                      isUnlocked ? "group-hover:scale-[1.03]" : "grayscale brightness-50 blur-[1px]"
                    }`}
                  />
                  {!isUnlocked && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#030408]/45 gap-1.5">
                      <div className="w-11 h-11 rounded-2xl bg-[#0C1022]/90 border border-[#6366F1]/55 flex items-center justify-center text-[#38BDF8]">
                        <Lock className="w-5 h-5" />
                      </div>
                      <span className="text-[10px] font-bold text-white/90 px-2 py-0.5 rounded-full bg-black/60 border border-white/15">
                        {strings.dir === "rtl" ? "مقفولة" : "Locked"}
                      </span>
                    </div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-[#060812] via-[#060812]/78 to-transparent" />
                  <div className="absolute bottom-0 inset-x-0 p-2.5 sm:p-3 space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-sm sm:text-base font-bold text-[#D1FAE5] truncate">
                        {strings.companionDoctorName}
                      </span>
                      <span className="px-2 py-0.5 rounded-full luxury-gold-btn text-white text-[10px] font-bold whitespace-nowrap shrink-0">
                        {strings.companionTapToCall}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#CBD5E1] line-clamp-2">
                      {strings.companionDoctorDesc}
                    </p>
                  </div>
                </div>
              </button>

              {/* Psychologist Character Card (دكتوره نافسيه — Dr. Sara) */}
              <button
                type="button"
                onClick={() => startCompanionCall("psychologist")}
                className="group relative rounded-2xl overflow-hidden luxury-surface border border-teal-300/30 hover:border-teal-200/85 transition-all duration-300 text-start shadow-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300"
              >
                <div className="relative aspect-[3/4] w-full bg-[#070A16] overflow-hidden">
                  <img
                    src={psychologistPortraitUrl}
                    alt={strings.companionPsyName}
                    className={`w-full h-full object-cover object-top transition-transform duration-500 ${
                      isUnlocked ? "group-hover:scale-[1.03]" : "grayscale brightness-50 blur-[1px]"
                    }`}
                  />
                  {!isUnlocked && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#030408]/45 gap-1.5">
                      <div className="w-11 h-11 rounded-2xl bg-[#0C1022]/90 border border-[#6366F1]/55 flex items-center justify-center text-[#38BDF8]">
                        <Lock className="w-5 h-5" />
                      </div>
                      <span className="text-[10px] font-bold text-white/90 px-2 py-0.5 rounded-full bg-black/60 border border-white/15">
                        {strings.dir === "rtl" ? "مقفولة" : "Locked"}
                      </span>
                    </div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 h-2/5 bg-gradient-to-t from-[#060812] via-[#060812]/80 to-transparent" />
                  <div className="absolute bottom-0 inset-x-0 p-2.5 sm:p-3 space-y-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-sm sm:text-base font-bold text-[#CCFBF1] truncate">
                        {strings.companionPsyName}
                      </span>
                      <span className="px-2 py-0.5 rounded-full luxury-gold-btn text-white text-[10px] font-bold whitespace-nowrap shrink-0">
                        {strings.companionTapToCall}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#CBD5E1] line-clamp-2">
                      {strings.companionPsyDesc}
                    </p>
                  </div>
                </div>
              </button>
            </div>
          </div>
        </main>
      ) : (
        /* Stage 2: Live Animated Face-to-Face Video Call Stage */
        <main className="flex-1 flex flex-col items-center justify-between px-3 sm:px-6 py-3 overflow-hidden">
          <div
            className={`relative flex-1 w-full min-h-0 flex items-center justify-center gap-3 sm:gap-4 ${
              hasSidePanel
                ? "max-w-5xl flex-col md:flex-row"
                : "max-w-md flex-col"
            }`}
          >
            {/* Calm Interactive Therapy Screen (shown exclusively for Psychologist / دكتور نفساني) */}
            {isPsychologist && (
              <section
                aria-label={strings.psyPanelTitle}
                className={`relative w-full flex flex-col rounded-2xl border-[1.5px] ${psyStyle.border} ${psyStyle.bg} shadow-[0_18px_50px_rgba(0,0,0,0.85)] overflow-hidden transition-colors duration-700 ${
                  boardExpanded
                    ? "flex-1 min-h-[280px]"
                    : "h-[41%] md:h-full md:flex-1 min-h-[168px]"
                }`}
              >
                {/* Header with Privacy Badge, Ambient Theme Dots, Clear & Mobile Expand */}
                <div className="shrink-0 h-10 px-3 flex items-center justify-between border-b border-white/10 bg-black/25 gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Lock className={`w-3.5 h-3.5 shrink-0 ${psyStyle.accentText}`} />
                    <span className={`text-xs font-bold truncate ${psyStyle.accentText}`}>
                      {strings.psyPanelTitle}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {(["teal", "amber", "sage", "indigo"] as PsyTheme[]).map((themeKey) => (
                      <button
                        key={themeKey}
                        type="button"
                        onClick={() => setPsyTheme(themeKey)}
                        className={`w-3.5 h-3.5 rounded-full transition-transform ${
                          PSY_THEME_STYLES[themeKey].dot
                        } ${
                          psyTheme === themeKey
                            ? "ring-2 ring-white/80 scale-110"
                            : "opacity-55 hover:opacity-100"
                        }`}
                        aria-label={themeKey}
                      />
                    ))}
                    <button
                      type="button"
                      onClick={() => {
                        setBoardText("");
                        setBoardQuestion("");
                        setUserTranscript("");
                        setAiTranscript("");
                        resetBoardOnNextAiRef.current = false;
                      }}
                      className="h-7 px-2 rounded-lg border border-white/15 bg-black/30 text-[11px] font-semibold text-[#E5E7EB] hover:border-white/40 inline-flex items-center gap-1 transition-colors"
                      aria-label={strings.boardClear}
                    >
                      <Eraser className="w-3 h-3" />
                      <span>{strings.boardClear}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBoardExpanded((prev) => !prev)}
                      className="md:hidden h-7 w-7 rounded-lg border border-white/15 bg-black/30 text-[#E5E7EB] inline-flex items-center justify-center"
                      aria-label={boardExpanded ? "تصغير" : "تكبير"}
                    >
                      {boardExpanded ? (
                        <Minimize2 className="w-3.5 h-3.5" />
                      ) : (
                        <Maximize2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {/* Live Breathing Orb + Privacy Note */}
                <div className="shrink-0 px-3 py-2.5 border-b border-white/10 flex items-center justify-between gap-3 bg-black/15">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`relative w-12 h-12 sm:w-14 sm:h-14 rounded-full border flex items-center justify-center shrink-0 ${psyStyle.orbOuter}`}
                    >
                      <div
                        className={`w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-gradient-to-br ${psyStyle.orbInner} transition-transform ease-in-out ${
                          isBreathing ? breathPhase.dur : "duration-500"
                        } ${isBreathing && breathPhase.expanded ? "scale-125" : "scale-75"}`}
                      />
                      <span className="absolute text-xs font-bold text-white drop-shadow">
                        {isBreathing ? breathPhase.count : <Wind className="w-4 h-4" />}
                      </span>
                    </div>
                    <div className="min-w-0 text-start">
                      <p className={`text-xs sm:text-sm font-bold truncate ${psyStyle.accentText}`}>
                        {isBreathing ? breathPhase.label : strings.psyBreathTitle}
                      </p>
                      <p className="text-[10px] sm:text-[11px] text-[#9EB2BC] truncate">
                        {strings.psyPrivacyNote}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsBreathing((prev) => !prev);
                      setBreathTick(0);
                    }}
                    className="shrink-0 h-8 px-2.5 rounded-lg border border-white/15 bg-black/35 text-[11px] font-semibold text-white hover:border-white/40 inline-flex items-center gap-1"
                  >
                    {isBreathing ? (
                      <>
                        <Pause className="w-3 h-3" />
                        <span>{strings.psyBreathPause}</span>
                      </>
                    ) : (
                      <>
                        <Play className="w-3 h-3" />
                        <span>{strings.psyBreathStart}</span>
                      </>
                    )}
                  </button>
                </div>

                {/* Quick Comfort Topic Chips */}
                <div className="shrink-0 px-3 py-2 flex items-center gap-1.5 overflow-x-auto border-b border-white/10">
                  {[
                    strings.psyMoodAnxiety,
                    strings.psyMoodSad,
                    strings.psyMoodOverthink,
                    strings.psyMoodStress,
                    strings.psyMoodSecret,
                  ].map((label) => (
                    <button
                      key={label}
                      type="button"
                      disabled={!isActive}
                      onClick={() => sendQuickTopic(label)}
                      className="shrink-0 px-2.5 py-1 rounded-lg border border-white/15 bg-white/5 hover:bg-white/15 text-[11px] font-medium text-[#E5E7EB] transition-colors disabled:opacity-45"
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {/* Calm Session Notes & Action Steps */}
                <div
                  ref={boardScrollRef}
                  className="flex-1 overflow-y-auto px-4 py-3 space-y-2 text-start scroll-smooth"
                >
                  {boardQuestion && (
                    <p className="text-xs font-semibold text-[#A5B4FC]/90 pb-1.5 border-b border-dashed border-white/15">
                      {boardQuestion}
                    </p>
                  )}
                  {boardLines.length > 0 ? (
                    boardLines.map((line, idx) => {
                      const isLast = idx === boardLines.length - 1;
                      return (
                        <p
                          key={`${idx}-${line.slice(0, 12)}`}
                          className="text-sm sm:text-base font-medium text-[#F1FAFC] leading-relaxed"
                        >
                          <span>{line}</span>
                          {isLast && status === "speaking" && (
                            <span className={`inline-block ms-1.5 w-1.5 h-3.5 rounded-sm animate-pulse align-middle ${psyStyle.dot}`} />
                          )}
                        </p>
                      );
                    })
                  ) : (
                    <div className="h-full min-h-[60px] flex items-center justify-center text-center px-3">
                      <p className="text-xs sm:text-sm text-[#A6BCC5]">
                        {strings.psyPlaceholder}
                      </p>
                    </div>
                  )}
                </div>
              </section>
            )}
            {/* Live Electronic Smartboard (shown exclusively for Mr. Karim / Teacher) */}
            {isTeacher && (
              <section
                aria-label={strings.boardTitle}
                className={`relative w-full flex flex-col rounded-2xl border-[1.5px] border-cyan-300/40 bg-[#0A1318]/95 shadow-[0_18px_50px_rgba(0,0,0,0.85),inset_0_0_40px_rgba(34,211,238,0.06)] overflow-hidden transition-all ${
                  boardExpanded
                    ? "flex-1 min-h-[260px]"
                    : "h-[36%] md:h-full md:flex-1 min-h-[145px]"
                }`}
              >
                <div className="shrink-0 h-10 px-3 flex items-center justify-between border-b border-cyan-300/20 bg-[#0D1A21]/90">
                  <div className="flex items-center gap-2 min-w-0">
                    <PenTool
                      className={`w-3.5 h-3.5 shrink-0 ${
                        status === "speaking"
                          ? "text-cyan-300 animate-pulse"
                          : "text-[#6366F1]"
                      }`}
                    />
                    <span className="text-xs font-bold text-[#E0F7FA] truncate">
                      {strings.boardTitle}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setBoardText("");
                        setBoardQuestion("");
                        resetBoardOnNextAiRef.current = false;
                      }}
                      className="h-7 px-2 rounded-lg border border-cyan-300/25 bg-[#081116] text-[11px] font-semibold text-[#CBEBF2] hover:border-cyan-300/70 inline-flex items-center gap-1 transition-colors"
                      aria-label={strings.boardClear}
                    >
                      <Eraser className="w-3 h-3" />
                      <span>{strings.boardClear}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setBoardExpanded((prev) => !prev)}
                      className="md:hidden h-7 w-7 rounded-lg border border-cyan-300/25 bg-[#081116] text-[#CBEBF2] hover:border-cyan-300/70 inline-flex items-center justify-center transition-colors"
                      aria-label={boardExpanded ? "تصغير" : "تكبير"}
                    >
                      {boardExpanded ? (
                        <Minimize2 className="w-3.5 h-3.5" />
                      ) : (
                        <Maximize2 className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                <div
                  ref={boardScrollRef}
                  className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5 text-start scroll-smooth bg-[radial-gradient(circle_at_top,rgba(56,189,248,0.06),transparent_65%)]"
                >
                  {boardQuestion && (
                    <div className="pb-2 border-b border-dashed border-cyan-300/20">
                      <p className="text-xs sm:text-sm font-semibold text-[#A5B4FC] leading-relaxed">
                        {boardQuestion}
                      </p>
                    </div>
                  )}

                  {boardLines.length > 0 ? (
                    <div className="space-y-2">
                      {boardLines.map((line, idx) => {
                        const isLast = idx === boardLines.length - 1;
                        return (
                          <p
                            key={`${idx}-${line.slice(0, 12)}`}
                            className="text-sm sm:text-base font-medium text-[#F1FAFC] leading-relaxed tracking-wide"
                          >
                            <span>{line}</span>
                            {isLast && status === "speaking" && (
                              <span className="inline-flex items-center ms-1.5 align-middle">
                                <span className="inline-block w-1.5 h-4 bg-cyan-300 animate-pulse rounded-sm" />
                              </span>
                            )}
                          </p>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="h-full min-h-[72px] flex items-center justify-center text-center px-3">
                      <p className="text-xs sm:text-sm text-[#98BAC4]">
                        {strings.boardPlaceholder}
                      </p>
                    </div>
                  )}
                </div>
              </section>
            )}

            <div
              onClick={() => {
                if (isAudioLocked || wavQueueRef.current.length > 0) {
                  unlockAndPlayAudio();
                } else {
                  inputCtxRef.current?.resume().catch(() => {});
                }
              }}
              className={`relative max-w-full max-h-full aspect-[3/4] rounded-3xl overflow-hidden border-[1.5px] bg-[#070A16] shadow-[0_24px_70px_rgba(0,0,0,0.9)] transition-all shrink-0 ${
                hasSidePanel
                  ? boardExpanded
                    ? "hidden md:block md:h-full"
                    : "h-[56%] md:h-full"
                  : "h-full"
              } ${
                status === "speaking"
                  ? "thin-color-ring shadow-[0_0_45px_rgba(99, 102, 241,0.28)]"
                  : isTeacher
                  ? "border-cyan-300/45"
                  : isPsychologist
                  ? psyStyle.border
                  : selectedGender === "doctor"
                  ? "border-emerald-300/45"
                  : "border-[#6366F1]/45"
              }`}
            >
              <img
                src={PORTRAIT_CONFIG[selectedGender].src}
                alt={activeName}
                draggable={false}
                className="w-full h-full object-cover object-top block select-none"
              />
              <canvas
                ref={canvasRef}
                className="absolute inset-0 w-full h-full object-cover object-top block pointer-events-none"
              />

              {/* Subtle Top Name Overlay */}
              <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-2 pointer-events-none">
                <div className="px-3 py-1 rounded-full bg-black/55 backdrop-blur-md border border-[#6366F1]/35 flex items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full transition-transform ${
                      status === "connecting"
                        ? "bg-indigo-500 animate-pulse"
                        : isHearingVoice
                        ? "bg-emerald-300 scale-125"
                        : isActive
                        ? "bg-emerald-400 animate-pulse"
                        : "bg-indigo-500"
                    }`}
                  />
                  <span className="text-xs font-bold text-[#A5B4FC]">
                    {activeName}
                  </span>
                </div>

                {isActive && isAudioLocked && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      unlockAndPlayAudio();
                    }}
                    className="pointer-events-auto min-h-[34px] px-3 rounded-full luxury-gold-btn text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-lg animate-pulse"
                  >
                    <Volume2 className="w-3.5 h-3.5 shrink-0" />
                    <span>اضغط لتشغيل الصوت</span>
                  </button>
                )}
              </div>

              {/* Compact Bottom Status, Live Voice Wave & Captions Overlay */}
              <div className="absolute bottom-0 inset-x-0 px-3 pt-6 pb-3 bg-gradient-to-t from-black/85 via-black/45 to-transparent text-center space-y-1.5 pointer-events-none">
                {status === "speaking" && (
                  <div className="flex items-end justify-center gap-1 h-4" aria-hidden="true">
                    {[0.55, 0.95, 1, 0.78, 0.5].map((scale, i) => (
                      <span
                        key={i}
                        style={{
                          height: `${Math.round(scale * 14)}px`,
                          animationDelay: `${i * 95}ms`,
                        }}
                        className="w-1 rounded-full bg-gradient-to-t from-[#6366F1] to-[#F1F5F9] animate-pulse"
                      />
                    ))}
                  </div>
                )}
                <p
                  className={`text-xs font-semibold ${
                    status === "error" ? "text-cyan-300" : "text-[#A5B4FC]"
                  }`}
                >
                  {statusLabel}
                </p>
                {status !== "error" && errorText && (
                  <p className="text-[11px] text-cyan-300 line-clamp-1">
                    {errorText}
                  </p>
                )}
              </div>
            </div>
          </div>

          {/* Bottom Video Call Controls */}
          <div className="shrink-0 pt-3 pb-2 flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => setIsMuted((prev) => !prev)}
              disabled={!isActive}
              className={`min-h-[52px] min-w-[52px] px-4 rounded-full border flex items-center justify-center gap-2 text-xs font-semibold transition-all disabled:opacity-40 ${
                isMuted
                  ? "bg-indigo-500/20 border-indigo-400 text-sky-200"
                  : isHearingVoice
                  ? "luxury-surface border-emerald-400/70 text-[#E2E8F0]"
                  : "luxury-surface border-[#CBD5E1]/25 text-[#E2E8F0] hover:border-[#6366F1]/65"
              }`}
              aria-label={isMuted ? strings.companionUnmute : strings.companionMute}
            >
              {isMuted ? (
                <MicOff className="w-5 h-5" />
              ) : (
                <Mic className="w-5 h-5 text-[#6366F1]" />
              )}
              <span>
                {isMuted ? strings.companionUnmute : strings.companionMute}
              </span>
            </button>

            {isActive ? (
              <button
                type="button"
                onClick={endCall}
                className="min-h-[54px] min-w-[54px] px-6 rounded-full bg-red-600 hover:bg-red-500 text-white font-bold text-sm inline-flex items-center justify-center gap-2 shadow-lg transition-all"
                aria-label={strings.liveTapToEnd}
              >
                <PhoneOff className="w-5 h-5" />
                <span>{strings.close}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => startCompanionCall(selectedGender)}
                className="min-h-[54px] px-6 rounded-full luxury-gold-btn text-white font-bold text-sm inline-flex items-center justify-center gap-2 shadow-lg hover:brightness-110 transition-all"
              >
                <Mic className="w-5 h-5" />
                <span>{strings.companionTapToCall}</span>
              </button>
            )}
          </div>
        </main>
      )}
    </div>
  );
}
