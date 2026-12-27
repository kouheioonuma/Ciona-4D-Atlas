/* Local export: labeled TIFF, measurements, OBJ+MTL, ZIP (uncompressed). */
const AtlasExport=(()=>{
 const enc=new TextEncoder(),csvEsc=x=>'"'+String(x??'').replaceAll('"','""')+'"';
 function csv(channels,calibrated){const header=['channel','region_id','cell_name','nucleus_id','parent_id','mitotic_phase','phase_source','label_color','x_px','y_px','z_index','x_um','y_um','z_um','volume_voxels','volume_um3','touches_image_boundary','mask_manually_edited'];const lines=[header.join(',')];for(const c of channels){for(const r of c.regions.values()){const m=r.metrics;lines.push([c.index+1,r.id,r.name,r.track||'',r.parent||'',r.phase||'unknown',r.phaseSource||'', '#'+r.color.map(v=>Math.round(v*255).toString(16).padStart(2,'0')).join(''),...m.center.map(x=>x.toFixed(4)),...(calibrated?m.um.map(x=>x.toFixed(4)):['','','']),m.n,calibrated?m.volume.toFixed(5):'',m.edge,!!r.maskEdited].map(csvEsc).join(','))}}return '\uFEFF'+lines.join('\r\n')+'\r\n'}
 function obj(channels,spacing,depth,flip){const obj=['# Ciona 4D Atlas. one unit = micrometer if calibrated.','mtllib model.mtl'],mtl=[];let base=1;const fnum=x=>Number(x.toFixed(5));for(const c of channels)for(const r of c.regions.values()){const key='C'+(c.index+1)+'_R'+r.id,alias=r.name?('_'+r.name.replace(/[\s#\\\/]/g,'_').replace(/[\n\r]/g,'_')):'';obj.push('o '+key+alias,'usemtl '+key);mtl.push('newmtl '+key,'Kd '+r.color.map(fnum).join(' '),'Ka 0.12 0.12 0.12','Ks 0.12 0.12 0.12','Ns 20','');const v=r.mesh.v,f=r.mesh.f;for(let i=0;i<v.length;i+=3)obj.push('v '+fnum(v[i])+' '+fnum(v[i+1])+' '+fnum(flip?(depth-1)*spacing[2]-v[i+2]:v[i+2]));for(let i=0;i<f.length;i+=3)obj.push('f '+(base+f[i])+' '+(base+f[i+(flip?2:1)])+' '+(base+f[i+(flip?1:2)]));base+=v.length/3}return{obj:obj.join('\n')+'\n',mtl:mtl.join('\n')+'\n'}}
 // TIFF, unsigned 16-bit mask IDs, one strip per Z page, ImageJ metadata.
 function labelTiff(labels,W,H,D,spacing,calibrated){
  for(let i=0;i<labels.length;i++)if(labels[i]<0||labels[i]>65535)throw Error('ラベルIDが16bit TIFFの範囲外です。');
  const desc=enc.encode('ImageJ=1.53\nimages='+D+'\nslices='+D+'\n'+(calibrated?'unit=micron\nspacing='+spacing[2]+'\n':'unit=pixel\n')+'\0'),n=calibrated?14:11,ifdSize=2+12*n+4,first=8,descOff=first+D*ifdSize,rxOff=descOff+desc.length,ryOff=rxOff+8,base=ryOff+8+(ryOff%2),plane=W*H*2,buffer=new ArrayBuffer(base+D*plane),d=new DataView(buffer),u8=new Uint8Array(buffer);
  d.setUint16(0,0x4949,true);d.setUint16(2,42,true);d.setUint32(4,first,true);u8.set(desc,descOff);
  if(calibrated){const scale=1000000;d.setUint32(rxOff,Math.round((1/spacing[0])*scale),true);d.setUint32(rxOff+4,scale,true);d.setUint32(ryOff,Math.round((1/spacing[1])*scale),true);d.setUint32(ryOff+4,scale,true)}
  for(let z=0;z<D;z++){const off=first+z*ifdSize;d.setUint16(off,n,true);const tags=[[256,4,1,W],[257,4,1,H],[258,3,1,16],[259,3,1,1],[262,3,1,1],[270,2,desc.length,descOff],[273,4,1,base+z*plane],[277,3,1,1],[278,4,1,H],[279,4,1,plane],[339,3,1,1]];
   if(calibrated)tags.push([282,5,1,rxOff],[283,5,1,ryOff],[296,3,1,1]);tags.sort((a,b)=>a[0]-b[0]);for(let i=0;i<tags.length;i++){const p=off+2+i*12,[tag,type,count,val]=tags[i];d.setUint16(p,tag,true);d.setUint16(p+2,type,true);d.setUint32(p+4,count,true);if(type===3&&count===1)d.setUint16(p+8,val,true);else d.setUint32(p+8,val,true)}d.setUint32(off+2+n*12,z===D-1?0:off+ifdSize,true);
   for(let q=0;q<W*H;q++)d.setUint16(base+z*plane+q*2,labels[z*W*H+q],true)
  }return new Uint8Array(buffer)
 }
 const table=new Uint32Array(256);for(let i=0;i<256;i++){let c=i;for(let j=0;j<8;j++)c=(c&1)?0xedb88320^(c>>>1):c>>>1;table[i]=c>>>0}
 function crc32(data){let c=0xffffffff;for(let i=0;i<data.length;i++)c=table[(c^data[i])&255]^(c>>>8);return(c^0xffffffff)>>>0}
 function zip(entries){
  const parts=[],central=[];let offset=0,cdSize=0;for(const [name,payload] of entries){const file=typeof payload==='string'?enc.encode(payload):payload,n=enc.encode(name),crc=crc32(file);if(file.length>0xffffffff||offset+file.length>0xffffffff)throw Error('ZIPサイズが上限を超えます');
   const local=new Uint8Array(30+n.length),l=new DataView(local.buffer);l.setUint32(0,0x04034b50,true);l.setUint16(4,20,true);l.setUint16(6,0x800,true);l.setUint16(12,33,true);l.setUint32(14,crc,true);l.setUint32(18,file.length,true);l.setUint32(22,file.length,true);l.setUint16(26,n.length,true);local.set(n,30);
   const cen=new Uint8Array(46+n.length),c=new DataView(cen.buffer);c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint16(14,33,true);c.setUint32(16,crc,true);c.setUint32(20,file.length,true);c.setUint32(24,file.length,true);c.setUint16(28,n.length,true);c.setUint32(42,offset,true);cen.set(n,46);parts.push(local,file);central.push(cen);offset+=local.length+file.length;cdSize+=cen.length;
  }const end=new Uint8Array(22),e=new DataView(end.buffer);e.setUint32(0,0x06054b50,true);e.setUint16(8,entries.length,true);e.setUint16(10,entries.length,true);e.setUint32(12,cdSize,true);e.setUint32(16,offset,true);return new Blob([...parts,...central,end],{type:'application/zip'})
 }
 return {csv,obj,labelTiff,zip};
})();
if(typeof module!=='undefined')module.exports=AtlasExport;
