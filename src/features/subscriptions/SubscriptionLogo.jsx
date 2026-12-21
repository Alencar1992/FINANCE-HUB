import { useState } from "react";
import { Play } from "lucide-react";
import { normalizeText } from "../../lib/finance";
import "./subscription-logo.css";

const brands = [
  ["netflix", /\bnetflix\b/],
  ["xbox", /\b(?:x box|xbox|game ?pass)\b/],
  ["claro", /\bclaro\b/],
  ["spotify", /\bspotify\b/],
  ["disney-plus", /\bdisney(?:plus)?\b/],
  ["prime-video", /\b(?:amazon prime|prime ?video)\b/],
  ["youtube-music", /\b(?:youtube|you tube) ?music\b/],
  ["youtube", /\b(?:youtube|you tube)\b/],
  ["hbo-max", /\bhbo ?max\b|^max(?:$| (?:streaming|mensal|anual)\b)/],
  ["hbo", /\bhbo\b/],
  ["globoplay", /\bglobo ?play\b/],
  ["paramount-plus", /\bparamount(?:plus)?\b/],
  ["crunchyroll", /\bcrunchy ?roll\b/],
  ["deezer", /\bdeezer\b/],
  ["playstation", /\b(?:play ?station|ps plus|psplus|psn)\b/],
  ["vivo", /^(?:vivo\b)|\b(?:fibra|internet|celular) vivo\b/],
  ["icloud", /\bi ?cloud\b/],
];

function subscriptionBrand(name) {
  const words = String(name ?? "").normalize("NFC").match(/[\p{L}\p{N}]+/gu) ?? [];
  const normalized = words.map(normalizeText).join(" ");
  return brands.find(([, pattern]) => pattern.test(normalized))?.[0];
}

function BrandImage({ brand }) {
  const [failed, setFailed] = useState(false);

  if (failed) return <Play />;
  return (
    <img
      src={`${import.meta.env.BASE_URL}subscription-logos/${brand}.svg`}
      alt=""
      width="30"
      height="30"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}

export function SubscriptionLogo({ name }) {
  const brand = subscriptionBrand(name);

  return (
    <span className="subscription-logo" aria-hidden="true">
      {brand ? <BrandImage key={brand} brand={brand} /> : <Play />}
    </span>
  );
}
