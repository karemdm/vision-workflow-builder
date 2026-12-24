import { Fragment, useId, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import { Badge } from "../components/Badge";
import { DEFAULT_TEMPLATE, TEMPLATE_BLOCKS, type TemplateId } from "./templates";

/** Props of {@link TemplateCard}. */
export interface TemplateCardProps {
  id: TemplateId;
  selected: boolean;
  onSelect: (id: TemplateId) => void;
}

/**
 * One template: a radio button (the whole card is its label), a mini diagram of its blocks, one sentence and the
 * example output.
 * @param props - The template, whether it is chosen and the select handler.
 * @returns The card.
 */
export function TemplateCard({ id, selected, onSelect }: TemplateCardProps): ReactNode {
  const { t } = useTranslation();
  const inputId = useId();
  const descriptionId = `${inputId}-description`;
  const blocks = TEMPLATE_BLOCKS[id];
  return (
    <div className="template-card">
      <input
        id={inputId}
        type="radio"
        name="template"
        className="visually-hidden"
        checked={selected}
        onChange={() => onSelect(id)}
        aria-describedby={descriptionId}
      />
      <label htmlFor={inputId} className="template-card__name">
        {t(`wizard.templates.${id}.name`)}
      </label>
      {id === DEFAULT_TEMPLATE && <Badge tone="info">{t("wizard.template.recommended")}</Badge>}
      <ol className="template-diagram" aria-label={t("wizard.template.blocks")}>
        {blocks.map((block, index) => (
          <Fragment key={`${block}-${index}`}>
            {index > 0 && <ChevronRight aria-hidden="true" className="template-diagram__arrow" />}
            <li className="template-diagram__block">{t(`wizard.blocks.${block}`)}</li>
          </Fragment>
        ))}
      </ol>
      <p id={descriptionId} className="template-card__text">
        {t(`wizard.templates.${id}.summary`)} {t("wizard.template.example", { example: t(`wizard.templates.${id}.example`) })}
      </p>
    </div>
  );
}
