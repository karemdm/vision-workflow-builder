import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router";
import { Trash2 } from "lucide-react";
import { formatBytes } from "../../common/format/formatters";
import { Button } from "../../common/ui/Button";
import { CursorPager } from "../../common/ui/CursorPager";
import { EmptyState } from "../../common/ui/EmptyState";
import { useToast } from "../../common/ui/ToastContext";
import { PageHeader } from "../../pages/PageHeader";
import { describeError } from "../apiErrors";
import type { TrashedProject } from "../trashApi";
import { useFocusOnChange } from "../useFocusOnChange";
import { useTrashList, useTrashTotals } from "../useTrash";
import { RestoreDialog } from "./RestoreDialog";
import { TrashBar } from "./TrashBar";
import { DeleteForGoodDialog, EmptyTrashDialog } from "./TrashDialogs";
import { TrashRow } from "./TrashRow";
import { useTrashActions } from "./useTrashActions";

/** Query parameter that holds the cursor of the Trash list. */
export const TRASH_CURSOR = "cursor";

/**
 * The Trash (screen spec docs/design/screens/home.md section 4.6): the projects moved to the trash with their
 * sizes. Restore brings one back (asking for a new name when its own is taken), Delete for good and Empty the
 * trash ask first and say the size that is freed; the server refuses them while any activity runs.
 * @returns The screen.
 */
export function TrashPage(): ReactNode {
  const { t, i18n } = useTranslation();
  const { showToast } = useToast();
  const [params] = useSearchParams();
  const cursor = params.get(TRASH_CURSOR);
  const list = useTrashList(cursor);
  const totals = useTrashTotals();
  const actions = useTrashActions();
  const [purging, setPurging] = useState<TrashedProject | null>(null);
  const [emptying, setEmptying] = useState(false);
  const headingRef = useFocusOnChange<HTMLHeadingElement>(cursor);
  const page = list.data;
  const rows = page?.items ?? [];
  const afterRemoval = (): void => headingRef.current?.focus();
  return (
    <div className="page">
      <PageHeader title={t("trash.title")} purpose={t("trash.purpose")} />
      <TrashBar totals={totals.data} onEmpty={() => setEmptying(true)} />
      <h2 ref={headingRef} tabIndex={-1} className="visually-hidden">
        {t("trash.listHeading")}
      </h2>
      {list.isPending && <p role="status">{t("common.loading")}</p>}
      {list.isError && (
        <div role="alert" className="notice notice--danger">
          <p>{describeError(list.error, t, "trash").message}</p>
          <Button onClick={() => void list.refetch()}>{t("common.retry")}</Button>
        </div>
      )}
      {page !== undefined && rows.length > 0 && (
        <ul className="trash-list" aria-busy={list.isPlaceholderData}>
          {rows.map((project) => (
            <TrashRow
              key={project.id}
              project={project}
              restoring={actions.restoringId === project.id}
              onRestore={actions.restore}
              onDelete={setPurging}
            />
          ))}
        </ul>
      )}
      {page !== undefined && rows.length === 0 && cursor === null && (
        <EmptyState icon={Trash2} size="inline" message={t("trash.none")} />
      )}
      <CursorPager label={t("trash.pages")} param={TRASH_CURSOR} cursor={cursor} query={list} />
      {actions.clash !== null && (
        <RestoreDialog
          project={actions.clash.project}
          suggestion={actions.clash.suggestion}
          onClose={actions.closeClash}
          onRestored={(name) => {
            actions.announceRestored(name);
            afterRemoval();
          }}
        />
      )}
      {purging !== null && (
        <DeleteForGoodDialog
          project={purging}
          onClose={() => setPurging(null)}
          onDeleted={(project) => {
            showToast(t("trash.purge.done", { name: project.name }), "success");
            afterRemoval();
          }}
        />
      )}
      {emptying && (
        <EmptyTrashDialog
          onClose={() => setEmptying(false)}
          onEmptied={(bytes) => {
            showToast(t("trash.empty.done", { size: formatBytes(bytes, i18n.language) }), "success");
            afterRemoval();
          }}
        />
      )}
    </div>
  );
}
