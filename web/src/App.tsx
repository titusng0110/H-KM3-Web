import { useCallback, useEffect, useRef, useState } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";
import {
  AlertCircle,
  ArrowDownRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleMinus,
  Code2,
  Copy,
  FileCode2,
  GitBranch,
  Play,
  RotateCcw,
  Scale,
  Sparkles,
  TerminalSquare,
  X,
} from "lucide-react";
import { EXAMPLE_RULES, EXAMPLE_SNAPSHOT } from "./example";
import { formatAction, runSnapshot, type RunResult } from "./language";
import { configureLanguage, monaco } from "./monaco";
import "./app.css";

configureLanguage();
const STORAGE_KEY = "hkm3-workspace-v1";
type Workspace = { rules: string; snapshot: string };
function loadWorkspace(): Workspace {
  try {
    const saved: unknown = JSON.parse(
      localStorage.getItem(STORAGE_KEY) ?? "null",
    );
    if (
      typeof saved === "object" &&
      saved !== null &&
      "rules" in saved &&
      "snapshot" in saved &&
      typeof saved.rules === "string" &&
      typeof saved.snapshot === "string"
    )
      return { rules: saved.rules, snapshot: saved.snapshot };
  } catch {
    /* Storage may be unavailable. */
  }
  return { rules: EXAMPLE_RULES, snapshot: EXAMPLE_SNAPSHOT };
}
const editorOptions: monaco.editor.IStandaloneEditorConstructionOptions = {
  automaticLayout: true,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  fontFamily: '"SFMono-Regular", Consolas, "Liberation Mono", monospace',
  fontSize: 13,
  lineHeight: 23,
  padding: { top: 20, bottom: 28 },
  renderLineHighlight: "line",
  lineNumbersMinChars: 3,
  lineDecorationsWidth: 12,
  glyphMargin: false,
  folding: true,
  smoothScrolling: true,
  tabSize: 2,
  wordWrap: "on",
  scrollbar: { verticalScrollbarSize: 7, horizontalScrollbarSize: 7 },
  overviewRulerBorder: false,
};

function App() {
  const [initial] = useState(loadWorkspace);
  const [rules, setRules] = useState(initial.rules);
  const [snapshot, setSnapshot] = useState(initial.snapshot);
  const [result, setResult] = useState<RunResult>(() =>
    runSnapshot(initial.rules, initial.snapshot),
  );
  const [lastRun, setLastRun] = useState<Workspace>(initial);
  const [helpOpen, setHelpOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const rulesEditor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const snapshotEditor = useRef<monaco.editor.IStandaloneCodeEditor | null>(
    null,
  );
  const runRef = useRef<() => void>(() => {});
  const stale = rules !== lastRun.rules || snapshot !== lastRun.snapshot;
  const run = useCallback(() => {
    setResult(runSnapshot(rules, snapshot));
    setLastRun({ rules, snapshot });
  }, [rules, snapshot]);
  runRef.current = run;
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ rules, snapshot }));
    } catch {
      /* Editing still works without storage. */
    }
  }, [rules, snapshot]);
  useEffect(() => {
    for (const [panel, editor] of [
      ["rules", rulesEditor.current],
      ["snapshot", snapshotEditor.current],
    ] as const) {
      const model = editor?.getModel();
      if (!model) continue;
      monaco.editor.setModelMarkers(
        model,
        "hkm3",
        result.diagnostics
          .filter((d) => d.panel === panel && !stale)
          .map((d) => ({
            startLineNumber: d.line,
            startColumn: d.column,
            endLineNumber: d.line,
            endColumn: d.column + 1,
            message: d.message,
            severity: monaco.MarkerSeverity.Error,
          })),
      );
    }
  }, [result, stale]);
  const mount =
    (panel: "rules" | "snapshot"): OnMount =>
    (editor) => {
      if (panel === "rules") rulesEditor.current = editor;
      else snapshotEditor.current = editor;
      editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter, () =>
        runRef.current(),
      );
    };
  function reset() {
    if (!window.confirm("Replace both editors with the sale of goods example?"))
      return;
    setRules(EXAMPLE_RULES);
    setSnapshot(EXAMPLE_SNAPSHOT);
    setResult(runSnapshot(EXAMPLE_RULES, EXAMPLE_SNAPSHOT));
    setLastRun({ rules: EXAMPLE_RULES, snapshot: EXAMPLE_SNAPSHOT });
  }
  async function copyResults() {
    const lines = result.results.map(
      (item) =>
        `${item.relation.relationType}: ${formatAction(item.relation.action)} — ${item.error ?? (item.established ? "Established" : "Not established")}`,
    );
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }
  const hasErrors =
    result.diagnostics.length > 0 || result.results.some((item) => item.error);
  const established = result.results.filter(
    (item) => item.established === true,
  ).length;
  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <Scale size={19} strokeWidth={1.8} />
          </div>
          <div>
            <div className="brand-title">
              H-KM3 <span> / </span> <strong>WORKSPACE</strong>
            </div>
            <div className="brand-subtitle">LEGAL REASONING, MADE EXPLICIT</div>
          </div>
        </div>
        <div className="top-actions">
          <span className="local-badge">
            <span className="local-dot" /> Saved in this browser
          </span>
          <span className="top-divider" />
          <button className="icon-text" onClick={() => setHelpOpen(true)}>
            <BookOpen size={15} /> <span>Syntax guide</span>
          </button>
          <button className="run-button" onClick={run}>
            <Play size={14} fill="currentColor" /> Run snapshot <kbd>⌘ ↵</kbd>
          </button>
        </div>
      </header>
      <main className="workspace">
        <section className="intro">
          <div>
            <div className="eyebrow">
              <span>WORKSPACE</span>
              <ChevronRight size={12} /> MODEL EDITOR
            </div>
            <h1>
              Reasoning workspace<span className="title-period">.</span>
            </h1>
            <p>Define your legal rules, set the facts, and see what follows.</p>
          </div>
          <div className="intro-aside">
            <span className="aside-icon">
              <Sparkles size={14} />
            </span>
            <span>
              A single snapshot
              <br />
              <strong>One moment. Clear answers.</strong>
            </span>
          </div>
        </section>
        <div className="workspace-grid">
          <section
            className="panel rules-panel"
            aria-label="Rules and jurisdiction editor"
          >
            <div className="panel-heading">
              <div className="panel-title-group">
                <span className="panel-icon gold">
                  <FileCode2 size={16} />
                </span>
                <div>
                  <div className="panel-title">Rules &amp; jurisdictions</div>
                  <div className="panel-subtitle">
                    Define the legal framework
                  </div>
                </div>
              </div>
              <span className="panel-number">01</span>
            </div>
            <div className="filebar">
              <div className="active-file">
                <span className="file-dot" /> <Code2 size={14} /> rules.hkm3{" "}
                <span className="file-active-line" />
              </div>
              <button
                title="Restore the example"
                className="file-action"
                onClick={reset}
              >
                <RotateCcw size={14} />
                <span>Reset example</span>
              </button>
            </div>
            <div className="editor-area">
              <Editor
                path="rules.hkm3"
                language="hkm3"
                theme="hkm3-dark"
                value={rules}
                onChange={(value) => setRules(value ?? "")}
                onMount={mount("rules")}
                options={{
                  ...editorOptions,
                  ariaLabel: "Rules and jurisdictions",
                }}
                loading={<div className="editor-loading">Loading editor…</div>}
              />
            </div>
            <div className="panel-footer">
              <span>
                <span className="status-dot" /> H-KM3 syntax
              </span>
              <span>Define jurisdictions and rules here</span>
            </div>
          </section>
          <div className="right-column">
            <section
              className="panel snapshot-panel"
              aria-label="Observations and queries editor"
            >
              <div className="panel-heading">
                <div className="panel-title-group">
                  <span className="panel-icon sage">
                    <TerminalSquare size={16} />
                  </span>
                  <div>
                    <div className="panel-title">
                      Observations &amp; queries
                    </div>
                    <div className="panel-subtitle">
                      Set the facts, then ask a question
                    </div>
                  </div>
                </div>
                <span className="panel-number">02</span>
              </div>
              <div className="filebar">
                <div className="active-file">
                  <span className="file-dot sage-dot" /> <Code2 size={14} />{" "}
                  snapshot.hkm3 <span className="file-active-line sage-line" />
                </div>
                <span className="file-hint">ONE MOMENT IN TIME</span>
              </div>
              <div className="editor-area">
                <Editor
                  path="snapshot.hkm3"
                  language="hkm3"
                  theme="hkm3-dark"
                  value={snapshot}
                  onChange={(value) => setSnapshot(value ?? "")}
                  onMount={mount("snapshot")}
                  options={{
                    ...editorOptions,
                    ariaLabel: "Observations and queries",
                  }}
                  loading={
                    <div className="editor-loading">Loading editor…</div>
                  }
                />
              </div>
              <div className="panel-footer">
                <span>
                  <span className="status-dot green" /> Snapshot inputs
                </span>
                <span>⌘ / Ctrl + Enter to run</span>
              </div>
            </section>
            <section
              className="panel results-panel"
              aria-label="Query results"
              aria-live="polite"
            >
              <div className="panel-heading result-heading">
                <div className="panel-title-group">
                  <span className="panel-icon violet">
                    <ArrowDownRight size={16} />
                  </span>
                  <div>
                    <div className="panel-title">Query results</div>
                    <div className="panel-subtitle">
                      Relations at this snapshot
                    </div>
                  </div>
                </div>
                <div className="result-actions">
                  {result.results.length > 0 && (
                    <button
                      className="copy-button"
                      onClick={copyResults}
                      aria-label="Copy query results"
                      title="Copy results"
                    >
                      {copied ? <Check size={15} /> : <Copy size={15} />}
                    </button>
                  )}
                  <span className="panel-number">03</span>
                </div>
              </div>
              <div className="results-summary">
                <span
                  className={
                    hasErrors
                      ? "summary-state error"
                      : stale
                        ? "summary-state stale"
                        : "summary-state"
                  }
                >
                  <span className="summary-dot" />
                  {stale
                    ? "CHANGES NOT RUN"
                    : hasErrors
                      ? "NEEDS ATTENTION"
                      : "SNAPSHOT COMPLETE"}
                </span>
                <span>
                  {result.results.length}{" "}
                  {result.results.length === 1 ? "QUERY" : "QUERIES"}{" "}
                  <span className="summary-separator">/</span> {established}{" "}
                  ESTABLISHED
                </span>
              </div>
              <div className="results-list">
                {stale && (
                  <div className="stale-note">
                    These results are from the last run. Run the snapshot to
                    update them.
                  </div>
                )}
                {result.diagnostics.map((diagnostic, index) => (
                  <div
                    className="diagnostic"
                    key={`${diagnostic.panel}-${index}`}
                  >
                    <AlertCircle size={17} />
                    <div>
                      <strong>
                        {diagnostic.panel === "rules" ? "Rules" : "Snapshot"} ·
                        line {diagnostic.line}, column {diagnostic.column}
                      </strong>
                      <p>{diagnostic.message}</p>
                    </div>
                  </div>
                ))}
                {!result.diagnostics.length && !result.results.length && (
                  <div className="empty-state">
                    <div className="empty-icon">
                      <GitBranch size={20} />
                    </div>
                    <strong>No queries yet</strong>
                    <span>
                      Add a <code>query(...)</code> in the snapshot panel, then
                      run it.
                    </span>
                  </div>
                )}
                {result.results.map((item, index) => (
                  <article className="result-card" key={index}>
                    <div className="result-top">
                      <span className="result-index">
                        QUERY {String(index + 1).padStart(2, "0")}{" "}
                        <span>·</span> LINE {item.line}
                      </span>
                      <span
                        className={
                          item.error
                            ? "result-badge failed"
                            : item.established
                              ? "result-badge yes"
                              : "result-badge no"
                        }
                      >
                        {item.error ? (
                          <AlertCircle size={13} />
                        ) : item.established ? (
                          <CheckCircle2 size={13} />
                        ) : (
                          <CircleMinus size={13} />
                        )}{" "}
                        {item.error
                          ? "ERROR"
                          : item.established
                            ? "ESTABLISHED"
                            : "NOT ESTABLISHED"}
                      </span>
                    </div>
                    <div className="result-relation">
                      <span className="relation-type">
                        {item.relation.relationType}
                      </span>
                      <strong>{formatAction(item.relation.action)}</strong>
                    </div>
                    <div className="result-meta">
                      <span>{item.relation.holder}</span>
                      <ChevronRight size={12} />
                      <span>{item.relation.counterparty}</span>
                      <span className="meta-divider">·</span>
                      <span>{item.relation.jurisdiction}</span>
                    </div>
                    {item.error && <p className="result-error">{item.error}</p>}
                  </article>
                ))}
              </div>
              <div className="results-footnote">
                <span className="footnote-icon">i</span> Not established does
                not necessarily mean expressly denied.
              </div>
            </section>
          </div>
        </div>
        <footer className="workspace-footer">
          <span>
            H-KM3 <span className="footer-dot">·</span> LEGAL REASONING
            WORKSPACE
          </span>
          <span>
            BUILT FOR CLARITY <span className="footer-dot">✳</span>
          </span>
        </footer>
      </main>
      {helpOpen && (
        <div className="modal-backdrop" onClick={() => setHelpOpen(false)}>
          <section
            className="help-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="help-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="help-top">
              <div>
                <div className="eyebrow">REFERENCE</div>
                <h2 id="help-title">H-KM3 syntax</h2>
              </div>
              <button
                className="close-button"
                onClick={() => setHelpOpen(false)}
                aria-label="Close syntax guide"
              >
                <X size={18} />
              </button>
            </div>
            <p>
              Define names and jurisdictions on the left. On the right, supply
              observations and ask about relations. Commands run from top to
              bottom.
            </p>
            <div className="help-block">
              <span>DECLARE</span>
              <code>
                {
                  'seller : Agent\ndelivery = atom("deliver-goods", Some(seller))\n\ncontract = Jurisdiction {\n  id = "contract", priority = 1,\n  rules = { Rule { ... } }\n}'
                }
              </code>
            </div>
            <div className="help-block">
              <span>OBSERVE &amp; QUERY</span>
              <code>
                {
                  'observe(delivery, true)\nquery(JuralRelation {\n  type = Duty, action = delivery,\n  holder = seller, counterparty = buyer,\n  jurisdiction = "contract"\n})'
                }
              </code>
            </div>
            <p className="help-note">
              Actions: <code>atom</code>, <code>joint</code>,{" "}
              <code>elective</code>, <code>negate</code>. Conditions:{" "}
              <code>Always</code>, <code>Never</code>,{" "}
              <code>requireAction</code>, <code>requireRelation</code>,{" "}
              <code>and_K</code>, <code>or_K</code>, <code>not_M3</code>. Only
              atomic actions can be observed.
            </p>
            <a
              href="https://github.com/titusng0110/H-KM3-web/blob/main/web/README.md"
              target="_blank"
              rel="noreferrer"
            >
              Read the full syntax guide <ChevronRight size={14} />
            </a>
          </section>
        </div>
      )}
    </div>
  );
}
export default App;
