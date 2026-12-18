'use client';

import jsQR from 'jsqr';
import { Camera, CameraOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui';

/**
 * Camera view with QR decoding (getUserMedia and jsQR). Starts on a tap so the permission prompt has a reason, stops
 * when hidden or unmounted. `onResult` gets the decoded text; the same code is not repeated within `cooldownMs`.
 */
export function QrScanner({ onResult, cooldownMs = 2500, autoStart = false }: { onResult: (text: string) => void; cooldownMs?: number; autoStart?: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const raf = useRef(0);
  const last = useRef({ text: '', at: 0 });
  const cb = useRef(onResult);
  cb.current = onResult;
  const [state, setState] = useState<'idle' | 'starting' | 'on' | 'denied' | 'unsupported'>('idle');

  const stop = () => {
    cancelAnimationFrame(raf.current);
    stream.current?.getTracks().forEach((t) => t.stop());
    stream.current = null;
    setState((s) => (s === 'on' || s === 'starting' ? 'idle' : s));
  };

  const tick = () => {
    const v = video.current;
    const c = canvas.current;
    if (v && c && v.readyState >= 2 && v.videoWidth > 0) {
      const w = Math.min(640, v.videoWidth);
      const h = Math.round((v.videoHeight / v.videoWidth) * w);
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        ctx.drawImage(v, 0, 0, w, h);
        const hit = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
        if (hit?.data) {
          const now = Date.now();
          if (hit.data !== last.current.text || now - last.current.at > cooldownMs) {
            last.current = { text: hit.data, at: now };
            cb.current(hit.data);
          }
        }
      }
    }
    raf.current = requestAnimationFrame(tick);
  };

  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia) return setState('unsupported');
    setState('starting');
    try {
      const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      stream.current = s;
      if (video.current) {
        video.current.srcObject = s;
        await video.current.play().catch(() => undefined);
      }
      setState('on');
      raf.current = requestAnimationFrame(tick);
    } catch {
      setState('denied');
    }
  };

  useEffect(() => {
    if (autoStart) void start();
    return stop;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="overflow-hidden rounded-card border border-border bg-black">
      <div className="relative aspect-[4/3] w-full sm:aspect-video">
        <video ref={video} className="size-full object-cover" playsInline muted aria-label="Camera view" />
        <canvas ref={canvas} className="hidden" />
        {state === 'on' && <div className="pointer-events-none absolute inset-[18%] rounded-xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.35)]" aria-hidden />}
        {state !== 'on' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-surface-2 p-4 text-center text-fg">
            {state === 'denied' || state === 'unsupported' ? <CameraOff className="size-8 text-fg-subtle" aria-hidden /> : <Camera className="size-8 text-fg-subtle" aria-hidden />}
            <p className="max-w-[32ch] text-[13px] text-fg-muted">
              {state === 'denied'
                ? 'The camera is blocked. Allow it in your browser settings, or type the tag below.'
                : state === 'unsupported'
                  ? 'This browser cannot open the camera here (it needs https). Type the tag below.'
                  : 'Point the camera at the QR label on the asset.'}
            </p>
            {state !== 'unsupported' && (
              <Button variant="primary" size="lg" loading={state === 'starting'} onClick={() => void start()}>
                {state === 'denied' ? 'Try again' : 'Start camera'}
              </Button>
            )}
          </div>
        )}
      </div>
      {state === 'on' && (
        <div className="flex justify-end bg-surface p-2">
          <Button size="sm" onClick={stop}>
            Stop camera
          </Button>
        </div>
      )}
    </div>
  );
}
