import React, { useEffect, useState } from 'react';
import { Link2, X } from 'lucide-react';
import { noteService } from '@/services';

interface NoteLinkPickerProps {
  linkedNoteId?: string;
  onChange: (noteId: string | undefined) => void;
}

interface NoteOption {
  id: string;
  title: string;
}

const NoteLinkPicker: React.FC<NoteLinkPickerProps> = ({ linkedNoteId, onChange }) => {
  const [title, setTitle] = useState('');
  const [search, setSearch] = useState('');
  const [options, setOptions] = useState<NoteOption[]>([]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!linkedNoteId) {
      setTitle('');
      return;
    }
    noteService
      .getById(linkedNoteId)
      .then((note) => note && setTitle(note.title))
      .catch((err) => console.error('Failed to load linked note:', err));
  }, [linkedNoteId]);

  useEffect(() => {
    const query = search.trim().toLowerCase();
    if (!query) {
      setOptions([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const notes = await noteService.getAll();
        setOptions(
          notes
            .filter((n) => n.title.toLowerCase().includes(query))
            .slice(0, 10)
            .map((n) => ({ id: n.id, title: n.title }))
        );
      } catch (err) {
        console.error('Failed to search notes:', err);
        setOptions([]);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [search]);

  return (
    <div>
      <label
        style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--fg-secondary)', marginBottom: 6 }}
      >
        <Link2 size={14} />
        Link to note
      </label>

      {linkedNoteId ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '6px 8px',
            backgroundColor: 'var(--bg-tertiary)',
            borderRadius: 4,
            border: '1px solid var(--border)',
          }}
        >
          <span style={{ fontSize: 13, color: 'var(--fg-primary)', flex: 1 }}>{title}</span>
          <button
            aria-label="Unlink note"
            type="button"
            onClick={() => onChange(undefined)}
            title="Unlink note"
            style={{ padding: 2, background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--fg-tertiary)', display: 'flex' }}
          >
            <X size={14} />
          </button>
        </div>
      ) : (
        <div style={{ position: 'relative' }}>
          <input
            type="text"
            placeholder="Search notes..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            style={{
              width: '100%',
              padding: '6px 8px',
              fontSize: 13,
              border: '1px solid var(--border)',
              borderRadius: 4,
              backgroundColor: 'var(--bg-primary)',
              color: 'var(--fg-primary)',
            }}
          />
          {open && options.length > 0 && (
            <div
              style={{
                position: 'absolute',
                top: '100%',
                left: 0,
                right: 0,
                marginTop: 4,
                maxHeight: 150,
                overflowY: 'auto',
                backgroundColor: 'var(--bg-secondary)',
                border: '1px solid var(--border)',
                borderRadius: 4,
                boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
                zIndex: 1000,
              }}
            >
              {options.map((option) => (
                <div
                  key={option.id}
                  onClick={() => {
                    onChange(option.id);
                    setTitle(option.title);
                    setSearch('');
                    setOpen(false);
                  }}
                  style={{ padding: '8px 10px', fontSize: 13, cursor: 'pointer', color: 'var(--fg-primary)' }}
                  onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)')}
                  onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                >
                  {option.title}
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default NoteLinkPicker;
