import { useEffect, useState } from "react";

interface LaunchSplashScreenProps {
  /** Hold splash open while checking persisted server profile if local cache is empty */
  ready: boolean;
  onFinished: () => void;
}

export const LAUNCH_LOGO_SRC = "/assets/aistudio/IMG-20261221-WA0005_bfe22a8d.jpg";

export function LaunchSplashScreen({ ready, onFinished }: LaunchSplashScreenProps) {
  const [minDelayDone, setMinDelayDone] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setMinDelayDone(true), 1750);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!ready || !minDelayDone) return;
    setFadingOut(true);
    const doneTimer = window.setTimeout(() => onFinished(), 420);
    return () => window.clearTimeout(doneTimer);
  }, [ready, minDelayDone, onFinished]);

  return (
    <div
      dir="ltr"
      aria-label="STiMAI Launching"
      className={`fixed inset-0 z-[140] flex flex-col items-center justify-between bg-[#030408] select-none transition-opacity duration-400 ease-out ${
        fadingOut ? "opacity-0 pointer-events-none" : "opacity-100"
      }`}
    >
      {/* Subtle matching blue-purple ambient glow behind the attached STiMAI logo */}
      <div className="absolute inset-0 pointer-events-none bg-[radial-gradient(circle_at_50%_46%,rgba(56,130,246,0.16),rgba(139,92,246,0.08)_38%,transparent_70%)]" />

      <div className="h-12 shrink-0" />

      <div className="relative flex flex-col items-center justify-center px-6">
        <div className="relative w-64 h-64 sm:w-80 sm:h-80 max-w-[78vw] max-h-[60vh] flex items-center justify-center">
          <img
            src={LAUNCH_LOGO_SRC}
            alt="STiMAI"
            className="w-full h-full object-contain rounded-[2rem] shadow-[0_0_80px_rgba(79,70,229,0.28)]"
          />
        </div>
        <div className="mt-8 w-28 h-[2px] rounded-full bg-white/10 overflow-hidden">
          <div className="h-full w-1/2 rounded-full bg-gradient-to-r from-[#22d3ee] via-[#6366f1] to-[#a855f7] animate-pulse" />
        </div>
      </div>

      <footer className="relative pb-8 pt-4 text-center">
        <p className="text-[11px] sm:text-xs font-medium tracking-[0.12em] text-[#94A3B8]/80">
          Developed by Mohannad Hussein
        </p>
      </footer>
    </div>
  );
}
