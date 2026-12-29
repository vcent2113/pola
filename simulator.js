"use strict";
function importPhotos(files) {
  if ($("simulator").hidden) return add(files);
  return simulator.importFiles(Array.from(files));
}
const simulator = (() => {
  const kit=filmKit(), N=kit.N, centre={x:.5,y:.5,z:1};
  const fx=defectKit();
  const studio=typeof setupDefectPanel==="function";
  const rollLimit=8;
  const freshSeed=()=>Math.floor(Math.random()*4294967296);
  // Count only explicit rerolls. Each import owns its settings and allowance.
  function settings(seed=freshSeed()){
    const defects={...fx.defaults,seed};
    if(!studio)Object.assign(defects,fx.randomSettings(seed));
    return {opt:{...kit.defaults},defects,rolls:0};
  }
  // Use a repeatable sheet for the opening example so it never starts blank.
  const photos=simulationDemos.map(d=>({...d,...settings(75)}));
  const openingDemo=photos.find(p=>p.initial)||photos[0];
  if(openingDemo)openingDemo.opt.exposure=-40;
  const mask=$("simMask"), canvasPhoto=$("simPhoto"), original=$("simSource");
  const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const pressed=(id,yes)=>{
    $(id).classList.toggle("on",yes);
    $(id).setAttribute("aria-pressed",String(yes));
  };
  const progress=text=>{$("simProgress").textContent=text};
  let photo,area,draft,raw,developed,seed,smallPreview,toastId,loading=false,saving=false;
  let isOriginal=false;
  let worker,timerId,rev=0,failed=false,settled=false;
  let previewBusy=false,needPreview=false;
  const slidersById={};
  // Cache only the current photo's developed square, never the frame or
  // overlaid marks. Adjusting or hiding defects skips the costly base render.
  let cache={};
  function develop({d,n,opt,seed,marks,cached},film,effects){
    const base=cached?d:film.render(d,n,opt,seed);
    const active=!marks.muted&&effects.enabled(marks);
    const out=active?effects.apply(cached?base:base.slice(),n,marks):base;
    return {out,clean:cached?null:base};
  }
  const workerURL=URL.createObjectURL(new Blob([
    [filmKit,applyDust,applyFlames,applySnowflakes,defectKit,develop].map(fn=>fn.toString()).join("\n"),
    `\nconst film=filmKit(),fx=defectKit();
    self.onmessage=({data})=>{
      const result=develop(data,film,fx),{out,clean}=result;
      self.postMessage(result,clean&&clean!==out?[out.buffer,clean.buffer]:[out.buffer]);
    };`
  ],{type:"text/javascript"}));

  function message(text) {
    clearTimeout(toastId);
    $("simToast").textContent=text;
    show("simToast",true);
    toastId=setTimeout(()=>show("simToast",false),3000);
  }
  function stop() {
    ++rev;
    previewBusy=needPreview=false;
    clearTimeout(timerId);
    worker?.terminate();
    worker=null;
  }
  function lockUI() {
    const blocked=loading||saving,editing=!!draft;
    $("simControls").inert=blocked||editing||!photo;
    $("simRoll").inert=blocked||editing;
    $("simTools").inert=blocked||!photo;
    $("simAdd").disabled=$("correctMode").disabled=blocked||editing;
    if(!$("simulator").hidden)$("add").disabled=blocked||editing;
    $("simSave").disabled=blocked||editing||!settled;
    show("emptySim",!photo&&!loading);
  }
  function showMode(simulate) {
    if(active||mode==="edit"||loading||saving||draft) {
      if(mode==="edit")notify("请先完成边框调整");
      return;
    }
    pressed("simMode",simulate);pressed("correctMode",!simulate);
    show("simulator",simulate);show("corrector",!simulate);
    document.body.classList.remove("compact");
    $("corrector").style.removeProperty("--reserve");
    document.title=simulate?"polaroïdique":"polaroïdique · 翻拍";
    window.scrollTo(0,0);
    if(simulate){ lockUI(); requestAnimationFrame(paint); }
    else if(!list.length)startDemo();
    else {layout();compactPreview()}
  }
  $("simMode").onclick=()=>showMode(true);
  $("correctMode").onclick=()=>showMode(false);
  $("help").onclick=()=>($("simulator").hidden?$("guide"):$("simGuide")).showModal();
  $("simClose").onclick=()=>$("simGuide").close();
  $("emptySim").onclick=$("simAdd").onclick=()=>$("files").click();
  $("print").style.backgroundImage='url("'+paperURI+'")';
  function drawRoll() {
    let strip=$("simRoll"),scroll=strip.scrollLeft;
    strip.replaceChildren();
    for(let item of photos){
      const wrap=document.createElement("div"),pick=document.createElement("button"),img=new Image();
      img.alt=item.file?item.name:"";img.src=item.thumb||item.url;
      pick.className="photoPick";
      pick.title=item.file?item.name:"示例";pick.setAttribute("aria-pressed",String(item===photo));
      pick.append(img);wrap.append(pick);pick.onclick=()=>selectPhoto(item);
      if(item.file){
        const close=document.createElement("button");close.className="forget";
        close.setAttribute("aria-label","移除 "+item.name);
        close.innerHTML=icons.X;close.onclick=()=>{
          if(loading||saving||draft)return;
          let i=photos.indexOf(item);
          photos.splice(i,1);
          if(item===photo){
            stop(); photo=null;settled=false;raw=developed=null;cache={};original.width=original.height=1;
            progress("");$("simName").textContent="";
            paint();lockUI();drawRoll();
            if(photos.length)selectPhoto(photos[Math.min(i,photos.length-1)]);
          }else drawRoll();
        };
        wrap.append(close);
      }else{
        const tag=document.createElement("span");
        tag.textContent="示例";
        pick.append(tag);
      }
      strip.append(wrap);
    }
    strip.scrollLeft=scroll;
    const selected=strip.querySelector('[aria-pressed="true"]');
    if(selected) {
      const a=selected.getBoundingClientRect(),b=strip.getBoundingClientRect();
      if(a.left<b.left)strip.scrollLeft+=a.left-b.left-5;
      if(a.right>b.right)strip.scrollLeft+=a.right-b.right+5;
    }
  }
  async function inputFor(item) {
    if(item.file)return decode(item,4800);
    // Route the embedded JPEGs through the same colour and orientation
    // conversion as file uploads so the two previews and exports agree.
    const binary=atob(item.url.slice(item.url.indexOf(",")+1));
    const bytes=new Uint8Array(binary.length);
    for(let i=0;i<bytes.length;i++)bytes[i]=binary.charCodeAt(i);
    return decode({file:new Blob([bytes],{type:"image/jpeg"})},4800);
  }
  async function importFiles(files) {
    if(loading||saving||draft)return message("请先完成当前操作");
    const batch=[];
    loading=true;lockUI();
    try {
      for(let i=0;i<files.length;i++) {
        progress("读取照片 "+(i+1)+" / "+files.length);
        const file=files[i],item={file,name:file.name,pos:{...centre},...settings()};
        try{
          const c=await decode(item,300);
          item.thumb=thumb(c);c.width=1;batch.push(item);
        }catch{ /* Keep other valid photographs. */ }
      }
    }finally{loading=false;progress("");lockUI()}
    if(!batch.length)return message("无法读取照片，请试用 JPEG 或 PNG");
    photos.push(...batch);drawRoll();
    await selectPhoto(batch[0]);
    if(batch.length<files.length)message("已略过无法读取的照片");
  }
  async function selectPhoto(item) {
    if(loading||saving||draft||!item||item===photo&&!failed)return;
    show("simToast",false);
    loading=true; lockUI();progress("读取照片…");
    try{
      const input=await inputFor(item);
      const w=input.width,h=input.height;
      const context=original.getContext("2d",{willReadFrequently:true});
      original.width=w;original.height=h;
      context.fillStyle="white";context.fillRect(0,0,w,h);
      context.drawImage(input,0,0);
      input.width=1;
      area=kit.mat(context.getImageData(0,0,w,h).data,w,h);
      seed=((w*65537)^h)|0;
      photo=item;isOriginal=false;viewer.reset();
      $("simName").textContent=item.file?item.name:"";
      drawRoll();updateSliders();buildSquare();
    }catch(e){
      console.error(e);progress("");message("照片读取失败，请尝试其他文件");
    }finally{loading=false;lockUI()}
  }
  // The full input crop supplies the same meter for draft, zoom and print.
  let hist,fields,levelDrag;
  // Remember the interval at the last histogram edit and the wheel setting
  // at that moment. Never accumulate shifts from a rounded display value.
  const step=25;
  function metering() {
    const automatic=photo.opt.portrait?hist.portrait:hist.auto;
    const {lo,hi,at=0,tone=0}=photo.range||automatic;
    // Three marked steps shift 28% of the selected span in either direction.
    // Round the cumulative travel at each mark so it matches manual input.
    // Interpolate between marks for continuous wheel and slider movement.
    const perStep=(hi-lo)*.28/3;
    const marks=(at-photo.opt.exposure)/step;
    const whole=Math.floor(marks);
    const from=Math.round(whole*perStep),to=Math.round((whole+1)*perStep);
    const offset=from+(to-from)*(marks-whole);
    const pan=clamp(offset,-lo,255-hi);
    // Only use the old midtone curve for compensation beyond a hard stop.
    const exposure=clamp(tone+(pan-offset)*step/perStep,-100,100);
    return {range:{lo:lo+pan,hi:hi+pan},exposure};
  }
  // Keep fractional exposure for rendering. Only the histogram uses bins.
  function range() {
    const {lo,hi}=metering().range;
    return {lo:Math.round(lo),hi:Math.round(hi)};
  }
  const graph=$("levels"),binCanvas=$("bins"),gap=16;
  function drawHistogram() {
    if(!photo||!hist)return;
    const {lo,hi}=range();
    syncMeter();
    $("blackValue").value=lo;$("whiteValue").value=hi;
    $("blackValue").max=hi-gap;$("whiteValue").min=lo+gap;
    graph.style.setProperty("--lo",lo/255*100+"%");
    graph.style.setProperty("--hi",hi/255*100+"%");
    $("pointLo").setAttribute("aria-valuenow",lo);
    $("pointLo").setAttribute("aria-valuemax",hi-gap);
    $("pointHi").setAttribute("aria-valuenow",hi);
    $("pointHi").setAttribute("aria-valuemin",lo+gap);
    const {black,white}=kit.clipped(hist,{lo,hi});
    const rate=x=>x===0?"0%":x<.001?"<0.1%":+(x*100).toFixed(1)+"%";
    $("clipRates").textContent="暗 "+rate(black)+" · 亮 "+rate(white);
    $("clipRates").title="黑场及以下、白场及以上的像素占比";
    const ctx=binCanvas.getContext("2d"),w=binCanvas.width,h=binCanvas.height-12;
    ctx.clearRect(0,0,w,h+12);
    const peak=Math.max(1,...hist.bins);
    // Compress counts vertically for low-key frames with tall peaks.
    for(let i=0;i<256;i++){
      const height=(h-10)*Math.pow(hist.bins[i]/peak,.46);
      ctx.fillStyle=i>=lo&&i<=hi?"#555650":"#b7b7b1";
      ctx.fillRect(i*3,h-height,3,height);
    }
  }
  function setIntervalMode(next) {
    if(!photo||loading||saving||draft)return;
    photo.range=next?{...next,at:photo.opt.exposure,tone:metering().exposure}:null;
    drawHistogram();
    if(isOriginal){isOriginal=false;paint()}
    schedule();
  }
  const modes=$("meterModes"),wheel=$("exposureWheel"),panel=$("dialPanel");
  let dialView=true;
  const setDial=sx70Wheel();
  function syncMeter(){
    const value=photo?.opt.exposure??openingDemo?.opt.exposure??0;
    setDial(value);
    wheel.setAttribute("aria-valuenow",value);
    wheel.setAttribute("aria-valuetext",value===0?"标准曝光":(value>0?"增加 ":"减少 ")+Math.abs(value));
    pressed("autoMeter",dialView?value===0:!photo?.range);
    pressed("portraitMode",!!photo?.opt.portrait);
  }
  function selectMeter(useDial){
    dialView=useDial;
    pressed("dialMode",useDial);pressed("consoleMode",!useDial);
    modes.classList.toggle("is-console",!useDial);
    show("dialHeading",useDial);show("rangeHeading",!useDial);
    show("dialPanel",useDial);show("consolePanel",!useDial);
    $("autoMeter").title=useDial?"曝光轮回到中位":"恢复自动测光，保留曝光补偿";
    $("autoMeter").setAttribute("aria-label",useDial?"A，曝光补偿归零":"A，自动测光，恢复动态范围");
    syncMeter();
  }
  function changeExposure(value){
    if(!dialView||!photo||draft||saving||loading)return;
    const v=clamp(Math.round(value),-100,100);
    if(v===photo.opt.exposure)return;
    // Reuse the adjustment slider's single path to preview, print and save.
    const el=slidersById.exposure;
    el.value=v;
    el.dispatchEvent(new Event("input",{bubbles:true}));
  }
  $("autoMeter").onclick=()=>dialView?changeExposure(0):setIntervalMode(null);
  $("portraitMode").onclick=()=>{
    if(!photo||loading||saving||draft)return;
    photo.opt.portrait=!photo.opt.portrait;
    updateSliders();drawHistogram();
    if(isOriginal){isOriginal=false;paint()}
    schedule(true);
  };
  $("dialMode").onclick=()=>selectMeter(true);
  $("consoleMode").onclick=()=>selectMeter(false);
  modes.onkeydown=e=>{
    if(e.key!=="ArrowLeft"&&e.key!=="ArrowRight")return;
    e.preventDefault();
    selectMeter(e.key==="ArrowLeft");
    $(dialView?"dialMode":"consoleMode").focus({preventScroll:true});
  };
  wheel.onclick=e=>{
    if(!photo)return;
    const b=wheel.getBoundingClientRect();
    const dx=(e.clientX-b.left)/b.width-.5;
    if(Math.abs(dx)>.04)changeExposure(photo.opt.exposure+Math.sign(dx)*step);
  };
  wheel.onkeydown=e=>{
    const delta={ArrowLeft:-1,ArrowDown:-1,ArrowRight:1,ArrowUp:1,PageUp:step,PageDown:-step}[e.key];
    if(delta===undefined&&!["Home","End","0"].includes(e.key))return;
    e.preventDefault();
    changeExposure(e.key==="Home"?-100:e.key==="End"?100:e.key==="0"?0:
      photo.opt.exposure+delta*(e.shiftKey?5:1));
  };

  // Reserve horizontal motion only. Touch scroll, pinch and ordinary taps
  // are left to the browser. A drag must not also click the release point.
  function horizontalDrag(surface,enabled,onDrag){
    let gesture=null,dragged=false;
    surface.addEventListener("pointerdown",e=>{
      if(!e.isPrimary||e.button!==0||gesture)return;
      dragged=false;
      if(!enabled(e)||!photo||loading||saving||draft)return;
      gesture={id:e.pointerId,x:e.clientX,y:e.clientY,photo,initial:photo.opt.exposure};
      e.target.setPointerCapture(e.pointerId);
    });
    surface.addEventListener("pointermove",e=>{
      if(gesture?.id!==e.pointerId||gesture.photo!==photo)return;
      const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;
      if(!dragged){
        if(Math.max(Math.abs(dx),Math.abs(dy))<5)return;
        if(Math.abs(dx)<Math.abs(dy)){gesture=null;return}
        dragged=true;
      }
      onDrag(dx,gesture.initial);
    });
    const clear=e=>{
      if(gesture?.id!==e.pointerId)return;
      gesture=null;panel.classList.remove("turning");
    };
    for(const evt of ["pointerup","pointercancel","lostpointercapture"])surface.addEventListener(evt,clear);
    surface.addEventListener("click",e=>{
      if(dragged&&e.detail){e.preventDefault();e.stopImmediatePropagation()}
    },true);
  }
  horizontalDrag(modes,()=>true,dx=>{
    if(Math.abs(dx)>12)selectMeter(dx<0);
  });
  // Horizontal movement tracks the projected travel of the grip.
  const exposurePerPixel=()=>100/(wheel.clientWidth*.37);
  function turn(dx,start){
    panel.classList.add("turning");
    changeExposure(start+dx*exposurePerPixel());
  }
  horizontalDrag(panel,()=>dialView,turn);
  // Horizontal two-finger trackpad gestures use the same travel as a drag.
  let scrollRemainder=0,scrollTime=0;
  panel.addEventListener("wheel",e=>{
    if(e.ctrlKey||!dialView||!photo||saving||loading||draft)return;
    const delta=e.shiftKey&&!e.deltaX?e.deltaY:e.deltaX;
    if(!delta||(!e.shiftKey&&Math.abs(delta)<Math.abs(e.deltaY)))return;
    e.preventDefault();
    if(e.timeStamp-scrollTime>200)scrollRemainder=0;
    scrollTime=e.timeStamp;
    scrollRemainder+=delta*(e.deltaMode===1?16:e.deltaMode===2?wheel.clientWidth:1)*exposurePerPixel();
    const amount=Math.trunc(scrollRemainder);
    scrollRemainder-=amount;
    changeExposure(photo.opt.exposure+amount);
  },{passive:false});

  function editBound(key,value) {
    const {lo,hi}=range(),n=Math.round(value);
    if(!Number.isFinite(n))return drawHistogram();
    const change=key==="lo"?{lo:clamp(n,0,hi-gap),hi}:{lo,hi:clamp(n,lo+gap,255)};
    setIntervalMode(change);
  }
  for(const [key,id,text] of [["lo","pointLo","blackValue"],["hi","pointHi","whiteValue"]]){
    $(text).onchange=e=>editBound(key,e.target.valueAsNumber);
    $(text).onkeydown=e=>{if(e.key==="Enter")e.target.blur()};
    $(id).onkeydown=e=>{
      const delta={ArrowLeft:-1,ArrowDown:-1,ArrowRight:1,ArrowUp:1,Home:-255,End:255}[e.key];
      if(!delta)return;
      e.preventDefault();editBound(key,range()[key]+delta*(e.shiftKey?10:1));
    };
  }
  const codeAt=e=>{
    const b=graph.getBoundingClientRect();
    return Math.round(clamp((e.clientX-b.left)*255/b.width,0,255));
  };
  graph.onpointerdown=e=>{
    if(levelDrag||!photo||e.button!==0||draft||loading||saving)return;
    e.preventDefault();graph.setPointerCapture(e.pointerId);
    let v=codeAt(e),{lo,hi}=range();
    const grip=Math.min((hi-lo)*.35,18*255/graph.clientWidth);
    let key=e.target===$("pointLo")?"lo":e.target===$("pointHi")?"hi":
      v<=lo+grip?"lo":v>=hi-grip?"hi":"pan";
    const outside=v<lo-grip||v>hi+grip;
    if(outside){editBound(key,v);({lo,hi}=range())}
    levelDrag={id:e.pointerId,lo,hi,key,v};
  };
  graph.onpointermove=e=>{
    const d=levelDrag;
    if(!d||e.pointerId!==d.id)return;
    const delta=codeAt(e)-d.v;
    if(delta===(d.delta??0))return;
    d.delta=delta;
    if(d.key==="pan"){
      const shift=clamp(delta,-d.lo,255-d.hi);
      setIntervalMode({lo:d.lo+shift,hi:d.hi+shift});
    }else editBound(d.key,d[d.key]+delta);
  };
  graph.onpointerup=graph.onpointercancel=graph.onlostpointercapture=e=>{
    if(e.pointerId===levelDrag?.id)levelDrag=null;
  };

  function buildSquare() {
    const {x,y,side}=kit.crop(area,photo.pos);
    raw=make(N,N);
    const g=raw.getContext("2d",{willReadFrequently:true});
    g.imageSmoothingQuality="high";
    g.drawImage(original,x,y,side,side,0,0,N,N);
    const pixels=g.getImageData(0,0,N,N).data;
    hist=kit.meter(pixels);
    fields=kit.lightFields(pixels,N,hist.auto);
    drawHistogram();
    smallPreview=make(616,616);
    const ctx=smallPreview.getContext("2d",{willReadFrequently:true});
    ctx.imageSmoothingQuality="high";ctx.drawImage(raw,0,0,616,616);
    developed=null;
    paint();schedule(true);
  }
  // A draft is fast while a slider moves. Only a settled full-size image
  // can be saved. Superseded jobs cannot update the current photograph.
  function schedule(immediate=false,marksOnly=false) {
    if(!marksOnly)cache={};
    // Coalesce pointer events instead of starving the live view during a drag.
    if(previewBusy&&!immediate){needPreview=true;return}
    stop();
    previewBusy=true;
    failed=false;
    const revision=rev;
    const opt={...photo.opt,...metering(),hist,fields},marks={...photo.defects},bases=cache;
    settled=false;
    $("simSave").disabled=true;
    progress("显影中…");
    function run(full) {
      if(revision!==rev)return;
      const c=full?raw:smallPreview,n=c.width;
      const base=bases[n];
      const job=()=>({d:base?base.slice():c.getContext("2d").getImageData(0,0,n,n).data,
                      n,opt:base?null:opt,seed,marks,cached:!!base});
      function finish({out,clean}){
        if(revision!==rev)return;
        if(clean)bases[n]=clean;
        developed=make(n,n);
        developed.getContext("2d").putImageData(new ImageData(out,n,n),0,0);
        paint();
        if(!full){
          previewBusy=false;
          if(needPreview){needPreview=false;schedule(false,true);return}
          timerId=setTimeout(()=>run(true),immediate?50:bases[N]?145:290);
        }else{
          worker?.terminate();worker=null;
          settled=true;
          showScale();
          lockUI();
        }
      }
      function fallback(){
        if(revision!==rev)return;
        worker?.terminate();worker=null;
        try{finish(develop(job(),kit,fx))}
        catch(e){console.error(e);failed=true;previewBusy=false;progress("显影失败");message("请重试或换用较小的图片")}
      }
      if(base&&(marks.muted||!fx.enabled(marks)))return finish({out:base});
      try{
        worker??=new Worker(workerURL);
        worker.onmessage=e=>finish(e.data);
        worker.onerror=e=>{e.preventDefault();fallback()};
        const data=job();
        worker.postMessage(data,[data.d.buffer]);
      }catch{fallback()}
    }
    timerId=setTimeout(()=>run(false),immediate?0:10);
  }
  const print=$("print");
  const nativeScale=()=>N/Math.max(1,canvasPhoto.offsetWidth);
  function showScale(){
    const zoomed=viewer.scale>1;
    pressed("simDetail",zoomed);
    $("simDetail").title=zoomed?"还原预览":"按实际像素查看";
    if(settled&&!saving&&!loading){
      const blank=!isOriginal&&fx.failure(photo.defects);
      progress(blank?"不显影 · "+(blank==="black"?"全黑":"全白")+(studio?" · 点「换纹理」恢复":" · 关闭水滴恢复"):
        zoomed?Math.round(viewer.scale/nativeScale()*100)+"% · 拖动查看":"");
    }
  }
  const viewer=photoViewer($("simWindow"),print,{
    enabled:()=>!!photo&&!!raw&&!draft&&!saving&&!loading,
    detail:nativeScale,changed:showScale,
    startSwipe(){
      if(!dialView||isOriginal)return;
      const initial=photo.opt.exposure;
      return {
        move:dx=>turn(dx,initial),
        end:cancel=>{
          if(cancel)changeExposure(initial);
          panel.classList.remove("turning");
        }
      };
    }
  });
  function paint() {
    if($("simulator").hidden)return;
    const picture=isOriginal?raw:developed||raw;
    show("print",!!picture&&!draft);
    show("simMask",!!draft);show("cropBar",!!draft);
    $("simStage").classList.toggle("cropping",!!draft);
    pressed("simBefore",isOriginal);pressed("simAfter",!isOriginal);
    if(!picture)return;
    if(draft){cropEditor.layout();return}
    canvasPhoto.width=canvasPhoto.height=picture.width;
    canvasPhoto.getContext("2d").drawImage(picture,0,0);
  }
  $("simBefore").onclick=()=>{isOriginal=true;paint();showScale()};
  $("simAfter").onclick=()=>{isOriginal=false;paint();showScale()};
  $("simDetail").onclick=()=>{
    const image=canvasPhoto.getBoundingClientRect(),view=$("simWindow").getBoundingClientRect();
    viewer.toggle({x:0,y:image.top+image.height/2-view.top-view.height/2});
  };
  new ResizeObserver(()=>{
    if($("simulator").hidden)return;
    if(draft)cropEditor.layout();else if(viewer.scale>1)viewer.refresh();
  }).observe($("simWindow"));

  // Ranges and panel placement do not depend on a parameter's default.
  const sliderGroups={
    toneSliders:[
      ["floor","片黑亮度",14,60,"向右调亮最深的底色"],
      ["highlightContrast","高光对比度",0,100,"向左让接近白场的亮色逐渐融入纸白，向右保留更多层次"]
    ],
    adjustSliders:[
      ["exposure","曝光",-100,100],
      ["contrast","整体对比度",-100,100],
      ["shoulder","浅色提亮",0,100,"调节大片浅色区域的亮度"],
      ["warmth","色温",-100,100,"向左偏蓝，向右偏黄"],
      ["tint","色调",-100,100,"向左偏绿，向右偏洋红"],
      ["saturation","饱和度",-100,100],
      ["softness","细节模糊",0,200,"向右减少细小纹理和锐利边缘"],
      ["grain","颗粒强度",0,200,"向左调至零可关闭颗粒"],
      ["grainSize","颗粒大小",50,200,"向右放大颗粒"]
    ]
  };
  const portraitKeys={floor:"portraitFloor",contrast:"portraitContrast"};
  const sliderKey=key=>photo?.opt.portrait ? portraitKeys[key]??key : key;
  const canEdit=()=>photo&&!draft&&!loading&&!saving;
  function changeDefects(patch){
    if(!canEdit())return;
    Object.assign(photo.defects,{muted:false},patch);
    if(isOriginal){isOriginal=false;paint()}
    updateSliders();
    schedule(false,true);
  }
  const defectPanel=studio?setupDefectPanel({fx,getPhoto:()=>photo,canEdit,changeDefects,freshSeed}):null;
  const defectGroups=defectPanel?.groups??{};
  const mix=$("mixDefects");
  if(!studio)$("defectMode").onclick=()=>{
    if(canEdit())changeDefects({muted:!photo.defects.muted});
  };
  mix.onclick=()=>{
    if(!canEdit()||photo.rolls>=rollLimit||(!studio&&photo.defects.muted))return;
    const seed=freshSeed();
    photo.rolls++;
    changeDefects({seed,...fx.randomSettings(seed)});
  };
  function syncDefects(){
    const enabled=!!photo&&!photo.defects.muted;
    if(defectPanel)defectPanel.sync();
    else {
      pressed("defectMode",enabled);
      $("defectMode").title=enabled?"关闭显影瑕疵":"开启显影瑕疵";
      show("mixDefects",enabled);
    }
    const left=photo?rollLimit-photo.rolls:0;
    mix.disabled=!left;
    mix.title=left?"随机重置显影瑕疵，剩余 "+left+" 次":"这张照片的 8 次随机机会已用完";
    mix.setAttribute("aria-label",mix.title);
  }
  Object.assign(sliderGroups,defectGroups);
  for(const [group,controls] of Object.entries(sliderGroups)){
    const defect=group in defectGroups;
    for(const [key,name,min,max,hint] of controls){
      const initial=(defect?fx.defaults:kit.defaults)[key];
      const label=document.createElement("label");
      label.innerHTML='<span class="row">'+name+'<output for="s-'+key+'" id="score-'+key+'"></output></span><input aria-label="'+name+'" id="s-'+key+'" type="range" min="'+min+'" max="'+max+'" value="'+initial+'">';
      const el=slidersById[key]=label.querySelector("input");
      if(key==="filmTemp")el.step="0.1";
      $(group).append(label);
      el.oninput=()=>{
        if(!photo||draft||loading||saving)return;
        if(defect)return changeDefects({[key]:+el.value});
        photo.opt[sliderKey(key)]=+el.value;
        if(key==="exposure")drawHistogram();
        if(isOriginal){isOriginal=false;paint()}
        updateSliders();schedule();
      };
      enableRangeReset(el,()=>!!photo&&!draft&&!saving&&!loading);
      if(hint)el.title=hint+"。双击恢复默认值";
    }
  }
  function updateSliders(){
    syncMeter();syncDefects();
    for(const [key,el] of Object.entries(slidersById)){
      const setting=sliderKey(key);
      if(portraitKeys[key])el.defaultValue=kit.defaults[setting];
      const v=setting in fx.defaults?photo?.defects[setting]??fx.defaults[setting]:
        photo?.opt[setting]??kit.defaults[setting];
      fillRange(el,v);
      let text=key==="floor"?String(v):el.min>=0?v+"%":(v>0?"+":"")+v;
      if(key==="filmTemp")text=defectPanel.temperatureText(v);
      $("score-"+key).textContent=text;
      el.setAttribute("aria-valuetext",text);
    }
  }
  $("simReset").onclick=()=>{
    photo.opt={...kit.defaults};photo.range=null;drawHistogram();isOriginal=false;updateSliders();paint();schedule(true);
  };
  const cropEditor=squareCropEditor(mask,original,apply=>endCrop(apply));
  function endCrop(apply) {
    if(!draft)return;
    const selected=cropEditor.close();
    if(apply){
      photo.pos=selected;
      isOriginal=false;
      viewer.reset();
    }
    draft=false;lockUI();
    if(apply)buildSquare();
    else {paint();viewer.refresh()}
    $("simCrop").focus({preventScroll:true});
  }
  $("simCrop").onclick=()=>{
    if(!photo||loading||saving||draft)return;
    show("simToast",false);
    draft=true;
    cropEditor.open(area,kit.crop(area,photo.pos));
    paint();lockUI();
    mask.focus({preventScroll:true});
  };
  $("simCancel").onclick=()=>endCrop(false);
  $("simApply").onclick=()=>endCrop(true);
  $("simCenter").onclick=cropEditor.reset;

  $("simSave").onclick=async()=>{
    if(!settled||!photo||saving||draft||loading)return;
    saving=true;lockUI();progress("正在导出…");
    let print;
    try{
      await loadPaper();
      const f=stock("paper"),scale=N/f.iw;
      print=make(f.w*scale,f.h*scale);
      const ctx=print.getContext("2d");
      ctx.drawImage(templateImage,0,0,print.width,print.height);
      ctx.drawImage(developed,f.x*scale,f.y*scale);
      const blob=await encodeJPEG(print);
      save(blob,photo.name.replace(/\.[^.]+$/,"")+"-polaroidique.jpg");
      message("已生成成片");
    }catch(e){console.error(e);message("保存失败，请重试")}
    finally{
      if(print)print.width=1;
      saving=false;showScale();lockUI();
    }
  };
  selectMeter(true);drawRoll();updateSliders();lockUI();
  if(openingDemo)selectPhoto(openingDemo);
  return {importFiles};
})();
