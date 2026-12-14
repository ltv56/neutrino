import React, { useState, useRef, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { ChevronsUpDown, Plus, Layers } from 'lucide-react';
import type { ResearchSession } from '@/types';
import Tooltip from '@/components/common/Tooltip';

interface SessionSelectorProps {
  sessions: ResearchSession[];
  currentSession: ResearchSession | null;
  onSelectSession: (session: ResearchSession) => void;
  onCreateNew: () => void;
  onViewAll?: () => void;
}

const SessionSelector: React.FC<SessionSelectorProps> = ({
  sessions,
  currentSession,
  onSelectSession,
  onCreateNew,
  onViewAll,
}) => {
  const navigate = useNavigate();
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [dropdownPosition, setDropdownPosition] = useState({ top: 0, left: 0 });

  // Calculate dropdown position when opened
  useEffect(() => {
    if (isOpen && buttonRef.current) {
      const rect = buttonRef.current.getBoundingClientRect();
      setDropdownPosition({
        top: rect.bottom + 4,
        left: rect.left,
      });
    }
  }, [isOpen]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      const clickedOutsideDropdown = dropdownRef.current && !dropdownRef.current.contains(event.target as Node);
      const clickedOutsideButton = buttonRef.current && !buttonRef.current.contains(event.target as Node);

      if (clickedOutsideDropdown && clickedOutsideButton) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  // Get recent sessions (last 5) - memoized to avoid recomputing on every render
  const recentSessions = useMemo(() => {
    return [...sessions]
      .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
      .slice(0, 5);
  }, [sessions]);

  return (
    <div className="relative">
      {/* Session Selector Button */}
      <Tooltip content={currentSession?.title || 'No Session'} placement="right">
        <button
          type="button"
          ref={buttonRef}
          aria-label={`Session: ${currentSession?.title || 'No Session'}`}
          aria-expanded={isOpen}
          onClick={() => setIsOpen(!isOpen)}
          className="flex items-center gap-1.5 h-7 px-2 rounded-md hover:bg-[var(--bg-active)] transition-colors"
          style={{
            backgroundColor: isOpen ? 'var(--bg-active)' : 'transparent',
          }}
        >
          <Layers size={14} strokeWidth={1.75} style={{ color: 'var(--fg-secondary)', flexShrink: 0 }} />
          <span
            className="text-xs font-medium truncate"
            style={{ color: 'var(--fg-primary)', maxWidth: '180px' }}
          >
            {currentSession?.title || 'No Session'}
          </span>
          <ChevronsUpDown
            size={13}
            strokeWidth={1.75}
            style={{
              color: 'var(--fg-tertiary)',
              flexShrink: 0,
            }}
          />
        </button>
      </Tooltip>

      {/* Dropdown Menu - Rendered via Portal */}
      {isOpen && createPortal(
        <div
          ref={dropdownRef}
          className="fixed rounded-lg shadow-lg motion-popover origin-top-left"
          style={{
            backgroundColor: 'var(--bg-tertiary)',
            border: '1px solid var(--bg-active)',
            width: '240px',
            maxHeight: '400px',
            overflow: 'auto',
            top: `${dropdownPosition.top}px`,
            left: `${dropdownPosition.left}px`,
            zIndex: 9999,
          }}
        >
          {/* Header */}
          <div className="px-3 py-2" style={{ borderBottom: '1px solid var(--border)' }}>
            <div className="text-xs font-semibold" style={{ color: 'var(--fg-secondary)' }}>
              RECENT SESSIONS
            </div>
          </div>

          {/* Recent Sessions */}
          <div className="py-1">
            {recentSessions.length === 0 ? (
              <div className="px-3 py-2 text-xs" style={{ color: 'var(--fg-secondary)' }}>
                No sessions yet
              </div>
            ) : (
              recentSessions.map((session) => (
                <button
                  key={session.id}
                  onClick={() => {
                    onSelectSession(session);
                    setIsOpen(false);
                  }}
                  className="w-full px-3 py-1.5 text-left hover:bg-[var(--bg-active)] transition-colors flex items-start gap-2"
                  style={{
                    backgroundColor: currentSession?.id === session.id ? 'var(--bg-active)' : 'transparent',
                  }}
                >
                  <div className="flex-1 min-w-0">
                    <div className="text-xs font-medium truncate" style={{ color: 'var(--fg-primary)' }}>
                      {session.title}
                    </div>
                    {session.goal && (
                      <div className="text-xs truncate" style={{ color: 'var(--fg-secondary)' }}>
                        {session.goal}
                      </div>
                    )}
                  </div>
                </button>
              ))
            )}
          </div>

          {/* Divider */}
          <div style={{ height: '1px', backgroundColor: 'var(--border)', margin: '4px 0' }} />

          {/* Actions */}
          <div className="py-1">
            <button
              onClick={() => {
                onCreateNew();
                setIsOpen(false);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[var(--bg-active)] transition-colors flex items-center gap-2"
            >
              <Plus size={13} style={{ color: 'var(--fg-secondary)' }} />
              <span className="text-xs" style={{ color: 'var(--fg-primary)' }}>
                New Session
              </span>
            </button>

            <button
              onClick={() => {
                if (onViewAll) {
                  onViewAll();
                } else {
                  navigate('/sessions');
                }
                setIsOpen(false);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-[var(--bg-active)] transition-colors flex items-center gap-2"
            >
              <Layers size={13} strokeWidth={1.75} style={{ color: 'var(--fg-secondary)' }} />
              <span className="text-xs" style={{ color: 'var(--fg-primary)' }}>
                View All Sessions {sessions.length > 0 && `(${sessions.length})`}
              </span>
            </button>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};

export default SessionSelector;