import test from 'node:test';import assert from 'node:assert/strict';
import {evaluateState,latestSnapshotDir,runAutoRecover} from './auto-recover.mjs';

// Isolated fixtures only: every side effect is injected, so these tests
// never touch systemd, npm, the network or the real snapshot store.
const healthyVerify={passed:true,checks:[
 {name:'herdr-workbench-web',passed:true},
 {name:'herdr-workbench-queue',passed:true},
 {name:'Background queue heartbeat',passed:true},
]};
const healthyTools=[
 {name:'hc',installed:true,loggedIn:null},
 {name:'claude',installed:true,loggedIn:true},
 {name:'codex',installed:true,loggedIn:true},
 {name:'mcode',installed:true,loggedIn:true},
 {name:'agy',installed:true,loggedIn:true},
];
const allUnits={'herdr-workbench-web':true,'herdr-workbench-queue':true};
const healthyProbe=()=>({verify:healthyVerify,tools:healthyTools,units:allUnits});
// Replacement signature: queue unit file gone, both service checks failing,
// claude wiped; the other CLIs survive in the home directory.
const replacedProbe=()=>({
 verify:{passed:false,checks:[
  {name:'herdr-workbench-web',passed:false},
  {name:'herdr-workbench-queue',passed:false},
  {name:'Background queue heartbeat',passed:false},
 ]},
 tools:healthyTools.map(t=>t.name==='claude'?{name:'claude',installed:false,loggedIn:null}:t),
 units:{'herdr-workbench-web':true,'herdr-workbench-queue':false},
});
function fakeDeps(probes,{restoreOk=true,installOk=true,snapshot='/fixtures/snapshots/2026-01-01T00-00-00.000Z-aaaa'}={}){
 const calls={probe:0,restore:[],install:0,latestSnapshot:0};
 let index=0;
 const deps={
  probe:()=>{calls.probe++;return probes[Math.min(index++,probes.length-1)];},
  latestSnapshot:()=>{calls.latestSnapshot++;return snapshot;},
  restore:dir=>{calls.restore.push(dir);return {ok:restoreOk,status:restoreOk?0:1};},
  installClaude:()=>{calls.install++;return {ok:installOk,status:installOk?0:1};},
 };
 return {calls,deps};
}

test('evaluateState: a fully healthy probe needs no action',()=>{
 const evaluation=evaluateState(healthyProbe());
 assert.equal(evaluation.healthy,true);
 assert.equal(evaluation.decision,'none');
 assert.deepEqual(evaluation.signature,{unitMissing:false,serviceInactive:false,claudeMissing:false});
});
test('evaluateState: any one replacement signal is enough to match the signature',()=>{
 const onlyUnit={verify:healthyVerify,tools:healthyTools,units:{'herdr-workbench-web':false,'herdr-workbench-queue':true}};
 assert.equal(evaluateState(onlyUnit).signature.unitMissing,true);
 assert.equal(evaluateState(onlyUnit).decision,'recover');
 const onlyClaude={verify:healthyVerify,tools:healthyTools.map(t=>t.name==='claude'?{...t,installed:false,loggedIn:null}:t),units:allUnits};
 assert.equal(evaluateState(onlyClaude).signature.claudeMissing,true);
 assert.equal(evaluateState(onlyClaude).decision,'recover');
 const onlyService={verify:{passed:false,checks:[{name:'herdr-workbench-web',passed:false}]},tools:healthyTools,units:allUnits};
 assert.equal(evaluateState(onlyService).signature.serviceInactive,true);
 assert.equal(evaluateState(onlyService).decision,'recover');
});
test('evaluateState: a lone logout matches no replacement signal',()=>{
 const probe={verify:healthyVerify,tools:healthyTools.map(t=>t.name==='codex'?{...t,loggedIn:false}:t),units:allUnits};
 const evaluation=evaluateState(probe);
 assert.equal(evaluation.healthy,false);
 assert.equal(evaluation.decision,'alert-only');
 assert.deepEqual(evaluation.loggedOut,['codex']);
});
test('evaluateState: a failed verify probe is unhealthy but not a replacement signature',()=>{
 const evaluation=evaluateState({verify:null,tools:healthyTools,units:allUnits});
 assert.equal(evaluation.healthy,false);
 assert.equal(evaluation.verifyAvailable,false);
 assert.equal(evaluation.decision,'alert-only');
});
test('latestSnapshotDir picks the newest directory and tolerates a missing store',()=>{
 const fsImpl={readdirSync:()=>[
  {name:'2026-01-01T00-00-00.000Z-aaaa',isDirectory:()=>true},
  {name:'2026-01-03T00-00-00.000Z-cccc',isDirectory:()=>true},
  {name:'2026-01-02T00-00-00.000Z-bbbb',isDirectory:()=>true},
  {name:'notes.txt',isDirectory:()=>false},
 ]};
 assert.equal(latestSnapshotDir('/snap',fsImpl),'/snap/2026-01-03T00-00-00.000Z-cccc');
 assert.equal(latestSnapshotDir('/snap',{readdirSync:()=>[]}),null);
 assert.equal(latestSnapshotDir('/snap',{readdirSync:()=>{throw Error('ENOENT');}}),null);
});

test('runAutoRecover: healthy host is a read-only no-op',()=>{
 const {calls,deps}=fakeDeps([healthyProbe()]);
 const result=runAutoRecover(deps);
 assert.equal(result.action,'none');
 assert.equal(calls.probe,1);
 assert.equal(calls.latestSnapshot,0);
 assert.deepEqual(calls.restore,[]);
 assert.equal(calls.install,0);
});
test('runAutoRecover: replacement signature restores the newest snapshot and reinstalls a missing claude',()=>{
 const {calls,deps}=fakeDeps([replacedProbe(),healthyProbe()]);
 const result=runAutoRecover(deps);
 assert.equal(result.action,'recovered');
 assert.equal(result.snapshotDir,'/fixtures/snapshots/2026-01-01T00-00-00.000Z-aaaa');
 assert.deepEqual(calls.restore,['/fixtures/snapshots/2026-01-01T00-00-00.000Z-aaaa']);
 assert.equal(calls.install,1);
 assert.equal(result.claudeReinstalled,true);
 assert.equal(calls.probe,2);
});
test('runAutoRecover: claude present means restore without a reinstall',()=>{
 const probe={verify:{passed:false,checks:[{name:'herdr-workbench-queue',passed:false}]},tools:healthyTools,units:allUnits};
 const {calls,deps}=fakeDeps([probe,healthyProbe()]);
 const result=runAutoRecover(deps);
 assert.equal(result.action,'recovered');
 assert.equal(calls.restore.length,1);
 assert.equal(calls.install,0);
 assert.equal(result.claudeReinstalled,false);
});
test('runAutoRecover: a lone logout is alert-only and changes nothing',()=>{
 const probe={verify:healthyVerify,tools:healthyTools.map(t=>t.name==='mcode'?{...t,loggedIn:false}:t),units:allUnits};
 const {calls,deps}=fakeDeps([probe]);
 const result=runAutoRecover(deps);
 assert.equal(result.action,'alert-only');
 assert.equal(calls.probe,1);
 assert.equal(calls.latestSnapshot,0);
 assert.deepEqual(calls.restore,[]);
 assert.equal(calls.install,0);
});
test('runAutoRecover: a failing restore reports failed at the restore stage',()=>{
 const {calls,deps}=fakeDeps([replacedProbe()],{restoreOk:false});
 const result=runAutoRecover(deps);
 assert.equal(result.action,'failed');
 assert.equal(result.stage,'restore');
 assert.equal(calls.install,0);
});
test('runAutoRecover: no snapshot on the host reports failed at the snapshot stage',()=>{
 const {calls,deps}=fakeDeps([replacedProbe()],{snapshot:null});
 const result=runAutoRecover(deps);
 assert.equal(result.action,'failed');
 assert.equal(result.stage,'snapshot');
 assert.deepEqual(calls.restore,[]);
});
test('runAutoRecover: a failing claude reinstall reports failed at the install stage',()=>{
 const {deps}=fakeDeps([replacedProbe()],{installOk:false});
 const result=runAutoRecover(deps);
 assert.equal(result.action,'failed');
 assert.equal(result.stage,'install-claude');
});
test('runAutoRecover: still unhealthy after recovery reports failed at the verify stage',()=>{
 const {deps}=fakeDeps([replacedProbe(),replacedProbe()]);
 const result=runAutoRecover(deps);
 assert.equal(result.action,'failed');
 assert.equal(result.stage,'verify');
 assert.deepEqual(result.verification.failedChecks,['herdr-workbench-web','herdr-workbench-queue','Background queue heartbeat']);
});
test('runAutoRecover: dry-run reports the recovery decision without executing it',()=>{
 const {calls,deps}=fakeDeps([replacedProbe()]);
 const result=runAutoRecover({...deps,dryRun:true});
 assert.equal(result.action,'recover');
 assert.equal(result.executed,false);
 assert.equal(result.dryRun,true);
 assert.equal(calls.latestSnapshot,0);
 assert.deepEqual(calls.restore,[]);
 assert.equal(calls.install,0);
});

test('evaluateState: well-formed probes are marked determinate',()=>{
 assert.equal(evaluateState(healthyProbe()).indeterminate,false);
 assert.equal(evaluateState(replacedProbe()).indeterminate,false);
 const logout={verify:healthyVerify,tools:healthyTools.map(t=>t.name==='agy'?{...t,loggedIn:false}:t),units:allUnits};
 assert.equal(evaluateState(logout).indeterminate,false);
});
test('evaluateState: malformed probe data never throws and is indeterminate alert-only',()=>{
 const malformed=[
  null,
  undefined,
  'junk',
  42,
  [],
  {},
  {verify:healthyVerify,tools:[],units:allUnits},
  {verify:healthyVerify,tools:healthyTools.filter(t=>t.name!=='claude'),units:allUnits},
  {verify:healthyVerify,tools:healthyTools.filter(t=>t.name!=='codex'),units:allUnits},
  {verify:healthyVerify,tools:[...healthyTools,null],units:allUnits},
  {verify:healthyVerify,tools:'healthyTools',units:allUnits},
  {verify:healthyVerify,tools:healthyTools,units:{'herdr-workbench-web':true}},
  {verify:healthyVerify,tools:healthyTools,units:{'herdr-workbench-web':true,'herdr-workbench-queue':'yes'}},
  {verify:healthyVerify,tools:healthyTools,units:null},
  {verify:{passed:false,checks:'herdr-workbench-web'},tools:healthyTools,units:allUnits},
  {verify:{passed:true,checks:[null]},tools:healthyTools,units:allUnits},
  {verify:'not-a-report',tools:healthyTools,units:allUnits},
 ];
 for(const input of malformed){
  const evaluation=evaluateState(input);
  assert.equal(evaluation.healthy,false);
  assert.equal(evaluation.decision,'alert-only');
  assert.equal(evaluation.indeterminate,true);
  assert.deepEqual(evaluation.signature,{unitMissing:false,serviceInactive:false,claudeMissing:false});
 }
});
test('runAutoRecover: malformed probes are alert-only and change nothing',()=>{
 const malformedProbes=[
  ()=>null,
  ()=>({verify:healthyVerify,tools:[],units:allUnits}),
  ()=>({verify:healthyVerify,tools:healthyTools.filter(t=>t.name!=='claude'),units:allUnits}),
  ()=>({verify:healthyVerify,tools:healthyTools,units:{'herdr-workbench-web':true}}),
  ()=>({verify:{passed:false,checks:'oops'},tools:healthyTools,units:allUnits}),
 ];
 for(const probe of malformedProbes){
  const {calls,deps}=fakeDeps([healthyProbe()]);
  const countingProbe=()=>{calls.probe++;return probe();};
  const result=runAutoRecover({...deps,probe:countingProbe});
  assert.equal(result.action,'alert-only');
  assert.equal(result.evaluation.indeterminate,true);
  assert.equal(calls.probe,1);
  assert.equal(calls.latestSnapshot,0);
  assert.deepEqual(calls.restore,[]);
  assert.equal(calls.install,0);
 }
});
test('latestSnapshotDir ignores directories that are not snapshot timestamps',()=>{
 const fsImpl={readdirSync:()=>[
  {name:'2026-01-01T00-00-00.000Z-aaaa',isDirectory:()=>true},
  {name:'2026-01-03T00-00-00.000Z-cccc',isDirectory:()=>true},
  {name:'zzz-misc',isDirectory:()=>true},
  {name:'backup-2026',isDirectory:()=>true},
  {name:'2026-01-04T00-00-00.000Z-dddd',isDirectory:()=>false},
 ]};
 assert.equal(latestSnapshotDir('/snap',fsImpl),'/snap/2026-01-03T00-00-00.000Z-cccc');
 const junkOnly={readdirSync:()=>[
  {name:'zzz-misc',isDirectory:()=>true},
  {name:'random',isDirectory:()=>true},
 ]};
 assert.equal(latestSnapshotDir('/snap',junkOnly),null);
});
