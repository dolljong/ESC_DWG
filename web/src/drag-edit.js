/**
 * Drag editing — pick a shape on the drawing, drag it, and the script follows.
 *
 * Only active while the 편집 toggle is on: the viewer's left button pans, and
 * a drawing full of lines would otherwise grab a shape on nearly every pan. In
 * edit mode a press on a shape or one of its grips starts a drag; a press on
 * empty paper still pans.
 *
 *   grip (vertex, centre, text anchor) — moves that point only (stretch)
 *   body of a shape                    — moves every point it is drawn from
 *   Shift                              — locks the drag to one axis
 *   Esc                                — cancels it
 *   click without moving               — selects the shape's line in the editor
 *
 * While dragging, the would-be result is drawn on an overlay canvas: the edited
 * script is re-parsed on every move (cheap — no DXF, no viewer reload) and every
 * shape that comes out different is drawn, so points derived from the dragged
 * one visibly come along. The script itself is only touched on release.
 *
 * Dimensions are not draggable: they are drawn from points, and dragging one
 * would mean moving the geometry it measures.
 *
 * Screen mapping is the one point-labels.js uses — see the note there.
 */

import { parseScript } from './script-parser.js';
import { applyMove, entityGrips, wholeEntityEdits, isEditable } from './script-move.js';

/** Pick distance in CSS pixels. */
const HIT_PX = 6;
const GRIP_PX = 8;
/** Movement below this many pixels is a click, not a drag. */
const CLICK_PX = 3;

const COLOR_HOVER = '#4fc3f7';
const COLOR_PREVIEW = '#ffa726';
const COLOR_GHOST = 'rgba(255,255,255,0.35)';

/**
 * @param {object} o
 * @param {import('dxf-viewer').DxfViewer} o.viewer
 * @param {HTMLElement} o.container
 * @param {() => string} o.getScript          editor text now
 * @param {() => boolean} o.isCurrent          whether the drawing shows that text
 * @param {(script: string) => void} o.commit  write the edited script and redraw
 * @param {(line: number) => void} o.selectLine
 * @param {(msg: string) => void} o.notify
 */
export function createDragEditor({ viewer, container, getScript, isCurrent, commit, selectLine, notify }) {
  const canvas = document.createElement('canvas');
  canvas.id = 'drag-overlay';
  container.appendChild(canvas);
  const ctx = canvas.getContext('2d');

  let enabled = false;
  /** Entities of the drawing on screen, from the last script run. */
  let entities = [];
  /** @type {{ent: object, grip: object|null} | null} */
  let hover = null;
  /** @type {null | {pointerId:number, ent:object, edits:object[], start:[number,number],
   *   startPx:[number,number], script:string, moved:boolean, preview:object[], next:string}} */
  let drag = null;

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

  // ── Picking ─────────────────────────────────────────────────────────────

  function pick(px, py) {
    const v = view();
    if (!v || entities.length === 0) return null;
    const p = v.toDrawing(px, py);

    // Grips win over bodies: a corner is where two edges meet, and the user
    // aiming at it wants the corner.
    let best = null;
    const gripTol = GRIP_PX * v.upp;
    for (let i = entities.length - 1; i >= 0; i--) {
      const ent = entities[i];
      if (isDim(ent)) continue;
      for (const grip of entityGrips(ent)) {
        if (!isEditable(grip.edits)) continue;
        const d = Math.hypot(grip.at[0] - p[0], grip.at[1] - p[1]);
        if (d <= gripTol && (!best || d < best.d)) best = { d, ent, grip };
      }
    }
    if (best) return best;

    const tol = HIT_PX * v.upp;
    for (let i = entities.length - 1; i >= 0; i--) {
      const ent = entities[i];
      if (isDim(ent) || !isEditable(wholeEntityEdits(ent))) continue;
      const d = distanceTo(ent, p, v.upp);
      if (d <= tol && (!best || d < best.d)) best = { d, ent, grip: null };
    }
    return best;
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
    if (!enabled) return;
    const v = view();
    if (!v) return;

    if (drag) {
      ctx.setLineDash([4, 4]);
      strokeEntity(ctx, drag.ent, v, COLOR_GHOST, 1);
      ctx.setLineDash([]);
      for (const ent of drag.preview) strokeEntity(ctx, ent, v, COLOR_PREVIEW, 2);
      return;
    }
    if (hover) {
      strokeEntity(ctx, hover.ent, v, COLOR_HOVER, 2);
      for (const g of entityGrips(hover.ent)) {
        if (!isEditable(g.edits)) continue;
        const [x, y] = v.toScreen(g.at);
        const on = hover.grip && g.at === hover.grip.at;
        ctx.fillStyle = on ? COLOR_PREVIEW : COLOR_HOVER;
        const s = on ? 5 : 3.5;
        ctx.fillRect(x - s, y - s, 2 * s, 2 * s);
      }
    }
  }

  for (const ev of ['viewChanged', 'resized', 'loaded', 'cleared']) viewer.Subscribe(ev, redraw);

  // ── Pointer handling ────────────────────────────────────────────────────

  function setHover(h) {
    const same = h && hover && h.ent === hover.ent && h.grip?.at === hover.grip?.at;
    if (same || (!h && !hover)) return;
    hover = h;
    container.style.cursor = !h ? '' : h.grip ? 'crosshair' : 'move';
    redraw();
  }

  /** Drag distance in drawing units: snapped to a round step, Shift locks an axis. */
  function dragDelta(e) {
    const v = view();
    const [px, py] = eventPx(e);
    let dx = (px - drag.startPx[0]) * v.upp;
    let dy = -(py - drag.startPx[1]) * v.upp;
    if (e.shiftKey) {
      if (Math.abs(dx) >= Math.abs(dy)) dy = 0;
      else dx = 0;
    }
    const step = niceStep(v.upp);
    return [snap(dx, step), snap(dy, step)];
  }

  container.addEventListener('pointerdown', (e) => {
    if (!enabled || e.button !== 0) return;
    const [px, py] = eventPx(e);
    const hit = pick(px, py);
    if (!hit) return; // empty paper — let the viewer pan
    // Capture phase on the container runs before the canvas's own listener,
    // so stopping here keeps the viewer from starting a pan underneath.
    e.stopPropagation();
    e.preventDefault();
    if (!isCurrent()) {
      notify('스크립트가 실행 결과와 다릅니다 — Run Script 후 편집하세요');
      return;
    }
    container.setPointerCapture(e.pointerId);
    drag = {
      pointerId: e.pointerId,
      ent: hit.ent,
      edits: hit.grip ? hit.grip.edits : wholeEntityEdits(hit.ent),
      startPx: [px, py],
      script: getScript(),
      moved: false,
      preview: [],
      next: null,
      delta: [0, 0],
    };
    redraw();
  }, true);

  container.addEventListener('pointermove', (e) => {
    if (!enabled) return;
    if (!drag) {
      if (e.buttons === 0) {
        const [px, py] = eventPx(e);
        setHover(pick(px, py));
      }
      return;
    }
    if (e.pointerId !== drag.pointerId) return;
    const [px, py] = eventPx(e);
    if (!drag.moved && Math.hypot(px - drag.startPx[0], py - drag.startPx[1]) < CLICK_PX) return;
    drag.moved = true;
    const [dx, dy] = dragDelta(e);
    if (dx === drag.delta[0] && dy === drag.delta[1]) return;
    drag.delta = [dx, dy];
    drag.next = applyMove(drag.script, drag.edits, dx, dy);
    drag.preview = changedEntities(entities, parseScript(drag.next).entities);
    notify(`이동 ${fmtNum(dx)}, ${fmtNum(dy)}${e.shiftKey ? ' (축 고정)' : ''}`);
    redraw();
  });

  function endDrag(e, cancel) {
    if (!drag || (e && e.pointerId !== drag.pointerId)) return;
    const d = drag;
    drag = null;
    if (container.hasPointerCapture(d.pointerId)) container.releasePointerCapture(d.pointerId);
    hover = null;
    redraw();
    if (cancel) {
      notify('이동 취소');
      return;
    }
    if (!d.moved) {
      selectLine(d.ent.src.line);
      return;
    }
    if (d.next && d.next !== d.script) commit(d.next);
  }

  container.addEventListener('pointerup', (e) => endDrag(e, false));
  container.addEventListener('pointercancel', (e) => endDrag(e, true));
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && drag) endDrag(null, true);
  });
  container.addEventListener('pointerleave', () => { if (!drag) setHover(null); });

  return {
    setEnabled(on) {
      enabled = on;
      container.classList.toggle('edit-mode', on);
      if (!on) {
        hover = null;
        container.style.cursor = '';
      }
      redraw();
    },
    isEnabled: () => enabled,
    /** The entities now on screen — from a script run, or none for an opened file. */
    setEntities(next) {
      entities = next ?? [];
      hover = null;
      redraw();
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
  for (const ch of ent.content) w += ch.charCodeAt(0) > 0x2e80 ? 1.0 : 0.7;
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
