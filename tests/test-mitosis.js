const assert=require('node:assert/strict'),M=require('../src/mitosis.js'),T=require('../src/track.js');
const o=(frame,track,phase,x,parent=0,phaseSource='manual')=>({frame,channel:0,id:track,track,parent,phase,phaseSource,center:[x,0,0],radius:2,color:[.5,.8,.6],name:'',voxel:[x,0,0],volume:10,n:10,calibrated:true});
const frames=[
 [o(0,1,'interphase',0),o(0,2,'interphase',12)],
 [o(1,1,'prophase',1),o(1,2,'interphase',12)],
 [o(2,1,'metaphase',2),o(2,2,'interphase',12)],
 [o(3,3,'anaphase',0,1),o(3,4,'anaphase',4,1),o(3,2,'interphase',12)],
 [o(4,3,'telophase',-1),o(4,4,'telophase',5),o(4,2,'interphase',12)],
 [o(5,3,'interphase',-2),o(5,4,'interphase',6),o(5,2,'interphase',12)]
], obs=frames.flat();
let m=M.build(obs,{rule:'interphase',enabled:true});
assert(!m.invalid);assert.equal(m.events.length,1);assert.equal(m.events[0].release,5);
assert.deepEqual(frames.map((a,i)=>M.counts(m,a,i,0).definedCells),[2,2,2,2,2,3]);
assert.deepEqual(frames.map((a,i)=>M.counts(m,a,i,0).regions),[2,2,2,3,3,3]);
assert.equal(M.cellId(m,frames[4][0]),'Cell1');assert.equal(M.cellId(m,frames[5][0]),'Cell3');
assert.equal(M.build(obs,{rule:'telophase'}).events[0].release,4);
assert.equal(M.build(obs,{rule:'anaphase'}).events[0].release,3);
assert.equal(M.build(obs,{rule:'observed'}).events[0].release,3);
assert.equal(M.build(obs,{rule:'interphase',overrides:{1:3}}).events[0].release,3);
const blank=obs.map(x=>({...x,phase:'unknown',phaseSource:''}));blank[0].phase='prophase';blank[0].phaseSource='manual';
m=M.build(blank,{rule:'interphase'});assert.equal(m.events[0].release,null);assert.equal(M.counts(m,blank.filter(x=>x.frame===5),5,0).definedCells,2);
const guesses=M.suggest(blank,m);assert(!guesses.some(g=>g.o===blank[0]));assert(guesses.some(g=>g.o.track===1&&g.phase==='metaphase'));assert(guesses.some(g=>g.o.track===3&&g.phase==='telophase'));
const changed=blank.map(x=>{const s=guesses.find(g=>g.o===x);return s?{...x,phase:s.phase,phaseSource:s.phaseSource}:x});
const proposed=M.build(changed,{rule:'interphase'});assert.equal(proposed.events[0].release,5);assert.equal(proposed.events[0].basis,'自動候補');
m=M.build(obs,{rule:'interphase'});
const metaphase=M.sample(frames[2],frames[3],0,m,2).find(x=>x.track===1);assert.equal(metaphase.axial,.4);
const early=M.sample(frames[2],frames[3],.25,m,2.25);assert(early.some(x=>x.track===1));assert(!early.some(x=>x.track===3));
const late=M.sample(frames[2],frames[3],.75,m,2.75);assert(late.some(x=>x.track===3));assert(late.some(x=>x.track===4));assert(!late.some(x=>x.track===1));
assert.equal(late.find(x=>x.track===3).cell_id,'Cell1');assert(M.ellipsoid(metaphase).v.every(Number.isFinite));
const raw=T.sample(frames[2],frames[3],.25);assert(raw.some(x=>x.track===3));assert(!raw.some(x=>x.track===1));
const conflict=obs.map(x=>x.track===4&&x.frame===3?{...x,phase:'metaphase'}:x);assert(M.build(conflict,{rule:'interphase'}).events[0].conflict);
console.log('PASS phase annotation candidates preserve manual, phase-aware interpolation, independent cell counting, overrides, unconfirmed/conflicting phases, geometry.');
