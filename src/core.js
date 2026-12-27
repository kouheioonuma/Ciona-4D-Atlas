/* Ciona 4D Atlas — deterministic calibrated 3D image segmentation and display meshes. */
const Core=(()=>{
 const coords=(p,W,H)=>{const wh=W*H,z=Math.floor(p/wh),r=p-z*wh,y=Math.floor(r/W);return [r-y*W,y,z]};
 function bbox(vox,W,H){const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];for(const p of vox){const [x,y,z]=coords(p,W,H);min[0]=Math.min(min[0],x);min[1]=Math.min(min[1],y);min[2]=Math.min(min[2],z);max[0]=Math.max(max[0],x);max[1]=Math.max(max[1],y);max[2]=Math.max(max[2],z)}return{min,max}}
 function local(vox,W,H){const {min,max}=bbox(vox,W,H),off=min.map(x=>x-1),sz=max.map((x,i)=>x-off[i]+2),[nx,ny,nz]=sz,wh=nx*ny,N=wh*nz;if(N>50000000)throw Error('領域が大きすぎます。閾値を上げるかROIを縮小してください。');const mask=new Uint8Array(N),loc=new Uint32Array(vox.length);for(let i=0;i<vox.length;i++){const p=vox[i],z=Math.floor(p/(W*H)),r=p-z*W*H,y=Math.floor(r/W),x=r-y*W,q=(z-off[2])*wh+(y-off[1])*nx+x-off[0];mask[q]=1;loc[i]=q}return{mask,loc,off,nx,ny,nz,wh,N,toLocal(p){const [x,y,z]=coords(p,W,H);return(z-off[2])*wh+(y-off[1])*nx+x-off[0]}}}
 function edt(mask,nx,ny,nz,spacing){const wh=nx*ny,N=wh*nz,d=new Float64Array(N);for(let i=0;i<N;i++)d[i]=mask[i]?1e14:0;const nmax=Math.max(nx,ny,nz),f=new Float64Array(nmax),g=new Float64Array(nmax),v=new Int32Array(nmax),b=new Float64Array(nmax+1);
  function line(base,stride,n,w){for(let q=0;q<n;q++)f[q]=d[base+q*stride];let k=0;v[0]=0;b[0]=-Infinity;b[1]=Infinity;for(let q=1;q<n;q++){let s;do{const p=v[k];s=((f[q]+w*q*q)-(f[p]+w*p*p))/(2*w*(q-p));if(s>b[k]||k===0)break;k--}while(true);k++;v[k]=q;b[k]=s;b[k+1]=Infinity}k=0;for(let q=0;q<n;q++){while(b[k+1]<q)k++;const p=v[k];g[q]=w*(q-p)*(q-p)+f[p]}for(let q=0;q<n;q++)d[base+q*stride]=g[q]}
  for(let z=0;z<nz;z++)for(let y=0;y<ny;y++)line(z*wh+y*nx,1,nx,spacing[0]**2);
  for(let z=0;z<nz;z++)for(let x=0;x<nx;x++)line(z*wh+x,nx,ny,spacing[1]**2);
  for(let y=0;y<ny;y++)for(let x=0;x<nx;x++)line(y*nx+x,wh,nz,spacing[2]**2);return d;
 }
 class Heap{constructor(){this.a=[]}less(x,y){return x[0]<y[0]||(x[0]===y[0]&&(x[1]<y[1]||(x[1]===y[1]&&x[2]<y[2])))}push(x){const a=this.a;let i=a.length;a.push(x);while(i>0){const p=(i-1)>>1;if(!this.less(a[i],a[p]))break;[a[i],a[p]]=[a[p],a[i]];i=p}}pop(){const a=this.a,r=a[0],last=a.pop();if(a.length){a[0]=last;let i=0;for(;;){let l=i*2+1,r=l+1,m=i;if(l<a.length&&this.less(a[l],a[m]))m=l;if(r<a.length&&this.less(a[r],a[m]))m=r;if(m===i)break;[a[i],a[m]]=[a[m],a[i]];i=m}}return r}get length(){return this.a.length}}
 function watershed(vox,L,d,seeds,spacing){
  const {mask,loc,nx,wh,N}=L;let max=0;for(const q of loc)max=Math.max(max,Math.sqrt(d[q]));const level=new Float32Array(N);for(const q of loc)level[q]=max-Math.sqrt(d[q]);
  const barrier=new Float64Array(N);barrier.fill(Infinity);const length=new Float64Array(N);length.fill(Infinity);const owner=new Uint16Array(N),finalized=new Uint8Array(N),locked=new Uint8Array(N),heap=new Heap(),steps=[1,-1,nx,-nx,wh,-wh],metric=[spacing[0],spacing[0],spacing[1],spacing[1],spacing[2],spacing[2]];
  for(let i=0;i<seeds.length;i++){const q=seeds[i];if(!mask[q])throw Error('マーカーは同じ領域内に指定してください');owner[q]=i+1;locked[q]=1;barrier[q]=0;length[q]=0;heap.push([0,0,q,i+1])}
  while(heap.length){const [lev,dist,q,id]=heap.pop();if(finalized[q]||lev!==barrier[q]||dist!==length[q]||owner[q]!==id)continue;finalized[q]=1;
   for(let j=0;j<6;j++){const p=q+steps[j];if(!mask[p]||finalized[p]||locked[p])continue;const B=Math.max(lev,level[p]),D=dist+metric[j];if(B<barrier[p]||(B===barrier[p]&&D<length[p])){barrier[p]=B;length[p]=D;owner[p]=id;heap.push([B,D,p,id])}}
  }
  const buckets=seeds.map(()=>[]);for(let i=0;i<vox.length;i++){const id=owner[loc[i]];if(!id)throw Error('領域に未接続ボクセルがあるため分割できません');buckets[id-1].push(vox[i])}return buckets.map(x=>Uint32Array.from(x));
 }
 function split(vox,a,b,W,H,spacing){if(a===b)throw Error('異なる2点を指定してください');const L=local(vox,W,H),{mask,nx,ny,nz}=L,sa=L.toLocal(a),sb=L.toLocal(b);if(!mask[sa]||!mask[sb])throw Error('2点は同じ領域内で指定してください');return watershed(vox,L,edt(mask,nx,ny,nz,spacing),[sa,sb],spacing)}
 function autoSplit(vox,W,H,spacing,minVox,mode,gap){
  if(mode===0||vox.length<2*minVox||vox.length>200000)return[vox];
  const L=local(vox,W,H),{mask,loc,nx,ny,nz,wh}=L,d=edt(mask,nx,ny,nz,spacing),candidates=[];let dmax=0;for(const p of loc)dmax=Math.max(dmax,d[p]);
  const cutoff=Math.max((Math.min(...spacing)*2)**2,dmax*(mode===1?.25:.10));
  // local peaks in 26-neighborhood; treat plateaus by deterministic non-maximum suppression.
  for(const p of loc){if(d[p]<cutoff)continue;let peak=true;for(let dz=-1;dz<=1&&peak;dz++)for(let dy=-1;dy<=1&&peak;dy++)for(let dx=-1;dx<=1;dx++){if(d[p+dz*wh+dy*nx+dx]>d[p]+1e-8){peak=false;break}}if(peak)candidates.push(p)}
  candidates.sort((a,b)=>d[b]-d[a]||a-b);const chosen=[],s=gap*(mode===2?.66:1);
  for(const p of candidates){const z=Math.floor(p/wh),rem=p-z*wh,y=Math.floor(rem/nx),x=rem-y*nx;if(chosen.every(q=>Math.hypot((q.x-x)*spacing[0],(q.y-y)*spacing[1],(q.z-z)*spacing[2])>=s)){chosen.push({p,x,y,z});if(chosen.length>=32)break}}
  let seeds=chosen.map(q=>q.p);while(seeds.length>=2){const parts=watershed(vox,L,d,seeds,spacing),keep=seeds.filter((p,i)=>parts[i].length>=minVox);if(keep.length===seeds.length)return parts;seeds=keep}return[vox];
 }
 function gaussian(input,W,H,D,sx,sz,progress){
  const N=input.length;let a=Float32Array.from(input),b=new Float32Array(N),WH=W*H;
  for(const [axis,sigma] of [[0,sx],[1,sx],[2,sz]]){if(!(sigma>.01))continue;const r=Math.ceil(3*sigma),kernel=new Float32Array(2*r+1);let sum=0;for(let k=-r;k<=r;k++){const q=Math.exp(-.5*(k/sigma)**2);kernel[k+r]=q;sum+=q}for(let i=0;i<kernel.length;i++)kernel[i]/=sum;
   if(axis===0){for(let z=0;z<D;z++)for(let y=0;y<H;y++){const base=z*WH+y*W;for(let x=0;x<W;x++){let v=0;for(let k=-r;k<=r;k++)v+=a[base+Math.max(0,Math.min(W-1,x+k))]*kernel[k+r];b[base+x]=v}}}
   else if(axis===1){for(let z=0;z<D;z++)for(let y=0;y<H;y++)for(let x=0;x<W;x++){let v=0;for(let k=-r;k<=r;k++)v+=a[z*WH+Math.max(0,Math.min(H-1,y+k))*W+x]*kernel[k+r];b[z*WH+y*W+x]=v}}
   else {for(let z=0;z<D;z++)for(let y=0;y<H;y++)for(let x=0;x<W;x++){let v=0;for(let k=-r;k<=r;k++)v+=a[Math.max(0,Math.min(D-1,z+k))*WH+y*W+x]*kernel[k+r];b[z*WH+y*W+x]=v}}
   [a,b]=[b,a];progress?.(.08+axis*.1,'3D平滑化');
  }return a;
 }
 function connected(v,W,H,D,threshold,minVox,progress){
  const N=v.length,WH=W*H,labels=new Int32Array(N),q=new Uint32Array(N);let id=0;const regions=[];
  for(let p=0;p<N;p++){if(p%500000===0)progress?.(.35+.16*p/N,'連結成分の検出');if(labels[p]!==0||!(v[p]>threshold))continue;let head=0,tail=1;q[0]=p;labels[p]=-1;
   while(head<tail){const a=q[head++],z=Math.floor(a/WH),r=a-z*WH,y=Math.floor(r/W),x=r-y*W;
    const visit=b=>{if(labels[b]===0&&v[b]>threshold){labels[b]=-1;q[tail++]=b}};
    if(x>0)visit(a-1);if(x<W-1)visit(a+1);if(y>0)visit(a-W);if(y<H-1)visit(a+W);if(z>0)visit(a-WH);if(z<D-1)visit(a+WH);
   }
   if(tail>=minVox){if(regions.length>=5000)throw Error('領域数が多すぎます。閾値や最小領域を調整してください。');const vox=q.slice(0,tail);id++;for(const x of vox)labels[x]=id;regions.push(vox);}
  }return regions;
 }
 // Display surface nets. Calibrated coordinates; Y sign flipped for Blender-friendly orientation.
 function surface(vox,W,H,spacing){
  const [sx,sy,sz]=spacing,{mask,off,nx,ny,nz,wh,N}=local(vox,W,H),ids=new Int32Array(N);ids.fill(-1);const vertices=[],triangles=[];
  const corners=[[0,0,0],[1,0,0],[0,1,0],[1,1,0],[0,0,1],[1,0,1],[0,1,1],[1,1,1]],edges=[[0,1],[2,3],[4,5],[6,7],[0,2],[1,3],[4,6],[5,7],[0,4],[1,5],[2,6],[3,7]],m=new Uint8Array(8);
  for(let z=0;z<nz-1;z++)for(let y=0;y<ny-1;y++)for(let x=0;x<nx-1;x++){const p=z*wh+y*nx+x;m[0]=mask[p];m[1]=mask[p+1];m[2]=mask[p+nx];m[3]=mask[p+nx+1];m[4]=mask[p+wh];m[5]=mask[p+wh+1];m[6]=mask[p+wh+nx];m[7]=mask[p+wh+nx+1];const sum=m[0]+m[1]+m[2]+m[3]+m[4]+m[5]+m[6]+m[7];if(sum===0||sum===8)continue;let a=0,b=0,c=0,n=0;for(const [u,v] of edges)if(m[u]!==m[v]){a+=(corners[u][0]+corners[v][0])*.5;b+=(corners[u][1]+corners[v][1])*.5;c+=(corners[u][2]+corners[v][2])*.5;n++}ids[p]=vertices.length/3;vertices.push((x+off[0]+a/n)*sx,-(y+off[1]+b/n)*sy,(z+off[2]+c/n)*sz);}
  function quad(a,b,c,d,flip){if(Math.min(a,b,c,d)<0)return;if(flip)triangles.push(a,c,b,a,d,c);else triangles.push(a,b,c,a,c,d)}
  for(let z=0;z<nz-1;z++)for(let y=0;y<ny-1;y++)for(let x=0;x<nx-1;x++){const p=z*wh+y*nx+x,base=mask[p],a=ids[p];if(a<0)continue;if(y>0&&z>0&&base!==mask[p+1])quad(a,ids[p-nx],ids[p-nx-wh],ids[p-wh],!!base);if(x>0&&z>0&&base!==mask[p+nx])quad(a,ids[p-wh],ids[p-wh-1],ids[p-1],!!base);if(x>0&&y>0&&base!==mask[p+wh])quad(a,ids[p-1],ids[p-1-nx],ids[p-nx],!!base)}
  const pos=Float32Array.from(vertices),f=Uint32Array.from(triangles),nV=pos.length/3;if(!f.length)throw Error('メッシュの生成に失敗しました。');
  // Taubin smoothing, geometry only. Weighted triangle-neighbor averaging.
  const degree=new Uint32Array(nV),sum=new Float32Array(pos.length);
  function relax(k){sum.fill(0);degree.fill(0);for(let i=0;i<f.length;i+=3){const a=f[i],b=f[i+1],c=f[i+2];for(const [u,v] of [[a,b],[b,c],[c,a]]){degree[u]++;degree[v]++;for(let j=0;j<3;j++){sum[u*3+j]+=pos[v*3+j];sum[v*3+j]+=pos[u*3+j]}}}for(let i=0;i<nV;i++)if(degree[i])for(let j=0;j<3;j++)pos[i*3+j]+=k*(sum[i*3+j]/degree[i]-pos[i*3+j])}
  for(let i=0;i<2;i++){relax(.38);relax(-.41)}return{v:pos,f};
 }
 function metrics(vox,W,H,D,spacing){let x=0,y=0,z=0,edge=false;for(const p of vox){const q=coords(p,W,H);x+=q[0];y+=q[1];z+=q[2];if(q[0]===0||q[0]===W-1||q[1]===0||q[1]===H-1||q[2]===0||q[2]===D-1)edge=true}const n=vox.length,center=[x/n,y/n,z/n];return {n,center,um:center.map((v,i)=>v*spacing[i]),volume:n*spacing.reduce((a,b)=>a*b,1),edge}}
 function makeRegion(vox,W,H,D,spacing){return{vox,mesh:surface(vox,W,H,spacing),metrics:metrics(vox,W,H,D,spacing)}}
 function segment(input,W,H,D,spacing,cfg,progress){
  const v=gaussian(input,W,H,D,cfg.sigmaXY,cfg.sigmaZ,progress),cc=connected(v,W,H,D,cfg.threshold,cfg.minVox,progress),parts=[];
  for(let i=0;i<cc.length;i++){progress?.(.52+.12*i/Math.max(1,cc.length),'自動分離');parts.push(...autoSplit(cc[i],W,H,spacing,cfg.minVox,cfg.split,cfg.seedGap));if(parts.length>5000)throw Error('領域数が多すぎます。条件を調整してください。')}
  parts.sort((a,b)=>b.length-a.length);const labels=new Int32Array(input.length),regions=[];for(let i=0;i<parts.length;i++){progress?.(.65+.34*i/Math.max(1,parts.length),'3Dメッシュ構築');const p=parts[i];for(const q of p)labels[q]=i+1;regions.push({id:i+1,...makeRegion(p,W,H,D,spacing)})}
  progress?.(1,'完了');return{labels,regions,nextId:regions.length+1};
 }
 return{coords,bbox,local,edt,split,autoSplit,surface,metrics,makeRegion,segment,gaussian,connected};
})();
if(typeof module!=='undefined')module.exports=Core;
