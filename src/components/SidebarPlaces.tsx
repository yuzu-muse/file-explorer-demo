// Places sidebar (desktop column / phone full view): the three roots and
// the user's pinned folders under Favourites, plus Recent below. Rows are
// 44px, accept folder drops, and never render a tree.

import {
  DatabaseIcon,
  FileIcon,
  FolderIcon,
  HomeIcon,
  PinIcon,
  XIcon,
} from "lucide-react";
import { Button } from "./ui/button";
import { iconForKind } from "../lib/file-kind";
import type { PlaceRef, RecentRef } from "../lib/browser-types";

export interface RootInfo {
  id: string;
  label: string;
}

function rootIcon(id: string) {
  if (id === "home") return HomeIcon;
  if (id === "memory") return DatabaseIcon;
  return FolderIcon;
}

const DROP_TYPE = "text/x-file-path";

function parseDrop(
  e: React.DragEvent,
): { rootId: string; path: string } | null {
  const raw = e.dataTransfer.getData(DROP_TYPE);
  if (!raw) return null;
  const sep = raw.indexOf("\t");
  if (sep < 0) return null;
  return { rootId: raw.slice(0, sep), path: raw.slice(sep + 1) };
}

export function SidebarPlaces({
  roots,
  activeRootId,
  pins,
  recents,
  onOpenRoot,
  onOpenPin,
  onOpenRecent,
  onUnpin,
  onDropTo,
}: {
  roots: RootInfo[];
  activeRootId: string;
  pins: PlaceRef[];
  recents: RecentRef[];
  onOpenRoot: (rootId: string) => void;
  onOpenPin: (pin: PlaceRef) => void;
  onOpenRecent: (recent: RecentRef) => void;
  onUnpin: (pin: PlaceRef) => void;
  /** Move a dragged entry (encoded rootId<TAB>path) into rootId+folderPath. */
  onDropTo: (
    sourceRootId: string,
    sourcePath: string,
    rootId: string,
    folderPath: string,
  ) => void;
}) {
  const dropProps = (rootId: string, folderPath: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (e.dataTransfer.types.includes(DROP_TYPE)) e.preventDefault();
    },
    onDrop: (e: React.DragEvent) => {
      const src = parseDrop(e);
      if (!src) return;
      e.preventDefault();
      e.stopPropagation();
      onDropTo(src.rootId, src.path, rootId, folderPath);
    },
  });

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-safe">
      <section aria-label="Favourites" className="px-3 py-2">
        <h2 className="px-3 pb-1 text-caption font-semibold tracking-wide text-muted-foreground uppercase">
          Favourites
        </h2>
        <ul>
          {roots.map((root) => {
            const Icon = rootIcon(root.id);
            const active = root.id === activeRootId;
            return (
              <li key={root.id}>
                <button
                  type="button"
                  className={`flex min-h-11 w-full items-center gap-2 px-3 text-left text-small ${
                    active
                      ? "bg-sidebar-accent/60 font-semibold text-sidebar-accent-foreground"
                      : "hover:bg-sidebar-accent/30"
                  }`}
                  aria-current={active ? "true" : undefined}
                  onClick={() => onOpenRoot(root.id)}
                  {...dropProps(root.id, "")}
                >
                  <Icon
                    className="size-4 shrink-0 text-sidebar-primary"
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1 truncate">{root.label}</span>
                </button>
              </li>
            );
          })}
          {pins.map((pin) => (
            <li
              key={`${pin.rootId}:${pin.path}`}
              className="flex min-h-11 items-center hover:bg-sidebar-accent/30"
              {...dropProps(pin.rootId, pin.path)}
            >
              <button
                type="button"
                className="flex min-h-11 min-w-0 flex-1 items-center gap-2 px-3 text-left text-small"
                onClick={() => onOpenPin(pin)}
              >
                <PinIcon
                  className="size-4 shrink-0 text-sidebar-primary"
                  aria-hidden
                />
                <span className="min-w-0 flex-1 truncate">{pin.name}</span>
              </button>
              <Button
                variant="ghost"
                size="icon"
                className="size-11 shrink-0"
                aria-label={`Unpin ${pin.name}`}
                onClick={() => onUnpin(pin)}
              >
                <XIcon className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
        {!pins.length ? (
          <p className="px-3 py-1 text-caption text-muted-foreground">
            Pin a folder from its row menu to keep it here.
          </p>
        ) : null}
      </section>
      <section aria-label="Recent" className="px-3 py-2">
        <h2 className="px-3 pb-1 text-caption font-semibold tracking-wide text-muted-foreground uppercase">
          Recent
        </h2>
        {recents.length ? (
          <ul>
            {recents.map((recent) => {
              const Icon =
                recent.type === "folder"
                  ? FolderIcon
                  : iconForKind(null, "file");
              return (
                <li key={`${recent.rootId}:${recent.path}`}>
                  <button
                    type="button"
                    className="flex min-h-11 w-full items-center gap-2 px-3 text-left text-small hover:bg-sidebar-accent/30"
                    onClick={() => onOpenRecent(recent)}
                  >
                    <Icon
                      className="size-4 shrink-0 text-muted-foreground"
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{recent.name}</span>
                      <span className="block truncate text-caption text-muted-foreground">
                        {recent.path || recent.rootId}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="flex items-center gap-2 px-3 py-1 text-caption text-muted-foreground">
            <FileIcon className="size-3.5" aria-hidden /> Files and folders you
            open will appear here.
          </p>
        )}
      </section>
    </div>
  );
}
