import { loader } from "@monaco-editor/react";
import * as monaco from "monaco-editor/esm/vs/editor/editor.api";
import EditorWorker from "monaco-editor/esm/vs/editor/editor.worker?worker";

self.MonacoEnvironment = { getWorker: () => new EditorWorker() };
loader.config({ monaco });

let registered = false;
export function configureLanguage(): void {
  if (registered) return;
  registered = true;
  monaco.languages.register({ id: "hkm3" });
  monaco.languages.setLanguageConfiguration("hkm3", {
    comments: { lineComment: "--" },
    brackets: [
      ["{", "}"],
      ["(", ")"],
    ],
    autoClosingPairs: [
      { open: "{", close: "}" },
      { open: "(", close: ")" },
      { open: '"', close: '"' },
    ],
    surroundingPairs: [
      { open: "{", close: "}" },
      { open: "(", close: ")" },
      { open: '"', close: '"' },
    ],
  });
  monaco.languages.setMonarchTokensProvider("hkm3", {
    tokenizer: {
      root: [
        [/--.*$/, "comment"],
        [/\/\/.*$/, "comment"],
        [/"(?:[^"\\]|\\.)*"/, "string"],
        [/\b(?:Jurisdiction|JuralRelation|Rule|Agent)\b/, "type"],
        [
          /\b(?:Duty|Privilege|Power|Immunity|Always|Never|None|Some|true|false)\b/,
          "keyword",
        ],
        [
          /\b(?:atom|joint|elective|negate|requireAction|requireRelation|and_K|or_K|not_M3|observe|query)\b/,
          "function",
        ],
        [/-?\d+/, "number"],
        [/[{}()]/, "@brackets"],
        [/[=,:;]/, "delimiter"],
        [/[a-zA-Z_][\w]*/, "identifier"],
      ],
    },
  });
  monaco.editor.defineTheme("hkm3-dark", {
    base: "vs-dark",
    inherit: true,
    rules: [
      { token: "comment", foreground: "68717D", fontStyle: "italic" },
      { token: "type", foreground: "A9BEE7" },
      { token: "keyword", foreground: "D7A978" },
      { token: "function", foreground: "9EBFAF" },
      { token: "string", foreground: "D8BD8D" },
      { token: "number", foreground: "BDA9D1" },
      { token: "delimiter", foreground: "818B9B" },
    ],
    colors: {
      "editor.background": "#171b22",
      "editor.foreground": "#CBD0D8",
      "editorLineNumber.foreground": "#515966",
      "editorLineNumber.activeForeground": "#B5BDC7",
      "editorCursor.foreground": "#D6B77D",
      "editor.selectionBackground": "#3B485C",
      "editor.lineHighlightBackground": "#20252e",
      "editorIndentGuide.background1": "#2A303A",
      "editorGutter.background": "#171b22",
      "editorWidget.background": "#232832",
      "scrollbarSlider.background": "#59616b55",
    },
  });
  monaco.languages.registerCompletionItemProvider("hkm3", {
    provideCompletionItems(model, position) {
      const word = model.getWordUntilPosition(position);
      const range = {
        startLineNumber: position.lineNumber,
        endLineNumber: position.lineNumber,
        startColumn: word.startColumn,
        endColumn: word.endColumn,
      };
      const snippets: [string, string, string][] = [
        [
          "Jurisdiction",
          'Jurisdiction {\n  id = "$1",\n  priority = ${2:1},\n  rules = {\n    $0\n  }\n}',
          "Register a source jurisdiction",
        ],
        [
          "Rule",
          'Rule {\n  priority = ${1:10},\n  condition = ${2:Always},\n  conclusion = JuralRelation {\n    type = ${3:Duty}, action = $4,\n    holder = $5, counterparty = $6,\n    jurisdiction = "$7"\n  }\n}',
          "Define a conditional rule",
        ],
        [
          "JuralRelation",
          'JuralRelation {\n  type = ${1:Duty}, action = $2,\n  holder = $3, counterparty = $4,\n  jurisdiction = "$5"\n}',
          "Describe a legal relation",
        ],
        [
          "observe",
          "observe(${1:action}, ${2:true})",
          "Observe an atomic action",
        ],
        ["query", "query(${1:relation})", "Query a legal relation"],
      ];
      return {
        suggestions: snippets.map(([label, insertText, detail]) => ({
          label,
          insertText,
          detail,
          range,
          kind: monaco.languages.CompletionItemKind.Snippet,
          insertTextRules:
            monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
        })),
      };
    },
  });
}
export { monaco };
