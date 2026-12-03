/**
 * Selecting and dragging shapes on the drawing — the script follows the drag.
 *
 * The left button belongs to this module (the viewer pans with the wheel
 * button; see main.js). CAD conventions:
 *
 *   click a shape              — select it (Shift: add / remove)
 *   click empty paper          — clear the selection
 *   drag on empty paper        — selection box:
 *       left → right  WINDOW   — shapes wholly inside
 *       right → left  CROSSING — shapes inside or touching the box
 *   drag a grip                — move that point only (stretch)
 *   drag a shape               — move it, and the rest of the selection with it
 *   Shift while dragging       — lock to one axis
 *   Esc                        — cancel a drag, or clear the selection
 *
 * While a shape is dragged, the would-be result is drawn on an overlay canvas:
 * the edited script is re-parsed on every move (cheap — no DXF, no viewer
 * reload) and every shape that comes out different is drawn, so points derived
 * from the dragged ones visibly come along. The script is only touched on release.
 *
 * Dimensions can be selected — by click or by box — and move with the rest of
 * a selection (their points too, so auxiliary points such as `d1` placed only
 * for a dimension come along). A drag that starts on a dimension line does not
 * move anything, though: its points are usually the geometry's own corners, and
 * grabbing the dimension is rarely a request to move those.
 *
 * Screen mapping is the one point-labels.js uses — see the note there.
 */

import { parseScript } from './script-parser.js';
import { applyMove, entityGrips, wholeEntityEdits, isEditable } from './script-move.js';
import { entityPath } from './linetypes.js';

/** Pick distance in CSS pixels. */
const HIT_PX = 6;
const GRIP_PX = 8;
/** Movement below this many pixels is a click, not a drag. */
const CLICK_PX = 3;

const COLOR_HOVER = 'rgba(79,195,247,0.6)';
const COLOR_SELECT = '#4fc3f7';
const COLOR_PREVIEW = '#ffa726';
const COLOR_GHOST = 'rgba(255,255,255,0.35)';
const WINDOW_STROKE = '#4a9eff';
const WINDOW_FILL = 'rgba(74,158,255,0.12)';
const CROSS_STROKE = '#66bb6a';
const CROSS_FILL = 'rgba(102,187,106,0.12)';

/**
 * @param {object} o
 * @param {import('dxf-viewer').DxfViewer} o.viewer
 * @param {HTMLElement} o.container
 * @param {() => string} o.getScript          editor text now
 * @param {() => boolean} o.isCurrent          whether the drawing shows that text
 * @param {(script: string) => void} o.commit  write the edited script and redraw
 * @param {(line: number) => void} o.selectLine
 * @param {(msg: string) => void} o.notify
 * @param {(ent: object, all: object[]) => number[][][]} o.dimOutline  where a dimension is drawn
 */
export function createDragEditor({ viewer, container, getScript, isCurrent, commit, selectLine, notify, dimOutline }) {
  const canvas = document.createElement('canvas');
  canvas.id = 'drag-overlay';
  container.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  /** Entities of the drawing on screen, from the last script run. */
  let entities = [];
  /** Indices into `entities`. Indices, not objects, so a redraw can keep them. */
  let selected = new Set();
  /** @type {{index:number, grip:object|null} | null} */
  let hover = null;
  /**
   * The gesture in progress, from pointerdown to pointerup.
   *   kind 'box'  — selection box from startPx to nowPx
   *   kind 'move' — dragging edits; `pending` is a click-to-select not yet decided
   */
  let gesture = null;

  // ── Screen ↔ drawing ────────────────────────────────────────────────────

  function view() {
    const cv = viewer.GetCanvas();
    const cam = viewer.GetCamera();
    if (!cv || !cam) return null;
    const w = cv.clientWidth;
    const h = cv.clientHeight;
    const halfW = (cam.right - cam.left) / (2 * cam.zoom);
    const halfH = (cam.top - cam.bottom) / (2 * cam.zoom);
    if (!(halfW > 0 && halfH > 0 && w > 0)) return null;
    const o = viewer.GetOrigin() ?? { x: 0, y: 0 };
    const cx = cam.position.x + o.x;
    const cy = cam.position.y + o.y;
    return {
      w, h,
      upp: (2 * halfW) / w, // drawing units per CSS pixel
      toScreen: ([x, y]) => [((x - cx) / halfW + 1) / 2 * w, (1 - (y - cy) / halfH) / 2 * h],
      toDrawing: (px, py) => [(px / w * 2 - 1) * halfW + cx, (1 - py / h * 2) * halfH + cy],
    };
  }

  function eventPx(e) {
    const r = container.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  }

  const selectable = (ent) => isEditable(wholeEntityEdits(ent));
  /** Point chains of what is drawn; dimensions come from the generator's own layout. */
  const outlineOf = (ent) => (isDim(ent) ? dimOutline(ent, entities) : entityOutline(ent));

  // ── Picking ─────────────────────────────────────────────────────────────

  /**
   * What is under the pointer. Grips are offered only on selected shapes —
   * as in CAD, a shape shows its grips once picked — so that grabbing a line
   * near its end still moves the line until it has been selected.
   */
  function pick(px, py) {
    const v = view();
    if (!v || entities.length === 0) return null;
    const p = v.toDrawing(px, py);

    let best = null;
    const gripTol = GRIP_PX * v.upp;
    for (const i of selected) {
      for (const grip of entityGrips(entities[i])) {
        if (!isEditable(grip.edits)) continue;
        const d = Math.hypot(grip.at[0] - p[0], grip.at[1] - p[1]);
        if (d <= gripTol && (!best || d < best.d)) best = { d, index: i, grip };
      }
    }
    if (best) return best;

    const tol = HIT_PX * v.upp;
    for (let i = entities.length - 1; i >= 0; i--) {
      const ent = entities[i];
      if (!selectable(ent)) continue;
      const d = isDim(ent) ? outlineDist(outlineOf(ent), p) : distanceTo(ent, p);
      if (d <= tol && (!best || d < best.d)) best = { d, index: i, grip: null };
    }
    return best;
  }

  /** Indices of the shapes a selection box takes. */
  function boxSelect(a, b, crossing) {
    const v = view();
    if (!v) return [];
    const [x0, y0] = v.toDrawing(Math.min(a[0], b[0]), Math.max(a[1], b[1]));
    const [x1, y1] = v.toDrawing(Math.max(a[0], b[0]), Math.min(a[1], b[1]));
    const box = [x0, y0, x1, y1];
    const out = [];
    entities.forEach((ent, i) => {
      if (!selectable(ent)) return;
      const outline = outlineOf(ent);
      const inside = outline.every((path) => path.every((p) => inBox(p, box)));
      if (inside || (crossing && touchesBox(ent, outline, box))) out.push(i);
    });
    return out;
  }

  // ── Selection ───────────────────────────────────────────────────────────

  function setSelection(next, additive) {
    if (additive) {
      for (const i of next) {
        if (selected.has(i)) selected.delete(i);
        else selected.add(i);
      }
    } else {
      selected = new Set(next);
    }
    if (selected.size > 0) notify(`${selected.size}개 선택`);
    redraw();
  }

  // ── Drawing the overlay ─────────────────────────────────────────────────

  function resize() {
    const dpr = window.devicePixelRatio || 1;
    const w = container.clientWidth;
    const h = container.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function redraw() {
    resize();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const v = view();
    if (!v) return;

    const stroke = (ent, color, width) => {
      if (isDim(ent)) strokeChains(ctx, outlineOf(ent), v, color, width);
      else strokeEntity(ctx, ent, v, color, width);
    };

    if (gesture?.kind === 'move' && gesture.moved) {
      ctx.setLineDash([4, 4]);
      for (const i of gesture.indices) stroke(entities[i], COLOR_GHOST, 1);
      ctx.setLineDash([]);
      for (const ent of gesture.preview) stroke(ent, COLOR_PREVIEW, 2);
      return;
    }

    if (hover && !selected.has(hover.index)) stroke(entities[hover.index], COLOR_HOVER, 2);
    for (const i of selected) {
      const ent = entities[i];
      if (!ent) continue;
      stroke(ent, COLOR_SELECT, 2);
      for (const g of entityGrips(ent)) {
        if (!isEditable(g.edits)) continue;
        const [x, y] = v.toScreen(g.at);
        const on = hover?.grip && hover.index === i && g.at === hover.grip.at;
        ctx.fillStyle = on ? COLOR_PREVIEW : COLOR_SELECT;
        const s = on ? 5 : 3.5;
        ctx.fillRect(x - s, y - s, 2 * s, 2 * s);
      }
    }

    if (gesture?.kind === 'box' && gesture.moved) {
      const [ax, ay] = gesture.startPx;
      const [bx, by] = gesture.nowPx;
      const crossing = bx < ax;
      ctx.fillStyle = crossing ? CROSS_FILL : WINDOW_FILL;
      ctx.strokeStyle = crossing ? CROSS_STROKE : WINDOW_STROKE;
      ctx.lineWidth = 1;
      ctx.setLineDash(crossing ? [6, 4] : []);
      ctx.fillRect(ax, ay, bx - ax, by - ay);
      ctx.strokeRect(ax + 0.5, ay + 0.5, bx - ax, by - ay);
      ctx.setLineDash([]);
    }
  }

  for (const ev of ['viewChanged', 'resized', 'loaded', 'cleared']) viewer.Subscribe(ev, redraw);

  // ── Pointer handling ────────────────────────────────────────────────────

  function setHover(h) {
    const same = h && hover && h.index === hover.index && h.grip?.at === hover.grip?.at;
    if (same || (!h && !hover)) return;
    hover = h;
    container.style.cursor = !h ? '' : h.grip ? 'crosshair' : 'move';
    redraw();
  }

  /** Drag distance in drawing units: snapped to a round step, Shift locks an axis. */
  function dragDelta(e) {
    const v = view();
    const [px, py] = eventPx(e);
    let dx = (px - gesture.startPx[0]) * v.upp;
    let dy = -(py - gesture.startPx[1]) * v.upp;
    if (e.shiftKey) {
      if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    const step = niceStep(v.upp);
    return [snap(dx, step), snap(dy, step)];
  }

  // The wheel button pans; stop the browser's own middle-click autoscroll.
  container.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });

  container.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return; // wheel button: the viewer pans
    // Capture phase on the container runs before the canvas's own listener.
    e.stopPropagation();
    e.preventDefault();
    const startPx = eventPx(e);
    const hit = pick(...startPx);
    container.setPointerCapture(e.pointerId);

    // A dimension line can be clicked to select it, but dragging it moves
    // nothing — see the note at the top.
    if (hit && !hit.grip && isDim(entities[hit.index])) {
      gesture = { kind: 'dimclick', pointerId: e.pointerId, hit, startPx, moved: false, shift: e.shiftKey };
      return;
    }

    if (!hit) {
      gesture = { kind: 'box', pointerId: e.pointerId, startPx, nowPx: startPx, moved: false, shift: e.shiftKey };
      return;
    }

    // Dragging a selected shape takes the whole selection along; dragging an
    // unselected one takes just that one. A grip moves only its point.
    let indices;
    let edits;
    if (hit.grip) {
      indices = [hit.index];
      edits = hit.grip.edits;
    } else {
      indices = selected.has(hit.index) ? [...selected] : [hit.index];
      edits = indices.flatMap((i) => wholeEntityEdits(entities[i]));
    }
    gesture = {
      kind: 'move',
      pointerId: e.pointerId,
      hit,
      indices,
      edits,
      startPx,
      shift: e.shiftKey,
      script: getScript(),
      moved: false,
      preview: [],
      next: null,
      delta: [0, 0],
    };
  }, true);

  container.addEventListener('pointermove', (e) => {
    const [px, py] = eventPx(e);
    if (!gesture) {
      if (e.buttons === 0) setHover(pick(px, py));
      return;
    }
    if (e.pointerId !== gesture.pointerId) return;
    if (!gesture.moved && Math.hypot(px - gesture.startPx[0], py - gesture.startPx[1]) < CLICK_PX) return;

    if (gesture.kind === 'dimclick') {
      gesture.moved = true;
      return;
    }

    if (gesture.kind === 'box') {
      gesture.moved = true;
      gesture.nowPx = [px, py];
      redraw();
      return;
    }

    if (!gesture.moved) {
      if (!isCurrent()) {
        notify('스크립트가 실행 결과와 다릅니다 — Run Script 후 이동하세요');
        gesture = null;
        return;
      }
      gesture.moved = true;
      // Grabbing an unselected shape selects it, so what moved stays selected.
      if (!selected.has(gesture.hit.index)) selected = new Set(gesture.indices);
    }
    const [dx, dy] = dragDelta(e);
    if (dx === gesture.delta[0] && dy === gesture.delta[1]) return;
    gesture.delta = [dx, dy];
    gesture.next = applyMove(gesture.script, gesture.edits, dx, dy);
    gesture.preview = changedEntities(entities, parseScript(gesture.next).entities);
    notify(`이동 ${fmtNum(dx)}, ${fmtNum(dy)}${e.shiftKey ? ' (축 고정)' : ''}`);
    redraw();
  });

  function endGesture(e, cancel) {
    if (!gesture || (e && e.pointerId !== gesture.pointerId)) return;
    const g = gesture;
    gesture = null;
    if (container.hasPointerCapture(g.pointerId)) container.releasePointerCapture(g.pointerId);

    if (cancel) {
      if (g.kind === 'move' && g.moved) notify('이동 취소');
      redraw();
      return;
    }

    if (g.kind === 'dimclick') {
      if (!g.moved) {
        setSelection([g.hit.index], g.shift);
        selectLine(entities[g.hit.index].src.line);
      }
      redraw();
      return;
    }

    if (g.kind === 'box') {
      if (g.moved) {
        const crossing = g.nowPx[0] < g.startPx[0];
        setSelection(boxSelect(g.startPx, g.nowPx, crossing), g.shift);
      } else if (!g.shift) {
        setSelection([], false); // click on empty paper
      }
      redraw();
      return;
    }

    if (!g.moved) {
      // A click: select, and show where in the script the shape comes from.
      if (!g.hit.grip) setSelection([g.hit.index], g.shift);
      selectLine(entities[g.hit.index].src.line);
      redraw();
      return;
    }
    redraw();
    if (g.next && g.next !== g.script) commit(g.next);
  }

  container.addEventListener('pointerup', (e) => endGesture(e, false));
  container.addEventListener('pointercancel', (e) => endGesture(e, true));
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (gesture) endGesture(null, true);
    else if (selected.size > 0) setSelection([], false);
  });
  container.addEventListener('pointerleave', () => { if (!gesture) setHover(null); });

  return {
    /**
     * The entities now on screen — from a script run, or none for an opened
     * file. A selection survives a redraw of the same script structure (a
     * drag only edits numbers, so entity order is unchanged).
     */
    setEntities(next) {
      const prevLen = entities.length;
      entities = next ?? [];
      if (entities.length !== prevLen) selected = new Set();
      hover = null;
      redraw();
    },
    clearSelection() {
      setSelection([], false);
    },
  };
}

// ─── Geometry ───────────────────────────────────────────────────────────────

function isDim(ent) {
  return ent.type === 'hdim' || ent.type === 'vdim' || ent.type === 'adim';
}

function segDist(p, a, b) {
  const vx = b[0] - a[0];
  const vy = b[1] - a[1];
  const len2 = vx * vx + vy * vy;
  let t = len2 > 0 ? ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - a[0] - t * vx, p[1] - a[1] - t * vy);
}

function chainDist(p, pts) {
  let d = Infinity;
  for (let i = 1; i < pts.length; i++) d = Math.min(d, segDist(p, pts[i - 1], pts[i]));
  return d;
}

function rectCorners(ent) {
  const [x1, y1] = ent.p1;
  const [x2, y2] = ent.p2;
  return [[x1, y1], [x2, y1], [x2, y2], [x1, y2], [x1, y1]];
}

function inTriangle(p, a, b, c) {
  const s = (u, v, w) => (u[0] - w[0]) * (v[1] - w[1]) - (v[0] - w[0]) * (u[1] - w[1]);
  const d1 = s(p, a, b);
  const d2 = s(p, b, c);
  const d3 = s(p, c, a);
  const neg = d1 < 0 || d2 < 0 || d3 < 0;
  const pos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(neg && pos);
}

/** Rough text box — the viewer's own font metrics are not exposed. */
function textBox(ent) {
  let w = 0;
  for (const ch of ent.content) w += ch.charCodeAt(0) > 0x2e80 ? 1.0 : 0.8;
  w *= ent.height;
  const h = ent.height;
  const [x, y] = ent.position;
  const x0 = ent.align.h === 'center' ? x - w / 2 : ent.align.h === 'right' ? x - w : x;
  const y0 = ent.align.v === 'middle' ? y - h / 2 : ent.align.v === 'top' ? y - h : y;
  return [x0, y0, x0 + w, y0 + h];
}

function angleIn(a, start, end) {
  const n = (v) => ((v % 360) + 360) % 360;
  const s = n(start);
  const sweep = n(end - start) || 360;
  return n(a - s) <= sweep;
}

/** Distance from p to the entity's drawn geometry (0 inside filled shapes). */
function distanceTo(ent, p) {
  switch (ent.type) {
    case 'line':
      return segDist(p, ent.start, ent.end);
    case 'polyline':
      return chainDist(p, ent.points);
    case 'rect':
      return chainDist(p, rectCorners(ent));
    case 'circle':
      return Math.abs(Math.hypot(p[0] - ent.center[0], p[1] - ent.center[1]) - ent.radius);
    case 'arc': {
      const a = (Math.atan2(p[1] - ent.center[1], p[0] - ent.center[0]) * 180) / Math.PI;
      if (angleIn(a, ent.startAngle, ent.endAngle)) {
        return Math.abs(Math.hypot(p[0] - ent.center[0], p[1] - ent.center[1]) - ent.radius);
      }
      const end = (deg) => [
        ent.center[0] + ent.radius * Math.cos((deg * Math.PI) / 180),
        ent.center[1] + ent.radius * Math.sin((deg * Math.PI) / 180),
      ];
      const [s, e] = [end(ent.startAngle), end(ent.endAngle)];
      return Math.min(Math.hypot(p[0] - s[0], p[1] - s[1]), Math.hypot(p[0] - e[0], p[1] - e[1]));
    }
    case 'donut':
      return Math.max(0, Math.hypot(p[0] - ent.center[0], p[1] - ent.center[1]) - ent.outerD / 2);
    case 'solid': {
      const [a, b, c, d] = ent.points;
      if (inTriangle(p, a, b, c) || (d && inTriangle(p, b, d, c))) return 0;
      return chainDist(p, d ? [a, b, d, c, a] : [a, b, c, a]);
    }
    case 'text': {
      const [x0, y0, x1, y1] = textBox(ent);
      const dx = Math.max(x0 - p[0], 0, p[0] - x1);
      const dy = Math.max(y0 - p[1], 0, p[1] - y1);
      return Math.hypot(dx, dy);
    }
    default:
      return Infinity;
  }
}

function outlineDist(chains, p) {
  let d = Infinity;
  for (const c of chains) d = Math.min(d, chainDist(p, c));
  return d;
}

function strokeChains(ctx, chains, v, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  for (const c of chains) {
    ctx.beginPath();
    c.forEach((p, i) => {
      const [x, y] = v.toScreen(p);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }
}

// ─── Box selection ──────────────────────────────────────────────────────────

/** The entity as point chains: its drawn edges, closed where the shape is. */
function entityOutline(ent) {
  switch (ent.type) {
    case 'solid': {
      const [a, b, c, d] = ent.points;
      return [d ? [a, b, d, c, a] : [a, b, c, a]];
    }
    case 'donut':
      return [entityPath({ type: 'circle', center: ent.center, radius: ent.outerD / 2 })];
    case 'text': {
      const [x0, y0, x1, y1] = textBox(ent);
      return [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];
    }
    default: {
      const path = entityPath(ent);
      return path ? [path] : [];
    }
  }
}

function inBox([x, y], [x0, y0, x1, y1]) {
  return x >= x0 && x <= x1 && y >= y0 && y <= y1;
}

/** Whether segment a–b meets the box (Liang–Barsky clipping). */
function segmentHitsBox(a, b, [x0, y0, x1, y1]) {
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const clip = (p, q) => {
    if (p === 0) return q >= 0;
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return clip(-dx, a[0] - x0) && clip(dx, x1 - a[0]) && clip(-dy, a[1] - y0) && clip(dy, y1 - a[1]);
}

/** Crossing test: an edge meets the box, or the box sits inside a filled shape. */
function touchesBox(ent, outline, box) {
  for (const path of outline) {
    for (let i = 1; i < path.length; i++) {
      if (segmentHitsBox(path[i - 1], path[i], box)) return true;
    }
  }
  const filled = ent.type === 'solid' || ent.type === 'donut' || ent.type === 'text';
  if (filled) {
    const c = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    return distanceTo(ent, c) === 0;
  }
  return false;
}

// ─── Drawing ────────────────────────────────────────────────────────────────

function strokeEntity(ctx, ent, v, color, width) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  const path = (pts, close) => {
    ctx.beginPath();
    pts.forEach((p, i) => {
      const [x, y] = v.toScreen(p);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    if (close) ctx.closePath();
    ctx.stroke();
  };
  const circle = (c, r, a0 = 0, a1 = 360) => {
    const [x, y] = v.toScreen(c);
    const rs = r / v.upp;
    ctx.beginPath();
    // Screen y points down, so drawing angles turn the other way.
    ctx.arc(x, y, rs, (-a0 * Math.PI) / 180, (-a1 * Math.PI) / 180, true);
    ctx.stroke();
  };
  switch (ent.type) {
    case 'line': return path([ent.start, ent.end]);
    case 'polyline': return path(ent.points);
    case 'rect': return path(rectCorners(ent));
    case 'solid': {
      const [a, b, c, d] = ent.points;
      return path(d ? [a, b, d, c] : [a, b, c], true);
    }
    case 'circle': return circle(ent.center, ent.radius);
    case 'arc': return circle(ent.center, ent.radius, ent.startAngle, ent.endAngle);
    case 'donut': return circle(ent.center, ent.outerD / 2);
    case 'text': {
      const [x0, y0, x1, y1] = textBox(ent);
      return path([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], true);
    }
    case 'hdim': case 'vdim': case 'adim':
      return path(ent.points);
    default:
  }
}

/** Entities in `next` whose geometry differs from the same index in `prev`. */
function changedEntities(prev, next) {
  const key = (e) => JSON.stringify(e, (k, val) => (k === 'src' ? undefined : val));
  if (prev.length !== next.length) return next;
  return next.filter((e, i) => key(e) !== key(prev[i]));
}

/** A round step about two pixels long: 1, 2 or 5 × 10ⁿ. */
function niceStep(upp) {
  const target = 2 * upp;
  const p = 10 ** Math.floor(Math.log10(target));
  for (const m of [1, 2, 5, 10]) if (m * p >= target) return m * p;
  return 10 * p;
}

function snap(v, step) {
  const r = Math.round(v / step) * step;
  return Number(r.toFixed(10));
}

function fmtNum(n) {
  return String(Math.round(n * 1e6) / 1e6);
}
