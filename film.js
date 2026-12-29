// Shared by the offline editor, worker and sample exporter. Coordinates in
// the crop are normalized centres in the full (oriented) input photograph.
function filmKit() {
  const defaults = {
    floor:50, portraitFloor:42, highlightContrast:20, shoulder:100,
    exposure:0, contrast:0, portraitContrast:-15, warmth:0, tint:0, saturation:0, portrait:false,
    softness:100, grain:100, grainSize:100
  };
  const clamp = (v,lo,hi) => Math.min(hi, Math.max(lo, v));
  const N = 2310;
  const smooth = (x) => { x=clamp(x,0,1); return x*x*(3-2*x); };

  // Input histogram uses the same weighted sRGB code values as the film
  // curve. Exclude the scanned margin and meter the actual 1:1 crop.
  const luma=(r,g,b)=>Math.round((2*r+5*g+b)/8);
  const linear=y=>y<=10.31475?y/3294.6:Math.pow((y/255+.055)/1.055,2.4);
  const encode=l=>255*(l<=.0031308?12.92*l:1.055*Math.pow(l,1/2.4)-.055);
  function meter(d) {
    const bins=new Uint32Array(256),peakBins=new Uint32Array(256),total=d.length/4;
    let chroma=0;
    const centreBins=new Uint32Array(256),side=Math.round(Math.sqrt(total));
    let centreTotal=0;
    for(let p=0;p<d.length;p+=4){
      const r=d[p],g=d[p+1],b=d[p+2];
      const light=luma(r,g,b);
      bins[light]++;
      const i=p>>2,x=i%side,y=(i/side)|0;
      if(x>.22*side&&x<.78*side&&y>.15*side&&y<.8*side){
        centreBins[light]++;centreTotal++;
      }
      const peak=Math.max(r,g,b);
      peakBins[peak]++;
      chroma+=peak-Math.min(r,g,b);
    }
    function percentile(q,hist=bins,n=total){
      let goal=q*n;
      for(let i=0;i<256;i++)if((goal-=hist[i])<=0)return i;
      return 255;
    }
    // A design target for display-referred JPEGs, not a measured film speed
    // or scene EV. Favor a few lost speculars over crushing the whole sky.
    const top=percentile(.965),bottom=percentile(.04),mid=percentile(.5);
    // On high-contrast frames the leading dye can reach the shoulder
    // well before the luminance histogram does. Use a robust upper
    // percentile so a few coloured points do not move the whole range.
    const spread=(top-mid)/Math.max(1,top);
    const lead=(percentile(.965,peakBins)-top)*smooth((spread-.3)/.4);
    const headroom=Math.round(.22*(percentile(.99999)-top)+.60*lead);
    const hi=clamp(Math.max(top+headroom,mid+16),44,255);
    let lo=encode(linear(hi)/Math.pow(2,4.15));
    // Narrow a uniformly lit scene a little; retain headroom for low-key
    // frames with just a small light source.
    if(bottom>lo)lo+=.48*(bottom-lo);
    // Protect central midtones in backlighting, without a face detector.
    const central=percentile(.50,centreBins,centreTotal);
    const guard=central-.16*(hi-central);
    if(guard<lo)lo=.37*lo+.63*Math.max(0,guard);
    lo=Math.max(0,Math.min(Math.round(lo),mid-18,hi-38));
    // Meter a short interval, without forcing a low-contrast photograph
    // to fill it. On a very small subject the normal 96.5th percentile
    // can fall entirely on the backdrop. Look at the upper tail as well.
    const upper=percentile(.999);
    const small=smooth((upper-hi-12)/48);
    const margin=Math.min(12,.33*(255-hi),.12*hi)*smooth((spread-.15)/.46);
    const highKey=smooth((bottom-78)/55);
    const topLimit=hi+margin*(.6+.4*smooth((hi-lo-145)/35));
    const target=topLimit+Math.max(small,highKey)*Math.max(0,upper+.45*Math.min(.75*upper,255-upper)-topLimit);
    const width=Math.min(180,Math.round(hi-lo+small*(target-hi)));
    // If a window dominates the highlights, move the interval toward
    // the diffuse exposure instead of extending it toward the window.
    const diffuse=new Float64Array(256);
    let weight=0;
    for(let i=1;i<255;i++){
      diffuse[i]=bins[i]*(i*(255-i))**2;
      weight+=diffuse[i];
    }
    const subject=percentile(.75,diffuse,weight);
    const backlight=weight>0 ? smooth((.68-subject/hi)/.42)*smooth((hi-148)/78) : 0;
    const start=clamp(Math.round((target-width)*(1-backlight)),0,255-width);
    const portrait={lo:start,hi:start+width};
    return {bins,total,chroma:chroma/total,auto:{lo,hi},portrait,backlight};
  }
  // A large population near the white point produces a broader white
  // shoulder. Keep separation around an isolated point of light.
  function highlightMass(hist,{lo,hi}) {
    const scale=1/(.14*(hi-lo));
    let flare=0;
    for(let k=0;k<256;k++)flare+=hist.bins[k]*smooth(1+(k-hi)*scale);
    return 1-Math.exp(-flare/(.044*hist.total));
  }
  function clipped(hist,range){
    let black=0,white=0;
    for(let i=0;i<=range.lo;i++)black+=hist.bins[i];
    for(let i=range.hi;i<256;i++)white+=hist.bins[i];
    return {black:black/hist.total,white:white/hist.total};
  }

  // Recognize an existing solid white mat only if all four sides agree.
  function mat(d,w,h) {
    function run(vertical,reverse) {
      const short=vertical?w:h,long=vertical?h:w;
      for(let i=0;i<short*.125;i++){
        const k=reverse?short-i-1:i;
        let out=0;
        for(let j=0;j<128;j++){
          const t=Math.floor((.16+.68*j/128)*long);
          const p=4*(vertical?t*w+k:k*w+t);
          if(Math.min(d[p],d[p+1],d[p+2],d[p+3])<249)out++;
        }
        if(out>4)return i;
      }
      return 0;
    }
    const l=run(true,false),r=run(true,true),t=run(false,false),b=run(false,true);
    if(Math.min(l,r,t,b)<2 || Math.abs(l-r)>Math.max(3,.08*l) ||
       Math.abs(t-b)>Math.max(3,.08*t)) return {x:0,y:0,w,h};
    return {x:l+2,y:t+2,w:w-l-r-4,h:h-t-b-4};
  }
  function crop(rect,pos) {
    let side=Math.min(rect.w,rect.h)/Math.max(1,pos.z);
    return { x:rect.x+clamp(pos.x*rect.w-side/2,0,rect.w-side),
             y:rect.y+clamp(pos.y*rect.h-side/2,0,rect.h-side),side };
  }

  // Symmetric, unit-sum filter. Each pass transposes the square so the
  // same moving sum processes both axes. Weight the two end taps to avoid
  // abrupt changes at small radii and between preview and full resolution.
  function box(src,dst,n,r,f) {
    const k=1/(2*r+1+2*f);
    for(let y=0;y<n;y++){
      const i=y*n;
      let sum=src[i]*(r+1),left=src[i];
      for(let x=1;x<=r;x++)sum+=src[i+x];
      for(let x=0;x<n;x++){
        const right=src[i+Math.min(n-1,x+r+1)];
        dst[x*n+y]=(sum+f*(left+right))*k;
        left=src[i+Math.max(0,x-r)];
        sum+=right-left;
      }
    }
  }
  function blur(src,buf,n,sigma) {
    if(sigma<=0)return;
    const v=sigma*sigma;
    const r=Math.floor((Math.sqrt(1+4*v)-1)/2);
    const f=(v-r*(r+1))*(2*r+1)/(6*(r+1)*(r+1)-2*v);
    for(let k=0;k<3;k++){
      box(src,buf,n,r,f);
      box(buf,src,n,r,f);
    }
  }
  function field(side,noise){
    let a=new Float32Array((side+1)**2);
    for(let i=0;i<a.length;i++)a[i]=noise();
    return a;
  }
  function sample(a,size,x,y) {
    x*=size;y*=size;
    const ix=x|0,iy=y|0,p=iy*(size+1)+ix;
    x-=ix;y-=iy;
    return (a[p]*(1-x)+a[p+1]*x)*(1-y)+(a[p+size+1]*(1-x)+a[p+size+2]*x)*y;
  }
  // Estimate fine variation at the same physical scale across the crop.
  // Broadly diffuse the scores so boundaries never form a hard matte.
  // Both preview sizes and export reuse the original crop's measurements.
  function lightFields(src,n,{lo,hi}) {
    const m=210,uniform=new Float32Array(m*m),levels=new Float32Array(m*m),lightMax=new Float32Array(m*m);
    for(let j=0;j<m;j++)for(let i=0;i<m;i++){
      let sum=0,sum2=0,maxLight=0;
      for(let v=0;v<4;v++)for(let u=0;u<4;u++){
        const p=4*((((j+(v+.5)/4)*n/m)|0)*n+(((i+(u+.5)/4)*n/m)|0));
        const light=(src[p]*.25+src[p+1]*.625+src[p+2]*.125);
        sum+=light;sum2+=light*light;maxLight+=Math.max(src[p],src[p+1],src[p+2]);
      }
      const idx=j*m+i,variance=Math.max(0,(sum2-sum*sum/16)/16);
      levels[idx]=sum/16;lightMax[idx]=maxLight/16;
      uniform[idx]=1-smooth((Math.sqrt(variance)-3)/12);
    }
    const temp=new Float32Array(m*m);
    blur(uniform,temp,m,5.5);
    // Look for extended, softly lit surfaces in every direction.
    const inv=1/(hi-lo),area=new Float32Array(m*m);
    for(let k=0;k<area.length;k++){
      const bright=smooth(((levels[k]-lo)*inv-.25)/.49);
      area[k]=bright*uniform[k];
    }
    blur(area,temp,m,18);
    // A neighbourhood mean weighted toward brighter samples keeps
    // dark structures in front of diffuse light from being lifted.
    const peak=new Float32Array(m*m),weight=new Float32Array(m*m),second=new Float32Array(m*m);
    for(let k=0;k<peak.length;k++){
      const light=clamp((levels[k]-lo)*inv,0,1);
      weight[k]=light*light*light*light;
      peak[k]=light*weight[k];
      second[k]=light*peak[k];
    }
    blur(weight,temp,m,11);
    blur(peak,temp,m,11);
    blur(second,temp,m,11);
    for(let k=0;k<area.length;k++){
      // A bright surface on the other side of an edge must not turn a
      // neighbouring, uniform surface into an apparent shadow. Interpolate
      // toward the centre sample as the local weighted variance rises.
      const norm=Math.max(.0001,weight[k]),mean=peak[k]/norm;
      const variance=Math.max(0,second[k]/norm-mean*mean);
      const centre=clamp((levels[k]-lo)*inv,0,1);
      const surface=smooth((uniform[k]-.66)/.17)*smooth((centre-.37)/.15);
      const high=mean+(centre-mean)*surface*variance/(.0025+variance);
      peak[k]=high;
      const local=(.52*levels[k]+.48*lightMax[k]-lo)*inv;
      const lit=1-smooth((high-local-.080)/.17);
      const extent=smooth((area[k]-.16)/.36);
      area[k]=lit*extent*uniform[k]*smooth((local-.23)/.27);
    }
    blur(area,temp,m,3.8);
    return {m,uniform,peak,area};
  }
  function render(src,n,opt,seed=471) {
    // A stable emulsion per source: edits never reshuffle the grain.
    let state=seed|0||471;
    function random(){ state^=state<<13;state^=state>>>17;state^=state<<5;return (state>>>0)/4294967296; }
    function noise(){return (random()+random()+random()-1.5)*2;}
    const scale=n/N, count=n*n;
    // Map the selected range, with flat tails. Exposure/contrast bend only
    // its interior; they never silently move a manually chosen endpoint.
    const hist=opt.hist??meter(src);
    const portrait=!!opt.portrait;
    if(portrait)opt={...opt,floor:opt.portraitFloor??defaults.portraitFloor,
                     contrast:opt.portraitContrast??defaults.portraitContrast};
    const {lo,hi}=opt.range??(portrait?hist.portrait:hist.auto);
    const inv=1/(hi-lo);
    const shoulder=clamp((opt.shoulder??100)/100,0,1);
    const flatten=1-clamp((opt.highlightContrast??defaults.highlightContrast)/100,0,1);
    // Compress both ends of the print as portrait contrast is lowered.
    // Moving only midtones can increase the contrast against a dark backdrop.
    const flatContrast=portrait ? clamp(-opt.contrast/100,0,1) : 0;
    const blackBase=opt.floor+10*flatContrast;
    const paperWhite=portrait ? 249-16*flatten-18*flatContrast : 249;
    const midLift=portrait ? .30+.54*flatContrast : 0;
    // Classify the light once from the original crop. Moving a manual
    // endpoint changes exposure continuously, without reclassifying it.
    const mass=highlightMass(hist,hist.auto);
    const sceneInv=1/(hist.auto.hi-hist.auto.lo);
    const paleGain=shoulder*smooth(mass/.67)*(portrait ? .10 : 1);
    // The extra compression matters most when diffuse highlights coexist
    // with midtones. Taper it off for pinpoints and nearly white fields.
    const areaGain=portrait ? 0 : shoulder*(4*mass*(1-mass))**2;
    const dose=1+opt.saturation/100;
    const tintAmount=(opt.tint??0)*.06;
    const filmChroma=smooth((opt.chroma??hist.chroma)/9)*Math.min(dose,1);
    const strength=opt.softness/100,grain=opt.grain/100;
    const contrast=1+opt.contrast*.0065-(portrait ? .14*smooth(flatContrast/.4) : 0);
    const exposure=2**(opt.exposure/90)/1.32;
    const curve=new Float32Array(4097);
    for(let k=0;k<=4096;k++){
      let v=k/4096;
      let factor=Math.pow(v*exposure,contrast),other=Math.pow(1-v,contrast);
      let t=factor/(factor+other);
      // Slow entry into charcoal, steeper midtones, soft shoulder.
      curve[k]=t*t*(3-2*t);
    }
    const {m,uniform,peak,area}=opt.fields??lightFields(src,n,hist.auto);
    const print=new Float32Array(3*count);
    const stains=field(7,noise),tint=field(12,noise),cloud=field(46,noise);
    for(let j=0,k=0;j<n;j++){
      const y=(j+.5)/n,dy=2*y-1;
      for(let i=0;i<n;i++,k++){
        const x=(i+.5)/n,dx=2*x-1,p=4*k;
        const radius=(dx*dx+dy*dy)*.5;
        const r=src[p],g=src[p+1],b=src[p+2];
        const l=.25*r+.625*g+.125*b;
        const a=sample(stains,7,x,y),t=sample(tint,12,x,y);
        const mottling=sample(cloud,46,x,y);
        // Develop each sample at its own brightness. Neighbouring pixels
        // do not contribute a light spill or a bright core.
        const zone=clamp((l-lo)*inv,0,1);
        const fade=smooth(zone*6)*smooth((1-zone)*6);
        const span=Math.max(r,g,b)-Math.min(r,g,b);
        const pigmentStrength=smooth((span-39)/33);
        const flat=sample(uniform,m-1,x,y);
        const broadLight=flat*flat*(1-.88*pigmentStrength);
        const white=portrait ? shoulder*.045 : shoulder*(.035+(.020+.78*mass)*broadLight);
        const falloff=(.023*radius*radius+.016*radius)*l;
        const light=l+(a*1.5+t*.6+mottling*.7-falloff)*fade;
        const z=clamp((light-lo)*inv,0,1)*4096,index=Math.min(4095,z|0);
        const mapped=curve[index]+(curve[index+1]-curve[index])*(z-index);
        const value=zone+(mapped-zone)*(portrait ? .47 : .54);
        const raw=portrait ? value+.56*hist.backlight*value*(1-value)**2 : value;
        const tail=1-raw;
        const bend=smooth((raw-.13)/.66);
        const sceneLevel=clamp((l-hist.auto.lo)*sceneInv,0,1);
        const lightGap=sample(peak,m-1,x,y)-sceneLevel-.18*(Math.max(r,g,b)-l)*sceneInv;
        const guard=1-smooth((lightGap-.13)/.17);
        const pool=areaGain*sample(area,m-1,x,y)*guard*smooth((zone-.115)/.28)
          *(1-.83*smooth((span-88)/56));
        // Reduce the slope over an extended gradient. Retaining a little
        // headroom also lets pale colours persist close to paper white.
        const normal=raw+tail*white*bend*(1-tail*Math.sqrt(tail));
        const bright=1-(.38*tail+.62*(1-zone))*.465;
        const base=normal+(bright-normal)*pool;
        // Lift only the middle of a portrait. Ease out at the selected
        // white point without flattening the upper midtones.
        const lift=midLift*base*(1-base)**2;
        const response=portrait ? base+lift+flatten*base**14*(1-base) : base;
        const toe=1-smooth(response*3);
        const paperBlack=blackBase+3*smooth(l/Math.max(lo,1))+(1.20*a+.65*mottling)*toe;
        const v=paperBlack+(paperWhite-paperBlack)*response;
        const mid=4*response*(1-response);
        // Dye separation in the scans peaks in the midtones and falls
        // progressively well before white. Use one gain for all channels.
        const start=portrait ? 146 : 169-34*white+8*pigmentStrength;
        const pale=clamp((v-start)/(paperWhite-start),0,1);
        const colorFade=1-smooth(portrait ? pale*(.18+.82*pale) : pale);
        const fadePale=paleGain*smooth((zone-.25)/.26)*broadLight;
        const dye=portrait
          ? (.96+.52*mid)*Math.sqrt(colorFade)*(.76+.24*colorFade)
          : (1.02+.80*mid)*colorFade;
        const baseGain=dye*(1-.53*fadePale)/Math.sqrt(1+(span/74)**2);
        // All channels fade together in proportion to print density.
        // Both colour adjustments taper out at paper white and film black.
        const density=clamp((paperWhite-v)/56,0,1);
        const pastel=(1.02+.42*pigmentStrength)*(1-.51*mass)*Math.sqrt(density);
        const saturation=dose*(baseGain+(pastel-baseGain)*pool)*(.19+.81*smooth(zone*6));
        const balance=(.2+.8*mid)*fade*colorFade;
        const warmth=opt.warmth*.34*balance,magenta=tintAmount*balance;
        // The green–magenta axis is neutral under the meter's 2:5:1
        // luminance weights and leaves the red/blue difference intact.
        let red=v+saturation*(r-l)+warmth+5*magenta;
        let green=v+saturation*(g-l)-3*magenta;
        let blue=v+saturation*(b-l)-warmth+5*magenta;
        // The deepest colours in both print batches lean blue, while
        // yellow density falls a little sooner in warm light. Conserve
        // luminance and leave monochrome input free of any colour cast.
        const darkDye=filmChroma*(1-smooth((response-.018)/.40));
        const yellow=Math.max(0,Math.min(g-b,r-g))*(portrait ? .33 : .12)*saturation*smooth((v-82)/98);
        red-=darkDye*(portrait ? 1.4 : 4.5);
        green+=darkDye*(portrait ? -.64 : .6)-.2*yellow;
        blue+=6*darkDye+yellow;
        const minimum=Math.min(red,green,blue),maximum=Math.max(red,green,blue);
        const mix=Math.min(1,(v-opt.floor*.44)/Math.max(v-minimum,1),(252-v)/Math.max(maximum-v,1));
        red=v+(red-v)*mix;green=v+(green-v)*mix;blue=v+(blue-v)*mix;
        // The selected white point controls both contrast and colour loss.
        // Account for an approaching channel limit, but only once luminance
        // itself is high. Compress all three channels towards the same white
        // so a bright coloured surface merges smoothly with a clipped one.
        const hot=Math.min(.115,.26*(Math.max(r,g,b)-l)*inv)*smooth((zone-.48)/.25);
        const key=.72*zone+.28*mapped+(portrait ? 0 : .7*hot);
        // Broad pale surfaces receive a generous wash in standard mode.
        // In portrait mode only the very top of the curve approaches white.
        const wash=portrait
          ? 0
          : flatten*smooth((key-.66)/.32)*(1-.32*pigmentStrength);
        print[k*3]=red+(paperWhite-red)*wash;
        print[k*3+1]=green+(paperWhite-green)*wash;
        print[k*3+2]=blue+(paperWhite-blue)*wash;
      }
    }

    // Limit resolution after tone and colour. All channels and both sides
    // of every edge have identical weights. Never add back a sharp layer.
    if(strength>0){
      const buf=new Float32Array(count),scratch=new Float32Array(count);
      for(let c=0;c<3;c++){
        for(let k=0;k<count;k++)buf[k]=print[3*k+c];
        blur(buf,scratch,n,2.85*strength*scale);
        for(let k=0;k<count;k++)print[3*k+c]=buf[k];
      }
    }

    // Grain in print coordinates. Keep fine noise variance independent of
    // correlation length. Dampen unresolved grain for a smaller preview.
    const size=clamp((opt.grainSize??defaults.grainSize)/100,.5,2);
    const clumpN=Math.round(560/size),dyeN=Math.round(442/size),coarseN=Math.round(232/size);
    const clumps=grain&&field(clumpN,noise),pigment=grain&&field(dyeN,noise),coarse=grain&&field(coarseN,noise);
    const fine=[0,1,2].map(()=>new Float32Array(n));
    const decay=Math.pow(.54,1/(size*scale)),innovation=1-decay*decay;
    const amplitude=Math.min(1,Math.pow(scale,.73));
    const clumpGain=Math.min(1,n/(clumpN*1.5));
    for(let j=0,k=0;j<n;j++){
      const y=(j+.5)/n;
      let lum=0,rg=0,by=0;
      for(let i=0;i<n;i++,k++){
        const x=(i+.5)/n,p=4*k;
        let red=print[3*k],green=print[3*k+1],blue=print[3*k+2];
        const distance=Math.min(i,n-1-i,j,n-1-j)/scale;
        if(grain){
          const v=.25*red+.625*green+.125*blue;
          const z=clamp((v-opt.floor)/(paperWhite-opt.floor),0,1);
          const mid=4*z*(1-z),shift=smooth((v-39)/182);
          // AR noise on two axes gives a soft grain footprint without tiling.
          lum=lum*decay+noise()*innovation;rg=rg*decay+noise()*innovation;by=by*decay+noise()*innovation;
          let u=fine[0][i]=lum+decay*fine[0][i];
          let f=fine[1][i]=rg+decay*fine[1][i];
          let e=fine[2][i]=by+decay*fine[2][i];
          const rough=sample(clumps,clumpN,x,y)*clumpGain, dye=sample(pigment,dyeN,x,y)*clumpGain;
          const cluster=sample(coarse,coarseN,x,y);
          const tail=1-.52*smooth((v-120)/100);
          const value=grain*tail*(2.11*amplitude*u+(1.88+.55*mid)*rough+(.86+.50*mid)*cluster);
          const tintNoise=grain*filmChroma*(.93-.32*shift);
          const rb=tintNoise*(amplitude*2.26*f+dye*1.91), gm=tintNoise*amplitude*1.56*e;
          red+=value+rb+gm;green+=value-.56*gm;blue+=value-rb+gm;
        }
        // Gentle density line where the emulsion meets the paper.
        let edge=1-.12*Math.max(0,1-distance/4);
        src[p]=red*edge;src[p+1]=green*edge;src[p+2]=blue*edge;src[p+3]=255;
      }
    }
    return src;
  }
  return {defaults,meter,clipped,crop,mat,lightFields,render,N};
}
if(typeof module!=='undefined')module.exports=filmKit;
