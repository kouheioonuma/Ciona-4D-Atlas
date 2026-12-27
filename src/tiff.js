/* Classic TIFF / ImageJ Hyperstack reader. Runs locally; no network dependencies. */
const Tiff=(()=>{
 const TYPE_SIZE={1:1,2:1,3:2,4:4,5:8,6:1,7:1,8:2,9:4,10:8,11:4,12:8};
 function fail(s){throw new Error(s)}
 function check(cond,s){if(!cond)fail(s)}
 function packbits(input,len){const out=new Uint8Array(len);let i=0,o=0;while(i<input.length&&o<len){const n=(input[i++]<<24)>>24;if(n>=0){const k=n+1;check(i+k<=input.length&&o+k<=len,'PackBitsデータが不正です');out.set(input.subarray(i,i+k),o);i+=k;o+=k}else if(n!==-128){check(i<input.length&&o+1-n<=len,'PackBitsデータが不正です');out.fill(input[i++],o,o+1-n);o+=1-n}}check(o===len,'PackBitsの展開サイズが一致しません');return out}
 // TIFF LZW: MSB-first codes, 9→12 bit early-change.
 function lzw(input,len){const out=new Uint8Array(len),prefix=new Int16Array(4096),suffix=new Uint8Array(4096),stack=new Uint8Array(4097);let pos=0,o=0,next=258,bits=9,prev=-1,first=0;
  const code=()=>{if(pos+bits>input.length*8)return -1;let v=0;for(let k=0;k<bits;k++,pos++)v=(v<<1)|((input[pos>>3]>>(7-(pos&7)))&1);return v};
  while(o<len){const c=code();if(c<0||c===257)break;if(c===256){next=258;bits=9;prev=-1;continue}let cur=c,top=0;if(cur===next&&prev>=0){stack[top++]=first;cur=prev}else check(cur<next,'LZWコードが不正です');let guard=0;while(cur>=258){if(++guard>4096)fail('LZW辞書が不正です');stack[top++]=suffix[cur];cur=prefix[cur]}check(cur>=0&&cur<256,'LZW文字が不正です');first=cur;stack[top++]=cur;while(top&&o<len)out[o++]=stack[--top];if(prev>=0&&next<4096){prefix[next]=prev;suffix[next]=first;next++;if(next===(1<<bits)-1&&bits<12)bits++}prev=c;}
  check(o===len,'LZWの展開サイズが一致しません');return out}
 async function decompress(bytes,compression,length){
  if(compression===1){check(bytes.length>=length,'TIFF stripが途中で終了しています');return bytes.subarray(0,length)}
  if(compression===32773)return packbits(bytes,length);
  if(compression===5)return lzw(bytes,length);
  if(compression===8||compression===32946){check(typeof DecompressionStream!=='undefined','Deflate圧縮には新しいブラウザが必要です');let out;try{out=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer())}catch(e){out=new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer())}check(out.length===length,'Deflateの展開サイズが一致しません');return out}
  fail('未対応のTIFF圧縮方式: '+compression+'。Fijiで非圧縮TIFFに変換してください。')
 }
 function attr(s,k){const m=s.match(new RegExp('(?:^|\\s)'+k+'=["\']([^"\']+)["\']'));return m?.[1]}
 function microns(value,unit){const n=Number(value);if(!(n>0))return null;const u=(unit||'µm').toLowerCase();if(['µm','μm','um','micron','micrometer','micrometre','microns'].includes(u))return n;if(u==='nm')return n/1000;if(u==='mm')return n*1000;if(u==='cm')return n*10000;if(u==='m')return n*1e6;return null}
 async function read(buffer,progress=()=>{}){
  check(buffer.byteLength>=8,'TIFFのヘッダーがありません');const dv=new DataView(buffer),bytes=new Uint8Array(buffer),le=bytes[0]===73&&bytes[1]===73;
  check(le||(bytes[0]===77&&bytes[1]===77),'TIFF形式ではありません');check(dv.getUint16(2,le)===42,'Classic TIFFのみ対応しています（BigTIFFはFijiで変換してください）');
  const u16=p=>dv.getUint16(p,le),u32=p=>dv.getUint32(p,le);
  function readIFD(offset){check(offset>0&&offset+2<=bytes.length,'IFD位置が不正です');const n=u16(offset);check(offset+2+12*n+4<=bytes.length,'IFDが途中で終了しています');const tags={};for(let i=0;i<n;i++){const q=offset+2+i*12,key=u16(q),type=u16(q+2),count=u32(q+4),size=TYPE_SIZE[type];if(!size)continue;const all=count*size,p=all<=4?q+8:u32(q+8);check(p+all<=bytes.length,'TIFFタグのデータ位置が不正です');if(type===2){tags[key]=new TextDecoder().decode(bytes.subarray(p,p+all)).replace(/\0+$/,'');continue}
    // Ignore unknown giant tags (microscope private data, thumbnails, etc.).
    if(count>100000&&![273,279].includes(key))continue;const a=[];for(let j=0;j<count;j++){const x=p+j*size;let v;switch(type){case 1:case 7:v=bytes[x];break;case 3:v=u16(x);break;case 4:v=u32(x);break;case 5:v=u32(x)/u32(x+4);break;case 6:v=dv.getInt8(x);break;case 8:v=dv.getInt16(x,le);break;case 9:v=dv.getInt32(x,le);break;case 10:v=dv.getInt32(x,le)/dv.getInt32(x+4,le);break;case 11:v=dv.getFloat32(x,le);break;case 12:v=dv.getFloat64(x,le);break;}a.push(v)}tags[key]=a;
   }return {tags,next:u32(offset+2+12*n)}}
  const pages=[],seen=new Set();for(let p=u32(4);p;){check(!seen.has(p),'TIFF IFDの循環');seen.add(p);const q=readIFD(p);pages.push(q.tags);p=q.next;check(pages.length<=50000,'断面数が多すぎます')}
  check(pages.length>0,'画像ページがありません');const t=pages[0],one=(tag,k,def)=>tag[k]?.[0]??def,W=one(t,256,0),H=one(t,257,0),samples=one(t,277,1),bits=one(t,258,8),format=one(t,339,1),desc=String(t[270]||'');
  check(W>0&&H>0,'画像の幅・高さが不正です');check([8,16,32].includes(bits)&&((bits===32&&format===3)||(bits<32&&format===1)),'8/16-bit unsigned または32-bit float TIFFのみ対応');
  check(samples===1||samples===3||samples===4,'未対応のサンプル数。Fijiでグレースケールhyperstackに変換してください');check((t[258]||[]).every(x=>x===bits),'異なるbit深度のチャンネルには未対応');
  const IJ={};for(const line of desc.split(/\r?\n/)){const i=line.indexOf('=');if(i>0)IJ[line.slice(0,i).trim()]=line.slice(i+1).trim()}
  let C=samples>1?(samples===4?3:samples):1,Z=pages.length,frames=1,sx=null,sy=null,sz=null,note=[],order='CZ',type='TIFF',expectedPages=pages.length,forceManual=false;
  const ome=(desc.includes('<OME')||desc.includes(':OME'))?desc.match(/<(?:\w+:)?Pixels\b[^>]*>/):null;
  if(IJ.ImageJ){
   type='ImageJ TIFF';C=Number(IJ.channels||1);Z=Number(IJ.slices||Math.max(1,Math.floor(Number(IJ.images||pages.length)/C)));frames=Number(IJ.frames||1);expectedPages=C*Z*frames;
   if(samples>1){check(C===1,'RGBと独立チャンネルの組み合わせは未対応です');C=3;expectedPages=Z*frames;}
   const unit=IJ.unit||'';sx=unit?microns(1/one(t,282,NaN),unit):null;sy=unit?microns(1/one(t,283,NaN),unit):null;sz=unit?microns(IJ.spacing,unit):null;
  }else if(ome){
   type='OME-TIFF (single series)';const m=ome[0],nPixels=(desc.match(/<(?:\w+:)?Pixels\b/g)||[]).length;
   check(nPixels===1,'複数シリーズOME-TIFFはFijiで単一hyperstackに変換してください');check(samples===1,'RGB OME-TIFFはFijiでグレースケールに変換してください');
   C=Number(attr(m,'SizeC')||1);Z=Number(attr(m,'SizeZ')||1);frames=Number(attr(m,'SizeT')||1);
   check(frames===1,'時系列OME-TIFFは単一時点に分けてください');order=(attr(m,'DimensionOrder')||'XYZCT').replace(/[XYT]/g,'');check(order==='CZ'||order==='ZC','未対応のOME DimensionOrder');
   check(Number(attr(m,'SizeX')||W)===W&&Number(attr(m,'SizeY')||H)===H,'OME-TIFF次元情報が一致しません');expectedPages=C*Z;
   // Reject noncanonical explicit plane mappings rather than silently interpreting wrong C/Z.
   for(const q of desc.matchAll(/<(?:\w+:)?TiffData\b[^>]*>/g)){const s=q[0],ifd=Number(attr(s,'IFD')||0),fc=Number(attr(s,'FirstC')||0),fz=Number(attr(s,'FirstZ')||0),ft=Number(attr(s,'FirstT')||0);if(ft!==0||ifd!==(order==='CZ'?fz*C+fc:fc*Z+fz))fail('非標準OME-TIFFのplane mapping。Fijiでhyperstack TIFFに保存してください。')}
   check(!desc.match(/<(?:\w+:)?UUID\b/),'複数ファイルOME-TIFFは未対応');
   sx=microns(attr(m,'PhysicalSizeX'),attr(m,'PhysicalSizeXUnit'));sy=microns(attr(m,'PhysicalSizeY'),attr(m,'PhysicalSizeYUnit'));sz=microns(attr(m,'PhysicalSizeZ'),attr(m,'PhysicalSizeZUnit'));
  }else{
   const unit=one(t,296,1),mult=unit===2?25400:unit===3?10000:null;if(mult){sx=mult/one(t,282,NaN);sy=mult/one(t,283,NaN);note.push('TIFF解像度タグ由来のXY値。顕微鏡校正値を確認してください。')}
   if(samples===1&&pages.length>1){forceManual=true;note.push('チャンネル数の記録なし。初期状態は1チャンネルとして読み込みます。')}
  }
  if(frames!==1)fail('時系列（T>1）は未対応です。Fijiで単一時点を保存してください。');
  check(Number.isInteger(C)&&Number.isInteger(Z)&&C>0&&Z>0&&C<=64,'次元情報が不正です');
  check(W*H*Z<=50000000,'1チャンネルの画像が大きすぎます（最大5000万ボクセル）。ROIを切り出して使用してください。');const total=W*H*C*Z;check(total<=180000000,'画像が大きすぎます（最大1.8億ボクセル・チャンネル合計）。ROIを切り出して使用してください。');
  const pageSize=W*H*samples*(bits/8);
  // Large ImageJ TIFF may have only first IFD followed by contiguous uncompressed pages.
  if(pages.length===1&&expectedPages>1&&IJ.ImageJ){
   check(one(t,259,1)===1&&(t[273]||[]).length===1&&one(t,278,H)>=H,'単一IFD ImageJの連続データは非圧縮のみ対応');
   const base=t[273][0];check(base+expectedPages*pageSize<=bytes.length,'連続ImageJ画像の長さが不足しています');
   for(let i=1;i<expectedPages;i++)pages.push({...t,273:[base+i*pageSize],279:[pageSize]});
  }
  check(pages.length===expectedPages||(!IJ.ImageJ&&!ome),'TIFFページ数とC/Z情報が一致しません');
  const Arr=bits===8?Uint8Array:bits===16?Uint16Array:Float32Array,channels=Array.from({length:C},()=>new Arr(W*H*Z));
  async function readPage(tg){
   check(one(tg,256,0)===W&&one(tg,257,0)===H&&one(tg,258,8)===bits&&one(tg,277,1)===samples,'全ページが同じ形状・bit深度である必要があります');check(!tg[324],'タイルTIFFは未対応。Fijiで標準TIFFへ保存してください');
   check(one(tg,284,1)===1,'Planar TIFFは未対応');check(one(tg,274,1)===1,'TIFF Orientationが標準向きではありません。Fijiで保存し直してください');
   const offsets=tg[273],counts=tg[279];check(offsets&&counts&&offsets.length===counts.length,'TIFF StripOffset/ByteCountが不正です');
   const compression=one(tg,259,1),rows=one(tg,278,H),predictor=one(tg,317,1);check(predictor===1||(predictor===2&&bits<=16),'未対応のPredictor');const out=new Arr(W*H*samples);
   for(let s=0;s<offsets.length;s++){const y=s*rows,n=Math.min(rows,H-y);if(n<=0)break;const start=offsets[s],end=start+counts[s];check(end<=bytes.length,'TIFF strip位置が不正です');const chunk=await decompress(bytes.subarray(start,end),compression,n*W*samples*bits/8);
    const view=new DataView(chunk.buffer,chunk.byteOffset,chunk.byteLength);const base=y*W*samples;
    for(let i=0;i<n*W*samples;i++){let val=bits===8?chunk[i]:bits===16?view.getUint16(i*2,le):view.getFloat32(i*4,le);if(!Number.isFinite(val))val=0;if(predictor===2&&i%(W*samples)>=samples)val=(val+out[base+i-samples])&((1<<bits)-1);out[base+i]=val}
   }return out;
  }
  for(let i=0;i<pages.length;i++){const p=await readPage(pages[i]);if(samples===1){const c=order==='CZ'?i%C:Math.floor(i/Z),z=order==='CZ'?Math.floor(i/C):i%Z;channels[c].set(p,z*W*H);}else{for(let c=0;c<C;c++){const a=channels[c],base=i*W*H;for(let q=0;q<W*H;q++)a[base+q]=p[q*samples+c]}}
   if(i%6===0||i===pages.length-1){progress((i+1)/pages.length);await new Promise(r=>setTimeout(r,0))}
  }
  return {width:W,height:H,depth:Z,channels,bits,type,spacing:[sx>0?sx:null,sy>0?sy:null,sz>0?sz:null],note,forceManual,order};
 }
 function stats(a){let lo=Infinity,hi=-Infinity;for(let i=0;i<a.length;i++){const x=a[i];if(x<lo)lo=x;if(x>hi)hi=x}const stride=Math.max(1,Math.ceil(a.length/120000)),s=[];for(let i=0;i<a.length;i+=stride)s.push(a[i]);s.sort((a,b)=>a-b);const p=q=>s[Math.min(s.length-1,Math.floor(q*(s.length-1)))];const span=Math.max(hi-lo,1e-6),guess=Math.max(lo+span*.002,p(.99));return{min:lo,max:hi,threshold:Math.min(hi,guess),display:Math.max(lo+span*.01,p(.999))}}
 return {read,stats};
})();
if(typeof module!=='undefined')module.exports=Tiff;
