// Shared Finder-style browser types: unified tab bar (folder tabs + file
// tabs), persisted options/pins/recents shapes, and the entry/stat/tree
// response types derived from the server actions.

import type { ApiResponse, api } from "../api";

export type Entry = ApiResponse<typeof api, "listDir">["entries"][number];
export type StatResult = ApiResponse<typeof api, "statFile">;
export type TreeNode = ApiResponse<typeof api, "getTree">["tree"];
export type PrefetchData = ApiResponse<typeof api, "prefetchFolder">;

export type SortKey = "name" | "modified" | "size" | "kind" | "added";
export type SortDir = "asc" | "desc";

export interface FolderTab {
  tabKind: "folder";
  id: string;
  rootId: string;
  path: string;
  sortKey: SortKey;
  sortDir: SortDir;
  selectedPath: string | null;
  scrollTop: number;
  filter: string;
  history: { back: string[]; forward: string[] };
}

export interface FileTab {
  tabKind: "file";
  id: string;
  rootId: string;
  path: string;
  name: string;
  kind: string;
  language: string;
  size: number;
  modifiedAt: string;
  mode: "edit" | "preview";
  wrap: boolean;
  lineNumbers: boolean;
  content: string | null;
  savedContent: string | null;
  hash: string;
  // Hash the current draft was based on, set only when a restored draft
  // hydrates. While set, session saves serialize it as the draft's
  // expectedHash and ordinary saves send it, so a disk change that
  // happened while away keeps flagging the conflict instead of being
  // silently overwritten. Cleared on save/reload.
  draftBaseHash?: string;
  // Bumped only on reload-from-disk so the editor remounts then, not on save.
  syncEpoch: number;
  editable: boolean;
  truncated: boolean;
  conflict: boolean;
  lineHint?: number;
  loadError: string | null;
  loading: boolean;
}

export type BrowserTab = FolderTab | FileTab;

export const isFolderTab = (tab: BrowserTab): tab is FolderTab =>
  tab.tabKind === "folder";
export const isFileTab = (tab: BrowserTab): tab is FileTab =>
  tab.tabKind === "file";

export interface ColumnOptions {
  modified: boolean;
  size: boolean;
  kind: boolean;
  added: boolean;
}

export interface FeOptions {
  showHidden: boolean;
  showExtensions: boolean;
  foldersFirst: boolean;
  cols: ColumnOptions;
}

export const DEFAULT_OPTIONS: FeOptions = {
  // Owner transparency decision, 27 Dec 2026: no denylist and no hidden-by-
  // default. Dotfiles show like everything else; the Show hidden files
  // toggle remains as an explicit view preference (a saved false wins).
  showHidden: true,
  showExtensions: true,
  foldersFirst: true,
  cols: { modified: true, size: true, kind: true, added: false },
};

export interface PlaceRef {
  rootId: string;
  path: string;
  name: string;
}

export interface RecentRef extends PlaceRef {
  type: "folder" | "file";
}

// Session snapshot persisted server-side under the fe-session-v1 key
// (space DB ui_state). Folder tabs persist verbatim; file tabs persist
// only identity + viewer prefs + a dirty draft. Clean file content is
// re-fetched on restore, never stored.
export interface PersistedFolderTab {
  tabKind: "folder";
  id: string;
  rootId: string;
  path: string;
  sortKey: SortKey;
  sortDir: SortDir;
  selectedPath: string | null;
  scrollTop: number;
  filter: string;
  history: { back: string[]; forward: string[] };
}

export interface PersistedFileTab {
  tabKind: "file";
  id: string;
  rootId: string;
  path: string;
  mode: "edit" | "preview";
  wrap: boolean;
  lineNumbers: boolean;
  lineHint?: number;
  draft?: { content: string; expectedHash: string };
}

export type PersistedTab = PersistedFolderTab | PersistedFileTab;

export interface PersistedSession {
  v: 1;
  savedAt: string;
  activeId: string | null;
  options: FeOptions;
  pins: PlaceRef[];
  recents: RecentRef[];
  showInspector: boolean;
  tabs: PersistedTab[];
}

export interface ClipboardState {
  mode: "copy" | "cut";
  rootId: string;
  paths: string[];
}

// Demo prefixes are fictional place names, not real machine paths.
export const ROOT_PREFIX: Record<string, string> = {
  workspace: "project-files/",
  home: "home-files/",
  memory: "notes/",
};

/** Root-relative path shown Finder-style: prefix + path (root shows the prefix). */
export function displayPath(rootId: string, path: string): string {
  const prefix = ROOT_PREFIX[rootId] ?? "";
  return path ? `${prefix}${path}` : prefix.replace(/\/$/, "") || "~";
}

export const TEXT_KINDS = new Set(["text", "markdown", "json", "csv"]);
export const INLINE_CAPS: Record<string, number> = {
  image: 8 * 1024 * 1024,
  pdf: 16 * 1024 * 1024,
  audio: 16 * 1024 * 1024,
  video: 16 * 1024 * 1024,
  sqlite: 64 * 1024 * 1024,
};
