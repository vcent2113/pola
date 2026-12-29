"use strict";
// Only the displayed print moves. Keep the full-resolution canvas and crop intact.
function photoViewer(view,frame,{enabled,detail,limit=detail,changed,startSwipe}) {
  let scale=1,x=0,y=0,mouse=null,touch=null,tap=null,animation;
  const bound=(v,m)=>Math.max(-m,Math.min(m,v));
  const middle={x:0,y:0};
  const local=p=>{
    const r=view.getBoundingClientRect();
    return {x:p.clientX-r.left-r.width/2,y:p.clientY-r.top-r.height/2};
  };
  const length=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
  const center=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  function render(animate=false) {
    clearTimeout(animation);
    const zoomed=scale>1;
    x=zoomed?bound(x,Math.max(0,(frame.offsetWidth*scale-view.clientWidth)/2)):0;
    y=zoomed?bound(y,Math.max(0,(frame.offsetHeight*scale-view.clientHeight)/2)):0;
    const smooth=animate&&!reduced.matches;
    view.classList.toggle("magnified",zoomed);
    view.classList.toggle("zooming",smooth);
    frame.style.transition=smooth?"transform .18s ease-out":"";
    frame.style.transform=scale===1?"":"translate("+x+"px,"+y+"px) scale("+scale+")";
    if(smooth)animation=setTimeout(()=>{
      frame.style.transition="";
      view.classList.remove("zooming");
    },195);
    frame.setAttribute("aria-pressed",String(zoomed));
    changed(scale);
  }
  function reset(animate=false) {
    scale=1;x=y=0;
    mouse=touch=tap=null;
    render(animate);
  }
  // Map the same image point from the previous pinch centre to the new one.
  function zoom(z,from=middle,to=from,animate=false) {
    const next=Math.max(1,Math.min(limit(),z));
    x=to.x-(from.x-x)*next/scale;
    y=to.y-(from.y-y)*next/scale;
    scale=next;
    render(animate);
  }
  function pan(dx,dy) {
    x+=dx;y+=dy;render();
  }
  function toggle(point=middle) {
    if(!enabled())return;
    if(scale>1)reset(true);
    else zoom(detail(),point,middle,true);
  }
  frame.addEventListener("pointerdown",e=>{
    if(!enabled()||e.pointerType==="touch"||!e.isPrimary||e.button!==0)return;
    const p=local(e);
    mouse={id:e.pointerId,origin:p,last:p,moved:false};
    frame.setPointerCapture(e.pointerId);
  });
  frame.addEventListener("pointermove",e=>{
    if(!mouse||e.pointerId!==mouse.id||!enabled())return;
    const p=local(e);
    if(!mouse.moved&&length(p,mouse.origin)<5)return;
    mouse.moved=true;
    if(scale>1)pan(p.x-mouse.last.x,p.y-mouse.last.y);
    mouse.last=p;
  });
  frame.addEventListener("pointerup",e=>{
    if(!mouse||e.pointerId!==mouse.id)return;
    const {origin,moved}=mouse;mouse=null;
    if(!moved&&length(origin,local(e))<5)toggle(origin);
  });
  for(const evt of ["pointercancel","lostpointercapture"])frame.addEventListener(evt,e=>{
    if(mouse?.id===e.pointerId)mouse=null;
  });
  frame.addEventListener("keydown",e=>{
    if(!enabled()||e.target!==frame)return;
    if(e.key==="Enter"||e.key===" "){e.preventDefault();if(!e.repeat)toggle();return}
    if(scale<=1)return;
    if(e.key==="Escape"){e.preventDefault();reset(true);return}
    const d={ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0]}[e.key];
    if(d){e.preventDefault();pan(...d.map(v=>v*(e.shiftKey?48:12)))}
  });
  // At fit, vertical swipes still scroll the page. Claim only explicit image
  // gestures, so the first finger of a pinch cannot keep turning the meter.
  const fingers=e=>Array.from(e.touches).filter(t=>view.contains(t.target)).map(local);
  const prevent=e=>{if(e.cancelable)e.preventDefault()};
  function startPinch(a,b) {
    touch?.swipe?.end(true);
    tap=null;
    touch={kind:"pinch",last:center(a,b),span:Math.max(1,length(a,b))};
  }
  view.addEventListener("touchstart",e=>{
    if(!enabled())return;
    const pts=fingers(e);
    if(pts.length>=2){prevent(e);startPinch(...pts);return}
    if(!pts.length||!frame.contains(e.target))return;
    const p=pts[0];
    const second=tap&&e.timeStamp-tap.time<320&&length(p,tap.p)<32;
    tap=null;
    if(second||scale>1)prevent(e);
    touch={kind:second?"scrub":scale>1?"pan":"pending",start:p,last:p,time:e.timeStamp,moved:false};
  },{passive:false});
  view.addEventListener("touchmove",e=>{
    if(!touch||!enabled())return;
    const pts=fingers(e);
    if(pts.length>=2){
      prevent(e);
      if(touch.kind!=="pinch")return startPinch(...pts);
      const mid=center(...pts),span=Math.max(1,length(...pts));
      zoom(scale*span/touch.span,touch.last,mid);
      touch.last=mid;touch.span=span;
      return;
    }
    const p=pts[0];
    if(!p||!touch.start||touch.kind==="scroll")return;
    if(!touch.moved&&length(touch.start,p)<5)return;
    touch.moved=true;
    const dx=p.x-touch.start.x,dy=p.y-touch.start.y;
    if(touch.kind==="pending"){
      if(Math.abs(dx)>Math.abs(dy))touch.swipe=startSwipe?.();
      touch.kind=touch.swipe?"swipe":"scroll";
    }
    if(touch.kind==="scroll")return;
    prevent(e);
    if(touch.kind==="swipe")touch.swipe.move(dx);
    if(touch.kind==="pan")pan(p.x-touch.last.x,p.y-touch.last.y);
    if(touch.kind==="scrub")zoom(scale*Math.exp((touch.last.y-p.y)/100),touch.start);
    touch.last=p;
  },{passive:false});
  view.addEventListener("touchend",e=>{
    if(!touch)return;
    const pts=fingers(e);
    if(pts.length>=2)return startPinch(...pts);
    const done=touch;touch=null;
    done.swipe?.end(false);
    if(!enabled())return;
    if(done.kind==="pinch"||done.kind==="scrub"){
      prevent(e);
      if(scale<1.03)reset();
      if(pts.length&&scale>1)touch={kind:"pan",start:pts[0],last:pts[0],moved:true};
      else if(done.kind==="scrub"&&!done.moved)toggle(done.start);
    }else if(!done.moved&&e.timeStamp-done.time<280){
      tap={time:e.timeStamp,p:done.start};
    }
  },{passive:false});
  view.addEventListener("touchcancel",()=>{
    touch?.swipe?.end(false);touch=tap=null;
  });
  return {
    reset,toggle,refresh:()=>render(),get scale(){return scale},
    step(delta){
      scale=Math.max(.5,Math.min(limit(),scale+delta));render();
    }
  };
}
