/**
 * Script parser — ports the Python ESC_DWG script editor logic to JavaScript.
 *
 * Input : multi-line script string
 * Output: { entities: EntityDef[], points: PointDef[], errors: {line, message}[] }
 */

import { Point, evaluate as safeEval } from './expression.js';
import { LINETYPES, LINETYPE_NAMES } from './linetypes.js';

export { Point };

// ─── Helpers ────────────────────────────────────────────────────────────────

/**
 * Drop a trailing `# comment`, ignoring any '#' inside a quoted string.
 *
 * Models write `rect p1 p3   # top flange` no matter how firmly the spec says
 * comments must own their line, and rejecting that is pointless strictness.
 */
export function stripComment(line) {
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') inQuote = !inQuote;
    else if (ch === '#' && !inQuote) return line.slice(0, i);
  }
  return line;
}

/** Split string by top-level commas (not inside parentheses). */
export function splitCommaTop(s) {
  let depth = 0;
  const parts = [];
  let cur = [];
  for (const ch of s) {
    if (ch === '(') {
      depth++;
      cur.push(ch);
    } else if (ch === ')') {
      depth--;
      cur.push(ch);
    } else if (ch === ',' && depth === 0) {
      parts.push(cur.join(''));
      cur = [];
    } else {
      cur.push(ch);
    }
  }
  parts.push(cur.join(''));
  return parts;
}

/** Resolve a single point token → [x, y] */
function resolvePoint(token, variables) {
  token = token.trim();
  // Parenthesised form: (expr, expr)
  const m = token.match(/^\((.+)\)$/);
  if (m) {
    const parts = splitCommaTop(m[1]);
    if (parts.length === 2) {
      return [Number(safeEval(parts[0].trim(), variables)),
              Number(safeEval(parts[1].trim(), variables))];
    }
    throw new Error(`Expected 2 coordinates, got ${parts.length}: ${token}`);
  }
  // Named point
  const val = safeEval(token, variables);
  if (val instanceof Point) return [val.x, val.y];
  throw new Error(`Not a point: ${token}`);
}

/** Split an argument string on whitespace, keeping parenthesised groups whole. */
export function tokeniseArgs(argsStr) {
  const tokens = [];
  let i = 0;
  const s = argsStr.trim();
  while (i < s.length) {
    if (s[i] === '(') {
      let depth = 1;
      let j = i + 1;
      while (j < s.length && depth > 0) {
        if (s[j] === '(') depth++;
        else if (s[j] === ')') depth--;
        j++;
      }
      tokens.push(s.slice(i, j));
      i = j;
    } else if (s[i] === ' ' || s[i] === '\t') {
      i++;
    } else {
      let j = i;
      while (j < s.length && s[j] !== ' ' && s[j] !== '\t' && s[j] !== '(') j++;
      tokens.push(s.slice(i, j));
      i = j;
    }
  }
  return tokens;
}

/** Extract point-string + remaining tokens from a remainder string
 *  where the first argument is a point (name or parenthesised). */
function extractPointAndRest(remainder, variables) {
  remainder = remainder.trim();
  if (remainder.startsWith('(')) {
    let depth = 1;
    let j = 1;
    while (j < remainder.length && depth > 0) {
      if (remainder[j] === '(') depth++;
      else if (remainder[j] === ')') depth--;
      j++;
    }
    const ptStr = remainder.slice(0, j);
    const rest = remainder.slice(j).trim().split(/\s+/);
    return { point: resolvePoint(ptStr, variables), rest, token: ptStr };
  }
  const parts = remainder.split(/\s+/);
  const point = resolvePoint(parts[0], variables);
  return { point, rest: parts.slice(1), token: parts[0] };
}

// ─── Entity keywords ───────────────────────────────────────────────────────
const ENTITY_KEYWORDS = new Set([
  'line', 'circle', 'arc', 'rect', 'polyline', 'pline',
  'solid', 'donut', 'text', 'hdim', 'vdim', 'ldim', 'adim',
  'ltype', 'ltscale',
]);

/** Shapes that take the current line type; fills, text and dimensions do not. */
const LINED_TYPES = new Set(['line', 'circle', 'arc', 'rect', 'polyline']);

// ─── Text alignment map ────────────────────────────────────────────────────
const ALIGN_MAP = {
  LB: { h: 'left',   v: 'bottom' },
  CB: { h: 'center', v: 'bottom' },
  RB: { h: 'right',  v: 'bottom' },
  LM: { h: 'left',   v: 'middle' },
  CM: { h: 'center', v: 'middle' },
  RM: { h: 'right',  v: 'middle' },
  LT: { h: 'left',   v: 'top' },
  CT: { h: 'center', v: 'top' },
  RT: { h: 'right',  v: 'top' },
  L:  { h: 'left',   v: 'bottom' },
  C:  { h: 'center', v: 'bottom' },
  R:  { h: 'right',  v: 'bottom' },
};
const ALIGN_KEYS_RE = Object.keys(ALIGN_MAP)
  .sort((a, b) => b.length - a.length)
  .join('|');

// ─── Main parser ────────────────────────────────────────────────────────────

/**
 * Parse a script string and return intermediate entity definitions + errors.
 *
 * `points` lists every named point the script defines, in definition order,
 * which is what the viewer's 점 이름 overlay labels. A name assigned twice keeps
 * its first position in the list and carries the last value, matching what the
 * rest of the script sees.
 *
 * @param {string} script
 * @returns {{
 *   entities: object[],
 *   points: {name:string, x:number, y:number, line:number}[],
 *   errors: {line:number, message:string}[],
 * }}
 */
export function parseScript(script) {
  // Null prototype: a name like `toString` must not resolve to anything.
  const variables = Object.create(null);
  const entities = [];
  const errors = [];
  const points = new Map();

  // Current line type and its scale factor — CAD's CELTYPE / CELTSCALE. Set by
  // `ltype` / `ltscale`, stamped on every shape drawn after them.
  let ltype = 'CONTINUOUS';
  let ltscale = 1;

  // Where each point name was last defined, so an entity can say which lines
  // hold its geometry — what drag editing rewrites (see script-move.js).
  const pointDefLine = new Map();
  let lineNo = 0;
  /**
   * Where a point argument comes from:
   *   name   — a named point; editable on its definition line
   *   inline — a literal (x, y) on the command line itself
   *   fixed  — anything else (a name bound some other way); not editable
   */
  const ref = (token) => {
    token = token.trim();
    if (token.startsWith('(')) return { kind: 'inline', token, line: lineNo };
    if (pointDefLine.has(token)) return { kind: 'name', name: token, line: pointDefLine.get(token) };
    return { kind: 'fixed', token };
  };
  /** `at` is where the argument resolved to — what drag editing measures movement against. */
  const src = (tokens, pts) => ({
    line: lineNo,
    refs: tokens.map((t, i) => ({ ...ref(t), at: pts[i] })),
  });

  const lines = script.split('\n');
  for (let idx = 0; idx < lines.length; idx++) {
    lineNo = idx + 1;
    const line = stripComment(lines[idx]).trim();
    if (!line) continue;

    const firstNew = entities.length;
    try {
      const cmdWord = line.split(/\s+/)[0].toLowerCase();

      // ── ltype / ltscale ───────────────────────────────────
      if (cmdWord === 'ltype') {
        const name = line.slice(5).trim().toUpperCase();
        if (!(name in LINETYPES)) {
          throw new Error(
            `${name ? `Unknown line type: ${name}` : 'ltype expects a name'} — use ${LINETYPE_NAMES.join(', ')}`,
          );
        }
        ltype = name;
        continue;
      }
      if (cmdWord === 'ltscale') {
        const v = Number(safeEval(line.slice(7).trim(), variables));
        if (!(v > 0)) throw new Error('ltscale must be a positive number');
        ltscale = v;
        continue;
      }

      // ── line ──────────────────────────────────────────────
      if (cmdWord === 'line') {
        const toks = tokeniseArgs(line.slice(4));
        const pts = toks.map((t) => resolvePoint(t, variables));
        if (pts.length < 2) throw new Error(`line expects at least 2 points, got ${pts.length}`);
        for (let i = 0; i < pts.length - 1; i++) {
          entities.push({ type: 'line', start: pts[i], end: pts[i + 1], src: src([toks[i], toks[i + 1]], [pts[i], pts[i + 1]]) });
        }
        continue;
      }

      // ── circle ────────────────────────────────────────────
      if (cmdWord === 'circle') {
        const { point: center, rest, token } = extractPointAndRest(line.slice(6), variables);
        const radius = Number(safeEval(rest.join(' '), variables));
        entities.push({ type: 'circle', center, radius, src: src([token], [center]) });
        continue;
      }

      // ── arc ───────────────────────────────────────────────
      if (cmdWord === 'arc') {
        const { point: center, rest, token } = extractPointAndRest(line.slice(3), variables);
        if (rest.length !== 3) throw new Error('arc expects: arc <pt> <radius> <startAngle> <endAngle>');
        const radius = Number(safeEval(rest[0], variables));
        const sa = Number(safeEval(rest[1], variables));
        const ea = Number(safeEval(rest[2], variables));
        entities.push({ type: 'arc', center, radius, startAngle: sa, endAngle: ea, src: src([token], [center]) });
        continue;
      }

      // ── rect ──────────────────────────────────────────────
      if (cmdWord === 'rect') {
        const toks = tokeniseArgs(line.slice(4));
        const pts = toks.map((t) => resolvePoint(t, variables));
        if (pts.length !== 2) throw new Error(`rect expects 2 points, got ${pts.length}`);
        entities.push({ type: 'rect', p1: pts[0], p2: pts[1], src: src(toks, pts) });
        continue;
      }

      // ── polyline / pline ──────────────────────────────────
      if (cmdWord === 'polyline' || cmdWord === 'pline') {
        const toks = tokeniseArgs(line.slice(cmdWord.length));
        const pts = toks.map((t) => resolvePoint(t, variables));
        if (pts.length >= 2) {
          entities.push({ type: 'polyline', points: pts, src: src(toks, pts) });
        }
        continue;
      }

      // ── donut ─────────────────────────────────────────────
      if (cmdWord === 'donut') {
        const { point: center, rest, token } = extractPointAndRest(line.slice(5), variables);
        if (rest.length !== 2) throw new Error('donut expects: donut <center> <innerDia> <outerDia>');
        const innerD = Number(safeEval(rest[0], variables));
        const outerD = Number(safeEval(rest[1], variables));
        if (outerD <= innerD) throw new Error('outer diameter must be greater than inner diameter');
        entities.push({ type: 'donut', center, innerD, outerD, src: src([token], [center]) });
        continue;
      }

      // ── solid ─────────────────────────────────────────────
      if (cmdWord === 'solid') {
        const toks = tokeniseArgs(line.slice(5));
        const pts = toks.map((t) => resolvePoint(t, variables));
        if (pts.length !== 3 && pts.length !== 4) throw new Error(`solid expects 3 or 4 points, got ${pts.length}`);
        entities.push({ type: 'solid', points: pts, src: src(toks, pts) });
        continue;
      }

      // ── text ──────────────────────────────────────────────
      if (cmdWord === 'text') {
        // With alignment: text <pt> AL height "content"
        const mAlign = line.match(
          new RegExp(`^text\\s+(.+?)\\s+(${ALIGN_KEYS_RE})\\s+(\\S+)\\s+"(.+?)"\\s*$`, 'i')
        );
        if (mAlign) {
          const pos = resolvePoint(mAlign[1], variables);
          const align = ALIGN_MAP[mAlign[2].toUpperCase()];
          const height = Number(safeEval(mAlign[3], variables));
          const content = mAlign[4];
          entities.push({ type: 'text', position: pos, height, content, align, src: src([mAlign[1]], [pos]) });
          continue;
        }
        // Alignment given but height omitted — otherwise this falls through to
        // the no-align form and reports a baffling "Unknown name: CM".
        const mNoHeight = line.match(
          new RegExp(`^text\\s+(.+?)\\s+(${ALIGN_KEYS_RE})\\s+"(.+?)"\\s*$`, 'i')
        );
        if (mNoHeight) {
          throw new Error(
            `text is missing its height: text ${mNoHeight[1]} ${mNoHeight[2]} <height> "${mNoHeight[3]}"`
          );
        }

        // Without alignment: text <pt> height "content"
        const mPlain = line.match(/^text\s+(.+?)\s+(\S+)\s+"(.+?)"\s*$/i);
        if (mPlain) {
          const pos = resolvePoint(mPlain[1], variables);
          const height = Number(safeEval(mPlain[2], variables));
          const content = mPlain[3];
          entities.push({ type: 'text', position: pos, height, content, align: ALIGN_MAP.LB, src: src([mPlain[1]], [pos]) });
          continue;
        }
        throw new Error('text syntax: text <point> [LB|CB|RB|LM|CM|RM|LT|CT|RT|L|C|R] height "content"');
      }

      // ── hdim / vdim / adim ────────────────────────────────
      // <pt1> <pt2> [<pt3> ...] <tier> [sum] — the 수식계산기 (#dwg) syntax, so
      // the same dimension line moves between the two apps unchanged.
      //
      // Every consecutive pair becomes a dimension of its own, and all of them
      // share one dimension line taken from the first point: the first point
      // sets the baseline, the rest are projected onto it. That is what makes a
      // run of part dimensions line up even when the corners they measure sit
      // at different heights.
      //
      // The number after the points is a tier, not a distance. Tier 1 is the
      // first row out from the geometry, 2 the row beyond it, and the sign
      // picks the side. dxf-generator turns it into a distance using DIMSCALE,
      // so one setting re-scales the whole annotation with the drawing.
      if (cmdWord === 'hdim' || cmdWord === 'vdim' || cmdWord === 'ldim' || cmdWord === 'adim') {
        // ldim is what this project called a vertical dimension before the
        // syntax was matched to 수식계산기's; kept so older scripts still run.
        const type = cmdWord === 'ldim' ? 'vdim' : cmdWord;
        const tokens = tokeniseArgs(line.slice(cmdWord.length));
        const hasSum = tokens.length > 0 && tokens[tokens.length - 1].toLowerCase() === 'sum';
        const tierAt = tokens.length - (hasSum ? 2 : 1);
        if (tierAt < 2) {
          throw new Error(`${cmdWord} expects: ${cmdWord} <pt1> <pt2> [<pt3> ...] <tier> [sum]`);
        }
        const tier = Number(safeEval(tokens[tierAt], variables));
        if (!Number.isFinite(tier)) throw new Error(`${cmdWord} tier must be a number`);
        const ptToks = tokens.slice(0, tierAt);
        const pts = ptToks.map((t) => resolvePoint(t, variables));

        // The direction measured along. adim takes it from the first point to
        // the last, so an intermediate point need not sit exactly on that line.
        let dir;
        if (type === 'hdim') {
          dir = [1, 0];
        } else if (type === 'vdim') {
          dir = [0, 1];
        } else {
          const last = pts[pts.length - 1];
          const len = Math.hypot(last[0] - pts[0][0], last[1] - pts[0][1]);
          if (len === 0) {
            throw new Error('adim needs a non-zero distance from its first point to its last');
          }
          dir = [(last[0] - pts[0][0]) / len, (last[1] - pts[0][1]) / len];
        }

        // A pair with nothing between them along that direction draws a
        // zero-length dimension. The viewer only logs a console warning for
        // that, so reject it here where the line number can be reported.
        for (let i = 0; i < pts.length - 1; i++) {
          const span =
            (pts[i + 1][0] - pts[i][0]) * dir[0] + (pts[i + 1][1] - pts[i][1]) * dir[1];
          if (span === 0) {
            throw new Error(
              `${cmdWord} measures zero distance between points ${i + 1} and ${i + 2}`,
            );
          }
        }

        entities.push({ type, points: pts, tier, src: src(ptToks, pts) });

        // `sum` repeats the overall span one tier further out — the row a chain
        // of part dimensions is nearly always accompanied by. Two points are
        // already that span, so it would only draw them twice.
        //
        // 수식계산기 puts the total on tier 2 flat; deriving it from the tier
        // given instead is the same thing for the tier-1 chains anyone writes,
        // and keeps a chain drawn further out from landing on its own total.
        if (hasSum && pts.length > 2) {
          const sign = tier >= 0 ? 1 : -1;
          entities.push({
            type,
            points: [pts[0], pts[pts.length - 1]],
            tier: sign * (Math.abs(tier) + 1),
            src: src([ptToks[0], ptToks[ptToks.length - 1]], [pts[0], pts[pts.length - 1]]),
          });
        }
        continue;
      }

      // ── variable / point assignment ───────────────────────
      const mAssign = line.match(/^([A-Za-z_]\w*)\s*=\s*(.+)$/);
      if (mAssign) {
        const varName = mAssign[1];
        const exprStr = mAssign[2].trim();

        // Try point assignment (two comma-separated expressions)
        const parts = splitCommaTop(exprStr);
        if (parts.length === 2) {
          try {
            const px = Number(safeEval(parts[0].trim(), variables));
            const py = Number(safeEval(parts[1].trim(), variables));
            variables[varName] = new Point(px, py);
            points.set(varName, { name: varName, x: px, y: py, line: lineNo });
            pointDefLine.set(varName, lineNo);
            continue;
          } catch {
            // fall through to scalar
          }
        }
        variables[varName] = safeEval(exprStr, variables);
        // A name reused for a plain number is no longer a point to label.
        points.delete(varName);
        pointDefLine.delete(varName);
        continue;
      }

      errors.push({ line: lineNo, message: `Unknown command: ${line}` });
    } catch (e) {
      errors.push({ line: lineNo, message: e.message });
    } finally {
      if (ltype !== 'CONTINUOUS') {
        for (let i = firstNew; i < entities.length; i++) {
          if (LINED_TYPES.has(entities[i].type)) {
            entities[i].ltype = ltype;
            entities[i].ltscale = ltscale;
          }
        }
      }
    }
  }

  return { entities, points: [...points.values()], errors };
}
