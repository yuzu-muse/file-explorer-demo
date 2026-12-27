// Persisted-session path validation. A saved snapshot can point at paths
// that no longer exist (folders moved on disk between visits), which used
// to restore into a dead-end error pane. On boot the parsed session is
// validated against the backend before anything renders from it:
//
// - A path whose root-relative location moved (MOVED_PREFIXES) migrates to
//   the new location when the target actually exists (the original is
//   probed only when the target is definitively missing).
// - A missing folder falls back to its nearest existing ancestor folder.
// - A missing file tab, pin, or recent is dropped.
// - Any stat failure other than "no longer exists" (backend down, guard
//   refusal, timeout) keeps the original path untouched, so a transient
//   outage never rewrites a good session.

import type {
  PersistedSession,
  PersistedTab,
  PlaceRef,
  RecentRef,
} from "./browser-types";

export interface StatLike {
  type: "folder" | "file";
}

export type StatFn = (rootId: string, path: string) => Promise<StatLike>;

const NOT_FOUND_MESSAGE = "That file or folder no longer exists";

// Demo copy: no known prefix moves. The Space carries one real move;
// the demo mock filesystem never moves folders between visits.
const MOVED_PREFIXES: { rootId: string; from: string; to: string }[] = [];

/** The migrated location for a moved path, or the path unchanged. */
export function migrateStalePath(rootId: string, path: string): string {
  for (const move of MOVED_PREFIXES) {
    if (move.rootId !== rootId) continue;
    if (path === move.from || path.startsWith(`${move.from}/`)) {
      return move.to + path.slice(move.from.length);
    }
  }
  return path;
}

/** Ancestor paths, nearest first, ending at the root (""). */
export function ancestorPaths(path: string): string[] {
  const out: string[] = [];
  let current = path;
  while (current) {
    const slash = current.lastIndexOf("/");
    current = slash < 0 ? "" : current.slice(0, slash);
    out.push(current);
  }
  return out;
}

type Want = "folder" | "file" | "any";
type StatResult = StatLike | null | "unknown";

class PathResolver {
  private cache = new Map<string, Promise<StatResult>>();

  constructor(private stat: StatFn) {}

  private statCached(rootId: string, path: string): Promise<StatResult> {
    const key = `${rootId}\0${path}`;
    let pending = this.cache.get(key);
    if (!pending) {
      pending = this.stat(rootId, path).catch((error: unknown) =>
        error instanceof Error && error.message.includes(NOT_FOUND_MESSAGE)
          ? null
          : "unknown",
      );
      this.cache.set(key, pending);
    }
    return pending;
  }

  // The path itself when it exists with the wanted type, "unknown" when
  // the backend could not answer definitively, or null (missing, or
  // present with the wrong type) when the caller should try elsewhere.
  private async tryPath(
    rootId: string,
    path: string,
    want: Want,
  ): Promise<string | null | "unknown"> {
    const result = await this.statCached(rootId, path);
    if (result === "unknown") return "unknown";
    if (result && (want === "any" || result.type === want)) return path;
    return null;
  }

  // Exact path, or its migrated location for a known move. The migrated
  // target is probed first (falling back to the original when the target
  // is definitively missing), so a moved path heals without a failed
  // probe of the dead location. "unknown" preserves the original path.
  async resolveExact(
    rootId: string,
    path: string,
    want: Want,
  ): Promise<string | "unknown"> {
    const migrated = migrateStalePath(rootId, path);
    if (migrated !== path) {
      const moved = await this.tryPath(rootId, migrated, want);
      if (moved === "unknown") return "unknown";
      if (moved) return moved;
    }
    const direct = await this.tryPath(rootId, path, want);
    if (direct === "unknown") return "unknown";
    if (direct) return direct;
    return "missing";
  }

  // A folder that exists: the path (or its migration), else the nearest
  // existing ancestor folder, else the root. Unknown keeps the original.
  async resolveFolder(rootId: string, path: string): Promise<string> {
    const exact = await this.resolveExact(rootId, path, "folder");
    if (exact === "unknown") return path;
    if (exact !== "missing") return exact;
    const candidates = [
      ...ancestorPaths(path),
      ...ancestorPaths(migrateStalePath(rootId, path)),
    ];
    const seen = new Set<string>([path]);
    for (const candidate of candidates) {
      if (seen.has(candidate)) continue;
      seen.add(candidate);
      const hit = await this.tryPath(rootId, candidate, "folder");
      if (hit === "unknown") return path;
      if (hit) return hit;
    }
    return "";
  }
}

function baseName(path: string): string {
  return path.split("/").pop() ?? path;
}

function dedupeHistory(entries: string[], currentPath: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of entries) {
    if (entry === currentPath || seen.has(entry)) continue;
    seen.add(entry);
    out.push(entry);
  }
  return out;
}

/**
 * Validate every path in a parsed session against the backend. Returns a
 * healed copy (the input is not mutated) plus whether anything changed,
 * so the caller can persist the healed snapshot back over the stale one.
 */
export async function validatePersistedSession(
  session: PersistedSession,
  stat: StatFn,
): Promise<{ session: PersistedSession; changed: boolean }> {
  const resolver = new PathResolver(stat);

  const tabs: PersistedTab[] = [];
  for (const tab of session.tabs) {
    if (tab.tabKind === "folder") {
      const path = await resolver.resolveFolder(tab.rootId, tab.path);
      let selectedPath: string | null = null;
      if (tab.selectedPath !== null) {
        const resolved = await resolver.resolveExact(
          tab.rootId,
          tab.selectedPath,
          "any",
        );
        selectedPath =
          resolved === "unknown"
            ? tab.selectedPath
            : resolved === "missing"
              ? null
              : resolved;
      }
      const back = dedupeHistory(
        await Promise.all(
          tab.history.back.map((p) => resolver.resolveFolder(tab.rootId, p)),
        ),
        path,
      );
      const forward = dedupeHistory(
        await Promise.all(
          tab.history.forward.map((p) => resolver.resolveFolder(tab.rootId, p)),
        ),
        path,
      );
      tabs.push({
        ...tab,
        path,
        selectedPath,
        history: { back, forward },
      });
    } else {
      const resolved = await resolver.resolveExact(
        tab.rootId,
        tab.path,
        "file",
      );
      if (resolved === "missing") continue;
      const path = resolved === "unknown" ? tab.path : resolved;
      const id =
        tab.id === `${tab.rootId}:${tab.path}`
          ? `${tab.rootId}:${path}`
          : tab.id;
      tabs.push({ ...tab, id, path });
    }
  }

  const pins: PlaceRef[] = [];
  const seenPins = new Set<string>();
  for (const pin of session.pins) {
    const resolved = await resolver.resolveExact(pin.rootId, pin.path, "any");
    if (resolved === "missing") continue;
    const path = resolved === "unknown" ? pin.path : resolved;
    const key = `${pin.rootId}\0${path}`;
    if (seenPins.has(key)) continue;
    seenPins.add(key);
    pins.push({
      rootId: pin.rootId,
      path,
      name: path !== pin.path && path ? baseName(path) : pin.name,
    });
  }

  const recents: RecentRef[] = [];
  const seenRecents = new Set<string>();
  for (const recent of session.recents) {
    const resolved = await resolver.resolveExact(
      recent.rootId,
      recent.path,
      recent.type === "file" ? "file" : "folder",
    );
    if (resolved === "missing") continue;
    const path = resolved === "unknown" ? recent.path : resolved;
    const key = `${recent.rootId}\0${path}`;
    if (seenRecents.has(key)) continue;
    seenRecents.add(key);
    recents.push({
      rootId: recent.rootId,
      path,
      type: recent.type,
      name: path !== recent.path && path ? baseName(path) : recent.name,
    });
  }

  const activeId =
    session.activeId && tabs.some((t) => t.id === session.activeId)
      ? session.activeId
      : (tabs[0]?.id ?? null);
  const healed: PersistedSession = {
    ...session,
    activeId,
    pins,
    recents,
    tabs,
  };
  return {
    session: healed,
    changed: JSON.stringify(healed) !== JSON.stringify(session),
  };
}
