import React, { useEffect, useRef } from "react";

const PALETTE = [
  [209, 77, 114], // Rose Quartz #D14D72
  [236, 112, 155], // Petal Pink #EC709B
  [147, 104, 214], // Butterfly Orchid #9368D6
  [74, 143, 231], // Morpho Blue #4A8FE7
];

function buildManifold(count = 390) {
  const particles = [];
  const manifoldCount = Math.floor(count * 0.82);

  // Sample parametric butterfly manifold: r = e^cos(t) - 2cos(4t) + sin^5(t/12)
  for (let i = 0; i < manifoldCount; i++) {
    const t = (i / manifoldCount) * Math.PI * 12;
    const sinHalf = Math.sin(t / 12);
    const r =
      Math.exp(Math.cos(t)) - 2 * Math.cos(4 * t) + Math.pow(sinHalf, 5);

    const jitterAngle = i * 1.6180339887 * Math.PI * 2;
    const jitterR = ((i % 7) - 3) * 0.032;

    const rawX = Math.sin(t) * r + Math.cos(jitterAngle) * jitterR;
    const rawY = -Math.cos(t) * r + Math.sin(jitterAngle) * jitterR;

    const nx = rawX / 3.85;
    const ny = rawY / 3.85 - 0.04;
    const nz = -Math.abs(nx) * 0.36 + (((i % 11) - 5) / 5) * 0.11;

    const dist = Math.min(1, Math.hypot(nx, ny));
    let colorIdx = 0;
    if (dist > 0.72 && i % 3 === 0) colorIdx = 3;
    else if (dist > 0.45) colorIdx = 2;
    else if (i % 2 === 0) colorIdx = 1;

    particles.push({
      isManifold: true,
      nx,
      ny,
      nz,
      ox: 0,
      oy: 0,
      vx: 0,
      vy: 0,
      size: 1.0 + (i % 5) * 0.34,
      color: PALETTE[colorIdx],
      phase: (i * 0.37) % (Math.PI * 2),
    });
  }

  for (let i = manifoldCount; i < count; i++) {
    const angle = (i * 2.39996) % (Math.PI * 2);
    const rad = 0.35 + ((i * 17) % 100) / 100;
    const nx = Math.cos(angle) * rad * 1.25;
    const ny = Math.sin(angle) * rad * 0.95;
    const nz = ((((i * 31) % 100) / 100) - 0.5) * 0.9;
    particles.push({
      isManifold: false,
      nx,
      ny,
      nz,
      ox: 0,
      oy: 0,
      vx: 0,
      vy: 0,
      size: 0.75 + (i % 4) * 0.3,
      color: PALETTE[i % PALETTE.length],
      phase: (i * 0.53) % (Math.PI * 2),
    });
  }

  // Precompute nearest-neighbor synaptic filaments once per manifold
  const edges = [];
  const distCutoff = count < 220 ? 0.048 : 0.022;
  for (let i = 0; i < manifoldCount; i++) {
    const a = particles[i];
    let links = 0;
    for (let j = i + 1; j < manifoldCount; j++) {
      const b = particles[j];
      const dx = a.nx - b.nx;
      const dy = a.ny - b.ny;
      const dz = a.nz - b.nz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < distCutoff && d2 > 0.0012) {
        edges.push([i, j]);
        links += 1;
        if (links >= 2) break;
      }
    }
  }

  const photonCount = count < 220 ? 8 : 16;
  const photons = Array.from({ length: photonCount }, (_, idx) => ({
    edgeIdx: edges.length ? (idx * 13) % edges.length : 0,
    progress: (idx * 0.08) % 1,
    speed: 0.35 + (idx % 4) * 0.14,
  }));

  return { particles, edges, photons };
}

export default function ChrysalisCanvas({ className = "" }) {
  const canvasRef = useRef(null);
  const containerRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return undefined;

    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) return undefined;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

    let isMobileMode = typeof window !== "undefined" && window.innerWidth < 768;
    let manifold = buildManifold(isMobileMode ? 172 : 390);
    let projected = new Array(manifold.particles.length);

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = 0;
    let isVisible = true;
    let lastTs = performance.now();
    let elapsed = 0;

    const pointer = {
      x: -9999,
      y: -9999,
      normX: 0,
      normY: 0,
      targetNormX: 0,
      targetNormY: 0,
      active: false,
    };

    const resize = () => {
      const rect = container.getBoundingClientRect();
      width = Math.max(1, rect.width);
      height = Math.max(1, rect.height);
      const nextMobile = width < 768;
      if (nextMobile !== isMobileMode) {
        isMobileMode = nextMobile;
        manifold = buildManifold(isMobileMode ? 172 : 390);
        projected = new Array(manifold.particles.length);
      }

      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(() => {
      resize();
      if (prefersReduced) drawFrame(0.016);
    });
    ro.observe(container);

    const io = new IntersectionObserver(
      (entries) => {
        isVisible = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.02 },
    );
    io.observe(container);

    const updateInteraction = (clientX, clientY) => {
      const rect = container.getBoundingClientRect();
      pointer.x = clientX - rect.left;
      pointer.y = clientY - rect.top;
      pointer.targetNormX = ((clientX - rect.left) / Math.max(1, rect.width) - 0.5) * 2;
      pointer.targetNormY = ((clientY - rect.top) / Math.max(1, rect.height) - 0.5) * 2;
      pointer.active =
        pointer.x >= 0 && pointer.x <= rect.width && pointer.y >= 0 && pointer.y <= rect.height;
    };

    const onPointerMove = (e) => {
      updateInteraction(e.clientX, e.clientY);
    };

    const onTouchMove = (e) => {
      if (e.touches && e.touches[0]) {
        updateInteraction(e.touches[0].clientX, e.touches[0].clientY);
      }
    };

    const clearInteraction = () => {
      pointer.active = false;
      pointer.targetNormX = 0;
      pointer.targetNormY = 0;
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("touchstart", onTouchMove, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", clearInteraction, { passive: true });
    container.addEventListener("pointerleave", clearInteraction, { passive: true });

    const drawFrame = (dt) => {
      elapsed += dt;

      pointer.normX += (pointer.targetNormX - pointer.normX) * 0.06;
      pointer.normY += (pointer.targetNormY - pointer.normY) * 0.06;

      ctx.clearRect(0, 0, width, height);

      const { particles, edges, photons } = manifold;
      const desktop = width >= 1024;
      const mobile = width < 768;
      const cx = width * (desktop ? 0.69 : 0.5);
      const cy = height * (desktop ? 0.47 : 0.44);
      const scale = Math.min(width * (desktop ? 0.41 : 0.54), height * (mobile ? 0.36 : 0.5));
      // Delicate pigment scale on mobile so centered typography remains razor legible
      const globalOpacityScale = mobile ? 0.58 : 1;

      const rotY = Math.sin(elapsed * 0.28) * 0.34 + pointer.normX * 0.26;
      const rotX = -0.14 + Math.cos(elapsed * 0.22) * 0.08 + pointer.normY * 0.16;
      const rotZ = Math.sin(elapsed * 0.19) * 0.07;

      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);
      const cosZ = Math.cos(rotZ);
      const sinZ = Math.sin(rotZ);

      const bloomGrad = ctx.createRadialGradient(cx, cy, 10, cx, cy, scale * 1.15);
      bloomGrad.addColorStop(0, `rgba(251, 207, 232, ${(0.22 * globalOpacityScale).toFixed(3)})`);
      bloomGrad.addColorStop(0.44, `rgba(233, 213, 255, ${(0.14 * globalOpacityScale).toFixed(3)})`);
      bloomGrad.addColorStop(0.76, `rgba(255, 228, 230, ${(0.1 * globalOpacityScale).toFixed(3)})`);
      bloomGrad.addColorStop(1, "rgba(253, 247, 248, 0)");
      ctx.fillStyle = bloomGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, scale * 1.15, 0, Math.PI * 2);
      ctx.fill();

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];

        const wingFlex = p.isManifold
          ? Math.sin(elapsed * 1.25 - Math.abs(p.nx) * 1.8) * Math.abs(p.nx) * 0.22
          : Math.sin(elapsed * 0.65 + p.phase) * 0.06;

        const driftY = p.isManifold ? 0 : Math.cos(elapsed * 0.45 + p.phase) * 0.05;
        const x0 = p.nx;
        const y0 = p.ny + driftY;
        const z0 = p.nz + wingFlex;

        const xz = x0 * cosZ - y0 * sinZ;
        const yz = x0 * sinZ + y0 * cosZ;
        const xy = xz * cosY - z0 * sinY;
        const zy = xz * sinY + z0 * cosY;
        const yx = yz * cosX - zy * sinX;
        const zx = yz * sinX + zy * cosX;

        const depth = 2.65 / (2.65 - zx * 0.85);
        const baseScreenX = cx + xy * scale * depth;
        const baseScreenY = cy + yx * scale * depth;

        if (!prefersReduced) {
          if (pointer.active) {
            const dx = pointer.x - (baseScreenX + p.ox);
            const dy = pointer.y - (baseScreenY + p.oy);
            const distSq = dx * dx + dy * dy;
            const radius = mobile ? 120 : 155;
            if (distSq < radius * radius && distSq > 4) {
              const dist = Math.sqrt(distSq);
              const force = (1 - dist / radius) * 0.82;
              p.vx += ((dx / dist) * 0.65 - (dy / dist) * 0.95) * force;
              p.vy += ((dy / dist) * 0.65 + (dx / dist) * 0.95) * force;
            }
          }
          p.vx = (p.vx - p.ox * 0.055) * 0.84;
          p.vy = (p.vy - p.oy * 0.055) * 0.84;
          p.ox += p.vx;
          p.oy += p.vy;
        }

        projected[i] = {
          sx: baseScreenX + p.ox,
          sy: baseScreenY + p.oy,
          depth,
          zNorm: Math.max(0, Math.min(1, (zx + 0.8) / 1.6)),
        };
      }

      ctx.lineWidth = 0.8;
      ctx.beginPath();
      for (let e = 0; e < edges.length; e++) {
        const [ia, ib] = edges[e];
        const a = projected[ia];
        const b = projected[ib];
        const dx = a.sx - b.sx;
        const dy = a.sy - b.sy;
        if (dx * dx + dy * dy < 3600) {
          ctx.moveTo(a.sx, a.sy);
          ctx.lineTo(b.sx, b.sy);
        }
      }
      ctx.strokeStyle = `rgba(200, 75, 112, ${(0.18 * globalOpacityScale).toFixed(3)})`;
      ctx.stroke();

      if (!prefersReduced && edges.length > 0) {
        for (let k = 0; k < photons.length; k++) {
          const ph = photons[k];
          ph.progress += dt * ph.speed;
          if (ph.progress >= 1) {
            ph.progress = 0;
            ph.edgeIdx = (ph.edgeIdx + 17) % edges.length;
          }
          const [ia, ib] = edges[ph.edgeIdx];
          const a = projected[ia];
          const b = projected[ib];
          const px = a.sx + (b.sx - a.sx) * ph.progress;
          const py = a.sy + (b.sy - a.sy) * ph.progress;

          const glowAlpha = Math.sin(ph.progress * Math.PI) * 0.85 * globalOpacityScale;
          ctx.fillStyle = `rgba(200, 75, 112, ${(glowAlpha * 0.34).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, 3.6, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = `rgba(255, 250, 251, ${glowAlpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, 1.7, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const pr = projected[i];
        const pulse = prefersReduced
          ? 0.88
          : 0.72 + 0.28 * Math.sin(elapsed * 2.1 + p.phase);

        const depthMix = pr.zNorm;
        const r = Math.round(p.color[0] * (0.8 + 0.2 * depthMix));
        const g = Math.round(p.color[1] * (0.78 + 0.22 * depthMix));
        const b = Math.round(Math.min(255, p.color[2] + (1 - depthMix) * 14));

        const alpha =
          (p.isManifold ? 0.5 + 0.44 * pr.zNorm : 0.26 + 0.34 * pr.zNorm) *
          pulse *
          globalOpacityScale;
        const radius = p.size * pr.depth;

        if (radius > 1.35) {
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${(alpha * 0.16).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(pr.sx, pr.sy, radius * 2.6, 0, Math.PI * 2);
          ctx.fill();
        }

        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(pr.sx, pr.sy, radius, 0, Math.PI * 2);
        ctx.fill();
      }
    };

    if (prefersReduced) {
      drawFrame(0.016);
    } else {
      const tick = (now) => {
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
        lastTs = now;
        if (isVisible) {
          drawFrame(dt);
        }
        rafId = requestAnimationFrame(tick);
      };
      rafId = requestAnimationFrame(tick);
    }

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("touchstart", onTouchMove);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", clearInteraction);
      container.removeEventListener("pointerleave", clearInteraction);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className={`pointer-events-none select-none overflow-hidden ${className}`}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="block w-full h-full" />
    </div>
  );
}
