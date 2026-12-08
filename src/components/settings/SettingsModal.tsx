import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Moon, SlidersHorizontal, Sun, BookOpen, X } from 'lucide-react';
import { useToolbarPreference } from '@/hooks';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';

const COMMENTS_OPEN_KEY = 'neutrino.commentsOpen';

type SettingsCategory = 'appearance' | 'workspace';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const CATEGORIES: Array<{ id: SettingsCategory; label: string; icon: typeof Sun }> = [
  { id: 'appearance', label: 'Appearance', icon: SlidersHorizontal },
  { id: 'workspace', label: 'Reader & Editor', icon: BookOpen },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({ isOpen, onClose }) => {
  const [category, setCategory] = useState<SettingsCategory>('appearance');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('neutrino-theme');
    if (saved === 'light' || saved === 'dark') return saved;
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  });
  const [commentsDefault, setCommentsDefault] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(COMMENTS_OPEN_KEY) !== 'false';
    } catch {
      return true;
    }
  });
  const { showToolbar, toggleToolbar } = useToolbarPreference();

  useEffect(() => {
    if (!isOpen) return;
    const syncTheme = () => {
      const isLight = document.documentElement.getAttribute('data-theme') === 'light';
      setTheme(isLight ? 'light' : 'dark');
    };
    syncTheme();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('storage', syncTheme);
    window.addEventListener('neutrino:theme-changed', syncTheme);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('storage', syncTheme);
      window.removeEventListener('neutrino:theme-changed', syncTheme);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const applyTheme = (next: 'dark' | 'light') => {
    setTheme(next);
    if (next === 'dark') {
      document.documentElement.removeAttribute('data-theme');
      localStorage.setItem('neutrino-theme', 'dark');
    } else {
      document.documentElement.setAttribute('data-theme', 'light');
      localStorage.setItem('neutrino-theme', 'light');
    }
    window.dispatchEvent(new Event('neutrino:theme-changed'));
  };

  const toggleCommentsDefault = () => {
    const next = !commentsDefault;
    setCommentsDefault(next);
    try {
      window.localStorage.setItem(COMMENTS_OPEN_KEY, String(next));
    } catch {
      // storage is only a convenience
    }
  };

  const activeCategory = CATEGORIES.find((c) => c.id === category) ?? CATEGORIES[0];

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-6"
      style={{ backgroundColor: 'rgba(0, 0, 0, 0.55)', backdropFilter: 'blur(2px)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className="w-full max-w-xl min-h-[280px] max-h-[75vh] rounded-xl overflow-hidden flex shadow-2xl"
        style={{
          backgroundColor: 'var(--bg-primary)',
          border: '1px solid var(--border)',
        }}
      >
        {/* Left category rail */}
        <nav
          aria-label="Settings sections"
          className="w-40 shrink-0 p-2 flex flex-col gap-0.5"
          style={{
            backgroundColor: 'var(--bg-secondary)',
            borderRight: '1px solid var(--border-light)',
          }}
        >
          <div
            className="px-2 py-1.5 text-[11px] font-semibold uppercase tracking-wider"
            style={{ color: 'var(--fg-tertiary)' }}
          >
            Settings
          </div>
          {CATEGORIES.map(({ id, label, icon: Icon }) => {
            const active = category === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setCategory(id)}
                className={`flex items-center gap-2 px-2 py-1.5 rounded-md text-xs text-left transition-colors ${FOCUS_RING_CLASS}`}
                style={{
                  backgroundColor: active ? 'var(--bg-active)' : 'transparent',
                  color: active ? 'var(--fg-primary)' : 'var(--fg-secondary)',
                  fontWeight: active ? 500 : 400,
                }}
              >
                <Icon size={13} strokeWidth={1.75} className="shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Right content */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div
            className="h-10 px-4 shrink-0 flex items-center justify-between"
            style={{ borderBottom: '1px solid var(--border-light)' }}
          >
            <h2 className="text-[13px] font-semibold" style={{ color: 'var(--fg-primary)' }}>
              {activeCategory.label}
            </h2>
            <button
              type="button"
              aria-label="Close settings"
              onClick={onClose}
              className={`w-6 h-6 grid place-items-center rounded text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)] hover:bg-[var(--bg-active)] transition-colors ${FOCUS_RING_CLASS}`}
            >
              <X size={14} strokeWidth={1.75} />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto px-4 py-1 divide-y" style={{ borderColor: 'var(--border-light)' }}>
            {category === 'appearance' ? (
              <div className="py-3 flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13px] font-medium" style={{ color: 'var(--fg-primary)' }}>
                    Theme
                  </div>
                  <div className="text-xs mt-0.5" style={{ color: 'var(--fg-tertiary)' }}>
                    Switch between dark and light surfaces.
                  </div>
                </div>
                <div
                  className="inline-flex rounded-md p-0.5 shrink-0"
                  style={{ backgroundColor: 'var(--bg-secondary)', border: '1px solid var(--border)' }}
                >
                  {(['dark', 'light'] as const).map((option) => {
                    const active = theme === option;
                    const Icon = option === 'dark' ? Moon : Sun;
                    return (
                      <button
                        key={option}
                        type="button"
                        aria-pressed={active}
                        onClick={() => applyTheme(option)}
                        className={`h-6 px-2.5 rounded text-xs font-medium inline-flex items-center gap-1.5 transition-colors ${FOCUS_RING_CLASS}`}
                        style={{
                          backgroundColor: active ? 'var(--bg-active)' : 'transparent',
                          color: active ? 'var(--fg-primary)' : 'var(--fg-secondary)',
                        }}
                      >
                        <Icon size={12} strokeWidth={1.75} />
                        <span className="capitalize">{option}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <>
                <SettingToggleRow
                  title="Show comments column by default"
                  description="Keep the margin comment column open on wide PDF panes."
                  checked={commentsDefault}
                  onToggle={toggleCommentsDefault}
                />
                <SettingToggleRow
                  title="Show note formatting toolbar"
                  description="Keep the markdown formatting bar visible above the note body."
                  checked={showToolbar}
                  onToggle={toggleToolbar}
                />
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

interface SettingToggleRowProps {
  title: string;
  description: string;
  checked: boolean;
  onToggle: () => void;
}

const SettingToggleRow: React.FC<SettingToggleRowProps> = ({ title, description, checked, onToggle }) => (
  <div className="py-3 flex items-center justify-between gap-4" style={{ borderColor: 'var(--border-light)' }}>
    <div>
      <div className="text-[13px] font-medium" style={{ color: 'var(--fg-primary)' }}>
        {title}
      </div>
      <div className="text-xs mt-0.5" style={{ color: 'var(--fg-tertiary)' }}>
        {description}
      </div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={title}
      onClick={onToggle}
      className={`relative w-9 h-5 rounded-full transition-colors shrink-0 ${FOCUS_RING_CLASS}`}
      style={{ backgroundColor: checked ? 'var(--accent)' : 'var(--bg-active)' }}
    >
      <span
        className="block w-3.5 h-3.5 rounded-full transition-transform"
        style={{
          backgroundColor: 'var(--on-accent)',
          transform: checked ? 'translateX(19px)' : 'translateX(3px)',
        }}
      />
    </button>
  </div>
);

export default SettingsModal;
