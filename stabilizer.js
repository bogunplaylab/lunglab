// Adaptive display-only pose stabilization. MindAR recognition and raw tracking are untouched.
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const copy=q=>q.map(p=>[...p]);
export class QuadStabilizer{
  constructor(){this.reset()}
  reset(){this.value=null;this.now=0;this.key=null;this.mode=null}
  update(raw,now,key,mode='normal'){
    if(!Array.isArray(raw)||raw.length!==4||raw.some(p=>!p||!p.every(Number.isFinite))){this.reset();return null}
    if(!this.value||this.key!==key||this.mode!==mode||now-this.now>300||mode==='off'){
      this.value=copy(raw);this.now=now;this.key=key;this.mode=mode;return this.value;
    }
    const dt=clamp(now-this.now,1,50);this.now=now;
    const size=Math.max(30,(distance(raw[0],raw[1])+distance(raw[3],raw[2])+distance(raw[0],raw[3])+distance(raw[1],raw[2]))/4);
    const strong=mode==='strong';
    const quiet=clamp(size*(strong ? .022 : .014),strong?2.4:1.5,strong?7:4.5);
    const delta=Math.max(...raw.map((p,i)=>distance(p,this.value[i])));
    if(delta<=quiet)return this.value;
    // Slow/small corrections get filtered heavily; real movement bypasses the dead zone quickly.
    // A shared interpolation factor prevents individual corners from responding at different rates.
    const onset=size*(strong ? .045 : .035);
    const fast=size*(strong ? .15 : .13);
    const motion=clamp((delta-onset)/Math.max(1,fast-onset),0,1);
    const ease=motion*motion*(3-2*motion);
    const tau=(strong?315:200)*(1-ease)+(strong?48:33)*ease;
    const soft=Math.max(.12,1-quiet/delta);
    const alpha=(1-Math.exp(-dt/tau))*(soft+(1-soft)*ease);
    this.value=this.value.map((p,i)=>[p[0]+(raw[i][0]-p[0])*alpha,p[1]+(raw[i][1]-p[1])*alpha]);
    return this.value;
  }
}
export function quadHomography(corners){
  if(!corners||corners.some(p=>!p||!p.every(Number.isFinite)))return null;
  const [[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=corners;
  const dx1=x1-x2,dx2=x3-x2,dx3=x0-x1+x2-x3,dy1=y1-y2,dy2=y3-y2,dy3=y0-y1+y2-y3;
  const denom=dx1*dy2-dx2*dy1;
  if(Math.abs(denom)<1e-6)return null;
  const g=(dx3*dy2-dx2*dy3)/denom,h=(dx1*dy3-dx3*dy1)/denom;
  const a=x1-x0+g*x1,b=x3-x0+h*x3,d=y1-y0+g*y1,e=y3-y0+h*y3;
  const coeff=[a,b,d,e,g,h,x0,y0];if(!coeff.every(Number.isFinite))return null;
  return {
    point(u,v){const w=g*u+h*v+1;if(w<=0||!Number.isFinite(w))return null;return [(a*u+b*v+x0)/w,(d*u+e*v+y0)/w]},
    matrix(width,height){return [a/width,d/width,0,g/width,b/height,e/height,0,h/height,0,0,1,0,x0,y0,0,1]}
  };
}
