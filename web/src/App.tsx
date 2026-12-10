import { useEffect, useMemo, useRef, useState } from "react";
import Editor, { type OnMount } from "@monaco-editor/react";
import {
  Activity, AlertCircle, BookOpen, CheckCircle2, CircleMinus, Clock3,
  Code2, GitBranch, RotateCcw, Scale, X, Zap,
} from "lucide-react";
import type { DefinedTDNU } from "hmc-engine";
import { EXAMPLE_RULES } from "./example";
import type { Diagnostic } from "./language";
import { configureLanguage, monaco } from "./monaco";
import { formatAction, formatActionParts, formatRelationParts, statusLabels, type RelationPart } from "./results";
import {
  evaluateWorkspace, prepareWorkspace,
  type ObservationControl, type ObservationSettings, type WildcardGroup,
} from "./workspace";
import "./app.css";

configureLanguage();

const STORAGE_KEY = "hmc-workspace-v2";
const EXAMPLE = { rules: EXAMPLE_RULES, observations: { values: {} } };

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

function readObservationSettings(value: unknown): ObservationSettings {
  const stored = asRecord(value);
  const values: Record<string, boolean> = Object.fromEntries(
    Object.entries(asRecord(stored.values)).filter((entry): entry is [string, boolean] =>
      typeof entry[1] === "boolean"),
  );
  const selectedActors: Record<string, string> = Object.fromEntries(
    Object.entries(asRecord(stored.selectedActors)).filter((entry): entry is [string, string] =>
      typeof entry[1] === "string"),
  );
  return { values, selectedActors };
}

function loadWorkspace(): { rules: string; observations: ObservationSettings } {
  try {
    const saved = asRecord(JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null"));
    if (typeof saved.rules === "string") {
      return { rules: saved.rules, observations: readObservationSettings(saved.observations) };
    }
    const previous = asRecord(JSON.parse(localStorage.getItem("hmc-workspace-v1") ?? "null"));
    if (typeof previous.rules === "string" && previous.rules.trim()) {
      return { rules: previous.rules, observations: { values: {} } };
    }
  } catch {
    /* Storage may be unavailable. */
  }
  return EXAMPLE;
}

const editorOptions: monaco.editor.IStandaloneEditorConstructionOptions = {
  automaticLayout: true,
  minimap: { enabled: false },
  scrollBeyondLastLine: false,
  fontFamily: '"SFMono-Regular", Consolas, "Liberation Mono", monospace',
  fontSize: 13,
  lineHeight: 23,
  lineNumbersMinChars: 3,
  padding: { top: 16, bottom: 18 },
  renderLineHighlight: "line",
  wordWrap: "on",
  ariaLabel: "Rules and jurisdictions",
};

function FormattedParts({ parts }: { parts: readonly RelationPart[] }) {
  return <>{parts.map((part, index) => <span className={`relation-${part.kind}`} key={index}>{part.text}</span>)}</>;
}

function ObservationToggle({
  input,
  onToggle,
}: {
  input: ObservationControl;
  onToggle: (key: string, value: boolean) => void;
}) {
  const { action } = input;
  const label = formatAction(action);

  return (
    <li className="observation-row">
      <div className="observation-details">
        <strong>{action.name}</strong>
        <span className="observation-attribution">
          <span><b>Actor</b> {action.actor}</span>
          <span><b>Grounding</b> {action.grounding}</span>
        </span>
      </div>
      <button
        type="button"
        className="observation-switch"
        role="switch"
        aria-checked={input.occurred}
        aria-label={label}
        onClick={() => onToggle(input.key, !input.occurred)}
      >
        <span className="switch-track" aria-hidden="true" />
        <span>{input.occurred ? "Occurred" : "Absent"}</span>
      </button>
    </li>
  );
}

function WildcardObservations({
  group,
  onToggle,
  onSelectActor,
}: {
  group: WildcardGroup;
  onToggle: (key: string, value: boolean) => void;
  onSelectActor: (key: string, actor: string) => void;
}) {
  return (
    <div className="wildcard-group">
      <div className="wildcard-heading">
        <strong>{group.pattern.name}</strong>
        <span>Anyone · {group.pattern.grounding}</span>
      </div>
      <label className="actor-picker">
        <span>Concrete actor</span>
        <select
          aria-label={`Concrete actor for ${group.pattern.name}`}
          value={group.selectedActor}
          disabled={group.actorChoices.length === 0}
          onChange={event => onSelectActor(group.key, event.target.value)}
        >
          <option value="">{group.actorChoices.length > 0 ? "Select an actor" : "No actors in the rules"}</option>
          {group.actorChoices.map(actor => <option key={actor} value={actor}>{actor}</option>)}
        </select>
      </label>
      {group.observations.length > 0 && (
        <ul className="observation-rows">
          {group.observations.map(input => (
            <ObservationToggle key={input.key} input={input} onToggle={onToggle} />
          ))}
        </ul>
      )}
    </div>
  );
}

const statusIcons = { T: CheckCircle2, D: CircleMinus, N: Clock3 };

function StatusBadge({ status }: { status: DefinedTDNU }) {
  const Icon = statusIcons[status];
  return (
    <span className={`result-badge status-${status.toLowerCase()}`}>
      <Icon size={13} aria-hidden="true" /> {statusLabels[status]}
    </span>
  );
}

function updateMarkers(editor: monaco.editor.IStandaloneCodeEditor, issue?: Diagnostic) {
  const model = editor.getModel();
  if (model === null) return;
  monaco.editor.setModelMarkers(model, "hmc", issue?.line === undefined ? [] : [{
    startLineNumber: issue.line,
    endLineNumber: issue.line,
    startColumn: issue.column ?? 1,
    endColumn: (issue.column ?? 1) + 1,
    message: issue.message,
    severity: monaco.MarkerSeverity.Error,
  }]);
}

function App() {
  const [workspace, setWorkspace] = useState(loadWorkspace);
  const rules = workspace.rules;
  const observations = workspace.observations;
  const plan = useMemo(() => prepareWorkspace(rules), [rules]);
  const result = useMemo(() => evaluateWorkspace(plan, observations), [plan, observations]);
  const editorRef = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const helpRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(workspace));
    } catch {
      /* Editing works without storage. */
    }
  }, [workspace]);

  useEffect(() => {
    if (editorRef.current !== null) updateMarkers(editorRef.current, result.diagnostic);
  }, [result.diagnostic]);

  const mountEditor: OnMount = editor => {
    editorRef.current = editor;
    updateMarkers(editor, result.diagnostic);
  };

  function toggle(key: string, value: boolean) {
    setWorkspace(previous => ({
      ...previous,
      observations: {
        ...previous.observations,
        values: { ...previous.observations.values, [key]: value },
      },
    }));
  }

  function selectActor(key: string, actor: string) {
    setWorkspace(previous => ({
      ...previous,
      observations: {
        ...previous.observations,
        selectedActors: { ...previous.observations.selectedActors, [key]: actor },
      },
    }));
  }

  const snapshot = result.snapshot;
  const relations = snapshot ? [...snapshot] : [];
  const emittedActions = snapshot?.emittedActions ?? [];
  const observationCount = result.concrete.length + result.wildcards.reduce((total, group) => total + group.observations.length, 0);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark"><Scale size={19} strokeWidth={1.8} /></div>
          <h1 className="brand-title">HMC</h1>
        </div>
        <div className="top-actions">
          <span className="live-badge"><Activity size={14} aria-hidden="true" /> Live snapshot</span>
          <span className="top-divider" />
          <button type="button" className="icon-text" onClick={() => helpRef.current?.showModal()}>
            <BookOpen size={15} aria-hidden="true" /> Syntax guide
          </button>
        </div>
      </header>
      <main className="workspace">
        <div className="workspace-grid">
          <section className="panel rules-panel" aria-label="Rules and jurisdiction editor">
            <h2 className="panel-heading">Rules &amp; jurisdictions</h2>
            <div className="filebar">
              <div className="active-file">
                <span className="file-dot" /> <Code2 size={14} aria-hidden="true" /> rules.hmc
                <span className="file-active-line" />
              </div>
              <button
                type="button" className="file-action"
                onClick={() => {
                  if (window.confirm("Replace the rules and observations with the example?")) setWorkspace(EXAMPLE);
                }}
              >
                <RotateCcw size={14} aria-hidden="true" /> Reset example
              </button>
            </div>
            <div className="editor-area">
              <Editor
                path="rules.hmc"
                language="hmc"
                theme="hmc-dark"
                value={rules}
                onChange={value => setWorkspace(previous => ({ ...previous, rules: value ?? "" }))}
                onMount={mountEditor}
                options={editorOptions}
                loading={<div className="editor-loading">Loading editor…</div>}
              />
            </div>
            <div className="panel-footer"><span><span className="status-dot" /> HMC syntax</span><span>Saved in this browser</span></div>
          </section>
          <div className="right-column">
            <section className="panel observations-panel" aria-labelledby="observations-heading">
              <h2 className="panel-heading" id="observations-heading">
                Observations
                {observationCount > 0 && <span className="panel-count">{observationCount} recorded</span>}
              </h2>
              <div className="observations-list">
                {result.concrete.length > 0 && (
                  <ul className="observation-rows">
                    {result.concrete.map(input => <ObservationToggle key={input.key} input={input} onToggle={toggle} />)}
                  </ul>
                )}
                {result.wildcards.map(group => (
                  <WildcardObservations key={group.key} group={group} onToggle={toggle} onSelectActor={selectActor} />
                ))}
                {result.concrete.length === 0 && result.wildcards.length === 0 && (
                  <div className="empty-state">
                    <strong>{result.diagnostic ? "No observation toggles available" : "No external observations required"}</strong>
                  </div>
                )}
              </div>
            </section>
            <section className="panel results-panel" aria-labelledby="results-heading">
              <h2 className="panel-heading" id="results-heading">
                Snapshot results
                {snapshot !== undefined && (
                  <span className="panel-count">
                    {relations.length} {relations.length === 1 ? "relation" : "relations"}
                    {emittedActions.length > 0 && ` · ${emittedActions.length} emitted`}
                  </span>
                )}
              </h2>
              <div className="results-list" aria-live="polite">
                {result.diagnostic && (
                  <div className="diagnostic" role="alert">
                    <AlertCircle size={16} aria-hidden="true" />
                    <div>
                      <strong>{result.diagnostic.code ?? (result.diagnostic.line === undefined ? "Validation" : `Rules · line ${result.diagnostic.line}`)}</strong>
                      <p>{result.diagnostic.message}</p>
                    </div>
                  </div>
                )}
                {snapshot !== undefined && relations.length === 0 && emittedActions.length === 0 && (
                  <div className="empty-state">
                    <GitBranch size={19} aria-hidden="true" />
                    <strong>No defined relations or emitted actions</strong>
                  </div>
                )}
                {relations.length > 0 && (
                  <div className="result-group">
                    <h3>Jural relations</h3>
                    {relations.map(([relation, status]) => (
                      <article className="result-card" key={JSON.stringify(relation)}>
                        <div className="result-top">
                          <span className="result-index">{relation.jurisdiction}</span>
                          <StatusBadge status={status} />
                        </div>
                        <div className="result-relation"><FormattedParts parts={formatRelationParts(relation)} /></div>
                      </article>
                    ))}
                  </div>
                )}
                {emittedActions.length > 0 && (
                  <div className="result-group">
                    <h3>Institutional actions</h3>
                    {emittedActions.map(action => (
                      <article className="result-card" key={JSON.stringify(action)}>
                        <div className="result-top">
                          <span className="result-index emitted-label"><Zap size={13} aria-hidden="true" /> Emitted</span>
                          <StatusBadge status="T" />
                        </div>
                        <div className="result-relation"><FormattedParts parts={formatActionParts(action)} /></div>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      </main>
      <dialog className="help-modal" ref={helpRef} aria-labelledby="help-title">
        <div className="help-top">
          <h2 id="help-title">HMC syntax</h2>
          <button type="button" className="close-button" onClick={() => helpRef.current?.close()} aria-label="Close syntax guide">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <p>Write the rules on the left. Toggle the required facts on the right to update the snapshot.</p>
        <div className="help-block">
          <span>Actions</span>
          <code>{'carrier : Agent = "Freight carrier"\ndelivery = atom("deliver goods", Anyone, World)'}</code>
        </div>
        <p><code>Anyone</code> is an actor pattern. Select a concrete actor from the rules when the observation panel asks who performed the deed. <code>World</code> is a grounding for physical reality or an actor for a natural event.</p>
        <div className="help-block">
          <span>Rules</span>
          <code>{'Rule {\n  priority = 20,\n  condition = requireAction(delivery),\n  conclusion = act(notice)\n}'}</code>
        </div>
        <p>Use <code>rel(relation)</code> to establish a jural relation and <code>act(action)</code> to emit an institutional deed. Conditions use <code>Always</code>, <code>Never</code>, <code>requireAction</code>, <code>requireRelation</code>, <code>and</code>, <code>or</code>, and <code>not</code>.</p>
      </dialog>
    </div>
  );
}

export default App;
