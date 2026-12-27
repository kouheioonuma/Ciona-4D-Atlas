/* UI for painting a temporary 3D mask on the original stack. */
let draft=null,brushPointer=null,brushLast=null,brushQueued=false;
const brushKeep=new Set(['overlay','brightness','fit-slice','zminus','zplus','zslider','slicezoom']);
function refreshBrushControls(){
 const open=!!draft,can=!!dataset&&!busy&&!playing&&!batching,has=!!cur()?.result,hasSelected=!!cur()?.result?.regions.has(selected);
 $('brush-start').disabled=!can||!hasSelected||open;$('brush-new').disabled=!can||!has||open;
 $('brush-tools').hidden=!open;
 for(const id of ['brush-add','brush-erase','brush-r','brush-z','brush-pan','brush-cancel'])$(id).disabled=!open||busy;
 $('brush-undo').disabled=!open||busy||!draft?.history.length;
 $('brush-apply').disabled=!open||busy||!draft?.changes.size||AtlasEdit.size(draft)<1;
 if(open){
  for(const id of allControlIds)if(!brushKeep.has(id))$(id).disabled=true;
  for(const button of rowDeleteButtons)button.disabled=true;
  $('brush-add').classList.toggle('active',draft.tool==='add');$('brush-erase').classList.toggle('active',draft.tool==='erase');$('brush-pan').classList.toggle('active',draft.tool==='pan');
  $('brush-summary').textContent=(draft.id?'R'+draft.id+' の修正':'新規核')+'：'+AtlasEdit.size(draft)+' voxel（変更 '+(draft.delta>=0?'+':'')+draft.delta+'）'+(draft.skipped?' ｜ 他領域への描画を保護':'');
  $('brush-apply').textContent=draft.id?'修正を適用':'新規核を登録';
 }else $('brush-summary').textContent='';
 $('demo').disabled=busy||playing||batching||open;$('time-demo').disabled=busy||playing||batching||open;$('mitosis-demo').disabled=busy||playing||batching||open;ui.file.disabled=busy||playing||batching||open;
}
function beginBrush(id){
 if(draft||busy||playing||batching||!cur()?.result)return;
 try{
  draft=AtlasEdit.create(cur().result,id);draft.tool='add';if(!id){selected=0;refreshList();highlightSelected()}seed=null;lastMarkers=[];mode='select';ptr.clear();brushPointer=null;brushLast=null;ui.overlay.checked=true;
  status(id?'輪郭修正：断面で塗り足し・消しゴムを使用し、他のZ断面も編集できます。':'新規核：断面の背景に核を描画し、必要に応じてZ断面を移動してください。');
  error('');updateSlice();refreshControls();
 }catch(e){error(e.message)}
}
$('brush-start').addEventListener('click',()=>beginBrush(selected));
$('brush-new').addEventListener('click',()=>beginBrush(0));
for(const [id,tool] of [['brush-add','add'],['brush-erase','erase'],['brush-pan','pan']])$(id).addEventListener('click',()=>{if(draft&&!busy){finishBrushStroke();draft.tool=tool;refreshBrushControls()}});
$('brush-undo').addEventListener('click',()=>{if(!draft||busy)return;finishBrushStroke();AtlasEdit.undo(draft);updateSlice();refreshBrushControls()});
$('brush-cancel').addEventListener('click',()=>{
 if(!draft||busy)return;finishBrushStroke();draft=null;brushPointer=null;error('');status('未適用の輪郭編集を取り消しました。');updateAll(false)
});
function brushPoint(e){const b=ui.slice.getBoundingClientRect();return[(e.clientX-b.left-transform.ox)/transform.scale,(e.clientY-b.top-transform.oy)/transform.scale]}
function brushRadius(){const r=Number($('brush-r').value),rz=Number($('brush-z').value);return[Math.max(1,Math.min(50,Number.isFinite(r)?r:3)),Math.max(0,Math.min(12,Math.round(Number.isFinite(rz)?rz:0)))]}
function paintBrush(e,first=false){
 if(!draft||busy||draft.tool==='pan'||(brushPointer!==null&&brushPointer!==e.pointerId))return;
 const pos=brushPoint(e),[r,rz]=brushRadius();
 try{if(first)AtlasEdit.stamp(draft,...pos,z,r,rz,W(),H(),D(),draft.tool==='add');else if(brushLast)AtlasEdit.line(draft,brushLast,pos,z,r,rz,W(),H(),D(),draft.tool==='add');brushLast=pos}
 catch(err){error(err.message);finishBrushStroke()}
 if(!brushQueued){brushQueued=true;requestAnimationFrame(()=>{brushQueued=false;if(draft){updateSlice();refreshBrushControls()}})}
}
function startBrushStroke(e){
 if(!draft||draft.tool==='pan'||busy||brushPointer!==null)return;
 brushPointer=e.pointerId;brushLast=null;ui.slice.setPointerCapture(e.pointerId);AtlasEdit.begin(draft);paintBrush(e,true)
}
function finishBrushStroke(){if(draft?.stroke)AtlasEdit.end(draft);brushPointer=null;brushLast=null}
async function applyBrush(){
 if(!draft||busy)return;finishBrushStroke();
 const d=draft,c=cur(),res=c.result;if(d.result!==res||!d.changes.size)return;
 const vox=AtlasEdit.voxels(d);if(!vox.length){error('0 voxelにはできません。領域全体を消す場合は編集を取消して「領域削除」を使用してください。');return}
 if(!d.id&&res.regions.size>=5000){error('領域数の上限（5000）です。');return}
 if(!d.id&&res.nextId>65535){error('ラベルTIFFのID上限です。');return}
 toggleBusy(true);error('');progress(0,'編集領域の3D形状を再構築しています',true);
 try{
  const out=await task('mask',{vox});const shape=out.regions[0],id=d.id||res.nextId;
  const old=d.region?[d.region]:[],next=d.region?{...d.region,...shape,maskEdited:true}:{...shape,id,name:'',color:color(active,id),maskEdited:true};
  if(!d.id)res.nextId++;draft=null;transaction(old,[next]);lastMarkers=[];mode='select';
  status('R'+id+(d.id?' の輪郭修正':' を新規登録')+'を適用しました：'+shape.metrics.n+' voxel。核番号・色などの注釈は維持されます。');updateAll(false)
 }catch(e){error(e.message);status('3D形状の構築に失敗しました。編集は未適用のまま保持しています。')}
 finally{toggleBusy(false);hideProgress()}
}
$('brush-apply').addEventListener('click',applyBrush);
