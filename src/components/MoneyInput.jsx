import { useState } from "react";
import { formatBRLInput, maskBRL } from "../lib/finance";

const formattedPaste = /^(?:R\$\s*)?(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/i;

export function MoneyInput({ value, defaultValue, onValueChange, ...props }) {
  const [draft, setDraft] = useState(() => formatBRLInput(defaultValue));
  const shown = value ?? draft;

  function update(next) {
    if (next == null) return;
    if (value === undefined) setDraft(next);
    onValueChange?.(next);
  }

  return <input {...props} type="text" inputMode="numeric" value={shown}
    onChange={event => {
      const candidate = event.target.value;
      update(candidate.length < shown.length && !/[1-9]/.test(candidate) ? "" : maskBRL(candidate));
    }}
    onPaste={event => {
      const pasted = event.clipboardData.getData("text").trim();
      if (!formattedPaste.test(pasted)) { event.preventDefault(); return; }
      if (!/[,.]/.test(pasted) && !/^R\$/i.test(pasted)) return;
      event.preventDefault();
      const normalized = !pasted.includes(",") ? pasted.replaceAll(".", "") : pasted;
      const next = formatBRLInput(normalized);
      if (next) update(next);
    }} />;
}
