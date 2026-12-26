// Keep the approved source artwork unmodified on disk. Register each displayed
// tile to the first case's silhouette bounds with a tiny placement/scale correction.
// Measurements are in the original 512 x 512 crop coordinates.
const bronchusSheet=new URL('./assets/lung-detail-sheet.png',import.meta.url).href;
const alveoliSheet=new URL('./assets/alveoli-soft-sheet.png',import.meta.url).href;
const load=async src=>{const image=new Image();image.src=src;await image.decode();return image};
const registration={
  airway:[[13,5,483,491],[13,4,484,492],[13,4,485,492]],
  alveoli:[[47,29,421,456],[41,29,425,454],[36,30,427,452]]
};
let promise;
export function prepareDetailModels(){
  if(!promise)promise=(async()=>{
    const [bronchus,alveoli]=await Promise.all([load(bronchusSheet),load(alveoliSheet)]);
    const result={airway:[],alveoli:[]};
    const tile=document.createElement('canvas'),tc=tile.getContext('2d',{willReadFrequently:true});
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    const rows=[{key:'airway',image:bronchus,top:0},{key:'alveoli',image:alveoli,top:234}];
    for(const {key,image,top} of rows){
      const w=image.naturalWidth/3;
      if(w!==512||top+w>image.naturalHeight)throw Error('확대 모형 이미지 규격 오류');
      canvas.width=canvas.height=tile.width=tile.height=w;
      const [rx,ry,rw,rh]=registration[key][0];
      for(let x=0;x<3;x++){
        tc.clearRect(0,0,w,w);tc.drawImage(image,x*w,top,w,w,0,0,w,w);
        const [sx,sy,sw,sh]=registration[key][x];
        const fx=rw/sw,fy=rh/sh,dx=rx-sx*fx,dy=ry-sy*fy;
        const bg=tc.getImageData(0,0,1,1).data;
        ctx.clearRect(0,0,w,w);ctx.fillStyle='rgb('+[bg[0],bg[1],bg[2]].join(',')+')';ctx.fillRect(0,0,w,w);
        ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
        ctx.drawImage(tile,dx,dy,w*fx,w*fy);
        const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('확대 모형 생성 실패')),'image/png'));
        const url=URL.createObjectURL(blob);await load(url);result[key].push(url);
      }
    }
    return result;
  })().catch(e=>{promise=null;throw e});
  return promise;
}
