"use strict";
// One step moves three teeth. The fixed marks and the rotating edge share
// the same centre, including when the wheel is between steps.
function sx70Wheel() {
  const rotor=$("dialRotor");
  const pitch=Math.PI/42;
  const point=(r,angle)=>[r*Math.sin(angle),-r*Math.cos(angle)].map(v=>v.toFixed(3)).join(" ");
  const edge=["M0 0V-140"];
  for(let k=0;k<42;k++){
    edge.push("L"+point(144,(k+.5)*pitch),"L"+point(140,(k+1)*pitch));
  }
  $("dialHalf").setAttribute("d",edge.join("")+"Z");
  const marks=[];
  for(const sign of [-1,1]){
    for(let k=1;k<=3;k++){
      const angle=sign*k*3*pitch;
      marks.push("M"+point(151,angle)+"L"+point(k===2?188:165,angle));
    }
  }
  $("dialMarks").setAttribute("d",marks.join(""));
  return value=>{rotor.style.transform="rotate("+(12*180/42*value/100)+"deg)"};
}
