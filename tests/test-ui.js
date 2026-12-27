/* Run: node tests/test-ui.js. DOM/Worker mock integration test, not a real browser test. */
const fs=require('fs'),vm=require('vm'),{performance}=require('perf_hooks'),assert=require('assert');
const folder=require('node:path').resolve(__dirname,'..')+'/',template=fs.readFileSync(folder+'src/index.template.html','utf8'),ids={},events={};
function el(tag='div',id=''){const t={tag,id,value:'',checked:false,disabled:false,hidden:false,style:{},children:[],textContent:'',className:'',width:0,height:0,listeners:{},classList:{toggle(){},add(){},remove(){}},addEventListener(k,f){this.listeners[k]=f},replaceChildren(...children){this.children=[...children]},append(...children){this.children.push(...children)},remove(){},querySelector(k){return this.children.find(c=>c.tag===k)||el(k)},getBoundingClientRect(){return{left:0,top:0,width:512,height:512}},setAttribute(k,v){this[k]=v},setPointerCapture(){},cloneNode(){return el(this.tag)},replaceWith(){},click(){this.clicked=true;this.listeners.click?.({target:this});},getContext(kind){if(kind==='webgl')return null;return {canvas:this,clearRect(){},setTransform(){},drawImage(){},createImageData(w,h){return {data:new Uint8ClampedArray(w*h*4)}},putImageData(){},beginPath(){},moveTo(){},lineTo(){},closePath(){},fill(){},arc(){},stroke(){},fillText(){}}}};return t}
for(const m of template.matchAll(/<([a-z]+)[^>]*\bid="([^"]+)"[^>]*>/g)){const t=el(m[1],m[2]),s=m[0];t.checked=/\bchecked(?:\s|>)/.test(s);t.hidden=/\bhidden(?:\s|>)/.test(s);const v=s.match(/\bvalue="([^"]*)"/);if(v)t.value=v[1];ids[m[2]]=t}
for(const [k,v] of [['channel','0'],['auto-split','0'],['manual-order','CZ']])ids[k].value=v;
ids.overlay.checked=true;ids.flipz.checked=true;
ids['blender-code'].textContent=fs.readFileSync(folder+'src/blender_animation.py','utf8');
ids['worker-code'].textContent=fs.readFileSync(folder+'src/core.js','utf8')+'\n'+fs.readFileSync(folder+'src/worker.js','utf8');
const doc={getElementById:id=>{if(!ids[id])throw Error('Missing element '+id);return ids[id]},createElement:t=>el(t),createTextNode:x=>({textContent:x}),createDocumentFragment:()=>el('fragment'),body:el('body')};
class WorkerMock {
 constructor(){this.terminated=false;}
 postMessage(msg){const w=this;setImmediate(()=>{if(w.terminated)return;try{const Core=require('../src/core.js'),t=msg;let out;if(t.action==='segment')out=Core.segment(t.input,t.W,t.H,t.D,t.spacing,t.cfg);else if(t.action==='split')out={regions:Core.split(t.vox,t.a,t.b,t.W,t.H,t.spacing).map(v=>Core.makeRegion(v,t.W,t.H,t.D,t.spacing))};else if(t.action==='mask'){out={regions:[Core.makeRegion(t.vox,t.W,t.H,t.D,t.spacing)]}}else if(t.action==='merge'){const v=new Uint32Array(t.voxA.length+t.voxB.length);v.set(t.voxA);v.set(t.voxB,t.voxA.length);out={regions:[Core.makeRegion(v,t.W,t.H,t.D,t.spacing)]}}w.onmessage?.({data:{result:out}})}catch(e){w.onmessage?.({data:{error:e.message}})}})}
 terminate(){this.terminated=true}
}
let queue=[],savedBlob,projectBlob,svgBlob;const mockURL={createObjectURL(blob){if(blob.type==='application/zip')savedBlob=blob;if(blob.type==='application/json')projectBlob=blob;if(blob.type==='image/svg+xml')svgBlob=blob;return URL.createObjectURL(blob)},revokeObjectURL:u=>URL.revokeObjectURL(u)};
const sandbox={console,document:doc,window:{devicePixelRatio:1,addEventListener(){}},devicePixelRatio:1,TextDecoder,TextEncoder,Blob,Response,DecompressionStream,URL:mockURL,performance,Uint8Array,Uint8ClampedArray,Uint16Array,Uint32Array,Int32Array,Int16Array,Float32Array,Float64Array,ArrayBuffer,DataView,Map,Set,Math,Array,Worker:WorkerMock,ResizeObserver:class{observe(){}},requestAnimationFrame:f=>queue.push(f),setTimeout:(f,ms)=>setTimeout(f,Math.min(ms,100)),setInterval,clearInterval,Intl,confirm:()=>true};
vm.createContext(sandbox);
for(const f of ['tiff.js','core.js','renderer.js','export.js','track.js','mitosis.js','project.js','edit.js','suggest.js','lineage.js','app.js'])vm.runInContext(fs.readFileSync(folder+'src/'+f,'utf8').replace('__EDIT_APP__',fs.readFileSync(folder+'src/edit-app.js','utf8')).replace('__SUGGEST_APP__',fs.readFileSync(folder+'src/suggest-app.js','utf8')).replace('__TIMELINE_CODE__',fs.readFileSync(folder+'src/timeline-app.js','utf8')),sandbox,{filename:f});
function flush(){while(queue.length)queue.shift()()}
async function wait(p,limit=15000){const start=Date.now();while(!p()){flush();if(Date.now()-start>limit)throw Error('Timeout: '+ids['error'].textContent+' '+ids['edit-status'].textContent);await new Promise(r=>setTimeout(r,25))}flush()}
function zipEntries(bytes){const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength),out=new Map();let p=0;while(v.getUint32(p,true)===0x04034b50){const n=v.getUint16(p+26,true),ex=v.getUint16(p+28,true),size=v.getUint32(p+18,true),name=new TextDecoder().decode(bytes.subarray(p+30,p+30+n)),start=p+30+n+ex;out.set(name,bytes.slice(start,start+size));p=start+size}return out}
function rows(){return ids['region-rows'].children[0].children}
function rowClick(row){row.listeners.click?.({target:row});flush()}
function rowDelete(row){let stopped=false;const button=row.children.at(-1).children[0];button.listeners.click({target:button,stopPropagation(){stopped=true}});assert(stopped);flush()}
function count(id='region-count'){return Number(ids[id].textContent.split(' ')[0])}
function trigger(id,event='click',extra={}){const e=ids[id];e.listeners[event]?.({target:e,...extra});flush()}
function setValue(id,value,event='input'){ids[id].value=String(value);trigger(id,event)}
function clickSlice(x,y){trigger('slice','pointerdown',{pointerId:1,clientX:x,clientY:y});trigger('slice','pointerup',{pointerId:1,clientX:x,clientY:y})}

(async()=>{
 trigger('demo');
 await wait(()=>ids['filename'].textContent==='Synthetic_Demo'&&!ids.segment.disabled&&ids['region-count'].textContent!=='0 領域');
 console.log('UI demo loaded:',ids.dimensions.textContent,ids['region-count'].textContent,ids['cal-note'].textContent);
 setValue('threshold-num',300);setValue('minvox',100);trigger('segment');await wait(()=>!ids.segment.disabled);
 // Find a real example seed pair in the demo using the same geometry and calibrated core.
 const start=Number(ids['region-count'].textContent.split(' ')[0]);console.log('Demo baseline',start);
 // W144 × H132 displayed with fit 512/144 and vertical offset; choose the two overlapping demo spots.
 const sc=512/144,oy=(512-132*sc)/2;
 trigger('mode-split');setValue('zslider',10);clickSlice((45+.5)*sc,oy+(51+.5)*sc);assert(ids['edit-status'].textContent.includes('1点目'));
 setValue('zslider',11);clickSlice((57+.5)*sc,oy+(53+.5)*sc);await wait(()=>!ids.segment.disabled);
 assert.equal(Number(ids['region-count'].textContent.split(' ')[0]),start+1);console.log('UI split',ids['edit-status'].textContent);
 trigger('undo');assert.equal(Number(ids['region-count'].textContent.split(' ')[0]),start);console.log('UI undo passed');
 // Regression: delete works without confirm() (e.g. in a sandbox that blocks modal dialogs).
 trigger('project-save');const preDelete=JSON.parse(await projectBlob.text()),r0=preDelete.frames[0].channels[0].regions.slice().sort((a,b)=>a.id-b.id)[0];
 rowClick(rows()[0]);assert(ids['selected-name'].textContent.includes('R'+r0.id));assert(!ids.delete.disabled);
 sandbox.confirm=()=>{throw Error('Browser confirm is blocked')};
 trigger('delete');assert.equal(count(),start-1);assert.equal(count('model-count'),start-1);
 assert(ids['region-info'].textContent.includes('R'+r0.id+' を削除'));assert(ids.delete.disabled);assert(!ids['undo-region'].disabled);
 trigger('project-save');const postDeleteText=await projectBlob.text(),postDelete=JSON.parse(postDeleteText);assert(!postDelete.frames[0].channels[0].regions.some(r=>r.id===r0.id));
 const postRestore=await require('../src/project.js').restore(postDelete.frames[0].channels[0],144,132,28,[.32,.32,1],require('../src/core.js'));
 for(let j=0;j<r0.runs.length;j+=2){const [p,n]=r0.runs.slice(j,j+2);assert(postRestore.labels.subarray(p,p+n).every(x=>x===0))}
 // Verify the actual data files generated by the normal export UI.
 trigger('export');const zfiles=zipEntries(new Uint8Array(await savedBlob.arrayBuffer()));const csv=new TextDecoder().decode(zfiles.get('regions.csv')),obj=new TextDecoder().decode(zfiles.get('model.obj'));
 assert(!csv.split(/\r?\n/).some(l=>l.startsWith('"1","'+r0.id+'",')));assert(!new RegExp('^o C1_R'+r0.id+'(?:[_\\s]|$)','m').test(obj));
 const mask=await require('../src/tiff.js').read(zfiles.get('C1_labels.tif').buffer);for(let j=0;j<r0.runs.length;j+=2){const [p,n]=r0.runs.slice(j,j+2);assert(mask.channels[0].subarray(p,p+n).every(x=>x===0))}
 trigger('undo-region');assert.equal(count(),start);assert.equal(count('model-count'),start);
 // Direct row deletion, including deleting the last remaining region, does not touch original data.
 for(let i=start;i>0;i--){rowDelete(rows()[0]);assert.equal(count(),i-1);assert.equal(count('model-count'),i-1)}
 assert(ids['model-empty'].hidden===false);trigger('project-save');const empty=JSON.parse(await projectBlob.text());assert.deepEqual(empty.frames[0].channels[0].regions,[]);
 for(let i=0;i<start;i++)trigger('undo-region');assert.equal(count(),start);assert.equal(count('model-count'),start);
 sandbox.confirm=()=>true;
 // Persistence: restore a saved project after deletion, not just a hidden surface.
 ids['project-load'].files=[{text:async()=>postDeleteText}];trigger('project-load','change');await wait(()=>!ids['project-load'].disabled&&count()===start-1);
 ids['project-load'].files=[{text:async()=>JSON.stringify(preDelete)}];trigger('project-load','change');await wait(()=>!ids['project-load'].disabled&&count()===start);
 console.log('PASS modal-blocked deletion, list deletion, zero-region case, undo, label TIFF / OBJ / CSV exclusion and project restoration');
 // Repair an automatically segmented nucleus: retain its identity, name and color; erase and paint, then save exact masks.
 rowClick(rows()[0]);setValue('cell-name','A14.501');trigger('rename');setValue('nucleus-id',88);trigger('track-assign');setValue('region-color','#1234ab');trigger('color-apply');
 trigger('project-save');const beforeBrush=JSON.parse(await projectBlob.text()),first=beforeBrush.frames[0].channels[0].regions.find(r=>r.track===88);
 assert(first);const numvox=r=>r.runs.reduce((sum,v,i)=>i%2?sum+v:sum,0),W=144,H=132,wh=W*H,oldMask=await require('../src/project.js').restore(beforeBrush.frames[0].channels[0],W,H,28,[.32,.32,1],require('../src/core.js'));
 const point=oldMask.regions.get(first.id).metrics.center.map(Math.round);
 const atPixel=(x,y,z)=>{setValue('zslider',z);clickSlice((x+.5)*sc,oy+(y+.5)*sc)};
 assert(!ids['brush-start'].disabled);trigger('brush-start');assert(!ids['brush-tools'].hidden&&ids['project-save'].disabled&&ids['tab-timeline'].disabled&&ids.channel.disabled);
 setValue('brush-r',2);setValue('brush-z',0);trigger('brush-erase');atPixel(...point);assert(!ids['brush-apply'].disabled);
 trigger('brush-undo');assert(ids['brush-apply'].disabled);atPixel(...point);trigger('brush-apply');await wait(()=>ids['brush-tools'].hidden&&!ids['segment'].disabled);
 trigger('project-save');const afterErase=JSON.parse(await projectBlob.text()),erased=afterErase.frames[0].channels[0].regions.find(r=>r.track===88);
 assert(erased.maskEdited&&erased.name==='A14.501'&&erased.color[0]===0x12/255&&numvox(erased)<numvox(first));assert.equal(count(),start);
 // Add along a boundary voxel, rather than inventing signal or overwriting neighboring labels.
 let bg=-1;for(let k=0;k<oldMask.labels.length;k++){if(oldMask.labels[k]!==first.id)continue;const x=k%W;if(x+1<W&&oldMask.labels[k+1]===0){bg=k+1;break}}
 assert(bg>=0);trigger('brush-start');trigger('brush-add');setValue('brush-r',3);atPixel(bg%W,Math.floor((bg%wh)/W),Math.floor(bg/wh));trigger('brush-apply');await wait(()=>ids['brush-tools'].hidden&&!ids['segment'].disabled);
 trigger('project-save');const expanded=JSON.parse(await projectBlob.text()),afterAdd=expanded.frames[0].channels[0].regions.find(r=>r.track===88);assert(numvox(afterAdd)>numvox(erased));
 // A new manually drawn nuclear mask includes adjacent Z planes and is independently removable.
 trigger('brush-new');setValue('brush-r',4);setValue('brush-z',2);atPixel(10,10,4);trigger('brush-apply');await wait(()=>ids['brush-tools'].hidden&&!ids['segment'].disabled);
 assert.equal(count(),start+1);trigger('project-save');const newProjectText=await projectBlob.text(),editedProject=JSON.parse(newProjectText),newRegion=editedProject.frames[0].channels[0].regions.find(r=>r.maskEdited&&r.id!==first.id);
 assert(newRegion&&numvox(newRegion)>100);const emask=await require('../src/project.js').restore(editedProject.frames[0].channels[0],W,H,28,[.32,.32,1],require('../src/core.js'));assert(emask.regions.get(newRegion.id).vox.length===numvox(newRegion));assert(new Set([...emask.regions.get(newRegion.id).vox].map(i=>Math.floor(i/wh))).size===5);
 // All other masks exactly preserved. Cancel does not commit.
 for(const r of beforeBrush.frames[0].channels[0].regions.filter(x=>x.id!==first.id)){assert.deepEqual(editedProject.frames[0].channels[0].regions.find(x=>x.id===r.id).runs,r.runs)}
 trigger('brush-start');trigger('brush-erase');atPixel(10,10,4);trigger('brush-cancel');assert.equal(count(),start+1);
 trigger('undo-region');assert.equal(count(),start); // undo new region as one transaction
 ids['project-load'].files=[{text:async()=>newProjectText}];trigger('project-load','change');await wait(()=>!ids['project-load'].disabled&&count()===start+1);
 trigger('export');const editFiles=zipEntries(new Uint8Array(await savedBlob.arrayBuffer())),editMask=await require('../src/tiff.js').read(editFiles.get('C1_labels.tif').buffer);assert(editMask.channels[0][4*wh+10*W+10]===newRegion.id);assert(new TextDecoder().decode(editFiles.get('regions.csv')).includes('mask_manually_edited'));
 ids['project-load'].files=[{text:async()=>JSON.stringify(preDelete)}];trigger('project-load','change');await wait(()=>!ids['project-load'].disabled&&count()===start);
 console.log('PASS automatic mask repair by brush, stroke undo, cancellation, new 3D nucleus, metadata and neighboring masks preserved, export/restore');
 
 
 ids.flipz.checked=false;trigger('flipz','change');setValue('channel',1,'change');setValue('threshold-num',400);setValue('minvox',100);trigger('segment');await wait(()=>!ids.segment.disabled);
 assert(Number(ids['region-count'].textContent.split(' ')[0])>0);console.log('C2 UI segmentation',ids['region-count'].textContent,'3D',ids['model-count'].textContent);
 trigger('export');console.log('Export UI',ids['edit-status'].textContent,ids['error'].textContent);
 if(!ids['edit-status'].textContent.includes('ZIP'))throw Error('export failed');
 console.log('PASS full DOM interaction mock: demo, two point split across Z, undo, Z flip, multichannel, export');
 trigger('tab-timeline');assert.equal(ids['tab-timeline']['aria-pressed'],'true');
 trigger('time-demo');await wait(()=>!ids['time-demo'].disabled&&ids['filename'].textContent==='Synthetic_T00',30000);
 console.log('Timeline demo',ids['time-summary'].textContent,ids['lineage-status'].textContent);
 assert(ids['time-summary'].textContent.includes('4 解析済み'));
 let s2=512/72,oy2=(512-60*s2)/2;
 const at=(x,y,z)=>{setValue('zslider',z);clickSlice((x+.5)*s2,oy2+(y+.5)*s2)};
 at(20,22,9);assert.equal(String(ids['nucleus-id'].value),'1');
 setValue('region-color','#1266ee');trigger('color-apply');
 trigger('time-next');await wait(()=>ids.filename.textContent==='Synthetic_T01'&&!ids['segment'].disabled);
 at(25,24,9);assert.equal(String(ids['nucleus-id'].value),'1');assert.equal(ids['region-color'].value,'#1266ee');
 trigger('suggest-run');assert(ids['suggest-status'].textContent.includes('XYZ距離'));
 const candidateRows=ids['suggest-results'].children.filter(x=>x.className==='suggest-row');
 const candidates=candidateRows.flatMap(x=>x.children[1].children);
 assert(candidates.some(x=>x['data-candidate']==='same:1'));assert.equal(String(ids['nucleus-id'].value),'1'); // no mutation from calculation
 candidates.find(x=>x['data-candidate']==='same:1').click();flush();assert.equal(String(ids['nucleus-id'].value),'1');
 setValue('sample-type','fixed','change');assert(ids['track-same'].textContent.includes('仮説'));trigger('suggest-run');assert(ids['suggest-status'].textContent.includes('別試料間'));
 ids['time-aligned'].checked=false;trigger('time-aligned','change');trigger('suggest-run');assert(ids['suggest-status'].textContent.includes('XYZ距離は不使用'));ids['time-aligned'].checked=true;trigger('time-aligned','change');setValue('sample-type','live','change');
 console.log('PASS confirmed candidate ranking and explicit assignment; fixed samples and alignment distinction');
 
 setValue('track-previous',1);trigger('track-same');assert.equal(String(ids['nucleus-id'].value),'1');
 trigger('time-next');await wait(()=>ids.filename.textContent==='Synthetic_T02');
 at(20,26,9);assert.equal(String(ids['nucleus-id'].value),'4');assert(ids['track-info'].textContent.includes('親 N1'));
 trigger('suggest-run');assert(ids['suggest-results'].children.filter(x=>x.className==='suggest-row').some(x=>x.children[1].children.some(b=>b['data-candidate']==='daughter:1')));
 const plot=ids['lineage-graph'].children[0],edges=plot.children.filter(x=>x.className==='lineage-line division');assert.equal(edges.length,2);
 const target=plot.children.find(x=>x.tag==='button'&&x.title.startsWith('T0 · C1')&&x.textContent.startsWith('N1'));assert(target);target.click();await wait(()=>ids.filename.textContent==='Synthetic_T00'&&String(ids['nucleus-id'].value)==='1');
 const t2=ids['lineage-graph'].children[0].children.find(x=>x.tag==='button'&&x.title.startsWith('T2 · C1')&&x.textContent.startsWith('N4'));assert(t2);t2.click();await wait(()=>ids.filename.textContent==='Synthetic_T02'&&String(ids['nucleus-id'].value)==='4');
 console.log('PASS lineage branch rendering and cross-time click navigation');
 // Independently adjust overall style and a branch, with optional propagation to descendants.
 setValue('lineage-color-mode','uniform','change');setValue('lineage-color','#555555','change');setValue('lineage-width',3,'change');
 setValue('lineage-style-target','0:1','change');setValue('lineage-track-color','#237b46');setValue('lineage-track-width',5);ids['lineage-descendants'].checked=true;trigger('lineage-style-apply');
 ids['lineage-points'].checked=true;trigger('lineage-points','change');ids['lineage-bands'].checked=true;trigger('lineage-bands','change');
 trigger('lineage-export');assert(svgBlob);const svgText=await svgBlob.text();assert(svgText.includes('stroke="#237b46" stroke-width="5"'));assert(svgText.includes('stroke="#555555" stroke-width="3"'));assert(svgText.includes('fill-opacity="0.09"'));
 trigger('project-save');const styledProject=await projectBlob.text(),savedStyle=JSON.parse(styledProject).lineage_style;
 assert(savedStyle.points&&savedStyle.bands&&savedStyle.overrides['0:1'].width===5&&savedStyle.overrides['0:4'].color==='#237b46'&&savedStyle.overrides['0:5'].color==='#237b46');
 trigger('lineage-style-reset');assert.equal(ids['lineage-width'].value,2.5);
 ids['project-load'].files=[{text:async()=>styledProject}];trigger('project-load','change');await wait(()=>!ids['project-load'].disabled&&ids.filename.textContent==='Synthetic_T00');
 assert.equal(ids['lineage-width'].value,3);assert(ids['lineage-points'].checked&&ids['lineage-bands'].checked);
 trigger('lineage-export');assert((await svgBlob.text()).includes('stroke="#237b46" stroke-width="5"'));
 trigger('series-export');const lineageZip=zipEntries(new Uint8Array(await savedBlob.arrayBuffer()));assert(new TextDecoder().decode(lineageZip.get('lineage.svg')).includes('stroke="#237b46" stroke-width="5"'));
 if(process.env.ATLAS_LINEAGE_EXPORT)fs.writeFileSync(process.env.ATLAS_LINEAGE_EXPORT,svgText);
 setValue('time-select',2,'change');await wait(()=>ids.filename.textContent==='Synthetic_T02');at(20,26,9);assert.equal(String(ids['nucleus-id'].value),'4');
 // Reset individual branch override only, then restore previous style via project.
 setValue('lineage-style-target','0:1','change');ids['lineage-descendants'].checked=true;trigger('lineage-style-clear');trigger('lineage-export');assert(!(await svgBlob.text()).includes('stroke="#237b46" stroke-width="5"'));
 console.log('PASS overall and inherited branch styles, project preservation, SVG and timeline-ZIP exports');
 
 
 // Timeline deletion must affect only the current frame/channel and undo must restore the lineage annotation.
 const timelineBefore=count(),cellBefore=ids['cell-count'].textContent;
 sandbox.confirm=()=>{throw Error('Browser confirm is blocked')};trigger('delete');
 assert.equal(count(),timelineBefore-1);assert.equal(count('model-count'),timelineBefore-1);assert.notEqual(ids['cell-count'].textContent,cellBefore);
 trigger('undo-region');assert.equal(count(),timelineBefore);assert.equal(String(ids['nucleus-id'].value),'4');assert.equal(ids['cell-count'].textContent,cellBefore);
 sandbox.confirm=()=>true;
 console.log('PASS timeline deletion and undo including parent/phase annotations and cell count');
 
 trigger('track-clear');setValue('track-previous',1);trigger('track-daughter');assert(Number(ids['nucleus-id'].value)>5);
 trigger('undo');trigger('undo');assert.equal(String(ids['nucleus-id'].value),'4');
 trigger('project-save');assert(projectBlob,ids.error.textContent);
 const savedText=await projectBlob.text();
 setValue('region-color','#ffffff');trigger('color-apply');
 ids['project-load'].files=[{text:async()=>savedText}];trigger('project-load','change');
 await wait(()=>!ids['project-load'].disabled&&ids.filename.textContent==='Synthetic_T00',30000);
 trigger('time-next');await wait(()=>ids.filename.textContent==='Synthetic_T01');at(25,24,9);assert.equal(ids['region-color'].value,'#1266ee');
 trigger('time-next');await wait(()=>ids.filename.textContent==='Synthetic_T02');at(20,26,9);assert.equal(ids['region-color'].value,'#f48c8a');assert.equal(String(ids['nucleus-id'].value),'4');
 console.log('PASS editable project save and restore, labels and colors')
 // Export all four timepoints and capture the *actual* download bytes.
 ids['export-flip'].checked=false;trigger('series-export');
 assert(ids['edit-status'].textContent.includes('時系列ZIP'),ids.error.textContent);assert(savedBlob);
 if(process.env.ATLAS_TEST_EXPORT)fs.writeFileSync(process.env.ATLAS_TEST_EXPORT,Buffer.from(await savedBlob.arrayBuffer()));
 setValue('time-select',0,'change');await wait(()=>ids.filename.textContent==='Synthetic_T00');
 setValue('time-mode','smooth','change');trigger('time-play');assert(ids['time-play'].textContent.includes('停止'));await new Promise(r=>setTimeout(r,250));flush();trigger('time-play');assert(ids['time-play'].textContent.includes('再生'));
 console.log('PASS timeline demo: switching, persistent ID, color across timepoints, movement, daughter assignment, undo, timeline export, smooth playback');
 // Both workspaces keep their independent images and edit histories.
 trigger('tab-single');assert.equal(ids.filename.textContent,'Synthetic_Demo');assert.equal(ids['tab-single']['aria-pressed'],'true');
 trigger('tab-timeline');assert.equal(ids.filename.textContent,'Synthetic_T00');assert.equal(ids['tab-timeline']['aria-pressed'],'true');
 // Auto-order candidates and manual overrides.
 trigger('phase-auto');at(20,22,9);assert.equal(ids['phase-select'].value,'prophase');assert.equal(ids['phase-source'].textContent,'自動候補');
 trigger('time-next');await wait(()=>ids.filename.textContent==='Synthetic_T01');at(25,24,9);assert.equal(ids['phase-select'].value,'metaphase');
 setValue('phase-select','prophase','change');trigger('phase-apply');assert.equal(ids['phase-source'].textContent,'手動');
 trigger('phase-auto');assert.equal(ids['phase-select'].value,'prophase');assert.equal(ids['phase-source'].textContent,'手動');
 trigger('time-next');await wait(()=>ids.filename.textContent==='Synthetic_T02');at(20,26,9);
 assert.equal(ids['phase-select'].value,'anaphase');assert(ids['cell-count'].textContent.includes('定義上の細胞 3'));
 setValue('division-select',1,'change');setValue('division-at',2);trigger('division-set');assert(ids['cell-count'].textContent.includes('定義上の細胞 4'));
 trigger('division-clear');assert(ids['cell-count'].textContent.includes('定義上の細胞 3'));
 trigger('time-next');await wait(()=>ids.filename.textContent==='Synthetic_T03');at(17,29,10);assert.equal(ids['phase-select'].value,'telophase');
 setValue('phase-select','interphase','change');trigger('phase-apply');assert(ids['cell-count'].textContent.includes('定義上の細胞 4'));
 trigger('project-save');const phaseProject=await projectBlob.text();
 setValue('phase-select','telophase','change');trigger('phase-apply');assert(ids['cell-count'].textContent.includes('定義上の細胞 3'));
 ids['project-load'].files=[{text:async()=>phaseProject}];trigger('project-load','change');await wait(()=>!ids['project-load'].disabled&&ids.filename.textContent==='Synthetic_T00',30000);
 setValue('time-select',3,'change');await wait(()=>ids.filename.textContent==='Synthetic_T03');at(17,29,10);assert.equal(ids['phase-select'].value,'interphase');assert(ids['cell-count'].textContent.includes('定義上の細胞 4'));
 console.log('PASS independent tabs, auto candidates preserve manual edits, manual phase pair, configurable cell count, per-division override, project restore');
 // Full five-stage high-level demo and corrected export.
 trigger('mitosis-demo');await wait(()=>!ids['mitosis-demo'].disabled&&ids['time-summary'].textContent.includes('6 解析済み'),30000);
 assert(ids['phase-correct'].checked);assert.equal(ids['time-mode'].value,'smooth');
 setValue('time-select',3,'change');await wait(()=>ids.filename.textContent==='Synthetic_T03');assert(ids['cell-count'].textContent.includes('核領域 4 ／ 定義上の細胞 3'));
 setValue('time-select',4,'change');await wait(()=>ids.filename.textContent==='Synthetic_T04');assert(ids['cell-count'].textContent.includes('核領域 4 ／ 定義上の細胞 3'));
 setValue('time-select',5,'change');await wait(()=>ids.filename.textContent==='Synthetic_T05');assert(ids['cell-count'].textContent.includes('核領域 4 ／ 定義上の細胞 4'));
 trigger('series-export');assert(ids['edit-status'].textContent.includes('時系列ZIP'),ids.error.textContent);if(process.env.ATLAS_MITOSIS_EXPORT)fs.writeFileSync(process.env.ATLAS_MITOSIS_EXPORT,Buffer.from(await savedBlob.arrayBuffer()));
 setValue('time-select',2,'change');await wait(()=>ids.filename.textContent==='Synthetic_T02');trigger('time-play');assert(ids['model-count'].textContent.includes('分裂期補正'));ids['phase-correct'].checked=false;trigger('phase-correct','change');await new Promise(r=>setTimeout(r,180));flush();assert(ids['model-count'].textContent.includes('模式球'));trigger('time-play');
 console.log('PASS full five-stage demo, phase correction toggle during playback, phase-corrected animation export');

 const Exp=require('../src/export.js'),mk=(name,cx)=>{const W=40,H=40,D=12,a=new Uint16Array(W*H*D);for(let z=0;z<D;z++)for(let y=0;y<H;y++)for(let x=0;x<W;x++)if(((x-cx)/4)**2+((y-20)/4)**2+((z-6)/3)**2<1)a[(z*H+y)*W+x]=1200;const v=Exp.labelTiff(a,W,H,D,[.5,.5,1],true);return{name,size:v.length,arrayBuffer:async()=>v.buffer}};
 trigger('dropzone','drop',{preventDefault(){},dataTransfer:{files:[mk('T10.tif',14),mk('T2.tif',12),mk('T1.tif',10)]}});
 await wait(()=>ids.filename.textContent==='T1.tif'&&!ids.segment.disabled,30000);
 assert(ids['time-summary'].textContent.includes('3 時点'));
 setValue('threshold-num',100);setValue('minvox',20);trigger('segment');await wait(()=>!ids.segment.disabled);
 trigger('batch-segment');await wait(()=>ids['time-summary'].textContent.includes('3 解析済み')&&!ids['batch-segment'].disabled,30000);
 assert.equal(ids.filename.textContent,'T1.tif');
 trigger('time-next');await wait(()=>ids.filename.textContent==='T2.tif');trigger('time-next');await wait(()=>ids.filename.textContent==='T10.tif');
 console.log('PASS multi-TIFF drop, numeric natural ordering, shared threshold batch segmentation');
 trigger('project-save');const realProject=await projectBlob.text();
 trigger('dropzone','drop',{preventDefault(){},dataTransfer:{files:[mk('T10.tif',14),mk('T2.tif',12),mk('T1.tif',10)]}});
 await wait(()=>ids.filename.textContent==='T1.tif'&&!ids.segment.disabled);
 ids['project-load'].files=[{text:async()=>realProject}];trigger('project-load','change');
 await wait(()=>!ids['project-load'].disabled&&ids['time-summary'].textContent.includes('3 解析済み'),30000);
 console.log('PASS project restoration from freshly opened TIFF series, including previously unread frames');
})().catch(e=>{console.error(e);process.exitCode=1});
