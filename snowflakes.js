// Pressure marks grow into the image from the film edges. Generate the local
// mask in print pixels and integrate it for the preview, so fine forks survive
// downsampling without moving when a slider is released.
function applySnowflakes(pixels, n, amount, random) {
  if (!(amount > 0) || n < 1) return;
  const range = (a,b) => a+(b-a)*random();
  const clamp = x => Math.max(0, Math.min(1,x));
  function smooth(x) { x=clamp(x); return x*x*(3-2*x); }
  const first = Math.floor(random()*4);
  const corners = [first];
  if (random()<.12) corners.push((first+1+Math.floor(random()*3))%4);
  const pitch = 2310/n;
  const strength = clamp(amount);
  for (const corner of corners) {
    const size = (56+167*random()**1.42)*(corner===first ? 1 : .68);
    const sx=range(.68,1.16), sy=range(.68,1.16);
    let ox=size*range(-.17,.13), oy=size*range(-.17,.13);
    const fragmented=random()<.17, fine=random()<.34;
    const spacing=fine ? range(10,16) : range(16,25);
    const count=Math.max(3,Math.round(.5*Math.PI*size/spacing));
    const arc=Math.PI*.5/count, width=arc*size;
    // Some fans open along one edge, just off the tip of the corner.
    const offset=random();
    if(offset<.10)ox=size*.44;
    else if(offset<.20)oy=size*.44;
    const side=Math.ceil(size*1.58+Math.max(0,ox,oy)+20);
    const field=new Float32Array(side*side).fill(-10);
    // Merge the thick bases before shading. A single boundary avoids
    // overlapping bright lines where the developer pools in the corner.
    function dab(cx,cy,r) {
      const x0=Math.max(0,Math.floor(cx-r-4)),x1=Math.min(side,Math.ceil(cx+r+4));
      const y0=Math.max(0,Math.floor(cy-r-4)),y1=Math.min(side,Math.ceil(cy+r+4));
      for(let y=y0;y<y1;y++){
        const dy=y+.5-cy;
        for(let x=x0,k=y*side+x0;x<x1;x++,k++){
          const dx=x+.5-cx;
          field[k]=Math.max(field[k],r-Math.sqrt(dx*dx+dy*dy));
        }
      }
    }
    const twist=range(-.24,.24), pinch=range(-.04,.22);
    function finger(start,end,angle,bend,base,tip,depth) {
      const steps=Math.max(1,Math.ceil((end-start)*size*1.25));
      const bow=range(-.18,.18)*arc;
      for(let j=0;j<=steps;j++){
        const t=j/steps, radius=start+(end-start)*t;
        const a=angle+bend*t+bow*4*t*(1-t)+twist*radius;
        const r=base+(tip-base)*smooth(t), length=size*radius*(1-pinch*Math.sin(2*a));
        dab(ox+sx*length*Math.cos(a),oy+sy*length*Math.sin(a),r);
      }
      if(!depth)return;
      const a=angle+bend, offset=arc*range(.18,.35)*(depth===1 ? .86 : 1);
      const length=range(.105,.19)*(depth===1 ? .72 : 1);
      for(const sign of [-1,1]){
        const split=depth>1 && random()<.54;
        finger(end,end+length*range(.62,1.16),a,sign*offset*range(.62,1.15),
               tip*.89,Math.max(1.55,tip*range(.56,.87)),split ? depth-1 : 0);
      }
    }
    const core=range(.41,.53);
    dab(ox,oy,size*core*Math.min(sx,sy));
    const extra=Math.ceil(count*.38);
    for(let j=oy>size*.3 ? -extra : -1;j<=(ox>size*.3 ? count+extra : count);j++){
      const angle=(j+range(.24,.76))*arc-twist*.7;
      const fork=random()<(size<85 ? .33 : .86);
      const depth=fork ? (size>108 && random()<.73 ? 2 : 1) : 0;
      const end=range(.84,1.01)-depth*.131;
      finger(core*.52,end,angle,range(-.23,.23)*arc,width*range(.59,.80),
             width*range(.16,.265),depth);
    }

    // Vary the edge at two scales, with minute holes left in the emulsion.
    const noise=Float32Array.from({length:4096},()=>random()*2-1);
    function grain(x,y){
      const i=Math.floor(x),j=Math.floor(y),k=i+127*j;
      const u=smooth(x-i),v=smooth(y-j);
      return (1-v)*((1-u)*noise[k&4095]+u*noise[(k+1)&4095])+
             v*((1-u)*noise[(k+127)&4095]+u*noise[(k+128)&4095]);
    }
    const hue=range(-4,5),density=range(.86,1);
    const gain=density*strength*(1.44-.44*strength);
    const mask=new Float32Array(side*side);
    for(let y=0,k=0;y<side;y++)for(let x=0;x<side;x++,k++){
      const u=grain(x*.12,y*.12), v=grain(x*.33+9,y*.33);
      const m=grain(x*.73+22,y*.73);
      const dx=Math.max(0,Math.min(side-2,x+1.55*u+.44*v));
      const dy=Math.max(0,Math.min(side-2,y+1.5*grain(x*.16,y*.16+32)+.45*m));
      const i=Math.floor(dx),j=Math.floor(dy),p=j*side+i,a=dx-i,b=dy-j;
      const d=(1-b)*((1-a)*field[p]+a*field[p+1])+
              b*((1-a)*field[p+side]+a*field[p+side+1])+.52*v+.29*m;
      if(d<=-3)continue;
      const body=smooth((d+1.42)/2.9);
      const edge=smooth((d+3)/3);
      const root=smooth(d/9);
      let coverage=1-(.19+.46*root)*smooth((m+.42*v+.25*u-.67)*2.35);
      if(fragmented){
        const r=Math.hypot(x-ox,y-oy);
        const gaps=grain(r*.13,Math.atan2(y-oy,x-ox)*size*.19+93);
        coverage*=smooth((.77*gaps+.25*v+.12*m+.22)*1.73);
      }
      mask[k]=(.91*body+.09*edge)*coverage*(.978+.032*m+.021*u);
    }
    // Average the coverage of each output pixel in the small corner tile.
    const limit=Math.min(n,Math.ceil(side/pitch));
    for(let y=0;y<limit;y++)for(let x=0;x<limit;x++){
      const x0=x*pitch,x1=Math.min(side,x0+pitch);
      const y0=y*pitch,y1=Math.min(side,y0+pitch);
      let sum=0;
      for(let j=Math.floor(y0);j<y1;j++){
        const h=Math.min(j+1,y1)-Math.max(j,y0);
        for(let i=Math.floor(x0);i<x1;i++){
          const p=j*side+i;
          const blurred=.56*mask[p]+.11*((i ? mask[p-1] : mask[p])+(i+1<side ? mask[p+1] : 0)+
                                        (j ? mask[p-side] : mask[p])+(j+1<side ? mask[p+side] : 0));
          sum+=h*(Math.min(i+1,x1)-Math.max(i,x0))*blurred;
        }
      }
      if(!sum)continue;
      const alpha=clamp(sum*gain/(pitch*pitch));
      const k=4*((corner&2 ? n-1-y : y)*n+(corner&1 ? n-1-x : x));
      pixels[k]   += alpha*(248+hue-pixels[k]);
      pixels[k+1] += alpha*(241-pixels[k+1]);
      pixels[k+2] += alpha*(225-2*hue-pixels[k+2]);
    }
  }
}
