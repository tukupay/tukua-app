/**
 * Server-enforced learner plan lock. When the API refuses a learner's family data with
 * 402 { error: { code: 'learner_access_required', learner_id, learner_name } }, deskFetch announces it here;
 * LearnerAccessContext marks that learner locked (fail closed) so tiles lock and "Subscribe for {name}" can open.
 */
export const LEARNER_ACCESS_REQUIRED = 'learner_access_required';

export type LearnerLockNotice = { learnerId: string | null; learnerName: string | null; message: string };

/** The lock details from a 402 body, or null when it is not a learner-plan refusal. */
export function learnerLockOf(status: number, body: unknown): LearnerLockNotice | null {
  if (status !== 402 || !body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  const err = (b.error && typeof b.error === 'object' ? b.error : {}) as Record<string, unknown>;
  if (err.code !== LEARNER_ACCESS_REQUIRED && b.code !== LEARNER_ACCESS_REQUIRED) return null;
  const id = typeof err.learner_id === 'string' && err.learner_id ? err.learner_id : null;
  const name = typeof err.learner_name === 'string' && err.learner_name.trim() ? err.learner_name.trim() : null;
  const message =
    typeof b.message === 'string' && b.message.trim()
      ? b.message.trim()
      : `${name ?? 'This learner'}'s Tukua plan is not active. Subscribe to see exams, attendance and more.`;
  return { learnerId: id, learnerName: name, message };
}

type Listener = (notice: LearnerLockNotice) => void;
const listeners = new Set<Listener>();

export function onLearnerLocked(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function announceLearnerLocked(notice: LearnerLockNotice) {
  for (const fn of listeners) {
    try {
      fn(notice);
    } catch {
      /* a listener's failure must not break the request */
    }
  }
}
