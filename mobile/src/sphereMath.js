// Ported from client/src/EmailGraph.jsx — the pure layout/physics/projection
// math behind the "helix sphere". Marked 'worklet' throughout so every
// function here can run on the UI thread inside the frame loop and gesture
// handlers in EmailSphere.jsx (a worklet-tagged function still works as a
// normal function when called from JS, e.g. during the data-merge effect).
import { categoryOrder } from './theme';

export const RADIUS = 170;
export const TURNS = 8;
export const SPAWN_DUR = 800;
export const REFLOW_DUR = 550;
export const CORE_DEATH_DUR = 260;
export const CORE_POP_FRACTION = 0.35;
export const PARTICLES_PER_BURST = 26;
export const FLASH_DUR = 260;

// Spring constants for the neighbor-connection physics — tuned for a loose,
// elastic feel rather than physical accuracy.
export const HOME_K = 0.018;
export const EDGE_K = 0.1;
export const OFFSET_DAMPING = 0.8;

export const SPIN_TARGET_VEL = 0.36;
export const SPIN_EASE = 0.025;

export const MIN_DISTANCE = 260;
export const MAX_DISTANCE = 950;

export function easeOutCubic(t) {
  'worklet';
  return 1 - (1 - t) ** 3;
}

// Lays nodes out along a spiral winding from the top of a sphere to the
// bottom, grouped by category first so each classification forms a
// contiguous band along the spiral. Pure — takes/returns plain data, no
// canvas/DOM dependency, so it ports verbatim from the web version.
export function helixSpherePositions(emails) {
  'worklet';
  const grouped = [...emails].sort(
    (a, b) => categoryOrder.indexOf(a.category) - categoryOrder.indexOf(b.category)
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
// from/to reflow state at a point in time.
export function currentTweenPosition(n, elapsed) {
  'worklet';
  const t = Math.max(0, Math.min(1, (elapsed - n.transStart) / n.transDur));
  const eased = easeOutCubic(t);
  return {
    x: n.fx + (n.tx - n.fx) * eased,
    y: n.fy + (n.ty - n.fy) * eased,
    z: n.fz + (n.tz - n.fz) * eased,
  };
}

export function rotateLocalToWorld(p, rotY, rotX) {
  'worklet';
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

export function rotateWorldToLocal(p, rotY, rotX) {
  'worklet';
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

export function project(p, distance, rotY, rotX) {
  'worklet';
  const world = rotateLocalToWorld(p, rotY, rotX);
  const persp = distance / (distance + world.z);
  return { sx: world.x * persp, sy: world.y * persp, scale: persp, z: world.z };
}

// Bursts a node into a handful of small particles flying outward in random
// directions, plus a bright "flash" at the burst point — called the moment
// a node starts dying, from whatever position it's actually at (including
// any drag/spring offset).
export function spawnExplosion(n, now, particles, flashes, colorHex) {
  'worklet';
  const cur = currentTweenPosition(n, now);
  const ox = cur.x + (n.ox || 0);
  const oy = cur.y + (n.oy || 0);
  const oz = cur.z + (n.oz || 0);
  for (let i = 0; i < PARTICLES_PER_BURST; i++) {
    const theta = Math.random() * Math.PI * 2;
    const phi = Math.acos(2 * Math.random() - 1);
    const speed = 2.4 + Math.random() * 4.2;
    particles.push({
      x: ox,
      y: oy,
      z: oz,
      vx: Math.sin(phi) * Math.cos(theta) * speed,
      vy: Math.sin(phi) * Math.sin(theta) * speed,
      vz: Math.cos(phi) * speed,
      born: now,
      life: 480 + Math.random() * 320,
      size: 1.8 + Math.random() * 3,
      color: colorHex,
    });
  }
  flashes.push({ x: ox, y: oy, z: oz, born: now, color: colorHex });
}

// Finds the node under a screen-space point, using last frame's projected
// positions — same approach as the web version's nodeAt().
export function nodeAt(lastProjected, mx, my) {
  'worklet';
  let best = null;
  let bestDist = 999;
  for (const p of lastProjected) {
    if (p.alpha < 0.3 || p.dying) continue;
    const d = Math.hypot(mx - p.x, my - p.y);
    const hitR = Math.max(10, p.r + 6);
    if (d < hitR && d < bestDist) {
      bestDist = d;
      best = p;
    }
  }
  return best;
}
