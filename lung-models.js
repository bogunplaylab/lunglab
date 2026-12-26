// Every model is rendered with the exact master alpha mask. The source-atop
// composition keeps the destination (healthy master) alpha unchanged.
const sources=['./assets/healthy-lung.webp','./assets/lung-10.png','./assets/lung-20.png'].map(path=>new URL(path,import.meta.url).href);
const load=async src=>{const img=new Image();img.src=src;await img.decode();return img};
let promise;
export function prepareLungModels(){
  if(!promise)promise=(async()=>{
    const images=await Promise.all(sources.map(load));
    const [base,...edits]=images;
    if(base.naturalWidth!==1312||base.naturalHeight!==1199||edits.some(i=>i.naturalWidth!==base.naturalWidth||i.naturalHeight!==base.naturalHeight))throw Error('폐 모형 규격이 일치하지 않습니다');
    const canvas=document.createElement('canvas');canvas.width=base.naturalWidth;canvas.height=base.naturalHeight;
    const c=canvas.getContext('2d');const urls=[sources[0]];
    for(const edit of edits){
      c.clearRect(0,0,canvas.width,canvas.height);
      c.globalCompositeOperation='source-over';c.drawImage(base,0,0);
      c.globalCompositeOperation='source-atop';c.drawImage(edit,0,0);c.globalCompositeOperation='source-over';
      const blob=await new Promise((res,rej)=>canvas.toBlob(b=>b?res(b):rej(Error('모형 준비 실패')),'image/png'));
      const url=URL.createObjectURL(blob);await load(url);urls.push(url)
    }
    return urls;
  })();
  return promise;
}
