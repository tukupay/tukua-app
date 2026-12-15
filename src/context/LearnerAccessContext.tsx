/**
 * The selected learner's access (subscription / tokens) and module visibility, shared by the app header, the
 * dashboard and the "Subscribe for {name}" sheet. Parent hat: the child picked in the header switcher. Learner
 * hat: the learner themself. Other hats: nothing is gated.
 *
 * Re-asked when the learner changes, when the app returns to the foreground, and after a payment.
 * See lib/learnerAccessApi.ts for the contract and the fallback (an API without the routes locks nothing).
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useDeskAuth } from './DeskAuthContext';
import {
  ALL_VISIBLE,
  OPEN_ACCESS,
  fetchLearnerAccess,
  fetchLearnerVisibility,
  type LearnerAccess,
  type LearnerVisibility,
} from '../lib/learnerAccessApi';
import { onLearnerLocked } from '../lib/learnerLock';
import { resolveStudentRecordId } from '../lib/studentPortalApi';
import { SubscribeSheet } from '../components/access/SubscribeSheet';

type LearnerAccessContextType = {
  /** The learner the gate is about (null on hats without one). */
  learnerId: string | null;
  learnerName: string | null;
  audience: 'parent' | 'student' | null;
  access: LearnerAccess;
  visibility: LearnerVisibility;
  loading: boolean;
  refresh: () => Promise<void>;
  /** Open the "Subscribe for {name}" sheet. */
  openSubscribe: () => void;
};

const LearnerAccessContext = createContext<LearnerAccessContextType>({
  learnerId: null,
  learnerName: null,
  audience: null,
  access: OPEN_ACCESS,
  visibility: ALL_VISIBLE,
  loading: false,
  refresh: async () => {},
  openSubscribe: () => {},
});

/** Answers are kept per learner for this long, so switching back and forth does not re-ask every time. */
const CACHE_MS = 60_000;

export function LearnerAccessProvider({ children }: { children: React.ReactNode }) {
  const { persona, selectedStudent, selectedStudentId, deskUser, schoolContextReady } = useDeskAuth();
  const audience: 'parent' | 'student' | null =
    persona === 'parent' ? 'parent' : persona === 'student' ? 'student' : null;

  const learnerId = useMemo(() => {
    if (audience === 'parent') return selectedStudentId ? String(selectedStudentId) : null;
    if (audience === 'student') return resolveStudentRecordId(deskUser) || (selectedStudentId ? String(selectedStudentId) : null);
    return null;
  }, [audience, deskUser, selectedStudentId]);

  const learnerName = useMemo(() => {
    if (audience === 'parent') return selectedStudent?.name ?? null;
    if (audience === 'student') {
      const full = [deskUser?.first_name, deskUser?.last_name].filter(Boolean).join(' ').trim();
      return full || deskUser?.full_name || null;
    }
    return null;
  }, [audience, deskUser, selectedStudent?.name]);

  const [access, setAccess] = useState<LearnerAccess>(OPEN_ACCESS);
  const [visibility, setVisibility] = useState<LearnerVisibility>(ALL_VISIBLE);
  const [loading, setLoading] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const cache = useRef(new Map<string, { at: number; access: LearnerAccess; visibility: LearnerVisibility }>());
  const latest = useRef<string | null>(null);
  latest.current = learnerId;

  const load = useCallback(
    async (force = false) => {
      if (!learnerId || !schoolContextReady) {
        setAccess(OPEN_ACCESS);
        setVisibility(ALL_VISIBLE);
        return;
      }
      const hit = cache.current.get(learnerId);
      if (hit && !force && Date.now() - hit.at < CACHE_MS) {
        setAccess(hit.access);
        setVisibility(hit.visibility);
        return;
      }
      const forId = learnerId;
      // Show what we last knew for this learner while asking again (no flash of locked/unlocked).
      if (hit) {
        setAccess(hit.access);
        setVisibility(hit.visibility);
      } else {
        setAccess(OPEN_ACCESS);
        setVisibility(ALL_VISIBLE);
      }
      setLoading(true);
      try {
        const [a, v] = await Promise.all([fetchLearnerAccess(forId), fetchLearnerVisibility(forId)]);
        cache.current.set(forId, { at: Date.now(), access: a, visibility: v });
        if (latest.current !== forId) return; // switched learner meanwhile
        setAccess(a);
        setVisibility(v);
      } finally {
        if (latest.current === forId) setLoading(false);
      }
    },
    [learnerId, schoolContextReady],
  );

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') void load(true);
    });
    return () => sub.remove();
  }, [load]);

  // Fail closed: the server refused this learner's data (402), so lock them even if the access read said open.
  useEffect(() => {
    return onLearnerLocked((n) => {
      const id = n.learnerId || latest.current;
      if (!id) return;
      const locked: LearnerAccess = { ...OPEN_ACCESS, active: false, known: true, can_pay: true };
      const prev = cache.current.get(id);
      cache.current.set(id, { at: Date.now(), access: locked, visibility: prev?.visibility ?? ALL_VISIBLE });
      if (latest.current === id) setAccess(locked);
    });
  }, []);

  const refresh = useCallback(() => load(true), [load]);
  const openSubscribe = useCallback(() => setSheetOpen(true), []);

  const value = useMemo(
    () => ({ learnerId, learnerName, audience, access, visibility, loading, refresh, openSubscribe }),
    [access, audience, learnerId, learnerName, loading, openSubscribe, refresh, visibility],
  );

  return (
    <LearnerAccessContext.Provider value={value}>
      {children}
      <SubscribeSheet
        visible={sheetOpen && Boolean(learnerId)}
        learnerId={learnerId}
        learnerName={learnerName}
        payerIsLearner={audience === 'student'}
        onClose={() => setSheetOpen(false)}
        onPaid={() => {
          setSheetOpen(false);
          void refresh();
        }}
      />
    </LearnerAccessContext.Provider>
  );
}

export function useLearnerAccess() {
  return useContext(LearnerAccessContext);
}
