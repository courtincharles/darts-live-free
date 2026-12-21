export const SECTORS = [
  20, 1, 18, 4, 13, 6, 10, 15, 2, 17,
  3, 19, 7, 16, 8, 11, 14, 9, 12, 5
];

export function scoreFromPolar(rNorm, angleDeg) {
  if (rNorm <= 0.045) return { score: 50, label: "BULL" };
  if (rNorm <= 0.11)  return { score: 25, label: "25" };
  if (rNorm > 1.0)    return { score: 0,  label: "MISS" };

  const shifted = (angleDeg + 9 + 360) % 360;
  const sectorIdx = Math.floor(shifted / 18) % 20;
  const base = SECTORS[sectorIdx];

  if (rNorm >= 0.57 && rNorm <= 0.64) return { score: base * 3, label: `T${base}` };
  if (rNorm >= 0.92 && rNorm <= 1.00) return { score: base * 2, label: `D${base}` };
  return { score: base, label: `S${base}` };
}
