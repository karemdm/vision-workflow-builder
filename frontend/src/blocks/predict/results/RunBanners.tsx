import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { isFinalStatus, type Activity, type ActivityStatus } from "../../../activity/activityApi";
import { STATUS_ICONS, type StatusTone } from "../../../common/ui/Badge";
import { runFacts } from "../../../predict/predictApi";
import { durationText, finishedOf } from "./runDetailText";
import type { RunSummary } from "./runResultsApi";

/** Props of {@link RunBanners}. */
export interface RunBannersProps {
  run: Activity;
  summary: RunSummary | undefined;
}

/**
 * A banner in a status tone, with the icon of the tone so colour is never the only cue.
 * @param props - The tone, whether it interrupts (alert) and the text.
 * @returns The banner.
 */
function Banner({ tone, alert = false, children }: { tone: StatusTone; alert?: boolean; children: ReactNode }): ReactNode {
  const Icon = STATUS_ICONS[tone];
  return (
    <div className={`predict-banner predict-banner--${tone}`} role={alert ? "alert" : "status"}>
      <Icon aria-hidden="true" className="predict-banner__icon" />
      <p>{children}</p>
    </div>
  );
}

/**
 * Tells whether the run finished while this page was open: its status went from waiting or running to done.
 * @param status - The current status.
 * @returns True once it just finished.
 */
function useJustFinished(status: ActivityStatus): boolean {
  const first = useRef(status);
  const [finished, setFinished] = useState(false);
  useEffect(() => {
    if (status === "done" && !isFinalStatus(first.current)) {
      setFinished(true);
    }
    first.current = status;
  }, [status]);
  return finished && status === "done";
}

/**
 * The banners of the states of a run (screen spec §7): stopped (results kept), interrupted (the server stopped),
 * failed (with the message; results already written stay browsable) and, only when it finished on this page, done.
 * The actions are in the run header, next to the progress.
 * @param props - The run and its counts.
 * @returns The banner of the state, or nothing.
 */
export function RunBanners({ run, summary }: RunBannersProps): ReactNode {
  const { t } = useTranslation();
  const justFinished = useJustFinished(run.status);
  const facts = runFacts(run);
  const done = summary === undefined ? facts.finished : finishedOf(summary);
  switch (run.status) {
    case "cancelled":
      return <Banner tone="info">{t("predict.stoppedBanner", { done })}</Banner>;
    case "interrupted":
      return <Banner tone="warning">{t("predict.interruptedBanner", { done })}</Banner>;
    case "failed":
      return (
        <Banner tone="danger" alert>
          {facts.errorMessage === null
            ? t("predict.failedBanner")
            : t("predict.failedBannerMessage", { message: facts.errorMessage })}
        </Banner>
      );
    case "done": {
      if (!justFinished) {
        return null;
      }
      const took = Date.parse(run.updated_at) - Date.parse(run.created_at);
      return (
        <Banner tone="success">
          {t("predict.finishedBanner", { count: summary?.total ?? facts.total, duration: durationText(took, t) })}
        </Banner>
      );
    }
    default:
      return null;
  }
}
