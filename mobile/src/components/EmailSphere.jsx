import { useCallback, useEffect } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import { Canvas, Picture } from '@shopify/react-native-skia';
import {
  useSharedValue,
  useDerivedValue,
  useFrameCallback,
  runOnJS,
} from 'react-native-reanimated';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  CORE_DEATH_DUR,
  CORE_POP_FRACTION,
  EDGE_K,
  HOME_K,
  MAX_DISTANCE,
  MIN_DISTANCE,
  OFFSET_DAMPING,
  REFLOW_DUR,
  SPAWN_DUR,
  SPIN_EASE,
  SPIN_TARGET_VEL,
  currentTweenPosition,
  easeOutCubic,
  helixSpherePositions,
  nodeAt,
  project,
  rotateLocalToWorld,
  rotateWorldToLocal,
  spawnExplosion,
} from '../sphereMath';
import { nodeColor } from '../emailHelpers';
import { recordScene } from '../sphereDraw';

function createInitialScene() {
  return {
    nodes: [],
    particles: [],
    flashes: [],
    rotY: 0.4,
    rotX: -0.18,
    velY: 0.00028,
    velX: 0,
    spinBoost: 0,
    idleCruise: false,
    dragging: false,
    draggedNodeId: null,
    dragWorld: null,
    moved: 0,
    lastX: 0,
    lastY: 0,
    distance: 560,
    targetDistance: 560,
    lastElapsed: 0,
    selectedId: null,
    loading: false,
    reducedMotion: false,
    activeId: null,
    // Filled in by the frame loop each frame, read by the draw pass and by
    // gesture hit-testing (initialized here too, in case a gesture starts
    // before the first frame has run).
    lastProjected: [],
    projectedNodes: [],
    projectedParticles: [],
    projectedFlashes: [],
  };
}

// React Native Skia port of client/src/EmailGraph.jsx. Physics/layout math
// runs once per frame inside a `useFrameCallback` worklet (UI thread); the
// actual drawing happens in a `useDerivedValue` that only re-records the
// Skia Picture when that worklet bumps `tick` — see src/sphereDraw.js.
export default function EmailSphere({ emails, loading, selectedId, onSelect }) {
  const scene = useSharedValue(createInitialScene());
  const size = useSharedValue({ width: 1, height: 1 });
  const tick = useSharedValue(0);
  const pinchOrigin = useSharedValue(560);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      scene.value.reducedMotion = enabled;
    });
  }, [scene]);

  useEffect(() => {
    scene.value.loading = loading;
  }, [loading, scene]);

  useEffect(() => {
    scene.value.selectedId = selectedId ?? null;
  }, [selectedId, scene]);

  // Data-diff effect — mirrors EmailGraph.jsx's node useEffect: new ids grow
  // in from the center, surviving ids tween from their current on-screen
  // spot to their new slot, ids that dropped out explode into particles.
  // Runs on the JS thread; scene.value is a Reanimated shared value, so
  // mutating it here is safely visible to the UI-thread frame loop.
  useEffect(() => {
    const now = scene.value.lastElapsed;
    const prevNodes = scene.value.nodes;
    const prevById = new Map(prevNodes.map((n) => [n.id, n]));
    const withColor = emails.map((e) => ({ ...e, color: nodeColor(e) }));
    const positioned = helixSpherePositions(withColor);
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
      const spawnDelay = now + freshIndex++ * 12;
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

    const dying = prevNodes
      .filter((n) => !nextIds.has(n.id))
      .map((n) => {
        if (n.dying) return n;
        spawnExplosion(n, now, scene.value.particles, scene.value.flashes, n.color);
        return { ...n, dying: true, deathStart: now };
      });

    // Two nearest neighbours per node (by rest position) — the always-on
    // web, and the spring connections a dragged node tugs at.
    updated.forEach((a) => {
      const withDist = updated
        .filter((b) => b !== a)
        .map((b) => ({ id: b.id, d: Math.hypot(a.tx - b.tx, a.ty - b.ty, a.tz - b.tz) }))
        .sort((p, q) => p.d - q.d)
        .slice(0, 2);
      a.neighborIds = withDist.map((p) => p.id);
      a.restDist = Object.fromEntries(withDist.map((p) => [p.id, p.d]));
    });

    scene.value.nodes = [...updated, ...dying];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emails]);

  const handleSelectId = useCallback(
    (id) => {
      onSelect(id == null ? null : emails.find((e) => e.id === id) || null);
    },
    [emails, onSelect]
  );

  useFrameCallback((frameInfo) => {
    'worklet';
    const s = scene.value;
    const elapsed = frameInfo.timeSinceFirstFrame;
    s.lastElapsed = elapsed;
    const reducedMotion = s.reducedMotion;

    s.distance += (s.targetDistance - s.distance) * 0.08;

    if (!s.dragging && s.draggedNodeId == null) {
      s.rotX += s.velX;
      s.rotX = Math.max(-1.4, Math.min(1.4, s.rotX));
      s.velX *= 0.9;

      if (!reducedMotion && Math.abs(s.velY) < 0.0002) s.idleCruise = true;
      if (s.idleCruise && !reducedMotion) {
        s.velY = 0.00042 + Math.sin(elapsed * 0.00018) * 0.00026;
      } else if (!s.idleCruise) {
        s.velY *= 0.985;
      }

      const spinTarget = s.loading && !reducedMotion ? SPIN_TARGET_VEL : 0;
      s.spinBoost += (spinTarget - s.spinBoost) * SPIN_EASE;
      s.rotY += s.velY + s.spinBoost;
    }

    const displayRotY = s.rotY;
    const displayRotX = reducedMotion
      ? s.rotX
      : s.rotX + Math.sin(elapsed * 0.00035) * 0.08 + Math.sin(elapsed * 0.00091) * 0.04;
    const breathe = reducedMotion
      ? 1
      : 1 + Math.sin(elapsed * 0.0006) * 0.07 + Math.sin(elapsed * 0.0013) * 0.035;

    // Drop fully-dead nodes, prune burnt-out particles/flashes.
    s.nodes = s.nodes.filter((n) => !n.dying || elapsed - n.deathStart < CORE_DEATH_DUR);
    s.particles = s.particles.filter((p) => elapsed - p.born < p.life);
    s.flashes = s.flashes.filter((f) => elapsed - f.born < 260);

    // Spring physics: every non-dragged, non-dying node eases toward its
    // helix anchor while also pulling toward its neighbours' current
    // positions, so dragging one node visibly tugs at what it's connected to.
    const byId = new Map(s.nodes.map((n) => [n.id, n]));
    for (const n of s.nodes) {
      if (n.dying || n.id === s.draggedNodeId) continue;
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

    // Project every node, computing its final on-screen radius/alpha/color
    // for this frame — the draw pass just reads this back.
    const projectedNodes = [];
    for (const e of s.nodes) {
      const cur = currentTweenPosition(e, elapsed);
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
        } else {
          const shrinkT = (dt - CORE_POP_FRACTION) / (1 - CORE_POP_FRACTION);
          deathScale = 1.5 * (1 - shrinkT * shrinkT);
          deathAlpha = Math.max(0, 1 - shrinkT * shrinkT);
        }
      }

      const twinkle = reducedMotion
        ? 1
        : 1 + Math.sin(elapsed * 0.002 + e.phase * 1.6) * 0.22 + Math.sin(elapsed * 0.0045 + e.phase * 2.3) * 0.1;
      const shimmer = reducedMotion ? 0 : 0.05 + 0.05 * (0.5 + 0.5 * Math.sin(elapsed * 0.0009 + e.phase));

      const p = project(
        {
          x: (cur.x + e.ox + wobble.x) * breathe,
          y: (cur.y + e.oy + wobble.y) * breathe,
          z: (cur.z + e.oz + wobble.z) * breathe,
        },
        s.distance,
        displayRotY,
        displayRotX
      );
      const r = Math.max(1.2, e.size * p.scale * growScale * deathScale * twinkle);
      const alpha = growScale * deathAlpha;
      const isActive = e.id === s.selectedId;
      const glowR = r * (isActive ? 4.4 : 3);

      projectedNodes.push({
        id: e.id,
        category: e.category,
        color: e.color,
        dying: e.dying,
        x: p.sx,
        y: p.sy,
        z: p.z,
        r,
        glowR,
        alpha,
        shimmer,
        neighborIds: e.neighborIds,
        ringPulse: 0.5 + 0.5 * Math.sin(elapsed * 0.005),
      });
    }
    projectedNodes.sort((a, b) => b.z - a.z);
    s.projectedNodes = projectedNodes;
    s.activeId = s.selectedId;
    s.lastProjected = projectedNodes;

    // Explosion particles: integrate + project.
    const projectedParticles = [];
    for (const pt of s.particles) {
      pt.x += pt.vx;
      pt.y += pt.vy;
      pt.z += pt.vz;
      pt.vx *= 0.96;
      pt.vy *= 0.96;
      pt.vz *= 0.96;
      const t = (elapsed - pt.born) / pt.life;
      const alpha = Math.max(0, 1 - t);
      if (alpha <= 0) continue;
      const proj = project({ x: pt.x, y: pt.y, z: pt.z }, s.distance, displayRotY, displayRotX);
      const r = Math.max(0.5, pt.size * proj.scale * (1 - t * 0.4));
      projectedParticles.push({ x: proj.sx, y: proj.sy, r, alpha, color: pt.color });
    }
    s.projectedParticles = projectedParticles;

    // Death flashes: project.
    const projectedFlashes = [];
    for (const f of s.flashes) {
      const t = (elapsed - f.born) / 260;
      const alpha = Math.max(0, 1 - t);
      if (alpha <= 0) continue;
      const proj = project({ x: f.x, y: f.y, z: f.z }, s.distance, displayRotY, displayRotX);
      const r = (6 + t * 34) * proj.scale;
      projectedFlashes.push({ x: proj.sx, y: proj.sy, r, alpha, color: f.color });
    }
    s.projectedFlashes = projectedFlashes;

    tick.value = (tick.value + 1) % 1000000;
  }, true);

  const picture = useDerivedValue(() => {
    tick.value; // dependency — re-record whenever the frame loop advances
    return recordScene(scene.value, size.value.width, size.value.height);
  }, [tick]);

  const panGesture = Gesture.Pan()
    .maxPointers(1)
    .minDistance(0) // activate on touch-down, not after a movement threshold — a plain tap must still reach onEnd
    .onBegin((e) => {
      const s = scene.value;
      const w = size.value.width;
      const h = size.value.height;
      const hit = nodeAt(s.lastProjected, e.x - w / 2, e.y - h / 2);
      s.moved = 0;
      s.lastX = e.x;
      s.lastY = e.y;

      if (hit) {
        s.draggedNodeId = hit.id;
        const node = s.nodes.find((n) => n.id === hit.id);
        if (node) {
          const cur = currentTweenPosition(node, s.lastElapsed);
          const local = { x: cur.x + node.ox, y: cur.y + node.oy, z: cur.z + node.oz };
          s.dragWorld = rotateLocalToWorld(local, s.rotY, s.rotX);
        }
        return;
      }
      s.dragging = true;
      s.idleCruise = false;
    })
    .onUpdate((e) => {
      const s = scene.value;
      const dx = e.x - s.lastX;
      const dy = e.y - s.lastY;
      s.moved += Math.abs(dx) + Math.abs(dy);
      s.lastX = e.x;
      s.lastY = e.y;

      if (s.draggedNodeId != null) {
        const node = s.nodes.find((n) => n.id === s.draggedNodeId);
        if (node && s.dragWorld) {
          const persp = s.distance / (s.distance + s.dragWorld.z);
          s.dragWorld.x += dx / persp;
          s.dragWorld.y += dy / persp;
          const local = rotateWorldToLocal(s.dragWorld, s.rotY, s.rotX);
          const cur = currentTweenPosition(node, s.lastElapsed);
          node.ox = local.x - cur.x;
          node.oy = local.y - cur.y;
          node.oz = local.z - cur.z;
          node.ovx = 0;
          node.ovy = 0;
          node.ovz = 0;
        }
        return;
      }

      if (!s.dragging) return;
      s.velY = dx * 0.00028;
      s.velX = dy * 0.00028;
      s.rotY += dx * 0.0055;
      s.rotX = Math.max(-1.4, Math.min(1.4, s.rotX + dy * 0.0055));
    })
    .onEnd(() => {
      const s = scene.value;
      if (s.draggedNodeId != null) {
        const id = s.draggedNodeId;
        const wasClick = s.moved < 6;
        s.draggedNodeId = null;
        s.dragWorld = null;
        if (wasClick) runOnJS(handleSelectId)(id);
      } else if (s.dragging && s.moved < 6) {
        const w = size.value.width;
        const h = size.value.height;
        const hit = nodeAt(s.lastProjected, s.lastX - w / 2, s.lastY - h / 2);
        runOnJS(handleSelectId)(hit ? hit.id : null);
      }
      s.dragging = false;
    });

  const pinchGesture = Gesture.Pinch()
    .onBegin(() => {
      pinchOrigin.value = scene.value.targetDistance;
    })
    .onUpdate((e) => {
      scene.value.targetDistance = Math.max(
        MIN_DISTANCE,
        Math.min(MAX_DISTANCE, pinchOrigin.value / e.scale)
      );
    });

  const composedGesture = Gesture.Simultaneous(panGesture, pinchGesture);

  return (
    <GestureDetector gesture={composedGesture}>
      <View
        style={styles.container}
        onLayout={(e) => {
          const { width, height } = e.nativeEvent.layout;
          size.value = { width, height };
        }}
      >
        <Canvas style={styles.canvas}>
          <Picture picture={picture} />
        </Canvas>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  canvas: {
    flex: 1,
  },
});
