// All coordinates are millimetres. Trace the photographed window around the
// nominal margins, then remap it to its own stock's image and paper sizes.
function stock(id = "p600") {
  const [name, w, h, iw, ih, x, y] = {
    paper: ["Polaroid 600", 88, 107, 77, 77, 5.5, 5.7],
    p600: ["Polaroid 600", 88, 107, 77, 79, 5.6, 5.7],
    mini: ["Instax Mini", 54, 86, 46, 62, 4, 7],
    square: ["Instax Square", 72, 86, 62, 62, 5, 7],
    wide: ["Instax Wide", 108, 86, 99, 62, 4.5, 7],
  }[id];
  return { id, name, w, h, iw, ih, x, y, right: x + iw, bottom: y + ih };
}
function stocks() {
  return ["p600", "mini", "square", "wide"].map(stock);
}
function shapeError(ratio) {
  return Math.min(
    ...stocks().map((f) => Math.abs(Math.log((ratio * f.h) / f.w))),
  );
}
// Compare measured inner transitions on all sides. In particular, Square and
// 600 have similar outer proportions but different top and side borders.
function identify(D, w, h, P, forced, orient = true) {
  let options = [];
  const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  for (let turn = 0; turn < (orient ? 4 : 1); turn++) {
    const Q = P.slice(turn).concat(P.slice(0, turn)),
      map = hom(Q);
    const ratio =
      (len(Q[0], Q[1]) + len(Q[2], Q[3])) / (len(Q[1], Q[2]) + len(Q[3], Q[0]));
    const margins = [];
    for (let side = 0; side < 4; side++) {
      const peaks = [];
      for (let j = 0; j < 23; j++) {
        const t = 0.14 + (0.56 * j) / 22;
        const index = (d) => {
          const [u, v] = map(
            ...[
              [t, d],
              [1 - d, t],
              [t, 1 - d],
              [d, t],
            ][side],
          );
          return (
            (Math.max(0, Math.min(h - 1, v | 0)) * w +
              Math.max(0, Math.min(w - 1, u | 0))) *
            4
          );
        };
        const ref = index(0.022);
        const diff = (a, b) =>
          Math.max(
            Math.abs(D[a] - D[b]),
            Math.abs(D[a + 1] - D[b + 1]),
            Math.abs(D[a + 2] - D[b + 2]),
          );
        let peak = 0,
          pos = 0;
        for (let k = 28; k <= (side === 2 ? 270 : 121); k += 2) {
          const d = k / 1000,
            a = index(d - 0.003),
            b = index(d + 0.003);
          const strength =
            (diff(a, b) + 0.36 * diff(index(d - 0.006), index(d + 0.006))) /
            (1 + diff(ref, a) / 32);
          if (strength > peak) {
            peak = strength;
            pos = d;
          }
        }
        if (peak > 18) peaks.push(pos);
      }
      peaks.sort((a, b) => a - b);
      margins.push([
        peaks[peaks.length >> 1] || 0,
        Math.min(1, peaks.length / 15),
      ]);
    }
    for (const f of stocks()) {
      if (forced && f.id !== forced) continue;
      const expected = [
        f.y / f.h,
        1 - f.right / f.w,
        1 - f.bottom / f.h,
        f.x / f.w,
      ];
      const shape = Math.abs(Math.log((ratio * f.h) / f.w));
      let score = -Math.min(2.5, shape * 3.9);
      for (let i = 0; i < 4; i++) {
        const [d, confidence] = margins[i];
        const z = (d - expected[i]) / [0.014, 0.009, 0.017, 0.009][i];
        score += confidence * Math.exp(-0.5 * z * z) * (i === 0 ? 1.28 : 1);
      }
      // Total border widths are invariant to a print window shifted on paper.
      for (const i of [0, 1]) {
        const measured = margins[i][0] + margins[i + 2][0];
        const z =
          (measured - expected[i] - expected[i + 2]) /
          (i === 0 ? 0.011 : 0.009);
        score +=
          Math.min(margins[i][1], margins[i + 2][1]) *
          Math.exp(-0.5 * z * z) *
          0.92;
      }
      options.push({ P: Q, film: f.id, score, turn, margins });
    }
  }
  options.sort((a, b) => b.score - a.score);
  const top = options[0];
  top.uncertain =
    top.score < 0.55 ||
    (!forced &&
      top.score - options.find((a) => a.film !== top.film).score < 0.24);
  return top;
}
// Estimate two-channel white balance from low-chroma patches of the image.
// Cap the contribution of large objects and the magnitude of any adjustment.
function imageBalance(rgb, s, f) {
  const samples = [];
  for (let j = 0; j < 10; j++)
    for (let i = 0; i < 10; i++) {
      let wr = 0,
        wb = 0,
        sum = 0;
      for (let v = 0; v < 10; v++)
        for (let u = 0; u < 10; u++) {
          const x = Math.floor(
            s * (f.x + 1 + ((i * 10 + u + 0.5) * (f.iw - 2)) / 100),
          );
          const y = Math.floor(
            s * (f.y + 1 + ((j * 10 + v + 0.5) * (f.ih - 2)) / 100),
          );
          const k = 3 * (y * f.w * s + x),
            r = rgb[k],
            g = rgb[k + 1],
            b = rgb[k + 2];
          const hi = Math.max(r, g, b),
            lo = Math.min(r, g, b);
          if (lo < 25 || hi > 248 || hi - lo > hi * 0.38) continue;
          const weight =
            (lo / 200) ** 0.65 / (1 + ((hi - lo) / hi / 0.22) ** 2);
          wr += Math.log(g / r) * weight;
          wb += Math.log(g / b) * weight;
          sum += weight;
        }
      if (sum >= 5) samples.push([wr / sum, wb / sum]);
    }
  const strength = 0.82 * Math.min(1, samples.length / 18);
  const channel = (i) => {
    if (!samples.length) return 1;
    const a = samples.map((t) => t[i]).sort((a, b) => a - b);
    return Math.exp(
      strength * Math.max(-0.22, Math.min(0.22, a[a.length >> 1])),
    );
  };
  const r = channel(0),
    b = channel(1),
    scale = 1 / (0.213 * r + 0.715 + 0.072 * b);
  return [r * scale, scale, b * scale];
}

function hom(P) {
  let [[a, b], [c, d], [e, f], [g, h]] = P;
  let r = c - e,
    s = g - e,
    t = a - c + e - g,
    u = d - f,
    v = h - f,
    z = b - d + f - h;
  let m = (t * v - s * z) / (r * v - s * u),
    n = (r * z - u * t) / (r * v - s * u);
  return (x, y) => [
    (a + (c - a + m * c) * x + (g - a + n * g) * y) / (1 + m * x + n * y),
    (b + (d - b + m * d) * x + (h - b + n * h) * y) / (1 + m * x + n * y),
  ];
}
// Find convex quadrilaterals from connected neutral paper at several exposures.
// Independent border samples, taken away from the edges and specular highlights.
function classify(get, F = stock()) {
  let values = [],
    cool = 0,
    warm = 0,
    dark = 0,
    colored = 0;
  for (let side = 0; side < 4; side++)
    for (let j = 1; j <= 31; j++)
      for (let offset of [1.6, 2.8, 3.9]) {
        const t = j / 32,
          xy = [
            [F.w * t, (F.y * offset) / 5.7],
            [F.w - ((F.w - F.right) * offset) / 5.4, F.h * t],
            [F.w * t, F.h - ((F.h - F.bottom) * offset) / 5],
            [(F.x * offset) / 5.6, F.h * t],
          ][side];
        const [r, g, b] = get(...xy),
          hi = Math.max(r, g, b),
          lo = Math.min(r, g, b),
          sat = (hi - lo) / (hi + 1),
          l = (r + 2 * g + b) / 4;
        values.push(l);
        if (l < 103) dark++;
        if (sat > 0.205 && hi - lo > 27) colored++;
        if (
          r > b + 39 &&
          g > b + 18 &&
          r >= g - 7 &&
          r - g < (g - b) * 1.8 + 10 &&
          sat > 0.24
        )
          warm++;
      }
  values.sort((a, b) => a - b);
  const n = values.length;
  if (warm / n > 0.49) return "gold";
  if (dark / n > 0.62 && colored / n < 0.37) return "black";
  if (colored / n > 0.23 || values[n / 2] < 135 || dark / n > 0.25)
    return "color";
  return "white";
}
function kindAt(D, w, h, P, F = stock()) {
  const f = hom(P);
  return classify((x, y) => {
    let [u, v] = f(x / F.w, y / F.h);
    let p =
      4 *
      (Math.max(0, Math.min(h - 1, v | 0)) * w +
        Math.max(0, Math.min(w - 1, u | 0)));
    return [D[p], D[p + 1], D[p + 2]];
  }, F);
}
function kindOfPrint(base, s, F = stock()) {
  return classify((x, y) => {
    const p = (((y * s) | 0) * F.w * s + ((x * s) | 0)) * 3;
    return [base[p], base[p + 1], base[p + 2]];
  }, F);
}

function detect(D, w, h) {
  const scale = Math.max(1, Math.floor(Math.max(w, h) / 600)),
    W = Math.floor(w / scale),
    H = Math.floor(h / scale),
    N = W * H;
  const score = new Float32Array(N),
    gray = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const j = (((i / W) | 0) * scale * w + (i % W) * scale) * 4,
      r = D[j],
      g = D[j + 1],
      b = D[j + 2];
    gray[i] = 0.25 * r + 0.6 * g + 0.15 * b;
    score[i] = gray[i] - 1.65 * (Math.max(r, g, b) - Math.min(r, g, b));
  }
  let best = -Infinity,
    poly = null;
  const cross = (a, b, c) =>
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  function hull(pts) {
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    function side(p) {
      let q = [];
      for (let x of p) {
        while (q.length >= 2 && cross(q.at(-2), q.at(-1), x) <= 0) q.pop();
        q.push(x);
      }
      q.pop();
      return q;
    }
    return side(pts).concat(side(pts.reverse()));
  }
  function consider(P) {
    let area = (cross(P[0], P[1], P[2]) + cross(P[0], P[2], P[3])) / (2 * N);
    if (area < 0.09 || area > 0.999) return;
    let lengths = P.map(([x, y], i) =>
      Math.hypot(x - P[(i + 1) % 4][0], y - P[(i + 1) % 4][1]),
    );
    if (Math.min(...lengths) < Math.min(W, H) * 0.17) return;
    let ratio = (lengths[0] + lengths[2]) / (lengths[1] + lengths[3]);
    if (ratio < 0.42 || ratio > 1.85) return;
    let map = hom(P),
      total = 0;
    function at(x, y, a = score) {
      let [u, v] = map(x / 88, y / 107);
      return u < 0 || v < 0 || u >= W || v >= H ? 0 : a[(v | 0) * W + (u | 0)];
    }
    for (let j = 0; j < 4; j++) {
      let edge = 0;
      for (let i = 1; i < 23; i++) {
        let t = i / 24;
        function sample(s, a) {
          return [
            () => at(88 * t, s, a),
            () => at(88 - s, 107 * t, a),
            () => at(88 * t, 107 - s, a),
            () => at(s, 107 * t, a),
          ][j]();
        }
        const white = (sample(1.8) + sample(3.6)) * 0.5;
        edge +=
          Math.min(210, white) +
          0.53 * Math.max(-100, white - sample(-2)) +
          0.4 * Math.max(-80, white - sample(j === 2 ? 26 : 9));
        if (j === 2) edge += 0.8 * (sample(12) + sample(18) - 2 * sample(27));
      }
      total += edge / 22;
    }
    total += area * 95 - 240 * shapeError(ratio);
    if (total > best) {
      best = total;
      poly = P.map(([x, y]) => [x * scale, y * scale]);
    }
  }
  // Search dark, saturated and low-gradient regions as well as bright paper.
  // Score each orientation against the expected inner and outer border transitions.
  function edgeCandidate(P) {
    const size = (cross(P[0], P[1], P[2]) + cross(P[0], P[2], P[3])) / (2 * N);
    if (size < 0.12 || size > 1.001) return;
    const length = P.map(([x, y], i) =>
      Math.hypot(x - P[(i + 1) % 4][0], y - P[(i + 1) % 4][1]),
    );
    const ratio = (length[0] + length[2]) / (length[1] + length[3]);
    if (
      Math.min(...length) < Math.min(W, H) * 0.18 ||
      ratio < 0.4 ||
      ratio > 1.85
    )
      return;
    const map = hom(P);
    let total = 0,
      counts = 0;
    for (let side = 0; side < 4; side++) {
      let inner = 0,
        outer = 0,
        flat = 0;
      const dist = (a, b) =>
        Math.min(
          110,
          Math.max(
            Math.abs(a[0] - b[0]),
            Math.abs(a[1] - b[1]),
            Math.abs(a[2] - b[2]),
          ),
        );
      for (let j = 1; j <= 18; j++) {
        const t = j / 19;
        function get(d) {
          const [x, y] = map(
            ...[
              [t, d / 107],
              [1 - d / 88, t],
              [t, 1 - d / 107],
              [d / 88, t],
            ][side],
          );
          if (x < 0 || x >= W || y < 0 || y >= H) return null;
          const q = 4 * ((y | 0) * scale * w + (x | 0) * scale);
          return [D[q], D[q + 1], D[q + 2]];
        }
        const mid = get(2.0),
          inside = get(side === 2 ? 26 : 9),
          out = get(-2.5),
          second = get(side === 2 ? 15 : 3.1);
        if (!mid || !inside || !second) continue;
        const contrast = dist(second, inside);
        inner += contrast;
        outer += out ? dist(out, mid) : 35;
        flat += dist(mid, second);
        counts += contrast > 24;
      }
      total += (inner * 1.35 + outer - 0.98 * flat) / 18;
    }
    total += size * 100 + counts * 2.1 - 275 * shapeError(ratio);
    if (total > altScore) {
      altScore = total;
      alt = P.map(([x, y]) => [x * scale, y * scale]);
    }
  }
  let alt = null,
    altScore = -1e6;
  const dark = new Float32Array(N),
    chroma = new Float32Array(N),
    smooth = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    dark[k] = 255 - gray[k];
    chroma[k] = (gray[k] - score[k]) / 1.65;
    smooth[k] =
      255 -
      Math.max(
        ...[k - 1, k + 1, k - W, k + W].map(
          (t) => Math.abs(gray[k] - gray[t]) + Math.abs(chroma[k] - chroma[t]),
        ),
      );
  }

  // A light desk can merge into the frame. Recover the outer corners from
  // closed image windows and score the actual paper transitions around them.
  function outerSupport(Q) {
    const transform = hom(Q);
    let supported = 0;
    for (let side = 0; side < 4; side++) {
      let hits = 0;
      for (let j = 2; j < 19; j++) {
        const t = j / 20;
        const read = (d) => {
          const [x, y] = transform(
            ...[
              [t, d],
              [1 - d, t],
              [t, 1 - d],
              [d, t],
            ][side],
          );
          return x < 0 || x >= W || y < 0 || y >= H
            ? null
            : score[(y | 0) * W + (x | 0)];
        };
        const inner = read(0.022),
          outside = read(-0.025);
        if (inner != null && outside != null && inner - outside > 30) hits++;
      }
      if (hits >= 9) supported++;
    }
    return supported;
  }
  function expandWindow(p) {
    const area = (cross(p[0], p[1], p[2]) + cross(p[0], p[2], p[3])) / (2 * N);
    if (area < 0.075 || area > 0.71) return;
    const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    const ratio =
      (len(p[0], p[1]) + len(p[2], p[3])) / (len(p[1], p[2]) + len(p[3], p[0]));
    const toImage = hom(p);
    for (const f of stocks()) {
      if (Math.abs(Math.log((ratio * f.ih) / f.iw)) > 0.21) continue;
      const Q = [
        [0, 0],
        [f.w, 0],
        [f.w, f.h],
        [0, f.h],
      ].map(([x, y]) => toImage((x - f.x) / f.iw, (y - f.y) / f.ih));
      if (Q.some(([x, y]) => x < -2 || y < -2 || x > W + 2 || y > H + 2))
        continue;
      if (outerSupport(Q) >= 2) consider(Q);
    }
  }
  const inverse = Float32Array.from(score, (a) => 255 - a);
  // A sheet of paper behind a print can touch two or more image edges.
  // An off-image sample provides no evidence for an outer paper edge. Only
  // accept a frame-filling scan early if its inner transitions match a stock.
  let checked = null;
  function verifyCandidate() {
    if (!poly || poly === checked) return;
    checked = poly;
    const touches = poly.filter(
      ([x, y]) => Math.min(x, y, w - x, h - y) < Math.min(w, h) * 0.012,
    ).length;
    if (touches < 2 && best < 1120) return;
    const match = identify(D, w, h, poly);
    const support = match.margins.filter(
      ([d, q], i) => q > 0.55 && d > 0.025 && (i === 2 ? d > 0.15 : d < 0.11),
    ).length;
    if (
      (touches >= 2 && (match.score < 2.1 || support < 3)) ||
      match.score < 0.55
    )
      best = Math.min(760, best - 720);
  }
  let seen = new Uint8Array(N),
    q = new Int32Array(N);
  for (const [mask, thresholds] of [
    [score, [126, 150, 175, 105, 192, 80, 210, 62, 49]],
    [inverse, [48, 64, 78, 84, 92, 107, 128, 155]],
    [dark, [204, 170, 143]],
    [chroma, [47, 80, 115]],
    [smooth, [225, 240]],
  ]) {
    if (mask !== score) verifyCandidate();
    if (
      mask !== score &&
      best > 1120 &&
      poly &&
      kindAt(D, w, h, poly) === "white"
    )
      break;
    for (let threshold of thresholds) {
      seen.fill(0);
      for (let i = 0; i < N; i++) {
        if (seen[i] || mask[i] < threshold) continue;
        let l = 0,
          r = 1;
        q[0] = i;
        seen[i] = 1;
        let points = [];
        while (l < r) {
          let k = q[l++],
            x = k % W,
            y = (k / W) | 0,
            edge = false;
          for (let t of [k - 1, k + 1, k - W, k + W]) {
            if (
              t < 0 ||
              t >= N ||
              Math.abs((t % W) - x) > 1 ||
              mask[t] < threshold
            ) {
              edge = true;
              continue;
            }
            if (!seen[t]) {
              seen[t] = 1;
              q[r++] = t;
            }
          }
          if (edge) points.push([x, y]);
        }
        if (r < 0.014 * N) continue;
        let p = hull(points);
        while (p.length > 4) {
          let i = 0,
            low = Infinity;
          for (let j = 0; j < p.length; j++) {
            let a = cross(p.at(j - 1), p[j], p[(j + 1) % p.length]);
            if (a < low) {
              i = j;
              low = a;
            }
          }
          p.splice(i, 1);
        }
        if (p.length === 4)
          for (let j = 0; j < 4; j++) {
            if (mask === inverse) expandWindow(p);
            else {
              if (mask === score) consider(p);
              edgeCandidate(p);
            }
            p.push(p.shift());
          }
      }
    }
  }
  verifyCandidate();
  if (Math.min(shapeError(w / h), shapeError(h / w)) < 0.065) {
    const whole = [
      [0, 0],
      [W - 1, 0],
      [W - 1, H - 1],
      [0, H - 1],
    ];
    for (let k = 0; k < 4; k++) {
      edgeCandidate(whole);
      whole.push(whole.shift());
    }
  }
  if (
    alt &&
    (best < 890 || !poly || kindAt(D, w, h, poly) !== "white") &&
    altScore > 460
  ) {
    poly = alt;
    best = altScore > 595 ? 1100 : 705;
  }
  let fallback = [
    [0.1, 0.1],
    [0.9, 0.1],
    [0.9, 0.9],
    [0.1, 0.9],
  ].map(([x, y]) => [w * x, h * y]);
  return { P: poly || fallback, confidence: best };
}
function spline(a, b, values) {
  let n = values.length - 1,
    scale = n / (b - a);
  return (x) => {
    let t = Math.min(n, Math.max(0, (x - a) * scale)),
      i = Math.min(n - 1, Math.floor(t));
    t -= i;
    let p = values[i],
      q = values[i + 1],
      r = i === 0 ? 2 * p - q : values[i - 1],
      s = i === n - 1 ? 2 * q - p : values[i + 2];
    return (
      p +
      0.5 *
        t *
        (q - r + t * (2 * r - 5 * p + 4 * q - s + t * (3 * (p - q) + s - r)))
    );
  };
}
// Fit the boundaries as smooth curves in paper coordinates. Trace a continuous
// path instead of independently snapping each pixel to a local contrast peak.
function geometry(D, w, h, P, refine = true, F = stock()) {
  // A scan may already fill the canvas. Do not follow texture on the outer rim.
  const scanned = P.every(
    ([x, y]) =>
      Math.min(x, w - x) < w * 0.012 && Math.min(y, h - y) < h * 0.012,
  );
  if (scanned) refine = false;
  let outer = hom(P);
  const special = kindAt(D, w, h, P, F) !== "white";
  function trace(edge, inside, range, wide = false) {
    const vertical = edge % 2,
      n = 100,
      m = 2 * range + 1,
      dir = inside ? 1 : -1;
    const size = vertical ? F.w : F.h,
      offset = inside ? [F.y, F.w - F.right, F.h - F.bottom, F.x][edge] : 0;
    const start = inside ? (vertical ? F.y / F.h : F.x / F.w) : 0,
      span = inside ? (vertical ? F.ih / F.h : F.iw / F.w) : 1;
    let prev = Array.from({ length: m }, (_, i) => -0.002 * (i - range) ** 2),
      paths = [],
      scores = [];
    const axis = (t, u) =>
      outer(
        ...[
          [t, u],
          [1 - u, t],
          [t, 1 - u],
          [u, t],
        ][edge],
      );
    const value = (x, y) => {
      if (x < 0 || x >= w || y < 0 || y >= h) return 50;
      let j = 4 * ((y | 0) * w + (x | 0));
      return D[j] * 0.25 + D[j + 1] * 0.58 + D[j + 2] * 0.17;
    };
    const step = wide ? 0.14 : range > 100 ? 0.105 : 0.062;
    for (let j = 0; j <= n; j++) {
      const t = start + span * (0.009 + (0.982 * j) / n),
        u = offset / size,
        [x, y] = axis(t, u),
        [a, b] = axis(t + 0.0012, u);
      let rgb = special ? new Float32Array(3 * (m + 20)) : null;
      let s = new Float32Array(m + 20),
        grad = new Float32Array(m);
      for (let i = 0; i < s.length; i++) {
        let [X, Y] = axis(t, u + ((i - 10 - range) * step) / size);
        if (special) {
          let k =
            4 *
            (Math.min(h - 1, Math.max(0, Y | 0)) * w +
              Math.min(w - 1, Math.max(0, X | 0)));
          for (let c = 0; c < 3; c++) rgb[3 * i + c] = D[k + c];
        }
        s[i] =
          0.4 * value(X, Y) +
          0.3 * (value(X + a - x, Y + b - y) + value(X - a + x, Y - b + y));
      }
      let path = new Int32Array(m),
        next = new Float32Array(m);
      for (let i = 0; i < m; i++) {
        let peak = -Infinity;
        for (let k = Math.max(0, i - 7); k <= Math.min(i + 7, m - 1); k++) {
          let a = prev[k] - 0.065 * (k - i) ** 2;
          if (a > peak) {
            peak = a;
            path[i] = k;
          }
        }
        let g =
          dir *
          (0.58 * (s[i + 9] - s[i + 11]) +
            0.3 * (s[i + 8] - s[i + 12]) +
            0.12 * (s[i + 6] - s[i + 14]));
        if (special) {
          g = Math.abs(g);
          for (let c = 0; c < 3; c++) {
            const p = (i + 10) * 3 + c;
            g = Math.max(
              g,
              Math.abs(
                0.62 * (rgb[p - 3] - rgb[p + 3]) +
                  0.27 * (rgb[p - 6] - rgb[p + 6]) +
                  0.11 * (rgb[p - 12] - rgb[p + 12]),
              ),
            );
          }
        }
        grad[i] = g;
        let white = s[i + 10 - dir * 6];
        let weight = special
          ? inside
            ? 0.00051
            : 0.00086
          : wide
            ? 0.000009
            : range > 100
              ? 0.000072
              : 0.00019;
        next[i] =
          peak +
          Math.log1p(Math.max(0, g) / 5) +
          (special ? 0 : Math.min(0, (white - (wide ? 103 : 145)) / 32)) -
          weight * (i - range) ** 2;
      }
      prev = next;
      paths.push(path);
      scores.push(grad);
    }
    let pos = prev.indexOf(Math.max(...prev)),
      points = [],
      hits = 0;
    for (let j = n; j >= 0; j--) {
      let sum = 0,
        c = 0;
      for (let k = -2; k <= 2; k++) {
        let a = Math.max(0, scores[j][pos + k] || 0) ** 2;
        sum += k * a;
        c += a;
      }
      points[j] = (pos + sum / (c + 0.001) - range) * step;
      if (scores[j][pos] > 8) hits++;
      pos = paths[j][pos];
    }
    const smooth = points.map((v, i) =>
      i == 0 || i === n ? v : (points[i - 1] + 2 * v + points[i + 1]) * 0.25,
    );
    const fn = spline(0.009, 0.991, smooth);
    function line(t) {
      if (t < 0.009)
        return smooth[0] + ((smooth[3] - smooth[0]) * (t - 0.009) * n) / 3;
      if (t > 0.991)
        return smooth[n] + ((smooth[n] - smooth[n - 3]) * (t - 0.991) * n) / 3;
      return fn(t);
    }
    return { line, hits };
  }
  // Re-intersect fitted sides to refine rough corners before following the film window.
  if (refine)
    for (let pass = 0; pass < 2; pass++) {
      let O = [0, 1, 2, 3].map((i) => {
        let e = trace(i, false, 145);
        if (e.hits < 84) {
          let q = trace(i, false, 160, true);
          if (q.hits > e.hits) e = q;
        }
        return e;
      });
      let updated = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ].map(([x, y]) => {
        let u = x,
          v = y;
        for (let i = 0; i < 4; i++) {
          u = x + ((x ? -1 : 1) * O[x ? 1 : 3].line(v)) / F.w;
          v = y + ((y ? -1 : 1) * O[y ? 2 : 0].line(u)) / F.h;
        }
        let [a, b] = outer(u, v);
        return [
          Math.min(w - 1, Math.max(0, a)),
          Math.min(h - 1, Math.max(0, b)),
        ];
      });
      if (O.every((t) => t.hits > 48)) {
        P = updated;
        outer = hom(P);
      }
    }
  let O = [0, 1, 2, 3].map((i) => trace(i, false, 76));
  let I = [0, 1, 2, 3].map((i) =>
    trace(i, true, F.id === "p600" ? 72 : i === 0 || i === 2 ? 60 : 43),
  );
  const good = I.every((t) => t.hits > 42);
  const mix = (a, b, t) => a + (b - a) * t;
  let curves = [...O, ...I].map(({ line, hits }, i) =>
    Array.from({ length: 129 }, (_, j) => {
      let x = line(j / 128);
      return (scanned && i < 4) || hits < 40 || (i >= 4 && !good) ? 0 : x;
    }),
  );
  return { P, film: F.id, curves, good, hits: [...O, ...I].map((t) => t.hits) };
}
function warp(D, w, h, geo, s) {
  const F = stock(geo.film);
  const inner = F.id === "paper";
  const outer = hom(geo.P),
    [ot, or, ob, ol, it, ir, ib, il] = (geo.curves || []).map((c) => spline(0, 1, c));
  const W = s * F.w,
    H = s * F.h,
    out = new Uint8ClampedArray(W * H * 3);
  const mix = (a, b, t) => a + (b - a) * t;
  // In template mode the supplied quadrilateral IS the image, not the sheet.
  // Keep the bicubic sampling footprint inside the selected original pixels.
  const inset = inner ? Math.min(.025, 2.2 / Math.min(...geo.P.map(([x,y],i) => {
    const [a,b] = geo.P[(i+1)%4];
    return Math.hypot(a-x,b-y);
  }))) : 0;
  function map(x, y) {
    let a = (x - F.x) / F.iw,
      b = (y - F.y) / F.ih;
    if (inner) {
      const inside = v => Math.max(inset, Math.min(1-inset, v));
      return outer(inside(a),inside(b));
    }
    let l = F.x + il(b),
      r = F.right - ir(b),
      t = F.y + it(a),
      d = F.bottom - ib(a);
    let u =
      a < 0
        ? mix(l, ol(y / F.h) + 0.74, 1 - x / F.x)
        : a > 1
          ? mix(r, F.w - 0.74 - or(y / F.h), (x - F.right) / (F.w - F.right))
          : mix(l, r, a);
    let v =
      b < 0
        ? mix(t, ot(x / F.w) + 0.65, 1 - y / F.y)
        : b > 1
          ? mix(d, F.h - 0.95 - ob(x / F.w), (y - F.bottom) / (F.h - F.bottom))
          : mix(t, d, b);
    return outer(u / F.w, v / F.h);
  }
  function weights(x) {
    let a = 1 - x;
    return [
      -0.5 * x * a * a,
      1 - x * x * (1 + 1.5 * a),
      1 - a * a * (1 + 1.5 * x),
      -0.5 * x * x * a,
    ];
  }
  const x0 = inner ? Math.round(s*F.x) : 0, x1 = inner ? Math.round(s*F.right) : W;
  const y0 = inner ? Math.round(s*F.y) : 0, y1 = inner ? Math.round(s*F.bottom) : H;
  for (let j = y0; j < y1; j++)
    for (let i = x0, index = 3*(j*W+x0); i < x1; i++) {
      let [u, v] = map((i + 0.5) / s, (j + 0.5) / s),
        x = Math.min(w - 2.01, Math.max(1, u - 0.5)),
        y = Math.min(h - 2.01, Math.max(1, v - 0.5)),
        ix = x | 0,
        iy = y | 0;
      let ax = weights(x - ix),
        ay = weights(y - iy);
      let r = 0,
        g = 0,
        b = 0;
      for (let t = 0; t < 4; t++) {
        let off = ((iy + t - 1) * w + ix - 1) * 4;
        for (let p = 0; p < 4; p++, off += 4) {
          let wt = ax[p] * ay[t];
          r += wt * D[off];
          g += wt * D[off + 1];
          b += wt * D[off + 2];
        }
      }
      out[index++] = r;
      out[index++] = g;
      out[index++] = b;
    }
  return out;
}
// Sample the raw rectified image before any white-frame, lighting or contrast operation.
// R-B represents warmth. The orthogonal G-(R+B)/2 signal is positive for
// green. Convert each observation to exactly the units of the tint slider.
function estimateTint(rgb, s) {
  const W = 88 * s,
    tiles = 12,
    bins = tiles * tiles;
  const cells = Array.from({ length: 3 * bins }, () => []);
  const step = Math.max(1, Math.round(0.4 * s));
  for (let y = 7 * s; y < 83 * s; y += step)
    for (let x = 7 * s; x < 81 * s; x += step) {
      const i = 3 * (y * W + x);
      const r = rgb[i],
        g = rgb[i + 1],
        b = rgb[i + 2];
      if (Math.min(r, g, b) < 6 || Math.max(r, g, b) > 249) continue;
      const l = 0.213 * r + 0.715 * g + 0.072 * b;
      if (l < 26 || l > 235) continue;
      const strength = tintResponse(l);
      const warmth = Math.abs(r - b) / strength;
      const amount = (g - (r + b) / 2) / (0.535 * strength);
      if (warmth > 38 || Math.abs(amount) > 156) continue;
      const band = l < 83 ? 0 : l < 169 ? 1 : 2;
      const row = Math.floor(((y / s - 7) * tiles) / 76);
      const col = Math.floor(((x / s - 7) * tiles) / 74);
      cells[band * bins + row * tiles + col].push([amount, warmth]);
    }
  // A large area of foliage or a pink wall must not outweigh evidence in
  // several tonal ranges. Cap each tile, then balance the three ranges.
  const bands = [[], [], []];
  function median(a) {
    a.sort((x, y) => x - y);
    return (a[a.length >> 1] + a[(a.length - 1) >> 1]) / 2;
  }
  for (let i = 0; i < cells.length; i++) {
    const points = cells[i];
    if (points.length < 8) continue;
    const m = median(points.map((p) => p[0]));
    const warm = median(points.map((p) => p[1]));
    const weight =
      Math.min(1, points.length / 24) / (1 + (warm / 18) ** 2 + (m / 68) ** 4);
    bands[Math.floor(i / bins)].push([m, weight]);
  }
  let samples = [],
    evidence = 0,
    ranges = 0;
  for (const group of bands) {
    const sum = group.reduce((a, p) => a + p[1], 0);
    if (sum >= 2) ranges++;
    evidence += sum;
    for (const [v, w] of group) samples.push([v, w / Math.max(12, sum)]);
  }
  if (evidence < 2) return 0;
  samples.sort((a, b) => a[0] - b[0]);
  const total = samples.reduce((a, p) => a + p[1], 0);
  let acc = 0,
    center = 0;
  for (const [v, w] of samples) {
    acc += w;
    if (acc >= total / 2) {
      center = v;
      break;
    }
  }
  // Downweight incompatible colors and reduce correction for ambiguous casts.
  let weight = 0,
    value = 0;
  for (const [v, w] of samples) {
    const k = w / (1 + ((v - center) / 18) ** 2);
    value += v * k;
    weight += k;
  }
  const confidence =
    Math.min(1, evidence / 16) *
    Math.min(1, weight / total / 0.75) *
    (ranges >= 2 ? 1 : 0.55);
  const result = (value / weight) * confidence * 0.9;
  return Math.abs(result) < 3
    ? 0
    : Math.round(Math.max(-65, Math.min(65, result)));
}

function tintResponse(l) {
  return 0.3 + 0.7 * (1 - Math.abs(l / 127.5 - 1));
}

// Apply creative adjustments only inside the fitted image window.
// A short inward feather keeps the exact outside pixels, including the inner rim.
function manualGrade(out, s, p, F = stock(), wb = null) {
  const {
    brightness = 0,
    contrast = 0,
    temperature = 0,
    hue = 0,
    shadows = 0,
    darks = 0,
    blacks = 0,
    whites = 0,
  } = p;
  if (
    !(
      wb ||
      brightness ||
      contrast ||
      temperature ||
      hue ||
      shadows ||
      darks ||
      blacks ||
      whites
    )
  )
    return;
  const W = F.w * s,
    x0 = Math.round(F.x * s),
    x1 = Math.round(F.right * s),
    y0 = Math.round(F.y * s),
    y1 = Math.round(F.bottom * s);
  let curve = new Float32Array(256),
    colors = [
      // Offset G against R+B without changing luminance or the R-B axis.
      0.47 * temperature + 0.382525 * hue,
      -0.05 * temperature - 0.152475 * hue,
      -0.48 * temperature + 0.382525 * hue,
    ];
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    let u = 0.5 + (v - 0.5) * Math.pow(2, contrast / 125);
    u +=
      brightness * 0.0027 +
      shadows * 0.0022 * Math.exp(-(((v - 0.28) / 0.215) ** 2)) +
      darks * 0.0018 * Math.exp(-(((v - 0.105) / 0.12) ** 2));
    u += 0.0019 * (blacks * (1 - v) ** 4 + whites * v ** 4);
    curve[i] = 255 * u - i;
  }
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const a = 4 * (y * W + x),
        l = Math.round(
          out[a] * 0.213 + out[a + 1] * 0.715 + out[a + 2] * 0.072,
        );
      const blend = Math.min(
        1,
        Math.min(x - x0, x1 - x - 1, y - y0, y1 - y - 1) / (s * 0.12),
      );
      const strength = tintResponse(l);
      for (let j = 0; j < 3; j++)
        out[a + j] +=
          blend *
          (curve[l] +
            colors[j] * strength +
            (wb ? out[a + j] * (wb[j] - 1) : 0));
    }
}

function grade(D, s, opt, cache = {}, F = stock()) {
  const X = F.x * 30,
    Y = F.y * 30,
    R = F.right * 30,
    B = F.bottom * 30;
  const W = s * F.w,
    H = s * F.h,
    out = new Uint8ClampedArray(W * H * 4),
    f = 30 / s;
  const p = 6,
    nx = F.w * 5,
    ny = F.h * 5,
    N = nx * ny;
  const min = Math.min,
    max = Math.max,
    lim = (v, m = 1) => min(m, max(0, v)),
    arr = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const mix = (a, b, t) => a + (b - a) * t,
    ease = (t) => lim(t) ** 2 * (3 - 2 * lim(t));
  const dist = (x, y) => min(x - X, R - x, y - Y, B - y);
  const preserve = opt.border !== "white";
  if (!preserve && !cache.fields) {
    const raw = arr(4, () => new Float64Array(N));

    for (let j = 0; j < H; j++)
      for (let i = 0; i < W; i++) {
        if (dist((i + 0.5) * f, (j + 0.5) * f) > -15) continue;
        let ind = (((j * f) / p) | 0) * nx + (((i * f) / p) | 0),
          id = (j * W + i) * 3;
        raw[3][ind]++;
        for (let c = 0; c < 3; c++) raw[c][ind] += D[id + c];
      }
    function gauss(array, sigma) {
      let r = Math.ceil(3 * sigma),
        kernel = arr(2 * r + 1, (i) => Math.exp(-0.5 * ((i - r) / sigma) ** 2));
      let f = new Float64Array(N),
        g = new Float64Array(N);
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++) {
          let i = y * nx + x;
          if (dist(x * p, y * p) > r * p + 10) continue;
          for (let q = max(-r, -x); q <= min(r, nx - 1 - x); q++)
            f[i] += kernel[q + r] * array[i + q];
        }
      for (let y = 0; y < ny; y++)
        for (let x = 0; x < nx; x++) {
          let i = y * nx + x;
          if (dist(x * p, y * p) > r * p + 10) continue;
          for (let q = max(-r, -y); q <= min(r, ny - 1 - y); q++)
            g[i] += kernel[q + r] * f[i + q * nx];
        }
      return g;
    }
    function field(sigma) {
      let [r, g, b, m] = raw.map((a) => gauss(a, sigma));
      return [r, g, b].map((a) => a.map((v, i) => v / (m[i] || 1)));
    }
    cache.fields = [field(1.05), field(3.3), field(6.5)];
  }
  let [f1, f2, f3] = cache.fields || [];
  function read(a, x, y) {
    x = lim(x / p - 0.5, nx - 1.0001);
    y = lim(y / p - 0.5, ny - 1.0001);
    let i = (y | 0) * nx + (x | 0),
      u = x % 1,
      v = y % 1;
    return mix(mix(a[i], a[i + 1], u), mix(a[i + nx], a[i + nx + 1], u), v);
  }
  // Interpolate the illumination over the emulsion, sampling well inside the frame.
  const mw = F.iw,
    mh = F.ih,
    mn = mw + 1;
  let surface = preserve
    ? null
    : (cache.surface ??= f3.map((a, c) => {
        let u = new Float64Array(mn * (mh + 1));
        for (let j = 0; j <= mh; j++)
          for (let i = 0; i <= mw; i++) {
            let x = X + i * 30,
              y = Y + j * 30,
              o = j * mn + i;
            let l = read(a, X - Math.min(57, X * 0.42), y),
              r = read(a, R + Math.min(52, (F.w * 30 - R) * 0.42), y),
              t = read(a, x, Y - Math.min(59, Y * 0.42)),
              b = read(a, x, B + 33);
            let v = mix(l, r, i / mw);
            let qt = ease(min(i, mw - i) / 6),
              qb = ease(min(i, mw - i) / 7);
            u[o] =
              v +
              Math.exp(-j / 13) * (t - v) * qt +
              Math.exp((j - mh) / 10) * (b - v) * qb;
          }
        let ref = u.slice();
        for (let k = 0; k < 180; k++)
          for (let j = 1; j < mh; j++)
            for (let i = 1; i < mw; i++) {
              let o = j * mn + i;
              let sum = u[o - 1] + u[o + 1] + u[o - mn] + u[o + mn];
              u[o] += 1.83 * ((sum + 0.018 * ref[o]) / 4.018 - u[o]);
            }
        return u;
      }));
  function white(a, x, y) {
    x = lim((x - X) / 30, mw - 0.0001);
    y = lim((y - Y) / 30, mh - 0.0001);
    let i = (y | 0) * mn + (x | 0),
      u = x % 1,
      v = y % 1;
    return mix(mix(a[i], a[i + 1], u), mix(a[i + mn], a[i + mn + 1], u), v);
  }

  // Estimate contrast from the actual print (exclude the surrounding paper).
  let hist = new Uint32Array(256),
    count = 0;
  for (let y = Math.round((F.y + 1.3) * s); y < (F.bottom - 1.7) * s; y += 4)
    for (let x = Math.round((F.x + 1.4) * s); x < (F.right - 1.6) * s; x += 4) {
      let i = (y * W + x) * 3;
      hist[Math.round(0.213 * D[i] + 0.715 * D[i + 1] + 0.072 * D[i + 2])]++;
      count++;
    }
  function quantile(q) {
    let a = 0;
    for (let i = 0; i < 256; i++) if ((a += hist[i]) >= q * count) return i;
    return 255;
  }
  const autoContrast = Math.round(
    max(0, min(15, (222 - (quantile(0.98) - quantile(0.02))) * 0.18)),
  );
  const contrast = opt.auto ? (opt.estimate ?? autoContrast) : 0;
  if (preserve) {
    for (let y = 0, q = 0, k = 0; y < H; y++)
      for (let x = 0; x < W; x++, q += 3, k += 4) {
        let l = D[q] * 0.213 + D[q + 1] * 0.715 + D[q + 2] * 0.072;
        let v = lim(l / 244);
        let d = dist((x + 0.5) * f, (y + 0.5) * f);
        let delta =
          (contrast / 100) * (l - 163) * 4 * v * (1 - v) * ease(d / 4);
        out[k] = D[q] + delta;
        out[k + 1] = D[q + 1] + delta;
        out[k + 2] = D[q + 2] + delta;
        out[k + 3] = 255;
      }
    return { out, autoContrast };
  }
  // Neutralize capture lighting from the paper independently of film tint.
  const gains = surface.map(() => new Float32Array(mn * (mh + 1)));
  for (let i = 0; i < gains[0].length; i++) {
    let [r, g, b] = surface.map((c) => c[i]);
    if (min(r, g, b) < 75) r = g = b = 226;
    let lum = 0.213 * r + 0.715 * g + 0.072 * b;
    const gain = Math.pow(226 / lum, opt.light / 100);
    gains[0][i] = gain * (opt.balance ? lum / r : 1);
    gains[1][i] = gain * (opt.balance ? lum / g : 1);
    gains[2][i] = gain * (opt.balance ? lum / b : 1);
  }
  for (let j = 0, o = 0; j < H; j++)
    for (let i = 0; i < W; i++, o += 3) {
      let x = (i + 0.5) * f,
        y = (j + 0.5) * f,
        d = dist(x, y),
        photo = ease((d + 2.5) / 5);
      let v0 = 0,
        v1 = 0,
        v2 = 0;
      if (photo > 0) {
        v0 = (D[o] + 14) * white(gains[0], x, y) - 14;
        v1 = (D[o + 1] + 14) * white(gains[1], x, y) - 14;
        v2 = (D[o + 2] + 14) * white(gains[2], x, y) - 14;
        let l = 0.213 * v0 + 0.715 * v1 + 0.072 * v2;
        let a = lim(l / 244),
          delta = (contrast / 100) * (l - 163) * 4 * a * (1 - a);
        v0 += delta;
        v1 += delta;
        v2 += delta;
      }
      for (let c = 0; c < 3; c++) {
        let v = c === 0 ? v0 : c === 1 ? v1 : v2;
        if (photo < 1) {
          let narrow = read(f1[c], x, y),
            broad = read(f2[c], x, y);
          let strength = max(
            0.15,
            0.92 * (1 - ease((x - 42) / 52)),
            0.68 * (1 - ease((F.h * 30 - y) / 60)),
            0.74 * (1 - ease((F.w * 30 - x) / 40)),
            0.62 * (1 - ease(y / 40)),
          );
          let shade = mix(broad, narrow, strength);
          let paper =
            238 +
            0.024 * (shade - 222) +
            (D[o + c] - shade) * Math.pow(232 / max(shade, 35), 0.63);
          v = mix(mix(D[o + c], paper, opt.frame / 100), v, photo);
        }
        if (v > 247) v = 247 + 8 * (1 - Math.exp((247 - v) / 8));
        out[(j * W + i) * 4 + 3] = 255;
        out[(j * W + i) * 4 + c] = Math.round(lim(v, 255));
      }
    }
  return { out, autoContrast };
}
// Run pixel operations in a dedicated thread, including when opened via file://.
function processJob({ data }) {
  try {
    let { D, w, h, P, refine, s, opt, mode, geo, base } = data;
    // Keep cached lighting data tied to the exact preview that produced it.
    let key = data.key ?? (self.serial || 0) + 1;
    if (data.key == null) self.serial = key;
    if (key !== self.lastKey || !self.cache) self.cache = {};
    self.lastKey = key;
    let confidence = 2000,
      film = data.film,
      unsure = false;
    if (!base) {
      self.cache = {};
      if (film === "paper") geo = { P, film, good:true };
      if (!geo) {
        const orient = !P,
          autoFilm = !film;
        if (!P) {
          let found = detect(D, w, h);
          P = found.P;
          confidence = found.confidence;
        }
        if (!film || orient) {
          const best = identify(D, w, h, P, film, orient);
          film = best.film;
          P = best.P;
          unsure = best.uncertain;
        }
        geo = geometry(D, w, h, P, refine, stock(film));
        if (autoFilm && orient && refine !== false) {
          const final = identify(D, w, h, geo.P, null, false);
          if (final.film !== film && !final.uncertain) {
            film = final.film;
            geo = geometry(D, w, h, geo.P, false, stock(film));
          }
          unsure = final.uncertain;
        }
        geo.good = geo.good && confidence > 810 && !unsure;
      }
      if (mode !== "outline") base = warp(D, w, h, geo, s);
    }
    const F = stock(geo?.film || film),
      template = F.id === "paper",
      instax = !template && F.id !== "p600";
    let result = { geo, key, film: F.id };
    let transfer = [];
    if (base) {
      const tintAmount = instax
        ? 0
        : (self.cache.tintAmount ??= opt.tintEstimate ?? estimateTint(base, s));
      let detected = template ? "paper" : opt.detected || kindOfPrint(base, s, F);
      let border = template ? "paper" : opt.border && opt.border !== "auto" ? opt.border : detected;
      result.detected = detected;
      const sig = JSON.stringify([
        border,
        opt.frame,
        opt.balance,
        opt.light,
        opt.auto,
        opt.estimate,
      ]);
      if (self.cache.sig !== sig) {
        self.cache.basic = grade(
          base,
          s,
          { ...opt, border, balance: !instax && opt.balance },
          self.cache,
          F,
        );
        self.cache.sig = sig;
      }
      let { out, autoContrast } = self.cache.basic;
      if (s < 30) out = out.slice();
      const hue = (opt.hue || 0) + (opt.tint ? tintAmount : 0);
      const wb =
        instax && opt.sceneWB
          ? (self.cache.wb ??= opt.wbEstimate || imageBalance(base, s, F))
          : null;
      manualGrade(out, s, { ...opt, hue }, F, wb);
      result.wb = wb;
      Object.assign(result, { out, autoContrast, tintAmount });
      transfer.push(out.buffer);
      if (s < 30) {
        result.base = base;
        transfer.push(base.buffer);
      } else self.cache = {};
    }
    self.postMessage(result, transfer);
  } catch (e) {
    self.postMessage({ error: String(e) });
  }
}
function imageWorker() {
  let code =
    [
      stock,
      stocks,
      shapeError,
      identify,
      imageBalance,
      hom,
      classify,
      kindAt,
      kindOfPrint,
      detect,
      spline,
      geometry,
      warp,
      tintResponse,
      estimateTint,
      manualGrade,
      grade,
      processJob,
    ]
      .map((f) => f.toString())
      .join("\n") + "\nself.onmessage=processJob";
  let url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
  let w = new Worker(url);
  URL.revokeObjectURL(url);
  return w;
}

// The outside of the paper may be missing. Fit four independent image edges
// near the expected window, using only the unmodified capture for sampling.
function windowCorners({D,w,h}, outer, film) {
  const f=stock(film), project=hom(outer);
  const corners=[[0,0],[1,0],[1,1],[0,1]];
  const nominal=corners.map(([u,v])=>project((f.x+u*f.iw)/f.w,(f.y+v*f.ih)/f.h));
  const bound=(v,max)=>Math.min(max,Math.max(0,v));
  const index=([x,y])=>4*(bound(Math.floor(y),h-1)*w+bound(Math.floor(x),w-1));
  const diff=(a,b)=>Math.max(Math.abs(D[a]-D[b]),Math.abs(D[a+1]-D[b+1]),Math.abs(D[a+2]-D[b+2]));
  const median=(values,p=.5)=>values.sort((a,b)=>a-b)[Math.floor(values.length*p)];
  function fit(seed,clipped) {
    const map=hom(seed);
    let score=0;
    const edges=corners.map((_,side)=>{
      const points=[];
      const locate=(t,d)=>map(...[[t,d],[1-d,t],[t,1-d],[d,t]][side]);
      // Keep the strongest coherent paper-to-image transition on each ray.
      for(let i=0;i<43;i++){
        const t=.09+.82*i/42;
        let best=12,depth;
        for(let j=clipped?1:-60;j<=(clipped?225:125);j+=2){
          const d=j/1000, outside=index(locate(t,d-.003)), inside=index(locate(t,d+.003));
          const flat=diff(outside,index(locate(t,d-.012)));
          const delta=diff(outside,inside);
          const strength=(delta+.35*diff(outside,index(locate(t,d+.008))))/
            (1+flat/25)/(1+Math.abs(d)*(clipped?5:20));
          if(strength>best){best=strength;depth=d;}
        }
        if(depth!=null)points.push([t,depth]);
      }
      let group=[],slope=0;
      for(const [t,d] of points)for(const [u,e] of points){
        if(u-t<.3)continue;
        const m=(e-d)/(u-t);
        if(Math.abs(m)>.25)continue;
        const hits=points.filter(([x,y])=>Math.abs(d+m*(x-t)-y)<.009);
        if(hits.length>group.length){group=hits;slope=m;}
      }
      if(group.length<15)return ()=>0;
      score+=group.length;
      // Fit the tilt robustly, then bias just inside slight paper curvature.
      const slopes=[];
      for(const [t,d] of group)for(const [u,e] of group)
        if(u-t>.2)slopes.push((e-d)/(u-t));
      if(slopes.length)slope=median(slopes);
      const intercept=median(group.map(([t,d])=>d-slope*t),.94)+.002;
      return t=>slope*t+intercept;
    });
    const P=corners.map(([x,y])=>{
      let a=x,b=y;
      for(let i=0;i<4;i++){
        a=x+(x?-1:1)*edges[x?1:3](b);
        b=y+(y?-1:1)*edges[y?2:0](a);
      }
      let [X,Y]=map(a,b);
      return [bound(X,w),bound(Y,h)];
    });
    return {P,score};
  }
  let best=fit(nominal,false);
  if(best.score<142){
    // When the paper is cut off, use the actual photo bounds as another seed.
    const all=corners.map(([x,y])=>[x*w,y*h]);
    const k=all.reduce((m,p,i)=>Math.hypot(p[0]-outer[0][0],p[1]-outer[0][1])<
      Math.hypot(all[m][0]-outer[0][0],all[m][1]-outer[0][1])?i:m,0);
    const rotated=all.slice(k).concat(all.slice(0,k));
    for(const seed of [outer,rotated]){
      let q=fit(seed,true);
      if(q.score>best.score+12)best=q;
    }
    if(best.score<40 && Math.abs(Math.log(w/h))<.09)return rotated;
  }
  // Crop the long dimension in the print plane, so a rectangular exposure
  // (including the 77 x 79 mm 600 opening) is not squeezed into a square.
  const len=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  const [a,b,c,d]=best.P;
  const ratio=(len(a,b)+len(d,c))/(len(b,c)+len(a,d));
  const expected=f.iw/f.ih;
  const aspect=Math.abs(Math.log(ratio/expected))<.15 ? expected : Math.abs(Math.log(ratio))<.12 ? 1 : ratio;
  const u=Math.min(1,1/aspect),v=Math.min(1,aspect),map=hom(best.P);
  return corners.map(([x,y])=>map(.5+(x-.5)*u,.5+(y-.5)*v));
}
