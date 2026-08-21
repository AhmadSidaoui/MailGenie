import { Skia, TileMode, PaintStyle } from '@shopify/react-native-skia';

const BG_COLOR = '#08080c';

// Records one frame of the sphere as a Skia Picture, purely from the
// already-computed `scene.projectedNodes` / `projectedParticles` /
// `projectedFlashes` arrays (all physics/projection math happens once per
// frame in the useFrameCallback worklet in EmailSphere.jsx — this function
// only issues draw calls, mirroring the drawing half of
// client/src/EmailGraph.jsx's render loop).
export function recordScene(scene, width, height) {
  'worklet';
  const recorder = Skia.PictureRecorder();
  const canvas = recorder.beginRecording(Skia.XYWHRect(0, 0, width, height));
  canvas.clear(Skia.Color(BG_COLOR));

  const cx = width / 2;
  const cy = height / 2;
  const nodes = scene.projectedNodes;
  const byId = new Map();
  for (const p of nodes) byId.set(p.id, p);

  // Always-on, low-opacity shimmering web to nearest neighbors.
  if (!scene.reducedMotion) {
    const linePaint = Skia.Paint();
    linePaint.setStyle(PaintStyle.Stroke);
    linePaint.setStrokeWidth(0.8);
    linePaint.setColor(Skia.Color('#ffffff'));
    for (const p of nodes) {
      if (p.dying) continue;
      for (const nid of p.neighborIds || []) {
        if (nid <= p.id) continue; // each pair drawn once
        const q = byId.get(nid);
        if (!q || q.dying) continue;
        linePaint.setAlphaf(p.shimmer * Math.min(p.alpha, q.alpha));
        canvas.drawLine(cx + p.x, cy + p.y, cx + q.x, cy + q.y, linePaint);
      }
    }
  }

  // Brighter same-category lines radiating from the active (selected) node.
  const active = scene.selectedId != null ? byId.get(scene.selectedId) : null;
  if (active) {
    const activePaint = Skia.Paint();
    activePaint.setStyle(PaintStyle.Stroke);
    activePaint.setStrokeWidth(1);
    activePaint.setColor(Skia.Color(active.color));
    for (const p of nodes) {
      if (p.id === active.id || p.category !== active.category || p.dying) continue;
      activePaint.setAlphaf(0.22 * Math.min(active.alpha, p.alpha));
      canvas.drawLine(cx + active.x, cy + active.y, cx + p.x, cy + p.y, activePaint);
    }
  }

  // Nodes: radial glow + solid core + pulsing ring on the active one.
  for (const p of nodes) {
    if (p.alpha < 0.01) continue;
    const px = cx + p.x;
    const py = cy + p.y;
    const dimmed = active && p.id !== active.id && p.category !== active.category;
    const alpha = p.alpha * (dimmed ? 0.12 : 1);

    const glowPaint = Skia.Paint();
    glowPaint.setAlphaf(alpha);
    glowPaint.setShader(
      Skia.Shader.MakeRadialGradient(
        Skia.Point(px, py),
        p.glowR,
        [Skia.Color(`${p.color}aa`), Skia.Color(`${p.color}00`)],
        null,
        TileMode.Clamp
      )
    );
    canvas.drawCircle(px, py, p.glowR, glowPaint);

    const corePaint = Skia.Paint();
    corePaint.setAntiAlias(true);
    corePaint.setAlphaf(alpha);
    corePaint.setColor(Skia.Color(p.color));
    canvas.drawCircle(px, py, p.r, corePaint);

    if (p.id === scene.activeId) {
      const ringPaint = Skia.Paint();
      ringPaint.setStyle(PaintStyle.Stroke);
      ringPaint.setStrokeWidth(1.4);
      ringPaint.setAntiAlias(true);
      ringPaint.setColor(Skia.Color('#ffffff'));
      ringPaint.setAlphaf(alpha * p.ringPulse);
      canvas.drawCircle(px, py, p.r + 5, ringPaint);
    }
  }

  // Death flashes, under the particles.
  for (const f of scene.projectedFlashes) {
    if (f.alpha <= 0) continue;
    const px = cx + f.x;
    const py = cy + f.y;
    const flashPaint = Skia.Paint();
    flashPaint.setAlphaf(f.alpha);
    flashPaint.setShader(
      Skia.Shader.MakeRadialGradient(
        Skia.Point(px, py),
        f.r,
        [Skia.Color('#ffffffee'), Skia.Color(`${f.color}bb`), Skia.Color(`${f.color}00`)],
        [0, 0.35, 1],
        TileMode.Clamp
      )
    );
    canvas.drawCircle(px, py, f.r, flashPaint);
  }

  // Explosion particles, on top of everything else.
  const particlePaint = Skia.Paint();
  particlePaint.setAntiAlias(true);
  for (const pt of scene.projectedParticles) {
    if (pt.alpha <= 0) continue;
    particlePaint.setColor(Skia.Color(pt.color));
    particlePaint.setAlphaf(pt.alpha * 0.9);
    canvas.drawCircle(cx + pt.x, cy + pt.y, pt.r, particlePaint);
  }

  return recorder.finishRecordingAsPicture();
}
