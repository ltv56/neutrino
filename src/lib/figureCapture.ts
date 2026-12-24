const TO_NOTE_KEY = 'neutrino.figureToNote';

/** Where a captured figure goes: straight into the open note, or wherever the reader picks each time. */
export function figuresGoToNote(): boolean {
  try {
    return window.localStorage.getItem(TO_NOTE_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function setFiguresGoToNote(next: boolean): void {
  try {
    window.localStorage.setItem(TO_NOTE_KEY, String(next));
  } catch {
    // storage is only a convenience
  }
}
