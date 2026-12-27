// Finder-style file browser: Places sidebar (desktop / phone full view),
// a unified tab bar (browser-style folder tabs + viewer-first file tabs),
// folder panes with sortable columns, a Get Info inspector, options, and
// the extended search view. Health gate, dialogs, upload, and the error /
// notice surfaces carry over from the previous tree+viewer layout.

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ClipboardCopyIcon,
  CopyIcon,
  DownloadIcon,
  EyeIcon,
  GitBranchIcon,
  HomeIcon,
  InfoIcon,
  ListOrderedIcon,
  PanelLeftIcon,
  PencilIcon,
  PlusIcon,
  SaveIcon,
  SearchIcon,
  SearchXIcon,
  WrapTextIcon,
  XIcon,
} from "lucide-react";
import {
  api,
  fetchReadText,
  fetchStat,
  fileToBase64,
  readTextQueryKey,
  statQueryKey,
} from "./api";
import { ErrorState } from "./components/ErrorState";
import { PanelHeader } from "./components/PanelHeader";
import { FolderPane, type FolderOps } from "./components/FolderPane";
import { Inspector } from "./components/Inspector";
import { OptionsControls } from "./components/OptionsPanel";
import { SidebarPlaces, type RootInfo } from "./components/SidebarPlaces";
import { TextEditor } from "./components/viewer/TextEditor";
import {
  CodePreview,
  CsvViewer,
  ImageViewer,
  JsonViewer,
  MarkdownViewer,
  MediaViewer,
  MetadataCard,
  SqliteViewer,
  ViewerError,
  ViewerLoading,
  errorText,
} from "./components/viewer/Viewers";
import { Alert, AlertDescription, AlertTitle } from "./components/ui/alert";
import { Badge } from "./components/ui/badge";
import { Button, buttonVariants } from "./components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "./components/ui/empty";
import { Input } from "./components/ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "./components/ui/input-group";
import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
} from "./components/ui/item";
import { Skeleton } from "./components/ui/skeleton";
import { Spinner } from "./components/ui/spinner";
import { Switch } from "./components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "./components/ui/toggle-group";
import { layoutTier } from "./lib/breakpoint";
import { validatePersistedSession } from "./lib/session-restore";
import {
  baseName,
  formatModified,
  formatSize,
  fuzzyScore,
  iconForKind,
  kindLabel,
  parentPath,
} from "./lib/file-kind";
import {
  DEFAULT_OPTIONS,
  INLINE_CAPS,
  TEXT_KINDS,
  displayPath,
  isFileTab,
  isFolderTab,
  type BrowserTab,
  type ClipboardState,
  type Entry,
  type FeOptions,
  type FileTab,
  type FolderTab,
  type PersistedFileTab,
  type PersistedSession,
  type PersistedTab,
  type PlaceRef,
  type RecentRef,
} from "./lib/browser-types";
import { FolderSearchIcon } from "lucide-react";

type PhoneView = "main" | "places" | "inspector" | "options" | "search";

// Demo fallback labels match the mock roots in src/data/mock.ts.
const FALLBACK_ROOTS: RootInfo[] = [
  { id: "workspace", label: "Project files" },
  { id: "home", label: "Home files" },
  { id: "memory", label: "Notes" },
];
const MAX_TABS = 20;
const DROP_TYPE = "text/x-file-path";

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return { ...fallback, ...(JSON.parse(raw) as Partial<T>) } as T;
  } catch {
    return fallback;
  }
}
function loadList<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}
function loadOptions(): FeOptions {
  const base = loadJson<FeOptions>("fe-options", DEFAULT_OPTIONS);
  const cols = loadJson<FeOptions["cols"]>(
    "fe-cols",
    base.cols ?? DEFAULT_OPTIONS.cols,
  );
  return {
    ...DEFAULT_OPTIONS,
    ...base,
    cols: { ...DEFAULT_OPTIONS.cols, ...cols },
  };
}

let folderTabCounter = 0;
function makeFolderTab(rootId: string, path: string): FolderTab {
  folderTabCounter += 1;
  return {
    tabKind: "folder",
    id: `ftab-${folderTabCounter}`,
    rootId,
    path,
    sortKey: "name",
    sortDir: "asc",
    selectedPath: null,
    scrollTop: 0,
    filter: "",
    history: { back: [], forward: [] },
  };
}

const SESSION_KEY = "fe-session-v1";
const LEGACY_KEYS = ["fe-options", "fe-cols", "fe-pins", "fe-recents"];
const SESSION_MAX = 512_000;
const DRAFT_MAX = 256 * 1024;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SORT_KEYS = ["name", "modified", "size", "kind", "added"];

function deleteLegacyKeys() {
  for (const key of LEGACY_KEYS) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* storage unavailable */
    }
  }
}

function seedFolderTabCounter(tabs: PersistedTab[]) {
  for (const tab of tabs) {
    const match = /^ftab-(\d+)$/.exec(tab.id);
    if (match) folderTabCounter = Math.max(folderTabCounter, Number(match[1]));
  }
}

interface SessionValues {
  tabs: BrowserTab[];
  activeId: string | null;
  options: FeOptions;
  pins: PlaceRef[];
  recents: RecentRef[];
  showInspector: boolean;
}

// Serialise the session for the server snapshot. Pending lazy file tabs
// (restored but not yet fetched) contribute their persisted entry
// verbatim so a save before activation cannot drop their draft.
function serializeSession(
  values: SessionValues,
  pending: Map<string, PersistedFileTab>,
): { json: string; canonical: string } {
  const tabs: PersistedTab[] = values.tabs.slice(0, MAX_TABS).map((tab) => {
    if (isFolderTab(tab)) {
      return {
        ...tab,
        history: {
          back: tab.history.back.slice(-50),
          forward: tab.history.forward.slice(-50),
        },
      };
    }
    const pendingTab = pending.get(tab.id);
    if (pendingTab) return { ...pendingTab };
    const persisted: PersistedFileTab = {
      tabKind: "file",
      id: tab.id,
      rootId: tab.rootId,
      path: tab.path,
      mode: tab.mode,
      wrap: tab.wrap,
      lineNumbers: tab.lineNumbers,
    };
    if (tab.lineHint !== undefined) persisted.lineHint = tab.lineHint;
    if (
      tab.content !== null &&
      tab.content !== tab.savedContent &&
      tab.content.length <= DRAFT_MAX
    ) {
      persisted.draft = {
        content: tab.content,
        expectedHash: tab.draftBaseHash ?? tab.hash,
      };
    }
    return persisted;
  });
  const session: PersistedSession = {
    v: 1,
    savedAt: new Date().toISOString(),
    activeId: values.activeId,
    options: values.options,
    pins: values.pins.slice(0, 100),
    recents: values.recents.slice(0, 10),
    showInspector: values.showInspector,
    tabs,
  };
  let json = JSON.stringify(session);
  while (json.length > SESSION_MAX) {
    let largest: PersistedFileTab | undefined;
    let largestLen = -1;
    for (const tab of session.tabs) {
      if (
        tab.tabKind === "file" &&
        tab.draft &&
        tab.draft.content.length > largestLen
      ) {
        largest = tab;
        largestLen = tab.draft.content.length;
      }
    }
    if (!largest) break;
    delete largest.draft;
    json = JSON.stringify(session);
  }
  return { json, canonical: JSON.stringify({ ...session, savedAt: "" }) };
}

function parseSession(raw: string): PersistedSession | null {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const s = data as Partial<PersistedSession>;
  if (s.v !== 1) return null;
  const savedAtMs = Date.parse(s.savedAt ?? "");
  if (Number.isNaN(savedAtMs) || Date.now() - savedAtMs > SESSION_TTL_MS)
    return null;
  const options: FeOptions = {
    ...DEFAULT_OPTIONS,
    ...(s.options ?? {}),
    cols: { ...DEFAULT_OPTIONS.cols, ...(s.options?.cols ?? {}) },
  };
  const pins = (Array.isArray(s.pins) ? s.pins : [])
    .filter(
      (p) =>
        p &&
        typeof p.rootId === "string" &&
        typeof p.path === "string" &&
        typeof p.name === "string",
    )
    .slice(0, 100);
  const recents = (Array.isArray(s.recents) ? s.recents : [])
    .filter(
      (p) =>
        p &&
        typeof p.rootId === "string" &&
        typeof p.path === "string" &&
        typeof p.name === "string",
    )
    .map((p): RecentRef => ({
      ...p,
      type: p.type === "file" ? "file" : "folder",
    }))
    .slice(0, 10);
  const tabs: PersistedTab[] = [];
  for (const t of Array.isArray(s.tabs) ? s.tabs.slice(0, MAX_TABS) : []) {
    if (!t || typeof t !== "object") continue;
    const tab = t as PersistedTab;
    if (
      tab.tabKind === "folder" &&
      typeof tab.rootId === "string" &&
      typeof tab.path === "string"
    ) {
      const base = makeFolderTab(tab.rootId, tab.path);
      tabs.push({
        ...base,
        id: typeof tab.id === "string" && tab.id ? tab.id : base.id,
        sortKey: SORT_KEYS.includes(tab.sortKey) ? tab.sortKey : "name",
        sortDir: tab.sortDir === "desc" ? "desc" : "asc",
        selectedPath:
          typeof tab.selectedPath === "string" ? tab.selectedPath : null,
        scrollTop:
          typeof tab.scrollTop === "number" && Number.isFinite(tab.scrollTop)
            ? Math.max(0, tab.scrollTop)
            : 0,
        filter: typeof tab.filter === "string" ? tab.filter : "",
        history: {
          back: (Array.isArray(tab.history?.back)
            ? tab.history.back.filter((x) => typeof x === "string")
            : []
          ).slice(-50),
          forward: (Array.isArray(tab.history?.forward)
            ? tab.history.forward.filter((x) => typeof x === "string")
            : []
          ).slice(-50),
        },
      });
    } else if (
      tab.tabKind === "file" &&
      typeof tab.rootId === "string" &&
      typeof tab.path === "string"
    ) {
      const draft =
        tab.draft &&
        typeof tab.draft.content === "string" &&
        typeof tab.draft.expectedHash === "string" &&
        tab.draft.content.length <= DRAFT_MAX
          ? { content: tab.draft.content, expectedHash: tab.draft.expectedHash }
          : undefined;
      tabs.push({
        tabKind: "file",
        id:
          typeof tab.id === "string" && tab.id
            ? tab.id
            : `${tab.rootId}:${tab.path}`,
        rootId: tab.rootId,
        path: tab.path,
        mode: tab.mode === "edit" ? "edit" : "preview",
        wrap: tab.wrap === true,
        lineNumbers: tab.lineNumbers !== false,
        ...(typeof tab.lineHint === "number" ? { lineHint: tab.lineHint } : {}),
        ...(draft ? { draft } : {}),
      });
    }
  }
  const activeId =
    typeof s.activeId === "string" && tabs.some((t) => t.id === s.activeId)
      ? s.activeId
      : (tabs[0]?.id ?? null);
  return {
    v: 1,
    savedAt: s.savedAt ?? "",
    activeId,
    options,
    pins,
    recents,
    showInspector: s.showInspector === true,
    tabs,
  };
}

function useTier() {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const onResize = () => setWidth(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return layoutTier(width);
}

export function App() {
  const tier = useTier();
  const isPhone = tier === "phone";
  const queryClient = useQueryClient();

  const initialTab = useMemo(() => makeFolderTab("workspace", ""), []);
  const [tabs, setTabs] = useState<BrowserTab[]>([initialTab]);
  const [activeId, setActiveId] = useState<string | null>(initialTab.id);
  const [notice, setNotice] = useState("");
  const [clipboard, setClipboard] = useState<ClipboardState | null>(null);
  const [confirm, setConfirm] = useState<{
    title: string;
    body: string;
    actions: { label: string; destructive?: boolean; run: () => void }[];
  } | null>(null);
  const [prompt, setPrompt] = useState<{
    title: string;
    initial: string;
    submitLabel: string;
    run: (value: string) => Promise<void>;
  } | null>(null);
  // Session state starts at defaults; the boot effect below replaces it
  // from the server snapshot (server-wins) or seeds it once from the
  // legacy localStorage keys before deleting them.
  const [options, setOptions] = useState<FeOptions>(() => ({
    ...DEFAULT_OPTIONS,
    cols: { ...DEFAULT_OPTIONS.cols },
  }));
  const [pins, setPins] = useState<PlaceRef[]>([]);
  const [recents, setRecents] = useState<RecentRef[]>([]);
  const [showInspector, setShowInspector] = useState(false);
  const [inspectorTarget, setInspectorTarget] = useState<{
    rootId: string;
    path: string;
  } | null>(null);
  const [inspectorHint, setInspectorHint] = useState<Entry | null>(null);
  const [phoneView, setPhoneView] = useState<PhoneView>("main");
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchScope, setSearchScope] = useState<{
    rootId: string;
    path: string;
  }>({
    rootId: "workspace",
    path: "",
  });
  const uploadRef = useRef<HTMLInputElement>(null);
  const uploadTarget = useRef<{ rootId: string; folder: string }>({
    rootId: "workspace",
    folder: "",
  });

  const [sessionReady, setSessionReady] = useState(false);
  const sessionReadyRef = useRef(false);
  const pendingFileTabs = useRef(new Map<string, PersistedFileTab>());
  const hydratingFileTabs = useRef(new Set<string>());
  const lastSentCanonical = useRef<string | null>(null);
  const pendingSave = useRef<{ canonical: string; json: string } | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bootStarted = useRef(false);
  // Boot touched-guard (Pi pattern): snapshot live state at mount; any
  // change before the server row lands marks bootTouched so boot never
  // overwrites a fast first interaction. Early-returns once ready.
  const bootTouchedRef = useRef(false);
  const bootInitialRef = useRef<string | null>(null);
  useEffect(() => {
    if (sessionReadyRef.current) return;
    const snap = JSON.stringify({
      tabs: tabs.map((t) => [
        t.id,
        t.rootId,
        t.path,
        isFileTab(t) ? t.content : null,
      ]),
      activeId,
      options,
      pins,
      recents,
      showInspector,
    });
    if (bootInitialRef.current === null) bootInitialRef.current = snap;
    else if (snap !== bootInitialRef.current) bootTouchedRef.current = true;
  });

  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => api.health({}),
    retry: false,
    refetchInterval: 60_000,
  });
  const healthy = health.data?.ok === true;
  const rootsQuery = useQuery({
    queryKey: ["roots"],
    queryFn: () => api.listRoots({}),
    retry: false,
    enabled: healthy,
  });
  const roots: RootInfo[] =
    (rootsQuery.data?.roots as RootInfo[] | undefined) ?? FALLBACK_ROOTS;
  const rootLabel = useCallback(
    (id: string) =>
      FALLBACK_ROOTS.find((r) => r.id === id)?.label ??
      roots.find((r) => r.id === id)?.label ??
      id,
    [roots],
  );

  const activeTab =
    tabs.find((t) => t.id === activeId) ?? tabs[tabs.length - 1] ?? null;
  const activeFileTab = activeTab && isFileTab(activeTab) ? activeTab : null;
  const activeFolderTab =
    activeTab && isFolderTab(activeTab) ? activeTab : null;
  const currentRootId = activeTab?.rootId ?? "workspace";

  const invalidateDirs = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ["listDir"] });
    void queryClient.invalidateQueries({ queryKey: ["tree"] });
    void queryClient.invalidateQueries({ queryKey: ["prefetch"] });
  }, [queryClient]);

  // Tree preload for the current root + version polling (20s). A version
  // change invalidates listings/tree/prefetch so open folders refresh.
  const treeQuery = useQuery({
    queryKey: ["tree", currentRootId],
    queryFn: () => api.getTree({ rootId: currentRootId, path: "" }),
    staleTime: 60_000,
    enabled: healthy,
    retry: false,
  });
  const versionQuery = useQuery({
    queryKey: ["treeVersion", currentRootId],
    queryFn: () => api.getTreeVersion({ rootId: currentRootId, path: "" }),
    refetchInterval: 20_000,
    enabled: healthy,
    retry: false,
  });
  const prevVersion = useRef<Record<string, string>>({});
  useEffect(() => {
    const version = versionQuery.data?.version;
    if (!version) return;
    const prev = prevVersion.current[currentRootId];
    if (prev !== undefined && prev !== version) {
      invalidateDirs();
    }
    prevVersion.current[currentRootId] = version;
  }, [versionQuery.data?.version, invalidateDirs, currentRootId]);

  const patchTab = useCallback((id: string, patch: Partial<BrowserTab>) => {
    setTabs((prev) =>
      prev.map((t) => (t.id === id ? ({ ...t, ...patch } as BrowserTab) : t)),
    );
  }, []);

  // Rebuild one restored file tab from disk (stat + read, fresh hashes).
  // A draft whose expectedHash still matches the disk hash comes back as
  // a dirty edit; a mismatch also keeps the draft but flags the conflict
  // banner. Restore never calls writeText.
  const hydrateFileTab = useCallback(
    async (persisted: PersistedFileTab) => {
      const id = persisted.id;
      if (hydratingFileTabs.current.has(id)) return;
      hydratingFileTabs.current.add(id);
      try {
        const stat = await queryClient.fetchQuery({
          queryKey: statQueryKey(persisted.rootId, persisted.path),
          queryFn: () => fetchStat(persisted.rootId, persisted.path),
          staleTime: 0,
        });
        const kind = stat.kind ?? "binary";
        let content: string | null = null;
        let hash = "";
        let editable = false;
        let truncated = false;
        if (TEXT_KINDS.has(kind) || stat.text) {
          const read = await queryClient.fetchQuery({
            queryKey: readTextQueryKey(persisted.rootId, persisted.path),
            queryFn: () => fetchReadText(persisted.rootId, persisted.path),
            staleTime: 0,
          });
          content = read.content;
          hash = read.hash;
          editable = read.editable && stat.writable;
          truncated = read.truncated;
        }
        const hasDraft = persisted.draft !== undefined && editable;
        patchTab(id, {
          kind,
          language: stat.language,
          size: stat.size,
          modifiedAt: stat.modifiedAt,
          content: hasDraft ? (persisted.draft?.content ?? content) : content,
          savedContent: content,
          hash,
          editable,
          truncated,
          loading: false,
          loadError: null,
          mode: hasDraft ? "edit" : persisted.mode,
          wrap: persisted.wrap,
          lineNumbers: persisted.lineNumbers,
          conflict: hasDraft ? hash !== persisted.draft?.expectedHash : false,
          draftBaseHash: hasDraft ? persisted.draft?.expectedHash : undefined,
          ...(persisted.lineHint !== undefined
            ? { lineHint: persisted.lineHint }
            : {}),
        } as Partial<BrowserTab>);
      } catch (error) {
        // Deleted or unreadable file: keep the tab with its error card.
        patchTab(id, {
          loading: false,
          loadError: errorText(error),
        } as Partial<BrowserTab>);
      } finally {
        hydratingFileTabs.current.delete(id);
        pendingFileTabs.current.delete(id);
      }
    },
    [patchTab, queryClient],
  );

  // Session boot, once: server row wins when valid; legacy localStorage
  // is read only to seed an absent/invalid row, then deleted after the
  // seed write succeeds. Legacy keys are never read or written again.
  useEffect(() => {
    if (bootStarted.current) return;
    bootStarted.current = true;
    let cancelled = false;
    const finishReady = (canonical: string | null) => {
      if (canonical) lastSentCanonical.current = canonical;
      sessionReadyRef.current = true;
      if (!cancelled) setSessionReady(true);
    };
    void (async () => {
      let serverValue: string | null = null;
      let serverReachable = true;
      try {
        serverValue = (await api.getUiState({ key: SESSION_KEY })).value;
      } catch {
        serverReachable = false;
      }
      if (cancelled) return;
      if (serverReachable) {
        const parsed = serverValue ? parseSession(serverValue) : null;
        if (bootTouchedRef.current) {
          finishReady(null);
          return;
        }
        if (parsed) {
          // Heal stale paths before anything renders from them: a folder
          // moved on disk migrates to its new location (only when the
          // target exists), a deleted folder falls back to its nearest
          // existing ancestor, and missing file tabs/pins/recents drop.
          // Backend-down errors keep the parsed paths untouched.
          let validated = parsed;
          let healed = false;
          try {
            const result = await validatePersistedSession(
              parsed,
              (rootId, path) => fetchStat(rootId, path),
            );
            validated = result.session;
            healed = result.changed;
          } catch {
            validated = parsed;
          }
          if (cancelled) return;
          if (bootTouchedRef.current) {
            finishReady(null);
            return;
          }
          seedFolderTabCounter(validated.tabs);
          pendingFileTabs.current = new Map(
            validated.tabs.flatMap((t) =>
              t.tabKind === "file" ? [[t.id, t] as const] : [],
            ),
          );
          const built: BrowserTab[] = validated.tabs.map((t) =>
            t.tabKind === "folder"
              ? {
                  ...t,
                  history: {
                    back: [...t.history.back],
                    forward: [...t.history.forward],
                  },
                }
              : ({
                  tabKind: "file",
                  id: t.id,
                  rootId: t.rootId,
                  path: t.path,
                  name: baseName(t.path),
                  kind: "binary",
                  language: "text",
                  size: 0,
                  modifiedAt: new Date().toISOString(),
                  mode: t.mode,
                  wrap: t.wrap,
                  lineNumbers: t.lineNumbers,
                  content: null,
                  savedContent: null,
                  hash: "",
                  syncEpoch: 0,
                  editable: false,
                  truncated: false,
                  conflict: false,
                  lineHint: t.lineHint,
                  loading: true,
                  loadError: null,
                } satisfies FileTab),
          );
          if (!built.length) built.push(makeFolderTab("workspace", ""));
          const active =
            validated.activeId && built.some((t) => t.id === validated.activeId)
              ? validated.activeId
              : (built[0]?.id ?? null);
          setOptions(validated.options);
          setPins(validated.pins);
          setRecents(validated.recents);
          setShowInspector(validated.showInspector);
          setTabs(built);
          setActiveId(active);
          deleteLegacyKeys();
          const { canonical } = serializeSession(
            {
              tabs: built,
              activeId: active,
              options: validated.options,
              pins: validated.pins,
              recents: validated.recents,
              showInspector: validated.showInspector,
            },
            pendingFileTabs.current,
          );
          // A healed session is not marked as sent, so the save effect
          // persists the migrated paths back over the stale snapshot.
          finishReady(healed ? null : canonical);
          return;
        }
        const legacyOptions = loadOptions();
        let legacyPins = loadList<PlaceRef>("fe-pins").slice(0, 100);
        let legacyRecents = loadList<RecentRef>("fe-recents").slice(0, 10);
        try {
          const validated = await validatePersistedSession(
            {
              v: 1,
              savedAt: new Date().toISOString(),
              activeId: initialTab.id,
              options: legacyOptions,
              pins: legacyPins,
              recents: legacyRecents,
              showInspector: false,
              tabs: [],
            },
            (rootId, path) => fetchStat(rootId, path),
          );
          legacyPins = validated.session.pins;
          legacyRecents = validated.session.recents;
        } catch {
          /* keep the legacy places as loaded */
        }
        if (cancelled) return;
        const { json, canonical } = serializeSession(
          {
            tabs: [initialTab],
            activeId: initialTab.id,
            options: legacyOptions,
            pins: legacyPins,
            recents: legacyRecents,
            showInspector: false,
          },
          pendingFileTabs.current,
        );
        let seeded = false;
        try {
          await api.setUiState({ key: SESSION_KEY, value: json });
          seeded = true;
        } catch {
          seeded = false;
        }
        if (cancelled) return;
        setOptions(legacyOptions);
        setPins(legacyPins);
        setRecents(legacyRecents);
        if (seeded) {
          deleteLegacyKeys();
          finishReady(canonical);
        } else {
          finishReady(null);
        }
        return;
      }
      if (bootTouchedRef.current) {
        finishReady(null);
        return;
      }
      setOptions(loadOptions());
      setPins(loadList<PlaceRef>("fe-pins").slice(0, 100));
      setRecents(loadList<RecentRef>("fe-recents").slice(0, 10));
      finishReady(null);
    })();
    return () => {
      cancelled = true;
    };
  }, [initialTab]);

  // Lazy hydration: only the active restored file tab fetches eagerly;
  // other restored tabs fetch when first activated.
  useEffect(() => {
    if (activeTab && isFileTab(activeTab)) {
      const persisted = pendingFileTabs.current.get(activeTab.id);
      if (persisted) void hydrateFileTab(persisted);
    }
  }, [activeTab, hydrateFileTab]);

  const sendPendingSave = useCallback(() => {
    const pending = pendingSave.current;
    if (!pending) return;
    if (pending.canonical === lastSentCanonical.current) {
      pendingSave.current = null;
      return;
    }
    pendingSave.current = null;
    void api
      .setUiState({ key: SESSION_KEY, value: pending.json })
      .then(() => {
        lastSentCanonical.current = pending.canonical;
      })
      .catch(() => {
        pendingSave.current = pending;
      });
  }, []);

  useEffect(() => {
    if (!sessionReady) return;
    const { json, canonical } = serializeSession(
      { tabs, activeId, options, pins, recents, showInspector },
      pendingFileTabs.current,
    );
    if (canonical === lastSentCanonical.current) {
      pendingSave.current = null;
      if (saveTimer.current) clearTimeout(saveTimer.current);
      return;
    }
    pendingSave.current = { canonical, json };
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(sendPendingSave, 700);
  }, [
    tabs,
    activeId,
    options,
    pins,
    recents,
    showInspector,
    sessionReady,
    sendPendingSave,
  ]);

  useEffect(() => {
    const flush = () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      if (sessionReadyRef.current) sendPendingSave();
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [sendPendingSave]);

  const addRecent = useCallback((recent: RecentRef) => {
    setRecents((prev) => {
      const next = [
        recent,
        ...prev.filter(
          (r) => !(r.rootId === recent.rootId && r.path === recent.path),
        ),
      ];
      return next.slice(0, 10);
    });
  }, []);

  const capTabs = useCallback(
    (next: BrowserTab[], newId: string): BrowserTab[] => {
      const out = [...next];
      while (out.length > MAX_TABS) {
        let idx = out.findIndex(
          (t) =>
            t.id !== newId &&
            isFileTab(t) &&
            t.content === t.savedContent &&
            !pendingFileTabs.current.has(t.id),
        );
        if (idx < 0)
          idx = out.findIndex((t) => t.id !== newId && isFolderTab(t));
        if (idx < 0) break;
        out.splice(idx, 1);
      }
      return out;
    },
    [],
  );

  const openFile = useCallback(
    async (fileRoot: string, path: string, lineHint?: number) => {
      const id = `${fileRoot}:${path}`;
      const existing = tabs.find((t) => t.id === id);
      addRecent({ rootId: fileRoot, path, name: baseName(path), type: "file" });
      if (existing) {
        setActiveId(id);
        setSearchOpen(false);
        if (isPhone) setPhoneView("main");
        if (lineHint) patchTab(id, { lineHint } as Partial<BrowserTab>);
        return;
      }
      // Viewer first: every file tab starts in preview mode, even editable ones.
      const placeholder: FileTab = {
        tabKind: "file",
        id,
        rootId: fileRoot,
        path,
        name: baseName(path),
        kind: "binary",
        language: "text",
        size: 0,
        modifiedAt: new Date().toISOString(),
        mode: "preview",
        wrap: false,
        lineNumbers: true,
        content: null,
        savedContent: null,
        hash: "",
        syncEpoch: 0,
        editable: false,
        truncated: false,
        conflict: false,
        lineHint,
        loadError: null,
        loading: true,
      };
      // Dedupe by id inside the updater: a rapid second open (tap then
      // double-click) can run with a stale tabs closure and would
      // otherwise add a duplicate tab that mounts the viewer twice.
      setTabs((prev) =>
        capTabs([...prev.filter((t) => t.id !== id), placeholder], id),
      );
      setActiveId(id);
      setSearchOpen(false);
      if (isPhone) setPhoneView("main");
      setInspectorTarget({ rootId: fileRoot, path });
      setInspectorHint(null);
      try {
        const stat = await queryClient.fetchQuery({
          queryKey: statQueryKey(fileRoot, path),
          queryFn: () => fetchStat(fileRoot, path),
          staleTime: 30_000,
        });
        const kind = stat.kind ?? "binary";
        let content: string | null = null;
        let hash = "";
        let editable = false;
        let truncated = false;
        if (TEXT_KINDS.has(kind) || stat.text) {
          const read = await queryClient.fetchQuery({
            queryKey: readTextQueryKey(fileRoot, path),
            queryFn: () => fetchReadText(fileRoot, path),
            staleTime: 30_000,
          });
          content = read.content;
          hash = read.hash;
          editable = read.editable && stat.writable;
          truncated = read.truncated;
        }
        patchTab(id, {
          kind,
          language: stat.language,
          size: stat.size,
          modifiedAt: stat.modifiedAt,
          content,
          savedContent: content,
          hash,
          editable,
          truncated,
          loading: false,
          mode: "preview",
          wrap: kind === "markdown",
          lineNumbers: true,
        } as Partial<BrowserTab>);
      } catch (error) {
        patchTab(id, {
          loading: false,
          loadError: errorText(error),
        } as Partial<BrowserTab>);
      }
    },
    [tabs, patchTab, addRecent, capTabs, queryClient, isPhone],
  );

  // Image prev/next replaces the current file tab in place instead of
  // piling up a new tab per step through the folder.
  const navigateSibling = useCallback(
    (tab: FileTab, path: string) => {
      void openFile(tab.rootId, path);
      setTabs((prev) => prev.filter((t) => t.id !== tab.id));
    },
    [openFile],
  );

  const saveTab = useCallback(
    async (tab: FileTab, force = false): Promise<boolean> => {
      if (tab.content === null) return false;
      try {
        const result = await api.writeText({
          rootId: tab.rootId,
          path: tab.path,
          content: tab.content,
          expectedHash: tab.draftBaseHash ?? tab.hash,
          force,
        });
        patchTab(tab.id, {
          savedContent: tab.content,
          hash: result.hash,
          modifiedAt: result.modifiedAt,
          conflict: false,
          draftBaseHash: undefined,
        } as Partial<BrowserTab>);
        setNotice(`Saved ${tab.name}.`);
        invalidateDirs();
        return true;
      } catch (error) {
        const message = errorText(error);
        if (/Changed on disk/.test(message))
          patchTab(tab.id, { conflict: true } as Partial<BrowserTab>);
        else setNotice(`Could not save ${tab.name}: ${message}`);
        return false;
      }
    },
    [patchTab, invalidateDirs],
  );

  const reloadTab = useCallback(
    async (tab: FileTab) => {
      try {
        const read = await queryClient.fetchQuery({
          queryKey: readTextQueryKey(tab.rootId, tab.path),
          queryFn: () => fetchReadText(tab.rootId, tab.path),
          staleTime: 0,
        });
        patchTab(tab.id, {
          content: read.content,
          savedContent: read.content,
          hash: read.hash,
          syncEpoch: (tab.syncEpoch ?? 0) + 1,
          modifiedAt: read.modifiedAt,
          conflict: false,
          draftBaseHash: undefined,
          truncated: read.truncated,
        } as Partial<BrowserTab>);
        setNotice(`Reloaded ${tab.name} from disk.`);
      } catch (error) {
        setNotice(`Could not reload ${tab.name}: ${errorText(error)}`);
      }
    },
    [patchTab, queryClient],
  );

  const closeTabById = useCallback(
    (tab: BrowserTab) => {
      const doClose = () => {
        pendingFileTabs.current.delete(tab.id);
        const idx = tabs.findIndex((t) => t.id === tab.id);
        let next = tabs.filter((t) => t.id !== tab.id);
        if (!next.length) next = [makeFolderTab(tab.rootId, "")];
        setTabs(next);
        if (activeId === tab.id) {
          setActiveId(
            next[Math.min(Math.max(idx, 0), next.length - 1)]?.id ??
              next[0]?.id ??
              null,
          );
        }
      };
      if (!isFileTab(tab) || tab.content === tab.savedContent) {
        doClose();
        return;
      }
      setConfirm({
        title: `Close ${tab.name}?`,
        body: "It has unsaved changes.",
        actions: [
          {
            label: "Save and close",
            run: () => {
              void saveTab(tab).then((ok) => {
                if (ok) doClose();
              });
            },
          },
          { label: "Discard changes", destructive: true, run: doClose },
          { label: "Cancel", run: () => {} },
        ],
      });
    },
    [tabs, activeId, saveTab],
  );

  // ---- Folder navigation -------------------------------------------------
  const navigateFolder = useCallback(
    (rootId: string, path: string, opts: { newTab?: boolean } = {}) => {
      addRecent({
        rootId,
        path,
        name: path ? baseName(path) : rootLabel(rootId),
        type: "folder",
      });
      setSearchOpen(false);
      if (isPhone) setPhoneView("main");
      const current =
        activeTab && isFolderTab(activeTab) && !opts.newTab ? activeTab : null;
      if (!current) {
        const tab = makeFolderTab(rootId, path);
        setTabs((prev) => capTabs([...prev, tab], tab.id));
        setActiveId(tab.id);
        return;
      }
      if (current.rootId === rootId && current.path === path) return;
      const sameRoot = current.rootId === rootId;
      patchTab(current.id, {
        rootId,
        path,
        selectedPath: null,
        filter: "",
        scrollTop: 0,
        history: sameRoot
          ? { back: [...current.history.back, current.path], forward: [] }
          : { back: [], forward: [] },
      } as Partial<BrowserTab>);
      setInspectorTarget({ rootId, path });
      setInspectorHint(null);
    },
    [activeTab, addRecent, capTabs, patchTab, isPhone, rootLabel],
  );

  const openNewFolderTab = useCallback(
    (rootId: string, path: string) => {
      addRecent({
        rootId,
        path,
        name: path ? baseName(path) : rootLabel(rootId),
        type: "folder",
      });
      const tab = makeFolderTab(rootId, path);
      setTabs((prev) => capTabs([...prev, tab], tab.id));
      setActiveId(tab.id);
      setSearchOpen(false);
      if (isPhone) setPhoneView("main");
    },
    [addRecent, capTabs, isPhone, rootLabel],
  );

  const openSearch = useCallback(
    (rootId: string, path: string) => {
      setSearchScope({ rootId, path });
      if (isPhone) setPhoneView("search");
      else setSearchOpen(true);
    },
    [isPhone],
  );

  // ---- Entry operations --------------------------------------------------
  const fileOp = useMutation({
    mutationFn: async (run: () => Promise<string>) => run(),
    onSuccess: (message) => {
      setNotice(message);
      invalidateDirs();
    },
    onError: (error) => setNotice(errorText(error)),
  });
  const runOp = (run: () => Promise<string>) => fileOp.mutate(run);

  const remapForMoves = useCallback(
    (rootId: string, moves: { from: string; to: string }[]) => {
      const remapPath = (p: string) => {
        for (const m of moves) {
          if (p === m.from || p.startsWith(`${m.from}/`))
            return m.to + p.slice(m.from.length);
        }
        return p;
      };
      setTabs((prev) =>
        prev.map((t) => {
          if (t.rootId !== rootId) return t;
          const np = remapPath(t.path);
          if (np === t.path) return t;
          if (isFileTab(t))
            return {
              ...t,
              path: np,
              name: baseName(np),
              id: `${rootId}:${np}`,
            };
          return {
            ...t,
            path: np,
            selectedPath: t.selectedPath ? remapPath(t.selectedPath) : null,
          };
        }),
      );
      if (activeTab && isFileTab(activeTab)) {
        const np = remapPath(activeTab.path);
        if (np !== activeTab.path) setActiveId(`${rootId}:${np}`);
      }
      setPins((prev) =>
        prev.map((p) =>
          p.rootId === rootId
            ? {
                ...p,
                path: remapPath(p.path),
                name:
                  p.path === remapPath(p.path)
                    ? p.name
                    : baseName(remapPath(p.path)),
              }
            : p,
        ),
      );
      setRecents((prev) =>
        prev.map((r) =>
          r.rootId === rootId
            ? {
                ...r,
                path: remapPath(r.path),
                name: r.path ? baseName(remapPath(r.path)) : r.name,
              }
            : r,
        ),
      );
      setInspectorTarget((prev) =>
        prev && prev.rootId === rootId
          ? { ...prev, path: remapPath(prev.path) }
          : prev,
      );
    },
    [activeTab],
  );

  const ops: FolderOps = {
    navigate: (rootId, path) => navigateFolder(rootId, path),
    openInNewTab: (rootId, entry) => {
      if (entry.type === "folder") openNewFolderTab(rootId, entry.path);
      else void openFile(rootId, entry.path);
    },
    openFile: (rootId, path) => void openFile(rootId, path),
    rename: (rootId, entry) =>
      setPrompt({
        title: `Rename ${entry.name}`,
        initial: entry.name,
        submitLabel: "Rename",
        run: async (value) => {
          const result = await api.renameEntry({
            rootId,
            path: entry.path,
            nextName: value,
          });
          remapForMoves(rootId, [{ from: entry.path, to: result.path }]);
          setNotice(`Renamed to ${value}.`);
          invalidateDirs();
        },
      }),
    trash: (rootId, entry) =>
      setConfirm({
        title: `Move ${entry.name} to trash?`,
        body: "It goes to the system trash, not permanent delete.",
        actions: [
          {
            label: "Move to trash",
            destructive: true,
            run: () =>
              runOp(async () => {
                await api.trashEntries({ rootId, paths: [entry.path] });
                const parent = parentPath(entry.path);
                let next: BrowserTab[] = [];
                for (const t of tabs) {
                  const under =
                    t.rootId === rootId &&
                    (t.path === entry.path ||
                      t.path.startsWith(`${entry.path}/`));
                  if (!under) {
                    next.push(t);
                  } else if (isFolderTab(t)) {
                    next.push({
                      ...t,
                      path: parent,
                      selectedPath: null,
                      history: { back: [], forward: [] },
                    });
                  }
                }
                if (!next.length) next = [makeFolderTab(rootId, parent)];
                setTabs(next);
                if (!next.some((t) => t.id === activeId))
                  setActiveId(next[next.length - 1]?.id ?? null);
                setPins((prev) =>
                  prev.filter(
                    (p) =>
                      !(
                        p.rootId === rootId &&
                        (p.path === entry.path ||
                          p.path.startsWith(`${entry.path}/`))
                      ),
                  ),
                );
                setRecents((prev) =>
                  prev.filter(
                    (r) =>
                      !(
                        r.rootId === rootId &&
                        (r.path === entry.path ||
                          r.path.startsWith(`${entry.path}/`))
                      ),
                  ),
                );
                return `Moved ${entry.name} to trash.`;
              }),
          },
          { label: "Cancel", run: () => {} },
        ],
      }),
    duplicate: (rootId, entry) =>
      runOp(async () => {
        const result = await api.duplicateEntries({
          rootId,
          paths: [entry.path],
        });
        const created = result.paths[0];
        return `Duplicated ${entry.name}${created ? ` as ${baseName(created)}` : ""}.`;
      }),
    copyPath: (rootId, path) => {
      void navigator.clipboard?.writeText(displayPath(rootId, path));
      setNotice("Path copied.");
    },
    setClipboard: (mode, rootId, path, name) => {
      setClipboard({ mode, rootId, paths: [path] });
      setNotice(
        mode === "copy"
          ? `Copied ${name}.`
          : `Cut ${name}. Paste it into a folder.`,
      );
    },
    paste: (rootId, targetFolder) => {
      if (!clipboard) return;
      if (clipboard.rootId !== rootId) {
        setNotice("That clipboard belongs to another root.");
        return;
      }
      const sources = clipboard.paths;
      runOp(async () => {
        if (clipboard.mode === "copy") {
          await api.copyEntries({
            rootId,
            paths: sources,
            targetFolder,
          });
        } else {
          const result = await api.moveEntries({
            rootId,
            paths: sources,
            targetFolder,
          });
          remapForMoves(
            rootId,
            sources.map((from, i) => ({
              from,
              to: result.paths[i] ?? `${targetFolder}/${baseName(from)}`,
            })),
          );
          setClipboard(null);
        }
        return "Pasted.";
      });
    },
    create: (rootId, parent, type) =>
      setPrompt({
        title: type === "file" ? "New file" : "New folder",
        initial: "",
        submitLabel: "Create",
        run: async (value) => {
          const result = await api.createEntry({
            rootId,
            parentPath: parent,
            name: value,
            type,
          });
          setNotice(`Created ${value}.`);
          invalidateDirs();
          if (type === "file") void openFile(rootId, result.path);
        },
      }),
    uploadHere: (rootId, folder) => {
      uploadTarget.current = { rootId, folder };
      uploadRef.current?.click();
    },
    moveTo: (sourceRootId, sourcePath, targetRootId, targetFolder) => {
      if (sourceRootId !== targetRootId) {
        setNotice("Can't move files between roots.");
        return;
      }
      if (parentPath(sourcePath) === targetFolder) return;
      if (
        targetFolder === sourcePath ||
        targetFolder.startsWith(`${sourcePath}/`)
      ) {
        setNotice("A folder can't be moved into itself.");
        return;
      }
      runOp(async () => {
        const result = await api.moveEntries({
          rootId: targetRootId,
          paths: [sourcePath],
          targetFolder,
        });
        remapForMoves(targetRootId, [
          {
            from: sourcePath,
            to: result.paths[0] ?? `${targetFolder}/${baseName(sourcePath)}`,
          },
        ]);
        return `Moved ${baseName(sourcePath)}.`;
      });
    },
    togglePin: (rootId, path, name) => {
      setPins((prev) => {
        const exists = prev.some((p) => p.rootId === rootId && p.path === path);
        return exists
          ? prev.filter((p) => !(p.rootId === rootId && p.path === path))
          : [...prev, { rootId, path, name }];
      });
    },
    isPinned: (rootId, path) =>
      pins.some((p) => p.rootId === rootId && p.path === path),
    getInfo: (rootId, path, entry) => {
      setInspectorTarget({ rootId, path });
      setInspectorHint(entry);
      if (isPhone) setPhoneView("inspector");
      else setShowInspector(true);
    },
    setInspectorTarget: (rootId, path, entry) => {
      setInspectorTarget({ rootId, path });
      setInspectorHint(entry);
    },
    searchEverywhere: (rootId, path) => openSearch(rootId, path),
    openOptions: () => {
      if (isPhone) setPhoneView("options");
    },
    toggleInspector: () => {
      if (isPhone) setPhoneView("inspector");
      else setShowInspector((o) => !o);
    },
    refresh: (rootId, path) => {
      void queryClient.invalidateQueries({
        queryKey: ["listDir", rootId, path],
      });
      void queryClient.invalidateQueries({ queryKey: ["tree", rootId] });
      void queryClient.invalidateQueries({
        queryKey: ["prefetch", rootId, path],
      });
      void queryClient.invalidateQueries({
        queryKey: ["treeVersion", rootId],
      });
    },
  };

  const onUploadFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const { rootId, folder } = uploadTarget.current;
    runOp(async () => {
      const payload = await Promise.all(
        Array.from(files).map(async (file) => {
          const { dataBase64 } = await fileToBase64(file);
          return { name: file.name, dataBase64 };
        }),
      );
      const result = await api.uploadFiles({
        rootId,
        folderPath: folder,
        files: payload,
      });
      return `Uploaded ${result.paths.length} file${result.paths.length === 1 ? "" : "s"}.`;
    });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === "k") {
        e.preventDefault();
        const scopePath = activeFolderTab
          ? activeFolderTab.path
          : activeFileTab
            ? parentPath(activeFileTab.path)
            : "";
        openSearch(currentRootId, scopePath);
      } else if (mod && key === "s") {
        e.preventDefault();
        if (
          activeFileTab &&
          activeFileTab.content !== activeFileTab.savedContent
        )
          void saveTab(activeFileTab);
      } else if (mod && key === "w") {
        e.preventDefault();
        if (activeTab) closeTabById(activeTab);
      } else if (mod && key === "t") {
        e.preventDefault();
        openNewFolderTab(currentRootId, activeFolderTab?.path ?? "");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    activeTab,
    activeFileTab,
    activeFolderTab,
    currentRootId,
    saveTab,
    closeTabById,
    openSearch,
    openNewFolderTab,
  ]);

  if (health.isPending) {
    return (
      <div
        className="flex h-dvh flex-col gap-2 bg-background p-4"
        role="status"
        aria-label="Loading files"
      >
        <Skeleton className="h-11 w-full rounded-none" />
        <Skeleton className="h-11 w-2/3 rounded-none" />
        <Skeleton className="min-h-0 flex-1 rounded-none" />
      </div>
    );
  }
  if (health.data?.backendDown) {
    return (
      <div className="flex h-dvh flex-col bg-background text-foreground">
        <ErrorState
          title="File backend is down"
          body="The local service that reads your files is not answering. It restarts itself within a few minutes."
          actionLabel="Try again"
          onAction={() => void health.refetch()}
        />
      </div>
    );
  }

  // Inspector subject: active file, else the selected/opened entry in the
  // active folder, else the folder itself.
  const inspected: { rootId: string; path: string } | null = activeFileTab
    ? { rootId: activeFileTab.rootId, path: activeFileTab.path }
    : activeFolderTab &&
        inspectorTarget &&
        inspectorTarget.rootId === activeFolderTab.rootId &&
        (inspectorTarget.path === activeFolderTab.path ||
          parentPath(inspectorTarget.path) === activeFolderTab.path)
      ? inspectorTarget
      : activeFolderTab
        ? { rootId: activeFolderTab.rootId, path: activeFolderTab.path }
        : inspectorTarget;
  const inspectedHint =
    inspected && inspectorTarget?.path === inspected.path
      ? inspectorHint
      : null;

  const inspectorPanel = inspected ? (
    <Inspector
      rootId={inspected.rootId}
      path={inspected.path}
      entryHint={inspectedHint}
      isPinned={ops.isPinned}
      onTogglePin={ops.togglePin}
    />
  ) : null;

  const sidebarPlaces = (
    <SidebarPlaces
      roots={roots}
      activeRootId={currentRootId}
      pins={pins}
      recents={recents}
      onOpenRoot={(id) => navigateFolder(id, "")}
      onOpenPin={(pin) => navigateFolder(pin.rootId, pin.path)}
      onOpenRecent={(recent) => {
        if (recent.type === "file") void openFile(recent.rootId, recent.path);
        else navigateFolder(recent.rootId, recent.path);
      }}
      onUnpin={(pin) => ops.togglePin(pin.rootId, pin.path, pin.name)}
      onDropTo={(srcRoot, srcPath, rootId, folderPath) =>
        ops.moveTo(srcRoot, srcPath, rootId, folderPath)
      }
    />
  );

  // Demo chrome lives only here, at the foot of the Places sidebar: the
  // Space has no top bar to hang a Demo badge on.
  const demoChrome = (
    <div className="flex shrink-0 flex-col gap-2 border-t border-border px-3 py-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="secondary">Demo</Badge>
        <a
          href="https://yuzu-muse.github.io/"
          title="Home"
          aria-label="Home"
          className={`${buttonVariants({ variant: "ghost", size: "sm" })} h-11 rounded-none px-3`}
        >
          <HomeIcon data-icon="inline-start" aria-hidden />
          Home
        </a>
        <a
          href="https://github.com/yuzu-muse/file-explorer-demo"
          title="GitHub"
          aria-label="GitHub"
          className={`${buttonVariants({ variant: "ghost", size: "sm" })} h-11 rounded-none px-3`}
        >
          <GitBranchIcon data-icon="inline-start" aria-hidden />
          GitHub
        </a>
      </div>
      <p className="text-caption leading-relaxed text-muted-foreground">
        Static demo with fictional files. Changes stay in memory for this
        page load.
      </p>
    </div>
  );

  const tabBar = (
    <TabBar
      tabs={tabs}
      activeId={activeTab?.id ?? null}
      rootLabel={rootLabel}
      onActivate={(tab) => {
        setActiveId(tab.id);
        setSearchOpen(false);
        if (isPhone) setPhoneView("main");
        if (isFolderTab(tab)) {
          setInspectorTarget({ rootId: tab.rootId, path: tab.path });
          setInspectorHint(null);
        }
      }}
      onClose={closeTabById}
      onNewTab={() =>
        openNewFolderTab(currentRootId, activeFolderTab?.path ?? "")
      }
      onShowPlaces={isPhone ? () => setPhoneView("places") : null}
      onDropOnFolderTab={(tab, sourceRootId, sourcePath) => {
        if (isFolderTab(tab))
          ops.moveTo(sourceRootId, sourcePath, tab.rootId, tab.path);
        else setNotice("Drop onto a folder tab to move a file into it.");
      }}
    />
  );

  const activeContent = activeFileTab ? (
    <ViewerPanel
      fileTabs={tabs.filter(isFileTab)}
      activeTab={activeFileTab}
      patchTab={patchTab}
      onSave={(tab) => void saveTab(tab)}
      onForceSave={(tab) => void saveTab(tab, true)}
      onReload={(tab) => void reloadTab(tab)}
      onNotice={setNotice}
      onNavigateSibling={navigateSibling}
      showInspector={showInspector}
      onToggleInspector={ops.toggleInspector}
    />
  ) : activeFolderTab ? (
    <FolderPane
      key={activeFolderTab.id}
      tab={activeFolderTab}
      rootLabel={rootLabel(activeFolderTab.rootId)}
      homeLabel={rootLabel("home")}
      options={options}
      onOptionsChange={setOptions}
      clipboard={clipboard}
      ops={ops}
      onPatchTab={(id, patch) => patchTab(id, patch as Partial<BrowserTab>)}
      tree={treeQuery.data?.tree}
      isPhone={isPhone}
      showInspector={showInspector}
    />
  ) : (
    <Empty className="m-4 flex-1 border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FolderSearchIcon />
        </EmptyMedia>
        <EmptyTitle>No folder open</EmptyTitle>
        <EmptyDescription>Open a place from the sidebar.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );

  const searchView = (
    <SearchView
      rootId={searchScope.rootId}
      initialScopePath={searchScope.path}
      onBack={() => {
        setSearchOpen(false);
        if (isPhone) setPhoneView("main");
      }}
      onOpen={(path, line) => void openFile(searchScope.rootId, path, line)}
    />
  );

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background font-mono text-foreground">
      <input
        ref={uploadRef}
        type="file"
        multiple
        className="hidden"
        aria-label="Upload files"
        onChange={(e) => {
          void onUploadFiles(e.target.files);
          e.target.value = "";
        }}
      />
      {isPhone ? (
        phoneView === "places" ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <PanelHeader title="Places" onBack={() => setPhoneView("main")} />
            {sidebarPlaces}
            {demoChrome}
          </div>
        ) : phoneView === "inspector" ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <PanelHeader title="Get Info" onBack={() => setPhoneView("main")} />
            {inspectorPanel}
          </div>
        ) : phoneView === "options" ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <PanelHeader title="Options" onBack={() => setPhoneView("main")} />
            <div className="min-h-0 flex-1 overflow-y-auto pb-safe">
              <OptionsControls options={options} onChange={setOptions} />
            </div>
          </div>
        ) : phoneView === "search" ? (
          searchView
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            {tabBar}
            {activeContent}
          </div>
        )
      ) : (
        <div className="flex min-h-0 flex-1">
          <aside className="flex w-[280px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
            <div className="flex min-h-0 flex-1 flex-col pt-safe">
              {sidebarPlaces}
            </div>
            {demoChrome}
          </aside>
          <main className="flex min-w-0 flex-1 flex-col">
            {tabBar}
            {searchOpen ? (
              searchView
            ) : (
              <div className="flex min-h-0 flex-1">
                <div className="flex min-w-0 flex-1 flex-col">
                  {activeContent}
                </div>
                {showInspector && inspectorPanel ? (
                  <aside
                    className="flex w-80 shrink-0 flex-col border-l border-border bg-card"
                    aria-label="Inspector"
                  >
                    <div className="flex min-h-11 shrink-0 items-center gap-2 border-b border-border px-3">
                      <InfoIcon className="size-4" aria-hidden />
                      <span className="flex-1 text-small font-semibold">
                        Info
                      </span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="size-11"
                        aria-label="Close inspector"
                        title="Close inspector"
                        onClick={() => setShowInspector(false)}
                      >
                        <XIcon aria-hidden />
                      </Button>
                    </div>
                    {inspectorPanel}
                  </aside>
                ) : null}
              </div>
            )}
          </main>
        </div>
      )}
      {notice ? (
        <div
          className="flex shrink-0 items-center gap-2 border-t border-border bg-card px-3 py-2 pb-safe"
          role="status"
        >
          <p className="min-w-0 flex-1 truncate text-small">{notice}</p>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11 shrink-0"
            aria-label="Dismiss message"
            title="Dismiss message"
            onClick={() => setNotice("")}
          >
            <XIcon aria-hidden />
          </Button>
        </div>
      ) : null}
      {confirm ? (
        <ConfirmDialog
          title={confirm.title}
          body={confirm.body}
          actions={confirm.actions}
          onClose={() => setConfirm(null)}
        />
      ) : null}
      {prompt ? (
        <PromptDialog
          title={prompt.title}
          initial={prompt.initial}
          submitLabel={prompt.submitLabel}
          onClose={() => setPrompt(null)}
          onSubmit={async (value) => {
            await prompt.run(value);
            setPrompt(null);
          }}
        />
      ) : null}
    </div>
  );
}

function TabBar({
  tabs,
  activeId,
  rootLabel,
  onActivate,
  onClose,
  onNewTab,
  onShowPlaces,
  onDropOnFolderTab,
}: {
  tabs: BrowserTab[];
  activeId: string | null;
  rootLabel: (id: string) => string;
  onActivate: (tab: BrowserTab) => void;
  onClose: (tab: BrowserTab) => void;
  onNewTab: () => void;
  onShowPlaces: (() => void) | null;
  onDropOnFolderTab: (
    tab: BrowserTab,
    sourceRootId: string,
    sourcePath: string,
  ) => void;
}) {
  const labelFor = (tab: BrowserTab) =>
    isFileTab(tab)
      ? tab.name
      : tab.path
        ? baseName(tab.path)
        : rootLabel(tab.rootId);
  return (
    <div
      className="flex h-11 shrink-0 items-stretch gap-px overflow-x-auto border-b border-border bg-background px-4"
      role="tablist"
      aria-label="Open folders and files"
      style={{ paddingTop: "var(--twsa-safe-area-inset-top, 0px)" }}
    >
      {onShowPlaces ? (
        <Button
          variant="ghost"
          className="min-h-11 shrink-0 px-2 text-small"
          aria-label="Open Places"
          onClick={onShowPlaces}
        >
          <PanelLeftIcon data-icon="inline-start" aria-hidden /> Places
        </Button>
      ) : null}
      {tabs.map((tab) => {
        const isActive = tab.id === activeId;
        const dirty = isFileTab(tab) && tab.content !== tab.savedContent;
        const label = labelFor(tab);
        const Icon = isFileTab(tab)
          ? iconForKind(tab.kind, "file")
          : iconForKind(null, "folder");
        const fullPath = displayPath(tab.rootId, tab.path);
        return (
          <div
            key={tab.id}
            className={`flex shrink-0 items-center ${isActive ? "bg-card text-card-foreground" : "text-muted-foreground hover:bg-accent/60"}`}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes(DROP_TYPE)) e.preventDefault();
            }}
            onDrop={(e) => {
              const raw = e.dataTransfer.getData(DROP_TYPE);
              const sep = raw.indexOf("\t");
              if (sep < 0) return;
              e.preventDefault();
              onDropOnFolderTab(tab, raw.slice(0, sep), raw.slice(sep + 1));
            }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={isActive}
              title={fullPath}
              className="flex min-h-11 items-center gap-2 px-3 text-small"
              onClick={() => onActivate(tab)}
            >
              {dirty ? (
                <>
                  <span className="size-2 shrink-0 bg-primary" aria-hidden />
                  <span className="sr-only">Unsaved changes in</span>
                </>
              ) : (
                <Icon className="size-3.5 shrink-0" aria-hidden />
              )}
              <span className="max-w-40 truncate">{label}</span>
            </button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 shrink-0"
              aria-label={`Close ${label}`}
              title={`Close ${label}`}
              onClick={() => onClose(tab)}
            >
              <XIcon aria-hidden />
            </Button>
          </div>
        );
      })}
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-11 shrink-0"
        aria-label="New tab"
        title="New tab"
        onClick={onNewTab}
      >
        <PlusIcon aria-hidden />
      </Button>
    </div>
  );
}

function ViewerPanel({
  fileTabs,
  activeTab,
  patchTab,
  onSave,
  onForceSave,
  onReload,
  onNotice,
  onNavigateSibling,
  showInspector,
  onToggleInspector,
}: {
  fileTabs: FileTab[];
  activeTab: FileTab;
  patchTab: (id: string, patch: Partial<BrowserTab>) => void;
  onSave: (tab: FileTab) => void;
  onForceSave: (tab: FileTab) => void;
  onReload: (tab: FileTab) => void;
  onNotice: (message: string) => void;
  onNavigateSibling: (tab: FileTab, path: string) => void;
  showInspector: boolean;
  onToggleInspector: () => void;
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <TabToolbar
        tab={activeTab}
        patchTab={patchTab}
        onNotice={onNotice}
        onSave={() => onSave(activeTab)}
        showInspector={showInspector}
        onToggleInspector={onToggleInspector}
      />
      {activeTab.conflict ? (
        <Alert variant="destructive" className="m-3 shrink-0 rounded-none">
          <AlertTitle>Changed on disk since you opened it</AlertTitle>
          <AlertDescription className="flex flex-col gap-2">
            <span>Saving now would overwrite the newer disk copy.</span>
            <span className="flex gap-2">
              <Button
                variant="outline"
                className="min-h-11"
                onClick={() => onReload(activeTab)}
              >
                Reload from disk
              </Button>
              <Button
                variant="destructive"
                className="min-h-11"
                onClick={() => onForceSave(activeTab)}
              >
                Overwrite anyway
              </Button>
            </span>
          </AlertDescription>
        </Alert>
      ) : null}
      {activeTab.truncated ? (
        <p
          className="shrink-0 border-b border-border bg-muted px-3 py-2 text-caption text-muted-foreground"
          role="status"
        >
          Preview truncated at 5 MB of {formatSize(activeTab.size)}. Download
          for the whole file.
        </p>
      ) : null}
      <div className="relative min-h-0 flex-1">
        {fileTabs.map((tab) => (
          <div
            key={tab.id}
            className="absolute inset-0"
            style={{ display: tab.id === activeTab.id ? "block" : "none" }}
            aria-hidden={tab.id !== activeTab.id}
          >
            <TabContent
              tab={tab}
              isActive={tab.id === activeTab.id}
              patchTab={patchTab}
              onSave={() => onSave(tab)}
              onNavigateSibling={onNavigateSibling}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

function TabToolbar({
  tab,
  patchTab,
  onNotice,
  onSave,
  showInspector,
  onToggleInspector,
}: {
  tab: FileTab;
  patchTab: (id: string, patch: Partial<BrowserTab>) => void;
  onNotice: (message: string) => void;
  onSave: () => void;
  showInspector: boolean;
  onToggleInspector: () => void;
}) {
  const dirty = tab.content !== tab.savedContent;
  const canEdit =
    TEXT_KINDS.has(tab.kind) && tab.content !== null && tab.editable;
  const download = async () => {
    try {
      const raw = await api.getRaw({ rootId: tab.rootId, path: tab.path });
      const url = raw.url ?? raw.dataUrl;
      if (!url) return;
      const a = document.createElement("a");
      a.href = url;
      a.download = tab.name;
      a.click();
    } catch (error) {
      onNotice(errorText(error));
    }
  };
  return (
    <div className="flex min-h-14 shrink-0 items-center gap-2 border-b border-border px-2">
      <Badge variant="secondary" className="shrink-0 rounded-none">
        {kindLabel({ name: tab.name, type: "file", kind: tab.kind })}
      </Badge>
      <span className="ml-auto flex min-w-0 items-center gap-2 overflow-x-auto">
        <span className="hidden truncate text-sm font-normal text-muted-foreground sm:inline">
          {formatSize(tab.size)} · {formatModified(tab.modifiedAt)}
          {tab.content !== null && !tab.editable ? " · read-only" : ""}
        </span>
        {canEdit && tab.mode === "preview" ? (
          <Button
            variant="outline"
            className="min-h-11 px-3 text-small"
            onClick={() =>
              patchTab(tab.id, { mode: "edit" } as Partial<BrowserTab>)
            }
          >
            <PencilIcon data-icon="inline-start" aria-hidden /> Edit
          </Button>
        ) : null}
        {tab.mode === "edit" && tab.content !== null ? (
          <>
            <Button
              variant="outline"
              className="min-h-11 px-3 text-small"
              onClick={() =>
                patchTab(tab.id, { mode: "preview" } as Partial<BrowserTab>)
              }
            >
              <EyeIcon data-icon="inline-start" aria-hidden /> Preview
            </Button>
            <Button
              className="min-h-11 px-3 text-small"
              disabled={!dirty}
              onClick={onSave}
            >
              <SaveIcon data-icon="inline-start" aria-hidden /> Save
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11"
              aria-label={
                tab.lineNumbers ? "Hide line numbers" : "Show line numbers"
              }
              title={
                tab.lineNumbers ? "Hide line numbers" : "Show line numbers"
              }
              aria-pressed={tab.lineNumbers}
              onClick={() =>
                patchTab(tab.id, {
                  lineNumbers: !tab.lineNumbers,
                } as Partial<BrowserTab>)
              }
            >
              <ListOrderedIcon aria-hidden />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11"
              aria-label="Copy file contents"
              title="Copy file contents"
              onClick={() => {
                void navigator.clipboard?.writeText(tab.content ?? "");
                onNotice("Contents copied.");
              }}
            >
              <ClipboardCopyIcon aria-hidden />
            </Button>
          </>
        ) : null}
        {tab.content !== null ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11"
            aria-label="Toggle line wrap"
            title="Toggle line wrap"
            aria-pressed={tab.wrap}
            onClick={() =>
              patchTab(tab.id, { wrap: !tab.wrap } as Partial<BrowserTab>)
            }
          >
            <WrapTextIcon aria-hidden />
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11"
          aria-label={`Download ${tab.name}`}
          title={`Download ${tab.name}`}
          onClick={() => void download()}
        >
          <DownloadIcon aria-hidden />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="size-11"
          aria-label="Copy path"
          title="Copy path"
          onClick={() => {
            void navigator.clipboard?.writeText(
              displayPath(tab.rootId, tab.path),
            );
            onNotice("Path copied.");
          }}
        >
          <CopyIcon aria-hidden />
        </Button>
        <Button
          type="button"
          variant={showInspector ? "secondary" : "ghost"}
          size="icon"
          className="size-11"
          aria-label="Toggle inspector"
          title="Toggle inspector"
          aria-pressed={showInspector}
          onClick={onToggleInspector}
        >
          <InfoIcon aria-hidden />
        </Button>
      </span>
    </div>
  );
}

function TabContent({
  tab,
  isActive,
  patchTab,
  onSave,
  onNavigateSibling,
}: {
  tab: FileTab;
  isActive: boolean;
  patchTab: (id: string, patch: Partial<BrowserTab>) => void;
  onSave: () => void;
  onNavigateSibling: (tab: FileTab, path: string) => void;
}) {
  // Hidden tabs stay unmounted: editor/viewer state lives in tab state,
  // so switching back remounts from it without paying highlight costs.
  if (!isActive) return null;
  if (tab.loading) return <ViewerLoading label={`Opening ${tab.name}`} />;
  if (tab.loadError) return <ViewerError message={tab.loadError} />;
  const cap = INLINE_CAPS[tab.kind];
  if (cap !== undefined && tab.size > cap) {
    return (
      <MetadataCard
        rootId={tab.rootId}
        path={tab.path}
        name={tab.name}
        kind={tab.kind}
        size={tab.size}
        modifiedAt={tab.modifiedAt}
        note={`Too large to preview inline (over ${formatSize(cap)}). Download it instead.`}
      />
    );
  }
  if (tab.kind === "image") {
    return isActive ? (
      <ImageViewer
        rootId={tab.rootId}
        path={tab.path}
        name={tab.name}
        size={tab.size}
        onNavigate={(path) => onNavigateSibling(tab, path)}
      />
    ) : null;
  }
  if (tab.kind === "sqlite") {
    return isActive ? (
      <SqliteViewer rootId={tab.rootId} path={tab.path} />
    ) : null;
  }
  if (tab.kind === "pdf" || tab.kind === "audio" || tab.kind === "video") {
    return isActive ? (
      <MediaViewer
        rootId={tab.rootId}
        path={tab.path}
        name={tab.name}
        kind={tab.kind}
      />
    ) : null;
  }
  if (tab.content === null) {
    return (
      <MetadataCard
        rootId={tab.rootId}
        path={tab.path}
        name={tab.name}
        kind={tab.kind}
        size={tab.size}
        modifiedAt={tab.modifiedAt}
      />
    );
  }
  if (tab.mode === "edit" && tab.editable) {
    return (
      <TextEditor
        key={`${tab.id}-${tab.wrap ? "wrap" : "nowrap"}-${tab.lineNumbers ? "ln" : "noln"}-${tab.syncEpoch ?? 0}`}
        initialContent={tab.content}
        language={tab.language}
        editable
        wrap={tab.wrap}
        lineNumbers={tab.lineNumbers}
        lineHint={tab.lineHint}
        onChange={(content) =>
          patchTab(tab.id, { content } as Partial<BrowserTab>)
        }
        onSaveShortcut={onSave}
      />
    );
  }
  if (tab.kind === "markdown") {
    return <MarkdownViewer content={tab.content} name={tab.name} />;
  }
  if (tab.kind === "json") {
    return (
      <JsonViewer
        content={tab.content}
        language={tab.language}
        name={tab.name}
        wrap={tab.wrap}
        showLineNumbers={tab.lineNumbers}
        onToggleLineNumbers={() =>
          patchTab(tab.id, {
            lineNumbers: !tab.lineNumbers,
          } as Partial<BrowserTab>)
        }
      />
    );
  }
  if (tab.kind === "csv")
    return <CsvViewer content={tab.content} name={tab.name} />;
  return (
    <CodePreview
      content={tab.content}
      language={tab.language}
      name={tab.name}
      wrap={tab.wrap}
      showLineNumbers={tab.lineNumbers}
      onToggleLineNumbers={() =>
        patchTab(tab.id, {
          lineNumbers: !tab.lineNumbers,
        } as Partial<BrowserTab>)
      }
    />
  );
}

function SearchView({
  rootId,
  initialScopePath,
  onBack,
  onOpen,
}: {
  rootId: string;
  initialScopePath: string;
  onBack: () => void;
  onOpen: (path: string, line?: number) => void;
}) {
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [mode, setMode] = useState<"names" | "contents">("names");
  const [regex, setRegex] = useState(false);
  const [scope, setScope] = useState<"folder" | "root">(
    initialScopePath ? "folder" : "root",
  );
  const scopePath = scope === "folder" ? initialScopePath : "";
  const scopeLabel = scope === "folder" ? initialScopePath : `${rootId} root`;
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(query.trim()), 200);
    return () => clearTimeout(timer);
  }, [query]);

  const names = useQuery({
    queryKey: ["searchNames", rootId, scopePath],
    queryFn: () => api.searchNames({ rootId, path: scopePath }),
    enabled: mode === "names" && debounced.length >= 2,
    staleTime: 60_000,
    retry: false,
  });
  const contents = useQuery({
    queryKey: ["searchContent", rootId, scopePath, debounced, regex],
    queryFn: () =>
      api.searchContent({ rootId, path: scopePath, q: debounced, regex }),
    enabled: mode === "contents" && debounced.length >= 2,
    retry: false,
  });

  const nameResults = useMemo(() => {
    if (debounced.length < 2) return [];
    return (names.data?.results ?? [])
      .map((r) => ({ ...r, score: fuzzyScore(debounced, r.path) }))
      .filter((r): r is typeof r & { score: number } => r.score !== null)
      .sort((a, b) => b.score - a.score)
      .slice(0, 100);
  }, [names.data, debounced]);

  const contentGroups = useMemo(() => {
    const groups = new Map<string, { line: number; text: string }[]>();
    for (const result of contents.data?.results ?? []) {
      const list = groups.get(result.path) ?? [];
      list.push({ line: result.line, text: result.text });
      groups.set(result.path, list);
    }
    return [...groups.entries()];
  }, [contents.data]);

  const loading = mode === "names" ? names.isFetching : contents.isFetching;
  const error = mode === "names" ? names.error : contents.error;
  const timedOut =
    mode === "names" ? names.data?.timedOut : contents.data?.timedOut;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      <PanelHeader title="Search" onBack={onBack} />
      <div className="mx-auto flex min-h-0 w-full max-w-3xl flex-1 flex-col gap-3 px-3 py-3">
        <InputGroup className="min-h-11 rounded-none">
          <InputGroupAddon>
            <SearchIcon aria-hidden />
          </InputGroupAddon>
          <InputGroupInput
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={
              mode === "names" ? "Search file names" : "Search file contents"
            }
            aria-label={
              mode === "names" ? "Search file names" : "Search file contents"
            }
            className="min-h-11 text-body"
          />
        </InputGroup>
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            value={[scope]}
            onValueChange={(values: string[]) => {
              const next = values[values.length - 1];
              if (next === "folder" || next === "root") setScope(next);
            }}
            aria-label="Search scope"
          >
            <ToggleGroupItem
              value="folder"
              className="min-h-11 px-4 text-small"
              disabled={!initialScopePath}
            >
              This folder
            </ToggleGroupItem>
            <ToggleGroupItem value="root" className="min-h-11 px-4 text-small">
              Whole root
            </ToggleGroupItem>
          </ToggleGroup>
          <ToggleGroup
            value={[mode]}
            onValueChange={(values: string[]) => {
              const next = values[values.length - 1];
              if (next === "names" || next === "contents") setMode(next);
            }}
            aria-label="Search mode"
          >
            <ToggleGroupItem value="names" className="min-h-11 px-4 text-small">
              Names
            </ToggleGroupItem>
            <ToggleGroupItem
              value="contents"
              className="min-h-11 px-4 text-small"
            >
              Contents
            </ToggleGroupItem>
          </ToggleGroup>
          {mode === "contents" ? (
            <label className="flex min-h-11 items-center gap-2 text-small text-muted-foreground">
              <Switch
                checked={regex}
                onCheckedChange={setRegex}
                aria-label="Regex search"
              />
              Regex
            </label>
          ) : null}
          {loading ? <Spinner aria-label="Searching" /> : null}
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto pb-safe">
          {debounced.length < 2 ? (
            <p className="px-1 py-4 text-small text-muted-foreground">
              Type at least two characters. Searching {scopeLabel}.
            </p>
          ) : error ? (
            <p className="px-1 py-4 text-small text-destructive" role="alert">
              {errorText(error)}
            </p>
          ) : mode === "names" ? (
            nameResults.length ? (
              <ItemGroup>
                {nameResults.map((result) => (
                  <Item
                    key={result.path}
                    className="min-h-11 rounded-none px-2 py-1"
                  >
                    <ItemMedia>
                      <SearchIcon
                        className="size-4 text-muted-foreground"
                        aria-hidden
                      />
                    </ItemMedia>
                    <ItemContent>
                      <ItemTitle className="truncate text-small">
                        <button
                          type="button"
                          className="min-h-11 max-w-full truncate text-left"
                          onClick={() => onOpen(result.path)}
                        >
                          {result.name}
                        </button>
                      </ItemTitle>
                      <ItemDescription className="truncate text-caption">
                        {result.path}
                      </ItemDescription>
                    </ItemContent>
                  </Item>
                ))}
              </ItemGroup>
            ) : loading ? null : (
              <SearchEmpty query={debounced} />
            )
          ) : contentGroups.length ? (
            <div className="flex flex-col gap-4">
              {contentGroups.map(([path, hits]) => (
                <section key={path}>
                  <h2 className="truncate px-1 text-small font-semibold">
                    {path}
                  </h2>
                  <ItemGroup>
                    {hits.map((hit) => (
                      <Item
                        key={`${path}:${hit.line}`}
                        className="min-h-11 rounded-none px-2 py-1"
                      >
                        <ItemContent>
                          <ItemTitle className="text-small">
                            <button
                              type="button"
                              className="flex min-h-11 w-full items-baseline gap-2 text-left"
                              onClick={() => onOpen(path, hit.line)}
                            >
                              <span className="shrink-0 text-caption text-muted-foreground">
                                {hit.line}
                              </span>
                              <span className="min-w-0 truncate font-normal">
                                {hit.text}
                              </span>
                            </button>
                          </ItemTitle>
                        </ItemContent>
                      </Item>
                    ))}
                  </ItemGroup>
                </section>
              ))}
            </div>
          ) : loading ? null : (
            <SearchEmpty query={debounced} />
          )}
          {timedOut ? (
            <p
              className="px-1 py-3 text-small text-muted-foreground"
              role="status"
            >
              Search timed out. Try a narrower query.
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function SearchEmpty({ query }: { query: string }) {
  return (
    <Empty className="border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <SearchXIcon />
        </EmptyMedia>
        <EmptyTitle>No matches</EmptyTitle>
        <EmptyDescription>Nothing matched “{query}”.</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function DialogShell({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="flex w-full max-w-md flex-col gap-3 border border-border bg-popover p-4 text-popover-foreground">
        <h2 className="text-title font-semibold">{title}</h2>
        {children}
      </div>
    </div>
  );
}

function ConfirmDialog({
  title,
  body,
  actions,
  onClose,
}: {
  title: string;
  body: string;
  actions: { label: string; destructive?: boolean; run: () => void }[];
  onClose: () => void;
}) {
  return (
    <DialogShell title={title}>
      <p className="text-body text-muted-foreground">{body}</p>
      <div className="flex flex-col gap-2">
        {actions.map((action) => (
          <Button
            key={action.label}
            variant={action.destructive ? "destructive" : "outline"}
            className="min-h-11 justify-start"
            onClick={() => {
              onClose();
              action.run();
            }}
          >
            {action.label}
          </Button>
        ))}
      </div>
    </DialogShell>
  );
}

function PromptDialog({
  title,
  initial,
  submitLabel,
  onClose,
  onSubmit,
}: {
  title: string;
  initial: string;
  submitLabel: string;
  onClose: () => void;
  onSubmit: (value: string) => Promise<void>;
}) {
  const [value, setValue] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!value.trim()) {
      setError("Enter a name first.");
      return;
    }
    setBusy(true);
    try {
      await onSubmit(value.trim());
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  };
  return (
    <DialogShell title={title}>
      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Input
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          aria-label={title}
          maxLength={255}
          className="min-h-11 rounded-none text-body"
        />
        {error ? (
          <p role="alert" className="text-small text-destructive">
            {error}
          </p>
        ) : null}
        <div className="flex gap-2">
          <Button type="submit" className="min-h-11 flex-1" disabled={busy}>
            {busy ? <Spinner data-icon="inline-start" /> : null}
            {submitLabel}
          </Button>
          <Button
            type="button"
            variant="outline"
            className="min-h-11 flex-1"
            onClick={onClose}
          >
            Cancel
          </Button>
        </div>
      </form>
    </DialogShell>
  );
}
