import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown, ChevronUp, Play, RotateCw, Square } from "lucide-react";
import { Badge } from "../../components/Badge";
import { Button } from "../../components/Button";
import { IconButton } from "../../components/IconButton";
import { itemThumbnailUrl } from "../../data/dataApi";
import { K, titlesOf } from "../nodeText";
import type { GraphEditor } from "../useGraphEditor";
import { SampleOutput } from "./SampleOutput";
import { SamplePicker } from "./SamplePicker";
import { sampleMessage } from "./sampleMessages";
import { stepsOf, type TestPhase } from "./sampleSteps";
import { StepList } from "./StepList";
import { runnableText, useSampleTest, type SampleTest } from "./useSampleTest";

/** Key prefix of the test texts. */
const T = `${K}.test`;

/** Phases during which the test can be cancelled. */
const LIVE: readonly TestPhase[] = ["starting", "queued", "running"];

/** Props of {@link SampleTestPanel}. */
export interface SampleTestPanelProps {
  editor: GraphEditor;
  projectId: string;
  /** The saved version the draft started from. */
  base: number | null;
}

/** Props of {@link StripAction}. */
interface StripActionProps {
  test: SampleTest;
  onRun: () => void;
}

/**
 * The one primary button of the strip: Run test, Run again, or Cancel while the test runs.
 * @param props - The test and the run callback.
 * @returns The button, or nothing before an image is picked.
 */
function StripAction({ test, onRun }: StripActionProps): ReactNode {
  const { t } = useTranslation();
  if (LIVE.includes(test.phase)) {
    return (
      <Button icon={Square} onClick={test.cancel} disabled={test.phase === "starting"}>
        {t(`${T}.cancel`)}
      </Button>
    );
  }
  if (test.item === null) {
    return null;
  }
  const again = test.tested !== null;
  return (
    <Button variant="primary" icon={again ? RotateCw : Play} onClick={onRun}>
      {t(again ? `${T}.runAgain` : `${T}.run`)}
    </Button>
  );
}

/**
 * The picked image (thumbnail, name, Change image) or the prompt to pick one.
 * @param props - The test and the picker opener.
 * @returns The item part of the strip.
 */
function StripItem({ test, onPick }: { test: SampleTest; onPick: () => void }): ReactNode {
  const { t } = useTranslation();
  const { item } = test;
  if (item === null) {
    return <Button onClick={onPick}>{t(`${T}.pickButton`)}</Button>;
  }
  return (
    <div className="wf-sample__item">
      <img className="wf-sample__thumb" src={itemThumbnailUrl(item, 128)} alt="" />
      <span className="wf-sample__name" title={item.source_name}>
        {item.source_name}
      </span>
      <Button variant="ghost" onClick={onPick} disabled={LIVE.includes(test.phase)}>
        {t(`${T}.change`)}
      </Button>
    </div>
  );
}

/**
 * The test on a sample (issue #64, screen spec §3.10 and §6.3): a collapsible panel under the canvas with the picked
 * image, Run test, the status sentence (a polite live region), the blocks in run order with their status and time,
 * and the output drawn on the full image. Any edit to what runs marks the shown test "Out of date"; the results stay,
 * dimmed. The draft is tested as it is: no version is saved.
 * @param props - The graph editor, the project and the version the draft started from.
 * @returns The panel.
 */
export function SampleTestPanel({ editor, projectId, base }: SampleTestPanelProps): ReactNode {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const [open, setOpen] = useState(true);
  const [picking, setPicking] = useState(false);
  const test = useSampleTest(projectId, base);
  const titles = titlesOf(editor.graph.nodes, t);
  const order = editor.graph.nodes.map((node) => node.id);
  const steps = stepsOf(order, editor.document.edges, test.phase, test.result);
  const stale = test.tested !== null && !LIVE.includes(test.phase) && runnableText(test.tested.document) !== runnableText(editor.document);
  const message = sampleMessage({ phase: test.phase, hasItem: test.item !== null, activity: test.activity, result: test.result, startError: test.startError, titles }, t, i18n.language);
  const select = (node: string): void => editor.setSelection({ nodes: new Set([node]), edges: new Set() });
  return (
    <section className="wf-sample" aria-labelledby={titleId}>
      <div className="wf-sample__head">
        <h2 id={titleId} className="wf-sample__title">
          {t(`${T}.title`)}
        </h2>
        {stale && <Badge tone="warning">{t(`${T}.outOfDateBadge`)}</Badge>}
        <IconButton label={t(open ? `${T}.hide` : `${T}.show`)} icon={open ? ChevronDown : ChevronUp} aria-expanded={open} onClick={() => setOpen(!open)} />
      </div>
      <div className="wf-sample__body" hidden={!open}>
        <div className="wf-sample__strip">
          <StripItem test={test} onPick={() => setPicking(true)} />
          <p className="wf-sample__message" role="status">
            {message}
            {stale && ` ${t(`${T}.outOfDate`)}`}
          </p>
          <StripAction test={test} onRun={() => test.run(editor.document)} />
        </div>
        <div className={stale ? "wf-sample__results wf-sample__results--stale" : "wf-sample__results"}>
          {test.phase !== "idle" && test.tested !== null && <StepList steps={steps} titles={titles} failedNode={test.result?.result.error?.node ?? null} onSelect={select} />}
          {test.result !== undefined && test.tested !== null && <SampleOutput item={test.tested.item} result={test.result} />}
        </div>
      </div>
      {picking && <SamplePicker open projectId={projectId} current={test.item} onClose={() => setPicking(false)} onPick={test.pick} />}
    </section>
  );
}
