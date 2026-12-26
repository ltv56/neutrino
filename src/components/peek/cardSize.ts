import { peekSize } from '@/lib/peek';
import { chosenPeekSize } from '@/lib/peekPreferences';

/** The size chosen in Settings, and the height the content needs, which is never more. */
export function cardSize(
  box: HTMLElement,
  contentHeight: number | null
): { full: { width: number; height: number }; height: number } {
  const full = peekSize(chosenPeekSize(), window.innerHeight);
  const around = box.offsetHeight - box.querySelector<HTMLElement>('.peek-body')!.offsetHeight;
  return { full, height: contentHeight === null ? full.height : Math.min(full.height, contentHeight + around) };
}
