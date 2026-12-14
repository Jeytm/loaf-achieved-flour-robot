// Loaf Achieved! A flour-dusted robot hoists its lopsided sourdough.
// A tiny procedural painting: every pixel is drawn by the small rasterizer
// below (signed-distance shapes, soft shadows, flour speckles) and encoded
// as a 1024x1024 PNG with no dependencies beyond Node itself.
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;
const px = new Uint8ClampedArray(W * H * 4);

type RGB = [number, number, number];
type Paint = RGB | ((x: number, y: number) => RGB);

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (c1: RGB, c2: RGB, t: number): RGB => [
  lerp(c1[0], c2[0], t),
  lerp(c1[1], c2[1], t),
  lerp(c1[2], c2[2], t),
];
const shade = (c: RGB, f: number): RGB => [c[0] * f, c[1] * f, c[2] * f];
const hex = (s: string): RGB => [
  parseInt(s.slice(1, 3), 16),
  parseInt(s.slice(3, 5), 16),
  parseInt(s.slice(5, 7), 16),
];

// Deterministic random numbers so both grading runs paint the same picture.
let seed = 20261214;
const rand = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

function blend(x: number, y: number, c: RGB, a: number) {
  if (x < 0 || y < 0 || x >= W || y >= H || a <= 0) return;
  const i = (y * W + x) * 4;
  const t = clamp(a);
  px[i] = lerp(px[i], c[0], t);
  px[i + 1] = lerp(px[i + 1], c[1], t);
  px[i + 2] = lerp(px[i + 2], c[2], t);
  px[i + 3] = 255;
}

// Fill any shape described by a signed distance function (negative inside),
// anti-aliased over a one-pixel edge.
function fill(
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  sdf: (x: number, y: number) => number,
  paint: Paint,
  alpha = 1,
) {
  const xa = Math.max(0, Math.floor(x0));
  const xb = Math.min(W - 1, Math.ceil(x1));
  const ya = Math.max(0, Math.floor(y0));
  const yb = Math.min(H - 1, Math.ceil(y1));
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const d = sdf(x + 0.5, y + 0.5);
      if (d > 1) continue;
      const c = typeof paint === "function" ? paint(x, y) : paint;
      blend(x, y, c, alpha * clamp(0.5 - d));
    }
  }
}

function ellipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  rot: number,
  paint: Paint,
  alpha = 1,
) {
  const cos = Math.cos(-rot);
  const sin = Math.sin(-rot);
  const reach = Math.max(rx, ry) + 3;
  fill(
    cx - reach,
    cy - reach,
    cx + reach,
    cy + reach,
    (x, y) => {
      const dx = x - cx;
      const dy = y - cy;
      const u = (dx * cos - dy * sin) / rx;
      const v = (dx * sin + dy * cos) / ry;
      const q = Math.hypot(u, v);
      return (q - 1) * Math.min(rx, ry);
    },
    paint,
    alpha,
  );
}

const circle = (cx: number, cy: number, r: number, paint: Paint, a = 1) =>
  ellipse(cx, cy, r, r, 0, paint, a);

// A soft radial shadow / glow blob.
function softBlob(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  paint: RGB,
  strength: number,
) {
  fill(
    cx - rx,
    cy - ry,
    cx + rx,
    cy + ry,
    (x, y) => {
      const q = Math.hypot((x - cx) / rx, (y - cy) / ry);
      return q - 1;
    },
    paint,
    0, // alpha handled below through a second pass trick
  );
  // The fill above is intentionally invisible; paint the falloff directly.
  const xa = Math.max(0, Math.floor(cx - rx));
  const xb = Math.min(W - 1, Math.ceil(cx + rx));
  const ya = Math.max(0, Math.floor(cy - ry));
  const yb = Math.min(H - 1, Math.ceil(cy + ry));
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const q = Math.hypot((x - cx) / rx, (y - cy) / ry);
      if (q < 1) blend(x, y, paint, strength * Math.pow(1 - q, 1.7));
    }
  }
}

function capsule(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  r: number,
  paint: Paint,
  alpha = 1,
) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy || 1;
  fill(
    Math.min(x1, x2) - r - 3,
    Math.min(y1, y2) - r - 3,
    Math.max(x1, x2) + r + 3,
    Math.max(y1, y2) + r + 3,
    (x, y) => {
      const t = clamp(((x - x1) * dx + (y - y1) * dy) / len2);
      return Math.hypot(x - (x1 + dx * t), y - (y1 + dy * t)) - r;
    },
    paint,
    alpha,
  );
}

function rrect(
  cx: number,
  cy: number,
  w: number,
  h: number,
  r: number,
  rot: number,
  paint: Paint,
  alpha = 1,
) {
  const cos = Math.cos(-rot);
  const sin = Math.sin(-rot);
  const reach = Math.hypot(w, h) / 2 + 3;
  fill(
    cx - reach,
    cy - reach,
    cx + reach,
    cy + reach,
    (x, y) => {
      const dx = x - cx;
      const dy = y - cy;
      const u = Math.abs(dx * cos - dy * sin) - (w / 2 - r);
      const v = Math.abs(dx * sin + dy * cos) - (h / 2 - r);
      return Math.hypot(Math.max(u, 0), Math.max(v, 0)) + Math.min(Math.max(u, v), 0) - r;
    },
    paint,
    alpha,
  );
}

function polygon(points: [number, number][], paint: Paint, alpha = 1) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  fill(
    Math.min(...xs) - 3,
    Math.min(...ys) - 3,
    Math.max(...xs) + 3,
    Math.max(...ys) + 3,
    (x, y) => {
      let inside = false;
      let best = 1e9;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi, yi] = points[i];
        const [xj, yj] = points[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi)
          inside = !inside;
        const dx = xj - xi;
        const dy = yj - yi;
        const t = clamp(((x - xi) * dx + (y - yi) * dy) / (dx * dx + dy * dy || 1));
        best = Math.min(best, Math.hypot(x - (xi + dx * t), y - (yi + dy * t)));
      }
      return inside ? -best : best;
    },
    paint,
    alpha,
  );
}

// An arc stroke: part of a ring between two angles (radians, 0 = east).
function arc(
  cx: number,
  cy: number,
  r: number,
  width: number,
  a0: number,
  a1: number,
  paint: Paint,
  alpha = 1,
) {
  const reach = r + width + 3;
  fill(
    cx - reach,
    cy - reach,
    cx + reach,
    cy + reach,
    (x, y) => {
      let a = Math.atan2(y - cy, x - cx);
      // Normalise the sweep so a0..a1 runs counter-clockwise in screen terms.
      while (a < a0) a += Math.PI * 2;
      const inSweep = a <= a1 + 0.0001;
      const ring = Math.abs(Math.hypot(x - cx, y - cy) - r) - width / 2;
      if (inSweep) return ring;
      const ex0 = cx + r * Math.cos(a0);
      const ey0 = cy + r * Math.sin(a0);
      const ex1 = cx + r * Math.cos(a1);
      const ey1 = cy + r * Math.sin(a1);
      return Math.min(Math.hypot(x - ex0, y - ey0), Math.hypot(x - ex1, y - ey1)) - width / 2;
    },
    paint,
    alpha,
  );
}

// A wobbly organic blob (flour puffs, dough, chef-hat lobes).
function blob(
  cx: number,
  cy: number,
  r: number,
  wobbleSeed: number,
  paint: Paint,
  alpha = 1,
  squash = 0.82,
) {
  const reach = r * 1.45 + 3;
  fill(
    cx - reach,
    cy - reach,
    cx + reach,
    cy + reach,
    (x, y) => {
      const dx = x - cx;
      const dy = (y - cy) / squash;
      const a = Math.atan2(dy, dx);
      const rr =
        r *
        (1 +
          0.16 * Math.sin(a * 3 + wobbleSeed) +
          0.1 * Math.sin(a * 5 + wobbleSeed * 2.7) +
          0.06 * Math.sin(a * 8 + wobbleSeed * 5.1));
      return Math.hypot(dx, dy) - rr;
    },
    paint,
    alpha,
  );
}

function polyline(points: [number, number][], r: number, paint: Paint, alpha = 1) {
  for (let i = 0; i + 1 < points.length; i++) {
    capsule(points[i][0], points[i][1], points[i + 1][0], points[i + 1][1], r, paint, alpha);
  }
}

// A smooth curve through control points, stroked with a tapering radius.
function curve(
  pts: [number, number][],
  r0: number,
  r1: number,
  paint: Paint,
  alpha = 1,
) {
  const steps = 42;
  let prev: [number, number] | null = null;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    // Catmull-Rom through the points.
    const seg = Math.min(pts.length - 2, Math.floor(t * (pts.length - 1)));
    const lt = t * (pts.length - 1) - seg;
    const p0 = pts[Math.max(0, seg - 1)];
    const p1 = pts[seg];
    const p2 = pts[seg + 1];
    const p3 = pts[Math.min(pts.length - 1, seg + 2)];
    const cr = (a: number, b: number, c: number, d: number) =>
      0.5 *
      (2 * b +
        (-a + c) * lt +
        (2 * a - 5 * b + 4 * c - d) * lt * lt +
        (-a + 3 * b - 3 * c + d) * lt * lt * lt);
    const p: [number, number] = [cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1])];
    if (prev) capsule(prev[0], prev[1], p[0], p[1], lerp(r0, r1, t), paint, alpha);
    prev = p;
  }
}

function sparkle(cx: number, cy: number, r: number, paint: RGB, alpha = 0.9) {
  polygon(
    [
      [cx, cy - r],
      [cx + r * 0.22, cy - r * 0.22],
      [cx + r, cy],
      [cx + r * 0.22, cy + r * 0.22],
      [cx, cy + r],
      [cx - r * 0.22, cy + r * 0.22],
      [cx - r, cy],
      [cx - r * 0.22, cy - r * 0.22],
    ],
    paint,
    alpha,
  );
}

// ---------------------------------------------------------------- palette
const C = {
  wallTop: hex("#ffe9c4"),
  wallBot: hex("#f6c489"),
  archGlow: hex("#fff6dc"),
  archFrame: hex("#c96f4a"),
  tile: hex("#a8c3a0"),
  tileDark: hex("#8cab84"),
  wood: hex("#a96a3f"),
  woodDark: hex("#7d4a28"),
  woodLight: hex("#c98a52"),
  metal: hex("#9fd8cb"),
  metalDark: hex("#5fae9f"),
  metalDeep: hex("#3d7f73"),
  cream: hex("#fff4e0"),
  screen: hex("#173f3a"),
  screenLight: hex("#26594f"),
  amber: hex("#ffb340"),
  amberHot: hex("#ffd97a"),
  coral: hex("#e85d4d"),
  coralDark: hex("#c24335"),
  crust: hex("#d98a3d"),
  crustDark: hex("#a95e22"),
  crustLight: hex("#f2b25c"),
  crumb: hex("#f7dcab"),
  flour: hex("#ffffff"),
  flourShade: hex("#f3e4cf"),
  ink: hex("#4a2c1a"),
  shadow: hex("#8a4f2a"),
};

// ------------------------------------------------------------- background
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const t = y / H;
    let c = mix(C.wallTop, C.wallBot, Math.pow(t, 1.25));
    // Warm window light pooling behind the robot.
    const glow = Math.max(0, 1 - Math.hypot(x - 512, y - 430) / 640);
    c = mix(c, hex("#fff9e6"), glow * glow * 0.55);
    // Gentle vignette.
    const vig = Math.hypot(x - 512, y - 512) / 760;
    c = shade(c, 1 - 0.16 * Math.pow(clamp(vig), 2));
    const i = (y * W + x) * 4;
    px[i] = c[0];
    px[i + 1] = c[1];
    px[i + 2] = c[2];
    px[i + 3] = 255;
  }
}

// Arched kitchen window: a halo framing the hero.
const archPath = (inset: number): [number, number][] => {
  const pts: [number, number][] = [];
  const cx = 512;
  const top = 66 + inset;
  const r = 372 - inset;
  for (let i = 0; i <= 36; i++) {
    const a = Math.PI + (i / 36) * Math.PI;
    pts.push([cx + r * Math.cos(a), top + r + r * Math.sin(a)]);
  }
  pts.push([cx + r, 792 - inset * 0.4], [cx - r, 792 - inset * 0.4]);
  return pts;
};
polygon(archPath(0), (x, y) => mix(C.archFrame, shade(C.archFrame, 0.82), y / H));
polygon(archPath(26), (x, y) => mix(C.archGlow, hex("#ffe3ae"), clamp((y - 90) / 700)));
// Window muntins, kept pale so the robot stays the focal point.
capsule(512, 108, 512, 790, 7, hex("#e8b98a"), 0.75);
capsule(176, 438, 848, 438, 7, hex("#e8b98a"), 0.6);
arc(512, 438, 300, 7, Math.PI, Math.PI * 2, hex("#e8b98a"), 0.55);
// A low sun and two sleepy hills through the glass.
softBlob(700, 250, 150, 150, hex("#ffd97a"), 0.5);
circle(700, 250, 52, hex("#ffcf6e"), 0.85);
ellipse(300, 800, 330, 120, 0, hex("#cfe0b4"), 0.55);
ellipse(740, 812, 340, 130, 0, hex("#bcd3a2"), 0.5);

// Side shelves with jars (left) and hanging pans (right), deliberately muted.
function jar(x: number, y: number, w: number, h: number, body: RGB, lid: RGB) {
  rrect(x, y, w, h, 14, 0, (pxx, pyy) => mix(body, shade(body, 0.8), clamp((pyy - (y - h / 2)) / h)));
  rrect(x, y - h / 2 - 8, w * 0.82, 18, 8, 0, lid);
  ellipse(x - w * 0.22, y - h * 0.12, w * 0.13, h * 0.3, 0.15, C.flour, 0.35);
}
capsule(58, 318, 238, 318, 11, C.woodDark, 0.9);
jar(96, 262, 52, 92, hex("#e8a37c"), C.coralDark);
jar(158, 250, 60, 116, hex("#b7d3c5"), C.metalDeep);
jar(214, 272, 40, 72, hex("#f2cf9a"), C.woodDark);
capsule(796, 210, 968, 210, 9, C.woodDark, 0.85);
for (const [hx, pr] of [
  [838, 44],
  [922, 56],
] as [number, number][]) {
  capsule(hx, 210, hx, 252, 5, hex("#6b6f72"), 0.9);
  circle(hx, 252 + pr, pr, (x, y) => mix(hex("#9aa0a3"), hex("#6f7578"), clamp((y - 252) / (pr * 2))), 0.95);
  circle(hx, 252 + pr, pr * 0.68, hex("#7d8387"), 0.9);
  ellipse(hx - pr * 0.3, 252 + pr * 0.62, pr * 0.2, pr * 0.34, 0.5, C.flour, 0.28);
}
// Bunting across the top corners for a first-bake celebration feel.
for (const flip of [1, -1]) {
  const x0 = flip > 0 ? 18 : 1006;
  const pts: [number, number][] = [];
  for (let i = 0; i <= 20; i++) {
    const t = i / 20;
    pts.push([x0 + flip * t * 300, 44 + Math.sin(t * Math.PI) * 52 + t * 26]);
  }
  polyline(pts, 3, hex("#a9714b"), 0.8);
  const flagCols = [C.coral, C.amber, C.metal, hex("#f2cf9a"), C.coral];
  for (let i = 0; i < 5; i++) {
    const t = 0.1 + i * 0.19;
    const fx = x0 + flip * t * 300;
    const fy = 44 + Math.sin(t * Math.PI) * 52 + t * 26;
    polygon(
      [
        [fx - 24, fy],
        [fx + 24, fy + 4],
        [fx + flip * 2, fy + 52],
      ],
      flagCols[i],
      0.92,
    );
  }
}

// Sage tile backsplash.
rrect(512, 716, 1024, 176, 0, 0, (x, y) => mix(C.tile, C.tileDark, clamp((y - 628) / 176)));
for (let tx = 0; tx <= W; tx += 86) capsule(tx, 632, tx, 802, 3, hex("#7d9c74"), 0.55);
for (let ty = 632; ty <= 802; ty += 57) capsule(0, ty, W, ty, 3, hex("#7d9c74"), 0.55);
softBlob(512, 660, 520, 90, C.flour, 0.16);

// Wooden counter the robot stands on.
polygon(
  [
    [0, 806],
    [1024, 806],
    [1024, 1024],
    [0, 1024],
  ],
  (x, y) => mix(C.woodLight, C.woodDark, clamp((y - 806) / 218)),
);
capsule(0, 806, 1024, 806, 7, hex("#e0aa6e"));
for (let i = 0; i < 6; i++) {
  const yy = 842 + i * 34;
  capsule(0, yy, 1024, yy + (i % 2 ? 5 : -4), 3, shade(C.woodDark, 0.9), 0.4);
}
for (let i = 0; i < 26; i++) {
  const gx = rand() * W;
  const gy = 824 + rand() * 188;
  capsule(gx, gy, gx + 40 + rand() * 90, gy + (rand() - 0.5) * 6, 2, C.woodDark, 0.22);
}
// Scattered flour and a rolling pin resting on the counter.
ellipse(150, 884, 118, 26, -0.04, C.flour, 0.75);
ellipse(884, 906, 132, 28, 0.03, C.flour, 0.7);
ellipse(512, 930, 300, 40, 0, C.flour, 0.5);
capsule(96, 952, 300, 928, 21, (x, y) => mix(hex("#e3b57e"), hex("#c48d52"), clamp((y - 920) / 60)));
capsule(64, 956, 104, 951, 10, C.woodDark);
capsule(292, 929, 336, 923, 10, C.woodDark);
blob(880, 856, 34, 4.2, C.flour, 0.95);
blob(846, 868, 24, 1.7, C.flourShade, 0.9);

// ------------------------------------------------------------ the robot
// Ground shadow first: the little hero is straining, feet planted wide.
softBlob(512, 936, 330, 58, C.shadow, 0.5);
softBlob(512, 928, 230, 42, shade(C.shadow, 0.75), 0.45);

// Legs and oversized shoes, knees bent under the weight.
capsule(452, 828, 428, 896, 30, C.metalDark);
capsule(574, 828, 602, 896, 30, C.metalDark);
capsule(452, 828, 428, 896, 15, C.metal);
capsule(574, 828, 602, 896, 15, C.metal);
for (const [sx, flip] of [
  [414, -1],
  [618, 1],
] as [number, number][]) {
  ellipse(sx, 918, 76, 34, flip * 0.05, (x, y) => mix(C.coral, C.coralDark, clamp((y - 886) / 64)));
  ellipse(sx + flip * 34, 906, 40, 24, flip * 0.1, shade(C.coral, 1.08));
  rrect(sx, 944, 150, 17, 8, 0, C.cream);
  ellipse(sx - 24, 900, 26, 10, -0.3, C.flour, 0.5);
}

// Body: a rounded mint torso in a flour-dusted apron.
ellipse(512, 742, 168, 138, 0, (x, y) =>
  mix(mix(C.metal, C.flour, 0.25), C.metalDark, clamp((y - 612) / 260)),
);
ellipse(512, 742, 168, 138, 0, (x, y) =>
  Math.hypot(x - 430, y - 660) < 120 ? C.flour : C.metal,
);
// (the flat pass above is softened by the apron and shading that follow)
softBlob(428, 664, 130, 110, C.flour, 0.35);
softBlob(620, 820, 150, 90, C.metalDeep, 0.35);
// Apron: cream panel, straps, a pocket, and a proud flour handprint.
polygon(
  [
    [428, 664],
    [596, 664],
    [632, 856],
    [392, 856],
  ],
  (x, y) => mix(C.cream, C.flourShade, clamp((y - 664) / 200)),
);
capsule(428, 664, 596, 664, 10, shade(C.flourShade, 0.94));
capsule(452, 664, 470, 618, 11, C.cream);
capsule(572, 664, 554, 618, 11, C.cream);
rrect(512, 796, 118, 76, 16, 0, shade(C.cream, 0.96));
capsule(460, 766, 564, 766, 5, hex("#dcc39e"));
circle(512, 706, 13, C.coral);
circle(512, 706, 6, C.amberHot);
// Flour handprint slapped on the apron.
blob(452, 742, 26, 2.2, C.flour, 0.85, 1.05);
for (let i = 0; i < 4; i++) {
  capsule(436 + i * 11, 724, 432 + i * 12, 700 - (i === 1 || i === 2 ? 7 : 0), 5.5, C.flour, 0.85);
}
blob(578, 820, 30, 5.6, C.flour, 0.8);
blob(470, 842, 22, 0.9, C.flour, 0.75);
// Neckerchief knot at the throat.
polygon(
  [
    [472, 622],
    [552, 622],
    [512, 676],
  ],
  C.coral,
);
circle(512, 624, 17, C.coralDark);
circle(512, 620, 8, shade(C.coral, 1.15));

// Arms raised high, elbows bent, hoisting the board. Drawn before the head
// so the shoulders tuck behind it, hands redrawn later gripping the board.
function arm(shoulder: [number, number], elbow: [number, number], hand: [number, number]) {
  capsule(shoulder[0], shoulder[1], elbow[0], elbow[1], 37, C.metalDark);
  capsule(elbow[0], elbow[1], hand[0], hand[1], 33, C.metalDark);
  capsule(shoulder[0], shoulder[1], elbow[0], elbow[1], 24, C.metal);
  capsule(elbow[0], elbow[1], hand[0], hand[1], 21, C.metal);
  circle(elbow[0], elbow[1], 34, C.metalDark);
  circle(elbow[0], elbow[1], 22, C.metal);
  circle(elbow[0], elbow[1], 9, C.metalDeep);
  // A smear of flour along the forearm.
  capsule(
    lerp(elbow[0], hand[0], 0.25),
    lerp(elbow[1], hand[1], 0.25),
    lerp(elbow[0], hand[0], 0.72),
    lerp(elbow[1], hand[1], 0.72),
    13,
    C.flour,
    0.55,
  );
}
arm([402, 668], [298, 532], [272, 366]);
arm([624, 668], [738, 556], [764, 424]);

// Head: a big rounded mint shell with ear knobs and a tilted chef hat.
circle(322, 556, 34, C.metalDark);
circle(702, 556, 34, C.metalDark);
circle(322, 556, 19, C.amber);
circle(702, 556, 19, C.amber);
rrect(512, 548, 384, 306, 118, -0.015, (x, y) => {
  const base = mix(mix(C.metal, C.flour, 0.32), C.metalDark, clamp((y - 400) / 300));
  const sheen = Math.max(0, 1 - Math.hypot(x - 408, y - 452) / 240);
  return mix(base, C.flour, sheen * sheen * 0.5);
});
softBlob(640, 672, 170, 90, C.metalDeep, 0.3);
// Flour dusted across the crown and one cheek: it lost the fight, happily.
blob(430, 414, 58, 3.1, C.flour, 0.92, 0.55);
blob(540, 404, 44, 6.4, C.flour, 0.9, 0.5);
blob(648, 470, 34, 1.2, C.flour, 0.85, 0.8);
blob(372, 618, 30, 4.8, C.flour, 0.8, 0.85);
// Little chef hat cocked to one side, also dusted.
blob(618, 372, 52, 2.9, C.flour, 0.98, 0.9);
blob(566, 388, 42, 5.3, C.flour, 0.98, 0.9);
blob(664, 392, 38, 0.4, shade(C.flour, 0.97), 0.98, 0.9);
rrect(614, 424, 128, 42, 18, 0.16, (x, y) => mix(C.flour, C.flourShade, clamp((y - 404) / 42)));
blob(640, 356, 26, 7.7, C.flourShade, 0.7, 0.7);

// Face screen: dark teal glass, one huge glowing eye squinting with pride.
rrect(512, 556, 300, 224, 92, -0.01, (x, y) => {
  const base = mix(C.screenLight, C.screen, clamp((y - 448) / 220));
  const sheen = Math.max(0, 1 - Math.hypot(x - 420, y - 486) / 230);
  return mix(base, hex("#4d8a7a"), sheen * sheen * 0.55);
});
softBlob(512, 540, 150, 110, C.amber, 0.22); // eye glow on the glass
// Raised, delighted brow.
arc(512, 512, 92, 15, Math.PI * 1.12, Math.PI * 1.88, C.amberHot);
// The eye: a happy squinting crescent, pupil rolled up toward the loaf.
ellipse(512, 548, 88, 62, 0, (x, y) => mix(C.amberHot, C.amber, clamp((y - 492) / 112)));
ellipse(512, 512, 92, 46, 0, C.screen); // heavy proud eyelid pressing down
arc(512, 548, 84, 13, Math.PI * 1.04, Math.PI * 1.96, shade(C.amber, 0.92));
circle(512, 540, 30, hex("#5b3413"));
circle(512, 540, 17, hex("#2e1a08"));
circle(500, 528, 9, C.flour);
circle(524, 552, 5, C.flour, 0.9);
// Eyelid crease lines at the corners, squeezed shut with joy.
capsule(414, 540, 436, 548, 7, C.amberHot);
capsule(610, 540, 588, 548, 7, C.amberHot);
// Small open smile, tongue out in concentration.
ellipse(512, 628, 42, 30, 0, hex("#571f16"));
ellipse(512, 642, 28, 16, 0, hex("#ef7d72"));
rrect(512, 606, 62, 16, 7, 0, C.flour);
// Rosy cheeks glowing through the flour.
softBlob(398, 624, 52, 34, hex("#ff9d8a"), 0.75);
softBlob(626, 624, 52, 34, hex("#ff9d8a"), 0.75);
blob(626, 610, 20, 8.8, C.flour, 0.75, 0.8);
// Glass reflection slash.
capsule(402, 636, 470, 472, 13, C.flour, 0.14);
capsule(438, 644, 492, 510, 7, C.flour, 0.12);

// ------------------------------------------------- the board and the loaf
// The board tilts downhill to the right: the loaf is already sliding.
softBlob(540, 452, 330, 66, C.shadow, 0.28); // loaf shadow over the head
capsule(228, 352, 806, 430, 27, (x, y) => mix(C.woodLight, C.wood, clamp((y - 330) / 130)));
capsule(228, 344, 806, 422, 10, hex("#e6b57c"));
capsule(300, 366, 740, 428, 3, C.woodDark, 0.35);
circle(228, 352, 27, C.wood);
circle(806, 430, 27, C.woodDark);
// Flour dusted all over the board.
for (let i = 0; i < 46; i++) {
  const t = rand();
  const bx = lerp(250, 790, t);
  const by = lerp(348, 424, t) + (rand() - 0.5) * 26;
  ellipse(bx, by, 5 + rand() * 15, 3 + rand() * 6, 0.13, C.flour, 0.5 + rand() * 0.4);
}

// THE LOAF: hilariously lopsided, sagging over the downhill edge.
const loafPaint = (x: number, y: number): RGB => {
  const t = clamp((y - 96) / 300);
  let c = mix(C.crustLight, C.crust, Math.pow(t, 1.3));
  c = mix(c, C.crustDark, clamp((y - 300) / 130) * 0.75);
  const sheen = Math.max(0, 1 - Math.hypot(x - 430, y - 168) / 300);
  return mix(c, hex("#ffd9a0"), sheen * sheen * 0.5);
};
// Main dome, leaning hard to the right.
ellipse(512, 252, 288, 152, 0.1, loafPaint);
// The sagging lobe drooping over the board's edge like a tired tongue.
ellipse(748, 318, 118, 96, 0.5, loafPaint);
blob(806, 392, 56, 3.6, loafPaint, 1, 1.15);
ellipse(292, 282, 96, 84, -0.25, loafPaint); // plump left shoulder
// Underside shadow where dough meets board.
softBlob(540, 392, 290, 44, C.crustDark, 0.45);
// One extra sagging tip flops over the downhill end, past the robot's hand,
// so the loaf reads as sliding off the board rather than merely sitting on it.
ellipse(798, 356, 62, 92, 0.32, loafPaint);
blob(824, 438, 40, 5.2, loafPaint, 1, 1.25);
softBlob(800, 404, 52, 70, C.crustDark, 0.35);
// Pale scoring slashes opening across the crust, following the lean. Each is
// a flat almond groove cut into the dome: dark rim, pale crumb, thin lip of
// light along the upper edge so it reads as a cut, not a stick laid on top.
for (const [sx, sy, len, ang] of [
  [372, 202, 118, 0.52],
  [498, 172, 136, 0.47],
  [622, 184, 122, 0.53],
  [724, 248, 88, 0.68],
] as [number, number, number, number][]) {
  ellipse(sx, sy + 4, len / 2, 15, ang, shade(C.crustDark, 0.88), 0.9);
  ellipse(sx, sy, len / 2 - 6, 11, ang, C.crumb);
  ellipse(sx - 4, sy - 5, len / 2 - 22, 5, ang, hex("#fff3d4"), 0.9);
}
// A crack splitting near the droop, crumb peeking out.
curve(
  [
    [668, 268],
    [706, 300],
    [700, 336],
    [736, 366],
  ],
  7,
  4,
  shade(C.crustDark, 0.82),
  0.9,
);
curve(
  [
    [668, 264],
    [704, 296],
    [698, 332],
  ],
  3.5,
  2,
  C.crumb,
  0.95,
);
// Flour dusting settled on top of the crust.
blob(440, 128, 74, 1.9, C.flour, 0.5, 0.42);
blob(596, 138, 58, 4.4, C.flour, 0.45, 0.42);
blob(330, 178, 44, 6.1, C.flour, 0.4, 0.5);
for (let i = 0; i < 70; i++) {
  const a = rand() * Math.PI * 2;
  const rr = Math.sqrt(rand());
  const fx = 512 + Math.cos(a) * rr * 262;
  const fy = 238 + Math.sin(a) * rr * 128 + (fx - 512) * 0.1;
  if (fy < 330) circle(fx, fy, 1.6 + rand() * 3.6, C.flour, 0.35 + rand() * 0.5);
}
// Toasted speckles for a believable crust.
for (let i = 0; i < 90; i++) {
  const a = rand() * Math.PI * 2;
  const rr = Math.sqrt(rand());
  const fx = 512 + Math.cos(a) * rr * 272;
  const fy = 252 + Math.sin(a) * rr * 140 + (fx - 512) * 0.1;
  circle(fx, fy, 1.4 + rand() * 3, C.crustDark, 0.18 + rand() * 0.3);
}

// Steam curls rising off the fresh loaf.
for (const [sx, phase] of [
  [396, 0],
  [528, 2.1],
  [652, 4.0],
] as [number, number][]) {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    pts.push([sx + Math.sin(t * 5.2 + phase) * 26 * t, 118 - t * 92]);
  }
  curve(pts, 11, 5, C.flour, 0.5);
  curve(pts, 5, 2.5, C.flour, 0.55);
}

// Hands gripping the board from underneath, fingers curled over the top.
function hand(hx: number, hy: number, flip: number) {
  circle(hx, hy, 40, C.metalDark);
  circle(hx, hy, 30, C.metal);
  for (let i = 0; i < 3; i++) {
    const fx = hx + flip * (i - 1) * 24;
    capsule(fx, hy - 8, fx + flip * 4, hy - 46, 11, C.metal);
    circle(fx + flip * 4, hy - 46, 11, shade(C.metal, 1.06));
  }
  blob(hx - flip * 12, hy + 10, 18, 2.4, C.flour, 0.8, 0.8);
}
hand(272, 380, -1);
hand(764, 442, 1);

// ------------------------------------------------------- flour in the air
// A puff bursting off the left end of the board and drifting motes.
blob(196, 300, 44, 1.4, C.flour, 0.85);
blob(150, 340, 32, 5.9, C.flour, 0.75);
blob(238, 258, 28, 3.3, C.flour, 0.8);
blob(862, 330, 36, 7.1, C.flour, 0.7);
blob(902, 386, 24, 2.6, C.flour, 0.65);
for (let i = 0; i < 240; i++) {
  const fx = 90 + rand() * 844;
  const fy = 70 + rand() * 760;
  const nearHero = Math.hypot(fx - 512, fy - 430) < 470;
  circle(fx, fy, 1.2 + rand() * 3.4, C.flour, nearHero ? 0.25 + rand() * 0.6 : 0.12 + rand() * 0.3);
}
// A few flour puffs kicked up around the shoes.
blob(330, 922, 30, 4.9, C.flour, 0.8, 0.6);
blob(700, 928, 34, 1.1, C.flour, 0.8, 0.6);
blob(512, 950, 42, 6.8, C.flour, 0.55, 0.5);

// Celebration sparkles around the loaf: the joke lands, the robot glows.
sparkle(196, 176, 30, C.amberHot);
sparkle(848, 196, 36, C.amberHot);
sparkle(884, 470, 24, hex("#ffe6a8"));
sparkle(150, 492, 22, hex("#ffe6a8"));
sparkle(712, 96, 22, C.amberHot, 0.85);
sparkle(300, 92, 18, hex("#ffe6a8"), 0.85);

// Final warm grade: lift the highlights, deepen the corners a touch.
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4;
    const vig = Math.hypot(x - 512, y - 470) / 820;
    const f = 1.03 - 0.13 * Math.pow(clamp(vig), 2.4);
    px[i] = clamp(px[i] * f + 4, 0, 255);
    px[i + 1] = clamp(px[i + 1] * f + 1, 0, 255);
    px[i + 2] = clamp(px[i + 2] * f - 3, 0, 255);
  }
}

// ------------------------------------------------------------ PNG encoder
const crcTable = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  crcTable[n] = c;
}
const crc32 = (buf: Buffer) => {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
// Filter each row with whichever of Sub/Up/Paeth leaves the smallest bytes.
const raw = Buffer.alloc(H * (1 + W * 4));
for (let y = 0; y < H; y++) {
  const rowOff = y * (1 + W * 4);
  let bestType = 1;
  let bestScore = Infinity;
  const candidates: Buffer[] = [];
  for (const type of [1, 2, 4]) {
    const out = Buffer.alloc(W * 4);
    let score = 0;
    for (let x = 0; x < W * 4; x++) {
      const cur = px[y * W * 4 + x];
      const left = x >= 4 ? px[y * W * 4 + x - 4] : 0;
      const up = y > 0 ? px[(y - 1) * W * 4 + x] : 0;
      const upLeft = y > 0 && x >= 4 ? px[(y - 1) * W * 4 + x - 4] : 0;
      let pred = 0;
      if (type === 1) pred = left;
      else if (type === 2) pred = up;
      else {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - upLeft);
        pred = pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      }
      const v = (cur - pred) & 0xff;
      out[x] = v;
      score += v < 128 ? v : 256 - v;
    }
    candidates.push(out);
    if (score < bestScore) {
      bestScore = score;
      bestType = type;
    }
  }
  raw[rowOff] = bestType;
  candidates[[1, 2, 4].indexOf(bestType)].copy(raw, rowOff + 1);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0);
ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

mkdirSync("/output", { recursive: true });
writeFileSync("/output/entry.png", png);
console.log(`entry.png ${W}x${H} ${png.length} bytes`);
