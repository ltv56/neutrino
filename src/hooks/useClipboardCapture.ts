import { useCallback, useEffect, useRef, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import type { ClipboardContent } from '@/types';

const AUTO_DISMISS_MS = 6000;
const DISMISS_ANIMATION_MS = 400;

/** The smart-capture card: shows the latest clipboard item from another app, then hides itself. */
export function useClipboardCapture() {
  const [latestClipboard, setLatestClipboard] = useState<ClipboardContent | null>(null);
  const [showSmartCapture, setShowSmartCapture] = useState(false);
  const [captureCardDismissing, setCaptureCardDismissing] = useState(false);
  const dismissTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const dismissSmartCapture = useCallback(() => {
    setCaptureCardDismissing(true);
    setTimeout(() => {
      setShowSmartCapture(false);
      setCaptureCardDismissing(false);
      setLatestClipboard(null);
    }, DISMISS_ANIMATION_MS);
  }, []);

  // Cancel dismiss timer (for expand)
  const cancelDismissTimer = useCallback(() => {
    if (dismissTimerRef.current) {
      clearTimeout(dismissTimerRef.current);
      dismissTimerRef.current = undefined;
    }
  }, []);

  // Restart dismiss timer (for collapse / mouse leave)
  const restartDismissTimer = useCallback(() => {
    if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
    dismissTimerRef.current = setTimeout(() => dismissSmartCapture(), AUTO_DISMISS_MS);
  }, [dismissSmartCapture]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;

    void listen<ClipboardContent>('clipboard-changed', (event) => {
      if (event.payload.context?.app_name.toLowerCase().includes('neutrino')) return;

      if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);

      setLatestClipboard(event.payload);
      setShowSmartCapture(true);
      setCaptureCardDismissing(false);

      dismissTimerRef.current = setTimeout(() => dismissSmartCapture(), AUTO_DISMISS_MS);
    }).then((fn) => {
      // unmounted before listen() resolved
      if (cancelled) fn();
      else unlisten = fn;
    });

    return () => {
      cancelled = true;
      if (unlisten) unlisten();
      if (dismissTimerRef.current) clearTimeout(dismissTimerRef.current);
    };
  }, [dismissSmartCapture]);

  return {
    latestClipboard,
    showSmartCapture,
    captureCardDismissing,
    dismissSmartCapture,
    cancelDismissTimer,
    restartDismissTimer,
  };
}
