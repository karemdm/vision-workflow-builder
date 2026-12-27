import { useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import "./ImpactDialog.css";

/** What the dialog says about the choice, once its impact is known. */
export interface ImpactBody {
  /** What the choice does, in one sentence, naming what goes with it and its size. */
  summary: string;
  /** What the person can do afterwards, such as restoring from the Trash. */
  recover?: string;
  /** The reason the choice is refused now, with an optional link; disables the button. */
  blocked?: ReactNode;
}

/** Props of {@link ImpactDialog}. */
export interface ImpactDialogProps {
  title: string;
  /** Names the choice and its count ("Move to trash"); the danger button of the dialog. */
  confirmLabel: string;
  onConfirm: () => void;
  onClose: () => void;
  /** True while the impact is read: the button waits. */
  loading: boolean;
  /** The impact as text, or null while it is not known. */
  body: ImpactBody | null;
  /** The translated reason the impact could not be read; shows with a retry. */
  loadError?: string | null;
  onRetry?: () => void;
  /** True while the choice is sent: the button cannot be sent twice. */
  busy?: boolean;
  /** The translated reason the choice itself failed. */
  failure?: string | null;
}

/**
 * The confirmation of a destructive choice that has an impact (docs/design/12-ui-conventions.md section 4): it shows
 * what goes with the choice before asking, focuses Cancel (the safe action), puts the danger button last and keeps
 * it disabled while the impact is read or the choice is refused. Trash, delete for good, delete of run files and
 * Empty the trash use it with their own text.
 * @param props - Texts, the impact once known, and the handlers.
 * @returns The dialog.
 */
export function ImpactDialog({
  title,
  confirmLabel,
  onConfirm,
  onClose,
  loading,
  body,
  loadError = null,
  onRetry,
  busy = false,
  failure = null,
}: ImpactDialogProps): ReactNode {
  const { t } = useTranslation();
  const cancel = useRef<HTMLButtonElement>(null);
  const blocked = body?.blocked !== undefined;
  const footer = (
    <>
      <Button ref={cancel} onClick={onClose}>
        {t("common.cancel")}
      </Button>
      <Button
        variant="danger"
        onClick={() => !busy && onConfirm()}
        disabled={loading || body === null || blocked}
        aria-disabled={busy ? true : undefined}
      >
        {confirmLabel}
      </Button>
    </>
  );
  return (
    <Dialog open onClose={onClose} title={title} initialFocusRef={cancel} footer={footer}>
      <div className="impact" aria-busy={loading}>
        {loading && <p role="status">{t("common.loading")}</p>}
        {loadError !== null && (
          <div role="alert" className="impact__error">
            <p>{loadError}</p>
            {onRetry !== undefined && <Button onClick={onRetry}>{t("common.retry")}</Button>}
          </div>
        )}
        {body !== null && (
          <>
            <p>{body.summary}</p>
            {body.recover !== undefined && <p className="impact__recover">{body.recover}</p>}
            {body.blocked !== undefined && (
              <div role="alert" className="impact__blocked">
                {body.blocked}
              </div>
            )}
          </>
        )}
        {failure !== null && (
          <p role="alert" className="impact__failure">
            {failure}
          </p>
        )}
      </div>
    </Dialog>
  );
}
