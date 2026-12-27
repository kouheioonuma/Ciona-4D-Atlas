/* Mitosis annotations and an explicitly schematic phase-dependent proxy.
 * Cell identity is a counting convention, independent of segmented nuclei.
 * No image classifier, chromosome reconstruction, or inference of actual cytokinesis.
 */
const AtlasMitosis=(()=>{
 const Track=typeof module!=='undefined'?require('./track.js'):AtlasTrack;
 const PHASES={unknown:'未設定・判定不能',interphase:'間期',prophase:'前期',metaphase:'中期',anaphase:'後期',telophase:'終期'};
 const RULES={observed:'娘核2個を初めて登録した時点',anaphase:'後期以降を確認した時点',telophase:'終期以降を確認した時点',interphase:'両娘核の次の間期（終期まで1細胞）'};
 const rank={interphase:0,prophase:1,metaphase:2,anaphase:3,telophase:4};
 const normPhase=p=>Object.hasOwn(PHASES,p)?p:'unknown';
 const normSource=s=>['manual','auto'].includes(s)?s:'';
 const sourceLabel=s=>s==='manual'?'手動':s==='auto'?'自動候補':'未設定';
 const phaseLabel=(p,s)=>PHASES[normPhase(p)]+(s==='auto'?'（候補）':'');
 const lerp=(a,b,t)=>a+(b-a)*t,mix=(a,b,t)=>a.map((v,i)=>lerp(v,b[i],t));
 const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
 const unit=v=>{const l=Math.hypot(...v);return l>1e-8?v.map(x=>x/l):null};
 const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
 const code=o=>o.frame+':'+o.channel+':'+o.id;
 const defaults=()=>({enabled:false,rule:'interphase',overrides:{}});
 function settings(s){const v=defaults();if(!s)return v;v.enabled=!!s.enabled;v.rule=Object.hasOwn(RULES,s.rule)?s.rule:v.rule;
  for(const [k,x] of Object.entries(s.overrides||{}))if(/^\d+$/.test(k)&&Number.isInteger(x)&&x>=0&&x<60)v.overrides[k]=x;return v}
 function postRank(o){const p=normPhase(o?.phase);return p==='interphase'?5:rank[p]??null}
 function preRank(o){return rank[normPhase(o?.phase)]??null}
 const wcenter=kids=>{const w=kids.map(k=>Math.max(1e-12,k.radius**3)),s=w.reduce((a,b)=>a+b,0);return[0,1,2].map(j=>kids.reduce((a,k,i)=>a+k.center[j]*w[i],0)/s)};
 function build(obs,input=defaults()){
  const cfg=settings(input),v=Track.validate(obs),events=[],byParent=new Map(),byChild=new Map(),warnings=[],incompleteEvents=[];
  if(v.errors.length)return {cfg,events,byParent,byChild,warnings:v.errors,incompleteEvents,invalid:true,byT:v.byT,byId:v.byId};
  const lastFrame=obs.reduce((m,o)=>Math.max(m,o.frame),-1);
  for(const kids of v.daughters.values()){
   if(kids.length!==2)continue;
   const parent=kids[0].parent,first=kids[0].frame,prev=v.byT.get((first-1)+':'+parent);
   if(!prev||!kids.every(k=>k.frame===first&&k.channel===prev.channel&&k.parent===parent))continue;
   const sorted=kids.slice().sort((a,b)=>a.track-b.track),axis=unit(sorted[1].center.map((x,i)=>x-sorted[0].center[i]));
   let release=null,basis='未確定',conflict=false,autoEvidence=false,previousRank=-1;
   const childIds=sorted.map(x=>x.track);
   // Find first observed time both daughter nuclei meet the counting rule.
   let candidate=null,candidateSource='';
   const lastCommon=Math.min(...childIds.map(id=>Math.max(...v.byId.get(id).map(o=>o.frame))));
   for(let t=first;t<=lastCommon;t++){
    const pair=childIds.map(id=>v.byT.get(t+':'+id));if(pair.some(x=>!x))continue;
    const rr=pair.map(postRank);
    if(rr.every(x=>x!==null)){
     if(rr[0]!==rr[1]){warnings.push('N'+parent+'：T'+t+' の娘核の分裂期が不一致');conflict=true;}
     const r=Math.min(...rr);
     if(r<previousRank){conflict=true;warnings.push('N'+parent+'：娘核の分裂期順序が逆転しています。');}
     previousRank=r;
     const pass=cfg.rule==='anaphase'?r>=3:cfg.rule==='telophase'?r>=4:r===5;
     if(pass&&candidate===null){candidate=t;candidateSource=pair.some(o=>o.phaseSource==='auto')?'自動候補':'手動注釈'}
     if(r===5)break;
    }
   }
   const override=cfg.overrides[parent];
   if(Number.isInteger(override)&&override>=first&&override<=lastFrame){release=override;basis='個別指定'}
   else if(cfg.rule==='observed'){release=first;basis='娘核登録'}
   else if(!conflict&&candidate!==null){release=candidate;basis=candidateSource;autoEvidence=basis==='自動候補'}
   // Validate mother phase order within the latest contiguous division cycle.
   const mothers=(v.byId.get(parent)||[]).filter(o=>o.frame<first);
   let p=-1;
   for(const o of mothers){const r=preRank(o);if(r===null)continue;if(r===0){p=0;continue}if(p>r){conflict=true;warnings.push('N'+parent+'：親核の分裂期順序が逆転しています。')}p=r;}
   if(override!=null&&(override<first||override>lastFrame))warnings.push('N'+parent+'：個別指定時点が範囲外です。');
   const e={parent,first,childIds,axis,release,basis,autoEvidence,conflict,channel:prev.channel,prev,kids:sorted};
   if(release===null)warnings.push('N'+parent+'：2細胞と数える時点が未確定（暫定的に1細胞）');
   events.push(e);byParent.set(parent,e);for(const id of childIds)byChild.set(id,e);
  }
  for(const k of v.incomplete){const d=v.daughters.get(k)?.[0];if(d)incompleteEvents.push({first:d.frame,channel:d.channel});warnings.push('娘核が1個のみ登録：'+k+'（細胞数未確定）');}
  return {cfg,events,byParent,byChild,warnings:[...new Set(warnings)],incompleteEvents,invalid:false,byT:v.byT,byId:v.byId};
 }
 function eventFor(model,o){const p=model.byParent.get(o.track),c=model.byChild.get(o.track);if(p&&c){if(['prophase','metaphase'].includes(o.phase))return p;if(['anaphase','telophase'].includes(o.phase)&&o.frame<p.first-1)return c;return o.frame>=p.first-2?p:c}return p||c}
 // If child division is not yet counted as separate, use the parent's cell ID.
 function cellId(model,o,t=o.frame){
  if(!o.track)return 'R'+(o.channel+1)+'_'+o.frame+'_'+o.id;
  let id=o.track,seen=new Set();
  while(!seen.has(id)){seen.add(id);const e=model.byChild.get(id);if(!e||e.release!==null&&t>=e.release)break;id=e.parent;}
  return 'Cell'+id;
 }
 function counts(model,obs,t,channel=null){
  const a=obs.filter(o=>channel===null||o.channel===channel);
  return {regions:a.length,definedCells:new Set(a.map(o=>cellId(model,o,t))).size,unresolved:model.events.filter(e=>(channel===null||e.channel===channel)&&e.first<=t&&e.release===null).length+(model.incompleteEvents||[]).filter(e=>(channel===null||e.channel===channel)&&e.first<=t).length,provisional:model.events.filter(e=>(channel===null||e.channel===channel)&&e.first<=t&&e.autoEvidence).length};
 }
 // Auto-label only a short, explicit sequence surrounding a manually linked division.
 // These are order-based suggestions, NOT a classification using intensity/morphology.
 function suggest(obs,model){
  const proposed=new Map();
  const set=(o,p)=>{if(o&&o.phaseSource!=='manual')proposed.set(code(o),{o,phase:p,phaseSource:'auto'})};
  for(const e of model.events){
   for(let offset=0;offset<3;offset++)for(const id of e.childIds)set(model.byT.get((e.first+offset)+':'+id),['anaphase','telophase','interphase'][offset]);
  }
  // If a daughter is also a parent in a subsequent division, prioritise its next division.
  for(const e of model.events){
   set(model.byT.get((e.first-3)+':'+e.parent),'interphase');
   set(model.byT.get((e.first-2)+':'+e.parent),'prophase');
   set(model.byT.get((e.first-1)+':'+e.parent),'metaphase');
  }
  return [...proposed.values()];
 }
 const profile=[1,.75,.40,1.30,1.06,1];
 function factor(p){p=clamp(p,0,5);const i=Math.floor(p);return i===5?profile[5]:lerp(profile[i],profile[i+1],p-i)}
 function decorate(o,model,t=o.frame,shapeRank=null,event=null){
  const e=event||eventFor(model,o),isChild=e?.childIds.includes(o.track);
  const p=shapeRank??(isChild?postRank(o):preRank(o)),axis=e&&!e.conflict?e.axis:null;
  return {...o,key:Track.key(o),axis:axis||[1,0,0],axial:axis&&p!==null?factor(p):1,cell_id:cellId(model,o,t),phase:normPhase(o.phase),phaseSource:normSource(o.phaseSource)};
 }
 function rankName(p){return p>=4.5?'interphase':p>=3.5?'telophase':p>=2.5?'anaphase':p>=1.5?'metaphase':p>=.5?'prophase':'interphase'}
 function sample(a,b,u,model,t){
  if(!b||u<=0)return a.map(o=>decorate(o,model,t));
  if(u>=1)return b.map(o=>decorate(o,model,t));
  const out=[],next=new Map(b.filter(o=>o.track).map(o=>[o.track,o]));
  for(const p of a){
   const q=p.track&&next.get(p.track),e=eventFor(model,p);
   if(q&&q.channel===p.channel){
    const child=e?.childIds.includes(p.track),pa=child?postRank(p):preRank(p),pb=child?postRank(q):preRank(q);
    const usable=e?.axis&&!e.conflict&&pa!==null&&pb!==null&&pb>=pa;
    const o={...p,center:mix(p.center,q.center,u),radius:lerp(p.radius,q.radius,u),color:mix(p.color,q.color,u)};
    const d=decorate(o,model,t,usable?lerp(pa,pb,u):null,e);
    if(!usable)d.axial=1;
    if(usable&&pa!==pb){d.phase=rankName(lerp(pa,pb,u));d.phaseSource='interpolated';}
    out.push(d);continue;
   }
   const ev=model.byParent.get(p.track),kids=ev?.first===Math.round(t-u)+1?ev.childIds.map(id=>next.get(id)):null;
   if(kids?.every(k=>k&&k.channel===p.channel)){
    const pa=preRank(p),ps=kids.map(postRank),pb=ps[0];
    const usable=ev.axis&&!ev.conflict&&pa!==null&&pb!==null&&ps[1]===pb&&pb>=3&&pa<=pb;
    if(usable){
     const boundary=pa>=2.5?0:clamp((2.5-pa)/(pb-pa),0,.95),mid=wcenter(kids),rTotal=Math.cbrt(kids.reduce((s,k)=>s+k.radius**3,0));
     const center=mix(p.center,mid,u),r=lerp(p.radius,rTotal,u),progress=lerp(pa,pb,u);
     if(u<=boundary){const d=decorate({...p,center,radius:r},model,t,progress,ev);d.phase=rankName(progress);d.phaseSource='interpolated';out.push(d);}
     else{
      const s=clamp((u-boundary)/(1-boundary),0,1);
      for(const k of kids){const ratio=k.radius/rTotal,pos=center.map((v,i)=>v+s*(k.center[i]-mid[i]));
       const d=decorate({...k,center:pos,radius:Math.max(.000001,r*ratio)},model,t,progress,ev);d.phase=rankName(progress);d.phaseSource='interpolated';out.push(d)}
     }
    }else{
     // No usable phase anchors: retain the v0.2 spherical interpolation.
     const total=kids.reduce((s,k)=>s+k.radius**3,0)||1;
     for(const k of kids){const r0=p.radius*Math.cbrt(k.radius**3/total),d=decorate({...k,center:mix(p.center,k.center,u),radius:lerp(r0,k.radius,u)},model,t);d.axial=1;d.phase='unknown';d.phaseSource='';out.push(d)}
    }
    continue;
   }
   out.push(decorate(p,model,t));
  }
  return out;
 }
 function ellipsoid(o){
  const mesh=Track.sphere([0,0,0],o.radius),axis=unit(o.axis||[1,0,0])||[1,0,0],u=unit(cross(axis,Math.abs(axis[2])<.9?[0,0,1]:[0,1,0]))||[0,1,0],v=cross(axis,u);
  const f=clamp(o.axial||1,.2,5),radial=1/Math.sqrt(f);
  for(let i=0;i<mesh.v.length;i+=3){const [x,y,z]=mesh.v.subarray(i,i+3);for(let j=0;j<3;j++)mesh.v[i+j]=o.center[j]+x*f*axis[j]+y*radial*u[j]+z*radial*v[j]}
  return mesh;
 }
 function exportData(data,input){
  const obs=data.frames.flatMap(f=>f.observations),model=build(obs,input),corrected=[];
  const minimal=f=>f.observations.map(({vertices,faces,...o})=>o);
  for(const f of data.frames){const a=minimal(f),b=data.frames[f.index+1]?minimal(data.frames[f.index+1]):null;
   for(const o of f.observations)o.cell_id=cellId(model,o,f.index);
   f.cell_counts=[...new Set(a.map(o=>o.channel))].map(c=>({channel:c+1,...counts(model,a,f.index,c)}));
   const steps=b?12:1;for(let k=0;k<steps;k++){const t=f.index+k/12;corrected.push({time:t,objects:sample(a,b,k/12,model,t).map(o=>({key:o.key,track:o.track,parent:o.parent,name:o.name,center:o.center,radius:o.radius,color:o.color,axis:o.axis,axial:o.axial,phase:o.phase,phaseSource:o.phaseSource,cell_id:o.cell_id}))})}
  }
  data.version='0.3.1';data.mitosis_settings=model.cfg;data.divisions=model.events.map(({parent,first,childIds,release,basis,conflict,channel})=>({parent,first_daughter_frame:first,daughters:childIds,two_cell_frame:release,basis,conflict,channel:channel+1}));
  data.phase_warnings=model.warnings;data.phase_corrected=corrected;data.interpolation_notice='Measured meshes, basic sphere interpolation, and phase-dependent ellipsoid proxies are separate. The latter are schematic and do not reconstruct chromosome positions or measure division timing. Cell IDs are user-defined counting conventions.';
  return {data,model};
 }
 function countCSV(frames,minutes,model,channels=null){
  const esc=x=>'"'+String(x??'').replaceAll('"','""')+'"',cols=['time_index','time_min','channel','segmented_nuclear_regions','defined_cells','unresolved_divisions','automatic_candidate_divisions'];
  const rows=frames.flatMap((a,i)=>(channels||[...new Set(a.map(o=>o.channel))]).map(c=>{const z=counts(model,a,i,c);return[i,i*minutes,c+1,z.regions,z.definedCells,z.unresolved,z.provisional].map(esc).join(',')}));
  return '\uFEFF'+[cols.join(','),...rows].join('\r\n')+'\r\n';
 }
 return{PHASES,RULES,defaults,settings,phaseLabel,normPhase,normSource,sourceLabel,build,cellId,counts,suggest,sample,ellipsoid,exportData,countCSV,eventFor};
})();
if(typeof module!=='undefined')module.exports=AtlasMitosis;
