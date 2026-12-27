// Get Info inspector: preview (image thumbnail or text snippet) plus the
// stat fields for the inspected entry. Fetches statFile for the path; the
// listing entry (when known) fills fields while stat is pending or when the
// backend does not know a path yet. Shows for a selected folder row, the
// active file, or the active folder itself.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PinIcon, PinOffIcon } from "lucide-react";
import {
  fetchReadText,
  fetchStat,
  readTextQueryKey,
  statQueryKey,
} from "../api";
import { Button } from "./ui/button";
import { useRawFile } from "./viewer/Viewers";
import {
  displayPath,
  TEXT_KINDS,
  type Entry,
  type PrefetchData,
} from "../lib/browser-types";
import {
  formatDateTime,
  formatSize,
  kindLabel,
  parentPath,
  permissionsFromMode,
} from "../lib/file-kind";

const IMAGE_CAP = 8 * 1024 * 1024;
const SNIPPET_CAP = 256 * 1024;

export function Inspector({
  rootId,
  path,
  entryHint,
  isPinned,
  onTogglePin,
}: {
  rootId: string;
  path: string;
  entryHint: Entry | null;
  isPinned: (rootId: string, path: string) => boolean;
  onTogglePin: (rootId: string, path: string, name: string) => void;
}) {
  const queryClient = useQueryClient();
  const stat = useQuery({
    queryKey: statQueryKey(rootId, path),
    queryFn: () => fetchStat(rootId, path),
    staleTime: 30_000,
    retry: false,
  });
  const data = stat.data ?? null;
  const isFolder = data ? data.type === "folder" : entryHint?.type === "folder";
  const name = data?.name ?? entryHint?.name ?? path.split("/").pop() ?? path;
  const kind = data?.kind ?? entryHint?.kind ?? null;
  const size = data?.size ?? entryHint?.size ?? null;
  const createdAt = data?.createdAt ?? entryHint?.createdAt ?? null;
  const modifiedAt = data?.modifiedAt ?? entryHint?.modifiedAt ?? null;
  const symlink = data?.symlink ?? entryHint?.symlink ?? false;
  const linkTarget = data?.linkTarget ?? entryHint?.linkTarget ?? null;
  const permissions =
    data?.permissions ||
    permissionsFromMode(data?.mode ?? entryHint?.mode ?? null);

  const isImage = kind === "image" && size !== null && size <= IMAGE_CAP;
  const raw = useRawFile(rootId, path, isImage && !isFolder);
  const imgSrc = raw.data?.dataUrl ?? raw.data?.url ?? null;

  // Text snippet: prefetch cache for the parent folder first, else the first
  // lines of readText (only fetched here, i.e. when the inspector is open).
  const prefetch = queryClient.getQueryData<PrefetchData>([
    "prefetch",
    rootId,
    parentPath(path),
  ]);
  const cachedPreview =
    prefetch?.previews.find((p) => p.path === path)?.preview ?? null;
  const wantRead =
    !isFolder &&
    cachedPreview === null &&
    size !== null &&
    size <= SNIPPET_CAP &&
    (TEXT_KINDS.has(kind ?? "") || data?.text === true);
  const read = useQuery({
    queryKey: readTextQueryKey(rootId, path),
    queryFn: () => fetchReadText(rootId, path),
    enabled: wantRead,
    staleTime: 30_000,
    retry: false,
  });
  const snippet =
    cachedPreview ??
    (read.data ? read.data.content.split("\n").slice(0, 8).join("\n") : null);

  const pinned = isPinned(rootId, path);

  const rows: [string, string][] = [
    ["Name", name],
    ["Path", displayPath(rootId, path)],
    ["Kind", kindLabel({ name, type: isFolder ? "folder" : "file", kind })],
  ];
  if (data?.mime) rows.push(["MIME", data.mime]);
  if (size !== null && !isFolder) rows.push(["Size", formatSize(size)]);
  if (createdAt) rows.push(["Date Added", formatDateTime(createdAt)]);
  if (modifiedAt) rows.push(["Date Modified", formatDateTime(modifiedAt)]);
  if (permissions) rows.push(["Permissions", permissions]);
  if (symlink) rows.push(["Link target", linkTarget ?? "—"]);
  if (data?.dimensions)
    rows.push([
      "Dimensions",
      `${data.dimensions.width} × ${data.dimensions.height}`,
    ]);
  if (data?.childCount !== null && data?.childCount !== undefined)
    rows.push([
      "Contains",
      `${data.childCount} item${data.childCount === 1 ? "" : "s"}`,
    ]);
  if (!isFolder && data && typeof data.writable === "boolean")
    rows.push(["Writable", data.writable ? "Yes" : "No"]);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3 pb-safe">
      {isImage && imgSrc ? (
        <img
          src={imgSrc}
          alt={name}
          className="max-h-44 w-full bg-muted object-contain"
        />
      ) : snippet ? (
        <pre className="max-h-44 overflow-hidden bg-muted p-2 font-mono text-caption break-words whitespace-pre-wrap text-muted-foreground">
          {snippet}
          {snippet.split("\n").length >= 8 ? "\n…" : ""}
        </pre>
      ) : null}
      <dl className="flex flex-col gap-1.5 text-small">
        {rows.map(([label, value]) => (
          <div key={label} className="flex gap-3">
            <dt className="w-28 shrink-0 text-muted-foreground">{label}</dt>
            <dd className="min-w-0 flex-1 break-words">{value}</dd>
          </div>
        ))}
        {stat.isPending ? (
          <p className="text-caption text-muted-foreground" role="status">
            Loading details…
          </p>
        ) : null}
      </dl>
      {isFolder && path ? (
        <Button
          variant="outline"
          className="min-h-11 shrink-0"
          onClick={() => onTogglePin(rootId, path, name)}
        >
          {pinned ? (
            <>
              <PinOffIcon data-icon="inline-start" /> Unpin favourite
            </>
          ) : (
            <>
              <PinIcon data-icon="inline-start" /> Pin as favourite
            </>
          )}
        </Button>
      ) : null}
    </div>
  );
}
