import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { itemImageUrl } from "../../data/dataApi";
import { K } from "../nodeText";
import type { SampleItem } from "./lastSample";
import type { SampleResult } from "./sampleTestApi";

/** Key prefix of the test texts. */
const T = `${K}.test`;

/** Props of {@link SampleOutput}. */
export interface SampleOutputProps {
  item: SampleItem;
  result: SampleResult;
}

/**
 * The output of a finished test on the full image (screen spec §6.3): the Output block's overlay (boxes, labels and
 * masks drawn in image coordinates) with the number of regions; without an Output block, the image itself and a hint.
 * @param props - The tested item and its result.
 * @returns The figure.
 */
export function SampleOutput({ item, result }: SampleOutputProps): ReactNode {
  const { t } = useTranslation();
  const overlay = result.files.overlay;
  const regions = result.report?.regions.length;
  return (
    <figure className="wf-sample-output">
      <img
        className="wf-sample-output__image"
        src={overlay ?? itemImageUrl(item)}
        alt={overlay === undefined ? item.source_name : t(`${T}.overlayAlt`, { name: item.source_name })}
      />
      <figcaption className="wf-sample-output__caption">
        {regions === undefined ? t(`${T}.noOverlay`) : t(`${T}.regions`, { count: regions })}
      </figcaption>
    </figure>
  );
}
