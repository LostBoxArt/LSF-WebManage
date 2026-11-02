import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';

export interface CommandMenuItem {
  id: string;
  group: string;
  label: string;
  description: string;
  keywords?: string[];
}

interface CommandMenuProps {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (commandId: string) => void;
  items: CommandMenuItem[];
}

export const CommandMenu = ({ isOpen, onClose, onSelect, items }: CommandMenuProps) => {
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!isOpen) {
      setQuery('');
      return;
    }

    const down = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, [isOpen, onClose]);

  const filteredGroups = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    const visibleItems = normalizedQuery
      ? items.filter((item) => {
          const haystack = [item.label, item.description, ...(item.keywords || [])].join(' ').toLowerCase();
          return haystack.includes(normalizedQuery);
        })
      : items;

    return visibleItems.reduce<Record<string, CommandMenuItem[]>>((accumulator, item) => {
      accumulator[item.group] = accumulator[item.group] || [];
      accumulator[item.group].push(item);
      return accumulator;
    }, {});
  }, [items, query]);

  if (!isOpen) {
    return null;
  }

  return (
    <div className="dialog-overlay" onClick={onClose}>
      <div className="command-menu" onClick={(event) => event.stopPropagation()}>
        <div className="border-b border-enterprise-700/60 p-4 light:border-slate-200">
          <div className="flex items-center gap-3">
            <Search className="h-4 w-4 text-enterprise-400 light:text-slate-500" />
            <input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search sections and actions"
              className="w-full bg-transparent text-sm text-slate-100 outline-none placeholder:text-slate-500 light:text-slate-900"
            />
          </div>
        </div>

        <div className="max-h-[420px] space-y-4 overflow-y-auto p-4">
          {Object.entries(filteredGroups).length === 0 ? (
            <div className="ops-empty-state">
              <div className="ops-empty-state-title">No commands found</div>
              <p className="ops-empty-state-copy">Try a different search term.</p>
            </div>
          ) : (
            Object.entries(filteredGroups).map(([group, groupItems]) => (
              <div key={group}>
                <div className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 light:text-slate-500">
                  {group}
                </div>
                <div className="space-y-2">
                  {groupItems.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="ops-command-item"
                      onClick={() => {
                        onSelect(item.id);
                        onClose();
                      }}
                    >
                      <div className="ops-command-title">{item.label}</div>
                      <div className="ops-command-description">{item.description}</div>
                    </button>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
