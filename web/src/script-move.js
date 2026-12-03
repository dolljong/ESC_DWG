/**
 * Rewriting a script so that part of its drawing moves — the text side of drag
 * editing (drag-edit.js is the pointer side).
 *
 * Scripts draw with named points, so moving a shape means moving the points it
 * was drawn from. Each point keeps its formula: the drag distance is added to
 * the end of it, `p2 = p1.x+B, p1.y` becoming `p2 = p1.x+B+120, p1.y-30`, and a
 * second drag folds into the same trailing number rather than piling up terms.
 *
 * Points derived from others need care. Dragging a rectangle drawn as
 * `rect p1 p3`, where p3 is defined from p1, must not add the distance to both:
 * p3 already follows p1. So points are moved in the order they are defined,
 * re-evaluating the script after each, and each only gets whatever distance it
 * has not already travelled.
 *
 * Everything here is pure string work, so it runs in Node for testing.
 */

import { parseScript, stripComment, splitCommaTop, tokeniseArgs } from './script-parser.js';

/**
 * One coordinate of one point argument that a drag moves.
 * @typedef {{ref: object, comps: string}} Edit   comps is 'x', 'y' or 'xy'
 */

/** What moves when a whole entity is dragged: every point it was drawn from, both ways. */
export function wholeEntityEdits(ent) {
  return (ent.src?.refs ?? []).map((ref) => ({ ref, comps: 'xy' }));
}

/**
 * The grips an entity offers — places where dragging moves less than the whole
 * thing. Each carries its position and the edits it makes.
 *
 * A rectangle's other two corners mix its points: the bottom-right corner of
 * `rect p1 p3` is p3's x and p1's y, so dragging it moves exactly those.
 *
 * @returns {{at: [number, number], edits: Edit[]}[]}
 */
export function entityGrips(ent) {
  const refs = ent.src?.refs;
  if (!refs) return [];
  const one = (i, at) => ({ at, edits: [{ ref: refs[i], comps: 'xy' }] });
  switch (ent.type) {
    case 'line':
      return [one(0, ent.start), one(1, ent.end)];
    case 'polyline':
    case 'solid':
      return ent.points.map((p, i) => one(i, p));
    case 'rect': {
      const [x1, y1] = ent.p1;
      const [x2, y2] = ent.p2;
      return [
        one(0, ent.p1),
        { at: [x2, y1], edits: [{ ref: refs[1], comps: 'x' }, { ref: refs[0], comps: 'y' }] },
        one(1, ent.p2),
        { at: [x1, y2], edits: [{ ref: refs[0], comps: 'x' }, { ref: refs[1], comps: 'y' }] },
      ];
    }
    case 'circle':
    case 'arc':
    case 'donut':
      return [one(0, ent.center)];
    case 'text':
      return [one(0, ent.position)];
    default:
      return [];
  }
}

/** True if at least one of the edits can actually be written back. */
export function isEditable(edits) {
  return edits.some((e) => e.ref.kind === 'name' || e.ref.kind === 'inline');
}

// ─── Expressions ────────────────────────────────────────────────────────────

/** Shortest decimal for a number, without float noise or exponent notation. */
export function fmt(n) {
  const r = Math.round(n * 1e6) / 1e6;
  return Object.is(r, -0) ? '0' : String(r);
}

const NUM_RE = /^[+-]?\s*\d+(\.\d+)?$/;
// A trailing `+ 12.5` / `- 3` that can be folded: what precedes it must end in
// an operand — a name, number or closing bracket — so that `a*-3` or `2**-1`,
// where the number belongs to a tighter operator, are left alone.
const TRAIL_RE = /^(.*[\w.)])\s*([+-])\s*(\d+(?:\.\d+)?)$/;

/** `expr` moved by `d`, folding into a trailing constant where there is one. */
export function addToExpr(expr, d) {
  const e = expr.trim();
  if (d === 0) return e;
  if (NUM_RE.test(e)) return fmt(Number(e.replace(/\s+/g, '')) + d);
  const m = e.match(TRAIL_RE);
  if (m) {
    const rest = (m[2] === '-' ? -Number(m[3]) : Number(m[3])) + d;
    const r = Number(fmt(rest));
    if (r === 0) return m[1];
    return `${m[1]}${r > 0 ? '+' : '-'}${fmt(Math.abs(r))}`;
  }
  return `${e}${d > 0 ? '+' : '-'}${fmt(Math.abs(d))}`;
}

/** `(x, y)` with each coordinate moved. */
function moveInlinePoint(token, dx, dy) {
  const parts = splitCommaTop(token.trim().slice(1, -1));
  if (parts.length !== 2) return token;
  return `(${addToExpr(parts[0], dx)}, ${addToExpr(parts[1], dy)})`;
}

/**
 * A point definition line with its coordinates moved, comment kept in its
 * column where the new text leaves room for it.
 */
function moveDefinitionLine(text, dx, dy) {
  const body = stripComment(text);
  const comment = text.slice(body.length);
  const eq = body.indexOf('=');
  if (eq < 0) return text;
  const parts = splitCommaTop(body.slice(eq + 1));
  if (parts.length !== 2) return text;
  const lead = body.slice(0, eq + 1);
  let out = `${lead} ${addToExpr(parts[0], dx)}, ${addToExpr(parts[1], dy)}`;
  if (comment) {
    const col = body.length;
    out = out.length + 1 < col ? out.padEnd(col) : `${out}  `;
    out += comment.trimStart();
  }
  return out;
}

/** Character ranges of each argument token after the command word. */
function tokenRanges(lineText) {
  const body = stripComment(lineText);
  const m = body.match(/^\s*\S+/);
  if (!m) return [];
  const toks = tokeniseArgs(body.slice(m[0].length));
  const ranges = [];
  let from = m[0].length;
  for (const t of toks) {
    const at = body.indexOf(t, from);
    ranges.push([at, at + t.length]);
    from = at + t.length;
  }
  return ranges;
}

// ─── Moving ────────────────────────────────────────────────────────────────

const NL = '\n';

/**
 * The script with the given edits moved by (dx, dy).
 *
 * @param {string} script
 * @param {Edit[]} edits
 * @param {number} dx
 * @param {number} dy
 * @returns {string}
 */
export function applyMove(script, edits, dx, dy) {
  if (dx === 0 && dy === 0) return script;

  // Merge edits that touch the same argument — a closed polyline lists its
  // first point twice, a rectangle corner names a point for one axis only.
  const named = new Map();
  const inline = new Map();
  for (const { ref, comps } of edits) {
    if (ref.kind === 'name') {
      named.set(ref.name, (named.get(ref.name) ?? '') + comps);
    } else if (ref.kind === 'inline') {
      const key = `${ref.line}|${ref.token}`;
      const prev = inline.get(key);
      inline.set(key, { ref, comps: (prev?.comps ?? '') + comps });
    }
  }

  // Named points first, in definition order, each moved only as far as it
  // still has to go once the points before it — which it may be built from —
  // have moved.
  let current = script;
  if (named.size > 0) {
    const before = pointMap(script);
    const order = [...named.keys()]
      .filter((n) => before.has(n))
      .sort((a, b) => before.get(a).line - before.get(b).line);
    let now = before;
    for (const name of order) {
      const comps = named.get(name);
      const p0 = before.get(name);
      const p1 = now.get(name);
      if (!p1) continue;
      const needX = comps.includes('x') ? p0.x + dx - p1.x : 0;
      const needY = comps.includes('y') ? p0.y + dy - p1.y : 0;
      if (Math.abs(needX) < 1e-9 && Math.abs(needY) < 1e-9) continue;
      const ls = current.split(NL);
      ls[p1.line - 1] = moveDefinitionLine(ls[p1.line - 1], round(needX), round(needY));
      current = ls.join(NL);
      now = pointMap(current);
    }
  }
  if (inline.size === 0) return current;

  // Then literal (x, y) arguments. Their formulas may name points too —
  // `(e2.x-250, yL)` has already moved with e2 — so they get only what is left.
  const nowAt = inlinePositions(current);
  const lines = current.split(NL);
  const byLine = new Map();
  for (const e of inline.values()) {
    if (!byLine.has(e.ref.line)) byLine.set(e.ref.line, []);
    byLine.get(e.ref.line).push(e);
  }
  for (const [lineNo, list] of byLine) {
    let text = lines[lineNo - 1];
    const body = stripComment(text);
    const ranges = tokenRanges(text);
    const hits = [];
    for (const e of list) {
      const p0 = e.ref.at;
      const p1 = nowAt.get(`${lineNo}|${e.ref.token}`) ?? p0;
      const mx = e.comps.includes('x') ? round(p0[0] + dx - p1[0]) : 0;
      const my = e.comps.includes('y') ? round(p0[1] + dy - p1[1]) : 0;
      if (mx === 0 && my === 0) continue;
      // Every occurrence of that literal on the line: `line (0,0) (9,0) (0,0)`
      // closes a loop, and both ends are the same point.
      for (const [a, b] of ranges) {
        if (body.slice(a, b) === e.ref.token) hits.push({ a, b, mx, my });
      }
    }
    // Right to left, so the ranges still to rewrite stay where they were.
    hits.sort((p, q) => q.a - p.a);
    for (const h of hits) {
      text = text.slice(0, h.a) + moveInlinePoint(text.slice(h.a, h.b), h.mx, h.my) + text.slice(h.b);
    }
    lines[lineNo - 1] = text;
  }
  return lines.join(NL);
}

/** Where each literal (x, y) argument currently resolves, keyed by line and text. */
function inlinePositions(script) {
  const map = new Map();
  for (const ent of parseScript(script).entities) {
    for (const r of ent.src?.refs ?? []) {
      if (r.kind === 'inline') map.set(`${r.line}|${r.token}`, r.at);
    }
  }
  return map;
}

function round(v) {
  return Number(fmt(v));
}

function pointMap(script) {
  return new Map(parseScript(script).points.map((p) => [p.name, p]));
}
