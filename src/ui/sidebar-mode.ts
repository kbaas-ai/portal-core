// core/src/ui/sidebar-mode.ts
//
// Rules for the opt-in floating sidebar (PortalLayout `sidebarMode="floating"`).
// The default "fixed" sidebar never reads any of this.
//
// The collapsed state is decided before first paint by an inline script in
// PortalLayout that mirrors `initialCollapsed` below (it cannot import a
// module). Keep the two in step; the tests pin this function.

export type SidebarMode = "fixed" | "floating";

/** localStorage key holding the user's choice: "1" collapsed, "0" expanded. */
export const NAV_COLLAPSED_KEY = "portal-nav-collapsed";

/** Below this viewport width, tool pages open with the nav collapsed. */
export const TOOL_AUTO_COLLAPSE_BELOW = 1440;

/** Phones use the drawer, never the rail. */
export const RAIL_MIN_WIDTH = 768;

export function isToolPath(path: string): boolean {
  return path === "/tools" ? false : path.startsWith("/tools/");
}

/**
 * Should the nav start collapsed?
 * - An explicit stored choice always wins.
 * - Otherwise tool pages collapse on viewports narrower than 1440px.
 * - Phones (< 768px) never collapse: they use the drawer.
 */
export function initialCollapsed(opts: {
  stored: string | null;
  path: string;
  width: number;
}): boolean {
  if (opts.width < RAIL_MIN_WIDTH) return false;
  if (opts.stored === "1") return true;
  if (opts.stored === "0") return false;
  return isToolPath(opts.path) && opts.width < TOOL_AUTO_COLLAPSE_BELOW;
}

/** First letter for the rail mark when there is no org logo to crop. */
export function railInitial(name: string | null | undefined, fallback: string): string {
  const source = (name ?? "").trim() || fallback.trim();
  const ch = source.match(/[\p{L}\p{N}]/u)?.[0] ?? "";
  return ch.toUpperCase();
}
