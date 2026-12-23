import { useEffect, useRef, useState } from "react";
import {
  Download,
  Loader2,
  Mic,
  Music2,
  Pause,
  Play,
  Sparkles,
  X,
} from "lucide-react";
import { authFetch } from "../lib/authClient";
import type { UiStrings } from "../lib/i18n";
import { saveSongItem } from "../lib/vaultDb";
import type {
  LanguageCode,
  SavedSongItem,
  SongArrangement,
} from "../types/stimai";

interface SongStudioModalProps {
  open: boolean;
  onClose: () => void;
  language: LanguageCode;
  strings: UiStrings;
  initialSong?: SavedSongItem | null;
  onSongSaved: (item: SavedSongItem) => void;
}

const STYLE_OPTIONS = [
  { id: "egyptian_pop", ar: "بوب مصري", en: "Egyptian Pop" },
  { id: "shaabi", ar: "شعبي / مهرجان", en: "Shaabi Beat" },
  { id: "tarab", ar: "طرب شرقي", en: "Oriental Tarab" },
  { id: "rap", ar: "راب / تراب", en: "Rap / Trap" },
  { id: "electronic", ar: "إلكتروني / هاوس", en: "Electronic" },
  { id: "acoustic", ar: "أكوستيك هادئ", en: "Acoustic" },
];

const MOOD_OPTIONS = [
  { id: "energetic", ar: "حماسي", en: "Energetic" },
  { id: "happy", ar: "مبهج", en: "Happy" },
  { id: "chill", ar: "هادي", en: "Chill" },
  { id: "epic", ar: "سينمائي فخم", en: "Epic" },
  { id: "nostalgic", ar: "حنين", en: "Nostalgic" },
];

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function createSongId(): string {
  return `song_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function createNoiseBuffer(ctx: BaseAudioContext): AudioBuffer {
  const len = Math.floor(ctx.sampleRate * 0.25);
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function scheduleBarOnContext(
  ctx: BaseAudioContext,
  master: AudioNode,
  noiseBuffer: AudioBuffer,
  arr: SongArrangement,
  barStart: number,
  barIndex: number,
  hasVocalLead: boolean
) {
  const bpm = Math.max(70, Math.min(180, arr.bpm || 110));
  const beatDur = 60 / bpm;
  const stepDur = beatDur / 4;
  const barDur = beatDur * 4;

  // 1. Kick drum
  const kickPattern = arr.kick?.length
    ? arr.kick
    : [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
  for (let s = 0; s < 16; s++) {
    if (!kickPattern[s % kickPattern.length]) continue;
    const t = barStart + s * stepDur;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(150, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    gain.gain.setValueAtTime(0.62, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(gain);
    gain.connect(master);
    osc.start(t);
    osc.stop(t + 0.24);
  }

  // 2. Snare drum
  const snarePattern = arr.snare?.length
    ? arr.snare
    : [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0];
  for (let s = 0; s < 16; s++) {
    if (!snarePattern[s % snarePattern.length]) continue;
    const t = barStart + s * stepDur;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(1850, t);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.32, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.16);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    src.start(t);
    src.stop(t + 0.18);
  }

  // 3. Hi-hat
  const hhPattern = arr.hihat?.length
    ? arr.hihat
    : [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0];
  for (let s = 0; s < 16; s++) {
    if (!hhPattern[s % hhPattern.length]) continue;
    const t = barStart + s * stepDur;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.setValueAtTime(7200, t);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.13, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    src.start(t);
    src.stop(t + 0.06);
  }

  // 4. Warm Chord Pad
  const chords =
    arr.chords?.length
      ? arr.chords
      : [
          [60, 64, 67],
          [57, 60, 64],
          [53, 57, 60],
          [55, 59, 62],
        ];
  const chord = chords[barIndex % chords.length];
  const padFilter = ctx.createBiquadFilter();
  padFilter.type = "lowpass";
  padFilter.frequency.setValueAtTime(1150, barStart);
  const padGain = ctx.createGain();
  padGain.gain.setValueAtTime(0.001, barStart);
  padGain.gain.linearRampToValueAtTime(0.13, barStart + 0.12);
  padGain.gain.linearRampToValueAtTime(0.09, barStart + barDur - 0.1);
  padGain.gain.exponentialRampToValueAtTime(0.001, barStart + barDur);
  padFilter.connect(padGain);
  padGain.connect(master);
  for (const midi of chord) {
    if (!midi) continue;
    const osc = ctx.createOscillator();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(midiToFreq(midi), barStart);
    osc.connect(padFilter);
    osc.start(barStart);
    osc.stop(barStart + barDur + 0.02);
  }

  // 5. Punchy Bass line
  const bass = arr.bassLine?.length ? arr.bassLine : [36, 33, 29, 31];
  const bassMidi = bass[barIndex % bass.length];
  if (bassMidi > 0) {
    for (let b = 0; b < 4; b += 2) {
      const t = barStart + b * beatDur;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(midiToFreq(bassMidi), t);
      g.gain.setValueAtTime(0.36, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + beatDur * 1.5);
      osc.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + beatDur * 1.6);
    }
  }

  // 6. Lead Melody (softer underneath real vocals so voice stays crystal clear!)
  const melody = arr.melody || [];
  const leadPeak = hasVocalLead ? 0.13 : 0.25;
  for (const n of melody) {
    const noteBar = Math.floor((n.beat || 0) / 4);
    if (
      noteBar % Math.max(1, chords.length) !==
      barIndex % Math.max(1, chords.length)
    ) {
      continue;
    }
    const localBeat = (n.beat || 0) % 4;
    const t = barStart + localBeat * beatDur;
    const dur = Math.max(0.14, (n.dur || 0.5) * beatDur);
    const freq = midiToFreq(n.midi || 69);

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(freq, t);
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(hasVocalLead ? 2100 : 2800, t);
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(leadPeak, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(filter);
    filter.connect(g);
    g.connect(master);
    osc.start(t);
    osc.stop(t + dur + 0.04);
  }
}

function audioBufferToWavBlob(buffer: AudioBuffer): Blob {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const length = buffer.length * numChannels * 2;
  const ab = new ArrayBuffer(44 + length);
  const view = new DataView(ab);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + length, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * 2, true);
  view.setUint16(32, numChannels * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, length, true);

  let offset = 44;
  for (let i = 0; i < buffer.length; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = Math.max(-1, Math.min(1, buffer.getChannelData(ch)[i]));
      view.setInt16(
        offset,
        sample < 0 ? sample * 0x8000 : sample * 0x7fff,
        true
      );
      offset += 2;
    }
  }
  return new Blob([ab], { type: "audio/wav" });
}

async function decodeAudioDataSafe(
  audioData: ArrayBuffer,
  sampleRate: number
): Promise<AudioBuffer | null> {
  try {
    const OfflineCtx =
      window.OfflineAudioContext ||
      (
        window as unknown as {
          webkitOfflineAudioContext: typeof OfflineAudioContext;
        }
      ).webkitOfflineAudioContext;
    const decoderCtx = new OfflineCtx(1, 1024, sampleRate);
    return await new Promise<AudioBuffer>((resolve, reject) => {
      const p = decoderCtx.decodeAudioData(
        audioData.slice(0),
        (buf) => resolve(buf),
        (err) => reject(err)
      );
      if (p && typeof p.then === "function") {
        p.then(resolve).catch(reject);
      }
    });
  } catch {
    try {
      const AudioCtx =
        window.AudioContext ||
        (
          window as unknown as {
            webkitAudioContext: typeof AudioContext;
          }
        ).webkitAudioContext;
      const ctx = new AudioCtx();
      try {
        return await ctx.decodeAudioData(audioData.slice(0));
      } finally {
        ctx.close().catch(() => {});
      }
    } catch {
      return null;
    }
  }
}

async function renderSongToWavBlob(
  arr: SongArrangement,
  vocalBase64?: string,
  includeVocals = true
): Promise<Blob> {
  const bpm = Math.max(70, Math.min(180, arr.bpm || 110));
  const barDur = (60 / bpm) * 4;
  // 24 kHz matches Gemini TTS native output sample rate — faster & half the RAM on mobile!
  const sampleRate = 24000;
  const OfflineCtx =
    window.OfflineAudioContext ||
    (
      window as unknown as {
        webkitOfflineAudioContext: typeof OfflineAudioContext;
      }
    ).webkitOfflineAudioContext;

  // Decode vocal track first so we know exact song duration
  let vocalBuffer: AudioBuffer | null = null;
  if (includeVocals && vocalBase64) {
    vocalBuffer = await decodeAudioDataSafe(
      base64ToArrayBuffer(vocalBase64),
      sampleRate
    );
  }

  const introDelay = vocalBuffer ? Math.min(barDur, 2.2) : 0;
  const outroDur = vocalBuffer ? Math.min(barDur, 2.0) : 0.4;
  const minTotalDur = barDur * 8;
  const rawTotalDur = vocalBuffer
    ? Math.max(minTotalDur, introDelay + vocalBuffer.duration + outroDur)
    : barDur * 10;
  const totalBars = Math.max(6, Math.ceil(rawTotalDur / barDur));
  const finalDuration = totalBars * barDur;

  const offline = new OfflineCtx(
    2,
    Math.ceil(sampleRate * (finalDuration + 0.2)),
    sampleRate
  );

  // Instrumental bus with smooth ducking when vocals sing
  const musicBus = offline.createGain();
  if (vocalBuffer) {
    musicBus.gain.setValueAtTime(0.68, 0);
    musicBus.gain.linearRampToValueAtTime(0.42, introDelay);
    musicBus.gain.setValueAtTime(0.42, introDelay + vocalBuffer.duration);
    musicBus.gain.linearRampToValueAtTime(0.62, introDelay + vocalBuffer.duration + 0.5);
    musicBus.gain.exponentialRampToValueAtTime(0.001, finalDuration);
  } else {
    musicBus.gain.setValueAtTime(0.72, 0);
    musicBus.gain.setValueAtTime(0.72, Math.max(0.1, finalDuration - 1.2));
    musicBus.gain.exponentialRampToValueAtTime(0.001, finalDuration);
  }
  musicBus.connect(offline.destination);

  const noiseBuf = createNoiseBuffer(offline);
  for (let b = 0; b < totalBars; b++) {
    scheduleBarOnContext(
      offline,
      musicBus,
      noiseBuf,
      arr,
      b * barDur,
      b,
      Boolean(vocalBuffer)
    );
  }

  // Mix singing vocal track cleanly on top with studio presence & subtle echo!
  if (vocalBuffer) {
    const vocalSrc = offline.createBufferSource();
    vocalSrc.buffer = vocalBuffer;

    const highPass = offline.createBiquadFilter();
    highPass.type = "highpass";
    highPass.frequency.value = 110;

    const presence = offline.createBiquadFilter();
    presence.type = "highshelf";
    presence.frequency.value = 3200;
    presence.gain.value = 3.5;

    const vocalDry = offline.createGain();
    vocalDry.gain.value = 1.15;

    // Gentle studio slapback echo for lush musical sound
    const delay = offline.createDelay(1.0);
    delay.delayTime.value = Math.min(0.28, (60 / bpm) * 0.5);
    const delayFeedback = offline.createGain();
    delayFeedback.gain.value = 0.22;
    const delayWet = offline.createGain();
    delayWet.gain.value = 0.2;

    vocalSrc.connect(highPass);
    highPass.connect(presence);
    presence.connect(vocalDry);
    vocalDry.connect(offline.destination);

    presence.connect(delay);
    delay.connect(delayFeedback);
    delayFeedback.connect(delay);
    delay.connect(delayWet);
    delayWet.connect(offline.destination);

    vocalSrc.start(introDelay);
  }

  const rendered = await offline.startRendering();
  return audioBufferToWavBlob(rendered);
}

export function SongStudioModal({
  open,
  onClose,
  language,
  strings,
  initialSong,
  onSongSaved,
}: SongStudioModalProps) {
  const isRtl = strings.dir === "rtl";
  const [prompt, setPrompt] = useState("");
  const [style, setStyle] = useState("egyptian_pop");
  const [mood, setMood] = useState("energetic");
  const [voiceGender, setVoiceGender] = useState<"male" | "female">("male");
  const [includeVocals, setIncludeVocals] = useState(true);
  const [currentSong, setCurrentSong] = useState<SavedSongItem | null>(null);
  const [wavUrl, setWavUrl] = useState<string | null>(null);
  const [wavBlob, setWavBlob] = useState<Blob | null>(null);
  const [isComposing, setIsComposing] = useState(false);
  const [stageLabel, setStageLabel] = useState("");
  const [isRenderingAudio, setIsRenderingAudio] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [activeBar, setActiveBar] = useState(0);
  const [errorMsg, setErrorMsg] = useState("");
  const [noticeMsg, setNoticeMsg] = useState("");

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const wavUrlRef = useRef<string | null>(null);

  const replaceWavUrl = (nextBlob: Blob | null) => {
    if (wavUrlRef.current) {
      URL.revokeObjectURL(wavUrlRef.current);
      wavUrlRef.current = null;
    }
    if (nextBlob) {
      const url = URL.createObjectURL(nextBlob);
      wavUrlRef.current = url;
      setWavUrl(url);
      setWavBlob(nextBlob);
    } else {
      setWavUrl(null);
      setWavBlob(null);
    }
  };

  const buildAndSetMix = async (
    song: SavedSongItem,
    withVocals: boolean,
    autoPlay = false
  ) => {
    setIsRenderingAudio(true);
    try {
      const blob = await renderSongToWavBlob(
        song.arrangement,
        song.vocalBase64,
        withVocals
      );
      replaceWavUrl(blob);
      if (autoPlay) {
        setTimeout(() => {
          audioElRef.current?.play().catch(() => {});
        }, 120);
      }
    } finally {
      setIsRenderingAudio(false);
    }
  };

  useEffect(() => {
    if (!open) {
      audioElRef.current?.pause();
      setIsPlaying(false);
      return;
    }
    if (initialSong) {
      setCurrentSong(initialSong);
      setPrompt(initialSong.prompt || "");
      setStyle(initialSong.style || "egyptian_pop");
      if (initialSong.voiceGender) setVoiceGender(initialSong.voiceGender);
      buildAndSetMix(initialSong, Boolean(initialSong.vocalBase64), false).catch(
        () => {}
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialSong]);

  useEffect(() => {
    return () => {
      if (wavUrlRef.current) URL.revokeObjectURL(wavUrlRef.current);
    };
  }, []);

  if (!open) return null;

  const fetchVocalsForSong = async (
    lyrics: string,
    sStyle: string,
    sMood: string,
    sGender: "male" | "female"
  ): Promise<{ audioBase64: string; mimeType: string } | null> => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 32000);
    try {
      const res = await authFetch("/api/song-vocals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          lyrics,
          style: sStyle,
          mood: sMood,
          voiceGender: sGender,
          language,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.audioBase64) return null;
      return {
        audioBase64: data.audioBase64,
        mimeType: data.mimeType || "audio/wav",
      };
    } catch {
      return null;
    } finally {
      window.clearTimeout(timer);
    }
  };

  const handleCompose = async () => {
    if (!prompt.trim() || isComposing) return;
    setIsComposing(true);
    setErrorMsg("");
    setNoticeMsg("");
    setIsPlaying(false);
    setStageLabel(isRtl ? "جاري تأليف الكلمات واللحن..." : "Composing lyrics & melody...");

    try {
      const composeCtrl = new AbortController();
      const composeTimer = window.setTimeout(() => composeCtrl.abort(), 45000);
      let res: Response;
      try {
        res = await authFetch("/api/compose-song", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: composeCtrl.signal,
          body: JSON.stringify({ prompt: prompt.trim(), style, mood, language }),
        });
      } finally {
        window.clearTimeout(composeTimer);
      }
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.title) {
        throw new Error(
          data?.error ||
            (isRtl ? "تعذر تأليف الأغنية الآن." : "Could not compose song.")
        );
      }

      const arr: SongArrangement = {
        title: data.title,
        style: data.style || style,
        mood: data.mood || mood,
        bpm: Number(data.bpm) || 110,
        key: data.key || "C minor",
        lyrics: data.lyrics || "",
        chords:
          Array.isArray(data.chords) && data.chords.length > 0
            ? data.chords
            : [
                [60, 63, 67],
                [56, 60, 63],
                [58, 62, 65],
                [55, 59, 62],
              ],
        melody: Array.isArray(data.melody) ? data.melody : [],
        bassLine:
          Array.isArray(data.bassLine) && data.bassLine.length > 0
            ? data.bassLine
            : [36, 32, 34, 31],
        kick:
          Array.isArray(data.kick) && data.kick.length > 0
            ? data.kick
            : [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
        snare:
          Array.isArray(data.snare) && data.snare.length > 0
            ? data.snare
            : [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
        hihat:
          Array.isArray(data.hihat) && data.hihat.length > 0
            ? data.hihat
            : [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
      };

      // Step 2: Generate REAL singing/performed vocal audio from the lyrics (non-fatal if slow!)
      setStageLabel(
        isRtl
          ? "جاري تسجيل صوت الغناء على الكلمات..."
          : "Recording AI vocal track for lyrics..."
      );
      const vocal = await fetchVocalsForSong(
        arr.lyrics,
        arr.style,
        arr.mood,
        voiceGender
      );

      if (!vocal) {
        setNoticeMsg(
          isRtl
            ? "تم تجهيز اللحن والموسيقى والكلمات فوراً! تقدر تضغط «أضف الغناء للكلمات» بعد ثواني لإضافة الصوت."
            : "Beat & lyrics are ready! Tap 'Add Vocals' anytime to record the AI voice."
        );
      }

      const saved: SavedSongItem = {
        id: createSongId(),
        title: arr.title,
        prompt: prompt.trim(),
        style: arr.style,
        bpm: arr.bpm,
        lyrics: arr.lyrics,
        arrangement: arr,
        createdAt: Date.now(),
        vocalBase64: vocal?.audioBase64,
        vocalMimeType: vocal?.mimeType,
        voiceGender,
      };
      try {
        await saveSongItem(saved);
      } catch {
        // Never block playback if mobile IndexedDB is restricted
      }
      onSongSaved(saved);
      setCurrentSong(saved);
      setIncludeVocals(Boolean(vocal?.audioBase64));

      // Step 3: Mix vocals + music into ONE crisp stereo WAV file!
      setStageLabel(
        isRtl
          ? "جاري دمج الغناء مع الموسيقى واللحن..."
          : "Mixing vocals with music & beat..."
      );
      await buildAndSetMix(saved, Boolean(vocal?.audioBase64), true);
      setStageLabel("");
    } catch (err: unknown) {
      setStageLabel("");
      setErrorMsg(
        err instanceof Error
          ? err.message
          : isRtl
          ? "حدث خطأ أثناء صناعة الأغنية."
          : "Song creation failed."
      );
    } finally {
      setIsComposing(false);
    }
  };

  const handleAddVocalsToCurrent = async () => {
    if (!currentSong || isComposing || !currentSong.lyrics) return;
    setIsComposing(true);
    setErrorMsg("");
    setStageLabel(
      isRtl ? "جاري توليد الغناء للكلمات..." : "Generating vocals for lyrics..."
    );
    try {
      const vocal = await fetchVocalsForSong(
        currentSong.lyrics,
        currentSong.style,
        currentSong.arrangement.mood || mood,
        voiceGender
      );
      if (!vocal) {
        throw new Error(
          isRtl ? "تعذر توليد صوت الغناء حالياً." : "Could not generate vocals."
        );
      }
      const updated: SavedSongItem = {
        ...currentSong,
        vocalBase64: vocal.audioBase64,
        vocalMimeType: vocal.mimeType,
        voiceGender,
      };
      try {
        await saveSongItem(updated);
      } catch {
        // Never block playback if mobile IndexedDB is restricted
      }
      onSongSaved(updated);
      setCurrentSong(updated);
      setIncludeVocals(true);
      setNoticeMsg("");
      await buildAndSetMix(updated, true, true);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Error");
    } finally {
      setStageLabel("");
      setIsComposing(false);
    }
  };

  const handleDownloadWav = () => {
    if (!wavBlob || !currentSong) return;
    const url = URL.createObjectURL(wavBlob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${
      currentSong.title.replace(/[^\p{L}\p{N}_-]+/gu, "_") || "stimai-song"
    }.wav`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  return (
    <div
      dir={strings.dir}
      className="fixed inset-0 z-50 flex flex-col bg-[#030408]/98 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-label={isRtl ? "صانع الأغاني بالذكاء الاصطناعي" : "AI Song Studio"}
    >
      <header className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-[#6366F1]/25 bg-[#090C18]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-cyan-400 via-[#6366F1] to-purple-500 text-white flex items-center justify-center shrink-0">
            <Music2 className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold text-[#F1F5F9] truncate">
              {isRtl ? "استوديو الأغاني (غناء + مزيكا)" : "AI Song Studio (Vocals + Music)"}
            </h2>
            <p className="text-[11px] text-[#9CA3AF] truncate">
              {isRtl
                ? "كلمات متغنية بصوت AI مدموجة مع اللحن والموسيقى وتحميل WAV"
                : "Performed lyrics mixed smoothly over melody & beat with WAV download"}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            audioElRef.current?.pause();
            onClose();
          }}
          className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-[#94A3B8] hover:text-[#38BDF8] hover:bg-white/5"
          aria-label={strings.close}
        >
          <X className="w-5 h-5" />
        </button>
      </header>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
        <div className="max-w-3xl mx-auto space-y-5">
          {/* Style */}
          <div className="space-y-2">
            <div className="text-xs font-bold text-[#6366F1]">
              {isRtl ? "ستايل الأغنية" : "Music Style"}
            </div>
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              {STYLE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setStyle(opt.id)}
                  className={`min-h-[36px] px-3 rounded-full text-xs font-semibold whitespace-nowrap border shrink-0 transition-colors ${
                    style === opt.id
                      ? "bg-[#6366F1] border-[#6366F1] text-white"
                      : "bg-[#0E1326] border-white/12 text-[#94A3B8] hover:text-white"
                  }`}
                >
                  {isRtl ? opt.ar : opt.en}
                </button>
              ))}
            </div>
          </div>

          {/* Mood + Singer Voice */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
              {MOOD_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setMood(opt.id)}
                  className={`min-h-[32px] px-3 rounded-full text-[11px] font-semibold whitespace-nowrap border shrink-0 transition-colors ${
                    mood === opt.id
                      ? "bg-violet-500/25 border-violet-400 text-violet-100"
                      : "bg-[#0E1326] border-white/10 text-[#9CA3AF] hover:text-white"
                  }`}
                >
                  {isRtl ? opt.ar : opt.en}
                </button>
              ))}
            </div>

            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#0E1326] border border-white/12 shrink-0">
              <button
                type="button"
                onClick={() => setVoiceGender("male")}
                className={`min-h-[30px] px-3 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ${
                  voiceGender === "male"
                    ? "bg-[#6366F1] text-white"
                    : "text-[#94A3B8]"
                }`}
              >
                <Mic className="w-3 h-3" />
                <span>{isRtl ? "صوت رجالي" : "Male"}</span>
              </button>
              <button
                type="button"
                onClick={() => setVoiceGender("female")}
                className={`min-h-[30px] px-3 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 ${
                  voiceGender === "female"
                    ? "bg-[#6366F1] text-white"
                    : "text-[#94A3B8]"
                }`}
              >
                <Mic className="w-3 h-3" />
                <span>{isRtl ? "صوت نسائي" : "Female"}</span>
              </button>
            </div>
          </div>

          {/* Prompt */}
          <div className="rounded-2xl bg-[#0E1326] border border-[#CBD5E1]/15 p-4 space-y-3">
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={3}
              placeholder={
                isRtl
                  ? "مثال: أغنية حماسية عن النجاح وتحقيق الأحلام بإيقاع مصري قوي..."
                  : "e.g., Energetic song about chasing dreams with a punchy beat..."
              }
              className="w-full bg-transparent text-sm text-[#F3F4F6] placeholder-[#6B7280] focus:outline-none resize-none leading-relaxed"
            />
            <div className="flex justify-end pt-2 border-t border-white/10">
              <button
                type="button"
                disabled={isComposing || isRenderingAudio || !prompt.trim()}
                onClick={handleCompose}
                className="min-h-[42px] px-5 rounded-xl luxury-gold-btn text-white text-xs font-bold inline-flex items-center gap-2 hover:brightness-110 disabled:opacity-40"
              >
                {isComposing || isRenderingAudio ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                <span>
                  {stageLabel ||
                    (isRtl
                      ? "اصنع الأغنية (غناء + مزيكا)"
                      : "Create Song (Vocals + Music)")}
                </span>
              </button>
            </div>
          </div>

          {noticeMsg && (
            <div className="p-3.5 rounded-xl bg-cyan-500/12 border border-cyan-400/35 text-xs text-cyan-100">
              {noticeMsg}
            </div>
          )}

          {errorMsg && (
            <div className="p-3.5 rounded-xl bg-red-500/12 border border-red-400/35 text-xs text-red-200">
              {errorMsg}
            </div>
          )}

          {/* Player & Lyrics */}
          {currentSong && (
            <div className="rounded-2xl bg-gradient-to-b from-[#141B35] to-[#0B1020] border border-[#6366F1]/40 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-[#F1F5F9] truncate">
                    {currentSong.title}
                  </h3>
                  <div className="text-xs text-[#9CA3AF] mt-0.5">
                    {currentSong.bpm} BPM · {currentSong.arrangement.key} ·{" "}
                    {currentSong.vocalBase64
                      ? isRtl
                        ? "كلام + مزيكا مدموجين"
                        : "Vocals + Music mixed"
                      : isRtl
                      ? "موسيقى فقط"
                      : "Instrumental only"}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {currentSong.vocalBase64 ? (
                    <div className="inline-flex p-0.5 rounded-xl bg-black/40 border border-white/15">
                      <button
                        type="button"
                        onClick={() => {
                          setIncludeVocals(true);
                          buildAndSetMix(currentSong, true, true);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-bold ${
                          includeVocals
                            ? "bg-[#6366F1] text-white"
                            : "text-[#94A3B8]"
                        }`}
                      >
                        {isRtl ? "كلام + مزيكا" : "Full Song"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIncludeVocals(false);
                          buildAndSetMix(currentSong, false, true);
                        }}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-bold ${
                          !includeVocals
                            ? "bg-[#6366F1] text-white"
                            : "text-[#94A3B8]"
                        }`}
                      >
                        {isRtl ? "مزيكا فقط" : "Beat Only"}
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={isComposing}
                      onClick={handleAddVocalsToCurrent}
                      className="min-h-[38px] px-3.5 rounded-xl bg-violet-500/25 border border-violet-400/50 text-violet-100 text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Mic className="w-3.5 h-3.5" />
                      <span>
                        {isRtl ? "أضف الغناء للكلمات" : "Add Vocals"}
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    disabled={!wavBlob}
                    onClick={handleDownloadWav}
                    className="min-h-[38px] px-4 rounded-xl luxury-gold-btn text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-40"
                  >
                    <Download className="w-4 h-4" />
                    <span>{isRtl ? "تحميل WAV" : "WAV"}</span>
                  </button>
                </div>
              </div>

              {isRenderingAudio ? (
                <div className="p-3 rounded-xl bg-black/30 border border-white/10 flex items-center gap-2 text-xs text-[#A5B4FC]">
                  <Loader2 className="w-4 h-4 animate-spin text-[#6366F1]" />
                  <span>
                    {isRtl
                      ? "جاري دمج الغناء مع الموسيقى..."
                      : "Mixing vocals with music..."}
                  </span>
                </div>
              ) : (
                wavUrl && (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const el = audioElRef.current;
                        if (!el) return;
                        if (el.paused) {
                          el.play().catch(() => {});
                        } else {
                          el.pause();
                        }
                      }}
                      className="min-h-[44px] min-w-[44px] rounded-xl luxury-gold-btn text-white flex items-center justify-center shrink-0"
                      aria-label={isPlaying ? "Pause" : "Play"}
                    >
                      {isPlaying ? (
                        <Pause className="w-5 h-5" />
                      ) : (
                        <Play className="w-5 h-5" />
                      )}
                    </button>
                    <audio
                      ref={audioElRef}
                      src={wavUrl}
                      controls
                      playsInline
                      preload="auto"
                      loop
                      onPlay={() => setIsPlaying(true)}
                      onPause={() => setIsPlaying(false)}
                      onEnded={() => setIsPlaying(false)}
                      onTimeUpdate={(e) => {
                        const t = (e.target as HTMLAudioElement).currentTime;
                        const barDur =
                          (60 / Math.max(70, currentSong.bpm || 110)) * 4;
                        setActiveBar(
                          Math.floor(t / barDur) %
                            Math.max(1, currentSong.arrangement.chords?.length || 4)
                        );
                      }}
                      className="w-full h-11 rounded-xl"
                    />
                  </div>
                )
              )}

              {/* Beat Indicator Bars */}
              <div className="grid grid-cols-4 gap-2">
                {(currentSong.arrangement.chords || [[60], [57], [53], [55]]).map(
                  (_, idx) => (
                    <div
                      key={idx}
                      className={`h-2 rounded-full transition-all ${
                        isPlaying && activeBar === idx
                          ? "bg-gradient-to-r from-[#A5B4FC] to-[#6366F1] shadow-[0_0_12px_rgba(99,102,241,0.65)]"
                          : "bg-white/10"
                      }`}
                    />
                  )
                )}
              </div>

              {currentSong.lyrics && (
                <div className="rounded-xl bg-black/35 border border-white/10 p-4 max-h-64 overflow-y-auto">
                  <div className="text-[11px] font-bold text-[#6366F1] mb-2">
                    {isRtl ? "كلمات الأغنية" : "Lyrics"}
                  </div>
                  <div className="text-sm text-[#F3F4F6] leading-loose whitespace-pre-wrap">
                    {currentSong.lyrics}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
