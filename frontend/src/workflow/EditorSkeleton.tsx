import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { K } from "./nodeText";

/** Time after which the loading message says it is taking longer than usual (screen spec §3.2). */
export const SLOW_AFTER_MS = 10_000;

/** Rows of the palette skeleton. */
const PALETTE_ROWS = 6;

/** Node rectangles of the canvas skeleton. */
const CANVAS_NODES = 3;

/**
 * The loading state of the editor: placeholder shapes of the toolbar, the palette and three joined nodes, and a polite
 * message that adds "This is taking longer than usual." after 10 s. No spinner.
 * @returns The skeleton.
 */
export function EditorSkeleton(): ReactNode {
  const { t } = useTranslation();
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div className="wf-skeleton">
      <p role="status" className="visually-hidden">
        {slow ? `${t(`${K}.loading`)} ${t(`${K}.loadingSlow`)}` : t(`${K}.loading`)}
      </p>
      <div className="wf-skeleton__toolbar" aria-hidden="true">
        <span className="wf-skeleton__bar wf-skeleton__bar--wide" />
        <span className="wf-skeleton__bar" />
      </div>
      <div className="wf-skeleton__body" aria-hidden="true">
        <div className="wf-skeleton__palette">
          {Array.from({ length: PALETTE_ROWS }, (_, index) => (
            <span key={index} className="wf-skeleton__bar wf-skeleton__bar--row" />
          ))}
        </div>
        <div className="wf-skeleton__canvas">
          {Array.from({ length: CANVAS_NODES }, (_, index) => (
            <span key={index} className="wf-skeleton__node" />
          ))}
        </div>
      </div>
      {slow && (
        <p className="wf-skeleton__slow" aria-hidden="true">
          {t(`${K}.loadingSlow`)}
        </p>
      )}
    </div>
  );
}
