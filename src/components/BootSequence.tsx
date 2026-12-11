import { useEffect, useState } from 'react';
import { AiReactor } from './AiReactor';
import { DiveshLogo } from './DiveshLogo';
import type { HudTheme } from '../types/voice';
import { playHudTone } from '../utils/export';

interface BootSequenceProps {
  hudTheme: HudTheme;
  reducedMotion: boolean;
  uiSounds: boolean;
  onComplete: () => void;
}

export function BootSequence({
  hudTheme,
  reducedMotion,
  uiSounds,
  onComplete,
}: BootSequenceProps) {
  const [stage, setStage] = useState<number>(0);
  const [exiting, setExiting] = useState(false);

  useEffect(() => {
    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reducedMotion || prefersReduced) {
      setStage(5);
      const t = window.setTimeout(() => {
        onComplete();
      }, 900);
      return () => window.clearTimeout(t);
    }

    if (uiSounds) {
      playHudTone('boot');
    }

    const timers = [
      window.setTimeout(() => setStage(1), 320), // Blue energy activation
      window.setTimeout(() => setStage(2), 820), // Reactor core spin up + scanning
      window.setTimeout(() => setStage(3), 1550), // Reveal DIVESH AI logo
      window.setTimeout(() => setStage(4), 2150), // SYSTEM INITIALIZED
      window.setTimeout(() => setStage(5), 2700), // CREATED BY DIVESH
      window.setTimeout(() => setExiting(true), 3350),
      window.setTimeout(() => onComplete(), 3850),
    ];

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
        onComplete();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onComplete, reducedMotion, uiSounds]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="DIVESH AI system startup"
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#02050B] text-slate-100 overflow-hidden transition-opacity duration-500 ${
        exiting ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      {/* Subtle electric-blue radial field */}
      <div
        className={`pointer-events-none absolute inset-0 transition-opacity duration-1000 ${
          stage >= 1 ? 'opacity-100' : 'opacity-0'
        }`}
        style={{
          background:
            'radial-gradient(circle at 50% 48%, rgba(34, 211, 238, 0.16) 0%, rgba(37, 99, 235, 0.08) 32%, rgba(2, 5, 11, 0) 68%)',
        }}
      />

      {/* Futuristic horizontal scanning sweep */}
      {stage >= 2 && stage < 5 && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-28 animate-hud-scan"
          style={{
            background:
              'linear-gradient(180deg, transparent 0%, rgba(34, 211, 238, 0.16) 50%, transparent 100%)',
          }}
        />
      )}

      {/* Skip Intro Button */}
      <button
        type="button"
        onClick={onComplete}
        className="absolute top-6 right-6 px-3.5 py-1.5 rounded-lg border border-cyan-400/25 bg-[#071124]/80 text-xs font-medium text-slate-300 hover:text-white hover:border-cyan-400/50 transition-colors whitespace-nowrap cursor-pointer"
      >
        Skip Intro
      </button>

      {/* Central Reactor + Sequence Readout */}
      <div className="relative z-10 flex flex-col items-center px-6 text-center">
        <div
          className={`flex items-center justify-center shrink-0 overflow-visible transition-opacity duration-700 ${
            stage >= 2 ? 'opacity-100' : 'opacity-0'
          }`}
        >
          <AiReactor
            state={stage >= 4 ? 'idle' : 'thinking'}
            size="md"
            hudTheme={hudTheme}
            intensity="high"
            particlesEnabled={true}
            soundVisualization={true}
            reducedMotion={reducedMotion}
          />
        </div>

        <div
          className={`mt-6 transition-all duration-500 ${
            stage >= 3 ? 'opacity-100 translate-y-0' : 'opacity-0 translate-y-3'
          }`}
        >
          <DiveshLogo size="lg" showText={true} />
        </div>

        <div className="mt-6 h-14 flex flex-col items-center justify-center space-y-1.5">
          <p
            className={`font-mono text-xs sm:text-sm tracking-[0.26em] text-cyan-300 transition-opacity duration-400 ${
              stage >= 4 ? 'opacity-100' : 'opacity-0'
            }`}
          >
            SYSTEM INITIALIZED
          </p>
          <p
            className={`font-mono text-xs tracking-[0.22em] text-slate-300 transition-opacity duration-400 ${
              stage >= 5 ? 'opacity-100' : 'opacity-0'
            }`}
          >
            CREATED BY DIVESH
          </p>
        </div>

        <p
          className={`mt-3 text-xs text-slate-400 tracking-wide transition-opacity duration-500 ${
            stage >= 5 ? 'opacity-100' : 'opacity-0'
          }`}
        >
          Your Intelligence. Your Assistant. Your Future.
        </p>
      </div>
    </div>
  );
}
