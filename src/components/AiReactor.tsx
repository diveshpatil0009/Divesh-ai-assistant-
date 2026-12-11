import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';
import type { AnimationIntensity, HudTheme, ReactorState } from '../types/voice';

interface AiReactorProps {
  state: ReactorState;
  size?: 'sm' | 'md' | 'lg';
  hudTheme: HudTheme;
  intensity: AnimationIntensity;
  particlesEnabled: boolean;
  soundVisualization: boolean;
  reducedMotion: boolean;
  isMuted?: boolean;
  inputAnalyserRef?: RefObject<AnalyserNode | null>;
  outputAnalyserRef?: RefObject<AnalyserNode | null>;
  onClick?: () => void;
  ariaLabel?: string;
}

interface Particle {
  angle: number;
  radiusRatio: number;
  speed: number;
  size: number;
  alpha: number;
}

const THEME_PALETTES: Record<HudTheme, { primary: string; secondary: string; core: string }> = {
  cyan: { primary: '34, 211, 238', secondary: '59, 130, 246', core: '224, 242, 254' },
  cobalt: { primary: '96, 165, 250', secondary: '37, 99, 235', core: '219, 234, 254' },
  emerald: { primary: '52, 211, 153', secondary: '16, 185, 129', core: '209, 250, 229' },
  arctic: { primary: '226, 232, 240', secondary: '148, 163, 184', core: '248, 250, 252' },
};

function readAudioEnergy(analyser: AnalyserNode | null, buf: Uint8Array<ArrayBuffer>): number {
  if (!analyser) return 0;
  analyser.getByteTimeDomainData(buf);
  let sum = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = (buf[i] - 128) / 128;
    sum += v * v;
  }
  return Math.min(1, Math.sqrt(sum / buf.length) * 3.8);
}

export function AiReactor({
  state,
  size = 'lg',
  hudTheme,
  intensity,
  particlesEnabled,
  soundVisualization,
  reducedMotion,
  isMuted = false,
  inputAnalyserRef,
  outputAnalyserRef,
  onClick,
  ariaLabel,
}: AiReactorProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const configRef = useRef({
    state,
    hudTheme,
    intensity,
    particlesEnabled,
    soundVisualization,
    reducedMotion,
    isMuted,
  });

  useEffect(() => {
    configRef.current = {
      state,
      hudTheme,
      intensity,
      particlesEnabled,
      soundVisualization,
      reducedMotion,
      isMuted,
    };
  }, [state, hudTheme, intensity, particlesEnabled, soundVisualization, reducedMotion, isMuted]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timeBuf = new Uint8Array(new ArrayBuffer(256));
    const freqBuf = new Uint8Array(new ArrayBuffer(128));

    const particles: Particle[] = Array.from({ length: 34 }, (_, i) => ({
      angle: (Math.PI * 2 * i) / 34 + Math.random() * 0.2,
      radiusRatio: 0.56 + Math.random() * 0.36,
      speed: (0.004 + Math.random() * 0.011) * (i % 2 === 0 ? 1 : -1),
      size: 1.1 + Math.random() * 1.8,
      alpha: 0.25 + Math.random() * 0.55,
    }));

    const LOGICAL_SIZE = 320;
    const BACKING_SCALE = 2;
    const CANVAS_PX = LOGICAL_SIZE * BACKING_SCALE;

    if (canvas.width !== CANVAS_PX) canvas.width = CANVAS_PX;
    if (canvas.height !== CANVAS_PX) canvas.height = CANVAS_PX;

    let rafId = 0;
    let rotA = 0;
    let rotB = 0;
    let rotC = 0;
    let breath = 0;
    let smoothLevel = 0.08;

    const draw = () => {
      if (canvas.width !== CANVAS_PX) canvas.width = CANVAS_PX;
      if (canvas.height !== CANVAS_PX) canvas.height = CANVAS_PX;
      ctx.setTransform(BACKING_SCALE, 0, 0, BACKING_SCALE, 0, 0);

      const w = LOGICAL_SIZE;
      const h = LOGICAL_SIZE;
      const cx = LOGICAL_SIZE / 2;
      const cy = LOGICAL_SIZE / 2;
      const maxR = 128;

      const cfg = configRef.current;
      const motionOff = cfg.reducedMotion || prefersReduced;
      const speedScale =
        cfg.intensity === 'low' ? 0.55 : cfg.intensity === 'high' ? 1.45 : 1.0;

      const palette =
        cfg.state === 'error'
          ? { primary: '248, 113, 113', secondary: '245, 158, 11', core: '254, 226, 226' }
          : THEME_PALETTES[cfg.hudTheme];

      const activeAnalyser =
        cfg.soundVisualization && cfg.state === 'speaking'
          ? outputAnalyserRef?.current ?? null
          : cfg.soundVisualization && cfg.state === 'listening' && !cfg.isMuted
            ? inputAnalyserRef?.current ?? null
            : null;

      let liveEnergy = readAudioEnergy(activeAnalyser, timeBuf);
      if (activeAnalyser) {
        activeAnalyser.getByteFrequencyData(freqBuf);
      } else if (cfg.state === 'speaking') {
        // Gentle harmonic ripple when TTS Audio element is speaking without WebAudio analyser
        liveEnergy = 0.28 + Math.abs(Math.sin(breath * 4.2)) * 0.34;
      } else if (cfg.state === 'thinking' || cfg.state === 'processing' || cfg.state === 'connecting') {
        liveEnergy = 0.22 + Math.abs(Math.sin(breath * 3.0)) * 0.18;
      } else if (cfg.state === 'listening' && !cfg.isMuted) {
        liveEnergy = Math.max(liveEnergy, 0.14);
      }

      const targetLevel = cfg.state === 'idle' ? 0.06 : Math.max(0.08, liveEnergy);
      smoothLevel += (targetLevel - smoothLevel) * 0.15;

      if (!motionOff) {
        const stateSpeed =
          cfg.state === 'thinking' || cfg.state === 'processing'
            ? 2.4
            : cfg.state === 'speaking'
              ? 1.7 + smoothLevel * 1.4
              : cfg.state === 'listening'
                ? 1.2 + smoothLevel * 1.1
                : cfg.state === 'connecting'
                  ? 1.9
                  : 0.45;
        rotA += 0.0065 * stateSpeed * speedScale;
        rotB -= 0.009 * stateSpeed * speedScale;
        rotC += 0.013 * stateSpeed * speedScale;
        breath += 0.03 * speedScale;
      }

      ctx.clearRect(0, 0, w, h);

      // Outer atmospheric radial glow
      const haloRadius = maxR * (1.02 + smoothLevel * 0.14);
      const haloGrad = ctx.createRadialGradient(cx, cy, maxR * 0.15, cx, cy, haloRadius);
      haloGrad.addColorStop(0, `rgba(${palette.primary}, ${0.22 + smoothLevel * 0.2})`);
      haloGrad.addColorStop(0.55, `rgba(${palette.secondary}, ${0.09 + smoothLevel * 0.08})`);
      haloGrad.addColorStop(1, 'rgba(3, 6, 12, 0)');
      ctx.fillStyle = haloGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, haloRadius, 0, Math.PI * 2);
      ctx.fill();

      // Ring 1: Outer calibrated holographic degree scale
      const rOuter = maxR * 0.94;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rotA * 0.45);
      ctx.strokeStyle = `rgba(${palette.primary}, 0.22)`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, rOuter, 0, Math.PI * 2);
      ctx.stroke();

      const ticks = 48;
      for (let i = 0; i < ticks; i++) {
        const a = (Math.PI * 2 * i) / ticks;
        const isMajor = i % 6 === 0;
        const inner = rOuter - (isMajor ? 7 : 3);
        ctx.strokeStyle = `rgba(${palette.primary}, ${isMajor ? 0.55 : 0.22})`;
        ctx.lineWidth = isMajor ? 1.4 : 0.9;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * inner, Math.sin(a) * inner);
        ctx.lineTo(Math.cos(a) * rOuter, Math.sin(a) * rOuter);
        ctx.stroke();
      }
      ctx.restore();

      // Ring 2: Counter-rotating segmented arc ring
      const rMid = maxR * 0.77;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rotB);
      const arcSegments = 4;
      for (let i = 0; i < arcSegments; i++) {
        const start = (Math.PI * 2 * i) / arcSegments + 0.14;
        const end = start + Math.PI / 2 - 0.36;
        ctx.strokeStyle = `rgba(${palette.primary}, ${0.42 + smoothLevel * 0.32})`;
        ctx.lineWidth = 2.2;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(0, 0, rMid, start, end);
        ctx.stroke();
      }
      ctx.restore();

      // Ring 3: Scanner sweep sector during THINKING / PROCESSING / CONNECTING
      if (
        cfg.state === 'thinking' ||
        cfg.state === 'processing' ||
        cfg.state === 'connecting'
      ) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(rotC * 1.4);
        const sweepGrad = ctx.createRadialGradient(0, 0, maxR * 0.2, 0, 0, rMid);
        sweepGrad.addColorStop(0, `rgba(${palette.primary}, 0.02)`);
        sweepGrad.addColorStop(1, `rgba(${palette.primary}, 0.24)`);
        ctx.fillStyle = sweepGrad;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, rMid, 0, Math.PI * 0.42);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Ring 4: Real-time radial sound-wave visualizer ring
      const rWaveBase = maxR * 0.58;
      if (cfg.soundVisualization) {
        ctx.save();
        ctx.translate(cx, cy);
        const bars = 64;
        for (let i = 0; i < bars; i++) {
          const angle = (Math.PI * 2 * i) / bars + rotA * 0.2;
          let mag = 0;
          if (activeAnalyser) {
            const bin = Math.min(freqBuf.length - 1, Math.floor((i % 32) * 1.4) + 2);
            mag = (freqBuf[bin] / 255) * maxR * 0.2;
          } else if (cfg.state === 'speaking' || cfg.state === 'listening') {
            mag =
              (0.35 + 0.65 * Math.abs(Math.sin(i * 0.55 + breath * 3.8))) *
              smoothLevel *
              maxR *
              0.22;
          } else if (cfg.state === 'thinking' || cfg.state === 'processing') {
            mag = (0.3 + 0.7 * Math.abs(Math.sin(i * 0.35 - breath * 3))) * maxR * 0.08;
          } else {
            mag = (0.4 + 0.6 * Math.sin(i * 0.4 + breath)) * maxR * 0.03;
          }

          const inner = rWaveBase - mag * 0.35;
          const outer = rWaveBase + mag;
          ctx.strokeStyle = `rgba(${palette.primary}, ${0.35 + Math.min(0.6, mag / (maxR * 0.16))})`;
          ctx.lineWidth = 1.6;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(Math.cos(angle) * inner, Math.sin(angle) * inner);
          ctx.lineTo(Math.cos(angle) * outer, Math.sin(angle) * outer);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Orbiting luminous particles
      if (cfg.particlesEnabled) {
        const count = cfg.intensity === 'low' ? 14 : cfg.intensity === 'high' ? 34 : 24;
        for (let i = 0; i < count; i++) {
          const p = particles[i];
          if (!motionOff) {
            const boost =
              cfg.state === 'speaking' || cfg.state === 'processing'
                ? 2.2
                : cfg.state === 'thinking'
                  ? 1.8
                  : 1;
            p.angle += p.speed * boost * speedScale;
          }
          const pr = maxR * p.radiusRatio + Math.sin(breath + i) * 3;
          const px = cx + Math.cos(p.angle) * pr;
          const py = cy + Math.sin(p.angle) * pr;
          ctx.fillStyle = `rgba(${palette.core}, ${p.alpha * (0.55 + smoothLevel * 0.45)})`;
          ctx.beginPath();
          ctx.arc(px, py, p.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Inner precision core ring
      const pulseScale = 1 + Math.sin(breath * 1.6) * 0.035 + smoothLevel * 0.12;
      const rCore = maxR * 0.36 * pulseScale;

      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rotC);
      ctx.strokeStyle = `rgba(${palette.secondary}, 0.72)`;
      ctx.lineWidth = 2;
      ctx.setLineDash([12, 8]);
      ctx.beginPath();
      ctx.arc(0, 0, rCore * 1.18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Glowing reactor nucleus
      const coreGrad = ctx.createRadialGradient(cx, cy, 1, cx, cy, rCore);
      coreGrad.addColorStop(0, `rgba(${palette.core}, 0.96)`);
      coreGrad.addColorStop(0.45, `rgba(${palette.primary}, 0.65)`);
      coreGrad.addColorStop(0.85, `rgba(${palette.secondary}, 0.25)`);
      coreGrad.addColorStop(1, 'rgba(3, 6, 12, 0)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, rCore, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = `rgba(${palette.core}, 0.75)`;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, rCore * 0.56, 0, Math.PI * 2);
      ctx.stroke();

      if (!motionOff) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    draw();

    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [inputAnalyserRef, outputAnalyserRef]);

  const dimClass =
    size === 'sm'
      ? 'w-20 h-20'
      : size === 'md'
        ? 'w-48 h-48 sm:w-56 sm:h-56'
        : 'w-60 h-60 sm:w-72 sm:h-72';

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        aria-label={ariaLabel || 'Activate DIVESH AI voice core'}
        className={`relative aspect-square shrink-0 ${dimClass} rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 transition-transform duration-200 hover:scale-[1.03] active:scale-[0.98] cursor-pointer select-none`}
      >
        <canvas ref={canvasRef} width={640} height={640} className="w-full h-full block" />
      </button>
    );
  }

  return (
    <div className={`relative aspect-square shrink-0 ${dimClass} select-none`} aria-hidden="true">
      <canvas ref={canvasRef} width={640} height={640} className="w-full h-full block" />
    </div>
  );
}
