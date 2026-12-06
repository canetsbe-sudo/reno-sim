// Glue between the procedural textures and the isometric renderer: caches textures per
// finish, maps them onto floor and wall planes, and paints light and shadow in room
// (world) space so everything turns with the camera.
import { ROOM_D, ROOM_W, type Finish, type WallSide } from '../data';
import { dryRot, oldWiring, peelingPaint, rustyLine, saltRust, termites, waterStain } from './damage';
import { checkerTile, oldCarpet, oldLino, slate, subfloor, terracotta } from './floors';
import { hexRgb } from './noise';
import { drywall, floralPaper, shiplap, stripePaper } from './walls';
import { brushedSteel, butcherBlock, castIron, concrete, enamel, laminate, marble, oldLaminate, paintedPanel, terrazzo, wallTile, woodGrain, type TileKind } from './materials';
import { PX, grimeLayer, makeCanvas, paintMold, paintedWall, woodPlanks, type GrimeKind } from './surfaces';

export type Pt = [number, number];
// Room (world) point to screen, for the current camera view.
export type Project = (x: number, y: number, z?: number) => Pt;

const cache = new Map<string, HTMLCanvasElement>();
function cached(key: string, make: () => HTMLCanvasElement): HTMLCanvasElement {
  let c = cache.get(key);
  if (!c) {
    c = make();
    cache.set(key, c);
  }
  return c;
}
// For other art modules that paint their own textures.
export const texture = cached;

const mix = (hex: string, to: number, amt: number) => {
  const [r, g, b] = hexRgb(hex).map((c) => Math.round(c + (to - c) * amt));
  return '#' + ((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1);
};

// Draw in a plane's own pixel space: `o` is the plane's origin on screen, `ax` and `ay`
// are one world unit along its texture axes.
export function onPlane(ctx: CanvasRenderingContext2D, o: Pt, ax: Pt, ay: Pt, fn: () => void) {
  ctx.save();
  ctx.transform((ax[0] - o[0]) / PX, (ax[1] - o[1]) / PX, (ay[0] - o[0]) / PX, (ay[1] - o[1]) / PX, o[0], o[1]);
  fn();
  ctx.restore();
}

export const onFloor = (ctx: CanvasRenderingContext2D, P: Project, fn: () => void) => onPlane(ctx, P(0, 0), P(1, 0), P(0, 1), fn);

const wallXY = (wall: WallSide, u: number): Pt => (wall === 'back' ? [u, 0] : wall === 'front' ? [u, ROOM_D] : wall === 'left' ? [0, u] : [ROOM_W, u]);
export const wallLen = (wall: WallSide) => (wall === 'back' || wall === 'front' ? ROOM_W : ROOM_D);

// Wall plane: x runs along the wall, y runs down from the top.
export function onWall(ctx: CanvasRenderingContext2D, P: Project, wall: WallSide, wallH: number, fn: () => void) {
  const a = wallXY(wall, 0);
  const b = wallXY(wall, 1);
  onPlane(ctx, P(a[0], a[1], wallH), P(b[0], b[1], wallH), P(a[0], a[1], wallH - 1), fn);
}

// ---- Floor ----

function floorBase(f: Finish): HTMLCanvasElement {
  return cached(`floor:${f.id}`, () => {
    const accent = f.accent ?? f.color;
    switch (f.id) {
      case 'floor-terracotta':
        return terracotta(ROOM_W, ROOM_D, f.color, accent);
      case 'floor-slate':
        return slate(ROOM_W, ROOM_D, f.color);
      case 'floor-old-lino':
        return oldLino(ROOM_W, ROOM_D, f.color, accent);
      case 'floor-old-carpet':
        return oldCarpet(ROOM_W, ROOM_D, f.color, accent);
      case 'floor-subfloor':
        return subfloor(ROOM_W, ROOM_D, f.color, accent);
    }
    if (f.pattern === 'checker') return checkerTile(ROOM_W, ROOM_D, f.color, accent);
    if (f.pattern === 'tile') return terracotta(ROOM_W, ROOM_D, f.color, accent);
    if (f.pattern === 'speckle') return oldLino(ROOM_W, ROOM_D, f.color, accent);
    if (f.pattern === 'planks') {
      // Vinyl planks are wider and flatter than real boards.
      const vinyl = f.id === 'floor-vinyl';
      return woodPlanks(ROOM_W, ROOM_D, { light: mix(f.color, 255, 0.12), dark: mix(accent, 0, vinyl ? 0.18 : 0.32), plankW: vinyl ? 0.34 : 0.25, seed: f.id.length * 7919 });
    }
    return paintedWall(ROOM_W, ROOM_D, { color: f.color });
  });
}

// How far each kind of trouble has got, by issue id: 1 is a first hint, 2 is the full
// thing. Anything missing is not showing.
export type Damage = Record<string, number>;

const copy = (src: HTMLCanvasElement) => {
  const c = makeCanvas(src.width, src.height);
  c.getContext('2d')!.drawImage(src, 0, 0);
  return c;
};

const key = (d: Damage, ids: string[]) => ids.map((id) => d[id] ?? 0).join('');

// Where trouble under the floor shows, as [x, y, width, depth] in room tiles.
const FLOOR_SPOTS: Record<string, [number, number, number, number]> = {
  'dry-rot': [2.3, 1.2, 1.4, 1],
  termites: [5.5, 3.6, 1.4, 1],
  'rusty-water-line': [4.6, 2.3, 1.4, 1],
};

export function floorTexture(f: Finish, dmg: Damage = {}): HTMLCanvasElement {
  const ids = Object.keys(FLOOR_SPOTS);
  const k = key(dmg, ids);
  if (!/[^0]/.test(k)) return floorBase(f);
  return cached(`floor:${f.id}:${k}`, () => {
    const c = copy(floorBase(f));
    const at = (id: string) => FLOOR_SPOTS[id].map((n) => n * PX) as [number, number, number, number];
    if (dmg['dry-rot']) dryRot(c, ...at('dry-rot'));
    if (dmg.termites) termites(c, ...at('termites'));
    if (dmg['rusty-water-line']) rustyLine(c, ...at('rusty-water-line'));
    return c;
  });
}

// ---- Walls ----

const WALL_SEED: Record<WallSide, number> = { back: 31, left: 62, front: 93, right: 124 };

function wallBase(f: Finish, wall: WallSide, wallH: number): HTMLCanvasElement {
  return cached(`wall:${f.id}:${wall}`, () => {
    const len = wallLen(wall);
    const accent = f.accent ?? f.color;
    if (f.id === 'wall-drywall') return drywall(len, wallH, f.color);
    if (f.pattern === 'stripes') return stripePaper(len, wallH, f.color, accent);
    if (f.pattern === 'planks') return shiplap(len, wallH, f.color, accent);
    if (f.pattern === 'floral') return floralPaper(len, wallH, f.color, accent, WALL_SEED[wall]);
    return paintedWall(len, wallH, { color: f.color, grime: f.old ? 0.8 : 0, seed: WALL_SEED[wall] });
  });
}

// Which wall each kind of trouble shows on, how far along it, and how high.
const WALL_SPOTS: Record<string, { wall: WallSide; u: number; z: number }> = {
  'water-damage': { wall: 'back', u: 5.5, z: 2.3 },
  mold: { wall: 'left', u: 1.45, z: 1.75 },
  'peeling-paint': { wall: 'back', u: 2.4, z: 1.45 },
  // Low on the wall, under the sill, where rust rings actually form.
  'salt-rust': { wall: 'left', u: 4.5, z: 1.05 },
  'old-wiring': { wall: 'back', u: 7.3, z: 1.3 },
};

export function wallTexture(f: Finish, wall: WallSide, wallH: number, dmg: Damage = {}): HTMLCanvasElement {
  const ids = Object.keys(WALL_SPOTS).filter((id) => WALL_SPOTS[id].wall === wall);
  const k = key(dmg, ids);
  if (!/[^0]/.test(k)) return wallBase(f, wall, wallH);
  return cached(`wall:${f.id}:${wall}:${k}`, () => {
    const c = copy(wallBase(f, wall, wallH));
    const lvl = (id: string) => (WALL_SPOTS[id].wall === wall ? (dmg[id] ?? 0) : 0);
    const x = (id: string) => WALL_SPOTS[id].u * PX;
    const y = (id: string) => (wallH - WALL_SPOTS[id].z) * PX;
    if (lvl('water-damage')) waterStain(c, x('water-damage'), y('water-damage'), (lvl('water-damage') > 1 ? 0.6 : 0.34) * PX, lvl('water-damage') > 1);
    if (lvl('peeling-paint')) peelingPaint(c, x('peeling-paint'), y('peeling-paint'), (lvl('peeling-paint') > 1 ? 0.75 : 0.4) * PX, lvl('peeling-paint') > 1);
    if (lvl('salt-rust')) saltRust(c, x('salt-rust'), y('salt-rust'), 0.34 * PX, lvl('salt-rust') > 1);
    if (lvl('mold') === 1) paintMold(c, x('mold'), y('mold') - 0.35 * PX, 0.26 * PX, 5);
    if (lvl('mold') > 1) {
      paintMold(c, x('mold'), y('mold'), 0.62 * PX, 5);
      paintMold(c, x('mold') + 0.75 * PX, y('mold') + 0.55 * PX, 0.34 * PX, 8);
    }
    // Wiring only shows once the wall has been opened up.
    if (lvl('old-wiring') > 1) oldWiring(c, x('old-wiring'), y('old-wiring'), 0.55 * PX, 0.7 * PX);
    return c;
  });
}

// ---- Light ----

// The sun sits behind the back-left corner, so it comes in through back and left windows.
// A point z units up a wall lands SUN[0] * z across and SUN[1] * z into the room.
export const SUN: Pt = [0.5, 1.05];

// The sun as it stands for the current lighting mood: lower in the sky reaches further.
let sun: Pt = SUN;

export interface Mood {
  sun: string; // r,g,b of direct light
  power: number; // strength of the sun pools
  reach: number; // how far the low sun throws light and shadow
  wash?: string; // colour laid over the whole room
  lamp: number; // how much lamps and fires add
  glass: string; // sky seen through the windows
  tube?: boolean; // a cold ceiling tube instead of anything nice
}

const MOODS: Record<string, Mood> = {
  'light-daylight': { sun: '255,246,226', power: 1, reach: 1, lamp: 0.25, glass: '#bfe0f2' },
  'light-warm': { sun: '255,206,132', power: 1.25, reach: 1.3, wash: 'rgba(255,176,84,0.13)', lamp: 0.6, glass: '#f6dfae' },
  'light-dusk': { sun: '255,138,84', power: 1.15, reach: 1.9, wash: 'rgba(46,30,84,0.36)', lamp: 1, glass: '#f29a6c' },
  'light-old-flicker': { sun: '226,236,214', power: 0.45, reach: 1, wash: 'rgba(120,150,96,0.16)', lamp: 0.4, glass: '#b9c8cf', tube: true },
};

export function setMood(id: string): Mood {
  const m = MOODS[id] ?? MOODS['light-daylight'];
  sun = [SUN[0] * m.reach, SUN[1] * m.reach];
  return m;
}

export interface Opening {
  wall: WallSide;
  u0: number;
  u1: number;
  z0: number;
  z1: number;
}

const BLUR = (ctx: CanvasRenderingContext2D, px: number) => {
  if ('filter' in ctx) ctx.filter = `blur(${px}px)`;
};

function quad(ctx: CanvasRenderingContext2D, pts: Pt[]) {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * PX, y * PX) : ctx.moveTo(x * PX, y * PX)));
  ctx.closePath();
  ctx.fill();
}

// Where a wall point at height z lands on the floor.
function sunHit(wall: WallSide, u: number, z: number): Pt | undefined {
  if (wall === 'back') return [u + sun[0] * z, sun[1] * z];
  if (wall === 'left') return [sun[1] * z, u + sun[0] * z];
  return undefined;
}

// Ambient shading on the floor: darker into corners and along the walls, brighter where
// daylight reaches.
export function shadeFloor(ctx: CanvasRenderingContext2D, P: Project, strength = 1) {
  onFloor(ctx, P, () => {
    const W = ROOM_W * PX;
    const D = ROOM_D * PX;
    const edge = (x0: number, y0: number, x1: number, y1: number, a: number) => {
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, `rgba(30,18,8,${a * strength})`);
      g.addColorStop(0.35, `rgba(30,18,8,${a * 0.35 * strength})`);
      g.addColorStop(1, 'rgba(30,18,8,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, D);
    };
    edge(0, 0, 0, 0.9 * PX, 0.34);
    edge(0, 0, 0.9 * PX, 0, 0.34);
    edge(0, D, 0, D - 0.5 * PX, 0.16);
    edge(W, 0, W - 0.5 * PX, 0, 0.16);
    // Gentle falloff away from the sunny corner.
    const g = ctx.createLinearGradient(0, 0, W, D);
    g.addColorStop(0, 'rgba(255,236,200,0.06)');
    g.addColorStop(1, 'rgba(20,14,30,0.16)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, D);
  });
}

// Pools of sunlight thrown across the floor by each window, with the muntin's shadow.
export function sunPools(ctx: CanvasRenderingContext2D, P: Project, openings: Opening[], color = '255,238,200', power = 1) {
  onFloor(ctx, P, () => {
    ctx.beginPath();
    ctx.rect(0, 0, ROOM_W * PX, ROOM_D * PX);
    ctx.clip();
    for (const o of openings) {
      if (!sunHit(o.wall, 0, 0)) continue;
      const um = (o.u0 + o.u1) / 2;
      const zm = (o.z0 + o.z1) / 2;
      const g = 0.035;
      const pane = (ua: number, ub: number, za: number, zb: number): Pt[] => [sunHit(o.wall, ua, za)!, sunHit(o.wall, ub, za)!, sunHit(o.wall, ub, zb)!, sunHit(o.wall, ua, zb)!];
      const panes = [pane(o.u0, um - g, o.z0, zm - g), pane(um + g, o.u1, o.z0, zm - g), pane(o.u0, um - g, zm + g, o.z1), pane(um + g, o.u1, zm + g, o.z1)];
      // Wide soft bounce first, then the crisp panes.
      ctx.globalCompositeOperation = 'soft-light';
      BLUR(ctx, 16);
      ctx.fillStyle = `rgba(${color},${Math.min(1, 0.5 * power)})`;
      quad(ctx, pane(o.u0 - 0.2, o.u1 + 0.2, o.z0 - 0.2, o.z1 + 0.3));
      ctx.globalCompositeOperation = 'overlay';
      BLUR(ctx, 1.6);
      ctx.fillStyle = `rgba(${color},${Math.min(1, 0.5 * power)})`;
      for (const p of panes) quad(ctx, p);
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = `rgba(${color},${0.2 * power})`;
      for (const p of panes) quad(ctx, p);
    }
  });
}

// Soft contact shadow and a longer cast shadow for a box standing on the floor.
export function castShadow(ctx: CanvasRenderingContext2D, P: Project, x: number, y: number, w: number, d: number, h: number, alpha = 1) {
  if (h < 0.1) return;
  const len = Math.min(h, 1.6) * 0.55;
  const sx = sun[0] * len;
  const sy = sun[1] * len;
  onFloor(ctx, P, () => {
    ctx.beginPath();
    ctx.rect(0, 0, ROOM_W * PX, ROOM_D * PX);
    ctx.clip();
    BLUR(ctx, 7);
    ctx.fillStyle = `rgba(28,16,8,${0.3 * alpha})`;
    // The footprint swept along the sun direction.
    quad(ctx, [[x, y], [x + w, y], [x + w + sx, y + sy], [x + w + sx, y + d + sy], [x + sx, y + d + sy], [x, y + d]]);
    BLUR(ctx, 3);
    ctx.fillStyle = `rgba(28,16,8,${0.38 * alpha})`;
    quad(ctx, [[x - 0.03, y - 0.03], [x + w + 0.05, y - 0.03], [x + w + 0.05, y + d + 0.05], [x - 0.03, y + d + 0.05]]);
  });
}

// Shading on a wall: darker toward the corner, floor and ceiling line, plus the glow of
// light spilling around each window.
export function shadeWall(ctx: CanvasRenderingContext2D, P: Project, wall: WallSide, wallH: number, base: number, cornerAtStart: boolean, openings: Opening[], glow = '255,240,205') {
  onWall(ctx, P, wall, wallH, () => {
    const L = wallLen(wall) * PX;
    const H = wallH * PX;
    ctx.fillStyle = `rgba(22,14,10,${base})`;
    ctx.fillRect(0, 0, L, H);
    const grad = (x0: number, y0: number, x1: number, y1: number, a: number) => {
      const g = ctx.createLinearGradient(x0, y0, x1, y1);
      g.addColorStop(0, `rgba(22,14,10,${a})`);
      g.addColorStop(1, 'rgba(22,14,10,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, L, H);
    };
    if (cornerAtStart) grad(0, 0, 1.1 * PX, 0, 0.26);
    else grad(L, 0, L - 1.1 * PX, 0, 0.26);
    grad(0, H, 0, H - 0.7 * PX, 0.2);
    grad(0, 0, 0, 0.5 * PX, 0.1);
    ctx.globalCompositeOperation = 'soft-light';
    for (const o of openings) {
      if (o.wall !== wall) continue;
      const cx = ((o.u0 + o.u1) / 2) * PX;
      const cy = (wallH - (o.z0 + o.z1) / 2) * PX;
      const g = ctx.createRadialGradient(cx, cy, 0.3 * PX, cx, cy, 1.5 * PX);
      g.addColorStop(0, `rgba(${glow},0.5)`);
      g.addColorStop(1, `rgba(${glow},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(cx - 1.5 * PX, cy - 1.5 * PX, 3 * PX, 3 * PX);
    }
  });
}

// A pool of light on the floor around (x, y), from a lamp, a fire or a ceiling tube.
export function lightPool(ctx: CanvasRenderingContext2D, P: Project, x: number, y: number, r: number, color: string, power: number) {
  if (power <= 0) return;
  onFloor(ctx, P, () => {
    ctx.beginPath();
    ctx.rect(0, 0, ROOM_W * PX, ROOM_D * PX);
    ctx.clip();
    for (const [op, a] of [['overlay', 0.75], ['lighter', 0.16]] as const) {
      ctx.globalCompositeOperation = op;
      const g = ctx.createRadialGradient(x * PX, y * PX, 0, x * PX, y * PX, r * PX);
      g.addColorStop(0, `rgba(${color},${Math.min(1, a * power)})`);
      g.addColorStop(0.5, `rgba(${color},${Math.min(1, a * power) * 0.45})`);
      g.addColorStop(1, `rgba(${color},0)`);
      ctx.fillStyle = g;
      ctx.fillRect((x - r) * PX, (y - r) * PX, r * 2 * PX, r * 2 * PX);
    }
  });
}

// ---- Kitchen materials ----

// Big enough to cut any cabinet or appliance face out of.
const FACE_W = 2.2;
const FACE_H = 2.6;

export function cabinetMaterial(f: Finish, wood: boolean): HTMLCanvasElement {
  return cached(`cab:${f.id}`, () => {
    const accent = f.accent ?? f.color;
    if (f.old) return oldLaminate(FACE_W, FACE_H, f.color, accent, 3);
    if (wood) return woodGrain(FACE_W, FACE_H, mix(f.color, 255, 0.1), mix(accent, 0, 0.3), f.id.length * 131);
    return paintedPanel(FACE_W, FACE_H, f.color, 5);
  });
}

export function applianceMaterial(kind: 'steel' | 'enamel' | 'iron' | 'wood', color: string): HTMLCanvasElement {
  return cached(`appl:${kind}:${color}`, () => {
    if (kind === 'steel') return brushedSteel(FACE_W, FACE_H, color, 7);
    if (kind === 'iron') return castIron(FACE_W, FACE_H, color, 7);
    if (kind === 'wood') return woodGrain(FACE_W, FACE_H, mix(color, 255, 0.16), mix(color, 0, 0.35), 9);
    return enamel(FACE_W, FACE_H, color, 7);
  });
}

// Countertops are painted once for the whole room, a little oversize for overhangs, so
// stone veins and wood staves carry on from one cabinet to the next.
export const COUNTER_PAD = 0.1;
export function counterTexture(f: Finish): HTMLCanvasElement {
  return cached(`counter:${f.id}`, () => {
    const w = ROOM_W + COUNTER_PAD * 2;
    const d = ROOM_D + COUNTER_PAD * 2;
    switch (f.id) {
      case 'ctr-marble':
        return marble(w, d, f.color, mix(f.accent ?? '#c9c9cc', 0, 0.3));
      case 'ctr-butcher':
      case 'ctr-teak':
        return butcherBlock(w, d, f.color);
      case 'ctr-concrete':
        return concrete(w, d, f.color);
      case 'ctr-terrazzo':
        return terrazzo(w, d, f.color, f.accent ?? '#d27b5a');
    }
    return laminate(w, d, f.color, !!f.old);
  });
}

export function splashTexture(f: Finish, wall: WallSide, h: number): HTMLCanvasElement {
  return cached(`splash:${f.id}:${wall}`, () => wallTile(wallLen(wall), h, (f.pattern ?? 'subway') as TileKind, f.color, f.accent ?? mix(f.color, 0, 0.2), WALL_SEED[wall]));
}

// ---- Age ----

export const grime = (w: number, h: number, kind: GrimeKind, seed: number) => cached(`grime:${kind}:${w}:${h}:${seed}`, () => grimeLayer(w, h, kind, seed));

// ---- Wall art ----

// Draw in a wall slot's own frame, centred `z` units up the wall, the right way round
// as seen from inside the room (so nothing hangs mirrored).
export function onWallSlot(ctx: CanvasRenderingContext2D, P: Project, wall: WallSide, slot: number, z: number, fn: () => void) {
  // Seen from inside, distance along the back and right walls runs left to right.
  const ltr = wall === 'back' || wall === 'right';
  const a = wallXY(wall, ltr ? slot : slot + 1);
  const b = wallXY(wall, ltr ? slot + 1 : slot);
  onPlane(ctx, P(a[0], a[1], z), P(b[0], b[1], z), P(a[0], a[1], z - 1), () => {
    ctx.translate(PX / 2, 0);
    fn();
  });
}
