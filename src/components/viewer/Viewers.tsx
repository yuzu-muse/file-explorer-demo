import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { cn } from "cn";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CopyIcon,
  DatabaseIcon,
  DownloadIcon,
  EllipsisIcon,
  FileIcon,
  FocusIcon,
  GaugeIcon,
  LayoutGridIcon,
  ListOrderedIcon,
  ListTreeIcon,
  MinusIcon,
  PlusIcon,
  RepeatIcon,
  RotateCcwIcon,
  RotateCwIcon,
  RouteIcon,
  SearchIcon,
  XIcon,
} from "lucide-react";
import { api } from "../../api";
import { useHighlightedCode } from "../../hooks/use-highlighted-code";
import {
  formatModified,
  formatSize,
  iconForKind,
  parentPath,
} from "../../lib/file-kind";
import { Markdown } from "../../lib/markdown";
import { Button } from "../ui/button";
import {
  CodeBlock,
  CodeBlockActions,
  CodeBlockContent,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockLine,
  CodeBlockTitle,
} from "../ui/code-block";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../ui/empty";
import { Input } from "../ui/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "../ui/input-group";
import { Skeleton } from "../ui/skeleton";
import { Spinner } from "../ui/spinner";

/** Icon-only ghost toolbar button at touch size, verb label in aria and title. */
function ToolbarButton({
  label,
  onClick,
  pressed,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="size-11 shrink-0"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

export function CodePreview({
  content,
  language,
  name,
  wrap = false,
  showLineNumbers = true,
  onToggleLineNumbers,
}: {
  content: string;
  language: string;
  name: string;
  wrap?: boolean;
  showLineNumbers?: boolean;
  onToggleLineNumbers?: () => void;
}) {
  const lines = useHighlightedCode(content, language);
  return (
    <CodeBlock className="flex h-full min-h-0 flex-col rounded-none border-0">
      <CodeBlockHeader>
        <CodeBlockTitle className="font-mono text-caption">
          {language || name}
        </CodeBlockTitle>
        <CodeBlockActions>
          {onToggleLineNumbers ? (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="size-11 shrink-0"
              aria-label={
                showLineNumbers ? "Hide line numbers" : "Show line numbers"
              }
              title={
                showLineNumbers ? "Hide line numbers" : "Show line numbers"
              }
              aria-pressed={showLineNumbers}
              onClick={onToggleLineNumbers}
            >
              <ListOrderedIcon aria-hidden />
            </Button>
          ) : null}
          <CodeBlockCopyButton
            value={content}
            aria-label="Copy file contents"
            title="Copy file contents"
            className="size-11 shrink-0"
          />
        </CodeBlockActions>
      </CodeBlockHeader>
      <CodeBlockContent
        className="min-h-0 flex-1 text-small"
        wrap={wrap}
        lineNumbers={showLineNumbers}
      >
        {lines.map((line, i) => (
          <CodeBlockLine key={i}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  );
}

function parseCsv(content: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < content.length; i++) {
    const ch = content[i] ?? "";
    if (quoted) {
      if (ch === '"') {
        if (content[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && content[i + 1] === "\n") i++;
      row.push(cell);
      cell = "";
      rows.push(row);
      row = [];
    } else cell += ch;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.length > 1 || (r[0] ?? "") !== "");
}

function compareCells(a: string, b: string): number {
  const na = Number(a);
  const nb = Number(b);
  if (
    a.trim() !== "" &&
    b.trim() !== "" &&
    !Number.isNaN(na) &&
    !Number.isNaN(nb)
  )
    return na - nb;
  return a.localeCompare(b, undefined, { numeric: true });
}

export function CsvViewer({
  content,
  name,
}: {
  content: string;
  name: string;
}) {
  const delimiter = name.toLowerCase().endsWith(".tsv") ? "\t" : ",";
  const rows = useMemo(
    () => parseCsv(content, delimiter),
    [content, delimiter],
  );
  const [filter, setFilter] = useState("");
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 }>({
    col: -1,
    dir: 1,
  });
  const header = rows[0] ?? [];
  const cols = Math.min(50, Math.max(...rows.map((r) => r.length), 0));
  const totalBody = Math.max(rows.length - 1, 0);
  const body = useMemo(() => {
    const q = filter.trim().toLowerCase();
    let out = rows.slice(1);
    if (q)
      out = out.filter((row) =>
        row.some((cell) => cell.toLowerCase().includes(q)),
      );
    if (sort.col >= 0) {
      const col = sort.col;
      out = [...out].sort(
        (a, b) => sort.dir * compareCells(a[col] ?? "", b[col] ?? ""),
      );
    }
    return out;
  }, [rows, filter, sort]);
  const shown = body.slice(0, 500);
  if (!rows.length) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileIcon />
          </EmptyMedia>
          <EmptyTitle>Empty table</EmptyTitle>
          <EmptyDescription>This file has no rows.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  const toggleSort = (col: number) =>
    setSort((prev) =>
      prev.col !== col
        ? { col, dir: 1 }
        : prev.dir === 1
          ? { col, dir: -1 }
          : { col: -1, dir: 1 },
    );
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-2 py-1">
        <InputGroup className="min-h-11 min-w-0 flex-1 rounded-none">
          <InputGroupAddon>
            <SearchIcon aria-hidden />
          </InputGroupAddon>
          <InputGroupInput
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter rows"
            aria-label="Filter rows"
            className="min-h-11 text-body"
          />
          {filter ? (
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                className="size-11"
                aria-label="Clear filter"
                title="Clear filter"
                onClick={() => setFilter("")}
              >
                <XIcon aria-hidden />
              </InputGroupButton>
            </InputGroupAddon>
          ) : null}
        </InputGroup>
        <p className="shrink-0 text-caption text-muted-foreground">
          Showing {shown.length.toLocaleString()} of{" "}
          {body.length.toLocaleString()} rows
          {cols < Math.max(...rows.map((r) => r.length), 0)
            ? `, first ${cols} columns`
            : ""}
          {body.length < totalBody
            ? ` (${totalBody.toLocaleString()} total)`
            : ""}
        </p>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full border-collapse text-small">
          <thead>
            <tr>
              {header.slice(0, cols).map((cell, i) => {
                const active = sort.col === i;
                return (
                  <th
                    key={i}
                    scope="col"
                    aria-sort={
                      !active
                        ? "none"
                        : sort.dir === 1
                          ? "ascending"
                          : "descending"
                    }
                    className="sticky top-0 z-10 border border-border bg-muted p-0"
                  >
                    <button
                      type="button"
                      className="flex min-h-11 w-full items-center gap-1 px-3 text-left font-semibold whitespace-nowrap"
                      aria-label={`Sort by ${cell || `column ${i + 1}`}`}
                      title={`Sort by ${cell || `column ${i + 1}`}`}
                      onClick={() => toggleSort(i)}
                    >
                      <span className="truncate">{cell}</span>
                      {active ? (
                        sort.dir === 1 ? (
                          <ArrowUpIcon data-icon="inline-end" aria-hidden />
                        ) : (
                          <ArrowDownIcon data-icon="inline-end" aria-hidden />
                        )
                      ) : null}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {shown.length ? (
              shown.map((row, ri) => (
                <tr key={ri} className="odd:bg-card">
                  {Array.from({ length: cols }, (_, ci) => (
                    <td
                      key={ci}
                      className="border border-border px-3 py-1.5 whitespace-nowrap"
                    >
                      {row[ci] ?? ""}
                    </td>
                  ))}
                </tr>
              ))
            ) : (
              <tr>
                <td
                  colSpan={Math.max(cols, 1)}
                  className="border border-border px-3 py-6 text-center text-muted-foreground"
                >
                  No rows match the filter.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const SQLITE_PAGE_SIZE = 100;

function SqliteCellView({
  cell,
}: {
  cell: {
    type: string;
    value: string | number | null;
    truncated: boolean;
    size: number | null;
    hexPreview: string | null;
  };
}) {
  if (cell.type === "null")
    return <span className="text-muted-foreground italic">NULL</span>;
  if (cell.type === "blob")
    return (
      <span
        className="font-mono text-muted-foreground"
        title={
          cell.hexPreview
            ? `Blob, ${formatSize(cell.size)}, starts ${cell.hexPreview}`
            : undefined
        }
      >
        {`BLOB · ${formatSize(cell.size)}${cell.hexPreview ? ` · ${cell.hexPreview}` : ""}${cell.truncated ? "\u2026" : ""}`}
      </span>
    );
  if (cell.type === "text")
    return (
      <span
        title={
          cell.truncated && typeof cell.value === "string"
            ? cell.value
            : undefined
        }
      >
        {String(cell.value ?? "")}
        {cell.truncated ? "\u2026" : ""}
      </span>
    );
  return <span className="tabular-nums">{String(cell.value ?? "")}</span>;
}

export function SqliteViewer({
  rootId,
  path,
}: {
  rootId: string;
  path: string;
}) {
  const overview = useQuery({
    queryKey: ["sqliteOverview", rootId, path],
    queryFn: () => api.getSqliteOverview({ rootId, path }),
    staleTime: 60_000,
    retry: false,
  });
  const [selectedTable, setSelectedTable] = useState<string | null>(null);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [sort, setSort] = useState<{
    column: string;
    dir: "asc" | "desc";
  } | null>(null);
  const [showSchema, setShowSchema] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setOffset(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);
  const tables = overview.data?.tables ?? [];
  const table =
    tables.find((t) => t.name === selectedTable) ?? tables[0] ?? null;
  const rowsQuery = useQuery({
    queryKey: [
      "sqliteRows",
      rootId,
      path,
      table?.name ?? "",
      offset,
      debouncedSearch,
      sort?.column ?? "",
      sort?.dir ?? "",
    ],
    queryFn: () =>
      api.getSqliteRows({
        rootId,
        path,
        table: table ? table.name : "",
        limit: SQLITE_PAGE_SIZE,
        offset,
        search: debouncedSearch,
        sortColumn: sort ? sort.column : null,
        sortDir: sort ? sort.dir : "asc",
      }),
    enabled: !!table,
    retry: false,
    placeholderData: keepPreviousData,
  });
  if (overview.isPending)
    return <ViewerLoading label="Loading database tables" />;
  if (overview.error)
    return <ViewerError message={errorText(overview.error)} />;
  if (!tables.length || !table) {
    return (
      <Empty className="m-4 border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <DatabaseIcon />
          </EmptyMedia>
          <EmptyTitle>No tables or views</EmptyTitle>
          <EmptyDescription>
            This database has no tables or views.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  const data =
    rowsQuery.data && rowsQuery.data.table === table.name
      ? rowsQuery.data
      : undefined;
  const columns = data?.columns ?? table.columns;
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / SQLITE_PAGE_SIZE));
  const page = Math.min(totalPages, Math.floor(offset / SQLITE_PAGE_SIZE) + 1);
  const selectTable = (name: string) => {
    setSelectedTable(name);
    setOffset(0);
    setSort(null);
    setShowSchema(false);
  };
  const toggleSort = (column: string) => {
    setSort((prev) =>
      !prev || prev.column !== column
        ? { column, dir: "asc" as const }
        : prev.dir === "asc"
          ? { column, dir: "desc" as const }
          : null,
    );
    setOffset(0);
  };
  return (
    <div className="flex h-full min-h-0 flex-col md:flex-row">
      <nav
        aria-label="Database tables"
        className="flex shrink-0 gap-2 overflow-x-auto border-b border-border px-2 py-2 md:w-64 md:flex-col md:overflow-x-hidden md:overflow-y-auto md:border-r md:border-b-0"
      >
        {tables.map((t) => {
          const active = t.name === table.name;
          return (
            <button
              key={t.name}
              type="button"
              className={cn(
                "flex min-h-11 shrink-0 items-center gap-2 px-3 text-left text-small whitespace-nowrap md:w-full",
                active
                  ? "bg-accent/60 font-semibold text-accent-foreground"
                  : "hover:bg-accent/25",
              )}
              aria-label={`Show table ${t.name}`}
              title={`Show table ${t.name}`}
              aria-current={active ? "true" : undefined}
              onClick={() => selectTable(t.name)}
            >
              <span className="min-w-0 flex-1 truncate">{t.name}</span>
              {t.type === "view" ? (
                <span className="text-caption text-muted-foreground">view</span>
              ) : null}
              <span className="text-caption text-muted-foreground tabular-nums">
                {t.rowCount === null ? "" : t.rowCount.toLocaleString()}
              </span>
            </button>
          );
        })}
      </nav>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="flex min-h-11 shrink-0 items-center gap-2 border-b border-border px-2 py-1">
          <p className="min-w-0 flex-1 truncate text-small">
            <span className="font-semibold">{table.name}</span>{" "}
            <span className="text-muted-foreground">
              {table.type} ·{" "}
              {table.rowCount === null
                ? "row count unavailable"
                : `${table.rowCount.toLocaleString()} rows`}
            </span>
          </p>
          <ToolbarButton
            label={showSchema ? "Hide table schema" : "Show table schema"}
            pressed={showSchema}
            onClick={() => setShowSchema((v) => !v)}
          >
            <ListTreeIcon aria-hidden />
          </ToolbarButton>
        </div>
        {showSchema ? (
          <div className="max-h-56 shrink-0 overflow-auto border-b border-border">
            <table className="w-full border-collapse text-small">
              <caption className="sr-only">Schema for {table.name}</caption>
              <thead>
                <tr>
                  {["Name", "Type", "Key", "Not null", "Default"].map((h) => (
                    <th
                      key={h}
                      scope="col"
                      className="sticky top-0 z-10 border border-border bg-muted px-3 py-2 text-left font-semibold whitespace-nowrap"
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.columns.map((c) => (
                  <tr key={c.name} className="odd:bg-card">
                    <td className="border border-border px-3 py-1.5 whitespace-nowrap">
                      {c.name}
                    </td>
                    <td className="border border-border px-3 py-1.5 whitespace-nowrap text-muted-foreground">
                      {c.type || "\u2014"}
                    </td>
                    <td className="border border-border px-3 py-1.5 whitespace-nowrap">
                      {c.pk ? `PK${c.pk > 1 ? ` ${c.pk}` : ""}` : "\u2014"}
                    </td>
                    <td className="border border-border px-3 py-1.5 whitespace-nowrap">
                      {c.notNull ? "Yes" : "\u2014"}
                    </td>
                    <td
                      className="max-w-64 truncate border border-border px-3 py-1.5"
                      title={c.defaultValue ?? undefined}
                    >
                      {c.defaultValue ?? "\u2014"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border px-2 py-1">
          <InputGroup className="min-h-11 min-w-40 flex-1 rounded-none">
            <InputGroupAddon>
              <SearchIcon aria-hidden />
            </InputGroupAddon>
            <InputGroupInput
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search rows"
              aria-label="Search rows"
              className="min-h-11 text-body"
            />
            {searchInput ? (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  className="size-11"
                  aria-label="Clear search"
                  title="Clear search"
                  onClick={() => setSearchInput("")}
                >
                  <XIcon aria-hidden />
                </InputGroupButton>
              </InputGroupAddon>
            ) : null}
          </InputGroup>
          <p className="shrink-0 text-caption text-muted-foreground tabular-nums">
            {data
              ? total === 0
                ? "No rows"
                : `Showing ${offset + 1}-${Math.min(offset + data.rows.length, total)} of ${total.toLocaleString()} rows`
              : ""}
          </p>
        </div>
        <div className="min-h-0 flex-1 overflow-auto">
          {rowsQuery.error && !data ? (
            <p
              role="alert"
              className="px-3 py-6 text-center text-small text-destructive"
            >
              {errorText(rowsQuery.error)}
            </p>
          ) : rowsQuery.isPending && !data ? (
            <ViewerLoading label={`Loading rows in ${table.name}`} />
          ) : (
            <table className="w-full border-collapse text-small">
              <thead>
                <tr>
                  {columns.map((c) => {
                    const active = sort?.column === c.name;
                    return (
                      <th
                        key={c.name}
                        scope="col"
                        aria-sort={
                          !active
                            ? "none"
                            : sort.dir === "asc"
                              ? "ascending"
                              : "descending"
                        }
                        className="sticky top-0 z-10 border border-border bg-muted p-0"
                      >
                        <button
                          type="button"
                          className="flex min-h-11 w-full items-center gap-1 px-3 text-left font-semibold whitespace-nowrap"
                          aria-label={`Sort by ${c.name}`}
                          title={`Sort by ${c.name}`}
                          onClick={() => toggleSort(c.name)}
                        >
                          <span className="truncate">{c.name}</span>
                          {active ? (
                            sort.dir === "asc" ? (
                              <ArrowUpIcon data-icon="inline-end" aria-hidden />
                            ) : (
                              <ArrowDownIcon
                                data-icon="inline-end"
                                aria-hidden
                              />
                            )
                          ) : null}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {data && data.rows.length ? (
                  data.rows.map((row, ri) => (
                    <tr key={ri} className="odd:bg-card">
                      {row.map((cell, ci) => (
                        <td
                          key={ci}
                          className="max-w-80 truncate border border-border px-3 py-1.5 whitespace-nowrap"
                        >
                          <SqliteCellView cell={cell} />
                        </td>
                      ))}
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={Math.max(columns.length, 1)}
                      className="border border-border px-3 py-6 text-center text-muted-foreground"
                    >
                      {debouncedSearch
                        ? "No rows match the search."
                        : "This table has no rows."}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2 border-t border-border px-2 py-1">
          <ToolbarButton
            label="Previous rows page"
            disabled={offset === 0}
            onClick={() => setOffset((o) => Math.max(0, o - SQLITE_PAGE_SIZE))}
          >
            <ChevronLeftIcon aria-hidden />
          </ToolbarButton>
          <p className="min-w-0 flex-1 text-center text-caption text-muted-foreground tabular-nums">
            Page {page} of {totalPages}
          </p>
          <ToolbarButton
            label="Next rows page"
            disabled={!data || offset + SQLITE_PAGE_SIZE >= total}
            onClick={() => setOffset((o) => o + SQLITE_PAGE_SIZE)}
          >
            <ChevronRightIcon aria-hidden />
          </ToolbarButton>
        </div>
      </div>
    </div>
  );
}

export function useRawFile(rootId: string, path: string, enabled: boolean) {
  return useQuery({
    queryKey: ["raw", rootId, path],
    queryFn: () => api.getRaw({ rootId, path }),
    enabled,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}

/** Rotate a vector by a multiple of 90 degrees, clockwise in screen coords. */
function rotateVec(x: number, y: number, deg: number): [number, number] {
  const d = ((deg % 360) + 360) % 360;
  switch (d) {
    case 90:
      return [-y, x];
    case 180:
      return [-x, -y];
    case 270:
      return [y, -x];
    default:
      return [x, y];
  }
}

const CHECKER_STYLE: React.CSSProperties = {
  backgroundColor: "var(--background)",
  backgroundImage:
    "repeating-conic-gradient(var(--muted) 0% 25%, var(--background) 0% 50%)",
  backgroundSize: "24px 24px",
};

export function ImageViewer({
  rootId,
  path,
  name,
  size,
  onNavigate,
}: {
  rootId: string;
  path: string;
  name: string;
  size: number;
  onNavigate?: (path: string) => void;
}) {
  const raw = useRawFile(rootId, path, true);
  const parent = parentPath(path);
  const siblings = useQuery({
    queryKey: ["listDir", rootId, parent],
    queryFn: () => api.listDir({ rootId, path: parent }),
    staleTime: 30_000,
    retry: false,
  });
  const images = useMemo(
    () =>
      (siblings.data?.entries ?? [])
        .filter((e) => e.type === "file" && e.kind === "image")
        .sort((a, b) => a.name.localeCompare(b.name)),
    [siblings.data],
  );
  const index = images.findIndex((e) => e.path === path);
  const src = raw.data?.dataUrl ?? raw.data?.url;
  if (raw.isPending) return <ViewerLoading label="Loading image" />;
  if (raw.error || !src) return <ViewerError message={errorText(raw.error)} />;
  const step = (delta: number) => {
    if (index < 0 || images.length < 2) return;
    const next = images[(index + delta + images.length) % images.length];
    if (next) onNavigate?.(next.path);
  };
  return (
    <ImageStage
      key={path}
      src={src}
      name={name}
      size={size}
      positionLabel={
        index >= 0 && images.length > 1
          ? `${index + 1} of ${images.length}`
          : null
      }
      onPrev={() => step(-1)}
      onNext={() => step(1)}
      canNavigate={index >= 0 && images.length > 1}
    />
  );
}

function ImageStage({
  src,
  name,
  size,
  positionLabel,
  onPrev,
  onNext,
  canNavigate,
}: {
  src: string;
  name: string;
  size: number;
  positionLabel: string | null;
  onPrev: () => void;
  onNext: () => void;
  canNavigate: boolean;
}) {
  const canvasRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [dims, setDims] = useState<{ w: number; h: number } | null>(null);
  // null zoom means fit to window; a number is scale relative to natural size.
  const [zoom, setZoom] = useState<number | null>(null);
  const [rotation, setRotation] = useState(0);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [checker, setChecker] = useState(false);
  const [dragging, setDragging] = useState(false);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchDistRef = useRef(0);

  const swapped = rotation % 180 !== 0;
  const fitScale =
    dims && box.w > 0
      ? Math.min(
          box.w / (swapped ? dims.h : dims.w),
          box.h / (swapped ? dims.w : dims.h),
        )
      : 1;
  const scale = zoom ?? fitScale;
  const pct = Math.round(scale * 100);

  const clampPan = useCallback(
    (p: { x: number; y: number }, s: number = scale, r: number = rotation) => {
      if (!dims || box.w === 0) return p;
      const sw = (r % 180 !== 0 ? dims.h : dims.w) * s;
      const sh = (r % 180 !== 0 ? dims.w : dims.h) * s;
      const maxX = Math.max(0, (sw - box.w) / 2) + 80;
      const maxY = Math.max(0, (sh - box.h) / 2) + 80;
      return {
        x: Math.min(maxX, Math.max(-maxX, p.x)),
        y: Math.min(maxY, Math.max(-maxY, p.y)),
      };
    },
    [dims, box, scale, rotation],
  );

  useEffect(() => {
    setPan((p) => {
      const c = clampPan(p);
      return c.x === p.x && c.y === p.y ? p : c;
    });
  }, [clampPan]);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() =>
      setBox({ w: el.clientWidth, h: el.clientHeight }),
    );
    ro.observe(el);
    setBox({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  /** Zoom keeping the image point under rel (offset from canvas center) fixed. */
  const zoomAt = useCallback(
    (rel: { x: number; y: number }, nextScale: number) => {
      const next = Math.min(8, Math.max(0.05, nextScale));
      if (next === scale) return;
      const unrotated: [number, number] = [
        (rel.x - pan.x) / scale,
        (rel.y - pan.y) / scale,
      ];
      const [ix, iy] = rotateVec(unrotated[0], unrotated[1], -rotation);
      const [sx, sy] = rotateVec(ix * next, iy * next, rotation);
      setZoom(next);
      setPan(clampPan({ x: rel.x - sx, y: rel.y - sy }, next, rotation));
    },
    [scale, pan, rotation, clampPan],
  );

  const zoomBy = useCallback(
    (factor: number) => zoomAt({ x: 0, y: 0 }, scale * factor),
    [scale, zoomAt],
  );

  const toggleFitActual = useCallback(() => {
    if (zoom === null) {
      setZoom(1);
      setPan((p) => clampPan(p, 1, rotation));
    } else {
      setZoom(null);
      setPan({ x: 0, y: 0 });
    }
  }, [zoom, clampPan, rotation]);

  const resetView = useCallback(() => {
    setZoom(null);
    setRotation(0);
    setPan({ x: 0, y: 0 });
  }, []);

  const rotateBy = useCallback((delta: number) => {
    setRotation((r) => (((r + delta) % 360) + 360) % 360);
    setPan({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      zoomAt(
        {
          x: e.clientX - rect.left - rect.width / 2,
          y: e.clientY - rect.top - rect.height / 2,
        },
        scale * (e.deltaY < 0 ? 1.12 : 1 / 1.12),
      );
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [scale, zoomAt]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        typeof target.closest === "function" &&
        target.closest("input, textarea, select, [contenteditable]")
      )
        return;
      switch (e.key) {
        case "+":
        case "=":
          zoomBy(1.25);
          break;
        case "-":
        case "_":
          zoomBy(1 / 1.25);
          break;
        case "0":
          setZoom(1);
          setPan((p) => clampPan(p, 1, rotation));
          break;
        case "r":
        case "R":
          resetView();
          break;
        case "ArrowLeft":
          if (canNavigate) {
            e.preventDefault();
            onPrev();
          }
          break;
        case "ArrowRight":
          if (canNavigate) {
            e.preventDefault();
            onNext();
          }
          break;
        case "ArrowUp":
          setPan((p) => clampPan({ x: p.x, y: p.y - 48 }));
          break;
        case "ArrowDown":
          setPan((p) => clampPan({ x: p.x, y: p.y + 48 }));
          break;
        default:
          return;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomBy, clampPan, rotation, resetView, canNavigate, onPrev, onNext]);

  const relCenter = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: clientX - rect.left - rect.width / 2,
      y: clientY - rect.top - rect.height / 2,
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    canvasRef.current?.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      pinchDistRef.current = a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    }
    if (pointersRef.current.size >= 1) setDragging(true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const pointers = pointersRef.current;
    if (!pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      if (a && b) {
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const last = pinchDistRef.current;
        if (last > 0 && dist > 0) {
          zoomAt(
            relCenter((a.x + b.x) / 2, (a.y + b.y) / 2),
            scale * (dist / last),
          );
        }
        pinchDistRef.current = dist;
      }
      return;
    }
    if (prev && pointers.size === 1) {
      const dx = e.clientX - prev.x;
      const dy = e.clientY - prev.y;
      if (dx || dy) setPan((p) => clampPan({ x: p.x + dx, y: p.y + dy }));
    }
  };

  const endPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 0) setDragging(false);
    pinchDistRef.current = 0;
  };

  const fitLabel =
    zoom === null ? "View image at actual size" : "Fit image to window";
  const backdropLabel = checker
    ? "Show neutral backdrop"
    : "Show checkerboard backdrop";
  const meta = [
    positionLabel,
    dims ? `${dims.w}×${dims.h}` : null,
    formatSize(size),
  ]
    .filter(Boolean)
    .join(" · ");

  const zoomOutButton = (
    <ToolbarButton label="Zoom out" onClick={() => zoomBy(1 / 1.25)}>
      <MinusIcon aria-hidden />
    </ToolbarButton>
  );
  const zoomInButton = (
    <ToolbarButton label="Zoom in" onClick={() => zoomBy(1.25)}>
      <PlusIcon aria-hidden />
    </ToolbarButton>
  );
  const pctButton = (
    <Button
      type="button"
      variant="ghost"
      className="min-h-11 min-w-14 shrink-0 px-1 text-small tabular-nums"
      aria-label={fitLabel}
      title={fitLabel}
      onClick={toggleFitActual}
    >
      {pct}%
    </Button>
  );
  const rotLeftButton = (
    <ToolbarButton label="Rotate image left" onClick={() => rotateBy(-90)}>
      <RotateCcwIcon aria-hidden />
    </ToolbarButton>
  );
  const rotRightButton = (
    <ToolbarButton label="Rotate image right" onClick={() => rotateBy(90)}>
      <RotateCwIcon aria-hidden />
    </ToolbarButton>
  );
  const resetButton = (
    <ToolbarButton label="Reset view" onClick={resetView}>
      <FocusIcon aria-hidden />
    </ToolbarButton>
  );
  const backdropButton = (
    <ToolbarButton
      label={backdropLabel}
      pressed={checker}
      onClick={() => setChecker((c) => !c)}
    >
      <LayoutGridIcon aria-hidden />
    </ToolbarButton>
  );
  const prevButton = (
    <ToolbarButton
      label="Previous image"
      disabled={!canNavigate}
      onClick={onPrev}
    >
      <ChevronLeftIcon aria-hidden />
    </ToolbarButton>
  );
  const nextButton = (
    <ToolbarButton label="Next image" disabled={!canNavigate} onClick={onNext}>
      <ChevronRightIcon aria-hidden />
    </ToolbarButton>
  );

  const canDrag = scale > fitScale * 1.01;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border px-2 py-1">
        <span className="flex items-center gap-1">
          {prevButton}
          {zoomOutButton}
          {pctButton}
          {zoomInButton}
          {nextButton}
        </span>
        <span className="hidden items-center gap-1 md:flex">
          {rotLeftButton}
          {rotRightButton}
          {resetButton}
          {backdropButton}
        </span>
        <span className="flex items-center gap-1 md:hidden">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11 shrink-0"
                  aria-label="More image actions"
                  title="More image actions"
                />
              }
            >
              <EllipsisIcon aria-hidden />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onClick={() => rotateBy(-90)}>
                <RotateCcwIcon aria-hidden /> Rotate left
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => rotateBy(90)}>
                <RotateCwIcon aria-hidden /> Rotate right
              </DropdownMenuItem>
              <DropdownMenuItem onClick={resetView}>
                <FocusIcon aria-hidden /> Reset view
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem
                checked={checker}
                onCheckedChange={setChecker}
              >
                Checkerboard backdrop
              </DropdownMenuCheckboxItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
        <span className="min-w-0 flex-1 truncate pl-2 text-right text-caption text-muted-foreground">
          {meta}
        </span>
      </div>
      <div
        ref={canvasRef}
        className={cn(
          "relative min-h-0 flex-1 touch-none overflow-hidden",
          checker ? undefined : "bg-muted/40",
          canDrag ? (dragging ? "cursor-grabbing" : "cursor-grab") : undefined,
        )}
        style={checker ? CHECKER_STYLE : undefined}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endPointer}
        onPointerCancel={endPointer}
        onDoubleClick={toggleFitActual}
      >
        <img
          src={src}
          alt={name}
          draggable={false}
          onLoad={(e) =>
            setDims({
              w: e.currentTarget.naturalWidth,
              h: e.currentTarget.naturalHeight,
            })
          }
          className="absolute top-1/2 left-1/2 max-w-none select-none"
          style={{
            width: dims?.w,
            height: dims?.h,
            transform: `translate(-50%, -50%) translate(${pan.x}px, ${pan.y}px) rotate(${rotation}deg) scale(${scale})`,
          }}
        />
      </div>
    </div>
  );
}

const PDF_ZOOMS = ["50", "75", "100", "125", "150", "200"];

function PdfViewer({ src, name }: { src: string; name: string }) {
  const [page, setPage] = useState(1);
  const [pageInput, setPageInput] = useState("1");
  // null zoom means page-fit; a number indexes PDF_ZOOMS.
  const [zoomIdx, setZoomIdx] = useState<number | null>(null);
  const zoomLabel = zoomIdx === null ? "Fit" : `${PDF_ZOOMS[zoomIdx]}%`;
  const fitLabel =
    zoomIdx === null ? "Zoom PDF to 100 percent" : "Fit PDF page to window";
  const srcWithFragment = `${src}#page=${page}&zoom=${
    zoomIdx === null ? "page-fit" : PDF_ZOOMS[zoomIdx]
  }`;
  const goToPage = (next: number) => {
    const clamped = Math.max(1, Math.floor(next) || 1);
    setPage(clamped);
    setPageInput(String(clamped));
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border px-2 py-1">
        <ToolbarButton
          label="Previous PDF page"
          disabled={page <= 1}
          onClick={() => goToPage(page - 1)}
        >
          <ChevronLeftIcon aria-hidden />
        </ToolbarButton>
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            goToPage(Number(pageInput));
          }}
        >
          <Input
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value)}
            inputMode="numeric"
            aria-label="PDF page number"
            title="PDF page number"
            className="h-11 w-16 shrink-0 text-center text-small"
          />
          <Button
            type="submit"
            variant="ghost"
            className="min-h-11 shrink-0 px-2 text-small"
            aria-label="Go to PDF page"
            title="Go to PDF page"
          >
            Go
          </Button>
        </form>
        <ToolbarButton label="Next PDF page" onClick={() => goToPage(page + 1)}>
          <ChevronRightIcon aria-hidden />
        </ToolbarButton>
        <ToolbarButton
          label="Zoom PDF out"
          disabled={zoomIdx !== null && zoomIdx <= 0}
          onClick={() =>
            setZoomIdx((z) => (z === null ? 1 : Math.max(0, z - 1)))
          }
        >
          <MinusIcon aria-hidden />
        </ToolbarButton>
        <Button
          type="button"
          variant="ghost"
          className="min-h-11 min-w-14 shrink-0 px-1 text-small tabular-nums"
          aria-label={fitLabel}
          title={fitLabel}
          onClick={() => setZoomIdx((z) => (z === null ? 2 : null))}
        >
          {zoomLabel}
        </Button>
        <ToolbarButton
          label="Zoom PDF in"
          disabled={zoomIdx !== null && zoomIdx >= PDF_ZOOMS.length - 1}
          onClick={() =>
            setZoomIdx((z) =>
              z === null ? 2 : Math.min(PDF_ZOOMS.length - 1, z + 1),
            )
          }
        >
          <PlusIcon aria-hidden />
        </ToolbarButton>
        <span className="min-w-0 flex-1 truncate pl-2 text-right text-caption text-muted-foreground">
          Page {page}
        </span>
      </div>
      <iframe
        title={name}
        src={srcWithFragment}
        className="min-h-0 w-full flex-1 border-0 bg-card"
      />
    </div>
  );
}

const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2];

export function MediaViewer({
  rootId,
  path,
  name,
  kind,
}: {
  rootId: string;
  path: string;
  name: string;
  kind: string;
}) {
  const raw = useRawFile(rootId, path, true);
  const mediaRef = useRef<HTMLMediaElement>(null);
  const [rate, setRate] = useState(1);
  const [loop, setLoop] = useState(false);
  const src = raw.data?.url ?? raw.data?.dataUrl;

  useEffect(() => {
    const media = mediaRef.current;
    if (!media) return;
    media.playbackRate = rate;
    media.loop = loop;
  }, [rate, loop, src]);

  if (raw.isPending) return <ViewerLoading label={`Loading ${name}`} />;
  if (raw.error || !src) return <ViewerError message={errorText(raw.error)} />;
  if (kind === "pdf") return <PdfViewer src={src} name={name} />;

  const isAudio = kind === "audio";
  const speedLabel = `Playback speed ${rate}×`;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-border px-2 py-1">
        <span className="min-w-0 flex-1 truncate text-small" title={name}>
          {name}
        </span>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                className="min-h-11 shrink-0 px-2 text-small tabular-nums"
                aria-label={speedLabel}
                title={speedLabel}
              />
            }
          >
            <GaugeIcon aria-hidden />
            {rate}×
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            {PLAYBACK_RATES.map((r) => (
              <DropdownMenuItem key={r} onClick={() => setRate(r)}>
                {r === rate ? (
                  <CheckIcon aria-hidden />
                ) : (
                  <span className="size-4" />
                )}
                {r}×
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <ToolbarButton
          label={loop ? "Stop looping playback" : "Loop playback"}
          pressed={loop}
          onClick={() => setLoop((v) => !v)}
        >
          <RepeatIcon aria-hidden />
        </ToolbarButton>
      </div>
      {isAudio ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-6">
          <FileIcon className="size-10 text-muted-foreground" aria-hidden />
          <p className="max-w-full truncate text-body">{name}</p>
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <audio
            ref={(el) => {
              mediaRef.current = el;
            }}
            key={src}
            controls
            src={src}
            className="w-full max-w-md"
            aria-label={name}
          />
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 items-center justify-center bg-black p-2">
          {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
          <video
            ref={(el) => {
              mediaRef.current = el;
            }}
            key={src}
            controls
            src={src}
            className="max-h-full w-full"
            aria-label={name}
          />
        </div>
      )}
    </div>
  );
}

function countJsonNodes(value: unknown, cap: number): number {
  let count = 0;
  const stack: unknown[] = [value];
  while (stack.length) {
    const cur = stack.pop();
    count++;
    if (count > cap) return count;
    if (Array.isArray(cur)) stack.push(...cur);
    else if (cur && typeof cur === "object") stack.push(...Object.values(cur));
  }
  return count;
}

function collectExpanded(
  value: unknown,
  path: string,
  depth: number,
): string[] {
  if (depth > 2 || !value || typeof value !== "object") return [];
  const out = [path];
  if (Array.isArray(value))
    value.forEach((v, i) =>
      out.push(...collectExpanded(v, `${path}[${i}]`, depth + 1)),
    );
  else
    Object.entries(value).forEach(([k, v]) =>
      out.push(...collectExpanded(v, `${path}.${k}`, depth + 1)),
    );
  return out;
}

function CopyTextButton({
  label,
  text,
  icon,
}: {
  label: string;
  text: string;
  icon: "path" | "value";
}) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-11 shrink-0"
        aria-label={label}
        title={label}
        onClick={() => {
          void navigator.clipboard
            ?.writeText(text)
            .then(() => setCopied(true))
            .catch(() => {});
          if (timerRef.current) clearTimeout(timerRef.current);
          timerRef.current = setTimeout(() => setCopied(false), 2000);
        }}
      >
        {copied ? (
          <CheckIcon aria-hidden />
        ) : icon === "path" ? (
          <RouteIcon aria-hidden />
        ) : (
          <CopyIcon aria-hidden />
        )}
      </Button>
      <span aria-live="polite" className="sr-only">
        {copied ? "Copied" : ""}
      </span>
    </>
  );
}

function jsonPrimitiveText(value: unknown): string {
  if (typeof value === "string") return `"${value}"`;
  if (value === null) return "null";
  return String(value);
}

function JsonNode({
  label,
  value,
  pathStr,
  depth,
  expanded,
  onToggle,
}: {
  label: string | null;
  value: unknown;
  pathStr: string;
  depth: number;
  expanded: Set<string>;
  onToggle: (path: string) => void;
}) {
  const isArray = Array.isArray(value);
  const isObject = value !== null && typeof value === "object";
  const isContainer = isObject;
  const open = expanded.has(pathStr);
  const entries: [string | null, unknown][] = isArray
    ? (value as unknown[]).map((v, i) => [`${i}`, v])
    : isObject
      ? Object.entries(value as Record<string, unknown>)
      : [];
  const summary = isArray
    ? `Array · ${(value as unknown[]).length} items`
    : isObject
      ? `Object · ${Object.keys(value as Record<string, unknown>).length} keys`
      : null;
  const displayPath = pathStr === "$" ? "$" : pathStr;
  return (
    <div>
      <div
        className="flex min-h-11 items-center gap-1 pr-1"
        style={{ paddingLeft: `${depth * 1.25}rem` }}
      >
        {isContainer && depth <= 12 ? (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-11 shrink-0"
            aria-label={
              open ? `Collapse ${label ?? "root"}` : `Expand ${label ?? "root"}`
            }
            title={
              open ? `Collapse ${label ?? "root"}` : `Expand ${label ?? "root"}`
            }
            aria-expanded={open}
            onClick={() => onToggle(pathStr)}
          >
            <ChevronDownIcon
              aria-hidden
              className={cn("transition-transform", !open && "-rotate-90")}
            />
          </Button>
        ) : (
          <span className="size-11 shrink-0" aria-hidden />
        )}
        <span className="min-w-0 truncate">
          {label ? (
            <span className="text-muted-foreground">{label}: </span>
          ) : null}
          {isContainer ? (
            <span className="text-muted-foreground">{summary}</span>
          ) : (
            <span className="break-all whitespace-pre-wrap">
              {jsonPrimitiveText(value)}
            </span>
          )}
        </span>
        <span className="ml-auto flex shrink-0 items-center">
          <CopyTextButton
            label={`Copy path ${displayPath}`}
            text={displayPath}
            icon="path"
          />
          <CopyTextButton
            label={`Copy value at ${displayPath}`}
            text={
              typeof value === "string"
                ? value
                : (JSON.stringify(value, null, 2) ?? "")
            }
            icon="value"
          />
        </span>
      </div>
      {isContainer && open && depth <= 12 ? (
        <div>
          {entries.map(([key, child]) => {
            const childPath = isArray
              ? `${pathStr}[${key}]`
              : key === null
                ? pathStr
                : `${pathStr}.${key}`;
            const childLabel = isArray ? key : key;
            return (
              <JsonNode
                key={childPath}
                label={childLabel}
                value={child}
                pathStr={childPath}
                depth={depth + 1}
                expanded={expanded}
                onToggle={onToggle}
              />
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

export function JsonViewer({
  content,
  language,
  name,
  wrap,
  showLineNumbers,
  onToggleLineNumbers,
}: {
  content: string;
  language: string;
  name: string;
  wrap?: boolean;
  showLineNumbers?: boolean;
  onToggleLineNumbers?: () => void;
}) {
  const parsed = useMemo(() => {
    try {
      return { ok: true as const, value: JSON.parse(content) as unknown };
    } catch {
      return { ok: false as const, value: null };
    }
  }, [content]);
  const tooBig = useMemo(
    () => parsed.ok && countJsonNodes(parsed.value, 2000) > 2000,
    [parsed],
  );
  const [expanded, setExpanded] = useState<Set<string>>(
    () => new Set(parsed.ok ? collectExpanded(parsed.value, "$", 0) : []),
  );
  const toggle = useCallback((pathStr: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(pathStr)) next.delete(pathStr);
      else next.add(pathStr);
      return next;
    });
  }, []);
  const expandAll = () =>
    setExpanded(new Set(allContainerPaths(parsed.value, "$")));
  if (!parsed.ok || tooBig) {
    return (
      <CodePreview
        content={content}
        language={language}
        name={name}
        wrap={wrap}
        showLineNumbers={showLineNumbers}
        onToggleLineNumbers={onToggleLineNumbers}
      />
    );
  }
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-border px-2 py-1">
        <span className="min-w-0 truncate text-caption text-muted-foreground">
          JSON tree
        </span>
        <span className="ml-auto flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            className="min-h-11 px-3 text-small"
            aria-label="Expand all JSON nodes"
            title="Expand all JSON nodes"
            onClick={expandAll}
          >
            Expand all
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="min-h-11 px-3 text-small"
            aria-label="Collapse all JSON nodes"
            title="Collapse all JSON nodes"
            onClick={() => setExpanded(new Set(["$"]))}
          >
            Collapse all
          </Button>
          <CopyTextButton
            label="Copy file contents"
            text={content}
            icon="value"
          />
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-2 py-1 text-small">
        <JsonNode
          label={null}
          value={parsed.value}
          pathStr="$"
          depth={0}
          expanded={expanded}
          onToggle={toggle}
        />
      </div>
    </div>
  );
}

function allContainerPaths(value: unknown, path: string, depth = 0): string[] {
  if (!value || typeof value !== "object" || depth > 12) return [];
  const out = [path];
  if (Array.isArray(value))
    value.forEach((v, i) =>
      out.push(...allContainerPaths(v, `${path}[${i}]`, depth + 1)),
    );
  else
    Object.entries(value).forEach(([k, v]) =>
      out.push(...allContainerPaths(v, `${path}.${k}`, depth + 1)),
    );
  return out;
}

interface MarkdownHeading {
  level: number;
  text: string;
}

function extractHeadings(text: string): MarkdownHeading[] {
  const headings: MarkdownHeading[] = [];
  let inFence = false;
  for (const line of text.split("\n")) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = /^(#{1,4})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const plain = (match[2] ?? "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/[`*_~#>]/g, "")
      .trim();
    if (plain) headings.push({ level: match[1]?.length ?? 1, text: plain });
  }
  return headings;
}

export function MarkdownViewer({
  content,
  name,
}: {
  content: string;
  name: string;
}) {
  const headings = useMemo(() => extractHeadings(content), [content]);
  const [outlineOpen, setOutlineOpen] = useState(
    () => typeof window !== "undefined" && window.innerWidth >= 768,
  );
  const [activeHeading, setActiveHeading] = useState(-1);
  const contentRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = contentRef.current;
    if (!root) return;
    root
      .querySelectorAll("h1, h2, h3, h4")
      .forEach((el, i) => el.setAttribute("id", `md-heading-${i}`));
  }, [content]);
  const hasOutline = headings.length > 0;
  const jumpTo = (index: number) => {
    setActiveHeading(index);
    contentRef.current
      ?.querySelector(`#md-heading-${index}`)
      ?.scrollIntoView({ block: "start" });
    if (typeof window !== "undefined" && window.innerWidth < 768)
      setOutlineOpen(false);
  };
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-border px-2 py-1">
        <ToolbarButton
          label={
            outlineOpen ? "Hide document outline" : "Show document outline"
          }
          pressed={outlineOpen}
          disabled={!hasOutline}
          onClick={() => setOutlineOpen((v) => !v)}
        >
          <ListTreeIcon aria-hidden />
        </ToolbarButton>
        <span className="min-w-0 truncate text-caption text-muted-foreground">
          {name}
          {hasOutline ? ` · ${headings.length} headings` : ""}
        </span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {outlineOpen && hasOutline ? (
          <nav
            aria-label="Document outline"
            className="max-h-44 shrink-0 overflow-y-auto border-b border-border px-1 py-1 md:max-h-none md:w-60 md:border-r md:border-b-0"
          >
            <ul>
              {headings.map((heading, i) => (
                <li key={i}>
                  <button
                    type="button"
                    className={cn(
                      "flex min-h-11 w-full items-center px-2 text-left text-small whitespace-nowrap",
                      activeHeading === i
                        ? "bg-accent/60 font-semibold text-accent-foreground"
                        : "hover:bg-accent/25",
                    )}
                    style={{
                      paddingLeft: `${0.5 + (heading.level - 1) * 1}rem`,
                    }}
                    aria-current={activeHeading === i ? "true" : undefined}
                    onClick={() => jumpTo(i)}
                  >
                    <span className="truncate">{heading.text}</span>
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        <div className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-card px-4 py-4 pb-safe">
          <div ref={contentRef} className="mx-auto max-w-3xl">
            <Markdown text={content} />
          </div>
        </div>
      </div>
    </div>
  );
}

export function MetadataCard({
  rootId,
  path,
  name,
  kind,
  size,
  modifiedAt,
  note,
}: {
  rootId: string;
  path: string;
  name: string;
  kind: string | null;
  size: number;
  modifiedAt: string;
  note?: string;
}) {
  const raw = useRawFile(rootId, path, false);
  const Icon = iconForKind(kind, "file");
  const download = async () => {
    const data = await raw.refetch();
    const url = data.data?.url ?? data.data?.dataUrl;
    if (!url) return;
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
  };
  return (
    <div className="flex h-full items-center justify-center p-4">
      <div className="flex w-full max-w-md flex-col gap-4 border border-border bg-card p-5">
        <div className="flex items-center gap-3">
          <span className="flex size-11 items-center justify-center bg-muted">
            <Icon className="size-5" aria-hidden />
          </span>
          <div className="min-w-0">
            <p className="truncate text-body font-semibold">{name}</p>
            <p className="truncate text-caption text-muted-foreground">
              {path}
            </p>
          </div>
        </div>
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-small">
          <dt className="text-muted-foreground">Type</dt>
          <dd>{kind ?? "file"}</dd>
          <dt className="text-muted-foreground">Size</dt>
          <dd>{formatSize(size)}</dd>
          <dt className="text-muted-foreground">Modified</dt>
          <dd>{formatModified(modifiedAt)}</dd>
        </dl>
        {note ? (
          <p className="text-small text-muted-foreground">{note}</p>
        ) : null}
        <Button
          className="min-h-11"
          onClick={() => void download()}
          disabled={raw.isFetching}
        >
          {raw.isFetching ? (
            <Spinner data-icon="inline-start" />
          ) : (
            <DownloadIcon data-icon="inline-start" />
          )}
          Download
        </Button>
        {raw.error ? (
          <p role="alert" className="text-small text-destructive">
            {errorText(raw.error)}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function ViewerLoading({ label }: { label: string }) {
  return (
    <div
      className="flex h-full flex-col gap-2 p-4"
      role="status"
      aria-label={label}
    >
      <Skeleton className="h-5 w-2/3 rounded-none" />
      <Skeleton className="h-5 w-1/2 rounded-none" />
      <Skeleton className="min-h-0 flex-1 rounded-none" />
    </div>
  );
}

export function ViewerError({ message }: { message: string }) {
  return (
    <Empty className="m-4 border">
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <FileIcon />
        </EmptyMedia>
        <EmptyTitle>Could not open this file</EmptyTitle>
        <EmptyDescription>{message}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong.";
}
