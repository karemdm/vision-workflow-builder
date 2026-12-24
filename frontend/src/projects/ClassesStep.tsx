import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "../components/Button";
import { IconButton } from "../components/IconButton";
import { Field } from "./Field";
import { MAX_NAME_LENGTH } from "./projectsApi";
import { classProblems, newClassKey, type WizardDraft } from "./wizardDraft";

/** Props of {@link ClassesStep}. */
export interface ClassesStepProps {
  draft: WizardDraft;
  onChange: (change: Partial<WizardDraft>) => void;
  /** Whether blank and repeated names are flagged (after the first try to move on). */
  showProblems: boolean;
  /** Error from the server about the class list, shown above it. */
  serverError: string | null;
}

/**
 * Step 3: the project's class list. Enter in a row adds a new one below; a new row takes focus.
 * @param props - The draft, the change handler and the errors to show.
 * @returns The step body.
 */
export function ClassesStep({ draft, onChange, showProblems, serverError }: ClassesStepProps): ReactNode {
  const { t } = useTranslation();
  const focusKey = useRef<string | null>(null);
  const addWrap = useRef<HTMLDivElement>(null);
  const problems = classProblems(draft.classes);
  const add = (): void => {
    const key = newClassKey();
    focusKey.current = key;
    onChange({ classes: [...draft.classes, { key, name: "" }] });
  };
  const remove = (key: string): void => {
    onChange({ classes: draft.classes.filter((row) => row.key !== key) });
    addWrap.current?.querySelector("button")?.focus();
  };
  const rename = (key: string, name: string): void =>
    onChange({ classes: draft.classes.map((row) => (row.key === key ? { ...row, name } : row)) });
  const onEnter = (event: KeyboardEvent): void => {
    if (event.key === "Enter") {
      event.preventDefault();
      add();
    }
  };
  return (
    <>
      <p className="muted">{t("wizard.classes.hint")}</p>
      {serverError !== null && (
        <p role="alert" className="field__error">
          {serverError}
        </p>
      )}
      {draft.classes.length === 0 && <p className="muted">{t("wizard.classes.none")}</p>}
      <ul className="class-list">
        {draft.classes.map((row, index) => {
          const problem = problems[index] ?? null;
          return (
            <li key={row.key} className="class-list__row">
              <Field
                label={t("wizard.classes.rowLabel", { number: index + 1 })}
                value={row.name}
                onChange={(name) => rename(row.key, name)}
                error={showProblems && problem !== null ? t(`projects.errors.${problem}`, { max: MAX_NAME_LENGTH }) : null}
                onKeyDown={onEnter}
                inputRef={(element) => {
                  if (element !== null && focusKey.current === row.key) {
                    focusKey.current = null;
                    element.focus();
                  }
                }}
              />
              <IconButton
                label={t("wizard.classes.remove", { name: row.name.trim() === "" ? String(index + 1) : row.name.trim() })}
                icon={Trash2}
                onClick={() => remove(row.key)}
              />
            </li>
          );
        })}
      </ul>
      <div ref={addWrap}>
        <Button icon={Plus} onClick={add}>
          {t("wizard.classes.add")}
        </Button>
      </div>
    </>
  );
}
