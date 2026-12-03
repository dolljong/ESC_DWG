/**
 * Line types for the script's `ltype` command.
 *
 * Patterns are the acadiso.lin ones, in paper millimetres: positive is a dash,
 * negative a gap, zero a dot. They are multiplied by the drawing's line type
 * scale (LTSCALE, which this app ties to DIMSCALE) and by the entity's own
 * `ltscale`, exactly as CAD does — so a file saved for CAD shows the same
 * dashes there as on screen.
 *
 * dxf-viewer ignores line types altogether (DxfScene._GetLineType is a stub
 * returning 0, i.e. solid), so for the screen every dashed shape is cut into
 * its dashes here and drawn as plain segments. Only the CAD export writes real
 * LTYPE records.
 */

/** @type {Record<string, {descriptive: string, elements: number[]} | null>} */
export const LINETYPES = {
  CONTINUOUS: null,
  DASHED:   { descriptive: '__ __ __ __', elements: [12.7, -6.35] },
  HIDDEN:   { descriptive: '_ _ _ _ _ _', elements: [6.35, -3.175] },
  CENTER:   { descriptive: '____ _ ____ _', elements: [31.75, -6.35, 6.35, -6.35] },
  PHANTOM:  { descriptive: '_____ _ _ _____', elements: [31.75, -6.35, 6.35, -6.35, 6.35, -6.35] },
  DASHDOT:  { descriptive: '__ . __ . __', elements: [12.7, -6.35, 0, -6.35] },
  DOT:      { descriptive: '. . . . . .', elements: [0, -6.35] },
};

/** Names the script accepts, upper-cased, for error messages. */
export const LINETYPE_NAMES = Object.keys(LINETYPES);

/** Angle step when an arc or circle is cut into dashes; 2° is smooth at any zoom that matters. */
const ARC_STEP = (2 * Math.PI) / 180;

/**
 * The shape as a chain of points the dashes are laid along.
 * @returns {[number, number][] | null} null for entities that take no line type
 */
export function entityPath(ent) {
  switch (ent.type) {
    case 'line':
      return [ent.start, ent.end];
    case 'polyline':
      return ent.points;
    case 'rect': {
      const [x1, y1] = ent.p1;
      const [x2, y2] = ent.p2;
      return [[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]];
    }
    case 'circle':
      return arcPath(ent.center, ent.radius, 0, 2 * Math.PI);
    case 'arc': {
      const a0 = (ent.startAngle * Math.PI) / 180;
      let sweep = ((ent.endAngle - ent.startAngle) % 360 + 360) % 360;
      if (sweep === 0) sweep = 360;
      return arcPath(ent.center, ent.radius, a0, (sweep * Math.PI) / 180);
    }
    default:
      return null;
  }
}

function arcPath([cx, cy], r, a0, sweep) {
  const n = Math.max(2, Math.ceil(sweep / ARC_STEP));
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const a = a0 + (sweep * i) / n;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

/**
 * Cut a point chain into the dashes of a pattern.
 *
 * The pattern runs on across vertices rather than restarting at each one, so a
 * polyline or a tessellated arc reads as one dashed line. Dots get a short
 * stroke of their own: a zero-length segment would not show at all.
 *
 * @param {[number, number][]} path
 * @param {number[]} elements  pattern in paper units
 * @param {number} scale       LTSCALE × entity ltscale
 * @returns {[number, number][][]} one point chain per visible dash
 */
export function dashPath(path, elements, scale) {
  const pattern = elements.map((e) => e * scale);
  const period = pattern.reduce((s, e) => s + Math.abs(e), 0);
  const total = pathLength(path);
  // A pattern too fine to see is drawn solid — what CAD effectively shows
  // too, and far cheaper than thousands of specks. A shape shorter than the
  // first dash comes out solid on its own, as in CAD.
  if (!(period > 0) || total / period > 5000 || total === 0) return [path];

  const dotLen = Math.min(period * 0.05, Math.max(...pattern.map(Math.abs)) * 0.25);
  const dashes = [];
  let idx = 0;
  let pos = 0;
  while (pos < total) {
    const e = pattern[idx];
    idx = (idx + 1) % pattern.length;
    if (e < 0) {
      pos += -e;
      continue;
    }
    const len = e === 0 ? dotLen : e;
    const end = Math.min(pos + len, total);
    if (end > pos) dashes.push(subPath(path, pos, end));
    pos += e === 0 ? 0 : e;
  }
  return dashes;
}

function pathLength(path) {
  let s = 0;
  for (let i = 1; i < path.length; i++) {
    s += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  }
  return s;
}

/** The part of `path` between arc lengths `from` and `to`, vertices included. */
function subPath(path, from, to) {
  const out = [];
  let acc = 0;
  for (let i = 1; i < path.length; i++) {
    const [x0, y0] = path[i - 1];
    const [x1, y1] = path[i];
    const seg = Math.hypot(x1 - x0, y1 - y0);
    const segEnd = acc + seg;
    if (seg > 0 && segEnd > from && acc < to) {
      const t0 = Math.max(0, (from - acc) / seg);
      const t1 = Math.min(1, (to - acc) / seg);
      if (out.length === 0) out.push([x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0]);
      out.push([x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1]);
    }
    acc = segEnd;
    if (acc >= to) break;
  }
  return out;
}
