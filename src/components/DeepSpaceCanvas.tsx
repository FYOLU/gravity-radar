import { useEffect, useRef, useState } from 'react';

interface Star {
  x: number;
  y: number;
  r: number;
  alpha: number;
  phase: number;
  speed: number;
  layer: number;
  warm: boolean;
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [setReduced]);
  return reduced;
}

/**
 * DPR-aware deep-space field: obsidian vignette, restrained dust stars and a
 * gentle pointer parallax. Everything above it is crisp SVG or floating DOM.
 */
export function DeepSpaceCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: false }) as CanvasRenderingContext2D;
    if (!ctx) return;

    // Measure the canvas itself: in the DSH sidebar panel the app is a column
    // of the window, not the whole viewport.
    let width = canvas.clientWidth || window.innerWidth;
    let height = canvas.clientHeight || window.innerHeight;
    let originX = 0;
    let originY = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2.4);
    const random = mulberry32(0x47_52_41_56);
    const stars: Star[] = [];
    const starCount = Math.min(230, Math.max(130, Math.round((width * height) / 9500)));
    for (let i = 0; i < starCount; i += 1) {
      const layer = random();
      stars.push({
        x: random(),
        y: random(),
        r: 0.28 + Math.pow(random(), 3.2) * 1.25,
        alpha: 0.16 + Math.pow(random(), 2.3) * 0.52,
        phase: random() * Math.PI * 2,
        speed: 0.00016 + random() * 0.00055,
        layer: layer < 0.56 ? 0.4 : layer < 0.88 ? 0.85 : 1.4,
        warm: random() > 0.82,
      });
    }
    const dust = Array.from({ length: 54 }, () => ({
      x: random(),
      y: random(),
      r: 0.25 + random() * 0.45,
      alpha: 0.04 + random() * 0.09,
    }));

    const pointer = { x: 0, y: 0 };
    const pointerTarget = { x: 0, y: 0 };
    let raf = 0;
    let last = performance.now();
    let visible = true;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.round(rect.width || window.innerWidth));
      height = Math.max(1, Math.round(rect.height || window.innerHeight));
      originX = rect.left;
      originY = rect.top;
      dpr = Math.min(window.devicePixelRatio || 1, 2.4);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    };

    const onPointerMove = (event: PointerEvent) => {
      pointerTarget.x = ((event.clientX - originX) / Math.max(1, width) - 0.5) * 2;
      pointerTarget.y = ((event.clientY - originY) / Math.max(1, height) - 0.5) * 2;
    };
    const onVisibility = () => { visible = !document.hidden; };
    const onResize = () => { resize(); if (reduced) draw(performance.now()); };

    function draw(now: number) {
      const dt = Math.min(64, now - last);
      last = now;
      pointer.x += (pointerTarget.x - pointer.x) * Math.min(1, dt * 0.024);
      pointer.y += (pointerTarget.y - pointer.y) * Math.min(1, dt * 0.024);
      const px = reduced ? 0 : pointer.x;
      const py = reduced ? 0 : pointer.y;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const cx = width * 0.5;
      const cy = height * 0.46;
      const deep = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(width, height) * 0.78);
      deep.addColorStop(0, '#0C111B');
      deep.addColorStop(0.38, '#090D15');
      deep.addColorStop(0.72, '#05080D');
      deep.addColorStop(1, '#04060A');
      ctx.fillStyle = deep;
      ctx.fillRect(0, 0, width, height);

      // Restrained atmospheric light: a cool observatory haze and a faint warm counterweight.
      const haze = ctx.createRadialGradient(width * 0.22, height * 0.18, 0, width * 0.22, height * 0.18, Math.max(width, height) * 0.48);
      haze.addColorStop(0, 'rgba(87, 122, 164, 0.085)');
      haze.addColorStop(0.48, 'rgba(55, 83, 117, 0.03)');
      haze.addColorStop(1, 'rgba(4, 6, 10, 0)');
      ctx.fillStyle = haze;
      ctx.fillRect(0, 0, width, height);
      const warm = ctx.createRadialGradient(width * 0.82, height * 0.88, 0, width * 0.82, height * 0.88, Math.max(width, height) * 0.42);
      warm.addColorStop(0, 'rgba(122, 91, 67, 0.045)');
      warm.addColorStop(1, 'rgba(4, 6, 10, 0)');
      ctx.fillStyle = warm;
      ctx.fillRect(0, 0, width, height);

      // Fine, sparse dust.
      for (const mote of dust) {
        const dx = -px * 2.2;
        const dy = -py * 1.6;
        ctx.beginPath();
        ctx.fillStyle = `rgba(198, 210, 228, ${mote.alpha})`;
        ctx.arc(mote.x * width + dx, mote.y * height + dy, mote.r, 0, Math.PI * 2);
        ctx.fill();
      }

      for (const star of stars) {
        const driftX = -px * star.layer * 6.5;
        const driftY = -py * star.layer * 4.8;
        const sx = star.x * width + driftX;
        const sy = star.y * height + driftY;
        const twinkle = reduced ? 1 : 0.72 + 0.28 * Math.sin(now * star.speed + star.phase);
        const alpha = star.alpha * twinkle;
        const tone = star.warm ? '222, 199, 168' : '210, 222, 238';
        if (star.r > 0.82) {
          const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, star.r * 6);
          glow.addColorStop(0, `rgba(${tone}, ${alpha * 0.5})`);
          glow.addColorStop(1, `rgba(${tone}, 0)`);
          ctx.fillStyle = glow;
          ctx.beginPath();
          ctx.arc(sx, sy, star.r * 6, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.beginPath();
        ctx.fillStyle = `rgba(${tone}, ${alpha})`;
        ctx.arc(sx, sy, star.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // A hairline horizon glow to seat the observatory without visible borders.
      const bottom = ctx.createLinearGradient(0, height * 0.78, 0, height);
      bottom.addColorStop(0, 'rgba(3, 5, 9, 0)');
      bottom.addColorStop(1, 'rgba(3, 5, 9, 0.46)');
      ctx.fillStyle = bottom;
      ctx.fillRect(0, height * 0.78, width, height * 0.22);
    }

    const loop = (now: number) => {
      if (visible) draw(now);
      raf = requestAnimationFrame(loop);
    };

    resize();
    last = performance.now();
    draw(last);
    if (!reduced) raf = requestAnimationFrame(loop);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => { resize(); if (reduced) draw(performance.now()); }) : null;
    observer?.observe(canvas);
    window.addEventListener('resize', onResize);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [reduced]);

  return <canvas ref={canvasRef} className="deep-space" aria-hidden="true" />;
}
