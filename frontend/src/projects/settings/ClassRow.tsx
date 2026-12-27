import { useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Archive, ArrowDown, ArrowUp } from "lucide-react";
import { IconButton } from "../../common/ui/IconButton";
import { MAX_NAME_LENGTH, type ProjectClass } from "../projectsApi";
import { ColourInput } from "./ColourInput";
import { defaultColour } from "./classColour";

/** Props of {@link ClassRow}. */
export interface ClassRowProps {
  item: ProjectClass;
  index: number;
  count: number;
  onRename: (name: string) => void;
  onColour: (colour: string) => void;
  onMove: (step: -1 | 1) => void;
  onArchive: () => void;
}

/**
 * One active class: colour, name (saved when it loses focus), reorder and archive.
 * @param props - The class, its place and the handlers.
 * @returns The list item.
 */
export function ClassRow({ item, index, count, onRename, onColour, onMove, onArchive }: ClassRowProps): ReactNode {
  const { t } = useTranslation();
  const [name, setName] = useState(item.name);
  const sent = useRef(item.name);
  const commit = (): void => {
    const next = name.trim();
    if (next === "") {
      setName(item.name);
      return;
    }
    if (next !== sent.current) {
      sent.current = next;
      onRename(next);
    }
  };
  return (
    <li className="settings-class">
      <ColourInput
        label={t("settings.classes.colour", { name: item.name })}
        value={item.color ?? defaultColour(index)}
        unset={item.color === null}
        onCommit={onColour}
      />
      <input
        type="text"
        className="field__input settings-class__name"
        aria-label={t("settings.classes.nameLabel", { number: index + 1 })}
        value={name}
        maxLength={MAX_NAME_LENGTH}
        autoComplete="off"
        onChange={(event) => setName(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => event.key === "Enter" && commit()}
      />
      <IconButton label={t("settings.classes.moveUp", { name: item.name })} icon={ArrowUp} disabled={index === 0} onClick={() => onMove(-1)} />
      <IconButton
        label={t("settings.classes.moveDown", { name: item.name })}
        icon={ArrowDown}
        disabled={index === count - 1}
        onClick={() => onMove(1)}
      />
      <IconButton label={t("settings.classes.archiveLabel", { name: item.name })} icon={Archive} onClick={onArchive} />
    </li>
  );
}
