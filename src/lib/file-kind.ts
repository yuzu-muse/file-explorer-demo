import {
  ArchiveIcon,
  DatabaseIcon,
  FileAudioIcon,
  FileCodeIcon,
  FileIcon,
  FileImageIcon,
  FileJsonIcon,
  FileSpreadsheetIcon,
  FileTextIcon,
  FileTypeIcon,
  FileVideoIcon,
  FolderIcon,
  type LucideIcon,
} from "lucide-react";

export function iconForKind(
  kind: string | null,
  type: "folder" | "file",
): LucideIcon {
  if (type === "folder") return FolderIcon;
  switch (kind) {
    case "image":
      return FileImageIcon;
    case "audio":
      return FileAudioIcon;
    case "video":
      return FileVideoIcon;
    case "archive":
      return ArchiveIcon;
    case "json":
      return FileJsonIcon;
    case "csv":
      return FileSpreadsheetIcon;
    case "font":
      return FileTypeIcon;
    case "sqlite":
      return DatabaseIcon;
    case "markdown":
    case "document":
    case "pdf":
      return FileTextIcon;
    case "text":
      return FileCodeIcon;
    default:
      return FileIcon;
  }
}

export function formatSize(bytes: number | null): string {
  if (bytes === null) return "";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = units[0] ?? "KB";
  for (let i = 1; value >= 1024 && i < units.length; i++) {
    value /= 1024;
    unit = units[i] ?? unit;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${unit}`;
}

export function formatModified(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  if (sameDay) {
    return date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  }
  return date.toLocaleDateString([], {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() !== now.getFullYear() ? { year: "numeric" } : {}),
  });
}

export function fuzzyScore(query: string, target: string): number | null {
  const q = query.toLowerCase();
  const t = target.toLowerCase();
  const base = t.split("/").pop() ?? t;
  if (base === q) return 1000;
  if (base.startsWith(q)) return 800 - base.length;
  const idx = base.indexOf(q);
  if (idx >= 0) return 600 - idx;
  let score = 0;
  let ti = 0;
  for (const ch of q) {
    const found = t.indexOf(ch, ti);
    if (found < 0) return null;
    score += found === ti ? 3 : 1;
    ti = found + 1;
  }
  return score;
}

export const parentPath = (path: string) =>
  path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
export const baseName = (path: string) => path.split("/").pop() ?? path;

export function extOf(name: string): string {
  const base = baseName(name);
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return "";
  return base.slice(dot + 1).toLowerCase();
}

/** Name without its extension (``.env`` stays whole — a leading dot is not an extension). */
export function stripExt(name: string): string {
  const base = baseName(name);
  const dot = base.lastIndexOf(".");
  if (dot <= 0 || dot === base.length - 1) return base;
  return base.slice(0, dot);
}

const EXT_LABELS: Record<string, string> = {
  ts: "TypeScript file",
  tsx: "TypeScript file",
  js: "JavaScript file",
  jsx: "JavaScript file",
  mjs: "JavaScript file",
  json: "JSON file",
  jsonc: "JSON file",
  jsonl: "JSON file",
  md: "Markdown file",
  markdown: "Markdown file",
  csv: "CSV spreadsheet",
  tsv: "TSV spreadsheet",
  png: "PNG image",
  jpg: "JPEG image",
  jpeg: "JPEG image",
  gif: "GIF image",
  webp: "WebP image",
  svg: "SVG image",
  pdf: "PDF document",
  mp3: "MP3 audio",
  wav: "WAV audio",
  mp4: "MP4 video",
  mov: "MOV video",
  zip: "ZIP archive",
  tar: "TAR archive",
  gz: "GZ archive",
  py: "Python file",
  rs: "Rust file",
  go: "Go file",
  sh: "Shell script",
  html: "HTML file",
  css: "CSS file",
  yaml: "YAML file",
  yml: "YAML file",
  toml: "TOML file",
  lock: "Lock file",
  db: "SQLite database",
  sqlite: "SQLite database",
  sqlite3: "SQLite database",
  txt: "Text file",
  log: "Log file",
};

/** Human kind label for a listing entry, e.g. "TypeScript file", "PNG image". */
export function kindLabel(entry: {
  name?: string;
  type: "folder" | "file";
  kind?: string | null;
  ext?: string;
}): string {
  if (entry.type === "folder") return "Folder";
  const ext = (
    entry.ext ?? (entry.name ? extOf(entry.name) : "")
  ).toLowerCase();
  if (ext && EXT_LABELS[ext]) return EXT_LABELS[ext];
  switch (entry.kind) {
    case "image":
      return ext ? `${ext.toUpperCase()} image` : "Image";
    case "audio":
      return ext ? `${ext.toUpperCase()} audio` : "Audio";
    case "video":
      return ext ? `${ext.toUpperCase()} video` : "Video";
    case "markdown":
      return "Markdown file";
    case "json":
      return "JSON file";
    case "csv":
      return "CSV spreadsheet";
    case "pdf":
      return "PDF document";
    case "archive":
      return ext ? `${ext.toUpperCase()} archive` : "Archive";
    case "font":
      return "Font";
    case "sqlite":
      return "SQLite database";
    case "document":
      return "Document";
    case "text":
      return ext ? `${ext.toUpperCase()} text file` : "Text file";
    default:
      return ext ? `${ext.toUpperCase()} file` : "File";
  }
}

/** Full date + time for the inspector, e.g. "26 Dec 2026, 3:04 PM". */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString([], {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

/** "rwxr-xr-x" from a POSIX mode number (display bits only), or "" without one. */
export function permissionsFromMode(mode: number | null | undefined): string {
  if (mode === null || mode === undefined) return "";
  const bits = mode & 0o777;
  const tri = (shift: number) =>
    ((bits >> shift) & 0o4 ? "r" : "-") +
    ((bits >> shift) & 0o2 ? "w" : "-") +
    ((bits >> shift) & 0o1 ? "x" : "-");
  return tri(6) + tri(3) + tri(0);
}
