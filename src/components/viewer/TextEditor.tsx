import { useEffect, useRef } from "react";
import { EditorState, type Extension } from "@codemirror/state";
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  highlightActiveLineGutter,
  drawSelection,
  rectangularSelection,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
} from "@codemirror/commands";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  syntaxHighlighting,
  HighlightStyle,
} from "@codemirror/language";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { searchKeymap, highlightSelectionMatches } from "@codemirror/search";
import { tags } from "@lezer/highlight";

const zincTheme = EditorView.theme({
  "&": {
    backgroundColor: "var(--card)",
    color: "var(--card-foreground)",
    fontSize: "13px",
    height: "100%",
  },
  ".cm-content": {
    fontFamily: "var(--font-mono)",
    caretColor: "var(--ring)",
    padding: "12px 0",
  },
  ".cm-scroller": { fontFamily: "var(--font-mono)", lineHeight: "1.55" },
  ".cm-gutters": {
    backgroundColor: "var(--card)",
    color: "var(--muted-foreground)",
    borderRight: "1px solid var(--border)",
  },
  ".cm-activeLine": {
    backgroundColor: "color-mix(in oklch, var(--accent) 45%, transparent)",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "var(--accent)",
    color: "var(--accent-foreground)",
  },
  "&.cm-focused .cm-cursor": { borderLeftColor: "var(--ring)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection":
    {
      backgroundColor:
        "color-mix(in oklch, var(--sidebar-primary) 35%, transparent) !important",
    },
  ".cm-selectionMatch": {
    backgroundColor:
      "color-mix(in oklch, var(--sidebar-primary) 25%, transparent)",
  },
  ".cm-foldPlaceholder": {
    backgroundColor: "var(--muted)",
    color: "var(--muted-foreground)",
    border: "1px solid var(--border)",
    borderRadius: "0",
  },
  ".cm-panels": {
    backgroundColor: "var(--popover)",
    color: "var(--popover-foreground)",
  },
  ".cm-searchMatch": {
    backgroundColor:
      "color-mix(in oklch, var(--syntax-number) 40%, transparent)",
  },
});

const zincHighlight = HighlightStyle.define([
  {
    tag: [
      tags.keyword,
      tags.operatorKeyword,
      tags.controlKeyword,
      tags.definitionKeyword,
    ],
    color: "var(--syntax-keyword)",
  },
  {
    tag: [tags.string, tags.special(tags.string), tags.regexp],
    color: "var(--syntax-string)",
  },
  {
    tag: [tags.number, tags.bool, tags.null, tags.atom],
    color: "var(--syntax-number)",
  },
  {
    tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment],
    color: "var(--syntax-comment)",
    fontStyle: "italic",
  },
  {
    tag: [
      tags.function(tags.variableName),
      tags.function(tags.propertyName),
      tags.macroName,
    ],
    color: "var(--syntax-function)",
  },
  {
    tag: [tags.typeName, tags.className, tags.namespace, tags.tagName],
    color: "var(--syntax-type)",
  },
  {
    tag: [tags.propertyName, tags.attributeName, tags.labelName],
    color: "var(--syntax-property)",
  },
  { tag: [tags.heading, tags.strong], fontWeight: "bold" },
  { tag: [tags.emphasis], fontStyle: "italic" },
  {
    tag: [tags.link, tags.url],
    color: "var(--syntax-function)",
    textDecoration: "underline",
  },
  { tag: [tags.invalid], color: "var(--destructive)" },
]);

async function languageExtension(language: string): Promise<Extension | null> {
  switch (language) {
    case "typescript":
    case "tsx": {
      const m = await import("@codemirror/lang-javascript");
      return m.javascript({ typescript: true, jsx: language === "tsx" });
    }
    case "javascript":
    case "jsx": {
      const m = await import("@codemirror/lang-javascript");
      return m.javascript({ jsx: language === "jsx" });
    }
    case "json": {
      const m = await import("@codemirror/lang-json");
      return m.json();
    }
    case "markdown": {
      const m = await import("@codemirror/lang-markdown");
      return m.markdown();
    }
    case "css":
    case "scss":
    case "sass":
    case "less": {
      const m = await import("@codemirror/lang-css");
      return m.css();
    }
    case "html":
    case "xml": {
      const m = await import("@codemirror/lang-html");
      return m.html();
    }
    default:
      return null;
  }
}

export function TextEditor({
  initialContent,
  language,
  editable,
  wrap,
  lineNumbers: showLineNumbers = true,
  lineHint,
  onChange,
  onSaveShortcut,
}: {
  initialContent: string;
  language: string;
  editable: boolean;
  wrap: boolean;
  lineNumbers?: boolean;
  lineHint?: number;
  onChange: (content: string) => void;
  onSaveShortcut: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const callbacks = useRef({ onChange, onSaveShortcut });
  callbacks.current = { onChange, onSaveShortcut };

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let cancelled = false;
    const extensions: Extension[] = [
      highlightActiveLineGutter(),
      history(),
      drawSelection(),
      rectangularSelection(),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      highlightActiveLine(),
      highlightSelectionMatches(),
      foldGutter(),
      syntaxHighlighting(zincHighlight),
      zincTheme,
      EditorState.readOnly.of(!editable),
      EditorView.editable.of(editable),
      keymap.of([
        {
          key: "Mod-s",
          run: () => {
            callbacks.current.onSaveShortcut();
            return true;
          },
        },
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...searchKeymap,
        ...historyKeymap,
        ...foldKeymap,
        indentWithTab,
      ]),
      EditorView.updateListener.of((update) => {
        if (update.docChanged)
          callbacks.current.onChange(update.state.doc.toString());
      }),
    ];
    if (wrap) extensions.push(EditorView.lineWrapping);
    if (showLineNumbers) extensions.push(lineNumbers());
    const view = new EditorView({
      state: EditorState.create({ doc: initialContent, extensions }),
      parent: host,
    });
    viewRef.current = view;
    void languageExtension(language).then((ext) => {
      if (cancelled || !ext) return;
      view.dispatch({
        effects: EditorView.scrollIntoView(0),
      });
      // Reconfigure by appending the language via a state effect is complex;
      // simplest correct path: rebuild state preserving doc + selection.
      const doc = view.state.doc.toString();
      const selection = view.state.selection;
      view.setState(
        EditorState.create({
          doc,
          selection,
          extensions: [...extensions, ext],
        }),
      );
      if (lineHint && lineHint > 1) {
        const line = view.state.doc.line(
          Math.min(lineHint, view.state.doc.lines),
        );
        view.dispatch({
          selection: { anchor: line.from },
          effects: EditorView.scrollIntoView(line.from, { y: "center" }),
        });
      }
    });
    if (lineHint && lineHint > 1) {
      const line = view.state.doc.line(
        Math.min(lineHint, view.state.doc.lines),
      );
      view.dispatch({
        selection: { anchor: line.from },
        effects: EditorView.scrollIntoView(line.from, { y: "center" }),
      });
    }
    return () => {
      cancelled = true;
      view.destroy();
      viewRef.current = null;
    };
    // Mount once per tab; content/language/wrap changes remount via key from parent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      ref={hostRef}
      className="h-full min-h-0 w-full overflow-hidden bg-card"
      aria-label="File editor"
    />
  );
}
