(function(){
'use strict';
const $=id=>document.getElementById(id);
const ui={file:$('file'),drop:$('dropzone'),channel:$('channel'),slice:$('slice'),model:$('model'),z:$('zslider'),zoom:$('slicezoom'),overlay:$('overlay'),bright:$('brightness')};
let dataset=null,channels=[],active=0,spacing=[1,1,1],calibrated=false,z=0,selected=0,mode='select',seed=null,lastMarkers=[],busy=false,worker=null,rejectTask=null,loadToken=0;
let pageMode='single',workspaces={},mitosisOverrides={},sharedSpacing=null,frames=[],timeIndex=-1,playing=false,playTimer=null,playPos=0,displayLabels=[],batching=false;
let sliceZoom=1,pan=[0,0],transform={scale:1,ox:0,oy:0},rowDeleteButtons=[];
const source=document.createElement('canvas'),sourceCtx=source.getContext('2d');
const ctx=ui.slice.getContext('2d');
const regions=c=>c?.result?.regions;
const cur=()=>channels[active];
const W=()=>dataset.width,H=()=>dataset.height,D=()=>dataset.depth;
const allControlIds=['channel','sx','sy','sz','cal-confirm','apply-cal','threshold','threshold-num','sigma-xy','sigma-z','minvox','auto-split','seedgap','segment','overlay','brightness','fit-slice','zminus','zplus','zslider','slicezoom','mode-select','mode-split','mode-merge','cancel-seed','undo','undo-region','rename','cell-name','delete','export','export-flip','manual-c','manual-order','apply-layout'];
const A=[1,.69,.20], B=[.26,.83,.94],channelHues=[345,186,100,38,275,216,15,320];
function hsl(h,s,l){h=((h%360)+360)%360/360;const q=l<.5?l*(1+s):l+s-l*s,p=2*l-q;const hue=t=>{if(t<0)t+=1;if(t>1)t-=1;return t<1/6?p+(q-p)*6*t:t<.5?q:t<2/3?p+(q-p)*(2/3-t)*6:p};return[hue(h+1/3),hue(h),hue(h-1/3)]}
function color(c,id){return hsl(channelHues[c%channelHues.length]+[0,14,-24,25,-13,7,-35,35][(id-1)%8],.68,.52+((id-1)%3)*.075)}
const css=c=>'rgb('+c.map(v=>Math.round(v*255)).join(',')+')';
const fmt=(v,n=2)=>Number.isFinite(v)?v.toFixed(n):'—';
function error(msg){$('error').textContent=msg;$('error').hidden=!msg}
function status(msg){$('edit-status').textContent=msg}
function progress(p,msg,cancel=false){$('progress-wrap').hidden=false;$('progress').value=Math.max(0,Math.min(1,p));$('progress-label').textContent=msg;$('cancel-task').hidden=!cancel}
function hideProgress(){$('progress-wrap').hidden=true}
function toggleBusy(on){busy=on;refreshControls();$('demo').disabled=on||playing||batching||!!draft;$('time-demo').disabled=on||playing||batching||!!draft;$('mitosis-demo').disabled=on||playing||batching||!!draft;ui.file.disabled=on||playing||batching||!!draft;ui.drop.classList.toggle('disabled',on||!!draft)}
function refreshControls(){
 const have=!!dataset,can=have&&!busy&&!playing&&!batching,c=cur(),has=!!c?.result,picked=!!c?.result?.regions.has(selected);
 for(const id of allControlIds)$(id).disabled=!can;
 for(const id of ['mode-select','mode-split','mode-merge'])$(id).disabled=!can||!has;
 $('cancel-seed').disabled=!can||seed===null;$('undo').disabled=$('undo-region').disabled=!can||!c?.result?.history.length;
 for(const button of rowDeleteButtons)button.disabled=!can;
 for(const id of ['rename','cell-name','delete'])$(id).disabled=!can||!picked;
 $('export').disabled=!can||!channels.some(c=>c.result);$('export-flip').disabled=$('export').disabled;
 $('zminus').disabled=!can||z===0;$('zplus').disabled=!can||z===D()-1;
 $('segment').textContent=has?'このチャンネルを再解析':'このチャンネルを解析';
 $('manual-layout').hidden=!dataset?.forceManual;
 for(const but of ['select','split','merge'])$('mode-'+but).classList.toggle('active',mode===but);refreshTrackControls();refreshTimeControls();refreshBrushControls();
}
const renderer=new AtlasRenderer(ui.model,(zoom,pixelScale,modelCount)=>{
 $('zoom3d').value=zoom;$('zoom3dvalue').textContent=zoom.toFixed(1)+'×';$('model-empty').hidden=!!modelCount;
 const el=$('scale3');const scaleConfirmed=calibrated&&(!playing||frames.every(f=>f.calibrated));el.hidden=!modelCount||!scaleConfirmed;if(modelCount&&scaleConfirmed)scaleBar(el,pixelScale,'µm');drawNumbers(pixelScale);
});
function scaleBar(el,ppu,unit){let wanted=75/ppu;if(!Number.isFinite(wanted)||wanted<=0){el.hidden=true;return}const exp=10**Math.floor(Math.log10(wanted));const n=[1,2,5,10].reduce((a,b)=>Math.abs(b-wanted/exp)<Math.abs(a-wanted/exp)?b:a,1)*exp;el.querySelector('span').textContent=Number(n.toPrecision(3))+' '+unit;el.querySelector('i').style.width=n*ppu+'px';el.hidden=false}
$('flipz').addEventListener('change',()=>renderer.setFlip($('flipz').checked));
$('zoom3d').addEventListener('input',e=>renderer.setZoom(Number(e.target.value)));
$('fit3d').addEventListener('click',()=>renderer.fit());$('reset3d').addEventListener('click',()=>renderer.reset());
function clearSelection(){selected=0;seed=null;lastMarkers=[];$('cell-name').value=''}
function hasEdits(){return channels.some(c=>c.result?.history.length||c.result&&[...c.result.regions.values()].some(r=>r.name||r.track||r.phaseSource||r.maskEdited))||frames.some(f=>f.channels?.some(c=>c.result?.history.length||c.result&&[...c.result.regions.values()].some(r=>r.name||r.track||r.phaseSource||r.maskEdited)))}
function setMode(m){if(draft||busy||playing||batching)return;mode=m;seed=null;lastMarkers=[];status(m==='split'?'同じ領域内の1点目、次に2点目を指定してください。異なるZ断面でも指定できます。':m==='merge'?'同じチャンネルの2領域を順に選択してください。':'断面または一覧で領域を選択してください。');updateSlice();refreshControls()}
for(const m of ['select','split','merge'])$('mode-'+m).addEventListener('click',()=>setMode(m));
$('cancel-seed').addEventListener('click',()=>{seed=null;lastMarkers=[];status('点の指定を取り消しました。');updateSlice();refreshControls()});
function createChannels(arr){return arr.map((raw,index)=>{const stats=Tiff.stats(raw);return{index,raw,stats,visible:true,result:null,settings:{threshold:stats.threshold,sigmaXY:1.7,sigmaZ:.7,minVox:100,split:0,seedGap:2.1}}})}
function install(t,name){
 dataset={...t,name,original:t.forceManual?t.channels[0]:null,originalDepth:t.forceManual?t.depth:0};channels=createChannels(t.channels);active=0;spacing=t.spacing.map(x=>x>0?x:1);calibrated=t.spacing.every(x=>x>0);z=Math.floor(t.depth/2);clearSelection();mode='select';sliceZoom=1;pan=[0,0];
 $('filename').textContent=name;updateDatasetInfo();$('sx').value=t.spacing[0]?Number(t.spacing[0].toPrecision(7)):'';$('sy').value=t.spacing[1]?Number(t.spacing[1].toPrecision(7)):'';$('sz').value=t.spacing[2]?Number(t.spacing[2].toPrecision(7)):'';$('cal-confirm').checked=calibrated;
 $('manual-c').value=1;$('manual-order').value='CZ';ui.bright.value=1;setCalNote();updateChannelOptions();ui.z.max=D()-1;ui.z.value=z;ui.zoom.value=1;
 source.width=W();source.height=H();loadSettings();status('読み込み完了。チャンネル1を試験解析します。');updateAll(true);
}
function updateDatasetInfo(){$('dimensions').textContent=W()+' × '+H()+' px · '+D()+' Z · '+channels.length+' C · '+dataset.bits+' bit';$('format').textContent=dataset.type;$('load-note').textContent=(dataset.note||[]).join(' / ')}
function updateChannelOptions(){ui.channel.replaceChildren();for(const c of channels){const o=document.createElement('option');o.value=c.index;o.textContent='Channel '+(c.index+1);ui.channel.append(o)}ui.channel.value=active}
$('apply-layout').addEventListener('click',()=>{if(!dataset?.forceManual||busy||draft)return;const C=Number($('manual-c').value),order=$('manual-order').value,total=dataset.originalDepth;if(!Number.isInteger(C)||C<1||total%C!==0){error('ページ数を割り切れるチャンネル数を指定してください。');return}
 if(channels.some(c=>c.result)&&!confirm('C/Zを再構成すると分割結果が消去されます。続けますか？'))return;
 const Z=total/C,N=W()*H(),raw=dataset.original,arr=Array.from({length:C},()=>new raw.constructor(Z*N));for(let i=0;i<total;i++){const c=order==='CZ'?i%C:Math.floor(i/Z),zi=order==='CZ'?Math.floor(i/C):i%Z;arr[c].set(raw.subarray(i*N,(i+1)*N),zi*N)}dataset.depth=Z;channels=createChannels(arr);active=0;z=Math.floor(Z/2);clearSelection();ui.z.max=Z-1;ui.z.value=z;updateDatasetInfo();updateChannelOptions();loadSettings();updateAll(true);status('C/Zを再構成しました。解析してください。');
});
ui.file.addEventListener('change',()=>{const files=Array.from(ui.file.files);ui.file.value='';openSeries(files,false)});
for(const e of ['dragenter','dragover'])ui.drop.addEventListener(e,x=>{x.preventDefault();if(!busy)ui.drop.classList.add('drag')});
for(const e of ['dragleave','drop'])ui.drop.addEventListener(e,x=>{x.preventDefault();ui.drop.classList.remove('drag')});
ui.drop.addEventListener('drop',e=>{if(!busy&&!draft&&e.dataTransfer.files.length)openSeries(Array.from(e.dataTransfer.files),false)});window.addEventListener('dragover',e=>{if(e.dataTransfer?.types?.includes('Files'))e.preventDefault()});window.addEventListener('drop',e=>{if(e.dataTransfer?.types?.includes('Files'))e.preventDefault()});
$('demo').addEventListener('click',async()=>{
 if(busy||playing||batching||draft)return;if(pageMode!=='single')switchWorkspace('single');if(dataset&&hasEdits()&&!confirm('現在の時系列・編集を破棄して合成デモ画像を開きますか？'))return;resetMitosis();resetLineageStyle();sharedSpacing=null;frames=[{name:'Synthetic_Demo'}];timeIndex=0;$('time-aligned').checked=false;$('sample-type').value='unknown';
 error('');const width=144,height=132,depth=28,wh=width*height,a=new Uint16Array(wh*depth),b=new Uint16Array(a.length);
 let rand=12345;function noise(){rand=(1664525*rand+1013904223)>>>0;return rand/4294967296}
 const spots=[[45,51,10,8,8,4,1600],[57,53,11,7,7,4,1100],[91,45,15,8,8,4,1600],[82,84,16,7,7,3,1250],[40,89,19,6,6,3,650]],spotB=[[62,34,14,10,10,5,900],[93,83,12,11,9,5,1250],[37,75,9,6,11,3,800]];
 const val=(x,y,z,list)=>{let f=0;for(const [cx,cy,cz,rx,ry,rz,A] of list)f+=A*Math.exp(-.5*(((x-cx)/rx)**2+((y-cy)/ry)**2+((z-cz)/rz)**2));return f};
 for(let zz=0;zz<depth;zz++)for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=zz*wh+y*width+x;a[i]=Math.round(15+55*noise()+val(x,y,zz,spots));b[i]=Math.round(12+50*noise()+val(x,y,zz,spotB))}
 install({width,height,depth,channels:[a,b],bits:16,type:'Synthetic demo',spacing:[.32,.32,1],note:['合成画像（実際の生物試料ではありません）'],forceManual:false},'Synthetic_Demo');cur().settings.threshold=300;loadSettings();await runSegment(true)
});
function setCalNote(){$('cal-note').textContent=calibrated?'校正値：'+spacing.map(v=>Number(v.toPrecision(5))).join(' / ')+' µm。体積は µm³ で出力。':'未確認：寸法は仮値 '+spacing.map(v=>Number(v.toPrecision(5))).join(' / ')+'。CSVのµm・µm³欄は空欄。'}
$('apply-cal').addEventListener('click',()=>{
 if(!dataset||busy||draft)return;const raw=[$('sx').value,$('sy').value,$('sz').value],vals=raw.map(v=>v===''?null:Number(v));
 if(vals.some(v=>v!==null&&(!Number.isFinite(v)||v<.0001||v>1000))){error('校正値は0.0001〜1000の正数を入力してください。');return}
 if($('cal-confirm').checked&&vals.some(v=>v===null)){error('校正確認には X・Y・Z すべての値が必要です。');return}
 const next=vals.map(v=>v??1),ratio=next.map((v,i)=>v/spacing[i]),seen=new Set();
 for(const c of channels)if(c.result){const all=[...c.result.regions.values(),...c.result.history.flatMap(h=>h.old)];for(const r of all){if(seen.has(r))continue;seen.add(r);if(!seen.has(r.mesh)){seen.add(r.mesh);const m=r.mesh.v;for(let i=0;i<m.length;i++)m[i]*=ratio[i%3]}r.metrics=Core.metrics(r.vox,W(),H(),D(),next)}}
 spacing=next;calibrated=$('cal-confirm').checked&&vals.every(v=>v!==null);setCalNote();error('');status('校正を適用しました。既存の分割は維持されます。校正依存の自動分離は再解析で更新してください。');updateAll(true);
});
function loadSettings(){const c=cur();if(!c)return;const s=c.settings,st=c.stats;const lo=st.min,hi=st.max===lo?lo+1:st.max,step=Math.max((hi-lo)/4095,1e-6);
 $('threshold').min=lo;$('threshold').max=hi;$('threshold').step=step;$('threshold').value=s.threshold;$('threshold-num').min=lo;$('threshold-num').max=hi;$('threshold-num').value=Number(s.threshold.toPrecision(7));
 for(const [id,v] of [['sigma-xy',s.sigmaXY],['sigma-z',s.sigmaZ],['minvox',s.minVox],['auto-split',s.split],['seedgap',s.seedGap]])$(id).value=v;
 $('segment-note').textContent=c.result?'現在の領域 '+c.result.regions.size+' 個。設定変更は「再解析」で反映されます。':'閾値と連結成分に基づく分割。学習済みAIモデルは使用しません。';}
$('threshold').addEventListener('input',()=>{$('threshold-num').value=Number(Number($('threshold').value).toPrecision(7))});
$('threshold-num').addEventListener('input',()=>{$('threshold').value=$('threshold-num').value});
ui.channel.addEventListener('change',()=>{if(busy||playing||draft)return;active=Number(ui.channel.value);clearSelection();mode='select';loadSettings();status(cur().result?'領域を編集できます。':'未解析チャンネルです。条件を設定して解析してください。');updateAll(false)});
function cfgFromInputs(){const c={threshold:Number($('threshold-num').value),sigmaXY:Number($('sigma-xy').value),sigmaZ:Number($('sigma-z').value),minVox:Number($('minvox').value),split:Number($('auto-split').value),seedGap:Number($('seedgap').value)};if(Object.values(c).some(x=>!Number.isFinite(x))||c.sigmaXY<0||c.sigmaXY>8||c.sigmaZ<0||c.sigmaZ>4||!Number.isInteger(c.minVox)||c.minVox<1||c.minVox>1000000||c.seedGap<=0||c.seedGap>10000)throw Error('解析条件が範囲外です。');return c}
function task(action,payload){
 const msg={action,...payload,W:W(),H:H(),D:D(),spacing:spacing.slice()};let url;
 try{url=URL.createObjectURL(new Blob([$('worker-code').textContent],{type:'text/javascript'}));worker=new Worker(url)}catch(err){if(url)URL.revokeObjectURL(url);return Promise.reject(Error('Web Workerを起動できません。GitHub PagesまたはローカルHTTPサーバーで新しいブラウザを使用してください。'))}
 return new Promise((resolve,reject)=>{
  rejectTask=reject;const w=worker;const finish=()=>{w.terminate();URL.revokeObjectURL(url);worker=null;rejectTask=null};
  w.onmessage=e=>{const d=e.data;if(d.progress!==undefined){progress(d.progress,d.msg,true);return}finish();if(d.error)reject(Error(d.error));else resolve(d.result)};
  w.onerror=e=>{finish();reject(Error(e.message||'Web Workerの起動・処理に失敗しました。'))};
  // Transfer copies, preserve original intensities and editable masks on main thread.
  const transfers=[];for(const k of ['input','vox','voxA','voxB'])if(msg[k]){msg[k]=msg[k].slice();transfers.push(msg[k].buffer)}
  w.postMessage(msg,transfers);
  $('cancel-task').onclick=()=>{if(worker===w){finish();reject(Error('処理を中止しました。'))}};
 })
}
async function runSegment(initial=false){if(!dataset||busy||draft)return;const c=cur();let cfg;
 try{cfg=cfgFromInputs()}catch(e){error(e.message);return}
 if(!initial&&c.result&&(c.result.history.length||[...c.result.regions.values()].some(r=>r.name||r.track||r.phaseSource||r.maskEdited))&&!confirm('再解析するとこのチャンネルの手動編集・核番号と対応付けが消去されます。続けますか？'))return;
 c.settings=cfg;error('');toggleBusy(true);progress(0,'3D分割を開始',true);
 try{const out=await task('segment',{input:c.raw,cfg});const map=new Map(out.regions.map(r=>[r.id,{...r,name:'',color:color(c.index,r.id)}]));c.result={labels:out.labels,regions:map,nextId:out.nextId,history:[],cfg:{...cfg}};c.visible=true;clearSelection();mode='select';status(map.size?'解析完了：'+map.size+' 個の蛍光領域。断面で選択・分割できます。':'領域がありません。閾値または最小領域を下げてください。');updateAll(true);loadSettings()}
 catch(e){error(e.message);status('解析を完了できませんでした。以前の解析結果は保持されています。')}
 finally{toggleBusy(false);hideProgress()}
}
$('segment').addEventListener('click',()=>runSegment(false));
function updateAll(fit){saveFrame();updateSlice();refresh3D(fit);refreshList();renderVisibility();refreshControls();refreshTimeline()}
function refresh3D(fit){const list=[],labels=[],m=pageMode==='timeline'&&dataset?mitosisModel():null;for(const c of channels)if(c.visible&&c.result)for(const r of c.result.regions.values()){list.push(r);const o={frame:timeIndex,channel:c.index,id:r.id,track:r.track,parent:r.parent,phase:r.phase,phaseSource:r.phaseSource};labels.push({name:displayName(o,m,timeIndex),region:r,channel:c.index,id:r.id,center:[r.metrics.um[0],-r.metrics.um[1],r.metrics.um[2]],color:r.color})}displayLabels=labels;renderer.setModels(list,fit);highlightSelected();$('model-count').textContent=list.length+' 領域';$('model-note').textContent=(renderer.program?'':'WebGL未使用：表示が遅くなる場合があります。 ')+'ドラッグで回転・ピンチ／スクロールで拡大。'}
function renderVisibility(){const box=$('channel-visibility');box.replaceChildren();for(const c of channels){const lab=document.createElement('label'),check=document.createElement('input'),sw=document.createElement('span'),txt=document.createElement('span');lab.className='channel-chip';check.type='checkbox';check.checked=c.visible&&!!c.result;check.disabled=!c.result;sw.className='swatch';sw.style.background=css(color(c.index,1));txt.textContent='C'+(c.index+1)+(c.result?' ('+c.result.regions.size+')':' 未解析');check.addEventListener('change',()=>{c.visible=check.checked;refresh3D(true)});lab.append(check,sw,txt);box.append(lab)}}
function selectRegion(id,jump=false){if(draft)return;const r=cur()?.result?.regions.get(id);selected=r?id:0;if(jump&&r){z=Math.round(r.metrics.center[2]);ui.z.value=z;pan=[0,0];sliceZoom=1;ui.zoom.value=1}refreshList();updateSlice();refreshControls();highlightSelected();if(pageMode==='timeline'){refreshMitosisUI();refreshLineageGraph()}}
function refreshList(){
 const c=cur(),res=c?.result,body=$('region-rows');body.replaceChildren();rowDeleteButtons=[];$('region-count').textContent=res?res.regions.size+' 領域':'0 領域';const r=res?.regions.get(selected);$('selected-name').textContent=r?'C'+(active+1)+' · R'+r.id:'領域未選択';$('cell-name').value=r?.name||'';$('region-info').textContent=r?('中心 XYZ = '+r.metrics.center.map(v=>fmt(v,2)).join(', ')+' voxel ｜ '+(calibrated?fmt(r.metrics.volume)+' µm³':r.metrics.n+' voxel / 校正未確認')+(r.metrics.edge?' ｜ 画像端に接触':'') ): '一覧または断面で領域を選択。';
 refreshTrackEditor(r);if(!res||!res.regions.size){const tr=document.createElement('tr'),td=document.createElement('td');td.colSpan=11;td.textContent='領域がありません';tr.append(td);body.append(tr);return}
 const m=pageMode==='timeline'&&dataset?mitosisModel():null;const frag=document.createDocumentFragment();for(const a of [...res.regions.values()].sort((a,b)=>a.id-b.id)){const tr=document.createElement('tr');tr.className='region-row'+(a.id===selected?' selected':'');tr.addEventListener('click',()=>{if(!busy&&!playing&&!batching&&!draft){seed=null;selectRegion(a.id,true);status('領域 R'+a.id+' を選択しました。')}});
  const td=document.createElement('td'),sw=document.createElement('span');sw.className='swatch';sw.style.background=css(a.color);td.append(sw,document.createTextNode('R'+a.id+(a.maskEdited?' ✎':'')));if(a.maskEdited)td.title='手動編集済みマスク';tr.append(td);
  const row=[a.track?'N'+a.track:'—',a.parent?'N'+a.parent:'—',a.phase&&a.phase!=='unknown'?AtlasMitosis.phaseLabel(a.phase,a.phaseSource):'—',m&&!m.invalid?AtlasMitosis.cellId(m,{frame:timeIndex,channel:active,id:a.id,track:a.track}):'—',a.name||'—',a.metrics.center.map(v=>fmt(v,1)).join(', '),a.metrics.n,calibrated?fmt(a.metrics.volume):'—',a.metrics.edge?'端':'—'];for(let i=0;i<row.length;i++){const td=document.createElement('td');td.textContent=row[i];if(i>=1&&i<=3)td.className='time-only';tr.append(td)}
  const action=document.createElement('td'),del=document.createElement('button');del.type='button';del.className='button small danger';del.textContent='削除';del.setAttribute('aria-label','C'+(active+1)+' R'+a.id+' を削除');del.disabled=busy||playing||batching;del.addEventListener('click',e=>{e.stopPropagation();deleteRegion(a.id)});rowDeleteButtons.push(del);
  const edit=document.createElement('button');edit.type='button';edit.className='button small edit-row-button';edit.textContent='輪郭修正';edit.setAttribute('aria-label','C'+(active+1)+' R'+a.id+' の輪郭修正');edit.disabled=busy||playing||batching||!!draft;edit.addEventListener('click',e=>{e.stopPropagation();if(busy||playing||batching||draft)return;selectRegion(a.id,true);beginBrush(a.id);ui.slice.scrollIntoView?.({block:'center',behavior:'smooth'})});rowDeleteButtons.push(edit);action.append(del,edit);tr.append(action);frag.append(tr)
 }body.append(frag)
}
function transaction(old,added){const res=cur().result;for(const r of old){res.regions.delete(r.id);for(const p of r.vox)res.labels[p]=0}for(const r of added){res.regions.set(r.id,r);for(const p of r.vox)res.labels[p]=r.id}res.history.push({old,added:added.map(r=>r.id)});if(res.history.length>20)res.history.shift();selected=added[0]?.id||0;seed=null}
function undoRegionEdit(){if(busy||playing||batching||draft)return;const res=cur()?.result,h=res?.history.pop();if(!h)return;for(const id of h.added){const r=res.regions.get(id);if(r){for(const p of r.vox)res.labels[p]=0;res.regions.delete(id)}}for(const r of h.old){res.regions.set(r.id,r);for(const p of r.vox)res.labels[p]=r.id}selected=h.old[0]?.id||0;seed=null;lastMarkers=[];error('');status('直前の編集を取り消しました。');updateAll(false);$('region-info').textContent='直前の編集を取り消しました。 '+$('region-info').textContent}
$('undo').addEventListener('click',undoRegionEdit);$('undo-region').addEventListener('click',undoRegionEdit);
$('rename').addEventListener('click',()=>{const r=cur()?.result?.regions.get(selected);if(!r||busy||draft)return;const name=$('cell-name').value.trim().slice(0,120);transaction([r],[{...r,name}]);status('細胞名を登録しました。');updateAll(false)});
// Deletion is a reversible mask edit, not a change to the source image.
function deleteRegion(id){
 if(busy||playing||batching||draft)return;
 const res=cur()?.result,r=res?.regions.get(id);if(!r)return;
 const label='C'+(active+1)+' · R'+r.id+(r.track?'（N'+r.track+'）':'');
 transaction([r],[]);lastMarkers=[];mode='select';error('');
 const msg=label+' を削除しました。残り '+res.regions.size+' 領域。元に戻すことができます。';
 status(msg);updateAll(false);$('region-info').textContent=msg;
}
$('delete').addEventListener('click',()=>deleteRegion(selected));
async function doSplit(r,a,b){if((r.track||r.phaseSource)&&!confirm('同じ画像内の分割では核番号・親子対応・分裂期を解除します。分割後に再登録してください。続けますか？'))return;const c=cur();toggleBusy(true);progress(0,'2点指定による3D Watershed',true);error('');try{const out=await task('split',{vox:r.vox,a,b}),[r1,r2]=out.regions;const id2=c.result.nextId++;
 if(r1.vox.length+r2.vox.length!==r.vox.length)throw Error('分割前後の体積が一致しません');
 transaction([r],[{...r1,id:r.id,name:r.name?r.name+'_A':'',color:A,maskEdited:true},{...r2,id:id2,name:r.name?r.name+'_B':'',color:B,maskEdited:true}]);lastMarkers=[[a,'A',A],[b,'B',B]];status('R'+r.id+' と R'+id2+' に分割：'+r1.metrics.n+' / '+r2.metrics.n+' voxels。'+(calibrated?' 体積 '+fmt(r1.metrics.volume)+' / '+fmt(r2.metrics.volume)+' µm³。':''));updateAll(false);
 }catch(e){error(e.message);status('分割できませんでした。別の中心点を指定してください。');seed=null;lastMarkers=[];updateSlice()}finally{toggleBusy(false);hideProgress()}}
async function doMerge(a,b){if((a.track||b.track||a.phaseSource||b.phaseSource)&&!confirm('結合する領域の核番号・対応・分裂期を解除します。続けますか？'))return;toggleBusy(true);progress(0,'2領域を結合',true);error('');try{const out=await task('merge',{voxA:a.vox,voxB:b.vox});const r=out.regions[0];transaction([a,b],[{...r,id:a.id,name:a.name||b.name,color:a.color,maskEdited:true}]);lastMarkers=[];status('R'+a.id+' と R'+b.id+' を結合しました。非接触領域も同一IDになります。');updateAll(false)}catch(e){error(e.message);seed=null}finally{toggleBusy(false);hideProgress()}}
function hitAt(x,y){const c=cur(),res=c?.result;if(!res||x<0||y<0||x>=W()||y>=H())return null;const base=z*W()*H(),px=Math.floor(x),py=Math.floor(y);let p=base+py*W()+px,id=res.labels[p];
 if(!id){let best=Infinity,q=-1;for(let dy=-2;dy<=2;dy++)for(let dx=-2;dx<=2;dx++){const X=px+dx,Y=py+dy;if(X<0||X>=W()||Y<0||Y>=H())continue;const i=base+Y*W()+X,d=dx*dx+dy*dy;if(res.labels[i]&&d<best&&(!seed||mode!=='split'||res.labels[i]===seed.id)){q=i;best=d}}if(q>=0){p=q;id=res.labels[p]}}
 return id?{p,id}:null;
}
function choose(x,y){if(busy||playing||!cur()?.result)return;const h=hitAt(x,y);if(!h){if(mode==='select'){selectRegion(0);status('選択を解除しました。')}else status('検出領域内をクリックしてください。必要なら閾値を下げて再解析します。');return}const r=cur().result.regions.get(h.id);
 if(mode==='select'){selectRegion(h.id);status('領域 R'+h.id+' を選択しました。');return}
 if(!seed){seed=h;selected=h.id;lastMarkers=[];status(mode==='split'?'1点目 A を指定しました。同じ連結領域内の2点目 Bを指定してください。Zを移動できます。':'1つ目の領域 R'+h.id+' を指定しました。結合する別領域を選択してください。');updateSlice();refreshList();refreshControls();return}
 if(mode==='split'){if(h.id!==seed.id||h.p===seed.p){status('同じ領域内の異なる2点を指定してください。');return}doSplit(r,seed.p,h.p)}
 else if(mode==='merge'){if(h.id===seed.id){status('異なる領域を指定してください。');return}doMerge(cur().result.regions.get(seed.id),r)}
}
function setZ(v){if(!dataset)return;if(draft)finishBrushStroke();z=Math.max(0,Math.min(D()-1,Math.round(v)));ui.z.value=z;updateSlice();refreshControls()}
ui.z.addEventListener('input',()=>setZ(Number(ui.z.value)));$('zminus').addEventListener('click',()=>setZ(z-1));$('zplus').addEventListener('click',()=>setZ(z+1));
ui.overlay.addEventListener('change',updateSlice);ui.bright.addEventListener('input',updateSlice);
function calcTransform(){const r=ui.slice.getBoundingClientRect(),w=r.width,h=r.height,fit=Math.min(w/W(),h/H()),scale=fit*sliceZoom;return {scale,ox:(w-W()*scale)/2+pan[0],oy:(h-H()*scale)/2+pan[1],w,h}}
function updateSlice(){if(!dataset){drawSlice();return}const c=cur(),W0=W(),H0=H(),n=W0*H0,off=z*n,st=c.stats,raw=c.raw,img=sourceCtx.createImageData(W0,H0),data=img.data,res=c.result,labels=res?.labels,max=(st.display-st.min||1)/Number(ui.bright.value);
 for(let y=0;y<H0;y++)for(let x=0;x<W0;x++){const q=y*W0+x,i=off+q,k=q*4,v=Math.pow(Math.max(0,Math.min(1,(raw[i]-st.min)/max)),.62)*255;data[k]=data[k+1]=data[k+2]=v;data[k+3]=255;
 if(draft&&AtlasEdit.inside(draft,i)){const alpha=.52;for(let j=0;j<3;j++)data[k+j]=v*(1-alpha)+A[j]*255*alpha}
 else if(ui.overlay.checked&&labels&&!(draft&&draft.id&&labels[i]===draft.id)){const id=labels[i],r=res.regions.get(id);if(r){const boundary=x===0||x===W0-1||y===0||y===H0-1||labels[i-1]!==id||labels[i+1]!==id||labels[i-W0]!==id||labels[i+W0]!==id,col=id===selected?A:r.color,alpha=boundary?.82:id===selected?.38:.21;for(let j=0;j<3;j++)data[k+j]=v*(1-alpha)+col[j]*255*alpha}}
 }sourceCtx.putImageData(img,0,0);$('slice-empty').hidden=true;$('slice-meta').textContent='C'+(active+1)+' · '+(z+1)+' / '+D();$('ztext').textContent=(z+1)+' / '+D();drawSlice();
}
function drawSlice(){const rect=ui.slice.getBoundingClientRect(),dpr=Math.min(2,window.devicePixelRatio||1),w=Math.round(rect.width*dpr),h=Math.round(rect.height*dpr);if(w<1||h<1)return;if(ui.slice.width!==w||ui.slice.height!==h){ui.slice.width=w;ui.slice.height=h}ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,rect.width,rect.height);if(!dataset)return;transform=calcTransform();const {scale,ox,oy}=transform;ctx.imageSmoothingEnabled=false;ctx.drawImage(source,ox,oy,W()*scale,H()*scale);
 const markers=seed&&mode==='split'?[[seed.p,'A',A]]:lastMarkers;for(const [p,name,col] of markers){const [x,y,zz]=Core.coords(p,W(),H());if(zz!==z)continue;const cx=ox+(x+.5)*scale,cy=oy+(y+.5)*scale;ctx.beginPath();ctx.arc(cx,cy,8,0,Math.PI*2);ctx.strokeStyle='#000';ctx.lineWidth=4;ctx.stroke();ctx.strokeStyle=css(col);ctx.lineWidth=2;ctx.stroke();ctx.fillStyle=css(col);ctx.font='bold 13px sans-serif';ctx.fillText(name,cx+12,cy-7)}
 if($('show-numbers').checked&&ui.overlay.checked&&cur()?.result){for(const r of cur().result.regions.values()){if(!r.track||Math.abs(r.metrics.center[2]-z)>.55)continue;const c=r.metrics.center;ctx.font='bold 12px sans-serif';ctx.fillStyle='#fff';ctx.fillText('N'+r.track,ox+(c[0]+.5)*scale+4,oy+(c[1]+.5)*scale-5)}}
 $('slicezoomvalue').textContent=sliceZoom.toFixed(1)+'×';scaleBar($('scale2'),calibrated?scale/spacing[0]:scale,calibrated?'µm':'px')
}
new ResizeObserver(drawSlice).observe(ui.slice);
function setSliceZoom(v,point){if(!dataset)return;const old=transform.scale||1,b=ui.slice.getBoundingClientRect(),x=point?.[0]??b.width/2,y=point?.[1]??b.height/2,ix=(x-transform.ox)/old,iy=(y-transform.oy)/old;sliceZoom=Math.max(1,Math.min(8,v));const fit=Math.min(b.width/W(),b.height/H()),s=fit*sliceZoom;pan=[x-ix*s-(b.width-W()*s)/2,y-iy*s-(b.height-H()*s)/2];ui.zoom.value=sliceZoom;drawSlice()}
ui.zoom.addEventListener('input',()=>setSliceZoom(Number(ui.zoom.value)));$('fit-slice').addEventListener('click',()=>{sliceZoom=1;pan=[0,0];ui.zoom.value=1;drawSlice()});
const ptr=new Map();let moved=false;function pdist(){const a=[...ptr.values()];return a.length>=2?Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y):0}
ui.slice.addEventListener('pointerdown',e=>{if(!dataset||busy||playing||batching)return;if(draft&&draft.tool!=='pan'){startBrushStroke(e);return}if(!ptr.size)moved=false;ui.slice.setPointerCapture(e.pointerId);ptr.set(e.pointerId,{x:e.clientX,y:e.clientY,origin:[e.clientX,e.clientY]});if(ptr.size>1)moved=true});
ui.slice.addEventListener('pointermove',e=>{if(draft&&draft.tool!=='pan'){if(brushPointer===e.pointerId)paintBrush(e);return}if(!ptr.has(e.pointerId))return;const p=ptr.get(e.pointerId),d=pdist(),dx=e.clientX-p.x,dy=e.clientY-p.y;ptr.set(e.pointerId,{x:e.clientX,y:e.clientY,origin:p.origin});if(ptr.size>=2){const n=pdist();if(d>0)setSliceZoom(sliceZoom*n/d);moved=true}else{if(Math.hypot(e.clientX-p.origin[0],e.clientY-p.origin[1])>4)moved=true;if(moved){pan[0]+=dx;pan[1]+=dy;drawSlice()}}});
ui.slice.addEventListener('pointerup',e=>{if(draft&&draft.tool!=='pan'){if(brushPointer===e.pointerId){paintBrush(e);finishBrushStroke();refreshBrushControls()}return}if(!ptr.has(e.pointerId))return;const single=ptr.size===1&&!moved;ptr.delete(e.pointerId);if(single&&!draft){const b=ui.slice.getBoundingClientRect();choose((e.clientX-b.left-transform.ox)/transform.scale,(e.clientY-b.top-transform.oy)/transform.scale)}});
for(const ev of ['pointercancel','lostpointercapture'])ui.slice.addEventListener(ev,e=>{ptr.delete(e.pointerId);if(brushPointer===e.pointerId){finishBrushStroke();refreshBrushControls()}});ui.slice.addEventListener('wheel',e=>{if(!dataset)return;e.preventDefault();const b=ui.slice.getBoundingClientRect();setSliceZoom(sliceZoom*Math.exp(-e.deltaY*.0014),[e.clientX-b.left,e.clientY-b.top])},{passive:false});
$('export').addEventListener('click',()=>{if(!dataset||busy||draft)return;try{const chs=channels.filter(c=>c.result).map(c=>({index:c.index,regions:c.result.regions,labels:c.result.labels,cfg:c.result.cfg})),flip=$('export-flip').checked&&$('flipz').checked,data=AtlasExport.obj(chs,spacing,D(),flip),entries=[['model.obj',data.obj],['model.mtl',data.mtl],['regions.csv',AtlasExport.csv(chs,calibrated)],['analysis.json',JSON.stringify({version:'0.4.1',source:dataset.name,shape_ZCYX:[D(),channels.length,H(),W()],spacing_used:spacing,calibrated,object_z_reversed:flip,view_z_reversed:$('flipz').checked,coordinate_convention:'CSV image X right, Y down, Z ascending (0-based); OBJ X right, Y up, Z ascending unless explicitly reversed',channels:chs.map(c=>({index:c.index+1,settings:c.cfg,region_count:c.regions.size})),method:'Gaussian filter + 6-connected threshold segmentation; optional EDT marker watershed; manual voxel edits; display mesh surface nets + Taubin smoothing',warning:'Unvalidated fluorescence regions, not proven cell boundaries. Volumes only from voxel counts; unconfirmed calibration is excluded from CSV physical fields.'},null,2)]];
 for(const c of chs)entries.push(['C'+(c.index+1)+'_labels.tif',AtlasExport.labelTiff(c.labels,W(),H(),D(),spacing,calibrated)]);
 const zip=AtlasExport.zip(entries),url=URL.createObjectURL(zip),a=document.createElement('a');a.href=url;a.download=dataset.name.replace(/\.[^.]+$/,'').replace(/[^\w\-\u3000-\u9fff]/g,'_')+'_Atlas_results.zip';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);status('解析結果ZIPを作成しました。');
 }catch(e){error('書き出しに失敗しました：'+e.message)}});
__EDIT_APP__
__SUGGEST_APP__
__TIMELINE_CODE__
setPageChrome('single');refreshControls();renderer.setFlip(true);renderer.schedule();
})();
