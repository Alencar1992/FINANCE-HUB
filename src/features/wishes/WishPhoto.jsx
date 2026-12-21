import { useState } from "react";
import { ImageOff } from "lucide-react";
import { displayWishUrl } from "./wish-media";

export function WishPhoto({ url, name, className = "" }) {
  const [failedUrl, setFailedUrl] = useState(null);
  const src = displayWishUrl(url);
  return <div className={`wish-photo ${className}`}>
    {src && failedUrl !== src ? <img src={src} alt={name} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailedUrl(src)} />
      : <div className="wish-photo-empty"><ImageOff aria-hidden="true" /><span>Sem foto</span></div>}
  </div>;
}
