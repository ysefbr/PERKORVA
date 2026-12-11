import {
  CanvasTexture,
  CylinderGeometry,
  DirectionalLight,
  ExtrudeGeometry,
  Group,
  HemisphereLight,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  PointLight,
  Scene,
  ShadowMaterial,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  SRGBColorSpace,
  WebGLRenderer,
  type BufferGeometry,
} from 'three';
import { nextLine, type NextForms } from './mock-copy.js';

/**
 * The home page hero in 3D (ADR 0019): a paper loyalty card lies on the page; a wooden rubber stamp
 * presses one ink mark per visit into its eight slots; at the eighth the card flips over to show the
 * reward, then everything starts again. Loaded lazily by islands.ts (large screens, motion allowed);
 * renders only while visible. All texts come from the page (`data-copy`), so it follows the locale.
 * Redesign (ADR 0025): clearcoat card lit by a light that follows the pointer, tilt within ±8° (touch: idle float
 * only), a ring of cyan dots around each new stamp and a burst at 8/8 (one InstancedMesh), the camera pulling back as
 * the hero scrolls away, and a pixel-ratio budget that drops once if frames run long.
 */
interface Copy {
  business: string;
  hello: string;
  next: NextForms;
  locale: string;
  reward: string;
  member: string;
  product: string;
  rtl: boolean;
}

const PAPER = '#ffffff';
const INK = '#0b0c10';
const STAMP = '#0f766e';
const MUTED = '#525866';
const FONT = '"Bricolage Grotesque Variable", "Noto Kufi Arabic Variable", system-ui, sans-serif';
const MONO = 'ui-monospace, "SF Mono", "Cascadia Mono", Menlo, Consolas, monospace';

// Card in world units (ISO ID-1 ratio), texture resolution.
const W = 3.4;
const H = 2.14;
const T = 0.045;
const FACE = T / 2 + 0.0075;
const CW = 2048;
const CH = Math.round((CW * H) / W);
const SLOT_R = 0.14;
const SLOT_Y = -0.1;
const HOVER = 0.5;
const TILT_MAX = 0.14; // ±8°
const CYAN = '#00f5d4';
const RING_DOTS = 12;
const BURST_DOTS = 54;
const DOTS = 8 * RING_DOTS + BURST_DOTS; // 150
const RING_TIME = 0.6;
const BURST_TIME = 1.1;

const ease = {
  inOut: (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2),
  in: (k: number) => k * k * k,
  out: (k: number) => 1 - (1 - k) ** 3,
  back: (k: number) => 1 + 2.2 * (k - 1) ** 3 + 1.2 * (k - 1) ** 2,
};
const clamp01 = (k: number) => Math.min(1, Math.max(0, k));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

function seeded(seed: number) {
  return () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
}

function roundedRect(w: number, h: number, r: number): Shape {
  const s = new Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

/** UVs of a flat shape spanning the card: (x, y) → (u, v) over the whole card. */
function cardUv(g: BufferGeometry) {
  const pos = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / W + 0.5, pos.getY(i) / H + 0.5);
  uv.needsUpdate = true;
}

const toPx = (x: number, y: number) => [(x / W + 0.5) * CW, (0.5 - y / H) * CH] as const;

function slotX(i: number, rtl: boolean) {
  const span = 2.62;
  const x = -span / 2 + (i * span) / 7;
  return rtl ? -x : x;
}

function drawMark(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, bg: string, dots: string) {
  const r = size * 0.22;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(cx - size / 2, cy - size / 2, size, size, r);
  ctx.fill();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
    ctx.globalAlpha = i < 6 ? 1 : 0.4;
    ctx.fillStyle = dots;
    ctx.beginPath();
    ctx.arc(cx + Math.cos(a) * size * 0.3, cy + Math.sin(a) * size * 0.3, size * (i < 6 ? 0.06 : 0.045), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = STAMP;
  ctx.lineWidth = size * 0.08;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - size * 0.12, cy + size * 0.01);
  ctx.lineTo(cx - size * 0.04, cy + size * 0.09);
  ctx.lineTo(cx + size * 0.12, cy - size * 0.08);
  ctx.stroke();
}

/** Paper with faint fibres: drawn once, copied under every redraw of the front. */
function paperBase(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = CW;
  c.height = CH;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, CW, CH);
  const rnd = seeded(5);
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 1400; i++) {
    const x = rnd() * CW;
    const y = rnd() * CH;
    const a = rnd() * Math.PI;
    const l = 6 + rnd() * 18;
    ctx.strokeStyle = `rgba(120, 100, 70, ${0.04 + rnd() * 0.06})`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  return c;
}

function drawFront(ctx: CanvasRenderingContext2D, base: HTMLCanvasElement, copy: Copy, count: number) {
  const pad = 130;
  const start = copy.rtl ? CW - pad : pad;
  const end = copy.rtl ? pad : CW - pad;
  ctx.drawImage(base, 0, 0);
  ctx.direction = copy.rtl ? 'rtl' : 'ltr';
  ctx.textAlign = 'start';
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = INK;
  ctx.font = `700 118px ${FONT}`;
  ctx.fillText(copy.business, start, 250);
  ctx.fillStyle = MUTED;
  ctx.font = `400 58px ${FONT}`;
  ctx.fillText(copy.hello, start, 340);

  // Member chip, top end.
  ctx.font = `600 46px ${MONO}`;
  ctx.direction = 'ltr';
  const code = 'K7M4Q2';
  const cw = ctx.measureText(code).width + 64;
  const chipX = copy.rtl ? end : end - cw;
  ctx.fillStyle = 'rgba(22, 20, 17, 0.06)';
  ctx.beginPath();
  ctx.roundRect(chipX, 165, cw, 84, 42);
  ctx.fill();
  ctx.fillStyle = INK;
  ctx.textAlign = 'left';
  ctx.fillText(code, chipX + 32, 223);

  // Eight slots (dashed rings); the stamps are separate meshes on top.
  ctx.strokeStyle = 'rgba(22, 20, 17, 0.3)';
  ctx.lineWidth = 7;
  ctx.setLineDash([16, 15]);
  for (let i = 0; i < 8; i++) {
    const [x, y] = toPx(slotX(i, copy.rtl), SLOT_Y);
    ctx.beginPath();
    ctx.arc(x, y, (SLOT_R / W) * CW, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Perforation above the footer.
  ctx.strokeStyle = 'rgba(22, 20, 17, 0.22)';
  ctx.lineWidth = 5;
  ctx.setLineDash([22, 18]);
  ctx.beginPath();
  ctx.moveTo(pad, CH - 300);
  ctx.lineTo(CW - pad, CH - 300);
  ctx.stroke();
  ctx.setLineDash([]);

  // Footer: the count, what is next, the mark.
  ctx.direction = copy.rtl ? 'rtl' : 'ltr';
  ctx.textAlign = 'start';
  ctx.fillStyle = count === 8 ? STAMP : INK;
  ctx.font = `700 100px ${MONO}`;
  const counter = `${count}/8`;
  ctx.direction = 'ltr';
  ctx.textAlign = copy.rtl ? 'right' : 'left';
  ctx.fillText(counter, start, CH - 140);
  const counterW = ctx.measureText(counter).width;
  ctx.direction = copy.rtl ? 'rtl' : 'ltr';
  ctx.textAlign = 'start';
  ctx.fillStyle = count === 8 ? STAMP : MUTED;
  ctx.font = `500 50px ${FONT}`;
  const nextX = copy.rtl ? start - counterW - 50 : start + counterW + 50;
  ctx.fillText(count === 8 ? copy.reward : nextLine(copy.next, copy.locale, 8 - count), nextX, CH - 150, CW - counterW - pad * 2 - 260);
  drawMark(ctx, copy.rtl ? pad + 70 : CW - pad - 70, CH - 172, 150, INK, PAPER);
}

function drawBack(copy: Copy): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = CW;
  c.height = CH;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = INK;
  ctx.fillRect(0, 0, CW, CH);
  ctx.direction = 'ltr';
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(242, 237, 227, 0.55)';
  ctx.font = `600 46px ${MONO}`;
  ctx.fillText(copy.product, CW / 2, 190);
  // The reward stamp.
  const cx = CW / 2;
  const cy = CH * 0.46;
  ctx.fillStyle = STAMP;
  ctx.beginPath();
  ctx.arc(cx, cy, 250, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = PAPER;
  ctx.lineWidth = 46;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 105, cy + 5);
  ctx.lineTo(cx - 25, cy + 85);
  ctx.lineTo(cx + 120, cy - 80);
  ctx.stroke();
  ctx.direction = copy.rtl ? 'rtl' : 'ltr';
  ctx.fillStyle = PAPER;
  ctx.font = `700 120px ${FONT}`;
  ctx.fillText(copy.reward, CW / 2, CH - 170, CW - 260);
  return c;
}

/** One rubber-stamp ink mark: a jagged disc with grain, the check left blank (paper shows through). */
function inkTexture(): HTMLCanvasElement {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = s;
  c.height = s;
  const ctx = c.getContext('2d')!;
  const rnd = seeded(23);
  ctx.fillStyle = STAMP;
  ctx.globalAlpha = 0.94;
  ctx.beginPath();
  const n = 64;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    const r = s * (0.45 + (rnd() - 0.5) * 0.025);
    const x = s / 2 + Math.cos(a) * r;
    const y = s / 2 + Math.sin(a) * r;
    if (i) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
  }
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'destination-out';
  // Inner dotted ring and the check, cut out of the ink.
  ctx.setLineDash([6, 22]);
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(s / 2, s / 2, s * 0.36, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.lineWidth = 46;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(s * 0.33, s * 0.51);
  ctx.lineTo(s * 0.44, s * 0.62);
  ctx.lineTo(s * 0.67, s * 0.37);
  ctx.stroke();
  // Grain: uneven ink.
  for (let i = 0; i < 260; i++) {
    ctx.globalAlpha = 0.15 + rnd() * 0.5;
    ctx.beginPath();
    ctx.arc(rnd() * s, rnd() * s, 1 + rnd() * 4, 0, Math.PI * 2);
    ctx.fill();
  }
  return c;
}

export async function mountHero(stage: HTMLElement): Promise<void> {
  const probe = document.createElement('canvas').getContext('webgl2');
  if (!probe) return;
  probe.getExtension('WEBGL_lose_context')?.loseContext();

  const copy = JSON.parse(stage.dataset.copy ?? '{}') as Copy;
  await Promise.allSettled([document.fonts.load(`700 118px ${FONT}`, copy.business), document.fonts.load(`400 58px ${FONT}`, copy.hello)]);

  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' });
  } catch {
    return;
  }
  const small = window.innerWidth < 900;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, small ? 1.25 : 1.75));
  renderer.shadowMap.enabled = !small;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.domElement.setAttribute('aria-hidden', 'true');
  stage.appendChild(renderer.domElement);

  const scene = new Scene();
  const camera = new PerspectiveCamera(30, 1, 0.1, 60);
  scene.add(new HemisphereLight(0xfff4e6, 0x4a3d30, 2.1));
  const sun = new DirectionalLight(0xffffff, 2.4);
  sun.position.set(-2.2, 6.5, 2.6);
  sun.castShadow = !small;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -3.5;
  sun.shadow.camera.right = 3.5;
  sun.shadow.camera.top = 3.5;
  sun.shadow.camera.bottom = -3.5;
  sun.shadow.bias = -0.0004;
  sun.shadow.radius = 6;
  scene.add(sun);
  // A soft key light that follows the pointer: the clearcoat catches it as a moving sheen.
  const key = new PointLight(0xffffff, 5, 14, 1.6);
  key.position.set(0, 2.6, 1.2);
  scene.add(key);

  const shadow = new ShadowMaterial();
  const dark = () => {
    const t = document.documentElement.dataset.theme;
    return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  };
  const shade = () => (shadow.opacity = dark() ? 0.5 : 0.17);
  shade();
  document.addEventListener('perkorva:theme', shade);
  const ground = new Mesh(new PlaneGeometry(30, 30).rotateX(-Math.PI / 2), shadow);
  ground.position.y = -0.16;
  ground.receiveShadow = true;
  ground.material.depthWrite = false;
  scene.add(ground);

  // root (pointer tilt) → pivot (lies the card flat, bobs, bumps) → card (flips) + tool
  const root = new Group();
  const pivot = new Group();
  pivot.rotation.x = -Math.PI / 2;
  root.rotation.y = copy.rtl ? 0.16 : -0.16;
  root.add(pivot);
  scene.add(root);
  const card = new Group();
  pivot.add(card);

  const shape = roundedRect(W, H, 0.17);
  const body = new Mesh(
    new ExtrudeGeometry(shape, { depth: T, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 12 }).translate(0, 0, -T / 2),
    new MeshStandardMaterial({ color: 0xeee6d6, roughness: 0.92 }),
  );
  body.castShadow = true;
  card.add(body);

  const base = paperBase();
  const frontCanvas = document.createElement('canvas');
  frontCanvas.width = CW;
  frontCanvas.height = CH;
  const fctx = frontCanvas.getContext('2d')!;
  drawFront(fctx, base, copy, 0);
  const frontTex = new CanvasTexture(frontCanvas);
  const backTex = new CanvasTexture(drawBack(copy));
  const inkTex = new CanvasTexture(inkTexture());
  for (const tex of [frontTex, backTex, inkTex]) {
    tex.colorSpace = SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  }

  const faceGeo = new ShapeGeometry(shape, 12);
  cardUv(faceGeo);
  const front = new Mesh(faceGeo, new MeshPhysicalMaterial({ map: frontTex, roughness: 0.8, clearcoat: 0.6, clearcoatRoughness: 0.25 }));
  front.position.z = FACE;
  front.receiveShadow = true;
  card.add(front);
  // The card flips about its long axis (X), so the back face is turned the same way to read upright.
  const backGeo = faceGeo.clone().rotateX(Math.PI);
  const back = new Mesh(backGeo, new MeshPhysicalMaterial({ map: backTex, roughness: 0.6, clearcoat: 0.6, clearcoatRoughness: 0.25 }));
  back.position.z = -FACE;
  card.add(back);

  // Ink marks, one per slot, hidden until stamped.
  const rnd = seeded(41);
  const marks = Array.from({ length: 8 }, (_, i) => {
    const mat = new MeshStandardMaterial({ map: inkTex, transparent: true, opacity: 0, depthWrite: false, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2 });
    const mark = new Mesh(new PlaneGeometry(SLOT_R * 2.45, SLOT_R * 2.45), mat);
    mark.position.set(slotX(i, copy.rtl) + (rnd() - 0.5) * 0.02, SLOT_Y + (rnd() - 0.5) * 0.02, FACE + 0.0015);
    mark.rotation.z = (rnd() - 0.5) * 0.7;
    mark.receiveShadow = true;
    card.add(mark);
    return { mesh: mark, mat, at: -1 };
  });

  // Cyan dots: a ring around each new stamp (12 per slot) and a burst at 8/8, all one InstancedMesh.
  const dots = new InstancedMesh(new SphereGeometry(0.018, 6, 4), new MeshBasicMaterial({ color: CYAN }), DOTS);
  dots.frustumCulled = false;
  card.add(dots);
  const dummy = new Object3D();
  const drnd = seeded(77);
  const burst = Array.from({ length: BURST_DOTS }, () => ({ a: drnd() * Math.PI * 2, v: 0.9 + drnd() * 1.3, up: 0.6 + drnd() * 0.9 }));
  const hideDot = (i: number) => {
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    dots.setMatrixAt(i, dummy.matrix);
  };
  const placeDot = (i: number, x: number, y: number, z: number, scale: number) => {
    dummy.position.set(x, y, z);
    dummy.scale.setScalar(scale);
    dummy.updateMatrix();
    dots.setMatrixAt(i, dummy.matrix);
  };
  // `t`: seconds since the first stamp's run-up (the timeline below); stamp j lands at j·STEP + 0.56·STEP.
  const drawDots = (t: number) => {
    for (let j = 0; j < 8; j++) {
      const age = t - (j + 0.56) * STEP;
      const live = age >= 0 && age < RING_TIME && t < 8 * STEP + AWAY;
      for (let k = 0; k < RING_DOTS; k++) {
        const i = j * RING_DOTS + k;
        if (!live) {
          hideDot(i);
          continue;
        }
        const m = age / RING_TIME;
        const r = lerp(SLOT_R * 1.1, SLOT_R * 2.3, ease.out(m));
        const a = (k / RING_DOTS) * Math.PI * 2;
        placeDot(i, slotX(j, copy.rtl) + Math.cos(a) * r, SLOT_Y + Math.sin(a) * r, FACE + 0.01, 1 - m);
      }
    }
    const age = t - 7.56 * STEP;
    for (let k = 0; k < BURST_DOTS; k++) {
      const i = 8 * RING_DOTS + k;
      if (age < 0 || age >= BURST_TIME) {
        hideDot(i);
        continue;
      }
      const b = burst[k]!;
      const m = age / BURST_TIME;
      const d = b.v * ease.out(m);
      placeDot(i, slotX(7, copy.rtl) + Math.cos(b.a) * d, SLOT_Y + Math.sin(b.a) * d * 0.7, FACE + 0.02 + b.up * age - 1.6 * age * age, 1.25 * (1 - m));
    }
    dots.instanceMatrix.needsUpdate = true;
  };

  // The rubber stamp: red rubber, dark block, turned wooden handle and knob. Its Z is "up" from the card.
  const tool = new Group();
  const wood = new MeshStandardMaterial({ color: 0xb98454, roughness: 0.55 });
  const parts: [BufferGeometry, MeshStandardMaterial, number][] = [
    [new CylinderGeometry(0.19, 0.19, 0.035, 48), new MeshStandardMaterial({ color: STAMP, roughness: 0.75 }), 0.0175],
    [new CylinderGeometry(0.215, 0.215, 0.1, 48), new MeshStandardMaterial({ color: 0x2b2118, roughness: 0.5 }), 0.085],
    [new CylinderGeometry(0.06, 0.085, 0.3, 32), wood, 0.285],
    [new SphereGeometry(0.115, 32, 20), wood, 0.48],
  ];
  for (const [g, mat, z] of parts) {
    const m = new Mesh(g.rotateX(Math.PI / 2), mat);
    m.position.z = z;
    m.castShadow = true;
    tool.add(m);
  }
  const rest = { x: (copy.rtl ? 1 : -1) * 1.42, y: 0.62, z: 0.92 };
  tool.position.set(rest.x, rest.y, FACE + rest.z);
  pivot.add(tool);

  const pose = { y: 0, z: 0, look: 0 };
  // Layout: fit the card (and the tool's travel) to the stage; on narrow mobile containers pull slightly
  // further back and aim slightly higher so the card sits comfortably below the corner seal & flips cleanly.
  function fit() {
    const w = stage.clientWidth;
    const h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    const narrow = w < 520;
    const hfov = 2 * Math.atan(Math.tan((camera.fov * Math.PI) / 360) * camera.aspect);
    const d = Math.max(4.05 / (2 * Math.tan(hfov / 2)), 3.4 / (2 * Math.tan((camera.fov * Math.PI) / 360))) + (narrow ? 1.45 : 0.75);
    pose.y = d * 0.83;
    pose.z = d * 0.56;
    pose.look = narrow ? 0.24 : 0.02;
    camera.updateProjectionMatrix();
  }
  fit();
  new ResizeObserver(fit).observe(stage);

  // Pointer tilt (mouse and pen, within ±8°) and the key light following the pointer; touch only floats idly.
  // A tap still advances the story.
  const tilt = { x: 0, y: 0, tx: 0, ty: 0 };
  const ptr = { x: 0, y: 0, tx: 0, ty: 0, seen: false };
  const clampTilt = (v: number) => Math.max(-TILT_MAX, Math.min(TILT_MAX, v));
  const updateTilt = (clientX: number, clientY: number) => {
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const px = Math.max(-1, Math.min(1, (clientX - (r.left + r.width / 2)) / (r.width / 2)));
    const py = Math.max(-1, Math.min(1, (clientY - (r.top + r.height / 2)) / (r.height / 2)));
    tilt.ty = clampTilt(px * TILT_MAX);
    tilt.tx = clampTilt(py * TILT_MAX * 0.6);
    ptr.tx = px;
    ptr.ty = py;
    ptr.seen = true;
  };
  window.addEventListener('pointermove', (e) => e.pointerType !== 'touch' && updateTilt(e.clientX, e.clientY), { passive: true });
  let dragStart: { x: number; y: number } | null = null;
  stage.addEventListener(
    'pointerdown',
    (e) => {
      dragStart = { x: e.clientX, y: e.clientY };
    },
    { passive: true },
  );

  // Timeline: 8 × stamp (1.05 s) → tool away → flip → hold → flip back → pause.
  const STEP = 1.05;
  const AWAY = 0.7;
  const FLIP = 1.25;
  const HOLD = 2.6;
  const PAUSE = 0.6;
  const LOOP = 0.4 + 8 * STEP + AWAY + FLIP + HOLD + FLIP + PAUSE;
  let count = 0;
  let bump = 0;
  let bumpV = 0;
  let last = performance.now();
  let clock = 0;

  const setCount = (n: number) => {
    if (n === count) return;
    count = n;
    drawFront(fctx, base, copy, n);
    frontTex.needsUpdate = true;
  };

  stage.addEventListener(
    'pointerup',
    (e) => {
      if (!dragStart) return;
      const dist = Math.hypot(e.clientX - dragStart.x, e.clientY - dragStart.y);
      dragStart = null;
      if (dist > 14) return;
      // Tap advances immediately to the next stamp drop or flips/resets the card.
      const tCur = clock - 0.4;
      if (tCur < 7 * STEP) {
        const nextSlot = tCur < 0 ? 0 : Math.floor(tCur / STEP) + 1;
        setCount(nextSlot);
        for (let j = 0; j < nextSlot; j++) {
          marks[j]!.mat.opacity = 0.96;
          marks[j]!.mesh.scale.setScalar(1);
        }
        clock = 0.4 + nextSlot * STEP + 0.25 * STEP;
        bumpV -= 0.45;
      } else if (tCur < 8 * STEP + AWAY) {
        setCount(8);
        for (const mk of marks) {
          mk.mat.opacity = 0.96;
          mk.mesh.scale.setScalar(1);
        }
        clock = 0.4 + 8 * STEP + AWAY;
        bumpV -= 0.5;
      } else if (tCur < 8 * STEP + AWAY + FLIP + HOLD) {
        clock = 0.4 + 8 * STEP + AWAY + FLIP + HOLD;
      } else {
        clock = 0.4 + 0.25 * STEP;
        setCount(0);
        for (const mk of marks) mk.mat.opacity = 0;
      }
    },
    { passive: true },
  );
  stage.addEventListener('pointercancel', () => {
    dragStart = null;
  });

  // Scroll-out: as the hero leaves (p: 0 → 1), the camera pulls back and the card turns toward edge-on.
  let onScreen = true;
  let leaving = 0;
  let out = 0;
  const readScroll = () => {
    const r = stage.getBoundingClientRect();
    leaving = clamp01(-r.top / Math.max(r.height, 1));
  };
  window.addEventListener('scroll', () => onScreen && readScroll(), { passive: true });
  readScroll();

  // Frame-time guard: if frames average over 20 ms, drop the pixel ratio by a quarter, once.
  let ema = 16;
  let frames = 0;
  let degraded = false;

  const frame = (now: number) => {
    const ms = now - last;
    const dt = Math.min(0.05, ms / 1000);
    last = now;
    if (++frames > 10) ema = ema * 0.9 + ms * 0.1;
    if (!degraded && frames > 70 && ema > 20) {
      degraded = true;
      renderer.setPixelRatio(renderer.getPixelRatio() * 0.75);
      fit();
    }
    clock = (clock + dt) % LOOP;
    let t = clock - 0.4;
    drawDots(t);

    // Stamping.
    let tx = rest.x;
    let ty = rest.y;
    let tz = rest.z;
    let squash = 1;
    let flip = 0;
    let lift = 0;
    if (t < 0) {
      setCount(0);
    } else if (t < 8 * STEP) {
      const i = Math.floor(t / STEP);
      const k = (t - i * STEP) / STEP;
      const from = i === 0 ? rest : { x: slotX(i - 1, copy.rtl), y: SLOT_Y, z: HOVER };
      const to = { x: slotX(i, copy.rtl), y: SLOT_Y };
      if (k < 0.4) {
        const m = ease.inOut(k / 0.4);
        tx = lerp(from.x, to.x, m);
        ty = lerp(from.y, to.y, m);
        tz = lerp(from.z, HOVER, m) + Math.sin(Math.PI * m) * 0.18;
      } else if (k < 0.56) {
        tx = to.x;
        ty = to.y;
        tz = lerp(HOVER, 0, ease.in((k - 0.4) / 0.16));
      } else if (k < 0.68) {
        tx = to.x;
        ty = to.y;
        tz = 0;
        squash = 0.93;
      } else {
        tx = to.x;
        ty = to.y;
        tz = lerp(0, HOVER, ease.out((k - 0.68) / 0.32));
      }
      // Impact: the mark appears, the card dips, the counter goes up.
      for (let j = 0; j < 8; j++) {
        const at = j * STEP + 0.56 * STEP;
        const mk = clamp01((t - at) / 0.12);
        marks[j]!.mat.opacity = t >= at ? 0.96 * mk : 0;
        marks[j]!.mesh.scale.setScalar(t >= at ? lerp(1.18, 1, ease.out(mk)) : 1);
      }
      if (k >= 0.56 && count < i + 1) {
        setCount(i + 1);
        bumpV -= 0.55;
      }
    } else {
      t -= 8 * STEP;
      const fromX = slotX(7, copy.rtl);
      if (t < AWAY) {
        const m = ease.inOut(t / AWAY);
        tx = lerp(fromX, rest.x, m);
        ty = lerp(SLOT_Y, rest.y, m);
        tz = lerp(HOVER, rest.z, m);
      } else {
        t -= AWAY;
        if (t < FLIP) {
          const m = ease.inOut(t / FLIP);
          flip = Math.PI * m;
          lift = Math.sin(Math.PI * m) * 0.95;
        } else if ((t -= FLIP) < HOLD) {
          flip = Math.PI;
        } else if ((t -= HOLD) < FLIP) {
          const m = ease.inOut(t / FLIP);
          flip = Math.PI + Math.PI * m;
          lift = Math.sin(Math.PI * m) * 0.95;
          if (m > 0.5) {
            setCount(0);
            for (const mk of marks) mk.mat.opacity = 0;
          }
        } else {
          setCount(0);
          for (const mk of marks) mk.mat.opacity = 0;
        }
      }
    }

    tool.position.set(tx, ty, FACE + tz);
    tool.scale.set(1, 1, squash);
    out += (leaving - out) * Math.min(1, dt * 6);
    card.rotation.x = flip + 0.5 * out;
    camera.position.set(0, pose.y * (1 + 0.35 * out), pose.z * (1 + 0.35 * out));
    camera.lookAt(0, pose.look, 0.12);

    // Spring for the card's dip under the stamp.
    bumpV += (-bump * 180 - bumpV * 14) * dt;
    bump += bumpV * dt;
    pivot.position.y = Math.sin(now / 1300) * 0.025 + bump * 0.05 + lift;

    if (!ptr.seen) {
      // No mouse yet (touch, or before the first move): a slow idle float.
      tilt.ty = Math.sin(now / 2400) * 0.05;
      tilt.tx = Math.sin(now / 3100) * 0.025;
    }
    tilt.x += (tilt.tx - tilt.x) * Math.min(1, dt * 4);
    tilt.y += (tilt.ty - tilt.y) * Math.min(1, dt * 4);
    root.rotation.x = tilt.x;
    root.rotation.y = (copy.rtl ? 0.16 : -0.16) + tilt.y;
    ptr.x += (ptr.tx - ptr.x) * Math.min(1, dt * 5);
    ptr.y += (ptr.ty - ptr.y) * Math.min(1, dt * 5);
    key.position.set(ptr.x * 2.2, 2.6, 1.2 + ptr.y * 1.4);

    renderer.render(scene, camera);
    if (!stage.hasAttribute('data-live')) stage.setAttribute('data-live', '');
  };

  // Render only while the hero is on screen and the tab is visible.
  const run = () => {
    const go = onScreen && document.visibilityState === 'visible';
    if (go) {
      last = performance.now();
      frames = 0;
      ema = 16;
    }
    renderer.setAnimationLoop(go ? frame : null);
  };
  new IntersectionObserver(([e]) => {
    onScreen = !!e?.isIntersecting;
    run();
  }).observe(stage);
  document.addEventListener('visibilitychange', run);
  run();
}
