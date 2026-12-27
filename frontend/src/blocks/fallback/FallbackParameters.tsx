import type { i18n as I18n } from "i18next";
import { useMemo, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { SlidersHorizontal } from "lucide-react";
import { EmptyState } from "../../common/ui/EmptyState";
import type { ParametersProps } from "../_registry";
import { SchemaField } from "./SchemaField";
import { readFields, type SchemaField as SchemaFieldType } from "./schemaFields";
import "./fallback.css";

/**
 * Picks the label of a parameter: the block's translation when it has one, else the schema's title.
 * @param field - The parameter.
 * @param type - The block type.
 * @param i18n - The i18n instance.
 * @returns The label.
 */
function labelOf(field: SchemaFieldType, type: string, i18n: I18n): string {
  const key = `blocks.${type}.params.${field.name}`;
  return i18n.exists(key) ? i18n.t(key) : field.title;
}

/**
 * The Parameters view of a block without its own UI: a form drawn from the manifest's params JSON schema. Labels
 * come from `blocks.<type>.params.<name>` when the block has a translation, else from the schema's title.
 * @param props - The manifest, current parameters, change handler and disabled flag.
 * @returns The form, or a note when the block has no parameters.
 */
export function FallbackParameters({ manifest, params, onChange, disabled }: ParametersProps): ReactNode {
  const { t, i18n } = useTranslation();
  const fields = useMemo(() => readFields(manifest.params_schema), [manifest.params_schema]);
  if (fields.length === 0) {
    return <EmptyState size="inline" icon={SlidersHorizontal} message={t("blocks.fallback.noParams")} />;
  }
  return (
    <form className="fallback-block__form" onSubmit={(event) => event.preventDefault()} aria-label={t("blocks.fallback.formLabel")}>
      {fields.map((field) => (
        <SchemaField
          key={field.name}
          field={field}
          label={labelOf(field, manifest.type, i18n)}
          value={params[field.name] ?? field.default}
          onValue={(value) => onChange({ ...params, [field.name]: value })}
          disabled={disabled}
        />
      ))}
    </form>
  );
}
