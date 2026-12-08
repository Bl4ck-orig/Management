import { Check, ChevronDown } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { colorVars } from '../lib/colors';
import type { Project } from '../lib/types';
import { cx } from '../lib/util';
import { useDismiss } from './common';

/**
 * Which list (project) something goes to: a button with the chosen list's dot and name; a tap opens the lists to pick
 * from. Used where new things are added – the add field of "Alle" in the Taskboard, new tasks in the Kalender.
 * `up`: opens upwards (at the bottom of a column); `end`: grows to the left (near the right edge).
 */
export function ListChoice({
  lists,
  chosen,
  onChoose,
  up = false,
  end = false,
  label = 'Liste',
}: {
  lists: Project[];
  chosen: Project;
  onChoose: (projectId: string) => void;
  up?: boolean;
  end?: boolean;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, root);

  return (
    <div className="list-choice" ref={root}>
      <button
        type="button"
        className="list-choice-btn"
        style={colorVars(chosen.color)}
        aria-label={`${label}: ${chosen.name}`}
        title="Liste wählen"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="list-dot" aria-hidden="true" />
        <span className="list-choice-name">{chosen.name}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div className={cx('menu-pop list-choice-menu', up && 'is-up', end && 'is-end')} role="menu" aria-label={label}>
          {lists.map((project) => (
            <button
              key={project.id}
              type="button"
              role="menuitemradio"
              aria-checked={project.id === chosen.id}
              className="menu-item"
              style={colorVars(project.color)}
              onClick={() => {
                setOpen(false);
                onChoose(project.id);
              }}
            >
              <span className="list-dot" aria-hidden="true" />
              <span className="list-choice-item">{project.name}</span>
              {project.id === chosen.id && <Check size={16} className="menu-item-meta" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
