import { DxfViewer } from 'dxf-viewer';
import { parseScript } from './script-parser.js';
import { generateDxf, dimensionOutline } from './dxf-generator.js';
import { SCRIPT_HELP_HTML } from './script-help.js';
import { SCRIPT_EXAMPLES } from './script-examples.js';
import { createPointOverlay } from './point-labels.js';
import { initDimSettings } from './dim-settings.js';
import { initChat } from './llm/chat-ui.js';
import { detectDxfEncoding, fetchBytes } from './dxf-encoding.js';
import { initPanelResizer } from './panel-resizer.js';
import { createDragEditor } from './drag-edit.js';
import { createHistory } from './history.js';

// ─── Viewer initialisation ─────────────────────────────────────────────────
const container = document.getElementById('viewer');
const viewer = new DxfViewer(container, {
  autoResize: true,
  antialias: true,
  blackWhiteInversion: true,
  colorCorrection: true,
});
viewer.Subscribe('message', (e) => console.log('Viewer message:', e));

// Mouse buttons, CAD style: the left button selects (drag-edit.js), the wheel
// button pans, the wheel zooms. The viewer builds fresh controls on every load
// with left = pan, so its factory is wrapped to remap them each time.
// THREE.MOUSE.PAN; `three` is only a dependency of dxf-viewer, not of this app.
const MOUSE_PAN = 2;
const createControls = viewer._CreateControls.bind(viewer);
viewer._CreateControls = () => {
  createControls();
  viewer.controls.mouseButtons = { LEFT: -1, MIDDLE: MOUSE_PAN, RIGHT: -1 };
};

// ─── DOM references ─────────────────────────────────────────────────────────
const fileInput     = document.getElementById('fileInput');
const fileName      = document.getElementById('fileName');
const status        = document.getElementById('status');
const toggleBtn     = document.getElementById('toggleScript');
const scriptPanel   = document.getElementById('script-panel');
const scriptEditor  = document.getElementById('script-editor');
const runScriptBtn  = document.getElementById('run-script-btn');
const saveDxfBtn    = document.getElementById('save-dxf-btn');
const errorsDiv     = document.getElementById('script-errors');
const pointsBtn     = document.getElementById('show-points-btn');
const helpBtn       = document.getElementById('showHelp');
const helpOverlay   = document.getElementById('help-overlay');
const helpBody      = document.getElementById('help-body');
const exampleSelect = document.getElementById('example-select');

// ─── Load DXF helper ────────────────────────────────────────────────────────
// 파일을 먼저 받아 인코딩(UTF-8 / CP949 등)을 판별한 뒤 뷰어에 넘긴다.
// dxf-viewer 는 fileEncoding 을 생성 옵션으로만 받으므로 파일마다 바꿔 끼운다.
// 받은 바이트는 blob URL 로 넘겨 같은 파일을 두 번 내려받지 않는다.
async function loadDxf(url, name) {
  fileName.textContent = name;
  status.textContent = 'Loading...';
  let blobUrl = null;
  try {
    viewer.Clear();
    const bytes = await fetchBytes(url, (received, total) => {
      const pct = total ? Math.round((received / total) * 100) : 0;
      status.textContent = `fetch: ${pct}%`;
    });
    const { encoding, version, codepage } = detectDxfEncoding(bytes);
    console.log(`DXF encoding: ${encoding} (version ${version ?? '?'}, codepage ${codepage ?? '-'})`);
    viewer.options.fileEncoding = encoding;
    blobUrl = URL.createObjectURL(new Blob([bytes]));
    await viewer.Load({
      url: blobUrl,
      fonts: ['./fonts/malgun.ttf'],
      progressCbk: (phase, processed, total) => {
        const pct = total ? Math.round((processed / total) * 100) : 0;
        status.textContent = `${phase}: ${pct}%`;
      },
      workerFactory: null,
    });
    status.textContent = 'Done';
  } catch (err) {
    status.textContent = 'Error: ' + err.message;
    console.error(err);
  } finally {
    if (blobUrl) URL.revokeObjectURL(blobUrl);
  }
}

// ─── File open ──────────────────────────────────────────────────────────────
fileInput.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  // An opened file has no script behind it, so nothing on it can be dragged.
  dragEditor.setEntities([]);
  lastRunScript = null;
  await loadDxf(URL.createObjectURL(file), file.name);
});

// ─── Load example ───────────────────────────────────────────────────────────
document.getElementById('loadExample').addEventListener('click', () => {
  dragEditor.setEntities([]);
  lastRunScript = null;
  loadDxf('./T-011.dxf', 'T-011.dxf');
});

// ─── Script panel toggle ────────────────────────────────────────────────────
initPanelResizer(scriptPanel, document.getElementById('panel-resizer'));

toggleBtn.addEventListener('click', () => {
  scriptPanel.classList.toggle('visible');
  toggleBtn.classList.toggle('active');
  // Trigger viewer resize after layout change
  window.dispatchEvent(new Event('resize'));
});

// ─── Script help dialog ─────────────────────────────────────────────────────
// Content is static authored markup from script-help.js, never user input.
helpBody.innerHTML = SCRIPT_HELP_HTML;

function setHelpVisible(visible) {
  helpOverlay.classList.toggle('visible', visible);
  helpBtn.classList.toggle('active', visible);
  // Always reopen at the top rather than wherever the last reader left off.
  if (visible) helpBody.scrollTop = 0;
}

helpBtn.addEventListener('click', () => {
  setHelpVisible(!helpOverlay.classList.contains('visible'));
});
document.getElementById('help-close').addEventListener('click', () => setHelpVisible(false));

// Clicking the backdrop closes; clicking inside the dialog must not.
helpOverlay.addEventListener('click', (e) => {
  if (e.target === helpOverlay) setHelpVisible(false);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') setHelpVisible(false);
});

// ─── Example scripts ────────────────────────────────────────────────────────
// The dropdown owns the editor's initial content, so the examples file is the
// single source of truth for it rather than markup in index.html.
SCRIPT_EXAMPLES.forEach((ex, i) => {
  const opt = document.createElement('option');
  opt.value = String(i);
  opt.textContent = ex.name;
  exampleSelect.appendChild(opt);
});

/** Text of the example currently in the editor, to detect the user's own edits. */
let loadedExample = SCRIPT_EXAMPLES[0].script;
scriptEditor.value = loadedExample;

exampleSelect.addEventListener('change', () => {
  const ex = SCRIPT_EXAMPLES[Number(exampleSelect.value)];
  // Hand-written work is the one thing here that cannot be recovered — an
  // untouched example can always be picked again.
  if (scriptEditor.value.trim() && scriptEditor.value !== loadedExample) {
    if (!confirm(`편집한 내용이 사라집니다. "${ex.name}" 예제를 불러올까요?`)) {
      // Put the picker back on whatever is actually in the editor.
      const prev = SCRIPT_EXAMPLES.findIndex((e) => e.script === loadedExample);
      exampleSelect.value = String(prev === -1 ? 0 : prev);
      return;
    }
  }
  loadedExample = ex.script;
  scriptEditor.value = ex.script;
  runScript();
});

// ─── Point name overlay ─────────────────────────────────────────────────────
// Red dot + name at every point the script defines, so a drawing can be talked
// about — and asked of the AI — by point name rather than by coordinate.
const pointOverlay = createPointOverlay(viewer, container);

pointsBtn.addEventListener('click', () => {
  const on = !pointOverlay.isVisible();
  pointsBtn.classList.toggle('active', on);
  pointOverlay.setVisible(on);
  // Show what is in the editor right now, which need not be what was last run.
  if (on) refreshPoints();
});

/**
 * Re-read the points from the editor without touching the error panel.
 *
 * Typing is not a failed run: half-written lines would otherwise flash errors
 * at every keystroke. Whatever parses still yields its points, so a new point
 * appears the moment its line is complete.
 */
function refreshPoints() {
  if (!pointOverlay.isVisible()) return;
  pointOverlay.setPoints(parseScript(scriptEditor.value).points);
}

scriptEditor.addEventListener('input', refreshPoints);

// ─── Dimension settings ─────────────────────────────────────────────────────
// Appearance only — the script says what to measure, this says how it looks.
// Changes redraw immediately so the dialog's effect is visible while it is open.
const dimSettings = initDimSettings({
  getEntities: () => {
    // Quiet parse: the dialog only needs the drawing's size for its auto-scale
    // readout, and must not report script errors on the user's behalf.
    try {
      return parseScript(scriptEditor.value).entities;
    } catch {
      return [];
    }
  },
  onChange: () => runScript(),
});

// ─── Run script ─────────────────────────────────────────────────────────────
runScriptBtn.addEventListener('click', runScript);

/** Parse the editor, reporting any errors in the panel. */
function parseEditor() {
  // Untrimmed: entities remember their line numbers for drag editing, and
  // trimming leading blank lines would shift every one of them.
  const script = scriptEditor.value;
  if (!script.trim()) return [];

  const { entities, points, errors } = parseScript(script);

  if (errors.length > 0) {
    errorsDiv.style.display = 'block';
    errorsDiv.textContent = errors.map((e) => `Line ${e.line}: ${e.message}`).join('\n');
  } else {
    errorsDiv.style.display = 'none';
    errorsDiv.textContent = '';
  }
  pointOverlay.setPoints(points);
  return entities;
}

/** The script text the drawing on screen was made from; null for an opened file. */
let lastRunScript = null;

/**
 * @param {{keepView?: boolean}} [opts]  keepView: stay where the user is looking
 *   instead of fitting the new drawing — for drag edits, where a jump to the
 *   whole drawing after every drop would lose the place being worked on.
 */
async function runScript(opts = {}) {
  const script = scriptEditor.value;
  // Every redraw is an undo step: typed changes, AI edits, examples and drags
  // all come through here. Undo itself restores a recorded state, so it does
  // not record again.
  history.push(script);
  updateHistoryButtons();
  const entities = parseEditor();
  if (entities.length === 0) return;

  const view = opts.keepView ? currentView() : null;
  try {
    const dxfString = generateDxf(entities, { dim: dimSettings.get() });
    const blob = new Blob([dxfString], { type: 'application/dxf' });
    const url = URL.createObjectURL(blob);
    await loadDxf(url, 'script output');
    if (view) restoreView(view);
    lastRunScript = script;
    dragEditor.setEntities(entities);
  } catch (err) {
    errorsDiv.style.display = 'block';
    errorsDiv.textContent += `\nDXF generation error: ${err.message}`;
    console.error(err);
  }
}

/** What the camera shows, in drawing coordinates (the scene origin moves between loads). */
function currentView() {
  const cam = viewer.GetCamera();
  const origin = viewer.GetOrigin();
  if (!cam || !origin) return null;
  return {
    x: cam.position.x + origin.x,
    y: cam.position.y + origin.y,
    width: (cam.right - cam.left) / cam.zoom,
  };
}

function restoreView(v) {
  const origin = viewer.GetOrigin() ?? { x: 0, y: 0 };
  viewer.SetView({ x: v.x - origin.x, y: v.y - origin.y }, v.width);
  viewer.Render();
}

// ─── Selection and drag editing ─────────────────────────────────────────────
// Select shapes with the left button (click, window, crossing) and drag them —
// the script's point definitions follow; see drag-edit.js for the gestures and
// script-move.js for how the text changes.
const dragEditor = createDragEditor({
  viewer,
  container,
  getScript: () => scriptEditor.value,
  isCurrent: () => lastRunScript !== null && scriptEditor.value === lastRunScript,
  commit: (next) => {
    replaceEditorText(next);
    runScript({ keepView: true });
  },
  selectLine,
  notify: (msg) => { status.textContent = msg; },
  dimOutline: (ent, all) => dimensionOutline(ent, all, dimSettings.get()),
});

/**
 * Put new text in the editor and scroll to where it first differs. Undo is the
 * app's own (see history below), not the textarea's, so a plain assignment.
 */
function replaceEditorText(next) {
  const prev = scriptEditor.value;
  let a = 0;
  while (a < prev.length && a < next.length && prev[a] === next[a]) a++;
  scriptEditor.value = next;
  scriptEditor.dispatchEvent(new Event('input'));
  scrollEditorTo(a);
}

// ─── Undo / redo ────────────────────────────────────────────────────────────
// Steps are script states recorded by runScript. Undo puts the previous one
// back and redraws in place.
const history = createHistory();
const undoBtn = document.getElementById('undo-btn');
const redoBtn = document.getElementById('redo-btn');

function updateHistoryButtons() {
  // Typed but not yet run text counts as a step to go back from.
  const dirty = history.current() !== null && scriptEditor.value !== history.current();
  undoBtn.disabled = !(history.canUndo() || dirty);
  redoBtn.disabled = !history.canRedo() || dirty;
}

function restoreState(script) {
  if (script === null) return;
  replaceEditorText(script);
  runScript({ keepView: true });
  status.textContent = '';
}

function undo() {
  // Unrun typing first becomes a step of its own, so redo can bring it back.
  if (scriptEditor.value !== history.current()) history.push(scriptEditor.value);
  restoreState(history.undo());
  updateHistoryButtons();
}

function redo() {
  restoreState(history.redo());
  updateHistoryButtons();
}

undoBtn.addEventListener('click', undo);
redoBtn.addEventListener('click', redo);
scriptEditor.addEventListener('input', updateHistoryButtons);

// Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z). In the script editor, typing that has not
// been run yet keeps the textarea's own undo; once the editor holds a recorded
// state — right after a drag or a run — the keys step through the drawing's
// history instead. Other text fields (the AI chat) keep their own undo.
window.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  const isUndo = k === 'z' && !e.shiftKey;
  const isRedo = k === 'y' || (k === 'z' && e.shiftKey);
  if (!isUndo && !isRedo) return;
  const t = e.target;
  const inField = t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement;
  if (inField && (t !== scriptEditor || scriptEditor.value !== history.current())) return;
  e.preventDefault();
  if (isUndo) undo();
  else redo();
}, true);

/** Select a whole line of the editor and scroll it into view. */
function selectLine(lineNo) {
  const lines = scriptEditor.value.split('\n');
  let start = 0;
  for (let i = 0; i < lineNo - 1 && i < lines.length; i++) start += lines[i].length + 1;
  const end = start + (lines[lineNo - 1]?.length ?? 0);
  scriptEditor.focus({ preventScroll: true });
  scriptEditor.setSelectionRange(start, end);
  scrollEditorTo(start);
  status.textContent = `Line ${lineNo}`;
}

function scrollEditorTo(offset) {
  const line = scriptEditor.value.slice(0, offset).split('\n').length;
  const lh = parseFloat(getComputedStyle(scriptEditor).lineHeight) || 20;
  const target = (line - 1) * lh;
  const top = scriptEditor.scrollTop;
  if (target < top || target > top + scriptEditor.clientHeight - 2 * lh) {
    scriptEditor.scrollTop = Math.max(0, target - scriptEditor.clientHeight / 3);
  }
}

// ─── Save DXF ───────────────────────────────────────────────────────────────
// Downloads what the script describes, not what the viewer happens to be
// showing: the file is written with forCad so donuts and solids arrive as
// entities a CAD user can edit rather than as the triangles the viewer needs.
saveDxfBtn.addEventListener('click', () => {
  const entities = parseEditor();
  if (entities.length === 0) return;

  let dxfString;
  try {
    dxfString = generateDxf(entities, { forCad: true, dim: dimSettings.get() });
  } catch (err) {
    errorsDiv.style.display = 'block';
    errorsDiv.textContent += `\nDXF generation error: ${err.message}`;
    console.error(err);
    return;
  }

  const url = URL.createObjectURL(new Blob([dxfString], { type: 'application/dxf' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = dxfFileName();
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoking straight away can cancel the download in some browsers; one turn
  // of the event loop is enough for it to have started.
  setTimeout(() => URL.revokeObjectURL(url), 0);
});

/**
 * Name the download after the example in the editor, so saving several in a row
 * does not produce a pile of drawing (1).dxf. Falls back once edited.
 */
function dxfFileName() {
  const ex = SCRIPT_EXAMPLES[Number(exampleSelect.value)];
  if (!ex || scriptEditor.value !== ex.script) return 'drawing.dxf';
  // Drop the leading "1. " and anything the filesystem would rather not see.
  const base = ex.name.replace(/^\d+\.\s*/, '').replace(/[\\/:*?"<>|]/g, '').trim();
  return `${base || 'drawing'}.dxf`;
}

// ─── AI chat panel ──────────────────────────────────────────────────────────
initChat({
  getScript: () => scriptEditor.value,
  setScript: (s) => { scriptEditor.value = s; },
  run: runScript,
});

// ─── Tab key support in textarea ────────────────────────────────────────────
scriptEditor.addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault();
    const start = scriptEditor.selectionStart;
    const end = scriptEditor.selectionEnd;
    scriptEditor.value =
      scriptEditor.value.substring(0, start) + '    ' + scriptEditor.value.substring(end);
    scriptEditor.selectionStart = scriptEditor.selectionEnd = start + 4;
  }
});

// ─── View-only Mode (Iframe Integration) ────────────────────────────────────
const urlParams = new URLSearchParams(window.location.search);
if (urlParams.get('viewOnly') === 'true') {
  document.getElementById('toolbar').style.display = 'none';
  document.getElementById('script-panel').style.display = 'none';
  document.getElementById('script-panel').classList.remove('visible');
  document.getElementById('content-area').style.height = '100vh';
  
  // Trigger viewer resize after layout change
  window.dispatchEvent(new Event('resize'));

  const dxfUrl = urlParams.get('dxfUrl');
  if (dxfUrl) {
    loadDxf(dxfUrl, decodeURIComponent(dxfUrl.split('/').pop() || '도면'));
  }
}
