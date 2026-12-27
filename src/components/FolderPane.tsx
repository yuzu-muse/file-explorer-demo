// Folder pane for one folder tab: navigation toolbar (back/forward/up,
// refresh, breadcrumb, filter search), operations row, sticky sortable
// column headers, and the entry list (select, keyboard, context menu,
// drag-and-drop, select-prefetch). Seeds its listDir cache from the tree
// preload and warms readText/prefetch caches for small text children.

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ClipboardPasteIcon,
  CopyIcon,
  CopyPlusIcon,
  FilePlusIcon,
  FolderPlusIcon,
  InfoIcon,
  LockIcon,
  MoreVerticalIcon,
  PencilIcon,
  PinIcon,
  PinOffIcon,
  RefreshCwIcon,
  ScissorsIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import {
  api,
  fetchReadText,
  fetchStat,
  readTextQueryKey,
  statQueryKey,
} from "../api";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "./ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "./ui/input-group";
import { Skeleton } from "./ui/skeleton";
import { OptionsControls } from "./OptionsPanel";
import { errorText } from "./viewer/Viewers";
import { FolderSearchIcon } from "lucide-react";
import { cn } from "cn";
import {
  TEXT_KINDS,
  type ClipboardState,
  type Entry,
  type FeOptions,
  type FolderTab,
  type SortDir,
  type SortKey,
  type TreeNode,
} from "../lib/browser-types";
import {
  formatDateTime,
  formatModified,
  formatSize,
  iconForKind,
  kindLabel,
  parentPath,
  stripExt,
} from "../lib/file-kind";

const DROP_TYPE = "text/x-file-path";
const TEXT_PREFETCH_CAP = 262144;

export interface FolderOps {
  navigate: (rootId: string, path: string) => void;
  openInNewTab: (rootId: string, entry: Entry) => void;
  openFile: (rootId: string, path: string) => void;
  rename: (rootId: string, entry: Entry) => void;
  trash: (rootId: string, entry: Entry) => void;
  duplicate: (rootId: string, entry: Entry) => void;
  copyPath: (rootId: string, path: string) => void;
  setClipboard: (
    mode: "copy" | "cut",
    rootId: string,
    path: string,
    name: string,
  ) => void;
  paste: (rootId: string, targetFolder: string) => void;
  create: (rootId: string, parent: string, type: "file" | "folder") => void;
  uploadHere: (rootId: string, folder: string) => void;
  moveTo: (
    sourceRootId: string,
    sourcePath: string,
    targetRootId: string,
    targetFolder: string,
  ) => void;
  togglePin: (rootId: string, path: string, name: string) => void;
  isPinned: (rootId: string, path: string) => boolean;
  getInfo: (rootId: string, path: string, entry: Entry | null) => void;
  setInspectorTarget: (
    rootId: string,
    path: string,
    entry: Entry | null,
  ) => void;
  searchEverywhere: (rootId: string, path: string) => void;
  openOptions: () => void;
  toggleInspector: () => void;
  refresh: (rootId: string, path: string) => void;
}

function findTreeNode(
  root: TreeNode | undefined,
  path: string,
): TreeNode | null {
  if (!root) return null;
  if (root.path === path) return root;
  for (const child of root.children ?? []) {
    const hit = findTreeNode(child, path);
    if (hit) return hit;
  }
  return null;
}

function sortEntries(
  entries: Entry[],
  key: SortKey,
  dir: SortDir,
  foldersFirst: boolean,
): Entry[] {
  const mul = dir === "asc" ? 1 : -1;
  const cmp = (a: Entry, b: Entry): number => {
    switch (key) {
      case "modified":
        return (
          (Date.parse(a.modifiedAt ?? "") || 0) -
          (Date.parse(b.modifiedAt ?? "") || 0)
        );
      case "added":
        return (
          (Date.parse(a.createdAt ?? "") || 0) -
          (Date.parse(b.createdAt ?? "") || 0)
        );
      case "size":
        return (a.size ?? -1) - (b.size ?? -1);
      case "kind":
        return kindLabel(a).localeCompare(kindLabel(b));
      default:
        return a.name.localeCompare(b.name);
    }
  };
  return [...entries].sort((a, b) => {
    if (foldersFirst && a.type !== b.type) return a.type === "folder" ? -1 : 1;
    return cmp(a, b) * mul;
  });
}

export function FolderPane({
  tab,
  rootLabel,
  homeLabel,
  options,
  onOptionsChange,
  clipboard,
  ops,
  onPatchTab,
  tree,
  isPhone,
  showInspector,
}: {
  tab: FolderTab;
  rootLabel: string;
  homeLabel: string;
  options: FeOptions;
  onOptionsChange: (next: FeOptions) => void;
  clipboard: ClipboardState | null;
  ops: FolderOps;
  onPatchTab: (id: string, patch: Partial<FolderTab>) => void;
  tree: TreeNode | undefined;
  isPhone: boolean;
  showInspector: boolean;
}) {
  const queryClient = useQueryClient();
  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const scrollRaf = useRef<number | null>(null);
  const [menuPath, setMenuPath] = useState<string | null>(null);
  const prefetchRunFor = useRef("");

  const listing = useQuery({
    queryKey: ["listDir", tab.rootId, tab.path],
    queryFn: () => api.listDir({ rootId: tab.rootId, path: tab.path }),
    staleTime: 30_000,
    retry: false,
  });

  // Seed the listing from the tree preload when it has no cache yet, so the
  // folder renders instantly while the real listDir fetch is in flight.
  useEffect(() => {
    const node = findTreeNode(tree, tab.path);
    if (!node?.children) return;
    const key = ["listDir", tab.rootId, tab.path] as const;
    if (queryClient.getQueryData(key)) return;
    const entries: Entry[] = node.children.map((c) => ({
      name: c.name,
      path: c.path,
      type: c.type,
      ext: c.ext,
      kind: c.kind,
      size: c.size,
      modifiedAt: c.modifiedAt,
      hidden: c.hidden,
      createdAt: c.createdAt ?? null,
      symlink: c.symlink ?? false,
      linkTarget: c.linkTarget ?? null,
      mode: c.mode ?? null,
    }));
    queryClient.setQueryData(key, {
      rootId: tab.rootId,
      path: tab.path,
      entries,
      truncated: node.truncated ?? false,
    });
  }, [tree, tab.path, tab.rootId, queryClient]);

  // Folder prefetch (text snippets for the inspector) for the active folder.
  useQuery({
    queryKey: ["prefetch", tab.rootId, tab.path],
    queryFn: () => api.prefetchFolder({ rootId: tab.rootId, path: tab.path }),
    staleTime: 30_000,
    retry: false,
  });

  // Restore scroll for this tab, then warm readText for up to 12 small text
  // children using the SAME query key the file-open path reads.
  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = tab.scrollTop;
    // Mount-only: FolderPane remounts when the active folder tab changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const entries = useMemo(
    () => listing.data?.entries ?? [],
    [listing.data?.entries],
  );
  const warmedFor = `${tab.rootId}:${tab.path}`;
  useEffect(() => {
    if (prefetchRunFor.current === warmedFor || !entries.length) {
      if (entries.length) prefetchRunFor.current = warmedFor;
      return;
    }
    prefetchRunFor.current = warmedFor;
    let warmed = 0;
    for (const entry of entries) {
      if (warmed >= 12) break;
      if (entry.type !== "file") continue;
      if (entry.size === null || entry.size > TEXT_PREFETCH_CAP) continue;
      if (!TEXT_KINDS.has(entry.kind ?? "") && entry.kind !== "text") continue;
      warmed++;
      void queryClient.prefetchQuery({
        queryKey: readTextQueryKey(tab.rootId, entry.path),
        queryFn: () => fetchReadText(tab.rootId, entry.path),
        staleTime: 30_000,
      });
    }
  }, [entries, warmedFor, tab.rootId, queryClient]);

  const visible = useMemo(() => {
    const filter = tab.filter.trim().toLowerCase();
    const filtered = entries.filter((e) => {
      if (!options.showHidden && e.hidden) return false;
      if (filter && !e.name.toLowerCase().includes(filter)) return false;
      return true;
    });
    return sortEntries(
      filtered,
      tab.sortKey,
      tab.sortDir,
      options.foldersFirst,
    );
  }, [
    entries,
    options.showHidden,
    options.foldersFirst,
    tab.filter,
    tab.sortKey,
    tab.sortDir,
  ]);

  const selectEntry = (entry: Entry | null) => {
    onPatchTab(tab.id, { selectedPath: entry?.path ?? null });
    if (entry) {
      // Selection only retargets the inspector; opening it stays an
      // explicit Info action so clicks/arrows never reopen a closed panel.
      ops.setInspectorTarget(tab.rootId, entry.path, entry);
      void queryClient.prefetchQuery({
        queryKey: statQueryKey(tab.rootId, entry.path),
        queryFn: () => fetchStat(tab.rootId, entry.path),
        staleTime: 30_000,
      });
      if (
        entry.type === "file" &&
        entry.size !== null &&
        entry.size <= TEXT_PREFETCH_CAP &&
        TEXT_KINDS.has(entry.kind ?? "")
      ) {
        void queryClient.prefetchQuery({
          queryKey: readTextQueryKey(tab.rootId, entry.path),
          queryFn: () => fetchReadText(tab.rootId, entry.path),
          staleTime: 30_000,
        });
      }
    }
  };

  const openEntry = (entry: Entry, modifiers: { newTab?: boolean } = {}) => {
    if (entry.type === "folder") {
      if (modifiers.newTab) ops.openInNewTab(tab.rootId, entry);
      else ops.navigate(tab.rootId, entry.path);
    } else {
      ops.openFile(tab.rootId, entry.path);
    }
  };

  const onRowClick = (entry: Entry, e: React.MouseEvent) => {
    selectEntry(entry);
    if (e.metaKey || e.ctrlKey) {
      ops.openInNewTab(tab.rootId, entry);
    } else if (isPhone) {
      // No double-tap on touch: a tap opens, Finder-style.
      openEntry(entry);
    }
  };

  const handleDrop = (e: React.DragEvent, targetFolder: string) => {
    const raw = e.dataTransfer.getData(DROP_TYPE);
    if (!raw) return;
    const sep = raw.indexOf("\t");
    if (sep < 0) return;
    e.preventDefault();
    e.stopPropagation();
    ops.moveTo(raw.slice(0, sep), raw.slice(sep + 1), tab.rootId, targetFolder);
  };

  const onListKeyDown = (e: React.KeyboardEvent) => {
    if (!visible.length) return;
    const idx = visible.findIndex((v) => v.path === tab.selectedPath);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const nextIdx =
        e.key === "ArrowDown"
          ? Math.min(visible.length - 1, idx + 1)
          : Math.max(0, idx - 1);
      const next = visible[idx < 0 ? 0 : nextIdx] ?? visible[0];
      if (next) {
        selectEntry(next);
        rowRefs.current.get(next.path)?.scrollIntoView({ block: "nearest" });
      }
    } else if (e.key === "Enter" && idx >= 0) {
      const entry = visible[idx];
      if (entry) {
        e.preventDefault();
        openEntry(entry);
      }
    }
  };

  const headerSort = (key: SortKey) => {
    if (tab.sortKey === key) {
      onPatchTab(tab.id, { sortDir: tab.sortDir === "asc" ? "desc" : "asc" });
    } else {
      onPatchTab(tab.id, { sortKey: key, sortDir: "asc" });
    }
  };
  const ariaFor = (key: SortKey) =>
    tab.sortKey === key
      ? tab.sortDir === "asc"
        ? ("ascending" as const)
        : ("descending" as const)
      : undefined;

  const showCols = {
    modified: options.cols.modified,
    size: options.cols.size,
    kind: options.cols.kind,
    added: options.cols.added,
  };
  const canPasteHere = clipboard !== null && clipboard.rootId === tab.rootId;
  // Permission-denied listings (EACCES/EPERM from the backend, e.g. a
  // runtime-owned folder) get a clean locked
  // state, not the red error block: retrying can never succeed there.
  const locked =
    listing.error !== null &&
    /permission denied|eacces|eperm/i.test(errorText(listing.error));
  const crumbs = tab.path ? tab.path.split("/") : [];
  const displayName = (entry: Entry) =>
    options.showExtensions ? entry.name : stripExt(entry.name);

  const headerBtn = (label: string, key: SortKey, className: string) => (
    <button
      type="button"
      className={`flex min-h-11 items-center gap-1 text-left text-caption font-semibold focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none ${tab.sortKey === key ? "text-foreground" : "text-muted-foreground hover:bg-accent/25 hover:text-foreground"} ${className}`}
      aria-sort={ariaFor(key)}
      onClick={() => headerSort(key)}
    >
      <span className="truncate">{label}</span>
      {tab.sortKey === key ? (
        tab.sortDir === "asc" ? (
          <ArrowUpIcon className="size-3 shrink-0" aria-hidden />
        ) : (
          <ArrowDownIcon className="size-3 shrink-0" aria-hidden />
        )
      ) : null}
    </button>
  );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* Toolbar row */}
      <div className="flex min-h-14 shrink-0 flex-wrap items-center gap-2 border-b border-border px-4">
        <span className="flex shrink-0 items-center">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label="Go back"
            title="Go back"
            disabled={!tab.history.back.length}
            onClick={() => goBack(tab, onPatchTab)}
          >
            <ChevronLeftIcon aria-hidden />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label="Go forward"
            title="Go forward"
            disabled={!tab.history.forward.length}
            onClick={() => goForward(tab, onPatchTab)}
          >
            <ChevronRightIcon aria-hidden />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label="Go to parent folder"
            title="Go to parent folder"
            disabled={!tab.path}
            onClick={() => ops.navigate(tab.rootId, parentPath(tab.path))}
          >
            <ArrowUpIcon aria-hidden />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label="Refresh folder"
            title="Refresh folder"
            aria-busy={listing.isFetching}
            onClick={() => ops.refresh(tab.rootId, tab.path)}
          >
            <RefreshCwIcon
              aria-hidden
              className={cn(
                listing.isFetching && "animate-spin motion-reduce:animate-none",
              )}
            />
          </Button>
        </span>
        <nav
          aria-label="Folder path"
          className="flex min-h-11 min-w-0 flex-1 items-center gap-0.5 overflow-x-auto max-sm:order-last max-sm:basis-full"
        >
          {/* Always anchor at the absolute Home root, whatever root or
              favourite brought us here: Home / <root> / segments. */}
          <button
            type="button"
            className="min-h-11 shrink-0 px-2 text-small font-semibold whitespace-nowrap"
            aria-current={
              tab.rootId === "home" && !tab.path ? "true" : undefined
            }
            onClick={() => ops.navigate("home", "")}
          >
            {homeLabel}
          </button>
          {tab.rootId !== "home" ? (
            <span className="flex shrink-0 items-center">
              <ChevronRightIcon
                className="size-3.5 text-muted-foreground"
                aria-hidden
              />
              <button
                type="button"
                className="min-h-11 px-1.5 text-small font-semibold whitespace-nowrap"
                aria-current={!tab.path ? "true" : undefined}
                onClick={() => ops.navigate(tab.rootId, "")}
              >
                {rootLabel}
              </button>
            </span>
          ) : null}
          {crumbs.map((crumb, i) => {
            const segPath = crumbs.slice(0, i + 1).join("/");
            return (
              <span key={segPath} className="flex shrink-0 items-center">
                <ChevronRightIcon
                  className="size-3.5 text-muted-foreground"
                  aria-hidden
                />
                <button
                  type="button"
                  className="min-h-11 px-1.5 text-small whitespace-nowrap text-muted-foreground hover:text-foreground"
                  aria-current={i === crumbs.length - 1 ? "true" : undefined}
                  onClick={() => ops.navigate(tab.rootId, segPath)}
                >
                  {crumb}
                </button>
              </span>
            );
          })}
        </nav>
        <div
          className="flex shrink-0 items-center gap-2"
          role="group"
          aria-label="Filter and search"
        >
          <InputGroup className="hidden h-11 w-36 rounded-none sm:flex sm:w-44">
            <InputGroupAddon>
              <SearchIcon aria-hidden />
            </InputGroupAddon>
            <InputGroupInput
              value={tab.filter}
              onChange={(e) => onPatchTab(tab.id, { filter: e.target.value })}
              placeholder="Filter"
              aria-label="Filter current folder by name"
              className="min-h-11 text-small"
            />
          </InputGroup>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11 shrink-0"
            aria-label="Search everywhere"
            title="Search everywhere"
            onClick={() => ops.searchEverywhere(tab.rootId, tab.path)}
          >
            <SearchIcon aria-hidden />
          </Button>
        </div>
        <Button
          type="button"
          variant={showInspector ? "secondary" : "ghost"}
          size="icon"
          className="size-11"
          aria-label="Toggle inspector"
          title="Toggle inspector"
          aria-pressed={showInspector}
          onClick={ops.toggleInspector}
        >
          <InfoIcon aria-hidden />
        </Button>
        {isPhone ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label="Open options"
            title="Open options"
            onClick={ops.openOptions}
          >
            <SlidersHorizontalIcon aria-hidden />
          </Button>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11"
                  aria-label="Open options"
                  title="Open options"
                />
              }
            >
              <SlidersHorizontalIcon aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <OptionsControls options={options} onChange={onOptionsChange} />
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {/* Operations row */}
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border px-4 py-1">
        <Button
          variant="ghost"
          className="min-h-11 px-2 text-small"
          disabled={locked}
          onClick={() => ops.create(tab.rootId, tab.path, "folder")}
        >
          <FolderPlusIcon data-icon="inline-start" /> New Folder
        </Button>
        <Button
          variant="ghost"
          className="min-h-11 px-2 text-small"
          disabled={locked}
          onClick={() => ops.create(tab.rootId, tab.path, "file")}
        >
          <FilePlusIcon data-icon="inline-start" /> New File
        </Button>
        <Button
          variant="ghost"
          className="min-h-11 px-2 text-small"
          disabled={locked}
          onClick={() => ops.uploadHere(tab.rootId, tab.path)}
        >
          <UploadIcon data-icon="inline-start" /> Upload
        </Button>
        {canPasteHere ? (
          <Button
            variant="ghost"
            className="min-h-11 px-2 text-small"
            disabled={locked}
            onClick={() => ops.paste(tab.rootId, tab.path)}
          >
            <ClipboardPasteIcon data-icon="inline-start" /> Paste
          </Button>
        ) : null}
        {listing.data?.truncated ? (
          <span
            className="px-2 text-caption text-muted-foreground"
            role="status"
          >
            Too many entries to list fully — showing a truncated listing.
          </span>
        ) : null}
      </div>

      {/* Column headers mirror the row track exactly: same inset, icon
          spacer, gaps, column widths and a 44px kebab spacer, so each
          label sits over the values it names. */}
      <div className="scrollbar-gutter-stable flex shrink-0 items-center gap-1 overflow-y-hidden border-b border-border bg-background py-1 pr-1">
        <div className="flex min-w-0 flex-1 items-center gap-2 px-4">
          <span className="size-4 shrink-0 self-center" aria-hidden />
          {headerBtn("Name", "name", "min-w-0 flex-1")}
          {showCols.modified
            ? headerBtn(
                "Date Modified",
                "modified",
                "hidden w-36 shrink-0 md:flex",
              )
            : null}
          {showCols.size
            ? headerBtn("Size", "size", "hidden w-20 shrink-0 md:flex")
            : null}
          {showCols.kind
            ? headerBtn("Kind", "kind", "hidden w-36 shrink-0 lg:flex")
            : null}
          {showCols.added
            ? headerBtn("Date Added", "added", "hidden w-36 shrink-0 lg:flex")
            : null}
        </div>
        <span className="size-11 shrink-0" aria-hidden />
      </div>

      {/* List */}
      <div
        ref={listRef}
        tabIndex={0}
        role="listbox"
        aria-label={`Contents of ${rootLabel}${tab.path ? `/${tab.path}` : ""}`}
        className="scrollbar-gutter-stable min-h-0 flex-1 overflow-y-auto overflow-x-hidden pb-safe focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        onKeyDown={onListKeyDown}
        onScroll={(e) => {
          const top = e.currentTarget.scrollTop;
          if (scrollRaf.current !== null) return;
          scrollRaf.current = requestAnimationFrame(() => {
            scrollRaf.current = null;
            onPatchTab(tab.id, { scrollTop: top });
          });
        }}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes(DROP_TYPE)) e.preventDefault();
        }}
        onDrop={(e) => handleDrop(e, tab.path)}
      >
        {listing.isPending && !listing.data ? (
          <div
            className="flex flex-col gap-1 p-2"
            role="status"
            aria-label="Loading folder"
          >
            <Skeleton className="h-11 w-3/4 rounded-none" />
            <Skeleton className="h-11 w-1/2 rounded-none" />
            <Skeleton className="h-11 w-2/3 rounded-none" />
          </div>
        ) : listing.error ? (
          locked ? (
            <Empty className="m-4 border">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <LockIcon />
                </EmptyMedia>
                <EmptyTitle>Folder locked</EmptyTitle>
                <EmptyDescription>
                  This folder is owned by the runtime, so File Explorer cannot
                  open it. Nothing is broken; it stays closed by design.
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <div className="flex flex-wrap justify-center gap-2">
                  {parentPath(tab.path) ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11"
                      onClick={() =>
                        ops.navigate(tab.rootId, parentPath(tab.path))
                      }
                    >
                      Go to parent folder
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    onClick={() => ops.navigate(tab.rootId, "")}
                  >
                    Go to {rootLabel}
                  </Button>
                </div>
              </EmptyContent>
            </Empty>
          ) : (
            <div className="px-3 py-2">
              <p className="text-small text-destructive" role="alert">
                {errorText(listing.error)}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {tab.path ? (
                  <Button
                    type="button"
                    variant="outline"
                    className="min-h-11"
                    onClick={() =>
                      ops.navigate(tab.rootId, parentPath(tab.path))
                    }
                  >
                    Go to parent folder
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => ops.navigate(tab.rootId, "")}
                >
                  Go to {rootLabel}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  onClick={() => ops.refresh(tab.rootId, tab.path)}
                >
                  Try again
                </Button>
              </div>
            </div>
          )
        ) : !visible.length ? (
          <Empty className="m-4 border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FolderSearchIcon />
              </EmptyMedia>
              <EmptyTitle>
                {entries.length ? "No matches" : "Empty folder"}
              </EmptyTitle>
              <EmptyDescription>
                {entries.length
                  ? `Nothing in this folder matches “${tab.filter}”.`
                  : "This folder has no files."}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ul>
            {visible.map((entry) => {
              const isFolder = entry.type === "folder";
              const Icon = iconForKind(entry.kind, entry.type);
              const selected = tab.selectedPath === entry.path;
              const pinned = isFolder && ops.isPinned(tab.rootId, entry.path);
              return (
                <li key={entry.path}>
                  <div
                    ref={(el) => {
                      if (el) rowRefs.current.set(entry.path, el);
                      else rowRefs.current.delete(entry.path);
                    }}
                    role="option"
                    aria-selected={selected}
                    className={`mx-1 flex min-h-11 items-center gap-1 ${
                      selected
                        ? "bg-accent/60 text-accent-foreground"
                        : "hover:bg-accent/25"
                    }`}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData(
                        DROP_TYPE,
                        `${tab.rootId}\t${entry.path}`,
                      );
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragOver={
                      isFolder
                        ? (e) => {
                            if (e.dataTransfer.types.includes(DROP_TYPE))
                              e.preventDefault();
                          }
                        : undefined
                    }
                    onDrop={
                      isFolder ? (e) => handleDrop(e, entry.path) : undefined
                    }
                    onContextMenu={(e) => {
                      e.preventDefault();
                      selectEntry(entry);
                      setMenuPath(entry.path);
                    }}
                  >
                    <button
                      type="button"
                      className="flex min-h-11 min-w-0 flex-1 items-center gap-2 pl-3 pr-4 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset focus-visible:outline-none"
                      onClick={(e) => onRowClick(entry, e)}
                      onMouseDown={(e) => {
                        if (e.button === 1) {
                          e.preventDefault();
                          ops.openInNewTab(tab.rootId, entry);
                        }
                      }}
                      onDoubleClick={() => openEntry(entry)}
                    >
                      <Icon
                        className={`size-4 shrink-0 ${isFolder ? "text-primary" : "text-muted-foreground"}`}
                        aria-hidden
                      />
                      <span className="min-w-0 flex-1 truncate text-small">
                        {displayName(entry)}
                      </span>
                      {showCols.modified ? (
                        <span className="hidden w-36 shrink-0 text-caption text-muted-foreground md:block">
                          {formatModified(entry.modifiedAt)}
                        </span>
                      ) : null}
                      {showCols.size ? (
                        <span className="hidden w-20 shrink-0 text-caption text-muted-foreground md:block">
                          {isFolder ? "" : formatSize(entry.size)}
                        </span>
                      ) : null}
                      {showCols.kind ? (
                        <span className="hidden w-36 shrink-0 truncate text-caption text-muted-foreground lg:block">
                          {kindLabel(entry)}
                        </span>
                      ) : null}
                      {showCols.added ? (
                        <span className="hidden w-36 shrink-0 text-caption text-muted-foreground lg:block">
                          {formatDateTime(entry.createdAt ?? null)}
                        </span>
                      ) : null}
                    </button>
                    <DropdownMenu
                      open={menuPath === entry.path}
                      onOpenChange={(open) =>
                        setMenuPath(open ? entry.path : null)
                      }
                    >
                      <DropdownMenuTrigger
                        render={
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-11 shrink-0"
                            aria-label={`Actions for ${entry.name}`}
                          />
                        }
                      >
                        <MoreVerticalIcon />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-56">
                        <DropdownMenuItem
                          className="min-h-11"
                          onClick={() => openEntry(entry)}
                        >
                          Open
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="min-h-11"
                          onClick={() => ops.openInNewTab(tab.rootId, entry)}
                        >
                          Open in New Tab
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="min-h-11"
                          onClick={() =>
                            ops.getInfo(tab.rootId, entry.path, entry)
                          }
                        >
                          <InfoIcon /> Get Info
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="min-h-11"
                          onClick={() => ops.duplicate(tab.rootId, entry)}
                        >
                          <CopyPlusIcon /> Duplicate
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="min-h-11"
                          onClick={() => ops.rename(tab.rootId, entry)}
                        >
                          <PencilIcon /> Rename
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="min-h-11"
                          onClick={() =>
                            ops.setClipboard(
                              "copy",
                              tab.rootId,
                              entry.path,
                              entry.name,
                            )
                          }
                        >
                          <CopyIcon /> Copy
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          className="min-h-11"
                          onClick={() =>
                            ops.setClipboard(
                              "cut",
                              tab.rootId,
                              entry.path,
                              entry.name,
                            )
                          }
                        >
                          <ScissorsIcon /> Cut
                        </DropdownMenuItem>
                        {isFolder && canPasteHere ? (
                          <DropdownMenuItem
                            className="min-h-11"
                            onClick={() => ops.paste(tab.rootId, entry.path)}
                          >
                            <ClipboardPasteIcon /> Paste here
                          </DropdownMenuItem>
                        ) : null}
                        {isFolder ? (
                          <>
                            <DropdownMenuItem
                              className="min-h-11"
                              onClick={() =>
                                ops.create(tab.rootId, entry.path, "file")
                              }
                            >
                              <FilePlusIcon /> New File Here
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="min-h-11"
                              onClick={() =>
                                ops.create(tab.rootId, entry.path, "folder")
                              }
                            >
                              <FolderPlusIcon /> New Folder Here
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="min-h-11"
                              onClick={() =>
                                ops.uploadHere(tab.rootId, entry.path)
                              }
                            >
                              <UploadIcon /> Upload Here
                            </DropdownMenuItem>
                            <DropdownMenuItem
                              className="min-h-11"
                              onClick={() =>
                                ops.togglePin(
                                  tab.rootId,
                                  entry.path,
                                  entry.name,
                                )
                              }
                            >
                              {pinned ? (
                                <>
                                  <PinOffIcon /> Unpin Favourite
                                </>
                              ) : (
                                <>
                                  <PinIcon /> Pin as Favourite
                                </>
                              )}
                            </DropdownMenuItem>
                          </>
                        ) : null}
                        <DropdownMenuItem
                          className="min-h-11"
                          onClick={() => ops.copyPath(tab.rootId, entry.path)}
                        >
                          <CopyIcon /> Copy Path
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="min-h-11 text-destructive"
                          onClick={() => ops.trash(tab.rootId, entry)}
                        >
                          <Trash2Icon /> Move to Trash
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}

function goBack(
  tab: FolderTab,
  patch: (id: string, p: Partial<FolderTab>) => void,
) {
  const prev = tab.history.back[tab.history.back.length - 1];
  if (prev === undefined) return;
  patch(tab.id, {
    path: prev,
    selectedPath: null,
    filter: "",
    scrollTop: 0,
    history: {
      back: tab.history.back.slice(0, -1),
      forward: [tab.path, ...tab.history.forward],
    },
  });
}

function goForward(
  tab: FolderTab,
  patch: (id: string, p: Partial<FolderTab>) => void,
) {
  const next = tab.history.forward[0];
  if (next === undefined) return;
  patch(tab.id, {
    path: next,
    selectedPath: null,
    filter: "",
    scrollTop: 0,
    history: {
      back: [...tab.history.back, tab.path],
      forward: tab.history.forward.slice(1),
    },
  });
}
