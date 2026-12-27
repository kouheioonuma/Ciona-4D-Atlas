/* Sparse, reversible voxel editing. Source intensities never change. */
const AtlasEdit=(()=>{
 const MAX_CHANGES=1000000,MAX_HISTORY=20;
 function create(result,id=0){
  const region=id?result.regions.get(id):null;
  if(id&&!region)throw Error('編集する領域が見つかりません。');
  return{result,id,region,changes:new Map(),delta:0,history:[],stroke:null,skipped:0};
 }
 const original=(d,p)=>d.id!==0&&d.result.labels[p]===d.id;
 const inside=(d,p)=>d.changes.has(p)?d.changes.get(p):original(d,p);
 const size=d=>(d.region?.vox.length||0)+d.delta;
 function set(d,p,wanted,remember=true){
  const labels=d.result.labels;if(p<0||p>=labels.length)return;
  if(wanted&&labels[p]&&labels[p]!==d.id){d.skipped++;return}
  const before=inside(d,p);if(before===wanted)return;
  const initial=original(d,p);
  if(wanted!==initial&&!d.changes.has(p)&&d.changes.size>=MAX_CHANGES)throw Error('未確定の変更が100万voxelに達しました。いったん適用してください。');
  if(remember&&d.stroke&&!d.stroke.has(p))d.stroke.set(p,before);
  if(wanted===initial)d.changes.delete(p);else d.changes.set(p,wanted);
  d.delta+=wanted?1:-1;
 }
 function begin(d){d.stroke=new Map();d.skipped=0}
 function end(d){if(d.stroke?.size){d.history.push(d.stroke);if(d.history.length>MAX_HISTORY)d.history.shift()}d.stroke=null}
 function undo(d){const h=d.history.pop();if(!h)return;for(const [p,v] of h)set(d,p,v,false)}
 function stamp(d,x,y,z,r,rz,W,H,D,add){
  const cx=Math.floor(x),cy=Math.floor(y),wh=W*H;
  if(cx<0||cy<0||cx>=W||cy>=H)return;
  for(let zz=Math.max(0,z-rz);zz<=Math.min(D-1,z+rz);zz++){
   // Z=0 is a disk on this slice. Otherwise a voxel-space ellipsoid.
   const k=rz?((zz-z)/(rz+.5))**2:0,rr=r*r*(1-k);if(rr<0)continue;
   const rr1=Math.sqrt(rr);
   for(let yy=Math.max(0,Math.ceil(cy-rr1));yy<=Math.min(H-1,Math.floor(cy+rr1));yy++)
    for(let xx=Math.max(0,Math.ceil(cx-rr1));xx<=Math.min(W-1,Math.floor(cx+rr1));xx++)
     if((xx-cx)**2+(yy-cy)**2<=rr+1e-6)set(d,zz*wh+yy*W+xx,add)
  }
 }
 function line(d,a,b,z,r,rz,W,H,D,add){
  const steps=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/Math.max(.6,r*.4)));
  for(let i=0;i<=steps;i++)stamp(d,a[0]+(b[0]-a[0])*i/steps,a[1]+(b[1]-a[1])*i/steps,z,r,rz,W,H,D,add)
 }
 function voxels(d){
  const n=size(d);if(n<=0)return new Uint32Array();
  const a=new Uint32Array(n);let k=0;
  if(d.region)for(const p of d.region.vox)if(inside(d,p))a[k++]=p;
  for(const [p,v] of d.changes)if(v&&!original(d,p))a[k++]=p;
  if(k!==n)throw Error('編集マスクの整合性エラー');return a;
 }
 return{create,inside,size,begin,end,undo,stamp,line,voxels};
})();
if(typeof module!=='undefined')module.exports=AtlasEdit;
