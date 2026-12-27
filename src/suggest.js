/* Exploratory correspondence ranking; scores are heuristic, not probabilities. */
const AtlasSuggest=(()=>{
 const clip=x=>Math.max(0,Math.min(1,x)),dist=(a,b)=>Math.hypot(...a.map((v,i)=>v-b[i]));
 const ratioSim=(a,b)=>Math.exp(-Math.abs(Math.log(Math.max(a,1e-9)/Math.max(b,1e-9))));
 function eigvalues(a){
  for(let n=0;n<16;n++){let p=0,q=1;for(const [i,j] of [[0,2],[1,2]])if(Math.abs(a[i][j])>Math.abs(a[p][q]))[p,q]=[i,j];const v=a[p][q];if(Math.abs(v)<1e-10)break;
   const t=.5*Math.atan2(2*v,a[q][q]-a[p][p]),c=Math.cos(t),s=Math.sin(t),pp=a[p][p],qq=a[q][q];
   for(let i=0;i<3;i++)if(i!==p&&i!==q){const x=a[i][p],y=a[i][q];a[i][p]=a[p][i]=c*x-s*y;a[i][q]=a[q][i]=s*x+c*y}
   a[p][p]=c*c*pp-2*c*s*v+s*s*qq;a[q][q]=s*s*pp+2*c*s*v+c*c*qq;a[p][q]=a[q][p]=0;
  }return a.map((row,i)=>Math.sqrt(Math.max(1e-12,row[i]))).sort((a,b)=>b-a);
 }
 function basic(r,context){
  const center=context.physical?r.metrics.um:r.metrics.center,volume=context.physical?r.metrics.volume:r.metrics.n;
  return{r,center,volume,radius:Math.cbrt(3*volume/(4*Math.PI))};
 }
 function features(item,context,items,opts){
  const {r,center}=item,W=context.W,H=context.H,wh=W*H,sp=context.physical?context.spacing:[1,1,1],stride=Math.max(1,Math.ceil(r.vox.length/4096)),cov=Array.from({length:3},()=>[0,0,0]);let samples=0,signal=0,signalN=0;
  // Deterministic evenly spaced samples, centered on the exact voxel centroid.
  for(let j=0;j<r.vox.length;j+=stride){const p=r.vox[j],z=Math.floor(p/wh),y=Math.floor((p%wh)/W),x=p%W,v=[x*sp[0]-center[0],y*sp[1]-center[1],z*sp[2]-center[2]];for(let a=0;a<3;a++)for(let b=a;b<3;b++)cov[a][b]+=v[a]*v[b];if(opts.intensity&&Number.isFinite(context.raw[p])){signal+=clip((context.raw[p]-context.stats.min)/Math.max(context.stats.display-context.stats.min,1e-9));signalN++}samples++}
  for(let a=0;a<3;a++)for(let b=a;b<3;b++)cov[b][a]=cov[a][b]/Math.max(samples,1),cov[a][b]=cov[b][a];
  // Principal-axis ratios are rotationally invariant (sampling is approximate).
  const ev=eigvalues(cov),axis=ev.slice(1).map(x=>x/Math.max(ev[0],1e-9)),neighbor=[];
  for(const x of items)if(x!==item){const d=dist(x.center,center);if(neighbor.length<3||d<neighbor.at(-1)){neighbor.push(d);neighbor.sort((a,b)=>a-b);if(neighbor.length>3)neighbor.pop()}}
  return{...item,axis,signal:opts.intensity&&signalN?signal/signalN:null,neighbor};
 }
 function compare(q,p,opts,division=false){
  const distance=opts.aligned?dist(q.center,p.center):null,volumeRatio=q.volume/Math.max(p.volume,1e-9),volume=ratioSim(volumeRatio,division ? .5 : 1);
  const shape=q.axis.reduce((sum,x,i)=>sum+Math.exp(-2*Math.abs(x-p.axis[i])),0)/2;
  const intensity=opts.intensity&&q.signal!==null&&p.signal!==null?Math.exp(-3*Math.abs(q.signal-p.signal)):null;
  const n=Math.min(q.neighbor.length,p.neighbor.length),neighbor=n?Array.from({length:n},(_,i)=>ratioSim(q.neighbor[i],p.neighbor[i])).reduce((s,x)=>s+x,0)/n:null;
  const position=distance===null?null:Math.exp(-distance/(Math.max(1e-9,(q.radius+p.radius)*1.6)));
  const parts=[[position,.40],[volume,.25],[shape,.18],[intensity,.07],[neighbor,.10]].filter(([x])=>x!==null);
  return{score:parts.reduce((s,[v,w])=>s+v*w,0)/parts.reduce((s,[v,w])=>s+w,0),distance,volumeRatio,shape,intensity,neighbor};
 }
 function rank(current,previous,selected,opts){
  const now=current.regions.map(r=>basic(r,current)),prior=previous.regions.map(r=>basic(r,previous)),target=now.find(x=>x.r.id===selected);
  if(!target)return{same:[],daughter:[],shortlisted:false,total:0};
  const numbered=prior.filter(p=>p.r.track),coarse=p=>{
   const vol=Math.max(ratioSim(target.volume,p.volume),ratioSim(target.volume,p.volume*.5));
   return opts.aligned ? .65*Math.exp(-dist(target.center,p.center)/Math.max((target.radius+p.radius)*2,1e-9))+.35*vol:vol;
  },short=numbered.map(p=>({p,s:coarse(p)})).sort((a,b)=>b.s-a.s||a.p.r.track-b.p.r.track).slice(0,80);
  const q=features(target,current,now,opts),same=[],daughter=[];
  for(const {p} of short){const f=features(p,previous,prior,opts),id=p.r.track,other=now.find(x=>x!==target&&x.r.track===id),children=now.filter(x=>x!==target&&x.r.parent===id);
   // Do not suggest an already occupied identity or a contradictory third daughter.
   if(!other&&!children.length)same.push({id,name:p.r.name||'',...compare(q,f,opts)});
   if(!other&&children.length<2){
    let best=null;const base=compare(q,f,opts,true);
    if(opts.aligned)for(const sister of now){if(sister===target||sister.r.track&&sister.r.parent!==id)continue;
     const total=target.volume+sister.volume,v=ratioSim(total,p.volume),separation=dist(target.center,sister.center),mid=target.center.map((x,i)=>(x*target.volume+sister.center[i]*sister.volume)/total),midScore=Math.exp(-dist(mid,p.center)/Math.max(2*p.radius,1e-9)),sepScore=Math.exp(-separation/Math.max(4*p.radius,1e-9)),s=(.6*v+.25*midScore+.15*sepScore);
     if(separation<=6*p.radius&&s>=.4&&(!best||s>best.score))best={id:sister.r.id,track:sister.r.track||0,score:s,combinedRatio:total/p.volume};
    }
    daughter.push({id,name:p.r.name||'',...base,score:best ? .8*base.score+.2*best.score : base.score,sister:best});
   }
  }
  for(const a of [same,daughter])a.sort((a,b)=>b.score-a.score||a.id-b.id);
  return{same:same.slice(0,4),daughter:daughter.slice(0,4),shortlisted:numbered.length>short.length,total:numbered.length};
 }
 return{rank,features,compare};
})();
if(typeof module!=='undefined')module.exports=AtlasSuggest;
