import { log } from '@/lib/logger';
import { windowService } from '@/services/window';

export async function openInBrowser(url: string): Promise<void> {
  try {
    await windowService.openExternalUrl(url);
  } catch (error) {
    log.error('Failed to open a link:', error);
    window.dispatchEvent(new CustomEvent('app:toast', { detail: { type: 'error', message: 'Could not open the link' } }));
  }
}
