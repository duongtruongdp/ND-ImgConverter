import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export type DropdownOption<T extends string> = { value: T; label: string; description?: string };

export const Dropdown = <T extends string>({ id, value, options, onChange, label, className = '', triggerClassName = '', selectedLabel, selectedLabelClassName = '', leadingIcon, menuClassName = '' }: { id?: string; value: T; options: DropdownOption<T>[]; onChange: (value: T) => void; label?: string; className?: string; triggerClassName?: string; selectedLabel?: string; selectedLabelClassName?: string; leadingIcon?: ReactNode; menuClassName?: string }) => {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const selected = options.find((option) => option.value === value) ?? options[0];
  useEffect(() => {
    const close = (event: MouseEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close); window.addEventListener('keydown', escape);
    return () => { document.removeEventListener('mousedown', close); window.removeEventListener('keydown', escape); };
  }, []);
  return <div ref={root} id={id} className={`relative ${className}`}>
    <button type="button" aria-haspopup="listbox" aria-expanded={open} aria-label={label} onKeyDown={(event) => { const index = Math.max(0, options.findIndex((option) => option.value === value)); if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); const offset = event.key === 'ArrowDown' ? 1 : -1; onChange(options[(index + offset + options.length) % options.length].value); setOpen(true); } else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); setOpen((current) => !current); } }} onClick={() => setOpen((current) => !current)} className={`theme-surface-control flex items-center gap-2 rounded-lg border px-2 py-1.5 text-[11px] ${triggerClassName}`}>
      {leadingIcon}<span className={`min-w-0 flex-1 truncate whitespace-nowrap text-left ${selectedLabelClassName}`}>{selectedLabel ?? selected?.label}</span><ChevronDown className="h-3 w-3 shrink-0 theme-text-muted" />
    </button>
    {open && <div role="listbox" aria-label={label} className={`theme-surface-elevated absolute left-0 top-full z-40 mt-1 min-w-full overflow-hidden rounded-lg border p-1 shadow-xl ${menuClassName}`}>
      {options.map((option) => <button key={option.value} type="button" role="option" aria-selected={option.value === value} aria-label={option.description ? `${option.label}. ${option.description}` : option.label} onClick={() => { onChange(option.value); setOpen(false); }} className="flex w-full items-center justify-between gap-3 rounded-md px-2 py-1.5 text-left text-[11px] theme-text-secondary hover:bg-blue-500/10 hover:theme-text-primary">
        <span className="min-w-0 whitespace-nowrap"><span className="block">{option.label}</span>{option.description && <span className="theme-text-muted block text-[10px]">{option.description}</span>}</span>{option.value === value && <Check className="h-3 w-3 shrink-0 text-blue-400" />}
      </button>)}
    </div>}
  </div>;
};
