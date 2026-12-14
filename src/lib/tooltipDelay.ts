// Moving to a neighbour within this window counts as the same visit (Radix's skipDelayDuration)
const SKIP_WINDOW_MS = 300;

export function tooltipDelay(delay: number, lastClosedAt: number, now: number): number {
  return now - lastClosedAt <= SKIP_WINDOW_MS ? 0 : delay;
}
