/* Layout of registered observations, with distinct division and gap links. */
const AtlasLineage=(()=>{
 const key=o=>o.frame+':'+o.channel+':'+o.id;
 function layout(obs,frameCount,minutes,currentChannel=null){
  const all=obs.filter(o=>currentChannel===null||o.channel===currentChannel),registered=all.filter(o=>o.track>0),tracks=new Map();
  for(const o of registered){const k=o.channel+':'+o.track;if(!tracks.has(k))tracks.set(k,[]);tracks.get(k).push(o)}
  for(const a of tracks.values())a.sort((x,y)=>x.frame-y.frame||x.id-y.id);
  const childMap=new Map(),parentMap=new Map();
  for(const [id,a] of tracks){const p=a[0].parent,k=a[0].channel+':'+p;if(p&&k!==id&&tracks.has(k)){parentMap.set(id,k);const list=childMap.get(k)||[];list.push(id);childMap.set(k,list)}}
  const cmp=(a,b)=>tracks.get(a)[0].frame-tracks.get(b)[0].frame||tracks.get(a)[0].track-tracks.get(b)[0].track;
  const order=[],seen=new Set(),visit=x=>{if(seen.has(x))return;seen.add(x);order.push(x);for(const t of (childMap.get(x)||[]).sort(cmp))visit(t)};
  for(const t of [...tracks.keys()].filter(k=>!parentMap.has(k)).sort(cmp))visit(t);
  for(const t of [...tracks.keys()].sort(cmp))visit(t);
  const left=156,dx=112,dy=42,top=61,nodes=[],lanes=[],edges=[],lookup=new Map(),timeObs=new Map();
  order.forEach((k,i)=>{
   const a=tracks.get(k),o=a[0],y=top+i*dy;lanes.push({y,name:'C'+(o.channel+1)+' · N'+o.track+(o.name?' '+o.name:'')});
   for(const x of a){const node={o:x,key:key(x),x:left+x.frame*dx,y};nodes.push(node);lookup.set(node.key,node);const tk=x.channel+':'+x.track+':'+x.frame;if(!timeObs.has(tk))timeObs.set(tk,node)}
   for(let i=1;i<a.length;i++){const from=lookup.get(key(a[i-1])),to=lookup.get(key(a[i]));if(to.o.frame>from.o.frame)edges.push({from,to,type:to.o.frame-from.o.frame===1?'same':'gap'})}
  });
  for(const node of nodes)if(node.o.parent){const o=node.o,from=timeObs.get(o.channel+':'+o.parent+':'+(o.frame-1));if(from)edges.push({from,to:node,type:'division'})}
  return{width:Math.max(360,left+Math.max(0,frameCount-1)*dx+88),height:Math.max(100,top+order.length*dy+8),axes:Array.from({length:frameCount},(_,i)=>({x:left+i*dx,t:i,minutes:Number((i*minutes).toFixed(2))})),nodes,edges,lanes,unregistered:all.length-registered.length};
 }
 const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&apos;");
 function svg(g){
  const a=['<svg xmlns="http://www.w3.org/2000/svg" width="'+g.width+'" height="'+g.height+'" viewBox="0 0 '+g.width+' '+g.height+'" font-family="sans-serif" font-size="11">','<rect width="100%" height="100%" fill="white"/>'];
  for(const t of g.axes)a.push('<text x="'+t.x+'" y="22" text-anchor="middle" fill="#334155">T'+t.t+' · '+t.minutes+' min</text>');
  for(const l of g.lanes)a.push('<text x="7" y="'+(l.y+4)+'" fill="#334155">'+esc(l.name.length>24?l.name.slice(0,22)+'…':l.name)+'</text>');
  for(const e of g.edges)a.push('<line x1="'+e.from.x+'" y1="'+e.from.y+'" x2="'+e.to.x+'" y2="'+e.to.y+'" stroke="'+(e.type==='division'?'#16817e':'#74838f')+'" stroke-width="1.7" '+(e.type==='gap'?'stroke-dasharray="4 4"':'')+'/>');
  for(const n of g.nodes){const name='N'+n.o.track+(n.o.name?' '+n.o.name:''),color='#'+n.o.color.map(v=>Math.round(v*255).toString(16).padStart(2,'0')).join('');a.push('<g><title>'+esc(name+' / T'+n.o.frame)+'</title><rect x="'+(n.x-46)+'" y="'+(n.y-11)+'" width="92" height="22" rx="5" fill="white" stroke="'+color+'" stroke-width="2"/><text x="'+n.x+'" y="'+(n.y+4)+'" text-anchor="middle" fill="#15212b">'+esc(name.length>14?name.slice(0,12)+'…':name)+'</text></g>')}
  return a.join('\n')+'\n</svg>';
 }
 return{key,layout,svg};
})();
if(typeof module!=='undefined')module.exports=AtlasLineage;
