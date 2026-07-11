import { useEffect, useRef } from 'react';

export const CATEGORY_COLOR = {
  REJECTION: '#ef4444',
  REPLY: '#22c55e',
  NOT_JOB_RELATED: '#64748b',
  UNKNOWN: '#f59e0b',
};

const CATEGORY_ORDER = ['REJECTION', 'REPLY', 'NOT_JOB_RELATED', 'UNKNOWN'];
const RADIUS = 170;
const TURNS = 8;

// Lays nodes out along a spiral that winds from the top of a sphere to the
// bottom (a "helix sphere") rather than scattering them. Nodes are grouped
// by category first so each classification forms a contiguous band along
// the spiral — that's what makes the hover-highlight read as a coherent arc
// instead of scattered dots.
function helixSpherePositions(emails) {
  const grouped = [...emails].sort(
    (a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category)
  );
  const n = grouped.length;
  return grouped.map((e, i) => {
    const t = n <= 1 ? 0 : i / (n - 1);
    const y = 1 - 2 * t;
    const ringR = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = t * TURNS * Math.PI * 2;
    return {
      ...e,
      x: Math.cos(phi) * ringR * RADIUS,
      y: y * RADIUS,
      z: Math.sin(phi) * ringR * RADIUS,
      size: 3.4 + Math.random() * 1.6,
    };
  });
}

export default function EmailGraph({ emails, selectedId, onSelect }) {
  const containerRef = useRef();
  const canvasRef = useRef();
  const tooltipRef = useRef();

  // Mutable interaction/render state lives in a ref so pointer moves and the
  // animation loop don't trigger React re-renders — this needs to stay smooth
  // at 60fps with real-time drag/zoom.
  const state = useRef({
    nodes: [],
    rotY: 0.4,
    rotX: -0.18,
    velY: 0.00028,
    velX: 0,
    dragging: false,
    moved: 0,
    lastX: 0,
    lastY: 0,
    distance: 560,
    targetDistance: 560,
    hoveredId: null,
    lastProjected: [],
    startTime: null,
    lastElapsed: 0,
    seenIds: new Set(),
  }).current;

  // Recomputes the helix layout whenever the (filtered) email set changes —
  // but only nodes that have never been seen before get a spawn-in
  // animation. A background sync that returns the same emails (or adds a
  // couple of new ones) shouldn't replay the whole cloud's entrance; only
  // the genuinely new nodes should animate in, timed from "now" rather than
  // the original mount so they still grow in properly instead of snapping.
  useEffect(() => {
    const positioned = helixSpherePositions(emails);
    let freshIndex = 0;
    state.nodes = positioned.map((n) => {
      const isNew = !state.seenIds.has(n.id);
      if (isNew) state.seenIds.add(n.id);
      return {
        ...n,
        spawnDelay: isNew ? state.lastElapsed + freshIndex++ * 12 : -1,
      };
    });
  }, [emails]);

  // selectedId changes on every click; the render loop below is set up once
  // on mount, so it reads this ref (always current) rather than closing
  // over the prop value directly.
  useEffect(() => {
    state.selectedId = selectedId;
  }, [selectedId]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const tooltip = tooltipRef.current;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let W = 0;
    let H = 0;
    const DPR = Math.min(window.devicePixelRatio || 1, 2);

    function resize() {
      const rect = container.getBoundingClientRect();
      W = rect.width;
      H = rect.height;
      canvas.width = W * DPR;
      canvas.height = H * DPR;
      canvas.style.width = `${W}px`;
      canvas.style.height = `${H}px`;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    }
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(container);
    resize();

    function project(p) {
      const cosY = Math.cos(state.rotY);
      const sinY = Math.sin(state.rotY);
      const x1 = p.x * cosY - p.z * sinY;
      const z1 = p.x * sinY + p.z * cosY;
      const cosX = Math.cos(state.rotX);
      const sinX = Math.sin(state.rotX);
      const y1 = p.y * cosX - z1 * sinX;
      const z2 = p.y * sinX + z1 * cosX;
      const persp = state.distance / (state.distance + z2);
      return { sx: x1 * persp, sy: y1 * persp, scale: persp, z: z2 };
    }

    function nodeAt(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const mx = clientX - rect.left - W / 2;
      const my = clientY - rect.top - H / 2;
      let best = null;
      let bestDist = 999;
      for (const p of state.lastProjected) {
        if (p.alpha < 0.3) continue;
        const d = Math.hypot(mx - p.x, my - p.y);
        const hitR = Math.max(10, p.r + 6);
        if (d < hitR && d < bestDist) {
          bestDist = d;
          best = p.e;
        }
      }
      return best;
    }

    function handlePointerDown(ev) {
      state.dragging = true;
      state.moved = 0;
      state.lastX = ev.clientX;
      state.lastY = ev.clientY;
      canvas.classList.add('dragging');
      canvas.setPointerCapture(ev.pointerId);
    }
    function handlePointerMove(ev) {
      if (!state.dragging) {
        const hit = nodeAt(ev.clientX, ev.clientY);
        state.hoveredId = hit ? hit.id : null;
        canvas.style.cursor = hit ? 'pointer' : 'grab';
        const rect = container.getBoundingClientRect();
        if (hit) {
          tooltip.querySelector('.subj').textContent = hit.subject;
          tooltip.querySelector('.from').textContent = hit.from;
          tooltip.style.left = `${ev.clientX - rect.left}px`;
          tooltip.style.top = `${ev.clientY - rect.top}px`;
          tooltip.classList.add('show');
        } else {
          tooltip.classList.remove('show');
        }
        return;
      }
      const dx = ev.clientX - state.lastX;
      const dy = ev.clientY - state.lastY;
      state.moved += Math.abs(dx) + Math.abs(dy);
      state.velY = dx * 0.00028;
      state.velX = dy * 0.00028;
      state.rotY += dx * 0.0055;
      state.rotX = Math.max(-1.4, Math.min(1.4, state.rotX + dy * 0.0055));
      state.lastX = ev.clientX;
      state.lastY = ev.clientY;
    }
    function handlePointerUp(ev) {
      if (state.dragging && state.moved < 6) {
        const hit = nodeAt(ev.clientX, ev.clientY);
        onSelect(hit || null);
      }
      state.dragging = false;
      canvas.classList.remove('dragging');
    }
    function handleWheel(ev) {
      ev.preventDefault();
      state.targetDistance = Math.max(260, Math.min(950, state.targetDistance + ev.deltaY * 0.6));
    }
    function handleLeave() {
      tooltip.classList.remove('show');
    }

    canvas.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    canvas.addEventListener('pointerleave', handleLeave);

    let raf;
    function frame(now) {
      if (state.startTime === null) state.startTime = now;
      const elapsed = now - state.startTime;
      state.lastElapsed = elapsed;

      state.distance += (state.targetDistance - state.distance) * 0.08;
      if (!state.dragging) {
        state.rotY += state.velY;
        state.rotX += state.velX;
        state.rotX = Math.max(-1.4, Math.min(1.4, state.rotX));
        state.velY *= 0.985;
        state.velX *= 0.9;
        if (!reducedMotion && Math.abs(state.velY) < 0.00015) state.velY = 0.00028;
      }

      ctx.clearRect(0, 0, W, H);

      const projected = [];
      for (const e of state.nodes) {
        const t = e.spawnDelay < 0 ? 1 : Math.max(0, Math.min(1, (elapsed - e.spawnDelay) / 800));
        const eased = reducedMotion ? 1 : 1 - (1 - t) ** 3;
        const p = project({ x: e.x * eased, y: e.y * eased, z: e.z * eased });
        const r = Math.max(1.2, e.size * p.scale);
        projected.push({ e, x: p.sx, y: p.sy, r, z: p.z, alpha: eased });
      }
      projected.sort((a, b) => b.z - a.z);
      state.lastProjected = projected;

      const activeId = state.hoveredId || state.selectedId;
      const activeNode = activeId ? state.nodes.find((n) => n.id === activeId) : null;

      const activeProjected = activeNode ? projected.find((q) => q.e === activeNode) : null;
      if (activeProjected) {
        for (const p of projected) {
          if (p.e === activeNode || p.e.category !== activeNode.category) continue;
          ctx.save();
          ctx.globalAlpha = 0.22 * Math.min(activeProjected.alpha, p.alpha);
          ctx.strokeStyle = CATEGORY_COLOR[activeNode.category];
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(W / 2 + activeProjected.x, H / 2 + activeProjected.y);
          ctx.lineTo(W / 2 + p.x, H / 2 + p.y);
          ctx.stroke();
          ctx.restore();
        }
      }

      for (const p of projected) {
        const cx = W / 2 + p.x;
        const cy = H / 2 + p.y;
        const hex = CATEGORY_COLOR[p.e.category] || '#999';
        const isActive = p.e.id === activeId;
        const isSibling = activeNode && p.e.category === activeNode.category;
        const dimmed = activeNode && !isSibling;

        const alpha = p.alpha * (dimmed ? 0.12 : 1);
        const glowR = p.r * (isActive ? 4.4 : isSibling ? 3.6 : 3);

        ctx.save();
        ctx.globalAlpha = alpha;
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, glowR);
        grad.addColorStop(0, `${hex}aa`);
        grad.addColorStop(1, `${hex}00`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = hex;
        ctx.beginPath();
        ctx.arc(cx, cy, isSibling ? p.r * 1.15 : p.r, 0, Math.PI * 2);
        ctx.fill();

        if (isActive) {
          ctx.globalAlpha = alpha * (0.5 + 0.5 * Math.sin(elapsed * 0.005));
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(cx, cy, p.r + 5, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      canvas.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('wheel', handleWheel);
      canvas.removeEventListener('pointerleave', handleLeave);
    };
    // onSelect (== setSelected) has a stable identity across renders, and
    // selectedId is read via state.selectedId (kept fresh by the effect
    // above) rather than closed over, so this effect is intentionally
    // mount-only — it isn't torn down and rebuilt on every selection change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={containerRef} className="graph-container">
      <canvas ref={canvasRef} className="node-canvas" />
      <div ref={tooltipRef} className="node-tooltip">
        <span className="subj" />
        <span className="from" />
      </div>
    </div>
  );
}
