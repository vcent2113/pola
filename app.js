"use strict";
const $ = (s) => document.getElementById(s),
  show = (id, on) => $(id).toggleAttribute("hidden", !on);
const basicDefaults = {
  balance: true,
  tint: true,
  sceneWB: false,
  auto: true,
  frame: 100,
  light: 59,
};
const sliders = {
  brightness: "亮度",
  contrast: "对比度",
  temperature: "色温",
  hue: "色调",
  shadows: "阴影",
  darks: "暗部",
  blacks: "黑场",
  whites: "白场",
};
const manualDefaults = Object.fromEntries(
  Object.keys(sliders).map((id) => [id, 0]),
);
const defaults = { ...basicDefaults, ...manualDefaults };
const borderNames = {
  white: "白框",
  black: "黑框",
  gold: "金框",
  color: "彩框",
};
let list = [],
  current = null,
  mode = "after",
  format = "png",
  handlePoints = null,
  zoom = 1,
  shift = [0, 0],
  timer,
  toastTimer,
  active = false;
const view = $("view"),
  paper = $("paper"),
  canvas = $("photo"),
  ctx = canvas.getContext("2d");
document
  .querySelectorAll("[i]")
  .forEach((e) => (e.outerHTML = icons[e.getAttribute("i")]));
for (let [id, label, desc] of [
  ["balance", "自动白平衡", "用白框校正翻拍光源的色偏"],
  [
    "tint",
    "自动校正绿粉偏色",
    "只根据画面估算显影温度引起的偏色，正值往粉调，负值往绿调",
  ],
  [
    "sceneWB",
    "自动白平衡",
    "根据成像区内接近中性的颜色估算白平衡，保留边框原色",
  ],
  ["auto", "自动校准对比度", "根据照片明暗范围自动选择轻微的对比度增幅"],
]) {
  $("switches").insertAdjacentHTML(
    "beforeend",
    '<label title="' +
      desc +
      '">' +
      label +
      (id === "auto"
        ? '<small id="est"></small>'
        : id === "tint"
          ? '<small id="cast"></small>'
          : "") +
      '<input type="checkbox" role="switch" id="' +
      id +
      (basicDefaults[id] ? '" checked></label>' : '"></label>'),
  );
}
for (const [id, label] of Object.entries({
  frame: "白框均匀度",
  light: "阴影补偿",
  ...sliders,
})) {
  const manual = id in sliders;
  $(manual ? "edits" : "sliders").insertAdjacentHTML(
    "beforeend",
    '<label id="l' +
      id +
      '"><span class="row">' +
      label +
      '<output id="v' +
      id +
      '"></output></span><input type="range" id="' +
      id +
      '" min="' +
      (manual ? -100 : 0) +
      '" max="100" value="' +
      defaults[id] +
      '"></label>',
  );
}
// Touch browsers do not consistently dispatch dblclick on a native range.
// Recognize two short stationary taps, ignoring drags, page scrolls and pinches.
for (const el of document.querySelectorAll('input[type="range"]')) {
  const resetValue = () => {
    if (active || el.disabled || !current) return;
    el.value = el.defaultValue;
    el.dispatchEvent(new Event("input", { bubbles: true }));
  };
  el.title = "双击恢复默认值";
  el.ondblclick = resetValue;
  let start, previous;
  const distance = (a, b) =>
    Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  const cancel = () => {
    start = previous = null;
  };
  el.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length !== 1) return cancel();
      start = { point: e.touches[0], time: e.timeStamp };
    },
    { passive: true },
  );
  el.addEventListener(
    "touchmove",
    (e) => {
      if (
        !start ||
        e.touches.length !== 1 ||
        distance(start.point, e.touches[0]) > 10
      )
        cancel();
    },
    { passive: true },
  );
  el.addEventListener("touchcancel", cancel);
  el.addEventListener(
    "touchend",
    (e) => {
      const point = e.changedTouches[0];
      if (
        !start ||
        e.touches.length ||
        e.timeStamp - start.time > 280 ||
        distance(start.point, point) > 10
      )
        return cancel();
      start = null;
      if (
        previous &&
        e.timeStamp - previous.time < 360 &&
        distance(previous.point, point) < 30
      ) {
        if (e.cancelable) e.preventDefault();
        cancel();
        resetValue();
      } else previous = { point, time: e.timeStamp };
    },
    { passive: false },
  );
}
for (let b of document.querySelectorAll(".head")) {
  b.onclick = () => {
    const key = b.getAttribute("aria-controls"),
      open = b.getAttribute("aria-expanded") !== "true";
    b.setAttribute("aria-expanded", String(open));
    show(key, open);
    if (key === "manual") show("zero", open);
    if (key === "basic") show("reset", open);
  };
}
function fillRange(el, v) {
  el.value = v;
  el.style.setProperty(
    "--fill",
    (100 * (v - el.min)) / (el.max - el.min) + "%",
  );
}
function controls() {
  const opt = current?.opt || defaults;
  const detected = current?.detected || "white",
    override = current?.border || "auto";
  const kind = override === "auto" ? detected : override,
    protect = kind !== "white";
  $("detected").textContent = "自动 · " + borderNames[detected];
  $("border").value = override;
  $("film").dataset.border = kind;
  const f = stock(current?.film),
    instax = f.id !== "p600";
  $("modelAuto").textContent =
    "自动 · " + stock(current?.recognized || f.id).name;
  $("stockName").textContent = f.name;
  $("model").value = current?.manualFilm || "auto";
  $("stockSize").textContent = f.w + " × " + f.h + " mm";
  const px = Math.min(38 / f.h, 40 / f.w);
  $("film").style.width = px * f.w + "px";
  $("film").style.height = px * f.h + "px";
  $("film").style.padding = px * f.y + "px 0 0 " + px * f.x + "px";
  $("film").firstElementChild.style.width = f.iw * px + "px";
  $("film").firstElementChild.style.height = f.ih * px + "px";
  $("balance").parentElement.hidden = instax;
  $("tint").parentElement.hidden = instax;
  $("sceneWB").parentElement.hidden = !instax;
  $("dims").textContent = dimensions(true).join(" × ") + " px";
  show("guard", protect);
  for (let [id, val] of Object.entries(opt)) {
    let el = $(id),
      disabled = protect && ["balance", "frame", "light"].includes(id);
    el.disabled = active || disabled;
    if (el.type === "checkbox") el.checked = !disabled && val;
    else {
      let v = disabled ? 0 : val;
      fillRange(el, v);
      $("v" + id).textContent = disabled
        ? "已停用"
        : id in sliders
          ? (v > 0 ? "+" : "") + v
          : v + "%";
    }
  }
  const amount = current?.tintAmount;
  $("cast").textContent =
    !opt.tint || amount == null
      ? ""
      : amount > 0
        ? "向粉 +" + amount
        : amount < 0
          ? "向绿 " + amount
          : "0";
  $("est").textContent =
    opt.auto && current?.estimate != null ? "+" + current.estimate : "";
}
$("model").onchange = async () => {
  if (active || !source || !current?.P) {
    controls();
    return;
  }
  const chosen = $("model").value,
    manual = chosen === "auto" ? undefined : chosen;
  lock(true);
  wait("正在按相纸规格校正…");
  try {
    const res = await job({
      ...pixels(source),
      P: scaled(current.P, source),
      refine: false,
      s: 10,
      film: manual,
      opt: { ...settings(current), detected: undefined },
    });
    current.manualFilm = manual;
    current.review = !res.geo.good;
    savePreview(current, res);
    setMode("after");
    roll();
    if (current.review) notify("请核对相纸规格和四角位置");
  } catch (e) {
    notify("切换相纸规格失败，请检查边框");
  } finally {
    lock(false);
  }
};
$("border").onchange = () => {
  current.border = $("border").value;
  adjust();
};
$("zero").onclick = () => {
  Object.assign(current.opt, manualDefaults);
  adjust();
};
function settings(item) {
  return {
    ...item.opt,
    border: item.border || "auto",
    detected: item.detected,
  };
}
function notify(msg, ms = 3200) {
  clearTimeout(toastTimer);
  $("notice").textContent = msg;
  show("notice", true);
  toastTimer = setTimeout(() => show("notice", false), ms);
}
function wait(t) {
  $("wait").textContent = t;
  show("wait", !!t);
}
function lock(v) {
  active = v;
  document
    .querySelectorAll("main button, main input,main select,#add,#demo")
    .forEach((b) => (b.disabled = v));
  if (!v) {
    wait("");
    controls();
  }
}
function make(w, h) {
  let c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}
function toBlob(c, type = "image/png") {
  return new Promise((resolve, reject) =>
    c.toBlob(
      (b) => (b ? resolve(b) : reject(Error("图像编码失败"))),
      type,
      0.97,
    ),
  );
}
const sample = new Image();
sample.src = sampleURI;
async function demoInput() {
  await sample.decode();
  return sample;
}
let decoder;
function loadDecoder() {
  if (typeof HeicTo === "function") return Promise.resolve();
  return (decoder ??= new Promise((ok, no) => {
    let s = document.createElement("script");
    s.src = "heic-to.js";
    s.onload = ok;
    s.onerror = no;
    document.head.append(s);
  }));
}
async function inspectFile(file) {
  const bytes = new Uint8Array(await file.slice(0, 96).arrayBuffer());
  const sig = String.fromCharCode(...bytes);
  if (sig.startsWith("\xff\xd8")) return "image/jpeg";
  if (sig.startsWith("\x89PNG")) return "image/png";
  if (sig.startsWith("GIF8")) return "image/gif";
  if (sig.startsWith("BM")) return "image/bmp";
  if (sig.startsWith("RIFF") && sig.includes("WEBP")) return "image/webp";
  if (sig.slice(4, 8) === "ftyp") {
    if (/avif|avis/.test(sig)) return "image/avif";
    if (/hei[cfxsvm]|hev[cx]|mi[f1]1|msf1/.test(sig)) return "image/heic";
  }
  if (/^(II\x2a\x00|MM\x00\x2a)/.test(sig)) return "image/tiff";
  if (sig.startsWith("\xff\x0a") || sig.slice(4, 8) === "JXL ")
    return "image/jxl";
  if (/\.(heic|heif|hif)$/i.test(file.name)) return "image/heic";
  if (
    !/^image\/(jpeg|png|avif|webp|bmp|heic|heif|gif|tiff|jxl)/i.test(file.type)
  )
    throw Error("不支持此图片格式");
  return file.type;
}
async function decode(item, limit) {
  let im;
  if (item.demo) im = await demoInput();
  else {
    const type = (item.type ??= await inspectFile(item.file));
    const blob =
      item.file.type === type
        ? item.file
        : item.file.slice(0, item.file.size, type);
    try {
      im = await createImageBitmap(blob, { imageOrientation: "from-image" });
    } catch {
      if (/hei[cf]/i.test(type)) {
        await loadDecoder();
        im = await HeicTo({ blob, type: "bitmap" });
      } else {
        im = new Image();
        let url = URL.createObjectURL(blob);
        im.src = url;
        try {
          await im.decode();
        } finally {
          URL.revokeObjectURL(url);
        }
      }
    }
  }
  let k = Math.min(1, limit / Math.max(im.width, im.height)),
    c = make(Math.round(im.width * k), Math.round(im.height * k));
  if (c.width < 80 || c.height < 80) throw Error("图片太小");
  let g = c.getContext("2d");
  g.imageSmoothingQuality = "high";
  g.drawImage(im, 0, 0, c.width, c.height);
  im.close?.();
  return c;
}
function pixels(c) {
  return {
    w: c.width,
    h: c.height,
    D: c.getContext("2d").getImageData(0, 0, c.width, c.height).data,
  };
}
function scaled(P, c) {
  return P.map(([x, y]) => [x * c.width, y * c.height]);
}
function normalized(P, c) {
  return P.map(([x, y]) => [x / c.width, y / c.height]);
}
let worker = imageWorker(),
  chain = Promise.resolve();
function job(data) {
  let run = () =>
    new Promise((ok, no) => {
      worker.onmessage = (e) =>
        e.data.error ? no(Error(e.data.error)) : ok(e.data);
      worker.onerror = (e) => {
        no(Error(e.message));
        worker.terminate();
        worker = imageWorker();
      };
      worker.postMessage(data, data.D ? [data.D.buffer] : []);
    });
  let task = chain.then(run, run);
  chain = task.catch(() => {});
  return task;
}
function fromResult(res, s) {
  const f = stock(res.film);
  let c = make(f.w * s, f.h * s);
  c.stock = f;
  c.getContext("2d").putImageData(
    new ImageData(res.out, c.width, c.height),
    0,
    0,
  );
  return c;
}
function thumb(c) {
  let t = make(Math.round((146 * c.width) / c.height), 146);
  t.getContext("2d").drawImage(c, 0, 0, t.width, t.height);
  return t.toDataURL("image/jpeg", 0.9);
}
function roll() {
  let scroll = $("thumbs").scrollLeft;
  $("thumbs").replaceChildren();
  $("roll").classList.toggle("batch", list.length > 1);
  for (let item of list) {
    let t = document.createElement("div");
    if (item === current) t.className = "current";
    let pick = document.createElement("button");
    pick.className = "pick";
    pick.title = item.name + (item.film ? " · " + stock(item.film).name : "");
    if (item.thumb) {
      let img = new Image();
      img.src = item.thumb;
      img.alt = item.name;
      pick.append(img);
    } else pick.textContent = "…";
    if (item.demo || item.error || item.review) {
      let tag = document.createElement("span");
      tag.textContent = item.demo ? "示例" : item.error ? "失败" : "请检查";
      pick.append(tag);
    }
    pick.onclick = () => select(item);
    t.append(pick);
    if (!item.demo) {
      let del = document.createElement("button");
      del.className = "del";
      del.title = "移除 " + item.name;
      del.innerHTML = icons.X;
      del.onclick = () => {
        let i = list.indexOf(item);
        list.splice(i, 1);
        if (!list.length) startDemo();
        else if (item === current) select(list[Math.min(i, list.length - 1)]);
        else roll();
      };
      t.append(del);
    }
    $("thumbs").append(t);
  }
  show("all", list.length > 1);
  $("all").innerHTML =
    icons.Package +
    "打包下载全部 (" +
    list.filter((x) => !x.error && !x.demo).length +
    ")";
  $("thumbs").scrollLeft = scroll;
  if (active) lock(true);
}
let source = null,
  base = null,
  preview = null,
  version = 0;
function layout() {
  if (!canvas.width) return;
  let compact = document.body.classList.contains("compact");
  let f =
    Math.min(
      (view.clientWidth - (compact ? 108 : 44)) / canvas.width,
      (view.clientHeight - (compact ? 20 : 146)) / canvas.height,
    ) * zoom;
  let w = canvas.width * f,
    h = canvas.height * f;
  paper.style.width = w + "px";
  paper.style.height = h + "px";
  let lim = (a, b) => Math.max(-b, Math.min(b, a));
  shift[0] = lim(shift[0], Math.max(0, (w - view.clientWidth) / 2 + 50));
  shift[1] = lim(shift[1], Math.max(0, (h - view.clientHeight) / 2 + 60));
  paper.style.transform = "translate(" + shift[0] + "px," + shift[1] + "px)";
  $("fit").textContent = Math.round(zoom * 100) + "%";
  view.classList.toggle("moving", zoom > 1 || mode === "edit");
  view.style.cursor = zoom > 1 ? "grab" : "default";
}
// Share canvas: sample only the emulsion. Three separable box passes run at
// reduced resolution for consistent blur on browsers without CanvasFilter.
let soft = true;
function dimensions(full) {
  if (!$("share").checked) {
    const f = stock(current?.film),
      s = full ? 30 : 10;
    return [f.w * s, f.h * s];
  }
  const [x, y] = $("ratio").value.split(":").map(Number);
  const unit = Math.floor((full ? 3240 : 1080) / Math.max(x, y));
  return [unit * x, unit * y];
}
function soften(c, r) {
  const g = c.getContext("2d"),
    w = c.width,
    h = c.height,
    img = g.getImageData(0, 0, w, h);
  let a = img.data,
    b = new Uint8ClampedArray(a.length);
  function pass(n, m, stride, line) {
    for (let j = 0; j < m; j++)
      for (let k = 0; k < 3; k++) {
        let o = j * line + k,
          sum = 0;
        for (let i = -r; i <= r; i++)
          sum += a[o + Math.max(0, Math.min(n - 1, i)) * stride];
        for (let i = 0; i < n; i++) {
          b[o + i * stride] = sum / (2 * r + 1);
          sum +=
            a[o + Math.min(n - 1, i + r + 1) * stride] -
            a[o + Math.max(0, i - r) * stride];
        }
      }
    [a, b] = [b, a];
  }
  for (let i = 0; i < 3; i++) {
    pass(w, h, 4, w * 4);
    pass(h, w, w * 4, 4);
  }
  g.putImageData(img, 0, 0);
}
function compose(c, full = false) {
  if (!$("share").checked) return c;
  const [W, H] = dimensions(full),
    result = make(W, H),
    g = result.getContext("2d");
  const f = c.stock,
    s = c.width / f.w,
    tw = (f.iw - 0.8) * s,
    th = (f.ih - 0.8) * s,
    fit = Math.max(W / tw, H / th),
    sw = W / fit,
    sh = H / fit;
  const crop = [
    (f.x + f.iw / 2) * s - sw / 2,
    (f.y + f.ih / 2) * s - sh / 2,
    sw,
    sh,
  ];
  g.imageSmoothingQuality = "high";
  if (soft) {
    const scale = 510 / Math.max(W, H),
      small = make(Math.round(W * scale), Math.round(H * scale));
    const a = small.getContext("2d");
    a.imageSmoothingQuality = "high";
    a.drawImage(c, ...crop, 0, 0, small.width, small.height);
    soften(small, Math.max(1, Math.round(+$("radius").value * 0.19)));
    g.drawImage(small, 0, 0, W, H);
    small.width = 1;
  } else g.drawImage(c, ...crop, 0, 0, W, H);
  const k =
    (Math.min(W / c.width, H / c.height) * Number($("scale").value)) / 100;
  const w = Math.round(c.width * k),
    h = Math.round(c.height * k);
  g.drawImage(c, Math.round((W - w) / 2), Math.round((H - h) / 2), w, h);
  return result;
}
function shareControls() {
  const enabled = $("share").checked;
  show("shareconfig", enabled);
  show("lblur", soft);
  $("clear").setAttribute("aria-pressed", String(!soft));
  $("blur").setAttribute("aria-pressed", String(soft));
  for (let id of ["scale", "radius"]) {
    fillRange($(id), +$(id).value);
    $(id === "scale" ? "vscale" : "vblur").textContent = $(id).value + "%";
  }
  $("dims").textContent = dimensions(true).join(" × ") + " px";
  if (preview) setMode("after");
}
for (let id of ["share", "ratio", "scale", "radius"])
  $(id).oninput = shareControls;
$("clear").onclick = () => {
  soft = false;
  shareControls();
};
$("blur").onclick = () => {
  soft = true;
  shareControls();
};

function draw() {
  let c = mode === "after" ? preview : source;
  if (!c) return;
  if (mode === "after") c = compose(c);
  canvas.width = c.width;
  canvas.height = c.height;
  ctx.drawImage(c, 0, 0);
  show("zoom", mode !== "edit");
  show("paperChoice", mode !== "edit");
  show("editing", mode === "edit");
  show("guides", mode === "edit");
  for (let id of ["before", "after"]) $(id).classList.toggle("on", id === mode);
  document
    .querySelectorAll(".stagebar,aside,#roll")
    .forEach((el) => (el.inert = mode === "edit"));
  document.querySelector(".stagebar").style.visibility =
    mode === "edit" ? "hidden" : "visible";
  paper.querySelectorAll(".handle").forEach((h) => h.remove());
  if (mode === "edit") handles();
  layout();
}
function setMode(m) {
  mode = m;
  shift = [0, 0];
  zoom = 1;
  draw();
}
function savePreview(item, res) {
  item.film = res.film;
  if (!item.manualFilm) item.recognized = res.film;
  item.wb = res.wb;
  item.tintAmount = res.tintAmount;
  item.estimate = res.autoContrast;
  item.detected = res.detected;
  let c = fromResult(res, 10);
  item.thumb = thumb(c);
  if (item === current) {
    base = res.base;
    item.key = res.key;
    preview = c;
    draw();
    controls();
  }
}
async function processOne(item) {
  let c = await decode(item, 1600),
    r = await job({
      ...pixels(c),
      s: 10,
      opt: { ...settings(item), detected: undefined },
      film: item.manualFilm || item.film,
      P: item.P && scaled(item.P, c),
      refine: !item.P,
    });
  item.P = normalized(r.geo.P, c);
  item.review = !r.geo.good;
  item.error = false;
  if (item === current) source = c;
  savePreview(item, r);
  return r;
}
async function select(item) {
  if (active) return;
  current = item;
  controls();
  roll();
  zoom = 1;
  shift = [0, 0];
  mode = "after";
  lock(true);
  wait("正在校正…");
  try {
    await processOne(item);
    if (item.review) notify("请检查识别结果，必要时手动调整边框");
  } catch (e) {
    fail(item, e);
  } finally {
    lock(false);
    roll();
    $("thumbs")
      .querySelector(".current")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}
function fail(item, e) {
  item.error = true;
  console.error(e);
  if (item === current) {
    preview = source = base = null;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  }
  notify(item.name + " 无法读取，请尝试 JPEG 或 PNG", 5500);
}
function entry(file) {
  return {
    name: file?.name || "雨夜街景 · 示例",
    file,
    demo: !file,
    P: file
      ? null
      : [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
    opt: { ...defaults },
  };
}
async function startDemo() {
  list = [entry()];
  await select(list[0]);
}
async function add(files) {
  if (active || mode === "edit") {
    notify("请先完成当前操作");
    return;
  }
  let batch = Array.from(files)
    .filter((f) => f.size > 0)
    .map(entry);
  if (!batch.length) return notify("请选择有效的照片文件");
  if ($("same").checked) batch.forEach((i) => (i.opt = { ...current.opt }));
  list = list.filter((i) => !i.demo);
  list.push(...batch);
  current = batch[0];
  mode = "after";
  zoom = 1;
  shift = [0, 0];
  controls();
  lock(true);
  roll();
  try {
    for (let [i, item] of batch.entries()) {
      wait("正在校正 " + (i + 1) + " / " + batch.length);
      try {
        await processOne(item);
      } catch (e) {
        fail(item, e);
      }
      roll();
    }
  } finally {
    lock(false);
    roll();
  }
  let ok = batch.find((x) => !x.error);
  if (current.error && ok) await select(ok);
  if (batch.some((i) => i.error))
    notify("部分文件无法读取，请检查标记为失败的照片", 6000);
  else if (batch.some((i) => i.review))
    notify("部分边框需要检查，请点击缩略图确认", 6000);
}
function handles() {
  function reposition() {
    $("poly").setAttribute(
      "points",
      handlePoints.map(([x, y]) => x * 1000 + "," + y * 1000).join(" "),
    );
    paper.querySelectorAll(".handle").forEach((b, i) => {
      b.style.left = handlePoints[i][0] * 100 + "%";
      b.style.top = handlePoints[i][1] * 100 + "%";
    });
  }
  handlePoints.forEach(([x, y], i) => {
    let b = document.createElement("button");
    b.className = "handle" + (i === 0 ? " first" : "");
    b.ariaLabel = ["左上角", "右上角", "右下角", "左下角"][i];
    b.onpointerdown = (e) => {
      b.setPointerCapture(e.pointerId);
      e.stopPropagation();
    };
    b.onpointermove = (e) => {
      if (!b.hasPointerCapture(e.pointerId)) return;
      let r = paper.getBoundingClientRect();
      handlePoints[i] = [
        (e.clientX - r.x) / r.width,
        (e.clientY - r.y) / r.height,
      ].map((a) => Math.max(0, Math.min(1, a)));
      reposition();
    };
    b.onkeydown = (e) => {
      let d = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      }[e.key];
      if (d) {
        e.preventDefault();
        handlePoints[i] = handlePoints[i].map((v, k) =>
          Math.max(0, Math.min(1, v + 0.002 * d[k])),
        );
        reposition();
      }
    };
    paper.append(b);
  });
  reposition();
}
$("outline").onclick = () => {
  if (!source) return;
  handlePoints = structuredClone(current.P);
  setMode("edit");
  notify("拖动四角对齐相纸外沿，实心点为左上角");
};
$("turn").onclick = () => {
  handlePoints.unshift(handlePoints.pop());
  draw();
};
$("cancel").onclick = () => setMode("after");
$("detectAgain").onclick = async () => {
  lock(true);
  try {
    let r = await job({
      ...pixels(source),
      film: current.manualFilm,
      mode: "outline",
    });
    handlePoints = normalized(r.geo.P, source);
    draw();
  } finally {
    lock(false);
  }
};
$("apply").onclick = async () => {
  if (
    handlePoints.some(([x, y], i) => {
      let [a, b] = handlePoints[(i + 1) % 4],
        [c, d] = handlePoints[(i + 2) % 4];
      return (a - x) * (d - y) - (b - y) * (c - x) < 0.01;
    })
  )
    return notify("四角不能交叉或重叠");
  lock(true);
  wait("正在调整边框…");
  try {
    let r = await job({
      ...pixels(source),
      s: 10,
      opt: { ...settings(current), detected: undefined },
      film: current.manualFilm,
      P: scaled(handlePoints, source),
      refine: false,
    });
    current.P = structuredClone(handlePoints);
    current.review = false;
    savePreview(current, r);
    setMode("after");
    roll();
  } catch {
    notify("边框校正失败，请重新选取四角");
  } finally {
    lock(false);
  }
};
$("before").onclick = () => setMode("before");
$("after").onclick = () => setMode("after");
$("plus").onclick = () => {
  zoom = Math.min(4, zoom + 0.25);
  layout();
};
$("minus").onclick = () => {
  zoom = Math.max(0.5, zoom - 0.25);
  layout();
};
$("expand").onclick = $("fit").onclick = () => {
  zoom = 1;
  shift = [0, 0];
  layout();
};
let drag;
view.onpointerdown = (e) => {
  if (zoom > 1) {
    drag = [e.clientX - shift[0], e.clientY - shift[1]];
    view.setPointerCapture(e.pointerId);
  }
};
view.onpointermove = (e) => {
  if (drag && view.hasPointerCapture(e.pointerId)) {
    shift = [e.clientX - drag[0], e.clientY - drag[1]];
    layout();
  }
};
view.onlostpointercapture = () => (drag = null);
new ResizeObserver(layout).observe(view);
function adjust() {
  let item = current,
    seq = ++version;
  controls();
  if ($("same").checked) list.forEach((x) => (x.opt = { ...item.opt }));
  if (!base || item.error) return;
  if (mode !== "after") setMode("after");
  clearTimeout(timer);
  timer = setTimeout(async () => {
    if (seq !== version || item !== current || active) return;
    try {
      let r = await job({
        base,
        key: item.key,
        film: item.film,
        s: 10,
        opt: settings(item),
      });
      if (item === current && seq === version && !active && mode !== "edit") {
        savePreview(item, r);
        roll();
      }
    } catch {
      notify("预览更新失败，请重新选择照片");
    }
  }, 110);
}
for (let id of Object.keys(defaults))
  $(id).oninput = () => {
    let el = $(id);
    current.opt[id] = el.type === "checkbox" ? el.checked : +el.value;
    adjust();
  };
$("reset").onclick = () => {
  Object.assign(current.opt, basicDefaults);
  adjust();
};
$("same").onchange = () => {
  if ($("same").checked) {
    adjust();
    notify("已同步调节参数，相纸规格和边框按照片保留");
  }
};
$("more").onclick = $("add").onclick = () => $("files").click();
$("files").onchange = (e) => {
  add(e.target.files);
  e.target.value = "";
};
window.ondragover = (e) => {
  e.preventDefault();
  show("drop", true);
};
window.ondragleave = (e) => {
  if (!e.relatedTarget) show("drop", false);
};
window.ondrop = (e) => {
  e.preventDefault();
  show("drop", false);
  add(e.dataTransfer.files);
};
$("help").onclick = () => $("guide").showModal();
$("close").onclick = () => $("guide").close();
$("demo").onclick = () => {
  $("guide").close();
  if (mode === "edit") setMode("after");
  if (list.some((x) => !x.demo)) {
    notify("请先移除已导入的照片，再打开示例");
    return;
  }
  let d = list.find((i) => i.demo);
  if (!d) {
    d = entry();
    list.push(d);
  }
  select(d);
};
for (let id of ["png", "jpg"])
  $(id).onclick = () => {
    format = id;
    for (let k of ["png", "jpg"]) $(k).classList.toggle("on", id === k);
  };
// Standard ZIP store, since the source PNG and JPEG data are already compressed.
const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
  for (let n = 0; n < 8; n++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
  return i;
});
async function zip(items) {
  let local = [],
    directory = [],
    pos = 0,
    ds = 0;
  for (let { name, blob } of items) {
    let bytes = new Uint8Array(await blob.arrayBuffer()),
      crc = -1;
    for (let b of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ b) & 255];
    let path = new TextEncoder().encode(name);
    let hdr = new DataView(new ArrayBuffer(30));
    hdr.setUint32(0, 0x04034b50, true);
    hdr.setUint16(4, 20, true);
    hdr.setUint16(6, 2048, true);
    hdr.setUint16(12, 33, true);
    hdr.setUint32(14, ~crc, true);
    hdr.setUint32(18, blob.size, true);
    hdr.setUint32(22, blob.size, true);
    hdr.setUint16(26, path.length, true);
    let c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    new Uint8Array(c.buffer).set(new Uint8Array(hdr.buffer, 4), 6);
    c.setUint32(42, pos, true);
    local.push(hdr, path, blob);
    directory.push(c, path);
    ds += 46 + path.length;
    pos += 30 + path.length + blob.size;
    if (pos + ds > 4294967295) throw Error("请分批导出小于 4 GB 的文件");
  }
  let end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, items.length, true);
  end.setUint16(10, items.length, true);
  end.setUint32(12, ds, true);
  end.setUint32(16, pos, true);
  return new Blob([...local, ...directory, end], { type: "application/zip" });
}
function save(blob, name) {
  let a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
async function exportFiles(many) {
  let items = (many ? list.filter((x) => !x.demo) : [current]).filter(
    (i) => !i.error,
  );
  if (!items.length) return notify("没有可导出的照片");
  lock(true);
  let results = [];
  try {
    for (let [idx, item] of items.entries()) {
      wait("正在导出 " + (idx + 1) + " / " + items.length);
      let src = await decode(item, 4608);
      let res = await job({
        ...pixels(src),
        s: 30,
        film: item.film,
        opt: {
          ...settings(item),
          estimate: item.estimate,
          tintEstimate: item.tintAmount,
          wbEstimate: item.wb,
        },
        P: scaled(item.P, src),
        refine: false,
      });
      src.width = 1;
      let c = compose(fromResult(res, 30), true),
        blob = await toBlob(c, format === "png" ? "image/png" : "image/jpeg");
      c.width = 1;
      let stem =
        item.name.replace(/\.[^.]*$/, "").replace(/[\\/:*?"<>|]/g, "_") +
        (item.film === "p600" ? "-600" : "-instax-" + item.film);
      let name = stem + "." + format,
        n = 1;
      while (results.some((x) => x.name === name))
        name = stem + "-" + ++n + "." + format;
      results.push({ name, blob });
    }
    if (many) {
      wait("正在打包…");
      save(await zip(results), "Frame600-" + format + ".zip");
    } else save(results[0].blob, results[0].name);
    notify("已生成 " + results.length + " 张照片");
  } catch (e) {
    console.error(e);
    notify("导出失败，请尝试减少照片数量或改用 JPEG", 5000);
  } finally {
    lock(false);
  }
}
$("download").onclick = () => exportFiles(false);
$("all").onclick = () => exportFiles(true);
controls();
shareControls();
startDemo();
// Keep a compact preview in view while changing settings on narrow screens.
const narrow = matchMedia("(max-width:760px) and (min-height:620px)");
function compactPreview() {
  let main = document.querySelector("main"),
    stage = $("stage"),
    body = document.body;
  const small = body.classList.contains("compact");
  const want =
    narrow.matches &&
    mode !== "edit" &&
    main.getBoundingClientRect().top < (small ? -70 : -160);
  if (small === want) return;
  if (want) {
    const old = stage.offsetHeight;
    body.classList.add("compact");
    main.style.setProperty(
      "--reserve",
      Math.max(0, old - stage.offsetHeight) + "px",
    );
    zoom = 1;
    shift = [0, 0];
  } else {
    body.classList.remove("compact");
    main.style.removeProperty("--reserve");
  }
  layout();
}
window.addEventListener("scroll", compactPreview, { passive: true });
window.addEventListener("resize", compactPreview);
