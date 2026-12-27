import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { useProjectId } from "../../navigation/useProjectId";
import { PageHeader } from "../../pages/PageHeader";
import { useProject } from "../useProjects";
import { ClassesSection } from "./ClassesSection";
import { DangerSection } from "./DangerSection";
import { GeneralSection } from "./GeneralSection";
import { ModelsSection } from "./ModelsSection";
import { SettingsNav } from "./SettingsNav";
import { StorageSection } from "./StorageSection";
import { SETTINGS_SECTIONS, type SettingsSectionId } from "./settingsSections";
import { describeSettingsError } from "./settingsErrors";
import { useActiveSection } from "./useActiveSection";
import type { Project } from "../projectsApi";

/**
 * Picks the body of one section.
 * @param id - The section.
 * @param project - The project.
 * @returns The body.
 */
function sectionBody(id: SettingsSectionId, project: Project): ReactNode {
  switch (id) {
    case "general":
      return <GeneralSection project={project} />;
    case "classes":
      return <ClassesSection projectId={project.id} />;
    case "models":
      return <ModelsSection projectId={project.id} />;
    case "storage":
      return <StorageSection projectId={project.id} />;
    case "danger":
      return <DangerSection project={project} />;
  }
}

/**
 * The Project settings page (`/p/:pid/settings`): the list of sections and the forms, one section per anchor.
 * @returns The screen.
 */
export function SettingsPage(): ReactNode {
  const { t } = useTranslation();
  const projectId = useProjectId() ?? "";
  const { hash } = useLocation();
  const project = useProject(projectId);
  const [current, setCurrent] = useActiveSection(hash);
  return (
    <div className="page settings-page">
      <PageHeader title={t("settings.title")} purpose={t("settings.purpose")} />
      {project.isPending && <p className="muted">{t("settings.loading")}</p>}
      {project.isError && (
        <p role="alert" className="field__error">
          {describeSettingsError(project.error, t)}
        </p>
      )}
      {project.data !== undefined && (
        <div className="settings-layout">
          <SettingsNav current={current} onChoose={setCurrent} />
          <div className="settings-content">
            {SETTINGS_SECTIONS.map((id) => (
              <section key={id} id={id} aria-labelledby={`${id}-title`} className={id === "danger" ? "settings-section settings-section--danger" : "settings-section"}>
                <h2 id={`${id}-title`} className="settings-section__title">
                  {t(`settings.sections.${id}`)}
                </h2>
                {sectionBody(id, project.data)}
              </section>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
