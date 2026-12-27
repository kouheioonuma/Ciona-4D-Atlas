/* Within application closure: per-timepoint state, manual lineage editing, playback. */
function saveFrame(){
 if(timeIndex<0||!frames[timeIndex]||!dataset)return;
 Object.assign(frames[timeIndex],{dataset,channels,active,spacing:spacing.slice(),calibrated,z,calInputs:[$('sx').value,$('sy').value,$('sz').value],manualC:$('manual-c').value,manualOrder:$('manual-order').value});
}
function observations(){saveFrame();return AtlasTrack.collect(frames)}
function refreshTimeControls(){
 for(const id of ['tab-single','tab-timeline'])$(id).disabled=busy||batching||playing||!!draft;
 const have=!!dataset&&timeIndex>=0,blocked=busy||batching||!!draft,multi=frames.length>1;
 for(const id of ['time-select','time-slider'])$(id).disabled=!have||blocked||playing||!multi;
 $('time-prev').disabled=!have||blocked||playing||timeIndex<=0;$('time-next').disabled=!have||blocked||playing||timeIndex>=frames.length-1;
 for(const id of ['add-files','batch-segment','series-export'])$(id).disabled=!have||blocked||playing||(id!=='add-files'&&!multi);
 $('cal-all').disabled=!have||blocked||playing||!multi||!calibrated;
 $('project-save').disabled=!have||blocked||playing||frames.some(f=>!f.dataset);$('project-load').disabled=!have||blocked||playing;
 $('time-play').disabled=!have||blocked||!multi;$('time-play').textContent=playing?'■ 停止':'▶ 再生';
 for(const id of ['sample-type','time-interval','time-speed','time-mode','time-aligned','cell-rule','phase-auto'])$(id).disabled=blocked||playing;
 $('phase-auto').disabled=blocked||playing||!have||!multi; $('phase-correct').disabled=blocked||playing&&$('time-mode').value==='measured';
 refreshMitosisButtons();syncGraphControls();
}
function interval(){const n=Number($('time-interval').value);if(!Number.isFinite(n)||n<=0||n>100000)throw Error('撮影間隔は正の数（分）で入力してください。');return n}
function updateTimeText(p){let n=10;try{n=interval()}catch{}$('time-label').textContent=Number((p*n).toFixed(2))+' 分';$('time-slider').value=Math.floor(p+1e-6);$('time-select').value=Math.floor(p+1e-6)}
function refreshTimeline(){
 refreshTimeControls();const sel=$('time-select');sel.replaceChildren();
 for(let i=0;i<frames.length;i++){const f=frames[i],o=document.createElement('option');o.value=i;o.textContent='T'+i+' · '+(f.dataset?f.channels.some(c=>c.result)?'✓ ':'○ ':'未読込 ')+f.name;sel.append(o)}
 $('time-slider').max=Math.max(0,frames.length-1);updateTimeText(Math.max(0,timeIndex));
 $('time-summary').textContent=frames.length?frames.length+' 時点 • '+frames.filter(f=>f.channels?.some(c=>c.result)).length+' 解析済み':'TIFFを複数選択するとファイル名順に読み込みます';
 if(!playing)$('time-note').textContent='時点別の編集結果を保持します。再生前に全時点を解析し、撮影座標系を確認してください。補間は模式表示です。'+(sampleType()==='fixed'?' 固定・別個体の対応は系譜の仮説であり、個々の核の実測移動ではありません。':sampleType()==='unknown'?' 試料の関係を選択してください。':'');
 refreshLineageStatus();refreshMitosisUI();refreshLineageGraph();
}
function restoreFrame(f,fit=false){
 dataset=f.dataset;channels=f.channels;active=Math.min(f.active||0,channels.length-1);spacing=f.spacing.slice();calibrated=f.calibrated;z=Math.max(0,Math.min(D()-1,f.z??Math.floor(D()/2)));clearSelection();mode='select';pan=[0,0];sliceZoom=1;
 $('filename').textContent=dataset.name;updateDatasetInfo();const vals=f.calInputs||f.spacing;
 for(let i=0;i<3;i++)$(['sx','sy','sz'][i]).value=vals[i]??'';
 $('cal-confirm').checked=calibrated;$('manual-c').value=f.manualC||1;$('manual-order').value=f.manualOrder||'CZ';
 ui.z.max=D()-1;ui.z.value=z;ui.zoom.value=1;source.width=W();source.height=H();setCalNote();updateChannelOptions();loadSettings();updateAll(fit);
 status('T'+timeIndex+' の画像です。核番号・親子関係を編集できます。');
}
const natural=new Intl.Collator(undefined,{numeric:true,sensitivity:'base'});
function fileList(files){return Array.from(files).filter(f=>/\.tiff?$/i.test(f.name)).sort((a,b)=>natural.compare(a.name,b.name))}
async function readStack(file){let b=await file.arrayBuffer();return Tiff.read(b,p=>progress(p,'TIFFを読み込み中 '+Math.round(p*100)+'%'))}
function loadedBytes(omit=-1){let n=0;for(let i=0;i<frames.length;i++)if(i!==omit)for(const c of frames[i].channels||[])n+=c.raw.byteLength;return n}
function checkMemory(t,omit=-1){if(loadedBytes(omit)+t.channels.reduce((s,c)=>s+c.byteLength,0)>650*1024*1024)throw Error('読み込み済み画像の合計が650 MiBを超えます。ROIを小さくして別シリーズを作成してください。')}
async function openSeries(files,append=false){
 if(busy||playing||batching||draft)return;const ff=fileList(files);if(!ff.length){error('TIFFファイルを選択してください。');return}
 if(pageMode==='single'&&ff.length>1){error('複数時点のTIFFは「時系列 · 3Dアニメーション」タブで開いてください。');return}
 if(ff.length+(append?frames.length:0)>60){error('1シリーズは最大60時点です。');return}
 if(append&&dataset){saveFrame();const start=frames.length;frames.push(...ff.map(file=>({name:file.name,file})));refreshTimeline();await goFrame(start);return}
 if(dataset&&(hasEdits()||frames.length>1)&&!confirm('現在の時系列・編集を破棄して新しいシリーズを開きますか？'))return;
 error('');toggleBusy(true);progress(0,'最初のTIFFを読み込んでいます');
 try{const t=await readStack(ff[0]);resetMitosis();resetLineageStyle();sharedSpacing=null;frames=ff.map(file=>({name:file.name,file}));timeIndex=0;$('time-aligned').checked=false;$('sample-type').value='unknown';install(t,ff[0].name);saveFrame();toggleBusy(false);hideProgress();await runSegment(true)}
 catch(e){error('読み込みに失敗しました：'+e.message)}
 finally{toggleBusy(false);hideProgress();refreshTimeline()}
}
async function goFrame(i,{auto=true,internal=false}={}){
 i=Number(i);if(!Number.isInteger(i)||i<0||i>=frames.length||busy||playing||draft||batching&&!internal)return false;
 saveFrame();if(i===timeIndex&&dataset&&frames[i].dataset)return true;
 const target=frames[i],prev=frames[timeIndex],oldIndex=timeIndex;error('');
 if(target.dataset){timeIndex=i;restoreFrame(target,false);return true}
 toggleBusy(true);progress(0,'T'+i+' を読み込んでいます');
 try{
  const t=await readStack(target.file);checkMemory(t,i);
  timeIndex=i;install(t,target.name);
  if(prev?.dataset){
   active=Math.min(prev.active||0,channels.length-1);ui.channel.value=active;
   // Carry analysis settings to the next frame for an initial trial, not confirmed physical calibration.
   for(const c of channels){const old=prev.channels[c.index];if(old){c.settings={...old.settings};const st=c.stats;c.settings.threshold=Math.min(st.max,Math.max(st.min,c.settings.threshold))}}
   const old=prev.calInputs||prev.spacing;for(let k=0;k<3;k++)if(!t.spacing[k]&&old[k])$(['sx','sy','sz'][k]).value=old[k];
   if(!t.spacing.every(v=>v>0)){$('cal-confirm').checked=false;calibrated=false;setCalNote()}
   loadSettings();updateAll(false);
  }
  if(sharedSpacing){spacing=sharedSpacing.slice();calibrated=true;for(let k=0;k<3;k++)$(['sx','sy','sz'][k]).value=spacing[k];$('cal-confirm').checked=true;setCalNote();updateAll(false)}
  toggleBusy(false);hideProgress();if(auto)await runSegment(true);saveFrame();return true;
 }catch(e){error('T'+i+' の読み込み失敗：'+e.message);timeIndex=oldIndex;if(prev?.dataset)restoreFrame(prev,false);return false}
 finally{toggleBusy(false);hideProgress();refreshTimeline()}
}
$('add-files').addEventListener('change',()=>{const fs=Array.from($('add-files').files);$('add-files').value='';openSeries(fs,true)});
$('time-select').addEventListener('change',()=>goFrame(Number($('time-select').value)));
$('time-slider').addEventListener('input',()=>{if(!busy&&!playing&&!batching)goFrame(Number($('time-slider').value))});
$('time-prev').addEventListener('click',()=>goFrame(timeIndex-1));$('time-next').addEventListener('click',()=>goFrame(timeIndex+1));
$('time-aligned').addEventListener('change',()=>refreshTrackEditor(cur()?.result?.regions.get(selected)));
$('time-interval').addEventListener('input',()=>{updateTimeText(Math.max(0,timeIndex));refreshLineageGraph()});
$('batch-segment').addEventListener('click',async()=>{
 if(busy||playing||batching||draft||!dataset)return;
 let cfg;try{cfg=cfgFromInputs()}catch(e){error(e.message);return}
 if(!confirm('C'+(active+1)+' の未解析時点を、現在の閾値・分割条件で一括解析します。解析済み時点は変更しません。続けますか？'))return;
 const origin=timeIndex,channel=active;batching=true;refreshControls();let done=0;
 try{for(let i=0;i<frames.length;i++){if(!await goFrame(i,{auto:false,internal:true}))break;if(channel>=channels.length){error('T'+i+' には該当チャンネルがありません。');break}active=channel;ui.channel.value=active;clearSelection();loadSettings();
   if(!cur().result){cur().settings={...cfg};loadSettings();await runSegment(true);if(!cur().result)break;done++}
   saveFrame();
 }}finally{batching=false;if(origin!==timeIndex)await goFrame(origin,{auto:false});refreshControls();refreshTimeline();status('一括解析終了：'+done+' 時点を新規解析しました。')}
});
function prevCandidates(r){
 if(!r||timeIndex<1)return [];
 const prev=frames[timeIndex-1],c=prev?.channels?.[active],orig=cur()?.result?.regions.get(selected);if(!c?.result)return [];
 const knownUnits=calibrated&&prev.calibrated&&$('time-aligned').checked;
 const candidates=[...c.result.regions.values()].filter(q=>q.track).map(q=>({q,dist:knownUnits?Math.hypot(...q.metrics.um.map((v,k)=>v-orig.metrics.um[k])):null}));
 return candidates.sort((a,b)=>knownUnits?a.dist-b.dist:a.q.track-b.q.track);
}
function refreshTrackControls(){
 const r=cur()?.result?.regions.get(selected),can=!!dataset&&!busy&&!playing&&!batching&&!draft,candidates=prevCandidates(r);
 for(const id of ['nucleus-id','track-assign','track-new','region-color','color-apply','phase-select','phase-apply','phase-pair'])$(id).disabled=!can||!r;
 $('track-same').textContent=sampleType()==='fixed'?'対応する核（仮説）':'同じ核（移動）';$('track-clear').disabled=!can||!r?.track;$('track-all').disabled=!can||!cur()?.result?.regions.size;
 for(const id of ['track-previous','track-same','track-daughter'])$(id).disabled=!can||!r||!candidates.length;refreshSuggestControls();
}
function refreshTrackEditor(r){
 $('phase-select').value=AtlasMitosis.normPhase(r?.phase);$('phase-source').textContent=r?AtlasMitosis.sourceLabel(r.phaseSource):'';
 $('nucleus-id').value=r?.track||'';if(r)$('region-color').value=AtlasTrack.hex(r.color);
 const box=$('track-previous'),prior=box.value;box.replaceChildren();
 const empty=document.createElement('option');empty.value='';empty.textContent='前時点の番号付き核を選択';box.append(empty);
 const cand=prevCandidates(r);for(const {q,dist} of cand){const o=document.createElement('option');o.value=q.track;o.textContent='N'+q.track+(q.name?' · '+q.name:'')+(dist!==null?' · '+dist.toFixed(2)+' µm':'');box.append(o)}
 box.value=cand.some(o=>String(o.q.track)===String(prior))?prior:'';
 $('track-info').textContent=r?(r.track?'N'+r.track+(r.parent?' ← 親 N'+r.parent:'')+' ／ ':'番号未登録 ／ ')+(cand.length?'前時点の核を選択して移動・分裂を登録。':'前時点に番号付き核がない場合は新規番号を登録。'):'領域を選択して番号・色を登録してください。';
 refreshTrackControls();
 resetSuggestions();if(pageMode==='single')$('track-info').textContent=r?'核番号・色を登録できます。':'領域を選択して核番号・色を登録します。';
}
function refreshLineageStatus(){
 if(!dataset||timeIndex<0){$('lineage-status').textContent='';return}
 const obs=observations(),v=AtlasTrack.validate(obs);
 $('lineage-status').textContent=v.errors.length?'対応要確認：'+v.errors.slice(0,5).join(' ｜ '):v.incomplete.length?'娘核が1個だけ登録された分裂：'+v.incomplete.join(', ')+'（2個目の登録を確認）':obs.filter(o=>o.track).length+' 個の時点別核番号を登録済み。';
 $('lineage-status').classList.toggle('lineage-warning',!!(v.errors.length||v.incomplete.length));
}
function assignTrack(id,parent=0,copy=true){
 if(busy||playing||batching||draft)return;const r=cur()?.result?.regions.get(selected);if(!r)return;
 try{
  const obs=observations(),o=obs.find(o=>o.frame===timeIndex&&o.channel===active&&o.id===r.id);AtlasTrack.checkAssign(obs,o,id,parent);
  const ancestor=obs.find(o=>o.track===id&&o.frame!==timeIndex);
  transaction([r],[{...r,track:id,parent,color:copy&&ancestor?ancestor.color.slice():r.color}]);error('');status('R'+r.id+' を N'+id+(parent?'（親 N'+parent+'）':'')+' として登録しました。');updateAll(false)
 }catch(e){error(e.message)}
}
$('track-assign').addEventListener('click',()=>{const id=Number($('nucleus-id').value),r=cur()?.result?.regions.get(selected);assignTrack(id,r?.track===id?r.parent||0:0)});
$('track-new').addEventListener('click',()=>{try{assignTrack(AtlasTrack.nextId(observations()),0)}catch(e){error(e.message)}});
$('track-clear').addEventListener('click',()=>{const r=cur()?.result?.regions.get(selected);if(!r||busy||playing||draft)return;transaction([r],[{...r,track:0,parent:0}]);status('核番号を解除しました。');updateAll(false)});
$('track-all').addEventListener('click',()=>{if(busy||playing||draft||!cur()?.result)return;try{let n=AtlasTrack.nextId(observations());const old=[...cur().result.regions.values()].filter(r=>!r.track),next=old.map(r=>({...r,track:n++,parent:0}));if(next.length){transaction(old,next);status(next.length+' 領域に新規核番号を付けました。');updateAll(false)}}catch(e){error(e.message)}});
$('track-same').addEventListener('click',()=>{const id=Number($('track-previous').value);if(!id){error('前時点の核を選択してください。');return}assignTrack(id,0)});
$('track-daughter').addEventListener('click',()=>{const par=Number($('track-previous').value);if(!par){error('前時点の親核を選択してください。');return}try{assignTrack(AtlasTrack.nextId(observations()),par,false)}catch(e){error(e.message)}});
$('color-apply').addEventListener('click',()=>{
 const r=cur()?.result?.regions.get(selected);if(!r||busy||playing||draft)return;
 try{const col=AtlasTrack.rgb($('region-color').value);if(!r.track){transaction([r],[{...r,color:col}])}else{
   saveFrame();for(const f of frames)for(const c of f.channels||[])if(c.result){const old=[...c.result.regions.values()].filter(a=>a.track===r.track);if(!old.length)continue;for(const a of old)c.result.regions.set(a.id,{...a,color:col.slice()});c.result.history.push({old,added:old.map(a=>a.id)});if(c.result.history.length>20)c.result.history.shift()}
  }status('ラベル色を変更しました。番号付き核は同じ番号の全時点に適用されます。');updateAll(false)
 }catch(e){error(e.message)}
});
function drawNumbers(ppu){
 const el=$('model-labels');el.replaceChildren();if(!$('show-numbers').checked||!displayLabels.length)return;
 const rect=renderer.canvas.getBoundingClientRect(),m=renderer.mat(),center=renderer.center;
 for(const p of displayLabels){if(!p.name.startsWith('N')&&!(p.region&&p.region===cur()?.result?.regions.get(selected)))continue;const [x,y,z]=p.center.map((v,i)=>v-center[i]),px=rect.width/2+ppu*(m[0]*x+m[3]*y+m[6]*z),py=rect.height/2-ppu*(m[1]*x+m[4]*y+m[7]*z);if(px<0||py<0||px>rect.width||py>rect.height)continue;
  const tag=document.createElement('span');tag.className='model-number'+(!playing&&$('highlight-selected').checked&&p.region&&p.region===cur()?.result?.regions.get(selected)?' selected':'');tag.textContent=p.name;tag.style.left=px+'px';tag.style.top=py+'px';tag.style.borderColor=AtlasTrack.hex(p.color);el.append(tag)}
}
$('show-numbers').addEventListener('change',()=>{drawSlice();renderer.schedule()});
function visibleTimeChannels(){return channels.filter(c=>c.visible&&c.result).map(c=>c.index)}
function readySeries(chs,needAlignment){
 if(!chs.length)throw Error('表示する解析済みチャンネルを選択してください。');
 if(frames.length<2||frames.some(f=>!f.dataset||chs.some(c=>!f.channels[c]?.result)))throw Error('表示中のチャンネルを全時点で解析してください。「未解析時点を一括解析」も使えます。');
 if(needAlignment&&(!$('time-aligned').checked||frames.some(f=>!f.calibrated)))throw Error('補間・時系列書き出しには全時点の校正値と座標系・向きの確認が必要です。');
 const obs=observations().filter(o=>chs.includes(o.channel)),v=AtlasTrack.validate(obs);if(v.errors.length)throw Error(v.errors.join(' / '));return frames.map((_,i)=>obs.filter(o=>o.frame===i))
}
function fitSeries(byFrame){
 const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity];
 for(const a of byFrame)for(const o of a){const v=o.region.mesh.v;for(let i=0;i<v.length;i++){let k=i%3;lo[k]=Math.min(lo[k],v[i]);hi[k]=Math.max(hi[k],v[i])}}
 if(lo.every(Number.isFinite)){renderer.center=lo.map((v,i)=>(v+hi[i])/2);renderer.radius=Math.max(.01,Math.hypot(...lo.map((v,i)=>(hi[i]-v)/2)));renderer.setZoom(1)}
}
function stopPlayback(){
 if(!playing)return;playing=false;clearInterval(playTimer);playTimer=null;timeIndex=Math.min(frames.length-1,Math.floor(playPos+1e-6));restoreFrame(frames[timeIndex],false);refreshControls();refreshTimeline();$('demo').disabled=false;$('time-demo').disabled=false;$('mitosis-demo').disabled=false;ui.file.disabled=false;status('再生を停止しました。実測時点 T'+timeIndex+' を編集中です。')
}
function play(){if(draft)return;
 if(playing){stopPlayback();return}if(busy||batching||!dataset)return;
 try{interval();const smooth=$('time-mode').value==='smooth',chs=visibleTimeChannels(),byFrame=readySeries(chs,smooth);saveFrame();const model=mitosisModel();fitSeries(byFrame);
  const stepMs=Number($('time-speed').value)||1000,start=timeIndex===frames.length-1?0:timeIndex,started=performance.now();playing=true;playPos=start;let last=-1;
  refreshControls();$('demo').disabled=true;$('time-demo').disabled=true;$('mitosis-demo').disabled=true;ui.file.disabled=true;$('time-note').textContent=smooth?'模式球による補間再生中（分裂時刻は実測ではありません）。左の断面は停止後に更新します。':'実測形状の時点切替再生中。左の断面は停止後に更新します。';
  const tick=()=>{if(!playing)return;playPos=Math.min(frames.length-1,(performance.now()-started)/stepMs+start);const i=Math.floor(playPos+1e-7),u=playPos-i;
   if(smooth||i!==last){const corrected=smooth&&$('phase-correct').checked,shown=smooth?(corrected?AtlasMitosis.sample(byFrame[i],byFrame[i+1],u,model,playPos):AtlasTrack.sample(byFrame[i],byFrame[i+1],u)):byFrame[i];const geometry=smooth?shown.map(o=>({mesh:corrected?AtlasMitosis.ellipsoid(o):AtlasTrack.sphere(o.center,o.radius),color:o.color})):shown.map(o=>o.region);displayLabels=shown.map(o=>({name:displayName(o,model,playPos,corrected),center:o.center,color:o.color}));renderer.setModels(geometry,false);$('model-count').textContent=geometry.length+' 領域 · '+(corrected?'分裂期補正（模式）':smooth?'模式球':'実測')+' T'+i;last=i;}
   renderCellCount(model,i,model.byFrame?.[i]||byFrame[i]);
   updateTimeText(smooth?playPos:i);if(playPos===frames.length-1&&performance.now()-started>(frames.length-1-start)*stepMs+stepMs*.6)stopPlayback()
  };tick();playTimer=setInterval(tick,smooth?80:100);
 }catch(e){error(e.message)}
}
$('time-play').addEventListener('click',play);
$('series-export').addEventListener('click',()=>{
 if(busy||playing||batching||draft)return;
 try{const mins=interval(),chs=visibleTimeChannels();readySeries(chs,true);const flip=$('export-flip').checked&&$('flipz').checked,data=AtlasTrack.serialize(frames,mins,flip,chs),corrected=AtlasMitosis.exportData(data,mitosisSettings()),model=corrected.model;data.sample_type=sampleType();data.correspondence_notice=sampleType()==='live'?'Manual identity correspondence in one live specimen.':'Cross-sample or unspecified correspondence; interpolation is schematic, not observed movement.';data.preferred_mode=$('time-mode').value==='smooth'?($('phase-correct').checked?'PHASE':'SMOOTH'):'MEASURED';
  const lineage=AtlasLineage.layout(observations().filter(o=>chs.includes(o.channel)),frames.length,mins,null,lineageStyle);const entries=[['lineage.svg',AtlasLineage.svg(lineage)],['timeline.json',JSON.stringify(data)],['tracks.csv',AtlasTrack.csv(frames,mins,chs,o=>AtlasMitosis.cellId(model,o,o.frame),sampleType())],['cell_counts.csv',AtlasMitosis.countCSV(data.frames.map(f=>f.observations),mins,model,chs)],['blender_animation.py',$('blender-code').textContent],['README.txt','Ciona 4D Atlas — Timeline export\n\n1. Extract all files into one folder.\n2. Blender > Scripting > Text Editor > Open blender_animation.py.\n3. If required, edit DATA_PATH to the full timeline.json path. Run Script. Press Space to play.\n4. Three collections: measured surfaces, basic spherical interpolation, and mitotic phase correction (schematic ellipsoids, not measured chromosome shapes).\nCell counts are user-defined conventions; phase candidates and interpolated stages are not measured. Toggle collection visibility in Outliner, or set MODE before running.\n\nFrame step: 24; change FRAME_STEP in script if desired. One unit = micrometer when calibrated. Nucleus IDs and parent IDs are explicit user annotations; lineage.svg shows registered observations. sample_type in timeline.json distinguishes live and fixed samples; fixed-sample interpolation is schematic, not physical motion; exposed CSV uses original image coordinates.\n']];
  const zip=AtlasExport.zip(entries),url=URL.createObjectURL(zip),a=document.createElement('a');a.href=url;a.download='Ciona_4D_Atlas_timeline.zip';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);status('時系列ZIPを保存しました（実測メッシュ・補間・核番号・Blenderスクリプト）。');error('');
 }catch(e){error('時系列書き出し：'+e.message)}
});
async function launchTimelineDemo(mitotic=false){
 if(pageMode!=='timeline'&&!busy&&!playing&&!batching&&!draft)switchWorkspace('timeline');
 if(busy||playing||batching||draft)return;if(dataset&&hasEdits()&&!confirm('現在の時系列・編集を破棄して時系列デモを開きますか？'))return;
 error('');toggleBusy(true);const width=72,height=60,depth=22,spacingDemo=[.5,.5,1];let spots=[
  [[1,20,22,9,5],[2,45,41,12,5],[3,46,15,10,4]],
  [[1,25,24,9,5],[2,43,39,12,5],[3,46,17,10,4]],
  [[4,20,26,9,4,1],[5,32,28,10,4,1],[2,40,37,12,5],[3,46,19,10,4]],
  [[4,17,29,10,4],[5,35,30,11,4],[2,43,42,12,5],[3,48,22,10,4]]
 ];
 if(mitotic){spots=[[[1,17,20,9,5],[2,47,42,12,5],[3,46,14,10,4]],...spots,[[4,14,30,10,4],[5,38,30,11,4],[2,43,44,12,5],[3,50,23,10,4]]];}
 resetMitosis();resetLineageStyle();if(mitotic){$('phase-correct').checked=true;$('time-mode').value='smooth';}
 sharedSpacing=null;frames=[];timeIndex=-1;$('time-aligned').checked=true;$('sample-type').value='live';$('time-interval').value=10;
 try{for(let t=0;t<spots.length;t++){const raw=new Uint16Array(width*height*depth);
   for(let z=0;z<depth;z++)for(let y=0;y<height;y++)for(let x=0;x<width;x++){let val=20;for(const [,cx,cy,cz,r] of spots[t]){const d=((x-cx)/r)**2+((y-cy)/r)**2+((z-cz)/(r*.65))**2;val+=d<1?1400:0}raw[(z*height+y)*width+x]=val}
   const name='Synthetic_T'+String(t).padStart(2,'0'),dt={width,height,depth,channels:[raw],bits:16,type:'Synthetic timeline',spacing:spacingDemo,note:['合成画像（実際の生物試料ではありません）'],forceManual:false};
   frames.push({name});timeIndex=t;install(dt,name);cur().settings={threshold:500,sigmaXY:.35,sigmaZ:.25,minVox:20,split:0,seedGap:2.1};loadSettings();toggleBusy(false);await runSegment(true);toggleBusy(true);
   const palette={1:'#f7b95b',2:'#6dd8db',3:'#a88bf3',4:'#f48c8a',5:'#8bdb92'};for(const r of cur().result.regions.values()){const a=spots[t].slice().sort((s,b)=>Math.hypot(...r.metrics.center.map((v,k)=>v-s[k+1]))-Math.hypot(...r.metrics.center.map((v,k)=>v-b[k+1])))[0];r.track=a[0];r.parent=a[5]||0;r.color=AtlasTrack.rgb(palette[a[0]]);r.name='demo N'+a[0];if(mitotic){r.phase=[1,4,5].includes(a[0])?['interphase','prophase','metaphase','anaphase','telophase','interphase'][t]:'interphase';r.phaseSource='manual'}}
   saveFrame();progress((t+1)/spots.length,'時系列デモを作成中');}
  timeIndex=0;restoreFrame(frames[0],true);status(mitotic?'分裂期デモ：0〜50分、20分中期、30分後期、40分終期、50分間期。':'時系列デモ：N1 が 10〜20分の間に N4 / N5 へ分裂。N2 / N3 は移動します。');
 }catch(e){error('デモ作成失敗：'+e.message)}
 finally{toggleBusy(false);hideProgress();updateAll(true)}
}
$('time-demo').addEventListener('click',()=>launchTimelineDemo(false));
$('mitosis-demo').addEventListener('click',()=>launchTimelineDemo(true));

$('cal-all').addEventListener('click',()=>{
 if(!dataset||busy||playing||batching||!calibrated)return;
 if(!confirm('撮影条件が本当に同一の場合にのみ、確認済みの X/Y/Z 校正値を未読込を含む全時点に適用します。既存の校正を上書きします。続けますか？'))return;
 saveFrame();sharedSpacing=spacing.slice();try{for(const f of frames)if(f.dataset){
   const ratio=sharedSpacing.map((v,i)=>v/f.spacing[i]),seen=new Set();
   for(const c of f.channels)if(c.result)for(const r of [...c.result.regions.values(),...c.result.history.flatMap(h=>h.old)]){if(seen.has(r))continue;seen.add(r); // History metadata edits can share geometry: guard mesh objects too.
    if(!seen.has(r.mesh)){seen.add(r.mesh);for(let k=0;k<r.mesh.v.length;k++)r.mesh.v[k]*=ratio[k%3]}
    r.metrics=Core.metrics(r.vox,f.dataset.width,f.dataset.height,f.dataset.depth,sharedSpacing)}
   f.spacing=sharedSpacing.slice();f.calibrated=true;f.calInputs=sharedSpacing.slice();
  }restoreFrame(frames[timeIndex],true);status('確認済み校正を全時点に適用しました。');
 }catch(e){error(e.message)}
});
function downloadArtifact(text,name,type='application/json'){const blob=new Blob([text],{type}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)}
$('project-save').addEventListener('click',()=>{
 if(busy||playing||batching||draft||!dataset)return;
 try{saveFrame();const doc=AtlasProject.pack(frames,interval(),$('time-aligned').checked,$('flipz').checked,sharedSpacing,mitosisSettings(),sampleType(),lineageStyle);downloadArtifact(JSON.stringify(doc),'Ciona_4D_Atlas_edit_project.json');status('編集プロジェクトを保存しました。復元するときは元のTIFFを同じ順番で開いてください。');error('')}catch(e){error('プロジェクト保存：'+e.message)}
});
$('project-load').addEventListener('change',async()=>{
 const file=$('project-load').files?.[0];$('project-load').value='';if(!file||!dataset||busy||playing||batching||draft)return;
 if(!confirm('読み込んだTIFF系列の編集状態を、保存したプロジェクトで置き換えますか？'))return;
 saveFrame();toggleBusy(true);progress(0,'プロジェクトを確認しています');error('');
 try{
  const doc=JSON.parse(await file.text());AtlasProject.checkHeader(doc,frames);
  const staged=[];let bytes=0;
  for(let i=0;i<frames.length;i++){
   const f=frames[i],saved=doc.frames[i];progress(i/frames.length,'T'+i+' の編集を復元中');
   let dt=f.dataset;if(!dt){const t=await readStack(f.file);dt={...t,name:f.name,original:t.forceManual?t.channels[0]:null,originalDepth:t.forceManual?t.depth:0}}
   // Reconstruct the same manual page layout if necessary, without replacing source image bytes.
   let arr=dt.channels;if(f.channels?.length===saved.shape[3]&&dt.depth===saved.shape[2])arr=f.channels.map(c=>c.raw);
   else if(dt.forceManual&&dt.original&&dt.originalDepth===saved.shape[2]*saved.shape[3]){
    const Z=saved.shape[2],C=saved.shape[3],N=dt.width*dt.height,raw=dt.original,order=saved.manualOrder;
    arr=Array.from({length:C},()=>new raw.constructor(Z*N));for(let j=0;j<dt.originalDepth;j++){const c=order==='CZ'?j%C:Math.floor(j/Z),zz=order==='CZ'?Math.floor(j/C):j%Z;arr[c].set(raw.subarray(j*N,(j+1)*N),zz*N)}dt={...dt,depth:Z,channels:arr}
   }
   if(dt.width!==saved.shape[0]||dt.height!==saved.shape[1]||dt.depth!==saved.shape[2]||arr.length!==saved.shape[3])throw Error('T'+i+' の画像寸法・C/Zが保存時と不一致です。');
   bytes+=arr.reduce((s,a)=>s+a.byteLength,0);if(bytes>650*1024*1024)throw Error('合計画像サイズが上限を超えています。');
   const cs=createChannels(arr);
   for(let c=0;c<cs.length;c++){const sc=saved.channels[c];cs[c].settings={...sc.settings};cs[c].visible=sc.visible;
    if(sc.regions!==null)cs[c].result=await AtlasProject.restore(sc,dt.width,dt.height,dt.depth,saved.spacing,Core);
   }
   staged.push({...f,dataset:{...dt,channels:arr},channels:cs,active:0,z:Math.floor(dt.depth/2),spacing:saved.spacing.slice(),calibrated:saved.calibrated,calInputs:saved.calInputs||saved.spacing,manualC:saved.manualC,manualOrder:saved.manualOrder});
  }
  frames=staged;timeIndex=0;sharedSpacing=doc.shared_spacing||null;applyMitosisSettings(doc.mitosis);setLineageStyle(doc.lineage_style);$('time-interval').value=doc.interval_minutes;$('time-aligned').checked=doc.aligned;$('sample-type').value=['live','fixed'].includes(doc.sample_type)?doc.sample_type:'unknown';$('flipz').checked=doc.flip_z;renderer.setFlip(doc.flip_z);restoreFrame(frames[0],true);status('編集プロジェクトを復元しました。核番号・親子・色・領域マスクを再編集できます。');
 }catch(e){error('プロジェクト復元：'+e.message)}
 finally{toggleBusy(false);hideProgress();refreshTimeline()}
});

/* Separate in-memory workspaces, not two copies of the image data within a tab. */
function setPageChrome(page){
 pageMode=page;$('main-page').className=page==='single'?'single-mode':'timeline-mode';
 for(const [id,p] of [['tab-single','single'],['tab-timeline','timeline']]){$(id).classList.toggle('active',p===page);$(id).setAttribute('aria-pressed',String(p===page))}
 ui.file.multiple=page==='timeline';$('drop-title').textContent=page==='single'?'Confocal TIFFをここにドロップ（1時点）':'Confocal TIFFをここにドロップ（複数時点・ファイル名順）';
}
function switchWorkspace(page){
 if(page===pageMode||busy||playing||batching||draft)return;
 saveFrame();workspaces[pageMode]={frames,timeIndex,sharedSpacing,mitosis:mitosisSettings(),lineageStyle:AtlasLineage.normalizeStyle(lineageStyle),interval:$('time-interval').value,speed:$('time-speed').value,timeMode:$('time-mode').value,aligned:$('time-aligned').checked,sampleType:sampleType(),flip:$('flipz').checked,exportFlip:$('export-flip').checked,showNumbers:$('show-numbers').checked,showCells:$('show-cell-id').checked,highlight:$('highlight-selected').checked,overlay:$('overlay').checked};
 setPageChrome(page);const w=workspaces[page];delete workspaces[page];frames=w?.frames||[];timeIndex=w?.timeIndex??-1;sharedSpacing=w?.sharedSpacing||null;
 applyMitosisSettings(w?.mitosis);setLineageStyle(w?.lineageStyle);$('time-interval').value=w?.interval||10;$('time-speed').value=w?.speed||1000;$('time-mode').value=w?.timeMode||'measured';$('time-aligned').checked=!!w?.aligned;$('sample-type').value=w?.sampleType||'unknown';$('flipz').checked=w?.flip??true;renderer.setFlip($('flipz').checked);$('export-flip').checked=!!w?.exportFlip;$('show-numbers').checked=w?.showNumbers??true;$('show-cell-id').checked=w?.showCells??true;$('highlight-selected').checked=w?.highlight??true;$('overlay').checked=w?.overlay??true;
 error('');if(timeIndex>=0&&frames[timeIndex]?.dataset){restoreFrame(frames[timeIndex],true);return}
 dataset=null;channels=[];active=0;calibrated=false;spacing=[1,1,1];z=0;clearSelection();mode='select';source.width=1;source.height=1;
 $('filename').textContent='画像未読み込み';$('dimensions').textContent='';$('format').textContent='';$('load-note').textContent='';$('sx').value='';$('sy').value='';$('sz').value='';$('cal-confirm').checked=false;$('cal-note').textContent='数値未確認の体積は定量値として出力しません。';$('slice-empty').hidden=false;$('slice-meta').textContent='—';$('ztext').textContent='—';$('scale2').hidden=true;$('model-empty').hidden=false;ui.z.max=0;ui.z.value=0;updateChannelOptions();updateAll(false);status(page==='single'?'単一TIFFから3Dモデルを作成します。':'時点ごとのTIFFを読み込み、時系列を作成します。');
}
$('tab-single').addEventListener('click',()=>switchWorkspace('single'));
$('tab-timeline').addEventListener('click',()=>switchWorkspace('timeline'));

function mitosisSettings(){return AtlasMitosis.settings({enabled:$('phase-correct').checked,rule:$('cell-rule').value,overrides:mitosisOverrides})}
function applyMitosisSettings(x){const s=AtlasMitosis.settings(x);mitosisOverrides={...s.overrides};$('phase-correct').checked=s.enabled;$('cell-rule').value=s.rule}
function resetMitosis(){applyMitosisSettings(null)}
function mitosisModel(){const obs=observations(),m=AtlasMitosis.build(obs,mitosisSettings());m.byFrame=frames.map(()=>[]);for(const o of obs)m.byFrame[o.frame].push(o);return m}
function displayName(o,model,t,phase=false){const id=o.track?'N'+o.track:'R'+o.id;if(!o.track||!model||model.invalid)return id;let name=id;if($('show-cell-id').checked)name+=' · '+AtlasMitosis.cellId(model,o,t);if(phase&&o.phase&&o.phase!=='unknown')name+=' · '+AtlasMitosis.PHASES[o.phase]+(o.phaseSource==='interpolated'?'*':o.phaseSource==='auto'?'?':'');return name}
function renderCellCount(model,t,obs){
 if(pageMode!=='timeline'||!dataset){$('cell-count').textContent='解析チャンネルの細胞数：—';return}
 const c=cur();if(!c?.result&&!playing){$('cell-count').textContent='C'+(active+1)+'：未解析';return}
 if(model.invalid){$('cell-count').textContent='C'+(active+1)+'：系譜を確認してください';return}
 const z=AtlasMitosis.counts(model,obs,t,active);$('cell-count').textContent='C'+(active+1)+' · 核領域 '+z.regions+' ／ 定義上の細胞 '+z.definedCells+(z.unresolved?'（未確定あり）':z.provisional?'（自動候補を含む）':'');
}
function refreshMitosisButtons(){
 const blocked=busy||batching||playing||!!draft||!dataset,sel=$('division-select').value;
 $('division-select').disabled=blocked||!$('division-select').children.length||$('division-select').children.length===1;
 for(const id of ['division-at','division-set','division-clear'])$(id).disabled=blocked||!sel;
}
function refreshDivisionInfo(m){
 const id=Number($('division-select').value),e=m.byParent.get(id);
 if(!e){$('division-at').value='';$('division-info').textContent='核領域数とは別に、登録した親子関係と分裂期を使って集計します。未登録領域は暫定的に1領域＝1細胞。';refreshMitosisButtons();return}
 $('division-at').min=e.first;$('division-at').max=Math.max(0,frames.length-1);$('division-at').value=mitosisOverrides[id]??'';
 let mins;try{mins=interval()}catch{mins=null}const when=e.release===null?'未確定（暫定1細胞）':'T'+e.release+'（'+(mins===null?'':e.release*mins+'分・')+e.basis+'）';
 $('division-info').textContent='N'+e.parent+' → '+e.childIds.map(x=>'N'+x).join(' + ')+' ／ 娘核初出 T'+e.first+' ／ 2細胞と数え始める時点：'+when;refreshMitosisButtons();
}
function refreshMitosisUI(){
 if(playing)return;
 if(!dataset||pageMode!=='timeline'){$('cell-count').textContent='解析チャンネルの細胞数：—';$('phase-warning').textContent='';$('division-select').replaceChildren(document.createElement('option'));$('division-select').value='';refreshDivisionInfo({byParent:new Map()});return}
 const m=mitosisModel(),sel=$('division-select'),prior=sel.value;sel.replaceChildren();const empty=document.createElement('option');empty.value='';empty.textContent='分裂を選択';sel.append(empty);
 for(const e of m.events){const o=document.createElement('option');o.value=e.parent;o.textContent='N'+e.parent+' → '+e.childIds.map(x=>'N'+x).join(' + ');sel.append(o)}
 const current=cur()?.result?.regions.get(selected),activeEvent=current?AtlasMitosis.eventFor(m,{track:current.track,phase:current.phase,frame:timeIndex}):null;
 sel.value=m.byParent.has(Number(prior))?prior:activeEvent?String(activeEvent.parent):'';
 renderCellCount(m,timeIndex,m.byFrame[timeIndex]||[]);
 $('phase-warning').textContent=m.warnings.length?m.warnings.slice(0,3).join(' ｜ ')+(m.warnings.length>3?' ほか '+(m.warnings.length-3)+' 件':''):'補正は模式的。細胞数は選択チャンネルの定義上の集計。';
 refreshDivisionInfo(m);
}
function changeMitosisSettings(){refresh3D(false);refreshList();refreshTimeline()}
$('cell-rule').addEventListener('change',changeMitosisSettings);
$('phase-correct').addEventListener('change',()=>{if($('phase-correct').checked&&!playing)$('time-mode').value='smooth';if(!playing)refreshMitosisUI()});
$('show-cell-id').addEventListener('change',()=>{if(!playing)refresh3D(false)});
$('division-select').addEventListener('change',()=>refreshDivisionInfo(mitosisModel()));
$('division-set').addEventListener('click',()=>{try{const id=Number($('division-select').value),e=mitosisModel().byParent.get(id),t=Number($('division-at').value);if(!e||$('division-at').value===''||!Number.isInteger(t)||t<e.first||t>=frames.length)throw Error('娘核初出時点から最終時点までの整数 T を指定してください。');mitosisOverrides[id]=t;changeMitosisSettings();status('N'+id+' の個別の2細胞開始時点を T'+t+' に設定しました。');error('')}catch(e){error(e.message)}});
$('division-clear').addEventListener('click',()=>{delete mitosisOverrides[Number($('division-select').value)];changeMitosisSettings();status('全体の細胞数ルールに戻しました。')});
$('phase-apply').addEventListener('click',()=>{
 if(busy||playing||batching||pageMode!=='timeline')return;const r=cur()?.result?.regions.get(selected);if(!r)return;
 const phase=AtlasMitosis.normPhase($('phase-select').value),m=mitosisModel(),e=m.byChild.get(r.track),old=[r];
 if($('phase-pair').checked&&e){for(const q of cur().result.regions.values())if(q.id!==r.id&&e.childIds.includes(q.track))old.push(q)}
 transaction(old,old.map(q=>({...q,phase,phaseSource:'manual'})));status(AtlasMitosis.phaseLabel(phase,'manual')+'を'+old.length+'領域に手動登録しました。');updateAll(false);
});
$('phase-auto').addEventListener('click',()=>{
 if(busy||playing||batching||pageMode!=='timeline')return;const m=mitosisModel();if(m.invalid){error('先に系譜の矛盾を修正してください。');return}
 const obs=m.byFrame.flat(),proposals=AtlasMitosis.suggest(obs,m);if(!proposals.length){status('両娘核を登録済みの分裂に、自動候補を登録できる時点がありません。');return}
 if(!confirm('登録済み親子と時点順から分裂期を仮登録します。これは蛍光画像の分類ではありません。手動設定済みの核を変更しません。続けますか？'))return;
 const groups=new Map();for(const p of proposals){const o=p.o,c=frames[o.frame]?.channels[o.channel];if(!c?.result)continue;const q=c.result.regions.get(o.id);if(!q||q.phaseSource==='manual')continue;let group=groups.get(c.result);if(!group){group=[];groups.set(c.result,group)}group.push({old:q,next:{...q,phase:p.phase,phaseSource:'auto'}})}
 let n=0;for(const [res,g] of groups){for(const {next} of g)res.regions.set(next.id,next);res.history.push({old:g.map(x=>x.old),added:g.map(x=>x.next.id)});if(res.history.length>20)res.history.shift();n+=g.length}
 status(n+' 領域に自動候補を登録しました。手動設定で変更できます。');updateAll(false)
});
