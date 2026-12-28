/**
 * The first-run cards on the empty canvas (screen spec first-run §1–§3, decision 24): "How do you want to start?"
 * with Import images and, once the project has a model, Import a model to predict. Try example data waits for slice 2
 * and its example dataset. Each card adds its blocks, saves canvas v1 and opens the block screen
 * (`useFirstRunOpen`).
 */
import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Images, Package, type LucideIcon } from "lucide-react";
import { Button } from "../../common/ui/Button";
import type { PipelineBlockType, PipelineDocument } from "../../pipeline/pipelineApi";
import { useProjectModels } from "../../projects/settings/useSettings";
import { FirstRunModelPicker } from "./FirstRunModelPicker";
import { IMPORT_TYPE, PREDICT_TYPE, blockOfType, importStart, modelStart, type FirstRunStart } from "./firstRunStart";

/** Props of {@link FirstRunCards}. */
export interface FirstRunCardsProps {
  projectId: string;
  /** The registered blocks. */
  catalogue: readonly PipelineBlockType[];
  /** The canvas document the cards add to. */
  document: PipelineDocument;
  /** Puts a card's blocks on the canvas, saves it and opens the block screen. */
  onStart: (start: FirstRunStart) => void;
  /** On a phone there is no palette to drag from, so the palette hint is left out (issue 325). */
  phone?: boolean;
}

/** One card: its i18n key under `firstRun`, icon and action. */
interface CardProps {
  id: "import" | "model";
  icon: LucideIcon;
  onClick: () => void;
}

/**
 * One first-run card: its title, what it does and its button.
 * @param props - The card key, icon and action.
 * @returns The card.
 */
function Card({ id, icon: Icon, onClick }: CardProps): ReactNode {
  const { t } = useTranslation();
  return (
    <li className="first-run__card">
      <Icon aria-hidden="true" className="first-run__icon" />
      <h4 className="first-run__card-title">{t(`firstRun.${id}`)}</h4>
      <p className="first-run__card-body">{t(`firstRun.${id}Body`)}</p>
      <Button variant={id === "import" ? "primary" : "secondary"} onClick={onClick}>
        {t(`firstRun.${id}Action`)}
      </Button>
    </li>
  );
}

/**
 * The first-run cards. A card whose block is not registered is left out; the model card also needs a model linked to
 * the project (none, or the list not loaded yet, hides it).
 * @param props - The project, the catalogue, the document, the start action and whether it is a phone.
 * @returns The cards with their title and, off a phone, the palette hint.
 */
export function FirstRunCards({ projectId, catalogue, document, onStart, phone = false }: FirstRunCardsProps): ReactNode {
  const { t } = useTranslation();
  const models = useProjectModels(projectId).data ?? [];
  const [picking, setPicking] = useState(false);
  const titleId = useId();
  const importBlock = blockOfType(catalogue, IMPORT_TYPE);
  const predictBlock = blockOfType(catalogue, PREDICT_TYPE);
  const withModel = importBlock !== undefined && predictBlock !== undefined && models.length > 0;
  const pick = (modelId: string): void => {
    setPicking(false);
    if (importBlock !== undefined && predictBlock !== undefined) {
      onStart(modelStart(document, catalogue, { importBlock, predictBlock }, modelId));
    }
  };
  return (
    <section className="first-run" aria-labelledby={titleId}>
      <h3 id={titleId} className="first-run__title">
        {t("firstRun.title")}
      </h3>
      <ul className="first-run__cards">
        {importBlock !== undefined && <Card id="import" icon={Images} onClick={() => onStart(importStart(document, catalogue, importBlock))} />}
        {withModel && <Card id="model" icon={Package} onClick={() => setPicking(true)} />}
      </ul>
      {!phone && <p className="first-run__hint">{t("firstRun.hint")}</p>}
      <FirstRunModelPicker open={picking} models={models} onPick={pick} onClose={() => setPicking(false)} />
    </section>
  );
}
