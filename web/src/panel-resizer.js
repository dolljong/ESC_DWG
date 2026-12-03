/**
 * Drag handle between the script panel and the viewer.
 *
 * Dragging sets the panel's width; the viewer follows on its own because
 * DxfViewer runs with autoResize, which watches its container with a
 * ResizeObserver. The width is kept in localStorage so a reload restores it,
 * and a double-click on the handle puts the default back.
 */

const STORAGE_KEY = 'escdwg.scriptPanelWidth';
const DEFAULT_WIDTH = 380;
const MIN_WIDTH = 280;
/** The viewer keeps at least this much room, however wide the panel is dragged. */
const MIN_VIEWER = 240;

/**
 * @param {HTMLElement} panel   the script panel
 * @param {HTMLElement} handle  the splitter element right after it
 */
export function initPanelResizer(panel, handle) {
  const clamp = (w) => Math.round(Math.max(MIN_WIDTH, Math.min(w, window.innerWidth - MIN_VIEWER)));
  const apply = (w) => { panel.style.width = `${clamp(w)}px`; };

  let saved = Number(localStorage.getItem(STORAGE_KEY));
  apply(saved > 0 ? saved : DEFAULT_WIDTH);

  const save = () => {
    try { localStorage.setItem(STORAGE_KEY, String(panel.getBoundingClientRect().width)); } catch { /* private mode */ }
  };

  let startX = 0;
  let startW = 0;

  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    startX = e.clientX;
    startW = panel.getBoundingClientRect().width;
    // Capture keeps the drag alive when the pointer crosses the viewer canvas.
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add('resizing-panel');
    e.preventDefault();
  });

  handle.addEventListener('pointermove', (e) => {
    if (!handle.hasPointerCapture(e.pointerId)) return;
    apply(startW + e.clientX - startX);
  });

  const end = (e) => {
    if (!handle.hasPointerCapture(e.pointerId)) return;
    handle.releasePointerCapture(e.pointerId);
    document.body.classList.remove('resizing-panel');
    save();
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);

  handle.addEventListener('dblclick', () => {
    apply(DEFAULT_WIDTH);
    save();
  });

  // A narrower window must not leave the viewer squeezed to nothing.
  // Skipped while the panel is hidden: its width then reads 0 and would wipe
  // the user's choice.
  window.addEventListener('resize', () => {
    const w = panel.getBoundingClientRect().width;
    if (w > 0) apply(w);
  });
}
