import {Controller} from './vendor/mindar-image.prod.js';
import {QuadStabilizer,quadHomography} from './stabilizer.js';
import {prepareLungModels} from './lung-models.js';
import {prepareDetailModels} from './detail-models.js';
const $=id=>document.getElementById(id);
const video=$('camera'), canvas=$('overlay'), stage=$('stage'), ctx=canvas.getContext('2d');
const cameraBtn=$('cameraBtn'), scanBtn=$('scanBtn'), guide=$('guide'), message=$('message'), lungOverlay=$('lungOverlay');
const targetUrl=new URL('./assets/patients.mind?v=12',import.meta.url);
const patients=[
  {letter:'A',caseName:'비흡연',left:.18,right:.82,top:.300},
  {letter:'B',caseName:'10년 흡연',left:.22,right:.78,top:.312},
  {letter:'C',caseName:'20년 흡연',left:.20,right:.80,top:.273}
];
let targetDimensions=[],currentTarget=-1,frameCandidates=new Map(),patientCounts=[0,0,0];
// Calibration for A: same master lung aspect ratio, extending from neck/trachea to lower chest.
const lungWidth=320,lungHeight=320*1199/1312;
const lungRectFor=index=>{
  const {left,right,top}=patients[index];
  return {left,right,top,bottom:top+(right-left)*(targetDimensions[index][0]/targetDimensions[index][1])*(1199/1312)};
};
let modelUrls=null;const completed=new Set();
const analysisBtn=$('analysisBtn');
function updateCompleted(){
  $('scanCount').textContent=completed.size+'/3';
  analysisBtn.disabled=completed.size!==3;
  for(let i=0;i<3;i++){
    const letter=patients[i].letter;
    show($('done'+letter),completed.has(i));$('badge'+letter).classList.toggle('completed',completed.has(i))
  }
}
function setModel(index){
  if(!modelUrls)return;
  hideLung();lungOverlay.src=modelUrls[index];
  lungOverlay.alt='인물 '+patients[index].letter+'의 가상 검사 폐 모형';
}

const hideLung=()=>show(lungOverlay,false);
const stabilizer=new QuadStabilizer();
let lastLungTransform='',lastLungClip='';
function showLungQuad(mapping,reveal,scanY=null){
  if(!mapping||!lungOverlay.complete||!lungOverlay.naturalWidth){hideLung();return false}
  const matrix=mapping.matrix(lungWidth,lungHeight);
  if(!matrix.every(Number.isFinite)){hideLung();return false}
  const transform='matrix3d('+matrix.join(',')+')';
  if(transform!==lastLungTransform){lungOverlay.style.transform=transform;lastLungTransform=transform}
  // Clip the local model against the horizontal scan beam IN CAMERA coordinates.
  // A projective transform maps a line to a line; evaluate its signed equation
  // in normalized image space and clip the unit square to that half-plane.
  let clip='inset(0)',visible=reveal>0;
  if(scanY!==null&&reveal<1){
    const m=mapping.matrix(1,1);
    const f=([u,v])=>m[1]*u+m[5]*v+m[13]-scanY*(m[3]*u+m[7]*v+m[15]);
    const square=[[0,0],[1,0],[1,1],[0,1]],poly=[];
    for(let i=0;i<4;i++){
      const a=square[i],b=square[(i+1)%4],fa=f(a),fb=f(b);
      if(fa<=0)poly.push(a);
      if((fa<=0)!==(fb<=0)){
        const q=fa/(fa-fb);
        poly.push([a[0]+(b[0]-a[0])*q,a[1]+(b[1]-a[1])*q]);
      }
    }
    visible=poly.length>=3;
    clip=visible?'polygon('+poly.map(([u,v])=>(u*100).toFixed(3)+'% '+(v*100).toFixed(3)+'%').join(',')+')':'inset(0 0 100% 0)';
  }
  if(clip!==lastLungClip){lungOverlay.style.clipPath=clip;lungOverlay.style.webkitClipPath=clip;lastLungClip=clip}
  show(lungOverlay,visible);
  return true;
}
let controller=null,stream=null,projection=null,world=null,dimensions=null,session=0;
let active=false,busy=false,found=false,foundCount=0,lostCount=0;
let searchSince=0,lastMatrixAt=0,lastProcess=0,processFrames=0,processSince=0;
let scanStart=0,scanState='idle',frameId=0;
const show=(el,v)=>el.hidden=!v;
function status(mode,text){
  $('status').dataset.mode=mode;$('statusText').textContent=text;
  const cameraMode=mode==='idle'||mode==='error'?'idle':mode==='busy'?'busy':'active';
  $('arApp').dataset.camera=cameraMode;
  show($('stageLabel'),cameraMode==='active');
}
function textMessage(t){message.textContent=t;show(message,!!t)}
function resetScan(){hideLung();scanState='idle';scanStart=0;scanBtn.dataset.running='false';$('scanProgress').dataset.complete='false';scanBtn.textContent='검사 시작';show($('scanProgress'),false);scanBtn.disabled=!found}
function updateCounts(){
  $('foundCount').textContent=foundCount;$('lostCount').textContent=lostCount;
  for(let i=0;i<3;i++){$('count'+patients[i].letter).textContent=patientCounts[i];$('badge'+patients[i].letter).classList.toggle('current',currentTarget===i&&found)}
}
function onFound(index,matrix){
  world=matrix;dimensions=targetDimensions[index];lastMatrixAt=performance.now();
  if(found&&currentTarget===index)return;
  if(found&&currentTarget!==index){lostCount++;searchSince=performance.now()}
  stabilizer.reset();currentTarget=index;found=true;foundCount++;patientCounts[index]++;updateCounts();setModel(index);
  const p=patients[index];$('elapsed').textContent=((performance.now()-searchSince)/1000).toFixed(1)+'초';
  status('found','인물 '+p.letter+' 인식 성공');
  $('stageLabel').textContent='인물 '+p.letter+' · 가상 사례';
  show(guide,false);
  if(completed.has(index)){
    // A completed patient's model is restored after reacquisition, without a new scan.
    scanState='done';scanStart=0;scanBtn.dataset.running='false';$('scanProgress').dataset.complete='true';scanBtn.textContent='다시 검사';scanBtn.disabled=false;
    $('scanText').textContent='인물 '+p.letter+' 검사 완료'+(completed.size===3?' · 폐 모형 비교 가능':'');
    $('progress').value=100;show($('scanProgress'),true);
  }else resetScan();
}
function onLost(){
  world=null;stabilizer.reset();if(!found)return;
  found=false;currentTarget=-1;dimensions=null;lostCount++;updateCounts();searchSince=performance.now();
  status('lost','인물 다시 탐색 중');$('stageLabel').textContent='인물 A·B·C 탐색';
  guide.textContent='다른 인물 또는 같은 인물의 사진을 비춰 주세요.';show(guide,true);resetScan()
}
function releaseCamera(){
  if(stream)stream.getTracks().forEach(track=>track.stop());
  stream=null;video.srcObject=null;show(video,false);
}
function cleanup(){hideLung();stabilizer.reset();const c=controller;controller=null;if(c){try{c.stopProcessVideo();c.dispose()}catch(e){console.warn(e)}setTimeout(()=>{try{c.worker?.terminate()}catch{}},500)}releaseCamera();cancelAnimationFrame(frameId);world=null;projection=null;dimensions=null;targetDimensions=[];frameCandidates.clear();ctx.clearRect(0,0,canvas.width,canvas.height)}
function stopCamera(mode='idle',msg=''){
  ++session;active=false;busy=false;found=false;currentTarget=-1;cleanup();resetScan();updateCounts();$('stageLabel').textContent='인물 A·B·C 탐색';show(guide,false);show($('intro'),true);cameraBtn.disabled=false;cameraBtn.textContent='카메라 시작';$('fps').textContent='—';status(mode,mode==='error'?'카메라 오류':'대기 중');textMessage(msg)
}
function friendlyError(e){
  if(!window.isSecureContext)return 'HTTPS 주소에서 실행해 주세요. ZIP 파일을 직접 열면 카메라가 작동하지 않습니다.';
  if(e?.name==='NotAllowedError'||e?.name==='SecurityError')return '카메라 권한을 허용한 뒤 다시 시도해 주세요.';
  if(e?.name==='NotFoundError'||e?.name==='OverconstrainedError')return '사용할 수 있는 카메라를 찾지 못했습니다.';
  if(e?.name==='NotReadableError')return '카메라를 다른 앱에서 사용 중인지 확인해 주세요.';
  return 'AR 초기화에 실패했습니다. 파일 전체를 배포했는지 확인하고 Safari에서 다시 열어 주세요. ('+(e?.message||'알 수 없는 오류')+')';
}
async function startCamera(){
  if(active||busy)return;
  const id=++session;
  busy=true;found=false;currentTarget=-1;frameCandidates.clear();patientCounts=[0,0,0];foundCount=0;lostCount=0;updateCounts();$('elapsed').textContent='—';$('fps').textContent='—';resetScan();textMessage('');
  cameraBtn.textContent='준비 중…';cameraBtn.disabled=true;status('busy','카메라 준비 중');show($('intro'),false);
  try{
    if(!window.isSecureContext||!navigator.mediaDevices?.getUserMedia)throw new Error('카메라 접근 불가');
    const newStream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:960},height:{ideal:720}}});
    if(id!==session){newStream.getTracks().forEach(t=>t.stop());return}
    stream=newStream;video.srcObject=stream;show(video,true);await video.play();
    if(id!==session)return;
    if(!video.videoWidth||!video.videoHeight)throw Error('카메라 프레임이 없습니다');
    video.width=video.videoWidth;video.height=video.videoHeight;
    status('busy','인식 엔진 준비 중');textMessage('이미지 인식 정보와 폐 모형을 불러오는 중입니다.');
    modelUrls=await prepareLungModels();if(id!==session)return;
    const res=await fetch(targetUrl);if(!res.ok)throw Error('patients.mind 파일이 없습니다');
    const buffer=await res.arrayBuffer();if(id!==session)return;
    controller=new Controller({inputWidth:video.videoWidth,inputHeight:video.videoHeight,maxTrack:1,warmupTolerance:3,missTolerance:3,onUpdate:data=>{
      if(id!==session||!active)return;
      if(data.type==='updateMatrix'&&patients[data.targetIndex]){
        if(data.worldMatrix && data.worldMatrix.every(Number.isFinite))frameCandidates.set(data.targetIndex,data.worldMatrix);
        else frameCandidates.delete(data.targetIndex);
      }
      if(data.type==='processDone'){
        lastProcess=performance.now();processFrames++;
        // MindAR's miss tolerance may briefly emit the previous target along with a newly acquired one.
        // Pick the actively tracked index, not a stale matrix. Fall back to the previously visible target
        // during the short loss-tolerance interval so a single missed frame does not flicker.
        const live=[...frameCandidates.keys()].filter(i=>controller.trackingStates[i]?.isTracking);
        const next=live.includes(currentTarget)?currentTarget:(live[0]??(frameCandidates.has(currentTarget)?currentTarget:[...frameCandidates.keys()][0]));
        if(next!==undefined)onFound(next,frameCandidates.get(next));else onLost();
        frameCandidates.clear();
        const elapsed=lastProcess-processSince;
        if(elapsed>=1100){$('fps').textContent=(processFrames*1000/elapsed).toFixed(1)+' fps';processFrames=0;processSince=lastProcess}
      }
    }});
    const info=controller.addImageTargetsFromBuffer(buffer);
    if(info.dimensions.length!==3)throw Error('인물 3명의 인식 데이터가 잘못되었습니다');
    targetDimensions=info.dimensions;projection=controller.getProjectionMatrix();controller.dummyRun(video);
    if(id!==session)return;
    active=true;busy=false;searchSince=performance.now();lastProcess=searchSince;processSince=searchSince;processFrames=0;cameraBtn.disabled=false;cameraBtn.textContent='카메라 종료';status('search','인물 탐색 중');$('stageLabel').textContent='인물 A·B·C 탐색';textMessage('');guide.textContent='인물 A·B·C 중 한 명의 사진 전체를 화면에 담아 주세요.';show(guide,true);
    controller.processVideo(video);render();
    stream.getVideoTracks().forEach(t=>t.addEventListener('ended',()=>{if(id===session)stopCamera('error','카메라 연결이 종료되었습니다. 다시 시작해 주세요.')},{once:true}));
  }catch(e){console.error(e);if(id===session)stopCamera('error',friendlyError(e))}
}
cameraBtn.addEventListener('click',()=>active?stopCamera():startCamera());
scanBtn.addEventListener('click',()=>{
  if(!found||scanState==='running')return;
  scanState='running';scanStart=performance.now();scanBtn.dataset.running='true';$('scanProgress').dataset.complete='false';scanBtn.textContent='검사 중…';scanBtn.disabled=true;$('scanText').textContent='폐 모형 스캔 중…';$('progress').value=0;show($('scanProgress'),true)
});
const transform=(m,v)=>[m[0]*v[0]+m[4]*v[1]+m[8]*v[2]+m[12]*v[3],m[1]*v[0]+m[5]*v[1]+m[9]*v[2]+m[13]*v[3],m[2]*v[0]+m[6]*v[1]+m[10]*v[2]+m[14]*v[3],m[3]*v[0]+m[7]*v[1]+m[11]*v[2]+m[15]*v[3]];
function project(x,y,fit){
  const v=transform(projection,transform(world,[x*dimensions[0],(1-y)*dimensions[1],0,1]));
  if(v[3]<=0||!v.every(Number.isFinite))return null;
  return [fit.x+(v[0]/v[3]+1)*fit.w/2,fit.y+(1-v[1]/v[3])*fit.h/2];
}
function path(points,close=false){if(points.some(p=>!p))return false;ctx.beginPath();ctx.moveTo(...points[0]);points.slice(1).forEach(p=>ctx.lineTo(...p));if(close)ctx.closePath();return true}
function render(){
  if(!active)return;
  frameId=requestAnimationFrame(render);const now=performance.now();
  const w=stage.clientWidth,h=stage.clientHeight,dpr=Math.min(devicePixelRatio||1,2);
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)}
  ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
  if(video.videoWidth!==controller.inputWidth||video.videoHeight!==controller.inputHeight){stopCamera('error','카메라 방향이 바뀌었습니다. 가로 화면에서 다시 시작해 주세요.');return}
  if(now-lastProcess>15000){stopCamera('error','인식 엔진 응답이 지연되었습니다. 페이지를 새로고침한 뒤 다시 시작해 주세요.');return}
  if(found&&now-lastMatrixAt>1500)onLost();
  const scale=Math.min(w/video.videoWidth,h/video.videoHeight), vw=scale*video.videoWidth,vh=scale*video.videoHeight;
  const fit={x:(w-vw)/2,y:(h-vh)/2,w:vw,h:vh};
  // Position video in its exact fitted rectangle, exposing the graphical
  // scanner tick marks and frame outside the live camera rather than black bars.
  const fitKey=[fit.x,fit.y,fit.w,fit.h].join('|');
  if(video.dataset.fit!==fitKey){
    video.dataset.fit=fitKey;
    Object.assign(video.style,{left:fit.x+'px',top:fit.y+'px',width:fit.w+'px',height:fit.h+'px',right:'auto',bottom:'auto'});
  }
  if(!found||!world||!projection||!dimensions){hideLung();return;}
  const p=(x,y)=>project(x,y,fit);
  if($('showBounds').checked&&path([p(0,0),p(1,0),p(1,1),p(0,1)],true)){ctx.strokeStyle='#ffe1a1';ctx.lineWidth=2;ctx.setLineDash([8,6]);ctx.stroke();ctx.setLineDash([])}
  const {left,right,top,bottom}=lungRectFor(currentTarget);
  const rawCorners=[p(left,top),p(right,top),p(right,bottom),p(left,bottom)];
  const corners=stabilizer.update(rawCorners,now,currentTarget+'|'+w+'|'+h,'strong');
  if(!corners||!path(corners,true)){hideLung();return}
  const mapping=quadHomography(corners);
  if(!mapping){hideLung();return}
  // Scan bar, frame, crosshair and image use the same stabilized projective plane.
  const onPlane=(x,y)=>mapping.point((x-left)/(right-left),(y-top)/(bottom-top));
  const t=scanState==='running'?Math.min(1,(now-scanStart)/1800):scanState==='done'?1:0;
  if(scanState!=='idle'){
    showLungQuad(mapping,t,scanState==='running'?fit.y+fit.h*t:null);
    // During scanning outline the active field lightly. Once done only the lung remains.
    if(scanState==='running'){
      ctx.strokeStyle='rgba(64,255,208,.8)';ctx.lineWidth=1.5;ctx.setLineDash([6,5]);ctx.stroke();ctx.setLineDash([]);
    }
  }else{
    hideLung();
    ctx.fillStyle='rgba(42,248,183,0.13)';
    ctx.strokeStyle='#40ffd0';ctx.lineWidth=2;ctx.fill();ctx.stroke();
    const cx=(left+right)/2,cy=(top+bottom)/2;
    ctx.strokeStyle='rgba(203,255,237,.85)';ctx.lineWidth=1.5;
    if(path([onPlane(cx-.055,cy),onPlane(cx+.055,cy)]))ctx.stroke();
    if(path([onPlane(cx,cy-.04),onPlane(cx,cy+.04)]))ctx.stroke();
  }
  if(scanState==='running'){
    const y=fit.y+fit.h*t;
    const glow=ctx.createLinearGradient(0,y-24,0,y+6);
    glow.addColorStop(0,'rgba(64,255,208,0)');glow.addColorStop(.8,'rgba(64,255,208,.25)');glow.addColorStop(1,'rgba(64,255,208,0)');
    ctx.fillStyle=glow;ctx.fillRect(0,y-24,w,30);
    if(path([[0,y],[w,y]])){
      ctx.strokeStyle='#caffed';ctx.lineWidth=3;ctx.shadowBlur=15;ctx.shadowColor='#40ffd0';ctx.stroke();ctx.shadowBlur=0;
    }
    $('progress').value=t*100;
    if(t>=1&&lungOverlay.complete&&lungOverlay.naturalWidth){
      scanState='done';scanBtn.dataset.running='false';$('scanProgress').dataset.complete='true';scanBtn.textContent='다시 검사';scanBtn.disabled=false;
      completed.add(currentTarget);updateCompleted();
      $('scanText').textContent='인물 '+patients[currentTarget].letter+' 검사 완료'+(completed.size===3?' · 폐 모형 비교 가능':'')
    }
  }
}
window.addEventListener('pagehide',()=>{if(active||busy)stopCamera()});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&(active||busy))stopCamera()});

// Two separate camera-free zones. Only the whole-lung zone has a wipe slider.
const analysisApp=$('analysisApp'),arApp=$('arApp'),compareStage=$('compareStage'),compareImage=$('compareImage');
const wholeBody=$('wholeBody'),inspectionBody=$('inspectionBody');
const earlierCompare=$('earlierCompare'),laterCompare=$('laterCompare'),compareRange=$('compareRange'),compareLine=$('compareLine');
const pairs=[{id:'case10',earlier:0,later:1},{id:'case20',earlier:0,later:2},{id:'case10to20',earlier:1,later:2}];
let selectedPair=pairs[0],compareValue=0,dragPointer=null;
let zone='whole',inspectionCase=0,inspectionReady=null,inspectionLoaded=false,zoneRequest=0;
const inspectionButtons=[...document.querySelectorAll('.inspection-case')];
function fitCompare(){
  if(analysisApp.hidden||wholeBody.hidden)return;
  const area=compareStage.getBoundingClientRect();
  const aspect=1312/1199;
  const width=Math.max(0,Math.min(area.width*.93,area.height*.88*aspect));
  compareImage.style.width=width+'px';compareImage.style.height=(width/aspect)+'px';
}
const resizeObserver=new ResizeObserver(fitCompare);resizeObserver.observe(compareStage);
function setCompareValue(v){
  compareValue=Math.min(100,Math.max(0,Number(v)||0));
  compareRange.value=String(compareValue);
  const left='inset(0 '+(100-compareValue)+'% 0 0)',right='inset(0 0 0 '+compareValue+'%)';
  laterCompare.style.clipPath=left;laterCompare.style.webkitClipPath=left;
  earlierCompare.style.clipPath=right;earlierCompare.style.webkitClipPath=right;
  compareLine.style.left=compareValue+'%';
  const earlier=patients[selectedPair.earlier].caseName,later=patients[selectedPair.later].caseName;
  const split=compareValue>0&&compareValue<100;
  show($('caseSingle'),!split);show($('caseLeft'),split);show($('caseRight'),split);
  $('caseSingle').textContent=(compareValue===100?later:earlier)+' 사례';
  $('caseSingle').dataset.later=String(compareValue===100);
  $('caseLeft').textContent='왼쪽 · '+later+' 사례';
  $('caseRight').textContent='오른쪽 · '+earlier+' 사례';
  $('compareCaption').dataset.split=String(split);
  compareRange.style.setProperty('--wipe',compareValue+'%');
  compareRange.setAttribute('aria-valuetext',patients[selectedPair.later].caseName+' 사례 '+Math.round(compareValue)+'% 표시');
}
function selectPair(pair){
  selectedPair=pair;
  const earlier=patients[pair.earlier],later=patients[pair.later];
  earlierCompare.src=modelUrls[pair.earlier];earlierCompare.alt=earlier.caseName+' 가상 사례 폐 전체';
  laterCompare.src=modelUrls[pair.later];laterCompare.alt=later.caseName+' 가상 사례 폐 전체';
  for(const item of pairs)$(item.id).setAttribute('aria-pressed',String(item===pair));
  $('rangeStart').textContent='시작 · '+earlier.caseName;$('rangeEnd').textContent='끝 · '+later.caseName;
  setCompareValue(0);
}
function pointerCompare(e){const r=compareImage.getBoundingClientRect();if(r.width>0)setCompareValue((e.clientX-r.left)/r.width*100)}
compareImage.addEventListener('pointerdown',e=>{if(e.button!==0&&e.pointerType==='mouse')return;dragPointer=e.pointerId;compareImage.setPointerCapture(e.pointerId);pointerCompare(e)});
compareImage.addEventListener('pointermove',e=>{if(e.pointerId===dragPointer)pointerCompare(e)});
for(const name of ['pointerup','pointercancel','lostpointercapture'])compareImage.addEventListener(name,e=>{if(e.pointerId===dragPointer)dragPointer=null});
compareRange.addEventListener('input',e=>setCompareValue(e.target.value));
for(const pair of pairs)$(pair.id).addEventListener('click',()=>selectPair(pair));
$('middleBtn').addEventListener('click',()=>setCompareValue(50));

// Preload and decode all six enlarged models into fixed, equal-size image layers.
// Changing the selected lung only toggles visibility; neither src nor layout changes.
function prepareInspection(){
  if(!inspectionReady)inspectionReady=(async()=>{
    const models=await prepareDetailModels();
    const jobs=[];
    for(const [kind,label] of [['airway','기관지'],['alveoli','폐포']]){
      const layers=models[kind].map((src,index)=>{
        const img=new Image();img.className='inspection-layer';img.dataset.case=String(index);
        img.alt=patients[index].caseName+' 가상 사례 '+label;img.draggable=false;img.src=src;
        img.setAttribute('aria-hidden','true');jobs.push(img.decode());return img;
      });
      $(kind+'Stack').replaceChildren(...layers);
    }
    await Promise.all(jobs);
    inspectionLoaded=true;selectInspection(inspectionCase);
    inspectionButtons.forEach(b=>b.disabled=false);
  })().catch(e=>{inspectionReady=null;inspectionLoaded=false;throw e});
  return inspectionReady;
}
function selectInspection(index){
  if(!Number.isInteger(index)||index<0||index>2)return;
  inspectionCase=index;
  inspectionButtons.forEach((button,i)=>button.setAttribute('aria-pressed',String(i===index)));
  for(const layer of inspectionBody.querySelectorAll('.inspection-layer')){
    const on=Number(layer.dataset.case)===index;
    layer.classList.toggle('visible',on);layer.setAttribute('aria-hidden',String(!on));
  }
}
for(const button of inspectionButtons)button.addEventListener('click',()=>{if(inspectionLoaded)selectInspection(Number(button.dataset.case))});
async function switchZone(next){
  const request=++zoneRequest;zone=next;dragPointer=null;
  analysisApp.dataset.zone=next;show($('wholeArt'),next==='whole');show($('inspectionArt'),next==='inspection');
  $('zoneWhole').setAttribute('aria-pressed',String(next==='whole'));
  $('zoneInspection').setAttribute('aria-pressed',String(next==='inspection'));
  show(wholeBody,next==='whole');show(inspectionBody,next==='inspection');
  if(next==='whole'){requestAnimationFrame(fitCompare);return}
  if(!inspectionLoaded){
    $('inspectionStatus').textContent='정밀검사 모형 준비 중…';show($('inspectionStatus'),true);
    inspectionButtons.forEach(b=>b.disabled=true);
  }
  try{await prepareInspection()}
  catch(e){if(request===zoneRequest&&!analysisApp.hidden){$('inspectionStatus').textContent='모형을 불러오지 못했습니다. 정밀검사를 다시 선택해 주세요.';show($('inspectionStatus'),true)}return}
  if(request!==zoneRequest||analysisApp.hidden)return;
  show($('inspectionStatus'),false);selectInspection(inspectionCase);
}
$('zoneWhole').addEventListener('click',()=>switchZone('whole'));
$('zoneInspection').addEventListener('click',()=>switchZone('inspection'));
$('nextInspection').addEventListener('click',()=>switchZone('inspection'));
analysisBtn.addEventListener('click',()=>{
  if(completed.size!==3||!modelUrls)return;
  if(active||busy)stopCamera();
  selectPair(pairs[0]);selectInspection(0);
  for(let i=0;i<3;i++)$('inspectThumb'+i).src=modelUrls[i];
  show(arApp,false);show(analysisApp,true);switchZone('whole');
  // Load and decode in the background while students inspect the full lung.
  prepareInspection().catch(()=>{});
});
function returnAR(){
  ++zoneRequest;show(analysisApp,false);show(arApp,true);status('idle','대기 중');updateCompleted();startCamera();
}
$('backAR').addEventListener('click',returnAR);
$('backARInspection').addEventListener('click',returnAR);
updateCompleted();

$('launchBtn').addEventListener('click',()=>{show($('landingApp'),false);show(arApp,true);startCamera()});
