import { code128 } from "../code128";

/** A scannable Code 128 barcode (black on white, for thermal printers). */
export function Barcode({
  value,
  height = 40,
  className = "mx-auto block h-10 w-full max-w-[64mm]",
}: {
  value: string;
  height?: number;
  className?: string;
}) {
  const bars = code128(value);
  if (!bars) return null;
  const quiet = 10;
  const width = bars.reduce((a, b) => a + b, 0) + quiet * 2;
  let x = quiet;
  const rects = bars.flatMap((w, i) => {
    const r =
      i % 2 === 0 ? [<rect key={i} x={x} y={0} width={w} height={height} fill="#000" />] : [];
    x += w;
    return r;
  });
  return (
    <svg
      role="img"
      aria-label={`Barcode ${value}`}
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={className}
      shapeRendering="crispEdges"
    >
      <rect width={width} height={height} fill="#fff" />
      {rects}
    </svg>
  );
}
