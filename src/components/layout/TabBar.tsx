import React, { useRef, useState, useEffect } from 'react';
import { X, ChevronLeft, ChevronRight } from 'lucide-react';
import Tooltip from '@/components/common/Tooltip';
import { nextTabIndex } from '@/lib/tabNavigation';
import { useSlidingHover } from '@/lib/useSlidingHover';

import './TabBar.css';

import type { OpenAt } from '@/lib/pdfStartPage';

export interface Tab {
  id: string;
  title: string;
  content?: React.ReactNode;
  type?: 'document' | 'chat' | 'welcome' | 'note' | 'library' | 'sessions' | 'trash' | 'inbox';
  documentId?: string;
  noteId?: string;
  openAt?: OpenAt; // For document tabs - the page a link asked for
  // Position restoration data
  scrollPosition?: number;
}

interface TabBarProps {
  tabs: Tab[];
  activeTabId: string;
  onTabChange: (tabId: string) => void;
  onTabClose: (tabId: string) => void;
  showCloseOnSingleTab?: boolean; // Optional - show close button even with single tab (for split view)
  isRightmost?: boolean; // Reserve space for toolbar buttons if this is the rightmost panel
  isFocused?: boolean; // Visual indicator for focused panel
}

const TabBar: React.FC<TabBarProps> = ({
  tabs,
  activeTabId,
  onTabChange,
  onTabClose,
  showCloseOnSingleTab = false,
  isRightmost = true, // Default true for single panel
  isFocused = true, // Default true for single panel
}) => {
  const navRef = useRef<HTMLElement>(null);
  const scrollContainerRef = useRef<HTMLUListElement>(null);
  const hoverRef = useRef<HTMLDivElement>(null);
  useSlidingHover(scrollContainerRef, hoverRef, '.tab:not(.tab-active)');
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [hasOverflow, setHasOverflow] = useState(false);

  const handleCloseTab = (tabId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (tabs.length === 1 && !showCloseOnSingleTab) return;
    onTabClose(tabId);
  };

  const checkScroll = () => {
    if (scrollContainerRef.current) {
      const { scrollLeft, scrollWidth, clientWidth } = scrollContainerRef.current;
      setCanScrollLeft(scrollLeft > 0);
      setCanScrollRight(scrollLeft < scrollWidth - clientWidth - 1);
      setHasOverflow(scrollWidth > clientWidth + 1);
    }
  };

  useEffect(() => {
    const timer = setTimeout(checkScroll, 0);
    const container = scrollContainerRef.current;
    if (container) {
      container.addEventListener('scroll', checkScroll);
      window.addEventListener('resize', checkScroll);
      const observer = new ResizeObserver(checkScroll);
      observer.observe(container);
      return () => {
        clearTimeout(timer);
        observer.disconnect();
        container.removeEventListener('scroll', checkScroll);
        window.removeEventListener('resize', checkScroll);
      };
    }
  }, [tabs]);

  // Keep the active tab in view when it changes, the pane narrows (split view) or the scroll arrows take room.
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const reveal = () => {
      const tab = container.querySelector<HTMLElement>('.tab-active');
      if (!tab) return;
      // Scroll only this strip; scrollIntoView would also move clipped ancestors.
      // 10: the strip's side padding, where the active tab's curves sit
      const left = tab.offsetLeft - 10;
      const right = tab.offsetLeft + tab.offsetWidth + 10;
      if (left < container.scrollLeft) {
        container.scrollLeft = left;
      } else if (right > container.scrollLeft + container.clientWidth) {
        container.scrollLeft = right - container.clientWidth;
      }
    };
    reveal();
    // Watch the whole bar, not the strip: scrolling by the arrows must not be pulled back to the active tab.
    const observer = new ResizeObserver(reveal);
    if (navRef.current) observer.observe(navRef.current);
    return () => observer.disconnect();
  }, [activeTabId, tabs.length, hasOverflow]);

  // Vertical wheel scrolls the strip sideways, like a browser tab bar.
  useEffect(() => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const handleWheel = (e: WheelEvent) => {
      if (e.deltaX !== 0 || container.scrollWidth <= container.clientWidth) return;
      e.preventDefault();
      container.scrollLeft += e.deltaY;
    };
    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, []);

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLLIElement>, index: number, tabId: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onTabChange(tabId);
      return;
    }
    const target = nextTabIndex(index, tabs.length, e.key);
    if (target === null) return;
    e.preventDefault();
    scrollContainerRef.current?.querySelectorAll<HTMLLIElement>('[role="tab"]')[target]?.focus();
  };

  const scroll = (direction: 'left' | 'right') => {
    if (scrollContainerRef.current) {
      const scrollAmount = 150;
      scrollContainerRef.current.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth',
      });
    }
  };

  return (
    <nav
      ref={navRef}
      className={`flex items-center relative min-w-0 w-full overflow-x-clip ${isFocused ? 'tabbar-focused' : ''}`}
      style={{
        height: 'var(--tabbar-height)',
        paddingLeft: '8px',
        paddingRight: isRightmost ? '70px' : '8px', // Reserve space only if rightmost panel
        position: 'relative'
      }}
      aria-label="Tab navigation"
    >
      {/* Left scroll button */}
      {hasOverflow && (
        <Tooltip content="Scroll left" placement="bottom">
          <button
            onClick={() => scroll('left')}
            disabled={!canScrollLeft}
            className="flex-shrink-0 p-1 mb-1 rounded text-secondary hover:bg-tertiary transition-[background-color,color,opacity] duration-150 disabled:opacity-30 disabled:pointer-events-none"
            style={{ position: 'relative', zIndex: 20 }}
            aria-label="Scroll tabs left"
          >
            <ChevronLeft size={16} />
          </button>
        </Tooltip>
      )}

      {/* Tabs container as ul for semantic HTML */}
      <ul
        ref={scrollContainerRef}
        className="flex items-end overflow-x-auto h-full flex-1 min-w-0 relative"
        style={{
          gap: '2px',
          zIndex: 10,
          // 2px taller than the bar: overflow-x clips y too, and the active tab overlaps the content border by 2px
          alignSelf: 'flex-start',
          height: 'calc(100% + 2px)',
          paddingBottom: '2px',
          scrollbarWidth: 'none',
          msOverflowStyle: 'none',
          // Constant so the strip does not shift when scrolling reaches an end. Must be >= curve-size for proper clipping.
          paddingLeft: '10px',
          paddingRight: '10px',
        }}
        role="tablist"
      >
        <style>{`
          .flex.items-end.overflow-x-auto::-webkit-scrollbar { 
            display: none; 
          }
        `}</style>

        <div ref={hoverRef} className="sliding-hover-indicator" aria-hidden="true" />

        {tabs.map((tab, index) => {
          const isActive = activeTabId === tab.id;
          return (
            <li
              key={tab.id}
              onClick={() => onTabChange(tab.id)}
              onKeyDown={(e) => handleTabKeyDown(e, index, tab.id)}
              tabIndex={isActive ? 0 : -1}
              className={`
        tab flex items-center gap-2 px-3 cursor-pointer
        ${isActive
                  ? 'tab-active bg-secondary text-primary'
                  : 'bg-transparent text-secondary hover:text-primary'
                }
      `}
              style={{
                maxWidth: '200px',
                minWidth: 0,
                flexShrink: 0,
              }}
              role="tab"
              aria-selected={isActive}
              aria-controls={`tabpanel-${tab.id}`}
              id={`tab-${tab.id}`}
            >
              {/* Curve elements for the active tab */}
              {isActive && (
                <>
                  <span className="tab-curve-left" />
                  <span className="tab-curve-right" />
                </>
              )}

              <Tooltip content={tab.title} placement="bottom">
                <div style={{ maxWidth: '150px', minWidth: 0, overflow: 'hidden' }}>
                  <span className="text-xs font-medium truncate block">
                    {tab.title}
                  </span>
                </div>
              </Tooltip>

              {(tabs.length > 1 || showCloseOnSingleTab) && (
                <button
                  onClick={(e) => handleCloseTab(tab.id, e)}
                  className="close-btn flex-shrink-0 p-0.5 rounded text-secondary hover:bg-active"
                  aria-label={`Close ${tab.title} tab`}
                >
                  <X size={14} />
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {/* Right scroll button */}
      {hasOverflow && (
        <Tooltip content="Scroll right" placement="bottom">
          <button
            onClick={() => scroll('right')}
            disabled={!canScrollRight}
            className="flex-shrink-0 p-1 mb-1 rounded text-secondary hover:bg-tertiary transition-[background-color,color,opacity] duration-150 disabled:opacity-30 disabled:pointer-events-none"
            style={{ position: 'relative', zIndex: 20 }}
            aria-label="Scroll tabs right"
          >
            <ChevronRight size={16} />
          </button>
        </Tooltip>
      )}
    </nav>
  );
};

export default TabBar;