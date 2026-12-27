self.onmessage=e=>{
 const t=e.data;try{let out,last=0;const progress=(p,msg)=>{const now=performance.now();if(now-last>100||p===1){self.postMessage({progress:p,msg});last=now}};
 if(t.action==='segment')out=Core.segment(t.input,t.W,t.H,t.D,t.spacing,t.cfg,progress);
 else if(t.action==='split'){const parts=Core.split(t.vox,t.a,t.b,t.W,t.H,t.spacing);out={regions:parts.map(v=>Core.makeRegion(v,t.W,t.H,t.D,t.spacing))}}
 else if(t.action==='mask'){out={regions:[Core.makeRegion(t.vox,t.W,t.H,t.D,t.spacing)]}}
 else if(t.action==='merge'){const v=new Uint32Array(t.voxA.length+t.voxB.length);v.set(t.voxA);v.set(t.voxB,t.voxA.length);out={regions:[Core.makeRegion(v,t.W,t.H,t.D,t.spacing)]}}
 else throw Error('不明な処理');
 const tr=[];if(out.labels)tr.push(out.labels.buffer);for(const r of out.regions)tr.push(r.vox.buffer,r.mesh.v.buffer,r.mesh.f.buffer);self.postMessage({result:out},tr);
 }catch(err){self.postMessage({error:err.message||String(err)})}
};
