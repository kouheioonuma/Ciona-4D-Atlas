/* Publication-style observed lineage: horizontal tracks, vertical division forks. */
const AtlasLineage=(()=>{
 const key=o=>o.frame+':'+o.channel+':'+o.id,trackKey=o=>o.channel+':'+o.track;
 const defaultStyle=()=>({width:2.5,color:'#454b50',colorMode:'nucleus',labelMode:'name',points:false,bands:false,overrides:{}});
 const goodColor=x=>typeof x==='string'&&/^#[0-9a-f]{6}$/i.test(x);
 const goodWidth=x=>Number.isFinite(Number(x))&&Number(x)>=.5&&Number(x)<=12;
 function normalizeStyle(raw){
  const s=defaultStyle();if(!raw||typeof raw!=='object')return s;
  if(goodWidth(raw.width))s.width=Number(raw.width);if(goodColor(raw.color))s.color=raw.color;
  if(['nucleus','uniform'].includes(raw.colorMode))s.colorMode=raw.colorMode;
  if(['name','number','both'].includes(raw.labelMode))s.labelMode=raw.labelMode;
  s.points=raw.points===true;s.bands=raw.bands===true;
  if(raw.overrides&&typeof raw.overrides==='object')for(const [k,p] of Object.entries(raw.overrides).slice(0,10000)){
   if(!/^\d+:\d+$/.test(k)||!p||typeof p!=='object')continue;
   const o={};if(goodColor(p.color))o.color=p.color;if(goodWidth(p.width))o.width=Number(p.width);if(Object.keys(o).length)s.overrides[k]=o;
  }return s;
 }
 function colorOf(o){return Array.isArray(o?.color)&&o.color.length===3?'#'+o.color.map(v=>Math.round(Math.max(0,Math.min(1,v))*255).toString(16).padStart(2,'0')).join(''):'#454b50'}
 function paint(s,id,o){const a=s.overrides[id]||{};return{color:a.color||(s.colorMode==='uniform'?s.color:colorOf(o)),width:a.width??s.width}}
 function label(s,o){const n='N'+o.track;return s.labelMode==='number'?n:s.labelMode==='both'?(o.name?n+' '+o.name:n):(o.name||n)}
 function layout(obs,frameCount,minutes,currentChannel=null,style=null){
  const s=normalizeStyle(style),all=obs.filter(o=>currentChannel===null||o.channel===currentChannel),registered=all.filter(o=>o.track>0),tracks=new Map();
  for(const o of registered){const k=trackKey(o);if(!tracks.has(k))tracks.set(k,[]);tracks.get(k).push(o)}
  for(const a of tracks.values())a.sort((x,y)=>x.frame-y.frame||x.id-y.id);
  const children=new Map(),parents=new Map(),cmp=(a,b)=>tracks.get(a)[0].frame-tracks.get(b)[0].frame||tracks.get(a)[0].channel-tracks.get(b)[0].channel||tracks.get(a)[0].track-tracks.get(b)[0].track;
  // Link only a registered first daughter observation to the final immediately preceding parent observation.
  // A contradictory annotation remains in the graph as its own track, and is warned about by AtlasTrack.
  for(const [id,a] of tracks){
   const p=a[0].parent,k=a[0].channel+':'+p,pa=tracks.get(k);
   if(p&&k!==id&&pa&&pa.at(-1).frame===a[0].frame-1){parents.set(id,k);const c=children.get(k)||[];c.push(id);children.set(k,c)}
  }
  for(const c of children.values())c.sort(cmp);
  const trackLabel=new Map([...tracks].map(([k,a])=>[k,label(s,a.find(o=>o.name)||a[0])]));
  const shorten=x=>x.length>30?x.slice(0,29)+'…':x;
  const longest=[...trackLabel.values()].reduce((n,x)=>Math.max(n,shorten(x).length),6),dx=Math.max(116,Math.min(240,Math.ceil(longest*7.8+22))),left=54,dy=55,top=77,order=[],ys=new Map(),bands=[],seen=new Set();
  let nextY=top;
  function walk(k){
   if(seen.has(k))return ys.get(k);seen.add(k);order.push(k);
   const kids=(children.get(k)||[]).map(walk).filter(Number.isFinite);
   const y=kids.length?(kids[0]+kids.at(-1))/2:nextY;
   if(!kids.length)nextY+=dy;ys.set(k,y);return y;
  }
  const roots=[...tracks.keys()].filter(k=>!parents.has(k)).sort(cmp);
  for(const k of [...roots,...[...tracks.keys()].sort(cmp)])if(!seen.has(k)){
   const y0=nextY;walk(k);bands.push({key:k,y:y0-25,h:nextY-y0,color:paint(s,k,tracks.get(k)[0]).color});nextY+=16
  }
  const width=Math.max(360,left+Math.max(0,frameCount-1)*dx+Math.max(110,longest*8+32)),height=Math.max(110,nextY-6);
  const axes=Array.from({length:frameCount},(_,i)=>({x:left+i*dx,t:i,minutes:Number((i*minutes).toFixed(2))})),nodes=[],edges=[],lanes=[],segments=[],labels=[],junctions=[],byTrack=new Map();
  function seg(x1,y1,x2,y2,type,k){
   if(x1===x2&&y1===y2)return;
   segments.push({x1,y1,x2,y2,type,key:k,...paint(s,k,tracks.get(k)[0]),dashed:type==='gap'||type==='unobserved'})
  }
  for(const k of order){const a=tracks.get(k),o=a[0],y=ys.get(k),p=paint(s,k,o),ns=[];
   const named=a.find(x=>x.name);lanes.push({key:k,y,name:'C'+(o.channel+1)+' · N'+o.track+(named?' '+named.name:''),parent:parents.get(k)||null,...p});
   for(const x of a){const n={o:x,key:key(x),trackKey:k,x:left+x.frame*dx,y,...p};nodes.push(n);ns.push(n)}byTrack.set(k,ns);
   for(let i=1;i<ns.length;i++){const from=ns[i-1],to=ns[i];if(to.o.frame>from.o.frame){const type=to.o.frame-from.o.frame===1?'same':'gap';edges.push({from,to,type});seg(from.x,y,to.x,y,type,k)}}
   // A tiny centered mark for a single observation, not a time continuation.
   if(ns.length===1)seg(ns[0].x-5,y,ns[0].x+5,y,'single',k);
   labels.push({key:k,node:ns[0],text:shorten(trackLabel.get(k)),full:trackLabel.get(k),x:ns[0].x+4,y:y-10,...p})
  }
  for(const [k,kids] of children){
   const p=byTrack.get(k).at(-1),front=byTrack.get(kids[0])[0],x=front.x,y=p.y;
   // Division time is unresolved within this interval. Place the fork at first daughter observation.
   seg(p.x,y,x,y,'unobserved',k);
   junctions.push({x,y,...paint(s,k,p.o)});
   for(const d of kids){const c=byTrack.get(d)[0];edges.push({from:p,to:c,type:'division'});seg(x,y,x,c.y,'division',d)}
  }
  return{width,height,axes,nodes,edges,lanes,segments,labels,junctions,bands,style:s,unregistered:all.length-registered.length};
 }
 const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&apos;");
 function svg(g){
  const a=['<svg xmlns="http://www.w3.org/2000/svg" width="'+g.width+'" height="'+g.height+'" viewBox="0 0 '+g.width+' '+g.height+'" font-family="Arial, Helvetica, sans-serif" font-size="12">','<rect width="100%" height="100%" fill="white"/>'];
  if(g.style.bands)for(const b of g.bands)a.push('<rect x="12" y="'+b.y+'" width="'+(g.width-24)+'" height="'+b.h+'" rx="5" fill="'+b.color+'" fill-opacity="0.09"/>');
  if(g.axes.length){const x=g.axes[0].x,last=g.axes.at(-1).x;a.push('<line x1="'+(x-9)+'" y1="39" x2="'+(last+15)+'" y2="39" stroke="#20282d" stroke-width="1.5"/>')}
  for(const t of g.axes){a.push('<line x1="'+t.x+'" y1="33" x2="'+t.x+'" y2="39" stroke="#20282d" stroke-width="1.5"/>','<text x="'+t.x+'" y="25" text-anchor="middle" fill="#253139">'+t.minutes+' min</text>')}
  for(const e of g.segments)a.push('<line x1="'+e.x1+'" y1="'+e.y1+'" x2="'+e.x2+'" y2="'+e.y2+'" stroke="'+e.color+'" stroke-width="'+e.width+'" stroke-linecap="'+(e.dashed?'butt':'round')+'"'+(e.dashed?' stroke-dasharray="6 4"':'')+'/>');
  for(const j of g.junctions)a.push('<circle cx="'+j.x+'" cy="'+j.y+'" r="'+Math.max(1.5,j.width/2)+'" fill="'+j.color+'"/>');
  if(g.style.points)for(const n of g.nodes)a.push('<circle cx="'+n.x+'" cy="'+n.y+'" r="3" fill="white" stroke="'+n.color+'" stroke-width="1.5"/>');
  for(const l of g.labels)a.push('<text x="'+l.x+'" y="'+l.y+'" fill="#232c31" font-weight="500"><title>'+esc(l.full)+'</title>'+esc(l.text)+'</text>');
  return a.join('\n')+'\n</svg>';
 }
 function descendantKeys(g,k){const found=new Set([k]);let added=true;while(added){added=false;for(const l of g.lanes)if(l.parent&&found.has(l.parent)&&!found.has(l.key)){found.add(l.key);added=true}}return [...found]}
 return{key,trackKey,defaultStyle,normalizeStyle,paint,layout,svg,descendantKeys};
})();
if(typeof module!=='undefined')module.exports=AtlasLineage;
