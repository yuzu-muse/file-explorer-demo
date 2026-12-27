// Fictional filesystem fixtures for the demo. Every name, path and file
// below is invented placeholder data. Nothing maps to a real machine.

export interface MockNode {
  name: string;
  type: "folder" | "file";
  size: number | null;
  modifiedAt: string;
  createdAt: string;
  hidden?: boolean;
  mode?: number;
  content?: string;
  locked?: boolean;
  children?: MockNode[];
}

export interface MockRoot {
  id: string;
  label: string;
  tree: MockNode;
}

const svgImage = (title: string, a: string, b: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="400" viewBox="0 0 640 400">` +
  `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
  `<stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/>` +
  `</linearGradient></defs>` +
  `<rect width="640" height="400" fill="url(#g)"/>` +
  `<circle cx="470" cy="110" r="54" fill="#f4f4f5" opacity="0.85"/>` +
  `<path d="M0 330 L170 190 L320 300 L460 170 L640 320 L640 400 L0 400 Z" fill="#18181b" opacity="0.55"/>` +
  `<text x="28" y="52" font-family="monospace" font-size="26" fill="#fafafa">${title}</text></svg>`;

function file(
  name: string,
  content: string,
  modifiedAt: string,
  extra: Partial<MockNode> = {},
): MockNode {
  return {
    name,
    type: "file",
    size: new TextEncoder().encode(content).length,
    modifiedAt,
    createdAt: modifiedAt,
    mode: 0o644,
    content,
    ...extra,
  };
}

function folder(
  name: string,
  children: MockNode[],
  modifiedAt: string,
  extra: Partial<MockNode> = {},
): MockNode {
  return {
    name,
    type: "folder",
    size: null,
    modifiedAt,
    createdAt: modifiedAt,
    mode: 0o755,
    children,
    ...extra,
  };
}

const README_MD = [
  "# Demo project",
  "",
  "This folder is placeholder content for the static File Explorer demo.",
  "Every file here was invented for this page. It does not map to any real",
  "project on any real machine.",
  "",
  "## Try the viewers",
  "",
  "- Open `src/app.ts` for the code preview, then switch to Edit and Save.",
  "- Open `assets/sample.csv` and sort a column by clicking its header.",
  "- Open `assets/chart.svg` for the image viewer.",
  "- Open `demo.sqlite` for the database viewer.",
  "- Open the `locked-archive` folder at the workspace root to see the",
  "  locked folder state.",
  "",
  "## Try the browser",
  "",
  "- Use Search in the toolbar to find names and file contents.",
  "- Rename, duplicate, copy or trash a file. The demo keeps those changes",
  "  in memory only, for this page load.",
  "- Pin a folder from its row menu to keep it in Favourites.",
  "",
].join("\n");

const APP_TS = [
  "// Placeholder TypeScript for the demo code viewer.",
  "export interface DemoRow {",
  "  name: string;",
  "  value: number;",
  "}",
  "",
  "export function total(rows: DemoRow[]): number {",
  "  return rows.reduce((sum, row) => sum + row.value, 0);",
  "}",
  "",
  "const rows: DemoRow[] = [",
  '  { name: "apples", value: 12 },',
  '  { name: "pears", value: 7 },',
  '  { name: "plums", value: 3 },',
  "];",
  "",
  "console.log(`total: ${total(rows)}`);",
  "",
].join("\n");

const STYLES_CSS = [
  "/* Placeholder styles for the demo editor. */",
  ".demo-card {",
  "  border: 1px solid var(--border);",
  "  padding: 12px;",
  "}",
  "",
  ".demo-card:hover {",
  "  background: var(--accent);",
  "}",
  "",
].join("\n");

const DATA_JSON = JSON.stringify(
  {
    project: "demo-project",
    version: 1,
    rows: [
      { name: "apples", value: 12 },
      { name: "pears", value: 7 },
      { name: "plums", value: 3 },
    ],
    nested: { enabled: true, label: "placeholder" },
  },
  null,
  2,
);

const SAMPLE_CSV = [
  "name,value,group",
  "apples,12,fruit",
  "pears,7,fruit",
  "plums,3,fruit",
  "carrots,9,vegetable",
  "beans,4,vegetable",
  "rice,20,grain",
  "",
].join("\n");

const GETTING_STARTED_MD = [
  "# Getting started",
  "",
  "This is a static demo of a file explorer interface.",
  "",
  "The sidebar lists three fictional places: Project files, Home files and",
  "Notes. Folders open two ways: click a folder row to navigate, or open a",
  "file with a double-click to see its viewer tab.",
  "",
  "Mutations such as rename, trash, copy and save work against the",
  "in-memory mock filesystem. Refreshing the page resets it.",
  "",
].join("\n");

const WELCOME_TXT = [
  "Welcome to the home files demo folder.",
  "",
  "Try the photos folder, the documents folder, or head back to the",
  "Project files place for the code, image and database viewers.",
  "",
].join("\n");

const REPORT_MD = [
  "# Sample report",
  "",
  "A fictional report used to show the markdown viewer and its outline.",
  "",
  "## Summary",
  "",
  "Placeholder text only. Nothing in this file refers to a real event,",
  "person or organisation.",
  "",
  "## Numbers",
  "",
  "See budget.csv in this folder for sortable figures.",
  "",
].join("\n");

const BUDGET_CSV = [
  "item,planned,actual",
  "printing,40,35",
  "binding,25,25",
  "postage,60,72",
  "labels,15,9",
  "",
].join("\n");

const IDEAS_MD = [
  "# Ideas",
  "",
  "- A demo that lets visitors rename the placeholder files.",
  "- A locked folder example that explains itself without an error.",
  "- Wide syntax highlighting with a plain text fallback.",
  "",
].join("\n");

const TODO_TXT = [
  "Demo checklist",
  "- Open a markdown file",
  "- Sort the CSV by a column",
  "- Find the locked folder",
  '- Search file contents for "placeholder"',
  "",
].join("\n");

const READING_LIST_JSON = JSON.stringify(
  [
    {
      title: "A field guide to placeholders",
      author: "Example Author",
      read: true,
    },
    { title: "Notes on mock data", author: "Example Author", read: false },
  ],
  null,
  2,
);

export const MOCK_ROOTS: MockRoot[] = [
  {
    id: "workspace",
    label: "Project files",
    tree: folder(
      "",
      [
        file(
          "getting-started.md",
          GETTING_STARTED_MD,
          "2026-12-24T09:15:00.000Z",
        ),
        folder(
          "project-alpha",
          [
            file("README.md", README_MD, "2026-12-25T10:02:00.000Z"),
            folder(
              "src",
              [
                file("app.ts", APP_TS, "2026-12-25T10:05:00.000Z"),
                file("styles.css", STYLES_CSS, "2026-12-20T14:40:00.000Z"),
                file("data.json", DATA_JSON, "2026-12-19T08:30:00.000Z"),
                file(
                  "main.py",
                  "# Placeholder Python for the demo.\n\ndef total(values):\n    return sum(values)\n\nprint(total([1, 2, 3]))\n",
                  "2026-12-18T16:20:00.000Z",
                ),
              ],
              "2026-12-25T10:06:00.000Z",
            ),
            folder(
              "assets",
              [
                file(
                  "chart.svg",
                  svgImage("Placeholder chart", "#3f3f46", "#71717a"),
                  "2026-12-22T11:11:00.000Z",
                ),
                file("sample.csv", SAMPLE_CSV, "2026-12-21T09:47:00.000Z"),
                file(
                  "notes.txt",
                  "Placeholder notes for the assets folder.\n\nThe image viewer, CSV viewer and text editor all read from this same mock tree.\n",
                  "2026-12-17T13:13:00.000Z",
                ),
              ],
              "2026-12-22T11:12:00.000Z",
            ),
            file("demo.sqlite", "", "2026-12-23T15:00:00.000Z", {
              size: 12288,
            }),
            file("archive.zip", "", "2026-11-30T12:00:00.000Z", {
              size: 40960,
            }),
          ],
          "2026-12-26T09:00:00.000Z",
        ),
        folder("locked-archive", [], "2026-12-01T09:00:00.000Z", {
          locked: true,
        }),
        file(
          "LICENSE",
          "Placeholder licence text for the demo.\n\nThis text is fictional and carries no legal meaning.\n",
          "2026-12-01T09:00:00.000Z",
        ),
        file(
          ".hidden-notes.txt",
          "A hidden placeholder file.\n\nToggle Show hidden files in Options to hide or show this row.\n",
          "2026-12-15T18:18:00.000Z",
          { hidden: true },
        ),
      ],
      "2026-12-26T09:30:00.000Z",
    ),
  },
  {
    id: "home",
    label: "Home files",
    tree: folder(
      "",
      [
        file("welcome.txt", WELCOME_TXT, "2026-12-26T08:00:00.000Z"),
        folder(
          "photos",
          [
            file(
              "landscape.svg",
              svgImage("Placeholder landscape", "#27272a", "#a1a1aa"),
              "2026-12-10T10:10:00.000Z",
            ),
            file(
              "portrait.svg",
              svgImage("Placeholder portrait", "#52525b", "#d4d4d8"),
              "2026-12-11T10:10:00.000Z",
            ),
          ],
          "2026-12-11T10:11:00.000Z",
        ),
        folder(
          "documents",
          [
            file("report.md", REPORT_MD, "2026-12-23T09:09:00.000Z"),
            file("budget.csv", BUDGET_CSV, "2026-12-23T09:10:00.000Z"),
          ],
          "2026-12-23T09:11:00.000Z",
        ),
      ],
      "2026-12-26T08:01:00.000Z",
    ),
  },
  {
    id: "memory",
    label: "Notes",
    tree: folder(
      "",
      [
        file("ideas.md", IDEAS_MD, "2026-12-24T20:20:00.000Z"),
        file("todo.txt", TODO_TXT, "2026-12-25T07:07:00.000Z"),
        file(
          "reading-list.json",
          READING_LIST_JSON,
          "2026-12-12T19:19:00.000Z",
        ),
      ],
      "2026-12-25T07:08:00.000Z",
    ),
  },
];

export interface SqliteCell {
  type: "null" | "integer" | "real" | "text" | "blob";
  value: string | number | null;
  truncated: boolean;
  size: number | null;
  hexPreview: string | null;
}

export interface SqliteFixtureTable {
  name: string;
  type: "table" | "view";
  sql: string;
  columns: {
    name: string;
    type: string;
    notNull: number;
    pk: number;
    defaultValue: string | null;
  }[];
  rows: (string | number | null)[][];
}

const col = (name: string, type: string, pk = 0) => ({
  name,
  type,
  notNull: pk ? 1 : 0,
  pk,
  defaultValue: null,
});

export const SQLITE_TABLES: SqliteFixtureTable[] = [
  {
    name: "items",
    type: "table",
    sql: "CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT, value INTEGER, group_name TEXT)",
    columns: [
      col("id", "INTEGER", 1),
      col("name", "TEXT"),
      col("value", "INTEGER"),
      col("group_name", "TEXT"),
    ],
    rows: [
      [1, "apples", 12, "fruit"],
      [2, "pears", 7, "fruit"],
      [3, "plums", 3, "fruit"],
      [4, "carrots", 9, "vegetable"],
      [5, "beans", 4, "vegetable"],
      [6, "rice", 20, "grain"],
      [7, "oats", 15, "grain"],
      [8, "lentils", 11, "vegetable"],
    ],
  },
  {
    name: "notes",
    type: "table",
    sql: "CREATE TABLE notes (id INTEGER PRIMARY KEY, title TEXT, body TEXT)",
    columns: [
      col("id", "INTEGER", 1),
      col("title", "TEXT"),
      col("body", "TEXT"),
    ],
    rows: [
      [1, "first note", "Placeholder body text for the database viewer."],
      [2, "second note", "Search and sort run over this fictional table."],
      [3, "third note", null],
    ],
  },
];
