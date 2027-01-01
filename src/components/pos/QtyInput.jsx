import { useEffect, useState } from "react";
import { cleanQty } from "../../services/saleTotals.js";

/** Quantity of one cart line. The text is kept while typing, so "0.5" can be written. */
export function QtyInput({ value, max, onChange, label }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText((old) => (cleanQty(old) === value ? old : String(value))), [value]);
  return (
    <input
      type="number"
      inputMode="decimal"
      min={0}
      max={max}
      step="any"
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const qty = cleanQty(e.target.value);
        if (qty > 0) onChange(qty);
      }}
      onBlur={() => setText(String(value))}
      className="h-8 w-12 border-x border-border bg-transparent text-center text-sm tabular focus:outline-none"
      aria-label={label}
    />
  );
}
