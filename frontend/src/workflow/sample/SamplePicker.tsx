import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button, ButtonLink } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { itemThumbnailUrl, type Item, type Task } from "../../data/dataApi";
import { dataPaths } from "../../data/dataPaths";
import { useItemsPage, useTasksPage } from "../../data/useData";
import { K } from "../nodeText";
import type { SampleItem } from "./lastSample";

/** Key prefix of the test texts. */
const T = `${K}.test`;

/** Props of {@link SamplePicker}. */
export interface SamplePickerProps {
  open: boolean;
  projectId: string;
  /** The item in use, shown checked. */
  current: SampleItem | null;
  onClose: () => void;
  /** Gives the chosen item. */
  onPick: (item: SampleItem) => void;
}

/** Props of {@link TaskItems}. */
interface TaskItemsProps {
  taskId: string;
  chosen: SampleItem | null;
  onChoose: (item: Item) => void;
}

/**
 * The images of one task as radio tiles (arrow keys move between them), a page at a time.
 * @param props - The task, the chosen item and the choice callback.
 * @returns The images and the pager.
 */
function TaskItems({ taskId, chosen, onChoose }: TaskItemsProps): ReactNode {
  const { t } = useTranslation();
  const name = useId();
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const cursor = cursors[cursors.length - 1] ?? null;
  const query = useItemsPage(taskId, cursor, undefined);
  const page = query.data;
  if (query.isError) {
    return (
      <div className="data-alert" role="alert">
        <p>{t(`${T}.picker.loadError`)}</p>
        <Button onClick={() => void query.refetch()}>{t(`${T}.picker.retry`)}</Button>
      </div>
    );
  }
  if (page === undefined) {
    return <p role="status" className="data-muted">{t(`${T}.picker.loading`)}</p>;
  }
  if (page.items.length === 0) {
    return <p className="data-muted">{t(`${T}.picker.empty`)}</p>;
  }
  return (
    <>
      <fieldset className="wf-sample-picker__grid" aria-busy={query.isPlaceholderData}>
        <legend className="visually-hidden">{t(`${T}.picker.items`)}</legend>
        {page.items.map((item) => (
          <label key={item.id} className="item-tile wf-sample-picker__tile">
            <input type="radio" name={name} className="visually-hidden" checked={chosen?.id === item.id} onChange={() => onChoose(item)} />
            <span className="item-tile__picture">
              <img src={itemThumbnailUrl(item, 128)} alt="" loading="lazy" className="item-tile__image" />
            </span>
            <span className="item-tile__name" title={item.source_name}>
              {item.source_name}
            </span>
          </label>
        ))}
      </fieldset>
      <div className="wf-sample-picker__pager">
        <Button variant="ghost" icon={ChevronLeft} disabled={cursors.length < 2} onClick={() => setCursors(cursors.slice(0, -1))}>
          {t(`${T}.picker.previous`)}
        </Button>
        <Button variant="ghost" icon={ChevronRight} disabled={page.next_cursor === null} onClick={() => setCursors([...cursors, page.next_cursor])}>
          {t(`${T}.picker.next`)}
        </Button>
      </div>
    </>
  );
}

/**
 * The task select of the picker.
 * @param props - The tasks, the selected one and the change callback.
 * @returns The labelled select.
 */
function TaskSelect({ tasks, value, onChange }: { tasks: readonly Task[]; value: string; onChange: (id: string) => void }): ReactNode {
  const { t } = useTranslation();
  const id = useId();
  return (
    <div className="data-field">
      <label htmlFor={id}>{t(`${T}.picker.task`)}</label>
      <select id={id} className="select" value={value} onChange={(event) => onChange(event.target.value)}>
        {tasks.map((task) => (
          <option key={task.id} value={task.id}>
            {task.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * The body of the picker: the first page of tasks, then the images of the selected one; without tasks, a link to
 * import images.
 * @param props - The project, the chosen item and the choice callback.
 * @returns The body.
 */
function PickerBody({ projectId, chosen, onChoose }: { projectId: string; chosen: SampleItem | null; onChoose: (item: Item) => void }): ReactNode {
  const { t } = useTranslation();
  const tasks = useTasksPage(projectId, null).data?.items;
  const [taskId, setTaskId] = useState<string | null>(null);
  if (tasks === undefined) {
    return <p role="status" className="data-muted">{t(`${T}.picker.loading`)}</p>;
  }
  const first = tasks[0];
  if (first === undefined) {
    return (
      <div className="wf-sample-picker__empty">
        <p>{t(`${T}.noItems`)}</p>
        <ButtonLink to={dataPaths.import(projectId)}>{t(`${T}.importImages`)}</ButtonLink>
      </div>
    );
  }
  const selected = taskId ?? first.id;
  return (
    <>
      <TaskSelect tasks={tasks} value={selected} onChange={setTaskId} />
      <TaskItems key={selected} taskId={selected} chosen={chosen} onChoose={onChoose} />
    </>
  );
}

/**
 * Pick an image (screen spec §6.3): the images of the project's tasks, one chosen at a time; Cancel · Use this image.
 * @param props - Whether it is open, the project, the item in use and the callbacks.
 * @returns The dialog.
 */
export function SamplePicker({ open, projectId, current, onClose, onPick }: SamplePickerProps): ReactNode {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<SampleItem | null>(current);
  const use = (): void => {
    if (chosen !== null) {
      onPick(chosen);
      onClose();
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t(`${T}.pickButton`)}
      variant="wide"
      primaryAction={{ label: t(`${T}.use`), onClick: use, disabled: chosen === null }}
    >
      <PickerBody projectId={projectId} chosen={chosen} onChoose={(item) => setChosen({ id: item.id, source_name: item.source_name, kind: item.kind, frame_index: item.frame_index })} />
    </Dialog>
  );
}
