import { useEffect, useState } from "react";

export function LiquidBrand({ appName = "Finance Hub", onClick }) {
  const mark = <>
    <span className="liquid-brand-mark" aria-hidden="true" />
    <span className="liquid-brand-text"><strong>ALENCAR</strong><small>{appName}</small></span>
  </>;

  return onClick
    ? <button className="liquid-brand" type="button" onClick={onClick} aria-label={appName + ": voltar ao início"}>{mark}</button>
    : <div className="liquid-brand">{mark}</div>;
}

export function SignatureSweep({ children }) {
  const [opening, setOpening] = useState(
    () => window.matchMedia?.("(prefers-reduced-motion: no-preference)")?.matches ?? false,
  );
  useEffect(() => {
    if (!opening) return;
    const skip = (event) => { if (event.key === "Escape") setOpening(false); };
    const preference = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    const respectPreference = (event) => { if (event.matches) setOpening(false); };
    const timer = window.setTimeout(() => setOpening(false), 1690);
    window.addEventListener("keydown", skip);
    preference?.addEventListener?.("change", respectPreference);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", skip);
      preference?.removeEventListener?.("change", respectPreference);
    };
  }, [opening]);

  return <>
    <div inert={opening || undefined}>{children}</div>
    {opening && <div className="signature-opening">
      <div className="signature-art" role="img" aria-label="Logo Alencar, A azul e L branco">
        <i className="signature-sprite signature-symbol" />
        <i className="signature-sprite signature-name" />
        <i className="signature-scan" />
      </div>
      <button type="button" onClick={() => setOpening(false)}>Pular abertura</button>
    </div>}
  </>;
}
