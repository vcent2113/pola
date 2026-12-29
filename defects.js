// Applied to the developed image, in sheet coordinates. No camera input or
// control state is read here, so this code also runs unchanged in a worker.
function defectKit() {
  const defaults = {
    filmTemp:20, upper:0, lower:0, sides:0, snowflakes:0, flames:0, flameStyle:"auto",
    dust:0, seam:0, uneven:0, failure:"off", muted:false
  };
  const randomKeys=["upper","lower","sides","flames","dust","seam","uneven","snowflakes"];
  const enabled=o=>castForCelsius(o.filmTemp)!==0 || o.failure!=="off" || randomKeys.some(k=>o[k]>0);
  const clamp=t=>Math.max(0,Math.min(1,t));
  function ease(t){t=clamp(t);return t*t*(3-2*t)}
  const interp=(a,b,t)=>a+(b-a)*t;
  // Each stop gives degrees outside the neutral band and the corresponding
  // strength in the original film model. 5 and 35 °C recover the ±78 looks.
  const temperature={min:-10, max:50, normalLow:15, normalHigh:25, mildLow:10, mildHigh:30};
  const stops=[[0,0],[5,40],[7,60],[10,78],[15,90],[25,100]];
  function interpolateStops(value, from, to) {
    for(let i=1;i<stops.length;i++){
      const a=stops[i-1],b=stops[i];
      if(value<=b[from])return interp(a[to],b[to],(value-a[from])/(b[from]-a[from]));
    }
    return stops[stops.length-1][to];
  }
  function castForCelsius(celsius) {
    const {normalLow,normalHigh}=temperature;
    const offset=celsius<normalLow ? celsius-normalLow : celsius>normalHigh ? celsius-normalHigh : 0;
    return Math.sign(offset)*Math.round(interpolateStops(Math.abs(offset),0,1));
  }
  function celsiusForCast(strength) {
    if(!strength)return defaults.filmTemp;
    const degrees=interpolateStops(Math.abs(strength),1,0);
    const value=strength<0 ? temperature.normalLow-degrees : temperature.normalHigh+degrees;
    return Math.round(value*10)/10;
  }
  // Independent streams allow an effect to be removed or changed without
  // moving any other marks. Never sample the RNG per output pixel.
  function stream(seed,id) {
    let state=(seed^Math.imul(id,0x9e3779b9))|0;
    return ()=>{
      let z=state=state+0x6d2b79f5|0;
      z=Math.imul(z^z>>>15,z|1);
      z^=z+Math.imul(z^z>>>7,z|61);
      return ((z^z>>>14)>>>0)/4294967296;
    };
  }
  function noise(rnd,w,h=0) {
    const stride=w+2, data=Float32Array.from({length:stride*(h+2)},()=>rnd()*2-1);
    return (x,y=0)=>{
      const u=x*w,v=y*h,i=u|0,j=v|0,k=i+j*stride;
      const t=ease(u-i),s=ease(v-j);
      return interp(interp(data[k],data[k+1],t),interp(data[k+stride],data[k+stride+1],t),s);
    };
  }
  const failure=o=>o.muted||o.failure==="off" ? "" : o.failure;
  function randomSettings(seed) {
    const rng=stream(seed,9),strength=(p,lo,hi)=>rng()<p?Math.round(interp(lo,hi,rng())):0;
    // Roll only for a new combination. Re-rendering a sheet never rolls again.
    const roll=stream(seed,8)();
    return {
      failure:roll<.0005?"black":roll<.001?"white":"off",
      filmTemp:celsiusForCast(strength(.80,17,59)*(rng()<.5?-1:1)),
      upper:strength(.60,21,70),lower:strength(.32,24,69),sides:strength(.22,24,64),
      flames:strength(.25,35,82),dust:strength(.67,28,73),seam:strength(.23,29,70),
      uneven:strength(1,27,68),snowflakes:strength(.17,34,72)
    };
  }

  // Deltas in print RGB, indexed by luminance before any stain or edge marks.
  // The exposed white paper is outside this buffer.
  function colorTable(value,cold) {
    const out=new Float32Array(256*3),t=Math.abs(value);
    if(!t)return out;
    const spread=ease((t-.13)/.87),deep=ease((t-.68)/.32);
    for(let l=0,p=0;l<256;l++,p+=3) {
      if(value>0){
        // The pale cloth is rose, but glints are nearly clear. Blue-black
        // shadows turn plum only near the very hot end of the control.
        const rose=ease((l-99+62*spread)/(92+35*spread));
        const plum=.14+.86*ease((l-14)/88);
        const white=ease((l-178)/69);
        const m=43*t*interp(rose,plum,deep)*(1-.85*white);
        // Add red through the upper midtones. Shift the gain away from
        // red near paper white so the channel keeps its highlight detail.
        const blush=m*(.10+.13*spread)*ease((l-48)/95);
        const lift=blush*.60*(1-white);
        out[p]=m*(.43-.44*white)+lift;
        out[p+1]=-m*(.57+.37*white)+lift-blush;
        out[p+2]=-m*(.13+.49*white)+lift-1.18*blush;
      }else{
        // Mild cold only affects the toe. Further cooling carries the green
        // cast through the highlights, with headroom for bright reflections.
        const toe=ease(l/57),mid=ease((l-45)/80);
        const m=t*interp(1-ease((l-48)/86),1,spread);
        const white=ease((l-198)/61);
        const red=interp(1-ease((l-73)/103),1-.16*mid-.35*white,cold);
        const green=interp(1-.94*ease((l-70)/119),1.16-.16*mid-.97*white,cold);
        const blue=interp(1-.87*ease((l-148)/101),1+.04*mid-.35*white,cold);
        // Near-neutral glints lose their cast as they approach paper white.
        const glint=cold*ease((l-188)/51);
        out[p]=-m*(14+19*toe)*red*(1-.7*glint);
        out[p+1]=m*(9+5*toe)*green*(1-.7*glint);
        out[p+2]=-m*(5.5*toe+10*mid)*blue*(1-.37*glint);
      }
    }
    return out;
  }

  // Irregular low-frequency dye and density variations. Sample on a smaller
  // grid and interpolate across the print, retaining the original grain.
  function develop(d,n,temperature,amount,rnd){
    const cold=ease((-temperature-.32)/.50);
    const recovery=cold*(.51-.16*ease((-temperature-.68)/.32));
    const lut=colorTable(temperature,cold);
    const warm=temperature>0;
    function tone(k,p,stain,hue){
      const r=d[k],g=d[k+1],b=d[k+2];
      const red=ease((r-g-9)/66);
      // Let warm midtones and skin cool with the sheet. Compress moderate
      // red excess smoothly, keeping saturated reds distinct.
      const excess=Math.max(0,r-g);
      const loss=cold ? -temperature*cold*excess/(1+excess/82) : 0;
      const guard=warm ? 1-.68*red : 1-.77*red*(1-cold)-.46*ease((g-r-8)/49);
      // Scanned faces retain ivory or gold in the light even over green
      // shadows. Ease off red loss and green gain together in warm light.
      const cast=recovery ? 1-recovery*ease((p/3-92)/94)*
        (.33+.67*ease((r-(g+b)*.5+6)/38)) : 1;
      d[k]=r+cast*(guard*lut[p]-loss)+stain-hue;
      d[k+1]=g+cast*guard*lut[p+1]+stain+.35*hue;
      d[k+2]=b+(warm ? guard : 1-.64*ease((g-b-19)/61))*lut[p+2]+.94*stain+.7*hue;
    }
    if(!amount){
      for(let k=0;k<d.length;k+=4){
        const i=3*((2*d[k]+5*d[k+1]+d[k+2]+4)>>3);
        tone(k,i,0,0);
      }
      return;
    }
    const m=180,stride=m+1;
    const cloud=noise(rnd,6,5),flow=noise(rnd,16,9),fibres=noise(rnd,71,17);
    const wash=noise(rnd,9,6),small=noise(rnd,40,40),fine=noise(rnd,115,104);
    const a=new Float32Array(stride*stride),b=new Float32Array(a.length);
    for(let j=0,k=0;j<=m;j++)for(let i=0;i<=m;i++,k++){
      const x=i/m,y=j/m,v=small(x,y);
      const u=clamp(x+.021*cloud(x,y)+.004*v);
      a[k]=amount*(9*cloud(x,y)+5*flow(u,y)+3.4*v+1.7*fine(u,y)+2.3*fibres(u,y));
      b[k]=amount*(4.5*wash(u,y)+2*flow(x,y)+v);
    }
    const weights=Float32Array.from({length:256},(_,i)=>.36+.64*ease((Math.abs(i-146)-13)/79));
    const row=new Float32Array(stride),hue=new Float32Array(stride);
    for(let j=0,k=0;j<n;j++){
      const y=(j+.5)*m/n,off=(y|0)*stride;
      for(let s=0;s<=m;s++){
        const t=off+s;
        row[s]=interp(a[t],a[t+stride],y%1);
        hue[s]=interp(b[t],b[t+stride],y%1);
      }
      for(let i=0;i<n;i++,k+=4){
        const l=(2*d[k]+5*d[k+1]+d[k+2]+4)>>3,p=l*3;
        const x=(i+.5)*m/n,q=x|0,t=x-q;
        const stain=interp(row[q],row[q+1],t)*weights[l];
        const hueShift=interp(hue[q],hue[q+1],t)*weights[l];
        tone(k,p,stain,hueShift);
      }
    }
  }

  // Two independent falloffs: a narrow bright lip and a softer wash of
  // developer. In pale skies the latter can change hue even near white.
  function upper(d,n,amount,rnd,scale){
    const warm=rnd()<.44, broad=warm&&rnd()<.34, focus=.18+.64*rnd();
    const w=(broad ? .098 : .019)+rnd()*(broad ? .044 : .023);
    const shape=noise(rnd,5),drift=noise(rnd,17),ripple=noise(rnd,72,5);
    const body=noise(rnd,6,4),fog=noise(rnd,28,18);
    const depth=broad ? .49 : .16;
    const range=.35+.57*rnd(),bleach=.68+.44*rnd();
    // Broad veils lean toward ivory. Narrow ones vary from mint to aqua.
    // Keep their lightness independent of the tint, especially on pale skies.
    const hue=rnd(),red=warm ? 219+15*hue : 158+38*hue;
    const blue=warm ? 174+32*hue : 214+22*hue;
    // Stretch only the distance from the top edge, including the texture.
    const rows=Math.min(n,Math.ceil(n*depth*scale));
    for(let i=0;i<n;i++){
      const x=(i+.5)/n;
      const width=w*(1+.20*shape(x)+.08*drift(x))*(.76+.4*amount);
      const strength=amount*(.88+.18*shape(x)+.07*drift(x))*(1-.68*ease(Math.abs(x-focus)/range));
      for(let j=0;j<rows;j++){
        const y=(j+.5)/(n*scale),v=clamp(y/depth),k=(j*n+i)*4;
        const r=ripple(x,v),f=fog(x,v),cloud=body(x,v);
        const t=y/(width*(1+.17*cloud+.055*f+.023*r));
        if(t>3.2)break;
        const lip=Math.exp(-t*4.8);
        const pool=(1-ease(t/3.15))*Math.exp(-1.26*t)*(1+.15*cloud+.09*f+.04*r);
        const g=strength*(1-.15*Math.max(0,1-y*575));
        const light=(2*d[k]+5*d[k+1]+d[k+2])/8;
        const pale=ease((light-127)/108);
        const tint=g*pool*(broad ? .48 : .53)*(.73+.27*ease(light/151));
        // Replace the light lost to desaturation on dark subjects. Limit
        // combined coverage so even the brightest lip retains local texture.
        const lift=.066+.17*(1-ease((light-65)/120));
        const white=Math.min(.96-tint,g*(lip*bleach*(.31+.10*pale)+pool*lift));
        d[k]+=tint*(interp(red,warm?234:194,pale)-d[k])+white*(249-d[k]);
        d[k+1]+=tint*(247-d[k+1])+white*(253-d[k+1]);
        d[k+2]+=tint*(interp(blue,warm?203:230,pale)-d[k+2])+white*(246-d[k+2]);
      }
    }
  }

  // A few scanned sheets have soft, nearly periodic spots set slightly
  // inside the edge. The two sides can share a pitch but differ in density.
  function sideSpots(d,n,amount,rnd,right){
    const pitch=.222+.03*rnd(),start=.045+.10*rnd();
    const both=rnd()<.34;
    for(let s=0;s<(both?2:1);s++){
      const fromRight=s===0?right:!right;
      for(let i=0;i<4;i++){
        const y0=start+i*pitch+.012*(rnd()-.5);
        const x0=.019*rnd();
        const sx=.012+.013*rnd(),sy=.016+.014*rnd();
        const strength=amount*(.15+.36*rnd())*(s ? .55 : 1);
        const end=Math.min(n,Math.ceil(n*(y0+3.6*sy)));
        for(let j=Math.max(0,Math.floor(n*(y0-3.6*sy)));j<end;j++){
          const y=((j+.5)/n-y0)/sy;
          for(let h=0;h<n*(x0+3.6*sx);h++){
            const x=((h+.5)/n-x0)/sx;
            const a=strength*Math.exp(-.5*(x*x+y*y+.24*x*y));
            const k=4*(j*n+(fromRight?n-1-h:h));
            d[k]+=a*(248-d[k]);
            d[k+1]+=a*(246-d[k+1]);
            d[k+2]+=a*(240-d[k+2]);
          }
        }
      }
    }
  }

  // A meniscus at the bottom, or a local thin spot along one side.
  function rim(d,n,amount,rnd,side){
    const position=rnd(),right=position<.5, long=!side&&rnd()<.30;
    if(side&&(position<.1||position>.9))return sideSpots(d,n,amount,rnd,right);
    const count=1+(rnd()<(side ? .19 : .43)?1:0);
    for(let b=0;b<count;b++){
      const pos=long&&b===0 ? .36+.28*rnd() : .05+.90*rnd();
      const radius=long&&b===0 ? .37+.22*rnd() : (side ? .032 : .052)+rnd()*(side ? .122 : .18);
      const height=(side ? .004 : .003)+rnd()*(side ? .018 : long ? .016 : .010);
      const edge=noise(rnd,5),detail=noise(rnd,42),texture=noise(rnd,69,11);
      const tint=!side&&rnd()<.45;
      const alpha=(side ? .59 : .84)*amount;
      const onRight=b===0?right:!right;
      const end=Math.min(n,Math.ceil(n*(pos+radius)));
      for(let i=Math.max(0,Math.floor(n*(pos-radius)));i<end;i++){
        const f=clamp(((i+.5)/n-pos)/radius*.5+.5);
        const profile=4*f*(1-f);
        const width=height*(.38+.62*profile)*(.89+.28*edge(f)+.055*detail(f));
        const max=Math.min(n,Math.ceil(width*3*n));
        for(let j=0;j<max;j++){
          const t=(j+.5)/(n*width),a=texture(f,clamp(t/3));
          const p=4*(side ? i*n+(onRight?n-1-j:j) : (n-1-j)*n+i);
          const m=alpha*profile*(1+.15*edge(f)+.05*detail(f));
          const core=clamp(m*(1-ease(t*(.94-.09*a)))*(1+.11*a));
          const veil=m*(1-ease(t/3))*(.17+.04*a);
          const line=long?m*.25*(1-ease(Math.abs(t-1.52-.03*a)/.085)):0;
          const g=core+veil+line;
          d[p]+=g*(246-d[p])-(tint?veil*60:0);
          d[p+1]+=g*(246-d[p+1]);
          d[p+2]+=g*(239-d[p+2])-(tint?g*53:0);
        }
      }
    }
  }

  // Pod boundaries are anchored near thirds, not rigid straight rules.
  // Each drifts laterally with the flow and swells at isolated heights.
  function seams(d,n,amount,rnd){
    const side=rnd()<.5?1:2, count=rnd()<.26?2:1;
    for(let s=0;s<count;s++){
      const x0=(s?3-side:side)/3+(rnd()-.5)*.077;
      const narrow=rnd()<.44, baseWidth=narrow ? .0011+rnd()*.0022 : .004+rnd()*.004;
      const y0=rnd()<.29 ? .94+.06*rnd() : .1+.78*rnd();
      const span=.068+rnd()*.19,tilt=(rnd()-.5)*.040;
      const y1=rnd()<.55 ? .98 : .04+.9*rnd();
      const drift=noise(rnd,6),width=noise(rnd,28),breaks=noise(rnd,19);
      const rough=noise(rnd,170),speckle=noise(rnd,17,300);
      const strength=amount*(s ? .55 : 1)*(narrow ? .93 : .69);
      const skew=.32*drift(.52),tail=.48+.43*width(.82);
      for(let j=0;j<n;j++){
        const y=(j+.5)/n;
        const swell=(1-ease(Math.abs(y-y0)/(span*(y<y0?1-skew:1+skew))))+
                    tail*(1-ease(Math.abs(y-y1)/.105));
        const flow=clamp((.14+swell)*(.90+.43*breaks(y)+.17*drift(y))-.12);
        if(!flow)continue;
        const center=x0+tilt*(y-.5)+.0041*drift(y)+.0009*width(y)+.00026*rough(y);
        const sigma=baseWidth*(.38+.65*flow+.21*width(y)+.078*rough(y));
        const radius=4.4*sigma;
        const split=.67+.36*breaks(y)+.22*width(y);
        const end=Math.min(n,Math.ceil(n*(center+radius)));
        for(let i=Math.max(0,Math.floor(n*(center-radius)));i<end;i++){
          const u=((i+.5)/n-center)/sigma,p=4*(j*n+i);
          const v=speckle(clamp(.5+u/9),y),sq=u*u;
          const body=.58*Math.exp(-.5*sq)+.21*Math.exp(-.125*sq);
          const thread=.26*ease(split)*Math.exp(-3.4*(u-split)*(u-split));
          const alpha=strength*flow*(body+thread)*(1+.22*v+.08*rough(y));
          const l=(2*d[p]+5*d[p+1]+d[p+2])/8;
          // In shadows the streak is milky. On light areas it is mostly cyan.
          const blue=ease((l-76)/142);
          d[p]+=alpha*(202-3*blue-d[p])*.84;
          d[p+1]+=alpha*(248-d[p+1]);
          d[p+2]+=alpha*(255-d[p+2]+12*blue);
        }
      }
    }
  }

  function apply(d,n,o){
    if(!o||o.muted)return d;
    const blank=failure(o);
    if(blank){
      const c=blank==="black"?0:255;
      for(let k=0;k<d.length;k+=4)d[k]=d[k+1]=d[k+2]=c;
      return d;
    }
    const rng=id=>stream(o.seed,id);
    const cast=castForCelsius(o.filmTemp);
    if(cast||o.uneven)develop(d,n,cast/100,o.uneven/100,rng(1));
    if(o.seam)seams(d,n,o.seam/100,rng(2));
    // Most bands widen a little. A few extend nearly three times as far.
    if(o.upper)upper(d,n,o.upper/100,rng(3),1.1+1.9*rng(11)()**3);
    if(o.lower)rim(d,n,o.lower/100,rng(4),false);
    if(o.sides)rim(d,n,o.sides/100,rng(5),true);
    if(o.flames)applyFlames(d,n,o.flames/100,rng(6),o.flameStyle);
    if(o.snowflakes)applySnowflakes(d,n,o.snowflakes/100,rng(10));
    if(o.dust)applyDust(d,n,o.dust/100,rng(7));
    return d;
  }
  return {defaults,temperature,castForCelsius,enabled,randomKeys,randomSettings,apply,failure};
}
