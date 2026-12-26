import React, { useEffect, useState } from 'react';
import { Moon, SlidersHorizontal, Sun, BookOpen, Keyboard, RotateCcw, X, Database } from 'lucide-react';
import { useToolbarPreference } from '@/hooks';
import { useCitationPreferences } from '@/hooks/useCitationPreferences';
import { FOCUS_RING_CLASS } from '@/constants/sidebar';
import { Dialog } from '@/components/ui/Dialog';
import { figuresGoToNote, setFiguresGoToNote } from '@/lib/figureCapture';
import { diagramStyle, setDiagramStyle } from '@/lib/diagramStyle';
import { chosenPeekSize, linkPeekTrigger, setChosenPeekSize, setLinkPeekTrigger } from '@/lib/peekPreferences';
import { setTableStyle, tableStyle } from '@/lib/tableStyle';
import { setCitationPreferences } from '@/lib/citations/preferences';
import { withThemeTransition } from '@/lib/themeTransition';
import { windowService, type GlobalShortcutsConfig } from '@/services';
import { BackupSettings } from './BackupSettings';
import { ImportSettings } from './ImportSettings';
import { CaptureSettings } from './CaptureSettings';
import { HighlightColorSettings } from './HighlightColorSettings';
import { SettingChoiceRow } from './SettingChoiceRow';
import { SettingToggleRow } from './SettingToggleRow';
import { TrashSettings } from './TrashSettings';

const COMMENTS_OPEN_KEY = 'neutrino.commentsOpen';

type SettingsCategory = 'appearance' | 'workspace' | 'shortcuts' | 'data';

const DEFAULT_SHORTCUTS: GlobalShortcutsConfig = {
  main_window: { accelerator: 'Ctrl+Alt+N', enabled: true },
  floating_note: { accelerator: 'Ctrl+Alt+Q', enabled: true },
  capture_selection: { accelerator: 'Ctrl+Alt+S', enabled: true },
};

function formatRecordedShortcut(e: KeyboardEvent): string | null {
  const mods: string[] = [];
  if (e.ctrlKey) mods.push('Ctrl');
  if (e.altKey) mods.push('Alt');
  if (e.shiftKey) mods.push('Shift');
  if (e.metaKey) mods.push('Super');
  if (mods.length === 0) return null;

  const ignore = new Set(['Control', 'Alt', 'Shift', 'Meta']);
  if (ignore.has(e.key)) return null;

  let key = e.key;
  if (key === ' ') key = 'Space';
  else if (key.length === 1) key = key.toUpperCase();
  return [...mods, key].join('+');
}

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

const CATEGORIES: Array<{ id: SettingsCategory; label: string; icon: typeof Sun }> = [
  { id: 'appearance', label: 'Appearance', icon: SlidersHorizontal },
  { id: 'workspace', label: 'Reader & Editor', icon: BookOpen },
  { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard },
  { id: 'data', label: 'Data', icon: Database },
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
  const [figuresToNote, setFiguresToNote] = useState(figuresGoToNote);
  const [noteTables, setNoteTables] = useState(tableStyle);
  const [diagrams, setDiagrams] = useState(diagramStyle);
  const [peekSize, setPeekSize] = useState(chosenPeekSize);
  const [peekLinks, setPeekLinks] = useState(linkPeekTrigger);
  const citations = useCitationPreferences();
  const { showToolbar, toggleToolbar } = useToolbarPreference();
  const [shortcuts, setShortcuts] = useState<GlobalShortcutsConfig>(DEFAULT_SHORTCUTS);
  const [recordingKey, setRecordingKey] = useState<keyof GlobalShortcutsConfig | null>(null);
  const [shortcutError, setShortcutError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setRecordingKey(null);
    setShortcutError(null);
    windowService
      .getGlobalShortcuts()
      .then((cfg) => setShortcuts(cfg))
      .catch(() => {
        // Keep defaults in non-Tauri preview
      });
  }, [isOpen]);

  const saveShortcuts = async (next: GlobalShortcutsConfig) => {
    setShortcutError(null);
    try {
      const applied = await windowService.updateGlobalShortcuts(next);
      setShortcuts(applied);
    } catch (err) {
      setShortcutError(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    if (!recordingKey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') {
        setRecordingKey(null);
        return;
      }
      const accel = formatRecordedShortcut(e);
      if (!accel) return;
      const target = recordingKey;
      setRecordingKey(null);
      void saveShortcuts({
        ...shortcuts,
        [target]: { ...shortcuts[target], accelerator: accel },
      });
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [recordingKey, shortcuts]);

  useEffect(() => {
    if (!isOpen) return;
    const syncTheme = () => {
      const isLight = document.documentElement.getAttribute('data-theme') === 'light';
      setTheme(isLight ? 'light' : 'dark');
    };
    syncTheme();
    window.addEventListener('storage', syncTheme);
    window.addEventListener('neutrino:theme-changed', syncTheme);
    return () => {
      window.removeEventListener('storage', syncTheme);
      window.removeEventListener('neutrino:theme-changed', syncTheme);
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const applyTheme = (next: 'dark' | 'light') => {
    withThemeTransition(() => {
      setTheme(next);
      if (next === 'dark') {
        document.documentElement.removeAttribute('data-theme');
        localStorage.setItem('neutrino-theme', 'dark');
      } else {
        document.documentElement.setAttribute('data-theme', 'light');
        localStorage.setItem('neutrino-theme', 'light');
      }
      window.dispatchEvent(new Event('neutrino:theme-changed'));
    });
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

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="Settings"
      className="w-full max-w-xl min-h-[280px] max-h-[75vh] overflow-hidden flex"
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
                className={`flex items-center gap-2 px-2 py-1.5 rounded-md text-xs text-left transition-colors ${active ? 'bg-[var(--bg-active)]' : 'hover:bg-[var(--bg-tertiary)]'} ${FOCUS_RING_CLASS}`}
                style={{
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
              <SettingChoiceRow
                title="Theme"
                description="Switch between dark and light surfaces."
                options={[
                  { value: 'dark', label: 'Dark', icon: Moon },
                  { value: 'light', label: 'Light', icon: Sun },
                ]}
                value={theme}
                onChange={applyTheme}
              />
            ) : category === 'workspace' ? (
              <>
                <SettingToggleRow
                  title="Show comments column by default"
                  description="Keep the margin comment column open on wide PDF panes."
                  checked={commentsDefault}
                  onToggle={toggleCommentsDefault}
                />
                <SettingChoiceRow
                  title="Quick preview size"
                  description="The card that Space opens on a paper or note."
                  options={[
                    { value: 'small', label: 'Small' },
                    { value: 'medium', label: 'Medium' },
                    { value: 'large', label: 'Large' },
                  ]}
                  value={peekSize}
                  onChange={(next) => {
                    setChosenPeekSize(next);
                    setPeekSize(next);
                  }}
                />
                <SettingChoiceRow
                  title="Preview links in notes"
                  description="What shows the page or note behind a [[link]]."
                  options={[
                    { value: 'hover', label: 'Hover' },
                    { value: 'ctrl', label: 'Ctrl + hover' },
                  ]}
                  value={peekLinks}
                  onChange={(next) => {
                    setLinkPeekTrigger(next);
                    setPeekLinks(next);
                  }}
                />
                <HighlightColorSettings />
                <SettingToggleRow
                  title="Add captured figures straight to the note"
                  description="Off: after you draw a box, choose to add it to a note, comment on it or keep it on the page."
                  checked={figuresToNote}
                  onToggle={() => {
                    setFiguresGoToNote(!figuresToNote);
                    setFiguresToNote(!figuresToNote);
                  }}
                />
                <SettingChoiceRow
                  title="Tables in notes"
                  description="How the lines of a table are drawn."
                  options={[
                    { value: 'grid', label: 'Grid' },
                    { value: 'framed', label: 'Framed' },
                  ]}
                  value={noteTables}
                  onChange={(next) => {
                    setTableStyle(next);
                    setNoteTables(next);
                  }}
                />
                <SettingChoiceRow
                  title="Diagrams while editing"
                  description="Where the drawing is while you change its text."
                  options={[
                    { value: 'below', label: 'Below' },
                    { value: 'beside', label: 'Beside' },
                  ]}
                  value={diagrams.editing}
                  onChange={(editing) => setDiagrams(setDiagramStyle({ editing }))}
                />
                <SettingChoiceRow
                  title="Diagram color"
                  description="The boxes of diagrams in notes."
                  options={[
                    { value: 'green', label: 'Green' },
                    { value: 'grey', label: 'Gray' },
                  ]}
                  value={diagrams.colour}
                  onChange={(colour) => setDiagrams(setDiagramStyle({ colour }))}
                />
                <SettingChoiceRow
                  title="Show cited papers"
                  description="On hover, or on a click and it stays open."
                  options={[
                    { value: 'citation', label: 'At the citation' },
                    { value: 'side', label: 'Beside the page' },
                  ]}
                  value={citations.showAt}
                  onChange={(showAt) => setCitationPreferences({ showAt })}
                />
                <SettingToggleRow
                  title="Underline papers you have"
                  description="Mark citations of papers that are in your library."
                  checked={citations.isUnderlined}
                  onToggle={() => setCitationPreferences({ isUnderlined: !citations.isUnderlined })}
                />
                <SettingToggleRow
                  title="Show note formatting toolbar"
                  description="Keep the markdown formatting bar visible above the note body."
                  checked={showToolbar}
                  onToggle={toggleToolbar}
                />
                <CaptureSettings />
              </>
            ) : category === 'data' ? (
              <>
                <BackupSettings />
                <ImportSettings />
                <TrashSettings />
              </>
            ) : (
              <>
                {(
                  [
                    {
                      key: 'main_window' as const,
                      title: 'Show / hide Neutrino',
                      description: 'Bring Neutrino to the front or hide it from anywhere.',
                      fallback: DEFAULT_SHORTCUTS.main_window.accelerator,
                    },
                    {
                      key: 'floating_note' as const,
                      title: 'Quick capture floating note',
                      description: 'Open or close the floating note window from any app.',
                      fallback: DEFAULT_SHORTCUTS.floating_note.accelerator,
                    },
                    {
                      key: 'capture_selection' as const,
                      title: 'Save selected text',
                      description: 'Save the text selected in any app to the open session.',
                      fallback: DEFAULT_SHORTCUTS.capture_selection.accelerator,
                    },
                  ] as const
                ).map((item) => {
                  const entry = shortcuts[item.key];
                  const isRecording = recordingKey === item.key;
                  const isCustom = entry.accelerator !== item.fallback;
                  return (
                    <div
                      key={item.key}
                      className="py-3 flex items-center justify-between gap-4"
                      style={{ borderColor: 'var(--border-light)' }}
                    >
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium" style={{ color: 'var(--fg-primary)' }}>
                          {item.title}
                        </div>
                        <div className="text-xs mt-0.5" style={{ color: 'var(--fg-tertiary)' }}>
                          {item.description}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setShortcutError(null);
                            setRecordingKey(isRecording ? null : item.key);
                          }}
                          className={`h-7 px-2.5 rounded text-xs font-mono transition-colors ${FOCUS_RING_CLASS}`}
                          style={{
                            backgroundColor: isRecording ? 'var(--accent-subtle)' : 'var(--bg-secondary)',
                            color: isRecording ? 'var(--accent)' : 'var(--fg-primary)',
                            border: `1px solid ${isRecording ? 'var(--accent)' : 'var(--border)'}`,
                          }}
                          data-tooltip="Click and press a new key combination (Esc to cancel)"
                        >
                          {isRecording ? 'Press keys…' : entry.accelerator}
                        </button>
                        {isCustom && (
                          <button
                            type="button"
                            aria-label={`Reset ${item.title} shortcut`}
                            data-tooltip={`Reset to ${item.fallback}`}
                            onClick={() =>
                              void saveShortcuts({
                                ...shortcuts,
                                [item.key]: { ...entry, accelerator: item.fallback },
                              })
                            }
                            className={`w-6 h-6 grid place-items-center rounded text-[var(--fg-tertiary)] hover:text-[var(--fg-primary)] hover:bg-[var(--bg-active)] transition-colors ${FOCUS_RING_CLASS}`}
                          >
                            <RotateCcw size={12} strokeWidth={1.75} />
                          </button>
                        )}
                        <button
                          type="button"
                          role="switch"
                          aria-checked={entry.enabled}
                          aria-label={`Enable ${item.title} shortcut`}
                          onClick={() =>
                            void saveShortcuts({
                              ...shortcuts,
                              [item.key]: { ...entry, enabled: !entry.enabled },
                            })
                          }
                          className={`relative w-9 h-5 rounded-full transition-colors motion-reduce:transition-none shrink-0 ${FOCUS_RING_CLASS}`}
                          style={{ backgroundColor: entry.enabled ? 'var(--accent)' : 'var(--bg-active)' }}
                        >
                          <span
                            className="block w-3.5 h-3.5 rounded-full transition-transform motion-reduce:transition-none"
                            style={{
                              backgroundColor: 'var(--on-accent)',
                              transform: entry.enabled ? 'translateX(19px)' : 'translateX(3px)',
                            }}
                          />
                        </button>
                      </div>
                    </div>
                  );
                })}
                {shortcutError && (
                  <div className="py-2 text-xs" style={{ color: 'var(--danger)' }}>
                    {shortcutError}
                  </div>
                )}
                <p className="pt-3 text-xs" style={{ color: 'var(--fg-tertiary)' }}>
                  On keyboards with AltGr, Ctrl+Alt+key can also type a character (for example @). Change the shortcut if it gets in the way.
                </p>
              </>
            )}
          </div>
        </div>
    </Dialog>
  );
};

export default SettingsModal;
