import { createElement, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { Button } from "../common/ui/Button";
import { STATUS_ICONS } from "../common/ui/Badge";
import type { CanvasIssues } from "./useCanvasIssues";

/** Props of {@link CanvasIssueStrip}. */
export interface CanvasIssueStripProps {
  found: CanvasIssues;
  /** Selects a block and moves the focus to it (Show me). */
  onShow: (node: string) => void;
  /** Says the new count in the live region when it changes. */
  announce: (message: string) => void;
}

/**
 * The count line of the strip: "1 issue · 2 warnings", leaving out a kind with none.
 * @param found - The entries and their counts.
 * @param t - The translation function.
 * @returns The text, empty when there is nothing.
 */
export function issueSummary(found: Pick<CanvasIssues, "errors" | "warnings">, t: TFunction): string {
  return [
    found.errors > 0 ? t("canvas.check.issues", { count: found.errors }) : "",
    found.warnings > 0 ? t("canvas.check.warnings", { count: found.warnings }) : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Wait before the new count is said, so it follows the sentence of the edit that changed it, in ms. */
export const COUNT_ANNOUNCE_DELAY_MS = 1000;

/**
 * Says the count of the strip when it changes (screen spec §8.4: "2 issues" only when the count changes), not when
 * the canvas opens. It waits a moment, so the edit's own sentence ("Added Import.") is heard first.
 * @param summary - The count line.
 * @param announce - The live region.
 * @param t - The translation function.
 */
function useCountAnnouncement(summary: string, announce: (message: string) => void, t: TFunction): void {
  const last = useRef(summary);
  const say = useRef(announce);
  useEffect(() => {
    say.current = announce;
  });
  useEffect(() => {
    if (summary === last.current) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      last.current = summary;
      say.current(summary === "" ? t("canvas.check.clear") : summary);
    }, COUNT_ANNOUNCE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [summary, t]);
}

/**
 * The validation strip above the canvas (screen spec §7.1, §4.1): the count of graph issues, which stop a save, and
 * of warnings, which only stop a block from running, and on request the list with Show me for each block. Nothing
 * shows while there is nothing to fix.
 * @param props - The entries, the Show me action and the live region.
 * @returns The strip, or nothing.
 */
export function CanvasIssueStrip({ found, onShow, announce }: CanvasIssueStripProps): ReactNode {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const id = useId();
  const summary = issueSummary(found, t);
  useCountAnnouncement(summary, announce, t);
  if (found.issues.length === 0) {
    return null;
  }
  const tone = found.errors > 0 ? "danger" : "warning";
  return (
    <section className="canvas-issues" data-tone={tone} aria-label={t("canvas.check.region")}>
      <div className="canvas-issues__head">
        {createElement(STATUS_ICONS[tone], { "aria-hidden": true, className: "canvas-issues__icon" })}
        <p className="canvas-issues__summary">{summary}</p>
        <Button variant="ghost" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          {t(open ? "canvas.check.hide" : "canvas.check.show")}
        </Button>
      </div>
      {open && (
        <div id={id} className="canvas-issues__body">
          <p className="canvas-issues__hint">{t(found.errors > 0 ? "canvas.check.hintErrors" : "canvas.check.hintWarnings")}</p>
          <ul className="canvas-issues__list">
            {found.issues.map((issue) => (
              <li key={issue.key} className="canvas-issues__item" data-severity={issue.severity}>
                {createElement(STATUS_ICONS[issue.severity === "error" ? "danger" : "warning"], { "aria-hidden": true, className: "canvas-issues__icon" })}
                <span className="canvas-issues__text">
                  <span className="visually-hidden">{t(issue.severity === "error" ? "canvas.check.error" : "canvas.check.warning")}</span>
                  {issue.text}
                </span>
                {issue.node !== undefined && (
                  <Button variant="ghost" onClick={() => issue.node !== undefined && onShow(issue.node)}>
                    {t("canvas.check.showMe")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
