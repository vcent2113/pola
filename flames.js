function applyFlames(pixels, n, amount, random, style = "auto") {
  // Keep the pattern and the next effect's seed stable at all strengths and sizes.
  let seed = (random() * 4294967296) | 0;
  if (!(amount > 0) || n < 1) return;
  if (!seed) seed = 0x7a30c10d;
  // The preset is a property of the sheet, independent of the slider.
  // Use the original seed for the choice, without consuming the layout RNG.
  if (style === "auto") {
    const v = (seed >>> 0) / 4294967296;
    style = v < .32 ? "cluster" : v < .51 ? "lace" : v < .67 ? "pool" :
            v < .80 ? "crescent" : v < .92 ? "thread" : "sweep";
  }
  function rand() {
    seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
    return (seed >>> 0) / 4294967296;
  }
  const range = (a, b) => a + (b - a) * rand();
  const unit = a => Math.max(0, Math.min(1, a));
  function ease(a) { a = unit(a); return a*a*(3 - 2*a); }

  // Work in thousandths of the image width, measuring up from the pod edge.
  const a = Math.min(amount, 1), scale = .37 + 1.15*a;
  const ss = Math.min(4, Math.ceil(1130/n));
  const w = n*ss, step = 1000/w;
  const h = Math.min(w, Math.ceil((style==="thread" ? 157 : 103)*scale/step/ss)*ss);
  const front = new Float32Array(w*h);
  const noiseTable = new Float32Array(8192);
  for (let i=0; i<noiseTable.length; i++) noiseTable[i] = 2*rand()-1;
  function noise(x, y) {
    const i = Math.floor(x), j = Math.floor(y), p = i+131*j;
    x -= i; y -= j;
    x *= x*(3-2*x); y *= y*(3-2*y);
    return (1-y)*((1-x)*noiseTable[p&8191] + x*noiseTable[(p+1)&8191])
         + y*((1-x)*noiseTable[(p+131)&8191] + x*noiseTable[(p+132)&8191]);
  }

  // Overlapping pools, narrow jets and occasional concave menisci share one
  // density field. Keeping the maximum avoids bright seams at intersections.
  const spread = range(.77, 1.17), tilt = range(-.115, .115);
  let top = 0;
  function plume(cx, width, height, tip, curve, density = 0) {
    const lean = tilt + range(-.19, .19), skew = range(-.25,.25);
    const softness = tip ? range(2,4.7) : range(3.25,6.8);
    const side = Math.min(softness*1.45, width*.28+1.25);
    const base = 4.5 + density + .76*(a-.55);
    const rows = Math.min(h, Math.ceil((height*(curve<0 ? 2.35 : 1)+base*softness)*scale/step));
    top = Math.max(top, rows);
    for (let y=0; y<rows; y++) {
      const dy=(y+.5)*step/scale, u=unit(dy/height);
      const center=cx+dy*lean+tip*u*(1.8*noise(cx*.213,dy*.063)+1.1*noise(cx*.38,dy*.17));
      const radius=width*(1-tip*u*(1.45-.45*u));
      const extent=radius*1.26+base*side;
      const left=Math.max(0, Math.floor((center-extent)/step));
      const right=Math.min(w,Math.ceil((center+extent)/step));
      for (let x=left,i=y*w+x; x<right; x++,i++) {
        const dx=(x+.5)*step-center, r=radius*(dx<0 ? 1-skew : 1+skew);
        const t=Math.min(1, Math.abs(dx)/r);
        const boundary=tip ? Math.min(side,r*.46+.78) : side;
        const d=Math.min((height*(1-curve*t*t)-dy)/softness,(r-Math.abs(dx))/boundary);
        if (base+d>front[i]) front[i]=base+d;
      }
    }
  }
  function pool(center, size) {
    const extent = range(38,78)*size*spread, radius = extent*(.34+.94*a/(a+.26));
    const height = range(10.2,24)*Math.sqrt(size)*spread;
    const broken = rand()<.26;
    if (!broken) plume(center,radius,height,0,range(.36,1.01),range(-.36,.31));
    const m = 2 + Math.floor(rand()*4);
    for (let i=0; i<m; i++) {
      const pos=center+radius*range(-.98,.98);
      const r=radius*range(.16,.57), peak=height*range(.37,1.16);
      plume(pos,r,peak,0,range(.46,1.04),range(-.9,.02));
    }
    if (rand()<.16) plume(center+radius*range(-.9,.9), range(12,24),height*range(.72,1.13),0,-.97,.2);
    const count = Math.floor(range(.001,.058)*extent)+1;
    for (let i=0; i<count; i++) {
      const pos=center+radius*range(-1.14,1.14);
      const high=i===0 && rand()<.26;
      plume(pos,range(2.0,9.6),high?range(28,52):height*range(.77,1.73),range(.61,.91),.16,range(-.64,.26));
    }
  }

  // A single irregular height field works better than separate jets along
  // the low, porous fronts. The lip can break into small isolated islands.
  function fringe(cx,size) {
    const radius=range(93,191)*size, height=range(7,14)*Math.sqrt(size);
    const start=Math.max(0,Math.floor((cx-radius)/step));
    const end=Math.min(w,Math.ceil((cx+radius)/step));
    for(let x=start;x<end;x++) {
      const u=(x+.5)*step, t=(u-cx)/radius;
      const scallop=.57+.58*noise(u*.027,26)+.36*noise(u*.059,7)+.17*noise(u*.19,18);
      const lip=height*(1-t*t)*Math.max(0,scallop);
      if(lip<.45)continue;
      const softness=1.1+.1*lip;
      const rows=Math.min(h,Math.ceil((lip+4.5*softness)*scale/step));
      top=Math.max(top,rows);
      for(let y=0,i=x;y<rows;y++,i+=w){
        const dy=(y+.5)*step/scale;
        const d=4.5+(lip-dy)/softness-.97*ease((3-lip)/2);
        front[i]=Math.max(front[i],d);
      }
    }
  }
  // A curved stroke with a fading, intermittently broken tip. Nearby
  // strands share the direction of the flow and diverge at the ends.
  function strand(cx,width,height,slope,bend,density) {
    const phase=range(0,80), soft=range(1.25,2.8), swept=style==="sweep";
    const rows=Math.min(h,Math.ceil((height+4.5*soft)*scale/step));
    top=Math.max(top,rows);
    for(let y=0;y<rows;y++){
      const dy=(y+.5)*step/scale,u=unit(dy/height);
      const wander=noise(phase,dy*.052)+.39*noise(phase+3,dy*.19);
      const center=cx+dy*(slope+u*bend)+wander*((swept ? 2.5 : .42)+1.8*u);
      const radius=.4+width*(1-u)*(swept ? 1+.45*noise(phase+5,dy*.075) : 1-.66*u);
      const edge=(swept ? 1.8 : .64)+Math.min(2.4,radius*.23);
      const left=Math.max(0,Math.floor((center-radius-5*edge)/step));
      const right=Math.min(w,Math.ceil((center+radius+5*edge)/step));
      const gap=u*(1.85*noise(phase+21,dy*.11)-.91);
      for(let x=left,i=y*w+x;x<right;x++,i++){
        const side=(radius-Math.abs((x+.5)*step-center))/edge;
        const d=Math.min((height-dy)/soft,side)+gap+density;
        front[i]=Math.max(front[i],4.5+d);
      }
    }
  }

  // Most pronounced marks sit in groups near one or both outer sixths.
  const centers=[range(110,210),range(422,557),range(818,916)];
  const k=rand(), main=k<.54 ? 0 : k<.74 ? 1 : 2;
  const direction=tilt<0 ? -1 : 1;
  function group(cx,size,primary){
    if(!primary && style!=="cluster" && rand()<(style==="crescent" ? .90 : .43)){
      // Satellite marks at the other pods are often only a pale residue.
      if(rand()<.5)fringe(cx,size*.63);
      else plume(cx,range(14,49)*size,range(5,21)*size,0,.82,-.81);
      return;
    }
    switch(style){
      case "lace":
        fringe(cx,size);
        break;
      case "pool": {
        const radius=range(39,88)*size, height=range(13,33)*Math.sqrt(size);
        plume(cx,radius,height,0,range(.72,1.12),.24);
        if(rand()<.72)plume(cx+radius*range(.77,1.33),radius*range(.22,.62),height*range(.28,.83),0,.95,.05);
        break;
      }
      case "crescent": {
        const r=range(15,34)*size, base=range(9,16)*Math.sqrt(size);
        plume(cx,r,base,0,range(-1.35,-.92),.41);
        plume(cx+direction*r*range(.92,1.52),r*range(.53,1.28),base*range(.75,1.94),0,.77,-.32);
        if(rand()<.65)strand(cx-direction*r*.91,range(1.8,5),base*range(2,3.6),tilt,-.06,.22);
        break;
      }
      case "thread": {
        const height=(34+80*rand()**2)*Math.sqrt(size);
        const slope=range(-.082,.082),bend=range(-.063,.063);
        strand(cx,range(2,5),height,slope,bend,.38);
        const count=Math.floor(range(1,5));
        for(let i=0;i<count;i++){
          strand(cx+range(-41,41),range(.9,3.9),height*range(.12,.72),slope,bend,range(-.58,.25));
        }
        if(rand()<.72)plume(cx,range(8,23),height*.105,0,.91,-.2);
        break;
      }
      case "sweep": {
        const lean=direction*range(.15,.34),bend=direction*range(.15,.43);
        const height=range(32,65)*Math.sqrt(size);
        plume(cx,range(30,55)*size,height*.28,0,.88,-.5);
        strand(cx,range(10,17)*size,height,lean,bend,-.24);
        const count=Math.floor(range(2,6));
        for(let i=0;i<count;i++){
          strand(cx+range(-46,42)*size,range(2,9),height*range(.25,.84),lean,bend*range(.16,1.19),range(-.87,.1));
        }
        break;
      }
      default: pool(cx,size);
    }
  }
  group(centers[main], range(.9,1.23), true);
  for (let i=0; i<3; i++) {
    const chance=style==="pool" ? .86 : style==="thread" || style==="sweep" ? .38 : i===1 ? .51 : .81;
    if (i!==main && rand()<chance) group(centers[i],range(.25,.91),false);
  }
  for (const cx of [60,231,388,480,636,765,947]) {
    if (rand()<(style==="cluster" ? .285 : .102)) {
      plume(cx+range(-32,32),range(1.46,5.2),range(4,style==="cluster"?31:12),range(.59,.91),.14,range(-1.14,.14));
    }
  }

  // Irregularly broken fronts. Attenuate the fine disturbance below the
  // surface, leaving dense centers milky and wisps translucent blue-green.
  const lace=style==="lace", smooth=style==="pool" || style==="crescent";
  const rough=range(.27,.72)*(smooth ? .66 : lace || style==="sweep" ? 1.45 : 1), stretch=range(.52,1.12);
  const tint=lace ? range(.04,.44) : range(.28,1.32);
  const strength=range(.67,.85)*(1-Math.exp(-4.4*a))*(lace ? .82 : 1);
  const cream=lace ? range(5,17) : range(-6,6);
  for (let y=0; y<top; y++) {
    const dy=(y+.5)*step/scale;
    for (let x=0,i=y*w; x<w; x++,i++) {
      if (!front[i]) continue;
      const d = front[i]-4.5;
      const X = (x+.5)*step-dy*tilt, Y = dy*stretch;
      const big = noise(X*.082, Y*.079);
      const local = noise(X*.013,57.3);
      const med = noise(X*.215+74, Y*.22+big);
      const small = noise((X+.45*Y)*.41+.71*med, (Y-.45*X)*.41);
      const fine = noise(X*1.02, Y*1.16+19);
      const f = d + rough*(.87+.7*local)*(big*1.13+med*1.01+small*.82+fine*.57);
      const body = ease((f+1.49)*.34);
      const haze = ease((d+.5*med+3.41)*.259);
      const pores=lace ? ease((small+.57*fine+.24*med-.28)*1.83)*ease(dy/4) : 0;
      front[i] = (.85*body+.15*haze)*(.98+.018*big+.023*med+.021*fine)*(1-.92*pores);
    }
  }

  // Soft diffusion at print scale and box integration for reduced previews.
  const rows=Math.min(h/ss,Math.ceil(top/ss)+1);
  const blur = new Float32Array(rows*ss*w);
  for (let y=0; y<top; y++) for (let x=0,i=y*w; x<w; x++,i++) {
    blur[i]=.4*front[i]+.24*((x?front[i-1]:0)+(x+1<w?front[i+1]:0))
                       +.06*((x>1?front[i-2]:0)+(x+2<w?front[i+2]:0));
  }
  for (let y=0; y<rows; y++) for (let x=0; x<n; x++) {
    let sum=0;
    for (let j=0; j<ss; j++) for (let t=0; t<ss; t++) {
      const iy=y*ss+j,i=iy*w+x*ss+t;
      sum+=.40*blur[i]+.24*((iy?blur[i-w]:blur[i])+(iy+1<top?blur[i+w]:0))
                      +.06*((iy>1?blur[i-2*w]:blur[i])+(iy+2<top?blur[i+2*w]:0));
    }
    if (!sum) continue;
    const p=((n-1-y)*n+x)*4;
    const alpha=sum*strength/(ss*ss);
    const blue=tint*(1-alpha)*(1-alpha);
    pixels[p]   += Math.max(0,237+cream-pixels[p])   *alpha*Math.max(0,1-1.22*blue);
    pixels[p+1] += Math.max(0,241-pixels[p+1])*alpha;
    pixels[p+2] += Math.max(0,221-cream-pixels[p+2])*alpha*(1+.81*blue);
  }
}
