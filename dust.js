// Defocused dust in the exposure path. All lengths are fractions of the image,
// so changing render size never changes the pattern or advances the seed.
function applyDust(pixels, n, amount, random) {
  if (!(amount > 0)) return;
  const strength = Math.min(amount, 1);
  const count = (17 + 24 * random()) * strength * (0.52 + 0.48 * strength);
  const gain = 0.35 + 1.2 * strength;
  const samples = n < 800 ? 2 : 1;
  let cx = 0, cy = 0;
  for (let i = 0; i < count; i++) {
    // Fade in the next mote instead of re-rolling the entire sheet.
    const weight = Math.min(1, count - i);
    const pair = random() < 0.10 && i > 0 && cx < 0.965 && cy < 0.979;
    const x = random(), y = random();
    cx = pair ? cx + 0.012 + 0.009 * x : 0.008 + 0.984 * x;
    cy = pair ? cy + 0.002 + 0.007 * y : 0.008 + 0.984 * y;

    // The repeated round shadows in the scans have ~0.78% half-maximum
    // diameter, a shallow centre and a soft shoulder. Some have broader tails.
    const broad = random() < 0.23;
    const radius = n * (0.0039 + (random() + random() - 1) * (broad ? 0.00145 : 0.00053));
    const extent = radius * (broad ? 3.4 : 1.65);
    const aspect = 0.94 + 0.12 * random(), shear = (random() - 0.5) * 0.17;
    const dip = 0.035 + 0.12 * random();
    const opacity = gain * weight * (0.021 + 0.046 * random() ** 2 + (broad ? 0.019 : 0));
    const x0 = Math.max(0, Math.floor(n * cx - extent)), x1 = Math.min(n, Math.ceil(n * cx + extent));
    const y0 = Math.max(0, Math.floor(n * cy - extent)), y1 = Math.min(n, Math.ceil(n * cy + extent));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        let mask = 0;
        for (let sy = 0; sy < samples; sy++) {
          const dy = (py + (sy + 0.5) / samples - n * cy) / radius;
          for (let sx = 0; sx < samples; sx++) {
            const dx = (px + (sx + 0.5) / samples - n * cx) / radius + shear * dy;
            const r2 = dx * dx * aspect + dy * dy / aspect;
            if (broad) {
              mask += 2 ** (-r2);
            } else if (r2 < 2.25) {
              const t = Math.max(0, Math.sqrt(r2) - 0.5);
              mask += (1 - t * t * (3 - 2 * t)) * (1 - dip * Math.max(0, 1 - 4 * r2));
            }
          }
        }
        if (!mask) continue;
        const k = 4 * (py * n + px);
        const lum = (pixels[k] * 2 + pixels[k + 1] * 5 + pixels[k + 2]) / 8;
        const light = Math.max(0, Math.min(1, (lum - 36) / 104));
        const factor = 1 - mask * opacity * light * light * (3 - 2 * light) / (samples * samples);
        pixels[k] *= factor;
        pixels[k + 1] *= factor;
        pixels[k + 2] *= factor;
      }
    }
  }
}
