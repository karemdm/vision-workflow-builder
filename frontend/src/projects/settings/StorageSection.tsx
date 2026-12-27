import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatBytes } from "../../common/format/formatters";
import { describeSettingsError } from "./settingsErrors";
import { useStorage } from "./useSettings";

/** Props of {@link StorageSection}. */
export interface StorageSectionProps {
  projectId: string;
}

/**
 * Section Storage: what the project's files take, in total and by kind.
 * @param props - The project id.
 * @returns The section body.
 */
export function StorageSection({ projectId }: StorageSectionProps): ReactNode {
  const { t, i18n } = useTranslation();
  const storage = useStorage(projectId);
  if (storage.isPending) {
    return <p className="muted">{t("settings.loading")}</p>;
  }
  if (storage.isError) {
    return <p role="alert" className="field__error">{describeSettingsError(storage.error, t)}</p>;
  }
  const { bytes_input: input, bytes_output: output, bytes_tmp: tmp, bytes_items: items } = storage.data;
  const rows: [string, number][] = [
    [t("settings.storage.items"), items],
    [t("settings.storage.input"), input],
    [t("settings.storage.output"), output],
    [t("settings.storage.tmp"), tmp],
  ];
  return (
    <div className="settings-form">
      <p className="muted">{t("settings.storage.hint")}</p>
      <dl className="settings-facts">
        {rows.map(([label, bytes]) => (
          <div key={label} className="settings-facts__row">
            <dt>{label}</dt>
            <dd>{formatBytes(bytes, i18n.language)}</dd>
          </div>
        ))}
        <div className="settings-facts__row settings-facts__row--total">
          <dt>{t("settings.storage.total")}</dt>
          <dd>{formatBytes(input + output + tmp + items, i18n.language)}</dd>
        </div>
      </dl>
    </div>
  );
}
