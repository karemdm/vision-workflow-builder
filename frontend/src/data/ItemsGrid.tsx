import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useLocation, useSearchParams } from "react-router";
import { Film, Image as ImageIcon, X } from "lucide-react";
import { Button, ButtonLink } from "../components/Button";
import { CursorPager, isStaleCursor } from "./CursorPager";
import { itemImageUrl, type Item } from "./dataApi";
import { ITEMS_CURSOR, JOB_PARAM, patchSearch } from "./dataParams";
import { useItemsPage } from "./useData";

/** Props of {@link ItemTile}. */
export interface ItemTileProps {
  item: Item;
}

/**
 * One item as a tile: its image when the server provides one, otherwise a neutral placeholder; always the name and
 * the kind, so the tile means the same with or without a picture.
 * @param props - The item.
 * @returns The list item.
 */
export function ItemTile({ item }: ItemTileProps): ReactNode {
  const { t } = useTranslation();
  const url = itemImageUrl(item);
  const Icon = item.kind === "frame" ? Film : ImageIcon;
  return (
    <li className="item-tile">
      <div className="item-tile__picture">
        {url === null ? (
          <Icon aria-hidden="true" className="item-tile__placeholder" />
        ) : (
          <img src={url} alt="" loading="lazy" className="item-tile__image" />
        )}
      </div>
      <p className="item-tile__name" title={item.source_name}>
        {item.source_name}
      </p>
      <p className="item-tile__meta">
        {t(`data.items.kinds.${item.kind}`)}
        {item.frame_index !== null && ` · ${t("data.items.frameIndex", { index: item.frame_index })}`}
      </p>
    </li>
  );
}

/** Props of {@link ItemsGrid}. */
export interface ItemsGridProps {
  taskId: string;
}

/**
 * The items of a task as a paginated grid (cursor and job filter in the URL).
 * @param props - The task.
 * @returns The section.
 */
export function ItemsGrid({ taskId }: ItemsGridProps): ReactNode {
  const { t } = useTranslation();
  const { search } = useLocation();
  const [params] = useSearchParams();
  const cursor = params.get(ITEMS_CURSOR);
  const jobId = params.get(JOB_PARAM) ?? undefined;
  const query = useItemsPage(taskId, cursor, jobId);
  const page = query.data;
  const busy = query.isPending || query.isPlaceholderData;
  return (
    <section className="data-section" aria-labelledby="task-items-title" aria-busy={busy}>
      <h2 id="task-items-title" className="data-section__title">
        {t("data.items.title")}
      </h2>
      {jobId !== undefined && (
        <p className="data-chip">
          {t("data.items.filteredByJob")}
          <ButtonLink variant="ghost" icon={X} to={{ search: patchSearch(search, { [JOB_PARAM]: null, [ITEMS_CURSOR]: null }) }}>
            {t("data.items.clearJob")}
          </ButtonLink>
        </p>
      )}
      {query.isPending && (
        <p role="status" className="data-muted">
          {t("data.loading")}
        </p>
      )}
      {query.isError && !isStaleCursor(cursor, query) && (
        <div className="data-alert" role="alert">
          <p>{t("data.items.loadError")}</p>
          <Button onClick={() => void query.refetch()}>{t("data.retry")}</Button>
        </div>
      )}
      {page !== undefined && page.items.length === 0 && <p className="data-muted">{t("data.items.empty")}</p>}
      {page !== undefined && page.items.length > 0 && (
        <ul className="item-grid" aria-label={t("data.items.title")}>
          {page.items.map((item) => (
            <ItemTile key={item.id} item={item} />
          ))}
        </ul>
      )}
      <CursorPager label={t("data.items.pager")} param={ITEMS_CURSOR} cursor={cursor} query={query} />
    </section>
  );
}
