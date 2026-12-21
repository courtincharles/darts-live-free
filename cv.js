export function createShotMask(width, height) {
  return new Uint8Array(width * height);
}

export function detectImpact(emptyFrame, currentFrame, prevMask, calibration, threshold = 38, minPixels = 40) {
  const width = currentFrame.width;
  const height = currentFrame.height;
  const d1 = emptyFrame.data;
  const d2 = currentFrame.data;

  let sumX = 0;
  let sumY = 0;
  let count = 0;
  const newMask = new Uint8Array(width * height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const p = idx * 4;
      const diff = (
        Math.abs(d1[p] - d2[p]) +
        Math.abs(d1[p + 1] - d2[p + 1]) +
        Math.abs(d1[p + 2] - d2[p + 2])
      ) / 3;

      if (diff > threshold && (!prevMask || !prevMask[idx])) {
        newMask[idx] = 1;
        sumX += x;
        sumY += y;
        count++;
      }
    }
  }

  if (count < minPixels) {
    return null;
  }

  const nextMask = new Uint8Array(width * height);
  for (let i = 0; i < nextMask.length; i++) {
    nextMask[i] = (prevMask?.[i] || newMask[i]) ? 1 : 0;
  }

  const xNorm = (sumX / count) / width;
  const yNorm = (sumY / count) / height;
  const dx = xNorm - calibration.cx;
  const dy = yNorm - calibration.cy;
  const rNorm = Math.hypot(dx, dy) / calibration.radius;
  const angleDeg = (Math.atan2(dy, dx) * 180 / Math.PI + 90 + 360) % 360;

  return { xNorm, yNorm, rNorm, angleDeg, mask: nextMask };
}
