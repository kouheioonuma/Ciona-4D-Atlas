/* Editable local project: annotations and exact label voxels, no raw fluorescence pixels. */
const AtlasProject=(()=>{
 function runs(vox){const sorted=vox.slice();sorted.sort();const out=[];let start=-1,last=-2;for(const v of sorted){if(v===last+1){last=v;continue}if(start>=0)out.push(start,last-start+1);start=last=v}if(start>=0)out.push(start,last-start+1);return out}
 function pack(frames,minutes,aligned,flip,shared,mitosis=null,sampleType='unknown',lineageStyle=null){
  if(!frames.length||frames.some(f=>!f.dataset))throw Error('保存前にすべての時点を読み込んでください。');
  return{format:'Ciona4DAtlasProject',version:2,mitosis,sample_type:sampleType,lineage_style:lineageStyle,interval_minutes:minutes,aligned,flip_z:flip,shared_spacing:shared,frames:frames.map(f=>({name:f.name,size:f.file?.size??null,shape:[f.dataset.width,f.dataset.height,f.dataset.depth,f.channels.length],spacing:f.spacing,calibrated:f.calibrated,calInputs:f.calInputs,manualC:f.manualC,manualOrder:f.manualOrder,channels:f.channels.map(c=>({settings:c.settings,visible:c.visible,cfg:c.result?.cfg||c.settings,next_id:c.result?.nextId||1,regions:c.result?[...c.result.regions.values()].map(r=>({id:r.id,name:r.name,track:r.track||0,parent:r.parent||0,phase:r.phase||'unknown',phaseSource:r.phaseSource||'',color:r.color,maskEdited:!!r.maskEdited,runs:runs(r.vox)})):null}))}))}
 }
 const goodSpacing=s=>Array.isArray(s)&&s.length===3&&s.every(v=>Number.isFinite(v)&&v>0&&v<=1000);
 const validCfg=s=>s&&['threshold','sigmaXY','sigmaZ','minVox','split','seedGap'].every(k=>Number.isFinite(s[k]))&&s.sigmaXY>=0&&s.sigmaXY<=8&&s.sigmaZ>=0&&s.sigmaZ<=4&&Number.isInteger(s.minVox)&&s.minVox>=1&&s.minVox<=1e6&&[0,1,2].includes(s.split)&&s.seedGap>0&&s.seedGap<=10000;
 function checkHeader(d,frames){
  if(d?.format!=='Ciona4DAtlasProject'||![1,2].includes(d.version)||!Array.isArray(d.frames)||d.frames.length!==frames.length||!(d.interval_minutes>0&&d.interval_minutes<=100000))throw Error('プロジェクト形式または時点数が一致しません。');
  if(d.shared_spacing!==null&&d.shared_spacing!==undefined&&!goodSpacing(d.shared_spacing))throw Error('共有校正値が不正です。');
  for(let i=0;i<frames.length;i++){const f=d.frames[i],local=frames[i];if(f.name!==local.name||f.size!==null&&local.file&&f.size!==local.file.size)throw Error('T'+i+' のファイル名または容量が一致しません。');
   if(!goodSpacing(f.spacing)||!Array.isArray(f.shape)||f.shape.length!==4||!f.shape.every(v=>Number.isInteger(v)&&v>0)||f.shape[0]*f.shape[1]*f.shape[2]>50000000||f.shape[3]>64||!Array.isArray(f.channels)||f.channels.length!==f.shape[3])throw Error('T'+i+' の画像情報が不正です。');
   for(const c of f.channels)if(!validCfg(c.settings)||!validCfg(c.cfg)||c.regions!==null&&(!Array.isArray(c.regions)||c.regions.length>5000))throw Error('T'+i+' の解析条件または領域が不正です。');
  }
 }
 async function restore(c,W,H,D,spacing,Core){
  const N=W*H*D,labels=new Int32Array(N),regions=new Map();let nextId=1;
  for(const r of c.regions){
   if(!Number.isInteger(r.id)||r.id<1||r.id>1e9||regions.has(r.id)||!Array.isArray(r.runs)||!r.runs.length||r.runs.length%2||!Array.isArray(r.color)||r.color.length!==3||!r.color.every(v=>Number.isFinite(v)&&v>=0&&v<=1))throw Error('保存した領域が不正です。');
   let len=0,prior=-1;for(let j=0;j<r.runs.length;j+=2){const [p,n]=[r.runs[j],r.runs[j+1]];if(!Number.isInteger(p)||!Number.isInteger(n)||p<0||p<=prior||n<=0||p+n>N)throw Error('ラベルボクセル座標が不正です。');prior=p+n-1;len+=n}
   const vox=new Uint32Array(len);let at=0;for(let j=0;j<r.runs.length;j+=2){const p=r.runs[j],n=r.runs[j+1];for(let k=p;k<p+n;k++){if(labels[k])throw Error('保存領域が重なっています。');labels[k]=r.id;vox[at++]=k}}
   const mesh=Core.makeRegion(vox,W,H,D,spacing);regions.set(r.id,{id:r.id,...mesh,name:String(r.name||'').slice(0,120),track:Number(r.track)||0,parent:Number(r.parent)||0,phase:['unknown','interphase','prophase','metaphase','anaphase','telophase'].includes(r.phase)?r.phase:'unknown',phaseSource:['manual','auto'].includes(r.phaseSource)?r.phaseSource:'',color:r.color.slice(),maskEdited:!!r.maskEdited});nextId=Math.max(nextId,r.id+1);
   if(regions.size%8===0)await new Promise(r=>setTimeout(r,0));
  }
  return{regions,labels,nextId:Math.max(nextId,Number.isInteger(c.next_id)?c.next_id:1),history:[],cfg:{...c.cfg}};
 }
 return{runs,pack,checkHeader,restore};
})();
if(typeof module!=='undefined')module.exports=AtlasProject;
