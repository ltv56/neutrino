import React, { useState, useEffect, useRef } from 'react';
import { Search, ListFilter } from 'lucide-react';
import { FilterBadge } from './FilterBadge';
import { FilterDropdown } from './FilterDropdown';
import { ResultsSection } from './ResultsSection';
import { useSuggestions } from './useSuggestions';
import { useStaticCommands } from './useStaticCommands';
import { useSearch } from './useSearch';
import { useFilterChips } from './useFilterChips';
import { useCommands } from './useCommands';
import { useKeyboardNavigation } from './useKeyboardNavigation';
import { getDisplayValue, rebuildQueryWithFilters, buildFilterQuery, deleteBadgeFromQuery } from './utils';
import { documentService, noteService } from '@/services';
import { buildRecentItems, type RecentPaletteItem } from '@/lib/commandPalette';
import type { CommandPaletteProps } from './types';
import { useExitFade } from '@/lib/useExitFade';

const CommandPalette: React.FC<CommandPaletteProps> = ({
  isOpen,
  onClose,
  initialPrefix = '',
  actions,
  currentSessionId,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [showFilters, setShowFilters] = useState(false);
  const [recentItems, setRecentItems] = useState<RecentPaletteItem[]>([]);
  const [filterDropdownPosition, setFilterDropdownPosition] = useState({ top: 0, right: 0 });

  const inputRef = useRef<HTMLInputElement>(null);
  const backdropExitRef = useExitFade<HTMLDivElement>();
  const panelExitRef = useExitFade<HTMLDivElement>();
  const filterButtonRef = useRef<HTMLButtonElement>(null);

  const suggestions = useSuggestions(query);
  const staticCommands = useStaticCommands(actions, onClose, setQuery, inputRef);
  const { isSearching, searchResults } = useSearch(query, currentSessionId);
  const filterChips = useFilterChips(query);
  const { groupedDocuments, filteredCommands, filteredStaticCommands, parsed } = useCommands(
    query,
    searchResults,
    recentItems,
    currentSessionId,
    staticCommands,
    suggestions,
    actions,
    onClose,
    setQuery,
    inputRef
  );

  useKeyboardNavigation(isOpen, selectedIndex, setSelectedIndex, filteredCommands, inputRef);

  // after each render that may have moved the selected row
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('peek:selection', { detail: { isListOpen: isOpen } }));
  }, [isOpen, selectedIndex, filteredCommands]);

  useEffect(() => {
    if (showFilters && filterButtonRef.current) {
      const rect = filterButtonRef.current.getBoundingClientRect();
      setFilterDropdownPosition({
        top: rect.bottom + 8,
        right: window.innerWidth - rect.right,
      });
    }
  }, [showFilters]);

  useEffect(() => {
    if (isOpen) {
      inputRef.current?.focus();
      setQuery(initialPrefix);
      setSelectedIndex(0);
      setShowFilters(false);

      let cancelled = false;
      Promise.all([documentService.getAll(), noteService.getAll()])
        .then(([docs, notes]) => {
          if (!cancelled) setRecentItems(buildRecentItems(docs, notes, 6));
        })
        .catch(() => {
          if (!cancelled) setRecentItems([]);
        });
      return () => {
        cancelled = true;
      };
    }
  }, [isOpen, initialPrefix]);

  useEffect(() => {
    if (!showFilters) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (filterButtonRef.current && !filterButtonRef.current.contains(target) &&
          !target.closest('.fixed.w-64.rounded-lg.overflow-auto')) {
        setShowFilters(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showFilters]);

  const handleDeleteBadge = (chipKey: string, chipNegate?: boolean) => {
    setQuery(deleteBadgeFromQuery(query, chipKey, chipNegate));
    inputRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && e.currentTarget.selectionStart === 0 && filterChips.length > 0) {
      e.preventDefault();
      const lastChip = filterChips[filterChips.length - 1];
      handleDeleteBadge(lastChip.key, lastChip.negate);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setQuery(rebuildQueryWithFilters(query, e.target.value));
  };

  const handleInsertFilter = (filterValue: string) => {
    setQuery(buildFilterQuery(query, filterValue));
    inputRef.current?.focus();
  };

  if (!isOpen) return null;

  const displayValue = getDisplayValue(query);
  const canPeek = ['document', 'page', 'note'].includes(filteredCommands[selectedIndex]?.category);

  return (
    <>
      <div ref={backdropExitRef} className="motion-modal-backdrop fixed inset-0 z-50"
           style={{ backgroundColor: 'rgba(0, 0, 0, 0.55)', backdropFilter: 'blur(2px)' }}
           onClick={onClose} />
      <div ref={panelExitRef} data-peek-panel="true" className="command-palette-content motion-palette-panel fixed top-24 left-1/2 z-50 w-full max-w-2xl rounded-xl shadow-2xl overflow-hidden"
           style={{ backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border)' }}>
        <div className="flex items-center gap-2 px-4 py-3 relative" style={{ borderBottom: '1px solid var(--border)' }}>
          <Search size={20} style={{ color: isSearching ? 'var(--fg-primary)' : 'var(--fg-secondary)' }}
                  className={isSearching ? 'animate-pulse' : ''} />
          <div className="flex items-center gap-1.5 flex-wrap">
            {filterChips.map((chip, index) => (
              <FilterBadge
                key={`${chip.key}-${index}`}
                label={chip.label}
                value={chip.value}
                chipKey={chip.key}
                negate={chip.negate}
                onDelete={handleDeleteBadge}
              />
            ))}
          </div>
          <input ref={inputRef} type="text" value={displayValue} onChange={handleInputChange} onKeyDown={handleKeyDown}
                 placeholder="Search documents, notes, or type a command..."
                 className="flex-1 bg-transparent outline-none text-sm border-none min-w-0"
                 style={{ color: 'var(--fg-primary)' }} />
          <button ref={filterButtonRef} onClick={() => setShowFilters(!showFilters)}
                  className="flex items-center gap-1.5 px-2 py-1 rounded text-xs hover:bg-[var(--bg-tertiary)] transition-colors"
                  style={{ border: '1px solid var(--border)', color: 'var(--fg-secondary)' }}>
            <ListFilter size={14} strokeWidth={1.75} />
            <span>Filters</span>
          </button>
        </div>
        <div className="max-h-96 overflow-y-auto">
          <ResultsSection
            query={query}
            searchText={parsed.searchText}
            recentItems={recentItems}
            suggestions={suggestions}
            documents={groupedDocuments}
            pages={searchResults.pages}
            notes={searchResults.notes}
            sessions={searchResults.sessions || []}
            staticCommands={filteredStaticCommands}
            selectedIndex={selectedIndex}
            filteredCommands={filteredCommands}
            onDocumentClick={(id, title, page) => {
              actions.onOpenDocument(id, title, page);
              onClose();
            }}
            onNoteClick={(id, title) => {
              actions.onOpenNote(id, title);
              onClose();
            }}
            isSearching={isSearching}
          />
        </div>
        <div className="@container flex items-center justify-between px-4 py-2 text-xs"
             style={{ borderTop: '1px solid var(--border)', backgroundColor: 'var(--bg-card)', color: 'var(--fg-secondary)' }}>
          <div className="flex items-center gap-4">
            {[['↑↓', 'Navigate'], ['↵', 'Select'], ['ESC', 'Close']].map(([key, label]) => (
              <div key={label} className="flex items-center gap-1.5">
                <kbd className="px-1.5 py-0.5 rounded text-xs font-medium"
                     style={{ backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--fg-secondary)' }}>
                  {key}
                </kbd>
                <span>{label}</span>
              </div>
            ))}
            {/* a button too: some input methods keep Ctrl+Space for themselves */}
            <button
              type="button"
              data-peek-toggle="true"
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => window.dispatchEvent(new Event('peek:toggle'))}
              className={`flex items-center gap-1.5 whitespace-nowrap rounded transition-colors hover:text-[var(--fg-primary)] ${canPeek ? '' : 'invisible'}`}
            >
              <kbd className="px-1.5 py-0.5 rounded text-xs font-medium"
                   style={{ backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--fg-secondary)' }}>
                Ctrl+Space
              </kbd>
              <span>Peek</span>
            </button>
          </div>
          <div className="flex items-center gap-1 @max-lg:hidden">
            {['Ctrl', 'K'].map((key) => (
              <kbd key={key} className="px-1.5 py-0.5 rounded text-xs font-medium"
                   style={{ backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border)', color: 'var(--fg-secondary)' }}>
                {key}
              </kbd>
            ))}
          </div>
        </div>
      </div>
      {showFilters && <FilterDropdown position={filterDropdownPosition} onInsertFilter={handleInsertFilter} onClose={() => setShowFilters(false)} />}
    </>
  );
};

export default CommandPalette;
