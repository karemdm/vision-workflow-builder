import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { TemplateCard } from "./TemplateCard";
import { DEFAULT_TEMPLATE, TEMPLATE_IDS, type TemplateId } from "./templates";

/** Props of {@link TemplateStep}. */
export interface TemplateStepProps {
  selected: TemplateId | null;
  onSelect: (id: TemplateId) => void;
}

/**
 * Step 2: eight template cards as one radio group. The choice is kept in the draft only; the server has no template
 * storage yet.
 * @param props - The chosen template and the select handler.
 * @returns The step body.
 */
export function TemplateStep({ selected, onSelect }: TemplateStepProps): ReactNode {
  const { t } = useTranslation();
  return (
    <fieldset className="template-grid-fieldset">
      <legend className="field__hint">{t("wizard.template.notSure", { name: t(`wizard.templates.${DEFAULT_TEMPLATE}.name`) })}</legend>
      <div className="template-grid">
        {TEMPLATE_IDS.map((id) => (
          <TemplateCard key={id} id={id} selected={selected === id} onSelect={onSelect} />
        ))}
      </div>
    </fieldset>
  );
}
