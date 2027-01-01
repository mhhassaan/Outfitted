/** Contour lines, soft glow and fine grain behind the public pages. Decoration only. Lines use `currentColor`, so they follow the theme. */
function ring(cx: number, cy: number, k: number, r0: number, step: number, phase: number): string {
  const R = r0 + k * step;
  const pts: string[] = [];
  for (let i = 0; i <= 120; i++) {
    const t = (2 * Math.PI * i) / 120;
    const m = 1 + 0.13 * Math.sin(2 * t + phase + k * 0.22) + 0.08 * Math.sin(3 * t + phase * 1.7 - k * 0.15) + 0.05 * Math.sin(5 * t + phase * 0.6 + k * 0.1);
    pts.push(`${(cx + R * m * 1.25 * Math.cos(t)).toFixed(1)} ${(cy + R * m * Math.sin(t)).toFixed(1)}`);
  }
  return `M${pts.join('L')}Z`;
}
const field = (cx: number, cy: number, n: number, r0: number, step: number, phase: number) => Array.from({ length: n }, (_, k) => ring(cx, cy, k, r0, step, phase)).join('');
const D = [field(1110, 120, 16, 30, 34, 0.4), field(120, 700, 14, 26, 32, 2.1), field(700, 820, 9, 40, 40, 4.2)].join('');

export function AuthBackdrop() {
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-bg">
      <svg className="size-full" viewBox="0 0 1280 800" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="ab-g1" cx="1110" cy="100" r="520" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="var(--accent)" stopOpacity="0.16" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="ab-g2" cx="90" cy="740" r="460" gradientUnits="userSpaceOnUse">
            <stop offset="0" stopColor="var(--accent)" stopOpacity="0.12" />
            <stop offset="1" stopColor="var(--accent)" stopOpacity="0" />
          </radialGradient>
          <filter id="ab-noise" x="0" y="0" width="100%" height="100%">
            <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch" />
            <feColorMatrix type="matrix" values="0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 0 0.5 0 0 0 1.2 -0.2" />
          </filter>
        </defs>
        <rect width="1280" height="800" fill="url(#ab-g1)" />
        <rect width="1280" height="800" fill="url(#ab-g2)" />
        <path d={D} fill="none" stroke="currentColor" strokeWidth="1" className="text-fg opacity-[0.07]" />
        <rect width="1280" height="800" filter="url(#ab-noise)" opacity="0.04" />
      </svg>
    </div>
  );
}
