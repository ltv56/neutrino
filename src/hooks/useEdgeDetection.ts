import { useEffect, useRef, useCallback } from 'react';
import { LAYOUT } from '@/constants/layout';

// Sidebar animation config (MUST match CSS durations in index.css)
export const SIDEBAR_ANIMATION = {
  ENTER_DURATION: 340, // .sidebar-enter animation (ms)
  EXIT_DURATION: 220, // .sidebar-exit animation (ms)
  EXIT_BUFFER: 50, // Buffer before unmount (ms)
  get TOTAL_EXIT_TIME() {
    return this.EXIT_DURATION + this.EXIT_BUFFER;
  },
} as const;

export const EDGE_CONFIG = {
  ZONES: {
    EDGE: LAYOUT.EDGE_ZONE,
  },
  TIMINGS: {
    // Short hold so a pointer passing the edge doesn't open it
    SHOW_DELAY: 200,
    HIDE_DELAY: 350,
  },
  DIMENSIONS: {
    WIDTH: LAYOUT.SIDEBAR_WIDTH,
  },
} as const;

export const isSidebarInputFocused = (): boolean => {
  const active = document.activeElement;
  return (
    active instanceof HTMLElement &&
    (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) &&
    active.closest('[data-sidebar]') !== null
  );
};

// The user is typing in the sidebar, has one of its menus or previews open, or a dialog is up.
const isSidebarBusy = (): boolean =>
  isSidebarInputFocused() ||
  document.querySelector('[data-sidebar-menu], [data-sidebar] [data-peeking], [aria-modal="true"]') !== null;

// Floating sidebar sits 6px from the edge; a small margin past its right edge keeps it open.
const SIDEBAR_KEEP_OPEN_RIGHT = 6 + LAYOUT.SIDEBAR_WIDTH + 24;

const isNearSidebar = (x: number, y: number): boolean =>
  y > LAYOUT.TITLEBAR_HEIGHT && x >= 0 && x <= SIDEBAR_KEEP_OPEN_RIGHT;

interface UseEdgeDetectionProps {
  sidebarMode: 'floating' | 'pinned';
  sidebarVisible: boolean;
  setSidebarVisible: (visible: boolean) => void;
}

interface UseEdgeDetectionReturn {
  scheduleSidebarHide: (delay?: number) => void;
  cancelSidebarHide: () => void;
}

export const useEdgeDetection = ({
  sidebarMode,
  sidebarVisible,
  setSidebarVisible,
}: UseEdgeDetectionProps): UseEdgeDetectionReturn => {
  const hideTimerRef = useRef<number | null>(null);
  const showTimerRef = useRef<number | null>(null);

  // CRITICAL: Store current state in ref to access in handlers
  const stateRef = useRef({
    sidebarVisible,
    sidebarMode,
  });

  useEffect(() => {
    stateRef.current = {
      sidebarVisible,
      sidebarMode,
    };
  }, [sidebarVisible, sidebarMode]);

  const clearShowTimer = useCallback(() => {
    if (showTimerRef.current !== null) {
      clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
  }, []);

  const clearHideTimer = useCallback(() => {
    if (hideTimerRef.current !== null) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
  }, []);

  const setShowTimer = useCallback(() => {
    clearShowTimer();
    showTimerRef.current = window.setTimeout(() => {
      setSidebarVisible(true);
      showTimerRef.current = null;
    }, EDGE_CONFIG.TIMINGS.SHOW_DELAY);
  }, [clearShowTimer, setSidebarVisible]);

  const setHideTimer = useCallback(
    (delay: number = EDGE_CONFIG.TIMINGS.HIDE_DELAY): void => {
      clearHideTimer();
      hideTimerRef.current = window.setTimeout(() => {
        hideTimerRef.current = null;
        const { sidebarVisible: visible, sidebarMode: mode } = stateRef.current;
        if (!visible || mode !== 'floating') return;
        // Check again later: focus leaving or a menu closing is the cue to hide.
        if (isSidebarBusy()) {
          setHideTimer(delay);
          return;
        }
        setSidebarVisible(false);
      }, delay);
    },
    [clearHideTimer, setSidebarVisible]
  );

  const scheduleSidebarHide = useCallback(
    (delay?: number) => {
      setHideTimer(delay);
    },
    [setHideTimer]
  );

  const cancelSidebarHide = useCallback(() => {
    clearHideTimer();
  }, [clearHideTimer]);

  // MAIN EFFECT: Hold-based edge detection
  useEffect(() => {
    if (sidebarMode !== 'floating') return;

    const handlePointerMove = (e: PointerEvent) => {
      const { clientX: x, clientY: y } = e;
      const currentState = stateRef.current;

      // Open/close by pointer position, not enter/leave: a pointer resting on the edge
      // never enters the sidebar, so leave-based hiding could leave it open for good.
      if (currentState.sidebarVisible) {
        if (isNearSidebar(x, y)) clearHideTimer();
        else if (hideTimerRef.current === null) setHideTimer();
        return;
      }

      // Skip the titlebar (app icon) and any move with a button held (text selection, drags)
      const atEdge =
        e.buttons === 0 && y > LAYOUT.TITLEBAR_HEIGHT && x >= 0 && x <= EDGE_CONFIG.ZONES.EDGE;
      if (atEdge) {
        if (showTimerRef.current === null) setShowTimer();
      } else if (showTimerRef.current !== null) {
        clearShowTimer();
      }
    };

    const handleMouseLeave = () => {
      if (showTimerRef.current !== null) {
        clearShowTimer();
      }
      const currentState = stateRef.current;
      if (
        currentState.sidebarVisible &&
        currentState.sidebarMode === 'floating'
      ) {
        setHideTimer();
      }
    };

    const handleWindowBlur = () => {
      const currentState = stateRef.current;
      if (
        currentState.sidebarVisible &&
        currentState.sidebarMode === 'floating'
      ) {
        setHideTimer();
      }
      if (showTimerRef.current !== null) {
        clearShowTimer();
      }
    };

    document.addEventListener('pointermove', handlePointerMove, {
      passive: true,
    });
    document.addEventListener('mouseleave', handleMouseLeave);
    window.addEventListener('blur', handleWindowBlur);

    return () => {
      document.removeEventListener('pointermove', handlePointerMove);
      document.removeEventListener('mouseleave', handleMouseLeave);
      window.removeEventListener('blur', handleWindowBlur);
      clearShowTimer();
    };
  }, [
    sidebarMode,
    setShowTimer,
    setHideTimer,
    clearShowTimer,
    clearHideTimer,
  ]);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      if (showTimerRef.current) clearTimeout(showTimerRef.current);
    };
  }, []);

  return {
    scheduleSidebarHide,
    cancelSidebarHide,
  };
};
