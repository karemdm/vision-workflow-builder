import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowLeft, Trash2 } from "lucide-react";
import { formatBytes } from "../../common/format/formatters";
import { Button, ButtonLink } from "../../common/ui/Button";
import type { TrashTotals } from "../trashApi";

/** Props of {@link TrashBar}. */
export interface TrashBarProps {
  /** What the trash holds, or undefined while it is added up. */
  totals: TrashTotals | undefined;
  onEmpty: () => void;
}

/**
 * The line above the Trash list: the way back to Projects, how many projects and bytes the trash holds, and Empty
 * the trash (only while something is in it).
 * @param props - The totals and the Empty handler.
 * @returns The bar.
 */
export function TrashBar({ totals, onEmpty }: TrashBarProps): ReactNode {
  const { t, i18n } = useTranslation();
  return (
    <div className="trash-bar">
      <ButtonLink variant="ghost" icon={ArrowLeft} to="/">
        {t("trash.back")}
      </ButtonLink>
      {totals !== undefined && totals.count > 0 && (
        <>
          <p className="trash-bar__summary" role="status">
            {t("trash.summary", { count: totals.count, size: formatBytes(totals.bytes, i18n.language) })}
          </p>
          <Button variant="danger" icon={Trash2} onClick={onEmpty}>
            {t("trash.empty.button")}
          </Button>
        </>
      )}
    </div>
  );
}
