"use client";

// Zero-dependency crisp vector Code-39 barcode SVG for product SKUs & ticket stickers
const CODE39: Record<string, string> = {
  "0": "nnnwwnwnn", "1": "wnnwnnnnw", "2": "nnwwnnnnw", "3": "wnwwnnnnn",
  "4": "nnnwwnnnw", "5": "wnnwwnnnn", "6": "nnwwwnnnn", "7": "nnnwnnwnw",
  "8": "wnnwnnwnn", "9": "nnwwnnwnn", A: "wnnnnwnnw", B: "nnwnnwnnw",
  C: "wnwnnwnnn", D: "nnnnwwnnw", E: "wnnnwwnnn", F: "nnwnwwnnn",
  G: "nnnnnwwnw", H: "wnnnnwwnn", I: "nnwnnwwnn", J: "nnnnwwwnn",
  K: "wnnnnnnww", L: "nnwnnnnww", M: "wnwnnnnwn", N: "nnnnwnnww",
  O: "wnnnwnnwn", P: "nnwnwnnwn", Q: "nnnnnnwww", R: "wnnnnnwwn",
  S: "nnwnnnwwn", T: "nnnnwnwwn", U: "wwnnnnnnw", V: "nwwnnnnnw",
  W: "wwwnnnnnn", X: "nwnnwnnnw", Y: "wwnnwnnnn", Z: "nwwnwnnnn",
  "-": "nwnnnnwnw", ".": "wwnnnnwnn", " ": "nwwnnnwnn", $: "nwnwnwnnn",
  "/": "nwnwnnnwn", "+": "nwnnnwnwn", "%": "nnnwnwnwn", "*": "nwnnwnwnn",
};

export function BarcodeSvg({ value, height = 46 }: { value: string; height?: number }) {
  const clean = `*${value
    .toUpperCase()
    .replace(/[^0-9A-Z\-. $/+%]/g, "-")
    .slice(0, 24)}*`;

  const bars: { x: number; w: number }[] = [];
  let x = 8;
  for (const ch of clean) {
    const pattern = CODE39[ch] ?? CODE39["-"];
    for (let i = 0; i < pattern.length; i++) {
      const w = pattern[i] === "w" ? 3 : 1;
      if (i % 2 === 0) bars.push({ x, w });
      x += w;
    }
    x += 2; // inter-character gap
  }
  const totalWidth = x + 6;

  return (
    <svg
      viewBox={`0 0 ${totalWidth} ${height + 16}`}
      className="mx-auto max-w-full"
      style={{ height: height + 16 }}
      aria-label={value}
    >
      <rect width={totalWidth} height={height + 16} fill="#ffffff" />
      {bars.map((b, i) => (
        <rect key={i} x={b.x} y={4} width={b.w} height={height - 4} fill="#000000" />
      ))}
      <text
        x={totalWidth / 2}
        y={height + 12}
        textAnchor="middle"
        fontSize="11"
        fontFamily="monospace"
        fill="#000000"
      >
        {value}
      </text>
    </svg>
  );
}
