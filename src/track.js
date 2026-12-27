/* Timeline arithmetic and lineage validation. No inferred identities or division times. */
const AtlasTrack=(()=>{
 const key=o=>o.track?'N'+o.track:'T'+o.frame+'_C'+(o.channel+1)+'_R'+o.id;
 const pos=o=>o.center;
 const distance=(a,b)=>Math.hypot(...pos(a).map((x,i)=>x-pos(b)[i]));
 const validId=x=>Number.isSafeInteger(x)&&x>0&&x<=999999999;
 const mix=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t);
 const hex=c=>'#'+c.map(v=>Math.round(Math.max(0,Math.min(1,v))*255).toString(16).padStart(2,'0')).join('');
 const rgb=s=>{if(!/^#[0-9a-f]{6}$/i.test(s))throw Error('色の形式が不正です。');return[1,3,5].map(i=>parseInt(s.slice(i,i+2),16)/255)};
 function collect(frames){
  const a=[];for(let t=0;t<frames.length;t++){const f=frames[t];if(!f?.dataset)continue;for(const c of f.channels||[])if(c.result)for(const r of c.result.regions.values()){
   const m=r.metrics;a.push({frame:t,channel:c.index,id:r.id,track:r.track||0,parent:r.parent||0,center:[m.um[0],-m.um[1],m.um[2]],voxel:m.center.slice(),radius:Math.cbrt(3*m.volume/(4*Math.PI)),volume:m.volume,n:m.n,calibrated:f.calibrated,name:r.name||'',phase:r.phase||'unknown',phaseSource:r.phaseSource||'',color:r.color,maskEdited:!!r.maskEdited,region:r});
  }}return a;
 }
 function validate(obs){
  const errors=[],byT=new Map(),byId=new Map(),daughters=new Map();
  for(const o of obs){if(!o.track){if(o.parent)errors.push('T'+o.frame+': 番号のない娘核');continue;}
   if(!validId(o.track)){errors.push('不正な核番号: '+o.track);continue}
   const k=o.frame+':'+o.track;if(byT.has(k))errors.push('T'+o.frame+' N'+o.track+' が重複');byT.set(k,o);
   if(!byId.has(o.track))byId.set(o.track,[]);byId.get(o.track).push(o);
  }
  for(const [id,arr] of byId){arr.sort((a,b)=>a.frame-b.frame);if(arr.some(o=>o.channel!==arr[0].channel))errors.push('N'+id+' のチャンネルが不一致');
   for(const o of arr)if(o.parent){
    const prev=byT.get((o.frame-1)+':'+o.parent);
    if(o!==arr[0]||!prev||prev.channel!==o.channel||o.parent===id)errors.push('T'+o.frame+' N'+id+' の親 N'+o.parent+' を前時点の初回分裂として確認できません');
    const par=byId.get(o.parent)||[];if(par.some(x=>x.frame>=o.frame))errors.push('N'+o.parent+' が分裂後にも存在します');
    const k=o.frame+':'+o.parent;const children=daughters.get(k)||[];children.push(o);daughters.set(k,children);
   }
  }
  for(const [k,arr] of daughters)if(arr.length>2)errors.push('親 '+k+' に3個以上の娘核が登録されています');
  return {errors:[...new Set(errors)],incomplete:[...daughters].filter(([,a])=>a.length===1).map(([k])=>k),byT,byId,daughters};
 }
 function nextId(obs){let n=0;for(const o of obs)n=Math.max(n,o.track||0);if(n>=999999999)throw Error('核番号の上限です');return n+1}
 function checkAssign(obs,old,track,parent=0){
  if(!validId(track))throw Error('核番号は1〜999999999の整数です。');
  const next=obs.filter(o=>!(o.frame===old.frame&&o.channel===old.channel&&o.id===old.id));next.push({...old,track,parent});
  const result=validate(next);
  // Permit correction of already invalid links, but never add a new inconsistency.
  const before=new Set(validate(obs).errors),introduced=result.errors.filter(x=>!before.has(x));
  if(introduced.length)throw Error(introduced[0]);return result;
 }
 function label(o){return o.track?'N'+o.track:'R'+o.id}
 function sample(a,b,u){
  if(!b||u<=0)return a.map(o=>({...o,key:key(o)}));if(u>=1)return b.map(o=>({...o,key:key(o)}));
  const next=new Map(b.filter(o=>o.track).map(o=>[o.track,o])),parents=new Map(),used=new Set(),out=[];
  for(const o of b)if(o.parent){const arr=parents.get(o.parent)||[];arr.push(o);parents.set(o.parent,arr)}
  for(const p of a){
   const q=p.track&&next.get(p.track);
   if(q&&q.channel===p.channel){used.add(q);out.push({...p,center:mix(p.center,q.center,u),radius:p.radius+(q.radius-p.radius)*u,color:mix(p.color,q.color,u),key:key(p)});continue}
   const kids=p.track&&parents.get(p.track);
   // Schematic separation into daughters throughout the observed interval.
   // Never infer an exact division time or fade the parent to zero.
   if(kids&&kids.length===2&&kids.every(o=>o.channel===p.channel)){
    const total=kids.reduce((s,k)=>s+k.radius**3,0)||1;
    for(const k of kids){const r0=p.radius*Math.cbrt(k.radius**3/total);out.push({...k,center:mix(p.center,k.center,u),radius:r0+(k.radius-r0)*u,key:key(k)})}
    continue;
   }
   // Unlinked regions are held at the observed frame; no inferred movement.
   out.push({...p,key:key(p)});
  }
  return out;
 }
 function sphere(center,radius){const v=[],f=[],rows=12,cols=16,r=Math.max(.000001,radius);v.push(center[0],center[1],center[2]+r);
  for(let y=1;y<rows;y++){let th=Math.PI*y/rows;for(let x=0;x<cols;x++){let ph=2*Math.PI*x/cols;v.push(center[0]+r*Math.sin(th)*Math.cos(ph),center[1]+r*Math.sin(th)*Math.sin(ph),center[2]+r*Math.cos(th))}}
  const bot=v.length/3;v.push(center[0],center[1],center[2]-r);
  for(let x=0;x<cols;x++){let n=(x+1)%cols;f.push(0,1+x,1+n);for(let y=0;y<rows-2;y++){let a=1+y*cols+x,b=1+y*cols+n,c=a+cols,d=b+cols;f.push(a,c,b,b,c,d)}f.push(bot,1+(rows-2)*cols+n,1+(rows-2)*cols+x)}
  return{v:Float32Array.from(v),f:Uint32Array.from(f)};
 }
 function serialize(frames,minutes,flip,visible=null){
  const obs=collect(frames).filter(o=>!visible||visible.includes(o.channel)),validation=validate(obs);
  if(validation.errors.length)throw Error(validation.errors.join(' / '));
  const ready=frames.every(f=>f?.dataset&&f.channels.some(c=>c.result));if(!ready)throw Error('すべての時点で解析を完了してください。');
  const reflectZ=flip?Math.max(...frames.map(f=>(f.dataset.depth-1)*f.spacing[2])):0;
  const xyz=p=>[p[0],p[1],flip?reflectZ-p[2]:p[2]];
  const byFrame=frames.map((f,t)=>obs.filter(o=>o.frame===t).map(o=>{
   const mesh=o.region.mesh,vertices=Array.from(mesh.v);if(flip)for(let k=2;k<vertices.length;k+=3)vertices[k]=reflectZ-vertices[k];
   const faces=Array.from(mesh.f);if(flip)for(let k=0;k<faces.length;k+=3)[faces[k+1],faces[k+2]]=[faces[k+2],faces[k+1]];
   const {region,...meta}=o;return{...meta,key:key(o),center:xyz(o.center),vertices,faces};
  }));
  const smooth=[];for(let t=0;t<frames.length;t++){const a=byFrame[t].map(({vertices,faces,...o})=>o),b=byFrame[t+1]?.map(({vertices,faces,...o})=>o);const steps=b?12:1;
   for(let k=0;k<steps;k++){const u=k/12;smooth.push({time:t+u,objects:sample(a,b,u).map(o=>({key:o.key,track:o.track,parent:o.parent,name:o.name,center:o.center,radius:o.radius,color:o.color}))})}
  }
  return{version:'0.4.1',interval_minutes:minutes,coordinate_units:frames.every(f=>f.calibrated)?'micrometer':'provisional (do not quantify)',flip_z:flip,frames:frames.map((f,t)=>({index:t,time_minutes:t*minutes,source:f.dataset.name,shape:[f.dataset.width,f.dataset.height,f.dataset.depth],spacing:f.spacing,calibrated:f.calibrated,observations:byFrame[t]})),smooth,incomplete_divisions:validation.incomplete,interpolation_notice:'Smooth proxy spheres are schematic; division timing is not measured. Only manually linked identities are interpolated.'};
 }
 function csv(frames,minutes,visible=null,cellId=null,sampleType='unknown'){const o=collect(frames).filter(o=>!visible||visible.includes(o.channel)),esc=x=>'"'+String(x??'').replaceAll('"','""')+'"',cols=['time_index','time_min','channel','region_id','nucleus_id','parent_id','cell_name','mitotic_phase','phase_source','defined_cell_id','x_px','y_px','z_index','x_um','y_um','z_um','voxels','volume_um3','color','movement_from_previous_um','mask_manually_edited','sample_type','correspondence_position_difference_um'];const v=validate(o),rows=o.map(r=>{const prev=r.track?v.byT.get((r.frame-1)+':'+(r.parent||r.track)):null,dis=prev&&prev.calibrated&&r.calibrated&&prev.channel===r.channel?distance(prev,r).toFixed(5):'';return[r.frame,r.frame*minutes,r.channel+1,r.id,r.track||'',r.parent||'',r.name,r.phase,r.phaseSource,cellId?cellId(r):'',...r.voxel,...(r.calibrated?[r.center[0],-r.center[1],r.center[2]]:['','','']),r.n,r.calibrated?r.volume:'',hex(r.color),sampleType==='live'?dis:'',r.maskEdited,sampleType,dis].map(esc).join(',')});return '\uFEFF'+[cols.join(','),...rows].join('\r\n')+'\r\n'}
 return{key,label,distance,hex,rgb,validId,collect,validate,nextId,checkAssign,sample,sphere,serialize,csv};
})();
if(typeof module!=='undefined')module.exports=AtlasTrack;
