import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Info, RotateCcw } from "lucide-react";
import { Button } from "../../components/Button";
import { blockHelp } from "../blockCatalog";
import { EditorMoreMenu } from "../EditorMoreMenu";
import { K } from "../nodeText";
import { FieldContext, useFieldControls, type FieldControls } from "./fieldContext";
import { issueText } from "./issueFields";
import type { WorkflowIssue } from "./inspectorApi";
import { ParamEntry } from "./ParamEntry";
import { entryChanged, type FormEntry } from "./paramForm";

/** Selector of the restore banner's first button (Restore), which Go to the banner focuses. */
export const BANNER_RESTORE = ".wf-banner__actions button";

/** Props of {@link ParamsTab}. */
export interface ParamsTabProps {
  controls: FieldControls;
  entries: readonly FormEntry[];
  /** The issues of this block that no field shows. */
  blockIssues: readonly WorkflowIssue[];
  /** Whether the Advanced disclosure is open. */
  advancedOpen: boolean;
  onAdvancedToggle: (open: boolean) => void;
  /** The parameter that flashes after undo or redo brought it back. */
  flash: string | undefined;
  /** Resets every parameter, one undo step. */
  onResetAll: () => void;
}

/** Moves the focus to the Restore button of the draft banner. */
function focusBanner(): void {
  document.querySelector<HTMLElement>(BANNER_RESTORE)?.focus();
}

/**
 * The draft lock note (screen spec §6.1.8): edits wait for the restore banner; Go to the banner focuses Restore.
 * @returns The note.
 */
function LockNote(): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="wf-banner wf-inspector__lock" role="note">
      <Info aria-hidden="true" className="wf-banner__icon" />
      <p>{t(`${K}.inspector.locked`)}</p>
      <Button variant="ghost" onClick={focusBanner}>
        {t(`${K}.inspector.goToBanner`)}
      </Button>
    </div>
  );
}

/**
 * The block issues no field shows, with Show me for those on a port (screen spec §6.1.7).
 * @param props - The issues.
 * @returns The list, or nothing.
 */
function BlockIssues({ issues }: { issues: readonly WorkflowIssue[] }): ReactNode {
  const { t, i18n } = useTranslation();
  const controls = useFieldControls();
  const heading = useId();
  if (issues.length === 0) {
    return null;
  }
  return (
    <section className="wf-inspector__issues" aria-labelledby={heading}>
      <h4 id={heading} className="wf-inspector__issues-title">
        {t(`${K}.inspector.blockIssues`, { count: issues.length })}
      </h4>
      <ul>
        {issues.map((issue, index) => (
          <li key={`${issue.code}-${index}`}>
            <span>{issueText(issue, controls.title, i18n)}</span>
            {typeof issue.port === "string" && (
              <button type="button" className="link" onClick={() => controls.showPort(issue.port ?? "")}>
                {t(`${K}.inspector.showMe`)}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The Params tab (screen spec §6.1.2–6.1.8): the lock note, the block issues, the fields in order, then the
 * Advanced disclosure (closed by default; its summary counts the fields and the changed ones), and a ⋯ menu with
 * Reset all to default. A block with no params says so.
 * @param props - The controls, entries, issues and the Advanced state.
 * @returns The tab panel content.
 */
export function ParamsTab(props: ParamsTabProps): ReactNode {
  const { controls, entries, blockIssues, advancedOpen, onAdvancedToggle, flash, onResetAll } = props;
  const { t } = useTranslation();
  const { node } = controls;
  const main = entries.filter((entry) => !entry.advanced);
  const advanced = entries.filter((entry) => entry.advanced);
  const changed = advanced.filter((entry) => entryChanged(entry, node.params)).length;
  const anyChanged = Object.keys(node.params).length > 0;
  const summary = changed === 0 ? t(`${K}.inspector.advancedCount`, { count: advanced.length }) : t(`${K}.inspector.advancedChanged`, { count: advanced.length, changed });
  return (
    <FieldContext.Provider value={controls}>
      {controls.locked && <LockNote />}
      <BlockIssues issues={blockIssues} />
      {entries.length === 0 ? (
        <div className="wf-inspector__empty">
          <p>{t(`${K}.inspector.noParams`)}</p>
          {node.block !== undefined && <p className="wf-field__help">{blockHelp(node.block, t)}</p>}
        </div>
      ) : (
        <>
          {!controls.frozen && (
            <div className="wf-inspector__menu">
              <EditorMoreMenu
                label={t(`${K}.inspector.more`)}
                inToolbar={false}
                actions={[{ id: "resetAll", label: t(`${K}.inspector.resetAll`), icon: RotateCcw, onSelect: onResetAll, disabled: !anyChanged }]}
              />
            </div>
          )}
          <div className="wf-fields">
            {main.map((entry) => (
              <ParamEntry key={entry.key} entry={entry} flash={flash} />
            ))}
          </div>
          {advanced.length > 0 && (
            <details className="wf-advanced" open={advancedOpen} onToggle={(event) => onAdvancedToggle(event.currentTarget.open)}>
              <summary>{summary}</summary>
              <div className="wf-fields">
                {advanced.map((entry) => (
                  <ParamEntry key={entry.key} entry={entry} flash={flash} />
                ))}
              </div>
            </details>
          )}
        </>
      )}
    </FieldContext.Provider>
  );
}
