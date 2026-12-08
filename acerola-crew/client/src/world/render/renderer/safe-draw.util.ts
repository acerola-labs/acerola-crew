/** Runs a drawing that may fail on incomplete art (a stub): the world must keep drawing. */
export function safeDraw(draw: () => void): void {
  try {
    draw();
  } catch {
    // incomplete art (a stub) must not take the world down
  }
}
