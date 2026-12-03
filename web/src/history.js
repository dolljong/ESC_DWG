/**
 * Undo / redo over whole script states.
 *
 * Every change that redraws the drawing — a drag edit, a Run Script after
 * typing, an AI edit, loading an example — records the script as it then is.
 * Undo steps back to the previous record and redo forward again; recording
 * after an undo drops the redo branch, as editors do.
 *
 * Whole snapshots rather than diffs: scripts are a few kilobytes, and a
 * snapshot can never drift out of step with the text it restores.
 */

const LIMIT = 200;

export function createHistory() {
  /** @type {string[]} */
  let states = [];
  let at = -1;

  return {
    /** Record a state; a repeat of the current one is not a new step. */
    push(script) {
      if (at >= 0 && states[at] === script) return false;
      states = states.slice(0, at + 1);
      states.push(script);
      if (states.length > LIMIT) states.shift();
      at = states.length - 1;
      return true;
    },
    current: () => (at >= 0 ? states[at] : null),
    canUndo: () => at > 0,
    canRedo: () => at < states.length - 1,
    undo() {
      if (at <= 0) return null;
      return states[--at];
    },
    redo() {
      if (at >= states.length - 1) return null;
      return states[++at];
    },
  };
}
