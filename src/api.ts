// Mock seam for the demo. This file keeps the exact surface the Space
// client calls (every action in server/src/actions.ts, with the same
// response shapes) but serves an in-memory fictional filesystem from
// src/data/mock.ts instead of POSTing to the Space backend. Mutations
// (rename, trash, copy, create, write, upload) edit the in-memory tree,
// so they appear to work for the page load and reset on refresh. The
// Space api.ts action client is not copied.

import {
  MOCK_ROOTS,
  SQLITE_TABLES,
  type MockNode,
  type MockRoot,
  type SqliteCell,
} from "./data/mock";

export type ApiResponse<
  TApi extends Record<string, (...args: never[]) => unknown>,
  TKey extends keyof TApi,
> = Awaited<ReturnType<TApi[TKey]>>;

export type ApiRequest<
  TApi extends Record<string, (...args: never[]) => unknown>,
  TKey extends keyof TApi,
> = Parameters<TApi[TKey]>[0];

export interface MockEntry {
  name: string;
  path: string;
  type: "folder" | "file";
  ext: string;
  kind: string | null;
  size: number | null;
  modifiedAt: string | null;
  hidden: boolean;
  createdAt: string | null;
  symlink: boolean;
  linkTarget: string | null;
  mode: number | null;
}

export interface MockTreeNode extends MockEntry {
  children?: MockTreeNode[];
  truncated?: boolean;
  pruned?: boolean;
}

export interface MockStat {
  rootId: string;
  path: string;
  name: string;
  type: "folder" | "file";
  kind: string | null;
  language: string;
  size: number;
  modifiedAt: string;
  writable: boolean;
  text: boolean;
  mime: string;
  createdAt: string | null;
  mode: number | null;
  permissions: string;
  symlink: boolean;
  linkTarget: string | null;
  dimensions: { width: number; height: number } | null;
  childCount: number | null;
}

const roots: MockRoot[] = structuredClone(MOCK_ROOTS);
let versionCounter = 1;

const NOT_FOUND = "That file or folder no longer exists";

function extOf(name: string): string {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) return "";
  return name.slice(dot + 1).toLowerCase();
}

const EXT_KIND: Record<string, string> = {
  md: "markdown",
  markdown: "markdown",
  mdx: "markdown",
  json: "json",
  jsonc: "json",
  csv: "csv",
  tsv: "csv",
  png: "image",
  jpg: "image",
  jpeg: "image",
  gif: "image",
  webp: "image",
  bmp: "image",
  ico: "image",
  svg: "image",
  avif: "image",
  pdf: "pdf",
  mp3: "audio",
  wav: "audio",
  ogg: "audio",
  m4a: "audio",
  flac: "audio",
  mp4: "video",
  webm: "video",
  mov: "video",
  mkv: "video",
  zip: "archive",
  tar: "archive",
  gz: "archive",
  tgz: "archive",
  docx: "document",
  xlsx: "document",
  pptx: "document",
  epub: "document",
  ttf: "font",
  otf: "font",
  woff: "font",
  woff2: "font",
  db: "sqlite",
  sqlite: "sqlite",
  sqlite3: "sqlite",
};

const EXT_LANGUAGE: Record<string, string> = {
  ts: "typescript",
  tsx: "tsx",
  js: "javascript",
  jsx: "jsx",
  json: "json",
  jsonc: "json",
  py: "python",
  css: "css",
  scss: "scss",
  html: "html",
  xml: "xml",
  svg: "xml",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  ini: "ini",
  sh: "bash",
  sql: "sql",
  md: "markdown",
  markdown: "markdown",
  csv: "csv",
  tsv: "csv",
  go: "go",
  rs: "rust",
};

const TEXT_EXTS = new Set([
  ...Object.keys(EXT_LANGUAGE),
  "txt",
  "log",
  "text",
  "env",
  "conf",
  "diff",
  "patch",
]);

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  bmp: "image/bmp",
  pdf: "application/pdf",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  mp4: "video/mp4",
  webm: "video/webm",
  zip: "application/zip",
  md: "text/markdown",
  txt: "text/plain",
  json: "application/json",
  csv: "text/csv",
  html: "text/html",
  css: "text/css",
  db: "application/vnd.sqlite3",
  sqlite: "application/vnd.sqlite3",
  sqlite3: "application/vnd.sqlite3",
};

function classify(name: string): { kind: string; language: string } {
  if (name === "README") return { kind: "markdown", language: "markdown" };
  if (name === "LICENSE") return { kind: "text", language: "text" };
  const ext = extOf(name);
  const kind = EXT_KIND[ext];
  if (kind) return { kind, language: EXT_LANGUAGE[ext] ?? ext };
  if (TEXT_EXTS.has(ext))
    return { kind: "text", language: EXT_LANGUAGE[ext] ?? "text" };
  return { kind: "binary", language: ext || "text" };
}

function isTextNode(node: MockNode): boolean {
  if (node.type !== "file") return false;
  const { kind } = classify(node.name);
  return (
    ["text", "markdown", "json", "csv"].includes(kind) ||
    TEXT_EXTS.has(extOf(node.name))
  );
}

function hashOf(content: string): string {
  let h = 5381;
  for (let i = 0; i < content.length; i++) {
    h = ((h << 5) + h + content.charCodeAt(i)) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

function rootOf(rootId: string): MockRoot {
  const root = roots.find((r) => r.id === rootId);
  if (!root) throw new Error(NOT_FOUND);
  return root;
}

function segments(path: string): string[] {
  return path ? path.split("/").filter(Boolean) : [];
}

function findNode(rootId: string, path: string): MockNode {
  const root = rootOf(rootId);
  let node: MockNode = root.tree;
  for (const seg of segments(path)) {
    if (node.type !== "folder" || !node.children) throw new Error(NOT_FOUND);
    const next = node.children.find((c) => c.name === seg);
    if (!next) throw new Error(NOT_FOUND);
    node = next;
  }
  return node;
}

function parentChildren(rootId: string, path: string): MockNode[] {
  const segs = segments(path);
  const parentPath = segs.slice(0, -1).join("/");
  const parent = findNode(rootId, parentPath);
  if (parent.type !== "folder" || !parent.children) throw new Error(NOT_FOUND);
  return parent.children;
}

function isLockedPath(rootId: string, path: string): boolean {
  let node: MockNode = rootOf(rootId).tree;
  for (const seg of segments(path)) {
    if (node.type !== "folder" || !node.children) return false;
    const next = node.children.find((c) => c.name === seg);
    if (!next) return false;
    node = next;
    if (node.locked) return true;
  }
  return false;
}

function entryFor(node: MockNode, path: string): MockEntry {
  const ext = node.type === "file" ? extOf(node.name) : "";
  return {
    name: node.name,
    path,
    type: node.type,
    ext,
    kind: node.type === "folder" ? null : classify(node.name).kind,
    size: node.size,
    modifiedAt: node.modifiedAt,
    hidden: node.hidden ?? node.name.startsWith("."),
    createdAt: node.createdAt,
    symlink: false,
    linkTarget: null,
    mode: node.mode ?? (node.type === "folder" ? 0o755 : 0o644),
  };
}

function joinPath(parent: string, name: string): string {
  return parent ? `${parent}/${name}` : name;
}

function walk(
  rootId: string,
  path: string,
  visit: (node: MockNode, nodePath: string) => void,
): void {
  const node = findNode(rootId, path);
  visit(node, path);
  if (node.type === "folder" && node.children && !node.locked) {
    for (const child of node.children) {
      walk(rootId, joinPath(path, child.name), visit);
    }
  }
}

function treeFor(node: MockNode, path: string): MockTreeNode {
  const base = entryFor(node, path);
  if (node.type !== "folder") return base;
  return {
    ...base,
    children: (node.children ?? []).map((c) =>
      treeFor(c, joinPath(path, c.name)),
    ),
    truncated: false,
    pruned: false,
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

function bump(): string {
  versionCounter += 1;
  return `demo-v${versionCounter}`;
}

function uniqueName(siblings: MockNode[], name: string): string {
  if (!siblings.some((s) => s.name === name)) return name;
  const ext = extOf(name);
  const stem = ext ? name.slice(0, name.length - ext.length - 1) : name;
  for (let i = 2; ; i++) {
    const candidate = ext ? `${stem} copy ${i}.${ext}` : `${stem} copy ${i}`;
    if (!siblings.some((s) => s.name === candidate)) return candidate;
  }
}

const health = async (_args: Record<string, never>) => ({
  ok: true,
  backendDown: false,
});

const refreshHealth = health;

const listRoots = async (_args: Record<string, never>) => ({
  roots: roots.map((r) => ({ id: r.id, label: r.label })),
});

const listDir = async (args: { rootId: string; path: string }) => {
  if (isLockedPath(args.rootId, args.path)) {
    throw new Error(
      "Permission denied (EACCES): this folder stays locked in the demo",
    );
  }
  const node = findNode(args.rootId, args.path);
  if (node.type !== "folder") throw new Error(NOT_FOUND);
  return {
    rootId: args.rootId,
    path: args.path,
    entries: (node.children ?? []).map((c) =>
      entryFor(c, joinPath(args.path, c.name)),
    ),
    truncated: false,
  };
};

const statFile = async (args: { rootId: string; path: string }) => {
  const node = findNode(args.rootId, args.path);
  const { kind, language } =
    node.type === "folder"
      ? { kind: null, language: "text" }
      : classify(node.name);
  const ext = extOf(node.name);
  const result: MockStat = {
    rootId: args.rootId,
    path: args.path,
    name: node.name,
    type: node.type,
    kind,
    language,
    size: node.size ?? 0,
    modifiedAt: node.modifiedAt,
    writable: !isLockedPath(args.rootId, args.path),
    text: isTextNode(node),
    mime:
      MIME[ext] ??
      (node.type === "folder" ? "inode/directory" : "application/octet-stream"),
    createdAt: node.createdAt,
    mode: node.mode ?? null,
    permissions: node.type === "folder" ? "drwxr-xr-x" : "-rw-r--r--",
    symlink: false,
    linkTarget: null,
    dimensions: kind === "image" ? { width: 640, height: 400 } : null,
    childCount: node.type === "folder" ? (node.children ?? []).length : null,
  };
  return result;
};

const getTree = async (args: { rootId: string; path: string }) => {
  const node = findNode(args.rootId, args.path);
  let nodeCount = 0;
  walk(args.rootId, args.path, () => {
    nodeCount += 1;
  });
  return {
    rootId: args.rootId,
    path: args.path,
    version: `demo-v${versionCounter}`,
    tree: treeFor(node, args.path),
    truncated: false,
    nodeCount,
  };
};

const getTreeVersion = async (args: { rootId: string; path: string }) => {
  void findNode(args.rootId, args.path);
  let nodeCount = 0;
  walk(args.rootId, args.path, () => {
    nodeCount += 1;
  });
  return {
    rootId: args.rootId,
    path: args.path,
    version: `demo-v${versionCounter}`,
    nodeCount,
  };
};

const prefetchFolder = async (args: { rootId: string; path: string }) => {
  if (isLockedPath(args.rootId, args.path)) {
    return {
      rootId: args.rootId,
      path: args.path,
      previews: [],
      totalBytes: 0,
    };
  }
  const node = findNode(args.rootId, args.path);
  const previews: {
    path: string;
    name: string;
    size: number;
    kind: string | null;
    language: string;
    preview: string;
    truncated: boolean;
  }[] = [];
  let totalBytes = 0;
  for (const child of node.children ?? []) {
    if (previews.length >= 16) break;
    if (child.type !== "file" || !isTextNode(child)) continue;
    const content = child.content ?? "";
    const preview = content.slice(0, 8192);
    totalBytes += preview.length;
    previews.push({
      path: joinPath(args.path, child.name),
      name: child.name,
      size: child.size ?? 0,
      kind: classify(child.name).kind,
      language: classify(child.name).language,
      preview,
      truncated: content.length > preview.length,
    });
  }
  return { rootId: args.rootId, path: args.path, previews, totalBytes };
};

const readText = async (args: { rootId: string; path: string }) => {
  const node = findNode(args.rootId, args.path);
  if (node.type !== "file") throw new Error(NOT_FOUND);
  const content = node.content ?? "";
  return {
    rootId: args.rootId,
    path: args.path,
    content,
    size: node.size ?? content.length,
    totalBytes: node.size ?? content.length,
    modifiedAt: node.modifiedAt,
    hash: hashOf(content),
    truncated: false,
    editable: isTextNode(node) && !isLockedPath(args.rootId, args.path),
  };
};

const writeText = async (args: {
  rootId: string;
  path: string;
  content: string;
  expectedHash: string;
  force: boolean;
}) => {
  const node = findNode(args.rootId, args.path);
  if (node.type !== "file") throw new Error(NOT_FOUND);
  const current = hashOf(node.content ?? "");
  if (!args.force && args.expectedHash && args.expectedHash !== current) {
    throw new Error(
      "Changed on disk since you opened it. Reload before saving.",
    );
  }
  node.content = args.content;
  node.size = new TextEncoder().encode(args.content).length;
  node.modifiedAt = nowIso();
  return {
    rootId: args.rootId,
    path: args.path,
    hash: hashOf(args.content),
    modifiedAt: node.modifiedAt,
  };
};

const createEntry = async (args: {
  rootId: string;
  parentPath: string;
  name: string;
  type: "file" | "folder";
}) => {
  const parent = findNode(args.rootId, args.parentPath);
  if (parent.type !== "folder" || !parent.children) throw new Error(NOT_FOUND);
  if (parent.children.some((c) => c.name === args.name)) {
    throw new Error(`A file or folder named ${args.name} already exists`);
  }
  const node: MockNode = {
    name: args.name,
    type: args.type,
    size: args.type === "file" ? 0 : null,
    modifiedAt: nowIso(),
    createdAt: nowIso(),
    mode: args.type === "folder" ? 0o755 : 0o644,
    content: args.type === "file" ? "" : undefined,
    children: args.type === "folder" ? [] : undefined,
  };
  parent.children.push(node);
  bump();
  return { rootId: args.rootId, path: joinPath(args.parentPath, args.name) };
};

const renameEntry = async (args: {
  rootId: string;
  path: string;
  nextName: string;
}) => {
  const siblings = parentChildren(args.rootId, args.path);
  const node = siblings.find((c) => c.name === segments(args.path).pop());
  if (!node) throw new Error(NOT_FOUND);
  if (siblings.some((c) => c !== node && c.name === args.nextName)) {
    throw new Error(`A file or folder named ${args.nextName} already exists`);
  }
  const from = args.path;
  node.name = args.nextName;
  node.modifiedAt = nowIso();
  bump();
  return {
    rootId: args.rootId,
    path: joinPath(segments(args.path).slice(0, -1).join("/"), args.nextName),
    from,
  };
};

function detach(rootId: string, path: string): MockNode {
  const siblings = parentChildren(rootId, path);
  const index = siblings.findIndex((c) => c.name === segments(path).pop());
  if (index < 0) throw new Error(NOT_FOUND);
  const [node] = siblings.splice(index, 1);
  return node as MockNode;
}

const putInto = (
  rootId: string,
  targetFolder: string,
  node: MockNode,
): string => {
  const parent = findNode(rootId, targetFolder);
  if (parent.type !== "folder" || !parent.children) throw new Error(NOT_FOUND);
  node.name = uniqueName(parent.children, node.name);
  parent.children.push(node);
  return joinPath(targetFolder, node.name);
};

const moveEntries = async (args: {
  rootId: string;
  paths: string[];
  targetFolder: string;
}) => {
  const moved: string[] = [];
  for (const p of args.paths) {
    moved.push(putInto(args.rootId, args.targetFolder, detach(args.rootId, p)));
  }
  bump();
  return { rootId: args.rootId, paths: moved };
};

const copyEntries = async (args: {
  rootId: string;
  paths: string[];
  targetFolder: string;
}) => {
  const copied: string[] = [];
  for (const p of args.paths) {
    const source = findNode(args.rootId, p);
    copied.push(
      putInto(args.rootId, args.targetFolder, structuredClone(source)),
    );
  }
  bump();
  return { rootId: args.rootId, paths: copied };
};

const duplicateEntries = async (args: { rootId: string; paths: string[] }) => {
  const made: string[] = [];
  for (const p of args.paths) {
    const parent = segments(p).slice(0, -1).join("/");
    const source = findNode(args.rootId, p);
    made.push(putInto(args.rootId, parent, structuredClone(source)));
  }
  bump();
  return { rootId: args.rootId, paths: made };
};

const trashEntries = async (args: { rootId: string; paths: string[] }) => {
  for (const p of args.paths) detach(args.rootId, p);
  bump();
  return { rootId: args.rootId, paths: args.paths };
};

const uploadFiles = async (args: {
  rootId: string;
  folderPath: string;
  files: { name: string; dataBase64: string }[];
}) => {
  const made: string[] = [];
  for (const f of args.files) {
    const path = putInto(args.rootId, args.folderPath, {
      name: f.name,
      type: "file",
      size: Math.floor((f.dataBase64.length * 3) / 4),
      modifiedAt: nowIso(),
      createdAt: nowIso(),
      mode: 0o644,
      content: "",
    });
    made.push(path);
  }
  bump();
  return { rootId: args.rootId, paths: made };
};

const getRaw = async (args: { rootId: string; path: string }) => {
  const node = findNode(args.rootId, args.path);
  if (node.type !== "file") throw new Error(NOT_FOUND);
  const ext = extOf(node.name);
  const mime = MIME[ext] ?? "application/octet-stream";
  const content = node.content ?? "";
  const bytes = new TextEncoder().encode(content);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return {
    url: null as string | null,
    dataUrl: `data:${mime};base64,${btoa(binary)}`,
    name: node.name,
    mime,
    size: node.size ?? bytes.length,
  };
};

function cellOf(value: string | number | null): SqliteCell {
  if (value === null)
    return {
      type: "null",
      value: null,
      truncated: false,
      size: null,
      hexPreview: null,
    };
  if (typeof value === "number")
    return {
      type: Number.isInteger(value) ? "integer" : "real",
      value,
      truncated: false,
      size: null,
      hexPreview: null,
    };
  return {
    type: "text",
    value,
    truncated: false,
    size: value.length,
    hexPreview: null,
  };
}

const getSqliteOverview = async (args: { rootId: string; path: string }) => {
  const node = findNode(args.rootId, args.path);
  return {
    rootId: args.rootId,
    path: args.path,
    size: node.size ?? 0,
    tables: SQLITE_TABLES.map((t) => ({
      name: t.name,
      type: t.type,
      sql: t.sql,
      rowCount: t.rows.length,
      columns: t.columns,
    })),
    truncated: false,
  };
};

const getSqliteRows = async (args: {
  rootId: string;
  path: string;
  table: string;
  limit: number;
  offset: number;
  search: string;
  sortColumn: string | null;
  sortDir: "asc" | "desc";
}) => {
  const table =
    SQLITE_TABLES.find((t) => t.name === args.table) ?? SQLITE_TABLES[0];
  if (!table) throw new Error(NOT_FOUND);
  let rows = table.rows.map((r) => [...r]);
  const q = args.search.trim().toLowerCase();
  if (q) {
    rows = rows.filter((r) =>
      r.some((v) => v !== null && String(v).toLowerCase().includes(q)),
    );
  }
  if (args.sortColumn) {
    const idx = table.columns.findIndex((c) => c.name === args.sortColumn);
    if (idx >= 0) {
      rows.sort((a, b) => {
        const av = a[idx] ?? "";
        const bv = b[idx] ?? "";
        const cmp =
          typeof av === "number" && typeof bv === "number"
            ? av - bv
            : String(av).localeCompare(String(bv), undefined, {
                numeric: true,
              });
        return args.sortDir === "desc" ? -cmp : cmp;
      });
    }
  }
  const total = rows.length;
  const page = rows.slice(args.offset, args.offset + args.limit);
  return {
    rootId: args.rootId,
    path: args.path,
    table: table.name,
    tableType: table.type,
    columns: table.columns,
    rows: page.map((r) => r.map(cellOf)),
    total,
    limit: args.limit,
    offset: args.offset,
    search: args.search,
  };
};

const searchNames = async (args: { rootId: string; path: string }) => {
  const results: { path: string; name: string }[] = [];
  walk(args.rootId, args.path, (node, nodePath) => {
    if (nodePath && node.type === "file") {
      results.push({ path: nodePath, name: node.name });
    }
  });
  return { rootId: args.rootId, results, timedOut: false, capped: false };
};

const searchContent = async (args: {
  rootId: string;
  path: string;
  q: string;
  regex: boolean;
}) => {
  const results: { path: string; line: number; text: string }[] = [];
  let pattern: RegExp;
  try {
    pattern = args.regex
      ? new RegExp(args.q, "i")
      : new RegExp(args.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  } catch {
    pattern = new RegExp(args.q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
  }
  walk(args.rootId, args.path, (node, nodePath) => {
    if (node.type !== "file" || !isTextNode(node)) return;
    (node.content ?? "").split("\n").forEach((line, i) => {
      if (results.length < 200 && pattern.test(line)) {
        results.push({ path: nodePath, line: i + 1, text: line });
      }
    });
  });
  return {
    rootId: args.rootId,
    results,
    timedOut: false,
    capped: results.length >= 200,
  };
};

// Session persistence: the Space keeps this in its DB ui_state table. The
// demo keeps the same key and JSON in this origin's localStorage.
const getUiState = async (args: { key: string }) => {
  let value: string | null = null;
  try {
    value = localStorage.getItem(`file-explorer-demo:ui:${args.key}`);
  } catch {
    value = null;
  }
  return { key: args.key, value };
};

const setUiState = async (args: { key: string; value: string }) => {
  try {
    localStorage.setItem(`file-explorer-demo:ui:${args.key}`, args.value);
  } catch {
    // Storage full or blocked: the demo keeps working in memory.
  }
  return { ok: true };
};

export const api = {
  health,
  refreshHealth,
  getUiState,
  setUiState,
  listRoots,
  listDir,
  statFile,
  getTree,
  getTreeVersion,
  prefetchFolder,
  duplicateEntries,
  readText,
  writeText,
  createEntry,
  renameEntry,
  moveEntries,
  copyEntries,
  trashEntries,
  uploadFiles,
  getRaw,
  getSqliteOverview,
  getSqliteRows,
  searchNames,
  searchContent,
};

// One shared query-key shape for readText/statFile so folder prefetch
// (prefetchQuery) warms the exact cache entries the file-open and inspector
// paths read (fetchQuery/useQuery).
export const readTextQueryKey = (rootId: string, path: string) =>
  ["readText", rootId, path] as const;
export const statQueryKey = (rootId: string, path: string) =>
  ["statFile", rootId, path] as const;
export const fetchReadText = (rootId: string, path: string) =>
  api.readText({ rootId, path });
export const fetchStat = (rootId: string, path: string) =>
  api.statFile({ rootId, path });

/** Demo replacement for the Space SDK fileToBase64 helper (App upload path). */
export async function fileToBase64(
  file: File,
): Promise<{ dataBase64: string }> {
  const buffer = new Uint8Array(await file.arrayBuffer());
  let binary = "";
  for (let i = 0; i < buffer.length; i += 0x8000) {
    binary += String.fromCharCode(...buffer.subarray(i, i + 0x8000));
  }
  return { dataBase64: btoa(binary) };
}
