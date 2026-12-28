import { useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { CircleAlert, Workflow } from "lucide-react";
import { Button } from "../../../common/ui/Button";
import { EmptyState } from "../../../common/ui/EmptyState";
import type { WorkflowDocument } from "../../../inference-graph/workflowApi";
import { EditorSkeleton } from "../../../inference-graph/EditorSkeleton";
import { starterDocument, useStarters } from "./starters";

/** Key prefix of the Prediction steps texts. */
export const STEPS = "blocks.predict.steps";

/** Props of {@link StepsStarters}. */
export interface StepsStartersProps {
  /** Opens the editor on the document of the chosen starter. */
  onStart: (document: WorkflowDocument) => void;
}

/**
 * The empty state of Prediction steps (stage-predict.md §4.4, issue 142): the project has no saved item graph yet, so it
 * offers the server's templates ("Start from: Blank / One detector / Small objects"); a template this server cannot
 * use is left out, the recommended one is the primary button, and one without a text of its own shows its id. Nothing is saved until the person saves a version in the editor.
 * @param props - What to do with the chosen starter.
 * @returns The empty state.
 */
export function StepsStarters({ onStart }: StepsStartersProps): ReactNode {
  const { t, i18n } = useTranslation();
  const starters = useStarters();
  const labelId = useId();
  if (starters.isPending) {
    return (
      <div aria-busy="true">
        <EditorSkeleton />
      </div>
    );
  }
  if (starters.isError) {
    return <EmptyState icon={CircleAlert} message={t(`${STEPS}.startersError`)} action={<Button onClick={() => void starters.refetch()}>{t("canvas.retry")}</Button>} />;
  }
  const action = (
    <div className="predict-steps__starters" role="group" aria-labelledby={labelId}>
      <span id={labelId}>{t(`${STEPS}.starters`)}</span>
      {starters.data.map((starter) => (
        <Button key={starter.id} variant={starter.recommended ? "primary" : "secondary"} onClick={() => onStart(starterDocument(starter))}>
          {i18n.exists(`${STEPS}.starter.${starter.id}`) ? t(`${STEPS}.starter.${starter.id}`) : starter.id}
        </Button>
      ))}
    </div>
  );
  return <EmptyState icon={Workflow} message={t(`${STEPS}.empty`)} action={action} />;
}
