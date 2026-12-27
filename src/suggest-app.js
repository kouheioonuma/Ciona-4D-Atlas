/* Candidate review and observed lineage navigation. Every assignment is explicit. */
let suggestionButtons=[],graphButtons=[],currentGraph=null;
function sampleType(){return ['live','fixed'].includes($('sample-type').value)?$('sample-type').value:'unknown'}
function refreshSuggestControls(){
 const blocked=busy||playing||batching||!!draft,prev=frames[timeIndex-1]?.channels?.[active],r=cur()?.result?.regions.get(selected);
 $('suggest-run').disabled=blocked||pageMode!=='timeline'||!r||!prev?.result||![...prev.result.regions.values()].some(q=>q.track);
 $('suggest-intensity').disabled=blocked;
 for(const b of suggestionButtons)b.disabled=blocked;
}
function resetSuggestions(){
 suggestionButtons=[];$('suggest-results').replaceChildren();
 const prev=frames[timeIndex-1]?.channels?.[active];
 $('suggest-status').textContent=pageMode!=='timeline'?'':!cur()?.result?.regions.has(selected)?'現在の核を選択してください。':!prev?.result?'前時点の同一チャンネルを解析してください。':![...prev.result.regions.values()].some(r=>r.track)?'前時点の核に番号を登録してください。':'選択した核について、対応・分裂の候補を計算できます。';
 refreshSuggestControls();
}
function highlightSelected(){
 const r=!playing&&$('highlight-selected').checked?cur()?.result?.regions.get(selected):null;
 for(const m of renderer.models){if(!m.region)continue;m.col=r&&m.region===r?r.color.map((v,k)=>.28*v+.72*A[k]):m.region.color}
 renderer.schedule();
}
$('highlight-selected').addEventListener('change',highlightSelected);
function makeContext(f,c,physical){return{regions:[...c.result.regions.values()],W:f.dataset.width,H:f.dataset.height,D:f.dataset.depth,spacing:f.spacing,physical,raw:c.raw,stats:c.stats}}
function showSuggestions(){
 if($('suggest-run').disabled)return;resetSuggestions();
 const q=cur()?.result?.regions.get(selected),prev=frames[timeIndex-1],pc=prev?.channels?.[active],cf=frames[timeIndex];if(!q||!pc?.result)return;
 try{
  saveFrame();const physical=!!(cf.calibrated&&prev.calibrated);
  // Do not silently compare uncalibrated stacks acquired on obviously different sampling grids.
  if(!physical&&([cf.dataset.width,cf.dataset.height,cf.dataset.depth].some((v,k)=>v!==[prev.dataset.width,prev.dataset.height,prev.dataset.depth][k])||cf.spacing.some((v,k)=>Math.abs(v-prev.spacing[k])>1e-6)))throw Error('校正が未確認で画像寸法・ボクセル間隔が異なります。両時点のX/Y/Z校正を確認してください。');
  const aligned=physical&&$('time-aligned').checked,intensity=$('suggest-intensity').checked,opts={aligned,intensity};
  const out=AtlasSuggest.rank(makeContext(cf,cur(),physical),makeContext(prev,pc,physical),q.id,opts);
  const source=sampleType()==='live'?'同一個体の移動候補':sampleType()==='fixed'?'別試料間の系譜対応仮説':'試料の関係が未指定';
  $('suggest-status').textContent=source+' ｜ '+(aligned?'確認済み座標系のXYZ距離を使用。':'位置合わせ・校正が未確認のためXYZ距離は不使用。')+(!physical?' 未校正のvoxel単位の比較。':'')+(out.shortlisted?' '+out.total+'件中、粗い条件で上位80件を詳細比較。':'')+' 数値は類似度の目安（確率ではありません）。';
  for(const [kind,list] of [['same',out.same],['daughter',out.daughter]]){
   const title=document.createElement('strong');title.textContent=kind==='same'?'対応する核の候補':'親核（分裂）の候補';$('suggest-results').append(title);
   if(!list.length){const p=document.createElement('p');p.className='subtle';p.textContent='利用可能な候補がありません。';$('suggest-results').append(p)}
   for(const a of list){
    const row=document.createElement('div'),desc=document.createElement('div'),strong=document.createElement('strong'),info=document.createElement('span'),buttons=document.createElement('div'),b=document.createElement('button');row.className='suggest-row';desc.className='suggest-desc';buttons.className='suggest-buttons';strong.textContent='N'+a.id+(a.name?' · '+a.name:'')+'　類似度 '+Math.round(a.score*100)+'/100';
    info.textContent=(a.distance===null?'位置不使用':a.distance.toFixed(2)+' µm')+' ｜ 体積比 '+a.volumeRatio.toFixed(2)+' ｜ 形状 '+Math.round(a.shape*100)+(a.intensity===null?'':' ｜ 蛍光 '+Math.round(a.intensity*100))+(a.neighbor===null?'':' ｜ 周辺 '+Math.round(a.neighbor*100))+(a.sister?' ｜ 姉妹核候補 R'+a.sister.id+'（合計体積比 '+a.sister.combinedRatio.toFixed(2)+'）':'');
    b.type='button';b.className='button small';b.textContent=kind==='same'?'対応核として登録':'娘核として登録';b.setAttribute('data-candidate',kind+':'+a.id);
    b.addEventListener('click',()=>{if(busy||playing||batching||draft||selected!==q.id||cur()?.result?.regions.get(q.id)!==q)return;try{if(kind==='same')assignTrack(a.id,q.track===a.id?q.parent||0:0);else assignTrack(q.parent===a.id&&q.track?q.track:AtlasTrack.nextId(observations()),a.id,false)}catch(e){error(e.message)}});
    suggestionButtons.push(b);buttons.append(b);
    if(a.sister){const s=document.createElement('button');s.type='button';s.className='button small';s.textContent='姉妹核候補を表示';s.addEventListener('click',()=>{if(!busy&&!playing&&!draft)selectRegion(a.sister.id,true)});suggestionButtons.push(s);buttons.append(s)}
    desc.append(strong,info);row.append(desc,buttons);$('suggest-results').append(row)
   }
  }
  refreshSuggestControls();error('')
 }catch(e){$('suggest-status').textContent=e.message;error(e.message)}
}
$('suggest-run').addEventListener('click',showSuggestions);
$('suggest-intensity').addEventListener('change',resetSuggestions);
$('sample-type').addEventListener('change',()=>{resetSuggestions();refreshControls();refreshTimeline()});
function syncGraphControls(){
 const blocked=busy||playing||batching||!!draft;
 $('lineage-current-channel').disabled=blocked;$('lineage-export').disabled=blocked||!currentGraph?.nodes.length;
 for(const b of graphButtons)b.disabled=blocked;
}
async function openLineageNode(n){
 if(busy||playing||batching||draft)return;
 const o=n.o;if(!await goFrame(o.frame,{auto:false}))return;const c=channels[o.channel];
 if(!c?.result?.regions.has(o.id)){error('対応する領域が見つかりません。系譜図を確認してください。');return}
 active=o.channel;ui.channel.value=active;c.visible=true;clearSelection();mode='select';loadSettings();updateAll(false);selectRegion(o.id,true);
 status('T'+o.frame+' · C'+(o.channel+1)+' · N'+o.track+' を表示しました。');ui.slice.scrollIntoView?.({block:'center',behavior:'smooth'});
}
function refreshLineageGraph(){
 const box=$('lineage-graph');box.replaceChildren();graphButtons=[];currentGraph=null;
 if(pageMode!=='timeline'||!dataset){$('lineage-graph-summary').textContent='';syncGraphControls();return}
 let minutes=10;try{minutes=interval()}catch{}
 const obs=observations(),g=AtlasLineage.layout(obs,frames.length,minutes,$('lineage-current-channel').checked?active:null);currentGraph=g;
 const warning=AtlasTrack.validate(obs).errors.length?' ｜ 矛盾あり：親子登録を確認':'';
 $('lineage-graph-summary').textContent=g.lanes.length+' 系譜・'+g.nodes.length+' 観察点 ｜ 未登録 '+g.unregistered+warning;
 box.style.width=g.width+'px';box.style.height=g.height+'px';
 if(!g.nodes.length||g.nodes.length>3000||g.lanes.length>600){const p=document.createElement('p');p.className='subtle';p.style.padding='12px';p.textContent=!g.nodes.length?'番号を登録すると系譜図が表示されます。':'表示する観察点が多いため描画を省略しました。チャンネルを絞るかSVG保存してください。';box.style.height='90px';box.style.width='100%';box.append(p);syncGraphControls();return}
 const frag=document.createDocumentFragment();
 for(const t of g.axes){const el=document.createElement('span');el.className='lineage-axis';el.style.left=(t.x-50)+'px';el.style.top='9px';el.style.width='100px';el.style.textAlign='center';el.textContent='T'+t.t+' · '+t.minutes+' min';frag.append(el)}
 for(const l of g.lanes){const el=document.createElement('span');el.className='lineage-lane';el.style.left='8px';el.style.top=(l.y-8)+'px';el.style.width='92px';el.textContent=l.name;el.title=l.name;frag.append(el)}
 for(const e of g.edges){const el=document.createElement('div'),dx=e.to.x-e.from.x,dy=e.to.y-e.from.y;el.className='lineage-line '+e.type;el.style.left=e.from.x+'px';el.style.top=e.from.y+'px';el.style.width=Math.hypot(dx,dy)+'px';el.style.transform='rotate('+Math.atan2(dy,dx)+'rad)';frag.append(el)}
 for(const n of g.nodes){const o=n.o,b=document.createElement('button');b.type='button';b.className='lineage-node'+(o.frame===timeIndex?' active-time':'')+(o.frame===timeIndex&&o.channel===active&&o.id===selected?' current':'');b.style.left=n.x+'px';b.style.top=n.y+'px';b.style.borderColor=AtlasTrack.hex(o.color);b.textContent='N'+o.track+(o.name?' '+o.name:'');b.title='T'+o.frame+' · C'+(o.channel+1)+' · R'+o.id+' · '+b.textContent;b.setAttribute('aria-label',b.title);b.setAttribute('data-observation',n.key);b.addEventListener('click',()=>openLineageNode(n));graphButtons.push(b);frag.append(b)}
 box.append(frag);syncGraphControls();
}
$('lineage-current-channel').addEventListener('change',refreshLineageGraph);
$('lineage-export').addEventListener('click',()=>{if(currentGraph?.nodes.length&&!busy&&!playing&&!batching&&!draft)downloadArtifact(AtlasLineage.svg(currentGraph),'Ciona_4D_Atlas_lineage.svg','image/svg+xml')});
