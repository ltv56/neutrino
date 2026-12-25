import { useState, useEffect } from 'react';
import { sessionService } from '@/services';
import type { ResearchSession } from '@/types';

const CURRENT_SESSION_KEY = 'neutrino_current_session_id';

export const useCurrentSession = (sessions: ResearchSession[], loading: boolean = false) => {
  const [currentSession, setCurrentSession] = useState<ResearchSession | null>(null);

  // Sync current session with sessions array (for initial restore, renames, and deletions)
  useEffect(() => {
    if (loading) return;

    const storedSessionId = localStorage.getItem(CURRENT_SESSION_KEY);

    if (currentSession) {
      const updatedSession = sessions.find((s) => s.id === currentSession.id);
      if (updatedSession) {
        const hasChanged =
          updatedSession.title !== currentSession.title ||
          updatedSession.goal !== currentSession.goal ||
          updatedSession.updated_at !== currentSession.updated_at ||
          updatedSession.phase !== currentSession.phase;

        if (hasChanged) {
          setCurrentSession(updatedSession);
        }
      } else if (sessions.length > 0) {
        setCurrentSession(sessions[0]);
        localStorage.setItem(CURRENT_SESSION_KEY, sessions[0].id);
      } else {
        setCurrentSession(null);
        localStorage.removeItem(CURRENT_SESSION_KEY);
      }
    } else if (storedSessionId && sessions.length > 0) {
      const session = sessions.find((s) => s.id === storedSessionId);
      if (session) {
        setCurrentSession(session);
      } else {
        setCurrentSession(sessions[0]);
        localStorage.setItem(CURRENT_SESSION_KEY, sessions[0].id);
      }
    } else if (sessions.length > 0) {
      setCurrentSession(sessions[0]);
      localStorage.setItem(CURRENT_SESSION_KEY, sessions[0].id);
    }
    // No session and an empty list: not read yet, or it failed. The stored id is still needed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessions, loading]);

  const currentId = currentSession?.id ?? null;
  useEffect(() => {
    if (loading) return;
    sessionService.setCurrent(currentId).catch((err) => {
      console.error('Failed to report the current session:', err);
    });
  }, [currentId, loading]);

  const selectSession = (sessionOrId: ResearchSession | string | null) => {
    if (sessionOrId === null) {
      setCurrentSession(null);
      localStorage.removeItem(CURRENT_SESSION_KEY);
    } else if (typeof sessionOrId === 'string') {
      const session = sessions.find((s) => s.id === sessionOrId);
      if (session) {
        setCurrentSession(session);
        localStorage.setItem(CURRENT_SESSION_KEY, session.id);
      }
    } else if (sessionOrId && sessionOrId.id) {
      setCurrentSession(sessionOrId);
      localStorage.setItem(CURRENT_SESSION_KEY, sessionOrId.id);
    }
  };

  return {
    currentSession,
    selectSession,
  };
};
