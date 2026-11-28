/**
 * What the app header (the curved green card on every screen) shows for the page in view:
 * - the page title and whether Back applies, followed from the navigation state as the user moves around;
 * - an optional extra block a page puts inside the card (the dashboard's figures).
 *
 * Two contexts so a page that only sets the extra block never re-renders when the header changes.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { NavigationState, PartialState } from '@react-navigation/native';
import { rootNavigationRef, navigateProfile } from '../navigation/rootNavigation';

export type AppHeaderInfo = {
  /** The page title shown in the card. */
  title: string;
  /** Focused route name (deepest). */
  routeName: string;
  /** Focused tab (Dashboard, Chat, Courses, Content, Profile). */
  tab: string | null;
  /** True when the header shows Back. */
  canGoBack: boolean;
  /** True on the dashboard's first page (the card shows the figures and the big learner switcher). */
  isDashboardHome: boolean;
};

type ValueCtx = AppHeaderInfo & { extra: React.ReactNode; goBack: () => void };
type SetterCtx = { setExtra: (node: React.ReactNode) => void };

const DEFAULT_INFO: AppHeaderInfo = {
  title: 'Dashboard',
  routeName: 'DashboardHome',
  tab: 'Dashboard',
  canGoBack: false,
  isDashboardHome: true,
};

const ValueContext = createContext<ValueCtx>({ ...DEFAULT_INFO, extra: null, goBack: () => {} });
const SetterContext = createContext<SetterCtx>({ setExtra: () => {} });

/** Titles for routes whose options carry none (tab roots and a few stack screens). */
const FALLBACK_TITLES: Record<string, string> = {
  Dashboard: 'Dashboard',
  DashboardHome: 'Dashboard',
  Chat: 'Tukua AI',
  Courses: 'Courses & Exams',
  CoursesHome: 'Courses & Exams',
  Content: 'Content',
  Profile: 'Profile',
  ProfileHome: 'Profile',
  ProfileEdit: 'Edit profile',
  Documents: 'Documents',
  Portfolio: 'Portfolio',
  Memory: 'Memory',
  Preferences: 'Settings',
  ProfileThemes: 'Theme',
  Balances: 'Balances & tokens',
  IdVerification: 'ID verification',
  DeleteAccount: 'Delete account',
};

/** "TukuaPayHome" → "Tukua Pay Home" (last resort). */
function humanize(name: string): string {
  return name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
}

type AnyState = NavigationState | PartialState<NavigationState> | undefined;

/** Walk the focused branch: deepest route, the tab it sits in, and whether a stack along it can go back. */
function readBranch(state: AnyState) {
  let tab: string | null = null;
  let deepest = '';
  let stackBack = false;
  let stackRootName: string | null = null;
  let s: AnyState = state;
  let depth = 0;
  while (s && Array.isArray(s.routes) && s.routes.length) {
    const index = typeof s.index === 'number' ? s.index : s.routes.length - 1;
    const route = s.routes[index];
    if (!route) break;
    if (s.type === 'tab') tab = route.name;
    // Stacks under the tabs (depth >= 2): an index above 0 means a page sits on top of another.
    if (s.type === 'stack' && depth >= 2) {
      if (index > 0) stackBack = true;
      stackRootName = route.name;
    }
    deepest = route.name;
    s = route.state as AnyState;
    depth += 1;
  }
  return { tab, deepest, stackBack, stackRootName };
}

export function AppHeaderProvider({ children }: { children: React.ReactNode }) {
  const [info, setInfo] = useState<AppHeaderInfo>(DEFAULT_INFO);
  const [extra, setExtraState] = useState<React.ReactNode>(null);

  const update = useCallback(() => {
    if (!rootNavigationRef.isReady()) return;
    const state = rootNavigationRef.getRootState() as AnyState;
    const { tab, deepest, stackBack } = readBranch(state);
    const options = (rootNavigationRef.getCurrentOptions() ?? {}) as { title?: unknown };
    const route = rootNavigationRef.getCurrentRoute();
    const name = route?.name || deepest || 'Dashboard';
    // The AI tab's label is short ("AI"); the card names it in full.
    const title =
      (name === 'Chat' ? FALLBACK_TITLES.Chat : '') ||
      (typeof options.title === 'string' && options.title.trim()) ||
      FALLBACK_TITLES[name] ||
      humanize(name);
    // A profile page opened straight from the menu has nothing under it: Back goes to the profile hub.
    const profileSub = tab === 'Profile' && name !== 'ProfileHome' && name !== 'Profile';
    const next: AppHeaderInfo = {
      title,
      routeName: name,
      tab,
      canGoBack: stackBack || profileSub,
      isDashboardHome: (tab === 'Dashboard' || tab === null) && (name === 'DashboardHome' || name === 'Dashboard'),
    };
    setInfo((prev) =>
      prev.title === next.title &&
      prev.routeName === next.routeName &&
      prev.tab === next.tab &&
      prev.canGoBack === next.canGoBack &&
      prev.isDashboardHome === next.isDashboardHome
        ? prev
        : next,
    );
  }, []);

  useEffect(() => {
    update();
    const unsub = rootNavigationRef.addListener('state', update);
    // The container may become ready after this mounts.
    const t = setTimeout(update, 300);
    return () => {
      unsub();
      clearTimeout(t);
    };
  }, [update]);

  const goBack = useCallback(() => {
    if (!rootNavigationRef.isReady()) return;
    const { tab, stackBack } = readBranch(rootNavigationRef.getRootState() as AnyState);
    if (stackBack) {
      rootNavigationRef.goBack();
      return;
    }
    if (tab === 'Profile') navigateProfile('ProfileHome');
  }, []);

  const setExtra = useCallback((node: React.ReactNode) => setExtraState(() => node), []);
  const setter = useMemo(() => ({ setExtra }), [setExtra]);
  const value = useMemo(() => ({ ...info, extra, goBack }), [info, extra, goBack]);

  return (
    <SetterContext.Provider value={setter}>
      <ValueContext.Provider value={value}>{children}</ValueContext.Provider>
    </SetterContext.Provider>
  );
}

export function useAppHeader() {
  return useContext(ValueContext);
}

export function useAppHeaderSetter() {
  return useContext(SetterContext);
}
