import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react";
import { Button } from "../../common/ui/Button";
import { MAX_NAME_LENGTH } from "../projectsApi";

/** Props of {@link AddClassForm}. */
export interface AddClassFormProps {
  /** Whether a save is running. */
  busy: boolean;
  /** Called with the trimmed name; the form clears itself. */
  onAdd: (name: string) => void;
}

/**
 * The row that adds a class: a name and Add a class (Enter in the name adds too).
 * @param props - The busy flag and the add handler.
 * @returns The form.
 */
export function AddClassForm({ busy, onAdd }: AddClassFormProps): ReactNode {
  const { t } = useTranslation();
  const [name, setName] = useState("");
  return (
    <form
      className="settings-add"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() !== "") {
          onAdd(name.trim());
          setName("");
        }
      }}
    >
      <input
        type="text"
        className="field__input"
        aria-label={t("settings.classes.newLabel")}
        value={name}
        maxLength={MAX_NAME_LENGTH}
        autoComplete="off"
        onChange={(event) => setName(event.target.value)}
      />
      <Button type="submit" icon={Plus} disabled={name.trim() === "" || busy}>
        {t("settings.classes.add")}
      </Button>
    </form>
  );
}
