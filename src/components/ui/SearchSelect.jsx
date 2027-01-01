import { useEffect, useId, useRef, useState } from "react";
import { X } from "lucide-react";
import { cn } from "../../utils/cn.js";
import { useClickOutside, useDebounce } from "../../hooks/index.js";
import { useI18n } from "../../i18n/index.jsx";
import { Input } from "./Form.jsx";
import { Button } from "./Button.jsx";
import { Spinner } from "./Feedback.jsx";

/**
 * Choose one row by typing. The search runs on the server, so every record can be
 * found, not only the first page.
 *
 * search(text) → Promise<row[]> · getLabel(row) → text · onChange(row | null)
 */
export function SearchSelect({ id, value, onChange, search, getLabel = (r) => r.name, getHint, placeholder, size = "md", error, disabled, "aria-label": ariaLabel }) {
  const { t } = useI18n();
  const listId = useId();
  const box = useRef(null);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [state, setState] = useState({ rows: [], loading: false, failed: false });
  const debounced = useDebounce(query, 250);
  const searchRef = useRef(search);
  searchRef.current = search;

  useClickOutside(box, () => setOpen(false), open);

  useEffect(() => {
    if (!open) return undefined;
    let current = true;
    setState((s) => ({ ...s, loading: true, failed: false }));
    searchRef
      .current(debounced.trim())
      .then((rows) => current && setState({ rows, loading: false, failed: false }))
      .catch(() => current && setState({ rows: [], loading: false, failed: true }));
    setActive(0);
    return () => {
      current = false;
    };
  }, [debounced, open]);

  const choose = (row) => {
    onChange(row);
    setQuery("");
    setOpen(false);
  };

  const onKeyDown = (e) => {
    if (e.key === "Escape" && open) {
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      setOpen(false);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      setOpen(true);
      const step = e.key === "ArrowDown" ? 1 : -1;
      setActive((i) => Math.max(0, Math.min(state.rows.length - 1, i + step)));
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      if (state.rows[active] && !state.loading) choose(state.rows[active]);
    }
  };

  const text = open ? query : value ? getLabel(value) : "";

  return (
    <div ref={box} className="relative">
      <Input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && state.rows[active] ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        autoComplete="off"
        size={size}
        error={error}
        disabled={disabled}
        value={text}
        placeholder={value ? getLabel(value) : placeholder}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => {
          setOpen(true);
          setQuery(e.target.value);
        }}
        onKeyDown={onKeyDown}
        rightElement={
          value && !disabled ? (
            <Button variant="ghost" size="xs" icon className="h-6 w-6" onClick={() => choose(null)} aria-label={t("common.clear")}>
              <X className="h-3.5 w-3.5" />
            </Button>
          ) : null
        }
      />
      {open && (
        <ul id={listId} role="listbox" className="absolute inset-x-0 top-full z-30 mt-1 max-h-60 overflow-y-auto rounded-md border border-border bg-surface-elevated p-1 shadow-lg">
          {state.loading && state.rows.length === 0 ? (
            <li className="flex justify-center py-4">
              <Spinner size="sm" />
            </li>
          ) : state.rows.length === 0 ? (
            <li className="px-3 py-3 text-sm text-fg-muted">{state.failed ? t("common.couldNotLoad") : t("common.noResults")}</li>
          ) : (
            state.rows.map((row, i) => (
              <li
                key={row.id}
                id={`${listId}-${i}`}
                role="option"
                aria-selected={value?.id === row.id}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(row)}
                className={cn("flex cursor-pointer items-center justify-between gap-3 rounded-md px-3 py-2 text-sm", i === active ? "bg-muted text-fg" : "text-fg-secondary")}
              >
                <span className="min-w-0 truncate">{getLabel(row)}</span>
                {getHint && <span className="shrink-0 text-xs text-fg-muted tabular">{getHint(row)}</span>}
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
