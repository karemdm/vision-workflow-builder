import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Trash2 } from "lucide-react";
import { ButtonLink } from "../../common/ui/Button";
import { TRASH_PATH } from "../trash/trashPath";
import { useTrashCount } from "../useTrash";

/**
 * The "Trash (3)" link of the Home title row; it shows only while the trash holds something (home.md section 4.1).
 * @returns The link, or nothing.
 */
export function TrashLink(): ReactNode {
  const { t } = useTranslation();
  const count = useTrashCount().data?.total ?? 0;
  return count > 0 ? (
    <ButtonLink variant="ghost" icon={Trash2} to={TRASH_PATH}>
      {t("home.trashLink", { count })}
    </ButtonLink>
  ) : null;
}
