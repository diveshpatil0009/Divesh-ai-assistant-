import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff } from 'lucide-react';

interface GestureControllerProps {
  enabled: boolean;
  onWaveDetected: () => void;
  onDisable: () => void;
  onError: (message: string) => void;
}

/**
 * Lightweight optional webcam motion-wave recognizer.
 * Strictly requires explicit user enablement & browser camera permission.
 */
export function GestureController({
  enabled,
  onWaveDetected,
  onDisable,
  onError,
}: GestureControllerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const onWaveRef = useRef(onWaveDetected);
  const [status, setStatus] = useState<'idle' | 'active' | 'triggered'>('idle');

  useEffect(() => {
    onWaveRef.current = onWaveDetected;
  }, [onWaveDetected]);

  useEffect(() => {
    if (!enabled) {
      setStatus('idle');
      return;
    }

    let cancelled = false;
    let stream: MediaStream | null = null;
    let intervalId: number | null = null;

    const startCamera = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Webcam access is not available in this browser.');
        }
        stream = await navigator.mediaDevices.getUserMedia({
          video: { width: 160, height: 120, facingMode: 'user' },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        setStatus('active');

        const canvas = document.createElement('canvas');
        canvas.width = 64;
        canvas.height = 48;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;

        let prevFrame: Uint8ClampedArray | null = null;
        let lastTrigger = 0;

        intervalId = window.setInterval(() => {
          if (video.readyState < 2) return;
          ctx.drawImage(video, 0, 0, 64, 48);
          const current = ctx.getImageData(0, 0, 64, 48).data;
          if (prevFrame) {
            let changedPixels = 0;
            for (let i = 0; i < current.length; i += 4) {
              const diff =
                Math.abs(current[i] - prevFrame[i]) +
                Math.abs(current[i + 1] - prevFrame[i + 1]) +
                Math.abs(current[i + 2] - prevFrame[i + 2]);
              if (diff > 95) changedPixels++;
            }
            const motionRatio = changedPixels / (64 * 48);
            const now = Date.now();
            if (motionRatio > 0.24 && now - lastTrigger > 3200) {
              lastTrigger = now;
              setStatus('triggered');
              onWaveRef.current();
              window.setTimeout(() => {
                if (!cancelled) setStatus('active');
              }, 1200);
            }
          }
          prevFrame = new Uint8ClampedArray(current);
        }, 160);
      } catch (err) {
        if (!cancelled) {
          const msg =
            err instanceof DOMException && err.name === 'NotAllowedError'
              ? 'Camera permission denied. Gesture control has been turned off.'
              : err instanceof Error
                ? err.message
                : 'Unable to start webcam gesture recognition.';
          onError(msg);
          onDisable();
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      if (intervalId !== null) window.clearInterval(intervalId);
      if (stream) {
        stream.getTracks().forEach((t) => t.stop());
      }
    };
  }, [enabled, onDisable, onError]);

  if (!enabled) return null;

  return (
    <div className="fixed bottom-4 right-4 z-30 hud-glass rounded-xl p-2.5 flex items-center gap-3 shadow-lg">
      <div className="relative w-16 h-12 rounded-lg overflow-hidden bg-black border border-cyan-400/25">
        <video
          ref={videoRef}
          muted
          playsInline
          className="w-full h-full object-cover scale-x-[-1]"
        />
      </div>
      <div className="text-xs pr-1">
        <div className="flex items-center gap-1.5 font-medium text-cyan-200">
          <Camera className="w-3.5 h-3.5" />
          <span>{status === 'triggered' ? 'Wave detected' : 'Gesture active'}</span>
        </div>
        <p className="text-[11px] text-slate-400 mt-0.5">Wave hand to open Live Voice</p>
      </div>
      <button
        type="button"
        onClick={onDisable}
        aria-label="Disable webcam gesture control"
        className="p-1.5 rounded-md text-slate-400 hover:text-red-300 hover:bg-white/5 transition-colors cursor-pointer"
      >
        <CameraOff className="w-4 h-4" />
      </button>
    </div>
  );
}
