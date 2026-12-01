/** Name of the deepest focused route in a navigation state (for the usage tracker; never reads params). */
type NavState = { index?: number; routes?: { name: string; state?: NavState }[] } | undefined;

export function currentRouteName(state: NavState): string | undefined {
  let s = state;
  let name: string | undefined;
  while (s && s.routes && s.routes.length) {
    const r = s.routes[s.index ?? 0] ?? s.routes[s.routes.length - 1];
    name = r.name;
    s = r.state;
  }
  return name;
}
