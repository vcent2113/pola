"use strict";
const $ = (s) => document.getElementById(s),
  show = (id, on) => $(id).toggleAttribute("hidden", !on);
const defaults = {
  balance: true,
  tint: true,
  auto: true,
  contrast: 0,
  frame: 100,
  light: 59,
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
  ["balance", "自动白平衡", "以相纸白框为参照，校准冷暖色温"],
  ["tint", "自动校准红绿偏色", "按白框实测的红绿比例消除偏色"],
  ["auto", "自动校准对比度", "根据照片明暗范围自动选择轻微的对比度增幅"],
]) {
  $("switches").insertAdjacentHTML(
    "beforeend",
    '<label title="' +
      desc +
      '">' +
      label +
      (id === "auto" ? '<small id="est"></small>' : "") +
      '<input type="checkbox" role="switch" id="' +
      id +
      '" checked></label>',
  );
}
for (let [id, label] of [
  ["contrast", "手动对比度"],
  ["frame", "白框均匀度"],
  ["light", "阴影补偿"],
]) {
  $("sliders").insertAdjacentHTML(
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
      (id === "contrast" ? -30 : 0) +
      '" max="' +
      (id === "contrast" ? 30 : 100) +
      '"></label>',
  );
}
function controls() {
  let opt = current?.opt || defaults;
  for (let [id, v] of Object.entries(opt)) {
    let el = $(id);
    if (el.type === "checkbox") el.checked = v;
    else {
      el.value = v;
      el.style.setProperty(
        "--fill",
        (100 * (v - el.min)) / (el.max - el.min) + "%",
      );
      $("v" + id).textContent =
        (id === "contrast" && v > 0 ? "+" : "") +
        v +
        (id === "contrast" ? "" : "%");
    }
  }
  show("lcontrast", !opt.auto);
  $("est").textContent =
    opt.auto && current?.estimate != null ? "+" + current.estimate : "";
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
    .querySelectorAll("main button, main input,#add,#demo")
    .forEach((b) => (b.disabled = v));
  if (!v) wait("");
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
  const c = make(1800, 2200),
    g = c.getContext("2d");
  let bg = g.createLinearGradient(0, 0, 1800, 2200);
  bg.addColorStop(0, "#847562");
  bg.addColorStop(1, "#483c32");
  g.fillStyle = bg;
  g.fillRect(0, 0, 1800, 2200);
  g.translate(900, 1100);
  g.rotate(-0.108);
  g.transform(1, 0, 0.036, 1, 0, 0);
  g.scale(16, 16);
  g.translate(-44, -53.5);
  g.fillStyle = "#f5f1e2";
  g.shadowColor = "#17100488";
  g.shadowBlur = 45;
  g.shadowOffsetY = 29;
  g.fillRect(0, 0, 88, 107);
  g.shadowColor = "transparent";
  g.drawImage(sample, 5.6, 5.7, 77, 79);
  let shade = g.createLinearGradient(0, 107, 40, 22);
  shade.addColorStop(0, "#1a30296c");
  shade.addColorStop(0.62, "#31463d1e");
  shade.addColorStop(1, "#2e402600");
  g.fillStyle = shade;
  g.fillRect(0, 0, 88, 107);
  return c;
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
async function decode(item, limit) {
  let im;
  if (item.demo) im = await demoInput();
  else {
    try {
      im = await createImageBitmap(item.file, {
        imageOrientation: "from-image",
      });
    } catch {
      if (/hei[cf]$/i.test(item.file.name) || /hei[cf]/i.test(item.file.type)) {
        await loadDecoder();
        im = await HeicTo({ blob: item.file, type: "bitmap" });
      } else {
        im = new Image();
        let url = URL.createObjectURL(item.file);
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
  let c = make(88 * s, 107 * s);
  c.getContext("2d").putImageData(
    new ImageData(res.out, c.width, c.height),
    0,
    0,
  );
  return c;
}
function thumb(c) {
  let t = make(120, 146);
  t.getContext("2d").drawImage(c, 0, 0, 120, 146);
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
    pick.title = item.name;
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
  let f =
    Math.min(
      (view.clientWidth - 44) / canvas.width,
      (view.clientHeight - 146) / canvas.height,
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
  view.style.cursor = zoom > 1 ? "grab" : "default";
}
function draw() {
  let c = mode === "after" ? preview : source;
  if (!c) return;
  canvas.width = c.width;
  canvas.height = c.height;
  ctx.drawImage(c, 0, 0);
  show("zoom", mode !== "edit");
  show("editing", mode === "edit");
  show("guides", mode === "edit");
  for (let id of ["before", "after"]) $(id).classList.toggle("on", id === mode);
  document
    .querySelectorAll(".stagebar,.save,.adjust,#roll")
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
  item.estimate = res.autoContrast;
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
      opt: item.opt,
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
    name: file?.name || "海岸列车 · 示例",
    file,
    demo: !file,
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
    .filter((f) => /\.(heic|heif|png|jpe?g|webp)$/i.test(f.name))
    .map(entry);
  if (!batch.length) return notify("请选择 HEIC、JPEG、WebP 或 PNG 照片");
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
    let r = await job({ ...pixels(source), mode: "outline" });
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
      opt: current.opt,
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
      let r = await job({ base, key: item.key, s: 10, opt: item.opt });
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
  current.opt = { ...defaults };
  adjust();
};
$("same").onchange = () => {
  if ($("same").checked) {
    adjust();
    notify("当前校正参数已同步，边框按照片单独保留");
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
        opt: { ...item.opt, estimate: item.estimate },
        P: scaled(item.P, src),
        refine: false,
      });
      src.width = 1;
      let c = fromResult(res, 30),
        blob = await toBlob(c, format === "png" ? "image/png" : "image/jpeg");
      c.width = 1;
      let stem =
        item.name.replace(/\.[^.]*$/, "").replace(/[\\/:*?"<>|]/g, "_") +
        "-600";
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
startDemo();
