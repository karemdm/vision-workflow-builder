import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CircleAlert } from "lucide-react";
import { Button } from "../../common/ui/Button";
import { K } from "../nodeText";
import { fillEmpty, handRows, mappingCounts, matchByName, trimSet, type ClassSet } from "./classSetEdits";
import { messageText, useFieldControls } from "./fieldContext";
import { FieldFrame, fieldIds } from "../../graph/inspector/FieldFrame";
import { CLASS_SET_FIELD } from "./issueFields";
import { MappingTable } from "./MappingTable";
import { sameValue } from "../../graph/inspector/paramValues";
import { classNamer } from "./upstreamClasses";

/**
 * The classes of a Detect block (model-picker spec §5.3–§6, decision D7): the mapping table once the model and the
 * project's classes are known, the status line, the mismatch note (decision Q2) and Match by name; otherwise the
 * stored class set as a read-only list, a skeleton, or the note of the state.
 */

/** M = "mapping" keys. */
const M = `${K}.inspector.mapping`;

/** Rows of the loading skeleton. */
const SKELETON_ROWS = 3;

/**
 * The stored class set as a read-only numbered list (missing model, models not loaded).
 * @param props - The class set.
 * @returns The list.
 */
function ClassSetList({ set }: { set: ClassSet }): ReactNode {
  const { t } = useTranslation();
  const controls = useFieldControls();
  const name = classNamer(controls.classes);
  return (
    <ol className="wf-classes wf-classes--set">
      {set.map((id, index) => (
        <li key={index}>{id === null ? t(`${M}.notUsed`) : name(id)}</li>
      ))}
    </ol>
  );
}

/**
 * Match by name (model-picker spec §5.4), shown when it would change something. When rows mapped by hand would
 * change, a small confirm asks first: Keep mine fills only the empty rows, Replace takes every match. Esc cancels.
 * The result is announced politely.
 * @param props - The model's class names and the class set.
 * @returns The button and the confirm, or nothing.
 */
function MatchByName({ classNames, set }: { classNames: readonly string[]; set: ClassSet }): ReactNode {
  const { t } = useTranslation();
  const controls = useFieldControls();
  const [asking, setAsking] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const matched = matchByName(classNames, controls.classes);
  useEffect(() => {
    if (asking > 0) {
      box.current?.querySelector<HTMLElement>("button")?.focus();
    }
  }, [asking]);
  if (controls.frozen || (asking === 0 && sameValue(matched, trimSet(set)))) {
    return null;
  }
  const apply = (next: ClassSet): void => {
    setAsking(0);
    if (controls.commitClassSet(next, { kind: "matchAll" })) {
      controls.announce(t(`${M}.matched`, { matched: mappingCounts(next, classNames.length).mapped, total: classNames.length }));
    }
  };
  const start = (): void => {
    const hand = handRows(set, matched);
    if (hand === 0) {
      apply(matched);
    } else {
      setAsking(hand);
    }
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.stopPropagation();
      setAsking(0);
    }
  };
  return (
    <div className="wf-mapping__actions">
      <Button variant="secondary" aria-expanded={asking > 0} onClick={start}>
        {t(`${M}.matchByName`)}
      </Button>
      {asking > 0 && (
        // Esc cancels the question; the buttons inside are the controls.
        // eslint-disable-next-line jsx-a11y/no-static-element-interactions
        <div ref={box} className="wf-mapping__confirm" onKeyDown={onKeyDown}>
          <p>{t(`${M}.replaceConfirm`, { count: asking })}</p>
          <Button variant="secondary" onClick={() => apply(fillEmpty(set, matched, classNames.length))}>
            {t(`${M}.keepMine`)}
          </Button>
          <Button variant="primary" onClick={() => apply(matched)}>
            {t(`${M}.replace`)}
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * The heading of the section with the status line (a polite live region, changed by commits only).
 * @param props - The status text, if any.
 * @returns The heading row.
 */
function MappingHeading({ status }: { status?: string }): ReactNode {
  const { t } = useTranslation();
  return (
    <div className="wf-mapping__head">
      <h4 className="wf-field__label">{t(`${M}.heading`)}</h4>
      <p className="wf-mapping__status" role="status">
        {status ?? ""}
      </p>
    </div>
  );
}

/**
 * The body of the section for the current state.
 * @param props - The class set and the id of the section's error.
 * @returns The body.
 */
function MappingBody({ set, errorId }: { set: ClassSet; errorId: string | undefined }): ReactNode {
  const { t } = useTranslation();
  const controls = useFieldControls();
  const { model, classesLoad } = controls;
  const classNames = model.chosen?.class_names ?? [];
  if (model.missing || model.failed) {
    return (
      <>
        <ClassSetList set={set} />
        {model.missing && <p className="wf-field__help">{t(`${M}.missingModelNote`)}</p>}
      </>
    );
  }
  if (model.id === "") {
    return <p className="wf-field__help">{t(`${M}.chooseModelFirst`)}</p>;
  }
  if (classesLoad.failed) {
    return (
      <p className="wf-field__help">
        {t(`${M}.classesLoadError`)}{" "}
        <Button variant="ghost" onClick={classesLoad.retry}>
          {t(`${K}.retry`)}
        </Button>
      </p>
    );
  }
  if (model.chosen === undefined || classesLoad.loading) {
    return (
      <div className="wf-mapping__skeleton" aria-busy="true">
        {Array.from({ length: SKELETON_ROWS }, (_, index) => (
          <div key={index} className="wf-model__skeleton" />
        ))}
      </div>
    );
  }
  return (
    <>
      {(controls.mismatch || set.length > classNames.length) && (
        <div className="wf-mapping__note" role="note">
          <CircleAlert aria-hidden="true" className="wf-mapping__note-icon" />
          <p>{t(`${M}.mismatch`)}</p>
        </div>
      )}
      <MappingTable classNames={classNames} set={set} errorId={errorId} />
      <MatchByName classNames={classNames} set={set} />
    </>
  );
}

/**
 * The classes section of a Detect block; hidden while no model is imported and none is chosen.
 * @param props - Whether the section flashes after undo or redo brought it back.
 * @returns The section, or nothing.
 */
export function ClassMapping({ flashing }: { flashing: boolean }): ReactNode {
  const { t } = useTranslation();
  const controls = useFieldControls();
  const ids = fieldIds(useId());
  const set = controls.node.classSet ?? [];
  const { model } = controls;
  const message = controls.messages.get(CLASS_SET_FIELD);
  if (model.anyImported === false && model.id === "") {
    return null;
  }
  const total = model.chosen?.class_names.length ?? 0;
  const counts = mappingCounts(set, total);
  const ready = model.chosen !== undefined && !controls.classesLoad.loading && !controls.classesLoad.failed;
  const status = !ready ? undefined : counts.notUsed === 0 ? t(`${M}.status`, { mapped: counts.mapped, total }) : t(`${M}.statusNotUsed`, { mapped: counts.mapped, total, count: counts.notUsed });
  return (
    <FieldFrame ids={ids} name={CLASS_SET_FIELD} help={t(`${M}.help`)} error={message === undefined ? undefined : messageText(message, t)} flashing={flashing}>
      <MappingHeading status={status} />
      <MappingBody set={set} errorId={message === undefined ? undefined : ids.error} />
    </FieldFrame>
  );
}
