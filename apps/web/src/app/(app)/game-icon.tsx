import Image from "next/image";
import type { ReactNode } from "react";
import { useState } from "react";

export function GameIcon({
  src,
  fallback,
  size = 80,
  className = "size-full object-cover",
}: {
  src?: string;
  fallback: ReactNode;
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState<string>();
  if (!src || failed === src) {
    return fallback;
  }
  return (
    <Image
      alt=""
      className={className}
      height={size}
      onError={() => setFailed(src)}
      src={src}
      unoptimized
      width={size}
    />
  );
}
