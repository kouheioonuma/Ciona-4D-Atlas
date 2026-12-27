const assert=require('node:assert/strict'),Edit=require('../src/edit.js'),Suggest=require('../src/suggest.js'),Lineage=require('../src/lineage.js'),Core=require('../src/core.js');
const W=40,H=40,D=14,wh=W*H,p=(x,y,z)=>z*wh+y*W+x;
const vox=Uint32Array.from([p(10,10,6),p(11,10,6),p(12,10,6)]),labels=new Int32Array(wh*D);for(const i of vox)labels[i]=1;labels[p(13,10,6)]=2;
const res={labels,regions:new Map([[1,{id:1,vox}],[2,{id:2,vox:Uint32Array.of(p(13,10,6))}]])};
const d=Edit.create(res,1);Edit.begin(d);Edit.stamp(d,12,10,6,2,0,W,H,D,true);Edit.end(d);
assert(d.skipped>0);assert(!Edit.inside(d,p(13,10,6)));assert.equal(labels[p(12,9,6)],0);assert(Edit.size(d)>vox.length);
Edit.begin(d);Edit.stamp(d,10,10,6,1,0,W,H,D,false);Edit.end(d);assert(!Edit.inside(d,p(10,10,6)));Edit.undo(d);assert(Edit.inside(d,p(10,10,6)));Edit.undo(d);assert.deepEqual([...Edit.voxels(d)],[...vox]);
const n=Edit.create(res);Edit.begin(n);Edit.stamp(n,20,20,7,3,2,W,H,D,true);Edit.line(n,[20,20],[26,20],7,3,2,W,H,D,true);Edit.end(n);const v=Edit.voxels(n);assert(v.length>100&&new Set([...v].map(i=>Math.floor(i/wh))).size===5);assert(new Set(v).size===v.length);assert(v.every(i=>labels[i]===0));assert.equal(Core.makeRegion(v,W,H,D,[.5,.5,1]).metrics.n,v.length);
function ball(id,track,x,y,z,r,parent=0){const a=[];for(let k=0;k<D;k++)for(let j=0;j<H;j++)for(let i=0;i<W;i++)if((i-x)**2+(j-y)**2+((k-z)*2)**2<=r*r)a.push(p(i,j,k));const b=Uint32Array.from(a);return{id,track,parent,vox:b,metrics:Core.metrics(b,W,H,D,[.5,.5,1]),name:'',color:[.4,.6,.9]}}
const prev=[ball(1,1,12,10,6,4),ball(2,2,30,29,6,4),ball(3,3,30,10,6,3)],now=[ball(1,0,13,11,6,4),ball(2,0,29,28,6,4),ball(3,0,31,10,6,3)];
function context(regions){const raw=new Uint16Array(wh*D);for(const a of regions)for(const i of a.vox)raw[i]=100+a.id*100;return{regions,W,H,D,spacing:[.5,.5,1],physical:true,raw,stats:{min:0,display:400}}}
const r=Suggest.rank(context(now),context(prev),1,{aligned:true,intensity:true});assert.equal(r.same[0].id,1);assert(r.same.every(a=>Number.isFinite(a.score)&&a.score>=0&&a.score<=1));assert(r.same[0].distance>0);assert(r.same[0].intensity!==null);assert(r.same[0].neighbor!==null);assert(r.daughter.every(a=>a.sister?.id!==1));
const r2=Suggest.rank(context(now),context(prev),1,{aligned:false,intensity:false});assert(r2.same.every(a=>a.distance===null&&a.intensity===null));assert(r2.daughter.every(a=>a.sister===null));
const divided=[ball(1,0,10,10,6,3),ball(2,0,14,10,6,3),ball(3,0,30,29,6,4)];
const dr=Suggest.rank(context(divided),context(prev),1,{aligned:true,intensity:false});assert.equal(dr.daughter[0].id,1);assert.equal(dr.daughter[0].sister.id,2);
const ob=(frame,track,id,parent=0,name='')=>({frame,track,id,parent,name,channel:0,color:[.4,.6,.9]});
const obs=[ob(0,1,1,0,'A14.501 & <x>'),ob(1,1,2),ob(2,2,3,1),ob(2,3,4,1),ob(4,3,5),ob(2,0,6)];
const g=Lineage.layout(obs,5,10);assert.equal(g.nodes.length,5);assert.equal(g.edges.filter(x=>x.type==='division').length,2);assert.equal(g.edges.filter(x=>x.type==='gap').length,1);assert.equal(g.unregistered,1);const svg=Lineage.svg(g);assert(svg.includes('&amp;')&&svg.includes('&lt;x&gt;')&&svg.includes('stroke-dasharray'));
console.log('PASS exact mask add/erase, stroke undo, overlap protection, 3D brush, same/daughter ranking, feature omission, lineage branching and observed gaps');

// Publication-style lineage: branch at first daughter time, orthogonal geometry, independently styled tracks.
const styled=Lineage.layout(obs,5,10,null,{width:3,colorMode:'uniform',color:'#555555',labelMode:'both',points:true,bands:true,overrides:{'0:1':{width:6,color:'#247532'},'0:2':{width:4,color:'#79a851'}}});
assert(styled.segments.every(e=>e.x1===e.x2||e.y1===e.y2));
assert.equal(styled.segments.filter(e=>e.type==='division').length,2);
assert(styled.segments.filter(e=>e.type==='division').every(e=>e.x1===styled.axes[2].x&&e.x2===styled.axes[2].x));
assert(styled.segments.some(e=>e.type==='unobserved'&&e.dashed&&e.color==='#247532'&&e.width===6));
assert(styled.segments.some(e=>e.type==='division'&&e.key==='0:2'&&e.color==='#79a851'&&e.width===4));
assert(styled.segments.some(e=>e.type==='gap'&&e.key==='0:3'&&e.color==='#555555'&&e.width===3));
assert.deepEqual(Lineage.descendantKeys(styled,'0:1').sort(),['0:1','0:2','0:3']);
const styledSVG=Lineage.svg(styled);assert(styledSVG.includes('stroke="#247532" stroke-width="6"')&&styledSVG.includes('stroke="#79a851" stroke-width="4"')&&styledSVG.includes('fill-opacity="0.09"'));
const unsafe=Lineage.normalizeStyle({width:99,color:'bad',overrides:{'0:1':{color:'<svg>',width:1},'__proto__':{width:2}}});assert.equal(unsafe.width,2.5);assert.equal(unsafe.overrides['0:1'].width,1);assert(!unsafe.overrides['0:1'].color);
console.log('PASS orthogonal division geometry, per-line style, descendant styling, SVG export and style validation');
