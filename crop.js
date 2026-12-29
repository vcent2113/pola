"use strict";
// Source-pixel coordinates keep the crop independent of the preview size.
// Only the completed square is converted back to a normalized photo position.
function squareCropEditor(mask,source,finish) {
  const image=$("cropImage"),box=$("thirds");
  let rect,selection,scale,drag;
  const bound=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
  const shortest=()=>Math.min(rect.w,rect.h);
  const fit=(el,x,y,w,h)=>Object.assign(el.style,{left:x+"px",top:y+"px",width:w+"px",height:h+"px"});
  const minSide=()=>Math.min(shortest(),56/scale);
  function draw(){
    const {x,y,side}=selection;
    fit(box,image.offsetLeft+(x-rect.x)*scale,image.offsetTop+(y-rect.y)*scale,side*scale,side*scale);
  }
  function layout(){
    if(!rect||mask.hidden||mask.clientWidth<36||mask.clientHeight<36)return;
    const w=mask.clientWidth,h=mask.clientHeight;
    scale=Math.min((w-32)/rect.w,(h-32)/rect.h);
    fit(image,Math.round((w-rect.w*scale)/2),Math.round((h-rect.h*scale)/2),rect.w*scale,rect.h*scale);
    fit(source,-rect.x*scale,-rect.y*scale,source.width*scale,source.height*scale);
    draw();
  }
  function reset(){
    const side=shortest();
    selection={x:rect.x+(rect.w-side)/2,y:rect.y+(rect.h-side)/2,side};
    draw();
  }
  function point(e){
    const b=image.getBoundingClientRect();
    return {x:rect.x+(e.clientX-b.left)/scale,y:rect.y+(e.clientY-b.top)/scale};
  }
  function move(start,dx,dy){
    const {x,y,side}=start;
    selection={x:bound(x+dx,rect.x,rect.x+rect.w-side),
      y:bound(y+dy,rect.y,rect.y+rect.h-side),side};
  }
  function resize(anchor,sx,sy,size){
    const limitX=sx>0?rect.x+rect.w-anchor.x:anchor.x-rect.x;
    const limitY=sy>0?rect.y+rect.h-anchor.y:anchor.y-rect.y;
    const max=Math.min(limitX,limitY);
    const side=bound(size,Math.min(minSide(),max),max);
    selection={x:anchor.x-(sx<0?side:0),y:anchor.y-(sy<0?side:0),side};
  }
  function corner(start,handle,dx,dy){
    const sx=handle.includes("e")?1:-1,sy=handle.includes("s")?1:-1;
    const anchor={x:start.x+(sx<0?start.side:0),y:start.y+(sy<0?start.side:0)};
    // Either axis alone can resize. Diagonal movement counts once.
    const delta=(sx*dx*Math.abs(dx)+sy*dy*Math.abs(dy))/(Math.abs(dx)+Math.abs(dy)||1);
    resize(anchor,sx,sy,start.side+delta);
  }
  function newSquare(start,dx,dy){
    const direction=(distance,left,right)=>left<minSide()?1:right<minSide()?-1:Math.sign(distance)||1;
    const sx=direction(dx,start.x-rect.x,rect.x+rect.w-start.x);
    const sy=direction(dy,start.y-rect.y,rect.y+rect.h-start.y);
    resize(start,sx,sy,Math.max(Math.abs(dx),Math.abs(dy)));
  }
  mask.addEventListener("pointerdown",e=>{
    if(!rect||drag||e.button!==0||!e.isPrimary||e.target===mask)return;
    e.preventDefault();
    const handle=e.target.closest("[data-corner]")?.dataset.corner;
    const kind=handle|| (box.contains(e.target)?"move":"new");
    const start=point(e);
    // A corner's touch target extends past the image. Preserve the initial
    // finger offset there so a drag from outside the photo doesn't jump.
    if(kind==="new"){
      start.x=bound(start.x,rect.x,rect.x+rect.w);
      start.y=bound(start.y,rect.y,rect.y+rect.h);
    }
    mask.focus({preventScroll:true});
    drag={id:e.pointerId,start,kind,selection};
    mask.setPointerCapture(e.pointerId);
  });
  mask.addEventListener("pointermove",e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const p=point(e),{start,kind,selection:base}=drag;
    const dx=p.x-start.x,dy=p.y-start.y;
    if(kind==="move")move(base,dx,dy);
    else if(kind==="new"){
      if(Math.hypot(dx,dy)*scale<4)return;
      newSquare(start,dx,dy);
    }else corner(base,kind,dx,dy);
    draw();
  });
  for(const type of ["pointerup","pointercancel","lostpointercapture"]){
    mask.addEventListener(type,e=>{if(e.pointerId===drag?.id)drag=null});
  }
  $("simStage").addEventListener("keydown",e=>{
    if(!rect)return;
    if(e.key==="Escape"||(e.key==="Enter"&&mask.contains(e.target))){
      e.preventDefault();finish(e.key==="Enter");return;
    }
    if(!mask.contains(e.target))return;
    const dir={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(!dir)return;
    e.preventDefault();
    const [dx,dy]=dir.map(n=>n*(e.shiftKey?10:1));
    const handle=e.target.dataset.corner;
    if(handle)corner(selection,handle,dx,dy);else move(selection,dx,dy);
    draw();
  });
  return {
    open(area,current){rect=area;selection=current;drag=null},
    layout,reset,
    close(){
      const {x,y,side}=selection;
      const pos={x:(x+side/2-rect.x)/rect.w,y:(y+side/2-rect.y)/rect.h,z:shortest()/side};
      rect=drag=selection=null;
      return pos;
    }
  };
}
