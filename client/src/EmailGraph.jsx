import { useEffect, useRef } from 'react';

export const CATEGORY_COLOR = {
  REJECTION: '#ef4444',
  INTERVIEW: '#22c55e',
  RECEIVED: '#eab308',
  NOT_JOB_RELATED: '#64748b',
  UNKNOWN: '#f59e0b',
};

export const CATEGORY_ORDER = ['REJECTION', 'INTERVIEW', 'RECEIVED', 'NOT_JOB_RELATED', 'UNKNOWN'];

// Cross-cutting highlight: emails tied to specific people/companies of
// interest render in this color instead of their category's, regardless of
// classification — "nikolaev" (not the full "denis nikolaev") so it still
// catches a bare surname in a sender address or signature. Exported so
// App.jsx can offer it as its own filter, alongside the category filters.
export const HIGHLIGHT_COLOR = '#c084fc';
const HIGHLIGHT_TERMS = ['darsol', 'nikolaev'];

export function isHighlighted(email) {
  const haystack = `${email.from || ''} ${email.subject || ''} ${email.snippet || ''} ${email.reason || ''}`.toLowerCase();
  return HIGHLIGHT_TERMS.some((term) => haystack.includes(term));
}

// Exported so the detail panel (App.jsx) can color its badge to match the
// node exactly, instead of falling back to the category color the moment
// something is selected.
export function nodeColor(email) {
  return isHighlighted(email) ? HIGHLIGHT_COLOR : CATEGORY_COLOR[email.category] || '#999999';
}

const RADIUS = 170;
const TURNS = 8;
const SPAWN_DUR = 800;
const REFLOW_DUR = 550;
const CORE_DEATH_DUR = 260;
const CORE_POP_FRACTION = 0.35;
const PARTICLES_PER_BURST = 26;
const FLASH_DUR = 260;

// Spring constants for the neighbor-connection physics — tuned for a loose,
// elastic feel rather than physical accuracy.
const HOME_K = 0.018;
const EDGE_K = 0.1;
const OFFSET_DAMPING = 0.8;

// While `loading` is true, an extra spin velocity eases in on top of the
// normal idle rotation, added by `SPIN_EASE` of the remaining gap each
// frame — the whole sphere visibly winds up to a fast spin around its axis.
// It eases back out the same way once loading ends, right as the real
// add/remove diffing below explodes the outgoing nodes and spawns the new
// ones, so "spin fast" and "explode into the new helix" read as one motion.
const SPIN_TARGET_VEL = 0.36;
const SPIN_EASE = 0.025;

function easeOutCubic(t) {
  return 1 - (1 - t) ** 3;
}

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

// Position a node's helix anchor is currently tweening through, given its
// from/to reflow state at a point in time — used so a node that's mid-reflow
// when the data changes again starts its *next* tween from where it visually
// is, not where it was originally headed (avoids a visible jump).
function currentTweenPosition(n, elapsed) {
  const t = Math.max(0, Math.min(1, (elapsed - n.transStart) / n.transDur));
  const eased = easeOutCubic(t);
  return {
    x: n.fx + (n.tx - n.fx) * eased,
    y: n.fy + (n.ty - n.fy) * eased,
    z: n.fz + (n.tz - n.fz) * eased,
  };
}

export default function EmailGraph({ emails, loading, selectedId, onSelect }) {
  const containerRef = useRef();
  const canvasRef = useRef();
  const tooltipRef = useRef();

  // Mutable interaction/render state lives in a ref so pointer moves and the
  // animation loop don't trigger React re-renders — this needs to stay smooth
  // at 60fps with real-time drag/zoom.
  const state = useRef({
    nodes: [],
    particles: [],
    flashes: [],
    rotY: 0.4,
    rotX: -0.18,
    velY: 0.00028,
    velX: 0,
    spinBoost: 0,
    loading: false,
    dragging: false,
    draggedNodeId: null,
    dragWorld: null,
    activePointers: new Map(),
    pinchStartDist: null,
    pinchStartDistance: null,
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

  // Bursts a node into a handful of small particles flying outward in random
  // directions — called the moment a node starts dying, from whatever
  // position it's actually at (including any drag/spring offset).
  function spawnExplosion(n, now) {
    const cur = currentTweenPosition(n, now);
    const ox = cur.x + (n.ox || 0);
    const oy = cur.y + (n.oy || 0);
    const oz = cur.z + (n.oz || 0);
    const hex = nodeColor(n);
    for (let i = 0; i < PARTICLES_PER_BURST; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 2.4 + Math.random() * 4.2;
      state.particles.push({
        x: ox,
        y: oy,
        z: oz,
        vx: Math.sin(phi) * Math.cos(theta) * speed,
        vy: Math.sin(phi) * Math.sin(theta) * speed,
        vz: Math.cos(phi) * speed,
        born: now,
        life: 480 + Math.random() * 320,
        size: 1.8 + Math.random() * 3,
        color: hex,
      });
    }
    state.flashes.push({ x: ox, y: oy, z: oz, born: now, color: hex });
  }

  // Recomputes the helix layout whenever the (filtered) email set changes.
  // Three kinds of nodes get three different treatments so the sphere never
  // just snaps to a new shape:
  //  - genuinely new ids grow in from the center
  //  - ids still present smoothly tween from their current on-screen spot to
  //    their new slot in the spiral, and keep their live spring offset so a
  //    node being dragged (or still settling from one) doesn't jump
  //  - ids that dropped out (deleted, or filtered away) explode into
  //    particles instead of just vanishing
  useEffect(() => {
    const now = state.lastElapsed;
    const prevById = new Map(state.nodes.map((n) => [n.id, n]));
    const positioned = helixSpherePositions(emails);
    const nextIds = new Set(emails.map((e) => e.id));

    let freshIndex = 0;
    const updated = positioned.map((n) => {
      const prev = prevById.get(n.id);
      if (prev) {
        const cur = currentTweenPosition(prev, now);
        return {
          ...prev,
          ...n,
          size: prev.size,
          fx: cur.x,
          fy: cur.y,
          fz: cur.z,
          tx: n.x,
          ty: n.y,
          tz: n.z,
          transStart: now,
          transDur: REFLOW_DUR,
          dying: false,
        };
      }
      state.seenIds.add(n.id);
      const spawnDelay = state.lastElapsed + freshIndex++ * 12;
      return {
        ...n,
        fx: 0,
        fy: 0,
        fz: 0,
        tx: n.x,
        ty: n.y,
        tz: n.z,
        transStart: now,
        transDur: SPAWN_DUR,
        spawnDelay,
        dying: false,
        phase: Math.random() * Math.PI * 2,
        ox: 0,
        oy: 0,
        oz: 0,
        ovx: 0,
        ovy: 0,
        ovz: 0,
      };
    });

    // Nodes present a moment ago but gone now (delete, or filtered out)
    // explode into particles instead of disappearing outright, unless
    // they're already mid-death from an even earlier change.
    const dying = state.nodes
      .filter((n) => !nextIds.has(n.id))
      .map((n) => {
        if (n.dying) return n;
        spawnExplosion(n, now);
        return { ...n, dying: true, deathStart: now };
      });

    // A couple of nearest neighbours per node (by rest position) — used both
    // for the always-on shimmering web and as spring connections: dragging
    // one node tugs at these, which tug at theirs in turn.
    updated.forEach((a) => {
      const withDist = updated
        .filter((b) => b !== a)
        .map((b) => ({ id: b.id, d: Math.hypot(a.tx - b.tx, a.ty - b.ty, a.tz - b.tz) }))
        .sort((p, q) => p.d - q.d)
        .slice(0, 2);
      a.neighborIds = withDist.map((p) => p.id);
      a.restDist = Object.fromEntries(withDist.map((p) => [p.id, p.d]));
    });

    state.nodes = [...updated, ...dying];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emails]);

  // selectedId changes on every click; the render loop below is set up once
  // on mount, so it reads this ref (always current) rather than closing
  // over the prop value directly.
  useEffect(() => {
    state.selectedId = selectedId;
  }, [selectedId]);

  // Same pattern for `loading`: the render loop reads state.loading (always
  // current) each frame to ease the spin-boost in/out, rather than closing
  // over the prop.
  useEffect(() => {
    state.loading = loading;
  }, [loading]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    const tooltip = tooltipRef.current;
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let W = 0;
    let H = 0;
    const DPR = Math.min(window.devicePixelRatio || 1, 2);
    let displayRotX = state.rotX;
    let displayRotY = state.rotY;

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

    // Rotates a LOCAL (pre-rotation) point into world/view space using the
    // given angles — shared by the main projection and the node-drag math,
    // which needs to go the other way (world -> local) to store a drag as a
    // local offset that then rotates naturally with the rest of the sphere.
    function rotateLocalToWorld(p, rotY, rotX) {
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const x1 = p.x * cosY - p.z * sinY;
      const z1 = p.x * sinY + p.z * cosY;
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);
      const y1 = p.y * cosX - z1 * sinX;
      const z2 = p.y * sinX + z1 * cosX;
      return { x: x1, y: y1, z: z2 };
    }
    function rotateWorldToLocal(p, rotY, rotX) {
      const cosX = Math.cos(rotX);
      const sinX = Math.sin(rotX);
      const y = p.y * cosX + p.z * sinX;
      const z1 = -p.y * sinX + p.z * cosX;
      const cosY = Math.cos(rotY);
      const sinY = Math.sin(rotY);
      const x = p.x * cosY + z1 * sinY;
      const z = -p.x * sinY + z1 * cosY;
      return { x, y, z };
    }

    function project(p) {
      const world = rotateLocalToWorld(p, displayRotY, displayRotX);
      const persp = state.distance / (state.distance + world.z);
      return { sx: world.x * persp, sy: world.y * persp, scale: persp, z: world.z };
    }

    function nodeAt(clientX, clientY) {
      const rect = canvas.getBoundingClientRect();
      const mx = clientX - rect.left - W / 2;
      const my = clientY - rect.top - H / 2;
      let best = null;
      let bestDist = 999;
      for (const p of state.lastProjected) {
        if (p.alpha < 0.3 || p.e.dying) continue;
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
      canvas.setPointerCapture(ev.pointerId);
      state.activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });

      // A second finger touching down means "pinch to zoom" — cancel
      // whatever single-pointer drag/node-grab the first finger started and
      // switch modes. wheel-based zoom never fires on touch devices, so this
      // is the only way to zoom on a phone.
      if (state.activePointers.size === 2) {
        state.dragging = false;
        state.draggedNodeId = null;
        state.dragWorld = null;
        canvas.classList.remove('dragging');
        const pts = [...state.activePointers.values()];
        state.pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        state.pinchStartDistance = state.targetDistance;
        return;
      }
      if (state.activePointers.size > 2) return;

      const hit = nodeAt(ev.clientX, ev.clientY);
      state.moved = 0;
      state.lastX = ev.clientX;
      state.lastY = ev.clientY;
      canvas.classList.add('dragging');

      if (hit) {
        // Grabbing a specific node: pause sphere auto-rotation and switch to
        // moving just this node (and, via the spring sim, whatever it's
        // connected to) rather than rotating the whole view.
        state.draggedNodeId = hit.id;
        const cur = currentTweenPosition(hit, state.lastElapsed);
        const local = { x: cur.x + hit.ox, y: cur.y + hit.oy, z: cur.z + hit.oz };
        state.dragWorld = rotateLocalToWorld(local, state.rotY, state.rotX);
        return;
      }
      state.dragging = true;
      state.idleCruise = false;
    }
    function handlePointerMove(ev) {
      if (state.activePointers.has(ev.pointerId)) {
        state.activePointers.set(ev.pointerId, { x: ev.clientX, y: ev.clientY });
      }

      if (state.activePointers.size === 2) {
        const pts = [...state.activePointers.values()];
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        if (state.pinchStartDist) {
          const ratio = state.pinchStartDist / Math.max(1, dist);
          state.targetDistance = Math.max(260, Math.min(950, state.pinchStartDistance * ratio));
        }
        return;
      }

      if (state.draggedNodeId) {
        const dx = ev.clientX - state.lastX;
        const dy = ev.clientY - state.lastY;
        state.moved += Math.abs(dx) + Math.abs(dy);
        state.lastX = ev.clientX;
        state.lastY = ev.clientY;

        const n = state.nodes.find((nn) => nn.id === state.draggedNodeId);
        if (n && state.dragWorld) {
          const persp = state.distance / (state.distance + state.dragWorld.z);
          state.dragWorld.x += dx / persp;
          state.dragWorld.y += dy / persp;

          const local = rotateWorldToLocal(state.dragWorld, state.rotY, state.rotX);
          const cur = currentTweenPosition(n, state.lastElapsed);
          n.ox = local.x - cur.x;
          n.oy = local.y - cur.y;
          n.oz = local.z - cur.z;
          n.ovx = 0;
          n.ovy = 0;
          n.ovz = 0;
        }
        return;
      }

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
      state.activePointers.delete(ev.pointerId);
      if (state.activePointers.size < 2) state.pinchStartDist = null;
      // Coming out of a pinch (or any multi-touch): don't treat the
      // remaining finger(s) as a fresh click/drag until every finger has
      // lifted — resuming mid-gesture reads as a jump, not a tap.
      if (state.activePointers.size >= 1) return;

      if (state.draggedNodeId) {
        const id = state.draggedNodeId;
        const wasClick = state.moved < 6;
        state.draggedNodeId = null;
        state.dragWorld = null;
        canvas.classList.remove('dragging');
        if (wasClick) {
          const n = state.nodes.find((nn) => nn.id === id);
          onSelect(n || null);
        }
        return;
      }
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
    window.addEventListener('pointercancel', handlePointerUp);
    canvas.addEventListener('wheel', handleWheel, { passive: false });
    canvas.addEventListener('pointerleave', handleLeave);

    let raf;
    function frame(now) {
      if (state.startTime === null) state.startTime = now;
      const elapsed = now - state.startTime;
      state.lastElapsed = elapsed;

      state.distance += (state.targetDistance - state.distance) * 0.08;
      if (!state.dragging && !state.draggedNodeId) {
        state.rotX += state.velX;
        state.rotX = Math.max(-1.4, Math.min(1.4, state.rotX));
        state.velX *= 0.9;

        if (!reducedMotion && Math.abs(state.velY) < 0.0002) state.idleCruise = true;
        if (state.idleCruise && !reducedMotion) {
          // Rotation speed itself drifts up and down over roughly half a
          // minute instead of holding one constant rate — reads as an
          // organic tumble rather than a motor spinning at fixed RPM.
          state.velY = 0.00042 + Math.sin(elapsed * 0.00018) * 0.00026;
        } else if (!state.idleCruise) {
          state.velY *= 0.985;
        }

        // While data is loading, an extra spin velocity eases in on top of
        // the idle rotation so the whole helix visibly winds up to a fast
        // spin around its axis; it eases back out once loading ends, right
        // as the nodes below start exploding/spawning into the new data.
        const spinTarget = state.loading && !reducedMotion ? SPIN_TARGET_VEL : 0;
        state.spinBoost += (spinTarget - state.spinBoost) * SPIN_EASE;

        state.rotY += state.velY + state.spinBoost;
      }

      // A secondary nod/roll layered on top of the drag-controlled tilt,
      // plus a stronger multi-frequency breathing scale — keeps the sphere
      // feeling alive even when nothing else is changing, without fighting
      // the user's drag.
      displayRotY = state.rotY;
      displayRotX = reducedMotion
        ? state.rotX
        : state.rotX + Math.sin(elapsed * 0.00035) * 0.08 + Math.sin(elapsed * 0.00091) * 0.04;
      const breathe = reducedMotion
        ? 1
        : 1 + Math.sin(elapsed * 0.0006) * 0.07 + Math.sin(elapsed * 0.0013) * 0.035;

      ctx.clearRect(0, 0, W, H);

      // Drop fully-dead nodes so the array doesn't grow forever, and prune
      // burnt-out particles.
      state.nodes = state.nodes.filter(
        (n) => !n.dying || elapsed - n.deathStart < CORE_DEATH_DUR
      );
      state.particles = state.particles.filter((p) => elapsed - p.born < p.life);
      state.flashes = state.flashes.filter((f) => elapsed - f.born < FLASH_DUR);

      // Spring physics: every non-dragged, non-dying node eases back toward
      // its helix anchor (home spring) while also pulling toward its
      // neighbours' current positions to keep roughly their original
      // spacing (edge spring) — this is what makes dragging one node visibly
      // tug at whatever it's connected to.
      const byId = new Map(state.nodes.map((n) => [n.id, n]));
      for (const n of state.nodes) {
        if (n.dying || n.id === state.draggedNodeId) continue;
        let ax = -n.ox * HOME_K;
        let ay = -n.oy * HOME_K;
        let az = -n.oz * HOME_K;
        for (const nid of n.neighborIds || []) {
          const m = byId.get(nid);
          if (!m || m.dying) continue;
          const dx = m.tx + m.ox - (n.tx + n.ox);
          const dy = m.ty + m.oy - (n.ty + n.oy);
          const dz = m.tz + m.oz - (n.tz + n.oz);
          const dist = Math.hypot(dx, dy, dz) || 1e-6;
          const rest = n.restDist?.[nid] ?? dist;
          const diff = ((dist - rest) / dist) * EDGE_K;
          ax += dx * diff;
          ay += dy * diff;
          az += dz * diff;
        }
        n.ovx = (n.ovx + ax) * OFFSET_DAMPING;
        n.ovy = (n.ovy + ay) * OFFSET_DAMPING;
        n.ovz = (n.ovz + az) * OFFSET_DAMPING;
        n.ox += n.ovx;
        n.oy += n.ovy;
        n.oz += n.ovz;
      }

      const projected = [];
      for (const e of state.nodes) {
        const cur = currentTweenPosition(e, elapsed);
        // Two layered frequencies per axis (rather than one) so each node's
        // drift looks like independent, non-repeating motion instead of a
        // uniform pulse — the bigger the gap between the two frequencies,
        // the less the combined motion looks periodic over a short window.
        const wobble = reducedMotion
          ? { x: 0, y: 0, z: 0 }
          : {
              x: Math.sin(elapsed * 0.0012 + e.phase) * 11 + Math.sin(elapsed * 0.0031 + e.phase * 2.1) * 6,
              y: Math.cos(elapsed * 0.0009 + e.phase * 1.3) * 10 + Math.cos(elapsed * 0.0026 + e.phase * 1.7) * 5,
              z: Math.sin(elapsed * 0.0015 + e.phase * 0.7) * 11 + Math.sin(elapsed * 0.0022 + e.phase * 2.5) * 6,
            };

        const growT = e.spawnDelay == null || e.spawnDelay < 0
          ? 1
          : Math.max(0, Math.min(1, (elapsed - e.spawnDelay) / SPAWN_DUR));
        const growScale = reducedMotion ? 1 : easeOutCubic(growT);

        let deathScale = 1;
        let deathAlpha = 1;
        if (e.dying) {
          const dt = Math.max(0, Math.min(1, (elapsed - e.deathStart) / CORE_DEATH_DUR));
          if (dt < CORE_POP_FRACTION) {
            deathScale = 1 + 0.5 * (dt / CORE_POP_FRACTION);
            deathAlpha = 1;
          } else {
            const shrinkT = (dt - CORE_POP_FRACTION) / (1 - CORE_POP_FRACTION);
            deathScale = 1.5 * (1 - shrinkT * shrinkT);
            deathAlpha = Math.max(0, 1 - shrinkT * shrinkT);
          }
        }

        const twinkle = reducedMotion
          ? 1
          : 1 + Math.sin(elapsed * 0.002 + e.phase * 1.6) * 0.22 + Math.sin(elapsed * 0.0045 + e.phase * 2.3) * 0.1;
        const p = project({
          x: (cur.x + e.ox + wobble.x) * breathe,
          y: (cur.y + e.oy + wobble.y) * breathe,
          z: (cur.z + e.oz + wobble.z) * breathe,
        });
        const r = Math.max(1.2, e.size * p.scale * growScale * deathScale * twinkle);
        projected.push({ e, x: p.sx, y: p.sy, r, z: p.z, alpha: growScale * deathAlpha });
      }
      projected.sort((a, b) => b.z - a.z);
      state.lastProjected = projected;

      // Always-on, low-opacity web to nearest neighbours — shimmering rather
      // than static so the sphere reads as a living network even when
      // nothing is selected or hovered. Drawn before everything else so
      // node glow and the brighter hover/select lines sit on top of it.
      if (!reducedMotion) {
        const projById = new Map(projected.map((q) => [q.e.id, q]));
        for (const p of projected) {
          if (p.e.dying) continue;
          for (const nid of p.e.neighborIds || []) {
            if (nid <= p.e.id) continue; // each pair drawn once
            const q = projById.get(nid);
            if (!q || q.e.dying) continue;
            const shimmer = 0.05 + 0.05 * (0.5 + 0.5 * Math.sin(elapsed * 0.0009 + p.e.phase + q.e.phase));
            ctx.save();
            ctx.globalAlpha = shimmer * Math.min(p.alpha, q.alpha);
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(W / 2 + p.x, H / 2 + p.y);
            ctx.lineTo(W / 2 + q.x, H / 2 + q.y);
            ctx.stroke();
            ctx.restore();
          }
        }
      }

      const activeId = state.hoveredId || state.selectedId;
      const activeCandidate = activeId ? state.nodes.find((n) => n.id === activeId) : null;
      const activeNode = activeCandidate && !activeCandidate.dying ? activeCandidate : null;

      const activeProjected = activeNode ? projected.find((q) => q.e === activeNode) : null;
      if (activeProjected) {
        for (const p of projected) {
          if (p.e === activeNode || p.e.category !== activeNode.category || p.e.dying) continue;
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
        if (p.alpha < 0.01) continue;
        const cx = W / 2 + p.x;
        const cy = H / 2 + p.y;
        const hex = nodeColor(p.e);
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

      // A quick bright flash at the instant of death, drawn under the
      // particles — the "pop" that makes the burst read instantly rather
      // than needing a moment for the flying particles to register.
      for (const f of state.flashes) {
        const t = (elapsed - f.born) / FLASH_DUR;
        const alpha = Math.max(0, 1 - t);
        if (alpha <= 0) continue;
        const proj = project({ x: f.x, y: f.y, z: f.z });
        const r = (6 + t * 34) * proj.scale;
        const cx = W / 2 + proj.sx;
        const cy = H / 2 + proj.sy;
        ctx.save();
        ctx.globalAlpha = alpha;
        const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
        grad.addColorStop(0, '#ffffffee');
        grad.addColorStop(0.35, `${f.color}bb`);
        grad.addColorStop(1, `${f.color}00`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Explosion particles, drawn on top of everything else.
      for (const pt of state.particles) {
        pt.x += pt.vx;
        pt.y += pt.vy;
        pt.z += pt.vz;
        pt.vx *= 0.96;
        pt.vy *= 0.96;
        pt.vz *= 0.96;

        const t = (elapsed - pt.born) / pt.life;
        const alpha = Math.max(0, 1 - t);
        if (alpha <= 0) continue;
        const proj = project({ x: pt.x, y: pt.y, z: pt.z });
        const r = Math.max(0.5, pt.size * proj.scale * (1 - t * 0.4));
        ctx.save();
        ctx.globalAlpha = alpha * 0.9;
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(W / 2 + proj.sx, H / 2 + proj.sy, r, 0, Math.PI * 2);
        ctx.fill();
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
      window.removeEventListener('pointercancel', handlePointerUp);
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
