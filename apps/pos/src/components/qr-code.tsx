import { useMemo } from "react";
import QRCode from "qrcode";

/** A QR code as crisp SVG (scannable from a screen or a printed receipt). */
export function QrCode({
  value,
  label,
  className = "size-56",
}: {
  value: string;
  label: string;
  className?: string;
}) {
  const path = useMemo(() => {
    const { modules } = QRCode.create(value, { errorCorrectionLevel: "M" });
    const n = modules.size;
    let d = "";
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) if (modules.get(x, y)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    return { d, size: n + 8 };
  }, [value]);
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 ${path.size} ${path.size}`}
      className={`block rounded-lg bg-white ${className}`}
      shapeRendering="crispEdges"
      data-qr={value}
    >
      <rect width={path.size} height={path.size} fill="#fff" />
      <path d={path.d} fill="#000" />
    </svg>
  );
}
