import { useCallback, useEffect, useRef, useState } from "react";
import { PhoneOff, X } from "lucide-react";
import type { UiStrings } from "../lib/i18n";
import type { LanguageCode } from "../types/stimai";

interface LiveStiMAiModalProps {
  open: boolean;
  onClose: () => void;
  language: LanguageCode;
  strings: UiStrings;
}

type CallStatus = "idle" | "connecting" | "listening" | "speaking" | "error";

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

function pcm24kBase64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = Math.floor(bytes.length / 2);
  const float32 = new Float32Array(samples);
  for (let i = 0; i < samples; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

export function LiveStiMAiModal({
  open,
  onClose,
  language,
  strings,
}: LiveStiMAiModalProps) {
  const [status, setStatus] = useState<CallStatus>("idle");
  const [errorText, setErrorText] = useState<string>("");
  const [userTranscript, setUserTranscript] = useState<string>("");
  const [aiTranscript, setAiTranscript] = useState<string>("");
  const [audioLevel, setAudioLevel] = useState<number>(0);

  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const isCallActiveRef = useRef<boolean>(false);

  const stopPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Ignore already-stopped source
      }
    }
    activeSourcesRef.current.clear();
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    } else {
      nextStartTimeRef.current = 0;
    }
  }, []);

  const endCall = useCallback(() => {
    isCallActiveRef.current = false;
    stopPlaybackQueue();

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

    setAudioLevel(0);
    setStatus("idle");
  }, [stopPlaybackQueue]);

  useEffect(() => {
    if (!open) {
      endCall();
      setUserTranscript("");
      setAiTranscript("");
      setErrorText("");
    }
  }, [open, endCall]);

  useEffect(() => {
    return () => {
      endCall();
    };
  }, [endCall]);

  const playOutputChunk = useCallback((base64Pcm: string) => {
    const outCtx = outputCtxRef.current;
    if (!outCtx) return;
    if (outCtx.state === "suspended") {
      outCtx.resume().catch(() => {});
    }

    const float32 = pcm24kBase64ToFloat32(base64Pcm);
    if (float32.length === 0) return;

    let sum = 0;
    for (let i = 0; i < float32.length; i += 8) {
      sum += Math.abs(float32[i]);
    }
    const avg = Math.min(1, (sum / (float32.length / 8)) * 4.5);
    setAudioLevel(avg);

    const buffer = outCtx.createBuffer(1, float32.length, 24000);
    buffer.copyToChannel(new Float32Array(float32), 0);

    const source = outCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(outCtx.destination);

    const now = outCtx.currentTime;
    const startAt = Math.max(now + 0.015, nextStartTimeRef.current);
    nextStartTimeRef.current = startAt + buffer.duration;

    activeSourcesRef.current.add(source);
    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0 && isCallActiveRef.current) {
        setStatus("listening");
        setAudioLevel(0);
      }
    };

    source.start(startAt);
    setStatus("speaking");
  }, []);

  const startCall = useCallback(async () => {
    if (isCallActiveRef.current) return;
    setErrorText("");
    setUserTranscript("");
    setAiTranscript("");
    setStatus("connecting");
    isCallActiveRef.current = true;

    try {
      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          sampleRate: 16000,
        },
      });

      if (!isCallActiveRef.current) {
        for (const t of micStream.getTracks()) t.stop();
        return;
      }

      streamRef.current = micStream;

      const inputCtx = new AudioContext({ sampleRate: 16000 });
      const outputCtx = new AudioContext({ sampleRate: 24000 });
      await inputCtx.resume().catch(() => {});
      await outputCtx.resume().catch(() => {});
      inputCtxRef.current = inputCtx;
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = outputCtx.currentTime;

      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      const ws = new WebSocket(`${proto}//${window.location.host}/live?lang=${encodeURIComponent(language)}`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!isCallActiveRef.current) {
          ws.close();
          return;
        }
        const source = inputCtx.createMediaStreamSource(micStream);
        const processor = inputCtx.createScriptProcessor(4096, 1, 1);
        processorRef.current = processor;

        processor.onaudioprocess = (e) => {
          if (!isCallActiveRef.current || ws.readyState !== WebSocket.OPEN) return;
          const channelData = e.inputBuffer.getChannelData(0);

          let peak = 0;
          for (let i = 0; i < channelData.length; i += 16) {
            const v = Math.abs(channelData[i]);
            if (v > peak) peak = v;
          }
          if (activeSourcesRef.current.size === 0) {
            setAudioLevel(Math.min(1, peak * 3.5));
          }

          const b64 = float32ToPcm16Base64(channelData);
          ws.send(JSON.stringify({ audio: b64 }));
        };

        source.connect(processor);
        processor.connect(inputCtx.destination);
      };

      ws.onmessage = (event) => {
        if (!isCallActiveRef.current) return;
        try {
          const msg = JSON.parse(event.data);
          if (msg.ready) {
            setStatus("listening");
          } else if (msg.audio) {
            playOutputChunk(msg.audio);
          } else if (msg.interrupted) {
            stopPlaybackQueue();
            setStatus("listening");
          } else if (msg.inputTranscript) {
            setUserTranscript(msg.inputTranscript);
          } else if (msg.outputTranscript) {
            setAiTranscript(msg.outputTranscript);
          } else if (msg.error) {
            setErrorText(msg.error);
            endCall();
            setStatus("error");
          } else if (msg.closed) {
            endCall();
          }
        } catch {
          // Ignore malformed ws payload
        }
      };

      ws.onerror = () => {
        if (isCallActiveRef.current) {
          setErrorText("تعذر الاتصال الصوتي، يرجى المحاولة مرة أخرى.");
          endCall();
          setStatus("error");
        }
      };

      ws.onclose = () => {
        if (isCallActiveRef.current) {
          endCall();
        }
      };
    } catch {
      isCallActiveRef.current = false;
      setErrorText(strings.liveMicDenied);
      endCall();
      setStatus("error");
    }
  }, [endCall, language, playOutputChunk, stopPlaybackQueue, strings.liveMicDenied]);

  const handleCircleClick = () => {
    if (status === "idle" || status === "error") {
      startCall();
    } else {
      endCall();
    }
  };

  if (!open) return null;

  const isActive = status === "connecting" || status === "listening" || status === "speaking";
  const ringScale = 1 + audioLevel * 0.14;

  const statusLabel =
    status === "connecting"
      ? strings.liveConnecting
      : status === "listening"
      ? strings.liveListening
      : status === "speaking"
      ? strings.liveSpeaking
      : status === "error"
      ? errorText
      : strings.liveTapToStart;

  return (
    <div
      dir={strings.dir}
      className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#030408]/98 backdrop-blur-xl px-6 py-8"
      role="dialog"
      aria-modal="true"
      aria-label="Live STiMAi"
    >
      {/* Top close bar */}
      <div className="w-full max-w-2xl flex items-center justify-between">
        <span className="text-sm font-semibold tracking-wide text-[#CBD5E1]">
          STiMAi
        </span>
        <button
          type="button"
          onClick={() => {
            endCall();
            onClose();
          }}
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full border border-[#CBD5E1]/20 bg-[#10162C] text-[#E2E8F0] hover:border-[#6366F1]/60 hover:text-[#38BDF8] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6366F1]"
          aria-label={strings.close}
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Center Large Circle: Live STiMAi */}
      <div className="flex flex-col items-center justify-center gap-8 my-auto">
        <div className="relative flex items-center justify-center">
          {/* Reactive ambient gold halo */}
          <div
            className="absolute inset-0 rounded-full transition-transform duration-150 pointer-events-none"
            style={{
              transform: `scale(${isActive ? ringScale * 1.2 : 1.06})`,
              background: isActive
                ? "radial-gradient(circle, rgba(99, 102, 241,0.36) 0%, rgba(212,216,224,0.10) 55%, rgba(0,0,0,0) 75%)"
                : "radial-gradient(circle, rgba(99, 102, 241,0.16) 0%, rgba(0,0,0,0) 72%)",
            }}
          />

          {/* Precision horology dial ticks */}
          <svg
            viewBox="0 0 320 320"
            className={`absolute -inset-6 w-[calc(100%+3rem)] h-[calc(100%+3rem)] pointer-events-none ${
              isActive ? "orb-ring-spin" : ""
            }`}
            aria-hidden="true"
          >
            <circle
              cx="160"
              cy="160"
              r="152"
              fill="none"
              stroke="rgba(212, 216, 224, 0.16)"
              strokeWidth="1"
              strokeDasharray="2 10"
            />
            <circle
              cx="160"
              cy="160"
              r="142"
              fill="none"
              stroke="rgba(99, 102, 241, 0.25)"
              strokeWidth="0.8"
            />
          </svg>

          {/* Thin continuously color-shifting ring */}
          <div
            className="absolute inset-3 rounded-full border-[1.5px] pointer-events-none thin-color-ring"
          />

          {/* The Large Tappable Circle */}
          <button
            type="button"
            onClick={handleCircleClick}
            className={`relative w-64 h-64 sm:w-72 sm:h-72 rounded-full flex flex-col items-center justify-center gap-3 cursor-pointer select-none transition-all duration-200 border-[1.5px] thin-color-ring focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#6366F1]/60 ${
              isActive ? "orb-breathe" : "hover:scale-[1.02] active:scale-[0.98]"
            }`}
            style={{
              background: isActive
                ? "radial-gradient(circle at 32% 24%, #2B2F3D 0%, #0F152A 52%, #030408 100%)"
                : "radial-gradient(circle at 32% 24%, #20232E 0%, #0D1224 58%, #030408 100%)",
              boxShadow:
                "inset 0 2px 3px rgba(255,255,255,0.12), 0 28px 70px rgba(0,0,0,0.85)",
            }}
          >
            {/* Inner thin rotating metallic hairline ring */}
            <span className="absolute inset-4 rounded-full border border-dashed border-[#6366F1]/45 orb-ring-spin pointer-events-none" />

            <span
              className="relative font-display text-2xl sm:text-3xl font-bold tracking-tight bg-gradient-to-b from-[#F1F5F9] via-[#6366F1] to-[#E2E8F0] bg-clip-text text-transparent"
              dir="ltr"
            >
              Live STiM Ai
            </span>

            {isActive && (
              <span className="relative inline-flex items-center gap-1.5 text-xs font-medium text-[#CBD5E1]/85 mt-1">
                <PhoneOff className="w-3.5 h-3.5 text-[#6366F1]" />
                <span>{strings.liveTapToEnd}</span>
              </span>
            )}
          </button>
        </div>

        {/* Status & Live Transcript */}
        <div className="max-w-md text-center space-y-3 min-h-[84px]">
          <p
            className={`text-base font-medium ${
              status === "error" ? "text-cyan-300" : "text-[#E2E8F0]"
            }`}
          >
            {statusLabel}
          </p>

          {userTranscript && (
            <p className="text-sm text-[#A1A7B5] line-clamp-2">
              {userTranscript}
            </p>
          )}
          {aiTranscript && (
            <p className="text-sm text-[#38BDF8] line-clamp-3">
              {aiTranscript}
            </p>
          )}
        </div>
      </div>

      {/* Bottom subtle hint */}
      <div className="text-[11px] tracking-[0.1em] text-[#7D8596] text-center" dir="ltr">
        Developed by Mohannad Hussein
      </div>
    </div>
  );
}
