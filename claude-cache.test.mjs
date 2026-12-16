import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {createHash} from 'node:crypto';
import {parseClaudeVersion,compareVersions,readCacheIndex,findCachedTarball,ensureClaudeCache} from './claude-cache.mjs';

// Isolated fixtures only: pack and the version probe are injected fakes,
// every cache lives in a mkdtemp directory — no network, no npm, no real
// cache directory, no global install.
const sha256=data=>createHash('sha256').update(data).digest('hex');
const NOW=Date.UTC(2026,11,16,12,0,0,0);
const DAY=86400000;
const fixtureDir=t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'herdr-claude-cache-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 return path.join(root,'claude-cache');
};
// Seed one cache entry: the tarball file plus its index record. shaOverride
// plants a metadata hash that does not match the file bytes.
const seedEntry=(dir,{version,ageMs=0,content,shaOverride})=>{
 fs.mkdirSync(dir,{recursive:true});
 const file=`claude-code-${version}.tgz`;
 const bytes=content??`tarball-bytes-${version}`;
 fs.writeFileSync(path.join(dir,file),bytes);
 return {version,file,sha256:shaOverride??sha256(bytes),cachedAt:new Date(NOW-ageMs).toISOString()};
};
const writeIndex=(dir,entries)=>fs.writeFileSync(path.join(dir,'index.json'),JSON.stringify({entries},null,2)+'\n');
const fakePack=calls=>version=>{
 calls.push(version);
 return dir=>{
  const file=path.join(dir,`anthropic-ai-claude-code-${version}.tgz`);
  fs.writeFileSync(file,`tarball-bytes-${version}`);
  return {ok:true,file};
 };
};
// ensure with the standard fakes; pack is wrapped so tests can count calls
// per invocation shape (version) => (dir) => result.
const runEnsure=(dir,{version='2.1.347',now=NOW,packImpl}={})=>{
 const calls=[];
 const pack=packImpl??fakePack(calls);
 const result=ensureClaudeCache({dir,now,readVersion:()=>version,pack:(v,d)=>pack(v)(d)});
 return {result,calls};
};

test('parseClaudeVersion extracts the semver from claude --version output',()=>{
 assert.equal(parseClaudeVersion('2.1.347 (Claude Code)'),'2.1.347');
 assert.equal(parseClaudeVersion('2.0.1'), '2.0.1');
 assert.equal(parseClaudeVersion('no version here'),null);
 assert.equal(parseClaudeVersion(null),null);
 assert.equal(parseClaudeVersion(undefined),null);
});
test('compareVersions orders semver numerically',()=>{
 assert.ok(compareVersions('2.1.347','2.1.99')>0);
 assert.ok(compareVersions('2.1.99','2.1.347')<0);
 assert.equal(compareVersions('2.1.347','2.1.347'),0);
 assert.ok(compareVersions('3.0.0','2.9.9')>0);
});
test('ensure is a no-op while the installed version has a fresh cached tarball',t=>{
 const dir=fixtureDir(t);
 writeIndex(dir,[seedEntry(dir,{version:'2.1.347',ageMs:1*DAY})]);
 const {result,calls}=runEnsure(dir);
 assert.deepEqual(result,{cached:false,reason:'fresh',version:'2.1.347'});
 assert.deepEqual(calls,[]);
 assert.deepEqual(fs.readdirSync(dir).sort(),['claude-code-2.1.347.tgz','index.json']);
});
test('ensure downloads and records the sha256 when the cache is empty',t=>{
 const dir=fixtureDir(t);
 const {result,calls}=runEnsure(dir);
 assert.equal(result.cached,true);
 assert.equal(result.version,'2.1.347');
 assert.equal(result.file,'claude-code-2.1.347.tgz');
 assert.deepEqual(calls,['2.1.347']);
 const tarball=path.join(dir,'claude-code-2.1.347.tgz');
 assert.equal(fs.readFileSync(tarball,'utf8'),'tarball-bytes-2.1.347');
 assert.equal(result.sha256,sha256('tarball-bytes-2.1.347'));
 const entries=readCacheIndex(dir);
 assert.equal(entries.length,1);
 assert.deepEqual(entries[0],{version:'2.1.347',file:'claude-code-2.1.347.tgz',sha256:result.sha256,cachedAt:new Date(NOW).toISOString()});
 // No scratch directory is left behind.
 assert.deepEqual(fs.readdirSync(dir).sort(),['claude-code-2.1.347.tgz','index.json']);
});
test('ensure refreshes a tarball older than the freshness window',t=>{
 const dir=fixtureDir(t);
 writeIndex(dir,[seedEntry(dir,{version:'2.1.347',ageMs:8*DAY,content:'old-bytes'})]);
 const {result,calls}=runEnsure(dir);
 assert.equal(result.cached,true);
 assert.deepEqual(calls,['2.1.347']);
 assert.equal(fs.readFileSync(path.join(dir,'claude-code-2.1.347.tgz'),'utf8'),'tarball-bytes-2.1.347');
 const entries=readCacheIndex(dir);
 assert.equal(entries.length,1);
 assert.equal(entries[0].cachedAt,new Date(NOW).toISOString());
 assert.equal(entries[0].sha256,sha256('tarball-bytes-2.1.347'));
});
test('ensure treats a tarball exactly at the freshness boundary as stale',t=>{
 const dir=fixtureDir(t);
 writeIndex(dir,[seedEntry(dir,{version:'2.1.347',ageMs:7*DAY})]);
 const {result}=runEnsure(dir);
 assert.equal(result.cached,true);
});
test('ensure re-downloads when the index entry exists but the tarball file is gone',t=>{
 const dir=fixtureDir(t);
 const entry=seedEntry(dir,{version:'2.1.347',ageMs:1*DAY});
 writeIndex(dir,[entry]);
 fs.rmSync(path.join(dir,entry.file));
 const {result,calls}=runEnsure(dir);
 assert.equal(result.cached,true);
 assert.deepEqual(calls,['2.1.347']);
 assert.ok(fs.existsSync(path.join(dir,'claude-code-2.1.347.tgz')));
});
test('ensure prunes to the newest two versions and never touches foreign files',t=>{
 const dir=fixtureDir(t);
 const v1=seedEntry(dir,{version:'2.1.300',ageMs:20*DAY});
 const v2=seedEntry(dir,{version:'2.1.320',ageMs:10*DAY});
 writeIndex(dir,[v1,v2]);
 fs.writeFileSync(path.join(dir,'notes.txt'),'keep me');
 fs.writeFileSync(path.join(dir,'other-package-1.0.0.tgz'),'not a claude tarball');
 fs.mkdirSync(path.join(dir,'misc-dir'));
 const {result}=runEnsure(dir,{version:'2.1.347'});
 assert.equal(result.cached,true);
 const entries=readCacheIndex(dir);
 assert.deepEqual(entries.map(e=>e.version),['2.1.347','2.1.320']);
 assert.ok(!fs.existsSync(path.join(dir,'claude-code-2.1.300.tgz')));
 assert.ok(fs.existsSync(path.join(dir,'claude-code-2.1.320.tgz')));
 assert.ok(fs.existsSync(path.join(dir,'claude-code-2.1.347.tgz')));
 assert.equal(fs.readFileSync(path.join(dir,'notes.txt'),'utf8'),'keep me');
 assert.equal(fs.readFileSync(path.join(dir,'other-package-1.0.0.tgz'),'utf8'),'not a claude tarball');
 assert.ok(fs.statSync(path.join(dir,'misc-dir')).isDirectory());
});
test('ensure leaves no partial tarball or scratch behind when the download fails',t=>{
 const dir=fixtureDir(t);
 const failingPack=()=>(scratch)=>{
  // A partial artifact lands in the scratch dir, then the download dies.
  fs.writeFileSync(path.join(scratch,'anthropic-ai-claude-code-2.1.347.tgz'),'partial-');
  return {ok:false,status:1};
 };
 assert.throws(()=>runEnsure(dir,{packImpl:failingPack}),/npm pack @anthropic-ai\/claude-code@2\.1\.347 failed/);
 assert.deepEqual(fs.readdirSync(dir),[]);
 assert.deepEqual(readCacheIndex(dir),[]);
});
test('ensure fails without downloading when the installed version cannot be read',t=>{
 const dir=fixtureDir(t);
 const calls=[];
 assert.throws(
  ()=>ensureClaudeCache({dir,now:NOW,readVersion:()=>null,pack:fakePack(calls)}),
  /not installed or its version could not be read/,
 );
 assert.deepEqual(calls,[]);
});
test('findCachedTarball returns the newest tarball whose sha256 matches its metadata',t=>{
 const dir=fixtureDir(t);
 const older=seedEntry(dir,{version:'2.1.320',ageMs:10*DAY});
 const newer=seedEntry(dir,{version:'2.1.347',ageMs:1*DAY});
 writeIndex(dir,[older,newer]);
 const found=findCachedTarball(dir);
 assert.equal(found.version,'2.1.347');
 assert.equal(found.path,path.join(dir,'claude-code-2.1.347.tgz'));
 assert.equal(found.sha256,sha256('tarball-bytes-2.1.347'));
});
test('findCachedTarball never returns a tarball whose sha256 mismatches',t=>{
 const dir=fixtureDir(t);
 writeIndex(dir,[seedEntry(dir,{version:'2.1.347',ageMs:1*DAY,shaOverride:'0'.repeat(64)})]);
 assert.equal(findCachedTarball(dir),null);
});
test('findCachedTarball falls back to an older intact tarball when the newest is corrupt',t=>{
 const dir=fixtureDir(t);
 const older=seedEntry(dir,{version:'2.1.320',ageMs:10*DAY});
 const newer=seedEntry(dir,{version:'2.1.347',ageMs:1*DAY,shaOverride:'f'.repeat(64)});
 writeIndex(dir,[older,newer]);
 const found=findCachedTarball(dir);
 assert.equal(found.version,'2.1.320');
});
test('findCachedTarball tolerates a missing cache directory and a missing file',t=>{
 const dir=fixtureDir(t);
 assert.equal(findCachedTarball(dir),null);
 const entry=seedEntry(dir,{version:'2.1.347',ageMs:1*DAY});
 writeIndex(dir,[entry]);
 fs.rmSync(path.join(dir,entry.file));
 assert.equal(findCachedTarball(dir),null);
});
// Path fencing: a hand-edited index entry whose file is not a bare file
// name inside the cache directory is invisible to every consumer, even
// when its sha256 matches a real file outside the cache. The traversal
// string below resolves from the cache dir to <fixture root>/victim.tgz.
const TRAVERSAL_FILE='claude-code-x/../../victim.tgz';
const plantVictim=(t,dir,bytes='victim-bytes')=>{
 const victim=path.join(path.dirname(dir),'victim.tgz');
 fs.mkdirSync(path.dirname(victim),{recursive:true});
 fs.writeFileSync(victim,bytes);
 return victim;
};
const traversalEntry=({version,ageMs=0,sha})=>({version,file:TRAVERSAL_FILE,sha256:sha,cachedAt:new Date(NOW-ageMs).toISOString()});
test('readCacheIndex drops entries whose file is not a bare file name',t=>{
 const dir=fixtureDir(t);
 fs.mkdirSync(dir,{recursive:true});
 const legit={version:'2.1.347',file:'claude-code-2.1.347.tgz',sha256:'a'.repeat(64),cachedAt:new Date(NOW).toISOString()};
 const bad=stamp=>({version:'2.1.347',file:stamp,sha256:'a'.repeat(64),cachedAt:new Date(NOW).toISOString()});
 writeIndex(dir,[legit,bad(TRAVERSAL_FILE),bad('../victim.tgz'),bad('nested/claude-code-2.1.347.tgz'),bad('/tmp/victim.tgz'),bad('..'),bad('.'),bad('')]);
 assert.deepEqual(readCacheIndex(dir),[legit]);
});
test('findCachedTarball never returns a tarball outside the cache directory',t=>{
 const dir=fixtureDir(t);
 const victim=plantVictim(t,dir);
 fs.mkdirSync(dir,{recursive:true});
 // The sha256 matches the victim's bytes, so only the fence stops this.
 writeIndex(dir,[traversalEntry({version:'9.9.9',sha:sha256('victim-bytes')})]);
 assert.equal(findCachedTarball(dir),null);
 assert.equal(fs.readFileSync(victim,'utf8'),'victim-bytes');
});
test('findCachedTarball falls back past a traversal entry to an intact cached tarball',t=>{
 const dir=fixtureDir(t);
 plantVictim(t,dir);
 const legit=seedEntry(dir,{version:'2.1.320',ageMs:10*DAY});
 writeIndex(dir,[legit,traversalEntry({version:'9.9.9',ageMs:1*DAY,sha:sha256('victim-bytes')})]);
 const found=findCachedTarball(dir);
 assert.equal(found.version,'2.1.320');
 assert.equal(found.path,path.join(dir,'claude-code-2.1.320.tgz'));
});
test('ensure ignores a traversal entry for the installed version and downloads instead',t=>{
 const dir=fixtureDir(t);
 const victim=plantVictim(t,dir);
 fs.mkdirSync(dir,{recursive:true});
 // Fresh and sha-matching, but fenced out: ensure must treat the
 // installed version as uncached rather than report it fresh.
 writeIndex(dir,[traversalEntry({version:'2.1.347',ageMs:1*DAY,sha:sha256('victim-bytes')})]);
 const {result,calls}=runEnsure(dir);
 assert.equal(result.cached,true);
 assert.deepEqual(calls,['2.1.347']);
 assert.equal(fs.readFileSync(victim,'utf8'),'victim-bytes');
 const entries=readCacheIndex(dir);
 assert.equal(entries.length,1);
 assert.equal(entries[0].file,'claude-code-2.1.347.tgz');
});
test('ensure pruning never deletes a file outside the cache directory',t=>{
 const dir=fixtureDir(t);
 const victim=plantVictim(t,dir);
 const v310=seedEntry(dir,{version:'2.1.310',ageMs:15*DAY});
 const v320=seedEntry(dir,{version:'2.1.320',ageMs:10*DAY});
 // The traversal entry is the oldest, so an unfenced prune (keep=2 of
 // four) would drop it and delete the victim it points at.
 writeIndex(dir,[traversalEntry({version:'2.1.290',ageMs:30*DAY,sha:sha256('victim-bytes')}),v310,v320]);
 const {result}=runEnsure(dir,{version:'2.1.347'});
 assert.equal(result.cached,true);
 assert.equal(fs.readFileSync(victim,'utf8'),'victim-bytes');
 // The legitimately dropped oldest entry is still pruned as before.
 assert.ok(!fs.existsSync(path.join(dir,'claude-code-2.1.310.tgz')));
 assert.ok(fs.existsSync(path.join(dir,'claude-code-2.1.320.tgz')));
 // The traversal entry is filtered out of the rewritten index entirely.
 assert.deepEqual(readCacheIndex(dir).map(e=>e.version),['2.1.347','2.1.320']);
 assert.ok(!fs.readFileSync(path.join(dir,'index.json'),'utf8').includes('victim'));
});
