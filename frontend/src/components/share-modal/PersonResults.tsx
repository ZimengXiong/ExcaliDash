import { Plus } from "lucide-react";
import { UserAvatar } from "../UserAvatar";

type Person = { id: string; name: string; email: string };

type PersonResultsProps<T extends Person> = {
  people: T[];
  onPick: (person: T) => void;
  hint?: (person: T) => string;
};

export const PersonResults = <T extends Person>({
  people,
  onPick,
  hint,
}: PersonResultsProps<T>) => {
  if (people.length === 0) return null;
  return (
    <div className="ui-menu custom-scrollbar mt-2 max-h-56 overflow-y-auto">
      {people.map((person) => (
        <button
          key={person.id}
          type="button"
          onClick={() => onPick(person)}
          className="ui-menu-item gap-3"
        >
          <UserAvatar name={person.name} size="sm" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-semibold text-slate-800 dark:text-neutral-100">
              {person.name}
            </div>
            <div className="truncate text-xs font-medium text-slate-500 dark:text-neutral-400">
              {person.email}
            </div>
          </div>
          <Plus size={16} strokeWidth={2.5} className="shrink-0" />
          {hint ? <span className="sr-only">{hint(person)}</span> : null}
        </button>
      ))}
    </div>
  );
};
