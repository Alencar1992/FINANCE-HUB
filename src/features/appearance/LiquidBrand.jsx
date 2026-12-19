import { useState } from "react";

export function LiquidBrand({ appName = "Finance Hub", onClick }) {
  const mark = <>
    <span className="liquid-brand-mark" aria-hidden="true" />
    <span className="liquid-brand-text"><strong>ALENCAR</strong><small>{appName}</small></span>
  </>;

  return onClick
    ? <button className="liquid-brand" type="button" onClick={onClick} aria-label={appName + ": voltar ao início"}>{mark}</button>
    : <div className="liquid-brand">{mark}</div>;
}

// Reuse the approved artwork and sweep within the login screen, never above it.
export function AnimatedAlencarBrand() {
  const [replay, setReplay] = useState(0);
  return <button type="button" className="login-brand-button"
    aria-label="Reproduzir animação da logo Alencar"
    title="Reproduzir animação"
    onClick={() => setReplay(value => value + 1)}>
    <span className="signature-art" key={replay} aria-hidden="true">
      <i className="signature-sprite signature-symbol" />
      <i className="signature-sprite signature-name" />
      <i className="signature-scan" />
    </span>
  </button>;
}
