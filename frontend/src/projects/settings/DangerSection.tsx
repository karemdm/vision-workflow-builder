import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useNavigate } from "react-router";
import { Trash2 } from "lucide-react";
import { Button } from "../../common/ui/Button";
import { useToast } from "../../common/ui/ToastContext";
import { pageHref } from "../../navigation/pages";
import type { Project } from "../projectsApi";
import { TrashProjectDialog } from "../TrashProjectDialog";


/** Props of {@link DangerSection}. */
export interface DangerSectionProps {
  project: Project;
}

/**
 * Section Danger zone: Move project to the trash, with the impact dialog and a link to the trash.
 * @param props - The project.
 * @returns The section body.
 */
export function DangerSection({ project }: DangerSectionProps): ReactNode {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  return (
    <div className="settings-form">
      <p className="muted">{t("settings.danger.hint")}</p>
      <div className="settings-danger-actions">
        <Button variant="danger" icon={Trash2} onClick={() => setOpen(true)}>
          {t("settings.danger.trash")}
        </Button>
        <Link className="link" to={pageHref("appSettings", {})}>
          {t("settings.danger.openTrash")}
        </Link>
      </div>
      {open && (
        <TrashProjectDialog
          project={project}
          onClose={() => setOpen(false)}
          onMoved={() => {
            showToast(t("settings.danger.moved", { name: project.name }), "success");
            void navigate("/");
          }}
        />
      )}
    </div>
  );
}
