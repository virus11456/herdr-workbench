#!/usr/bin/env node
// Offline cache of the Claude Code install tarball (batch 10).
//
// auto-recover.mjs reinstalls a wiped Claude CLI from the npm registry.
// When a host replacement coincides with a network or registry outage
// that reinstall fails and recovery stalls at the install-claude stage,
// so this module keeps a local copy of the currently installed version's
// tarball under <appHome>/claude-cache/ as an offline fallback. `ensure`
// refreshes the cache: it is a no-op while a tarball for the installed
// version is younger than the freshness window, otherwise it downloads
// that exact version with `npm pack`, records its sha256 in an index
// file, and prunes the cache back to the newest few versions. Downloads
// land in a scratch directory and are renamed into place only once
// complete, so a failed download never leaves a partial tarball behind.
//
// The main package is only a wrapper: the actual binary ships in the
// platform package (@anthropic-ai/claude-code-<platform>-<arch>, an
// optional dependency), and measured installs proved that neither the
// registry nor the local npm cache can be relied on to supply it during
// a host replacement. Since batch 12 the cache therefore stores the
// platform tarball next to the main one — `ensure` packs both, the index
// records both sha256 values, and an entry only counts as usable (or
// fresh) when both files are present and both hashes verify. Entries
// written before batch 12 carry no platform record; they stay readable
// in the index but are unusable, and `ensure` re-packs them as a pair.
//
// The cache holds only the public install artifact of the CLI itself —
// no credential store is read, copied or hashed here.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {collectAgentStatus} from './agent-status.mjs';

export const CLAUDE_PACKAGE='@anthropic-ai/claude-code';
export const CACHE_INDEX='index.json';
export const TARBALL_NAME=/^claude-code-.+\.tgz$/;
const appHome=()=>process.env.HERDR_WORKBENCH_HOME||path.join(os.homedir(),'.config/herdr-workbench');
export const cacheDir=()=>path.join(appHome(),'claude-cache');
const sha256=data=>createHash('sha256').update(data).digest('hex');
const tarballName=version=>`claude-code-${version}.tgz`;
// The platform package carrying the real binary for this host, e.g.
// @anthropic-ai/claude-code-linux-x64. process.platform / process.arch
// values (linux, darwin, win32 / x64, arm64) pass straight through.
export const platformPackageName=()=>`${CLAUDE_PACKAGE}-${process.platform}-${process.arch}`;
export const platformTarballName=version=>`claude-code-${process.platform}-${process.arch}-${version}.tgz`;
// Index entries may only name a file directly inside the cache
// directory. TARBALL_NAME alone cannot fence a hand-edited entry —
// its `.+` spans path separators, so "claude-code-x/../../victim.tgz"
// would steer findCachedTarball at a file outside the cache and let
// pruning delete it. An entry whose file is not its own basename
// (or is a dot segment) is therefore not an entry at all.
const isBareFileName=file=>typeof file==='string'&&file!==''&&file!=='.'&&file!=='..'&&file===path.basename(file);

// The semver out of a `claude --version` line ("2.1.347 (Claude Code)").
// agent-status keeps the whole line as the version; npm needs the bare
// semver to address one exact release.
export function parseClaudeVersion(text){
 const match=/(\d+)\.(\d+)\.(\d+)/.exec(String(text??''));
 return match?`${match[1]}.${match[2]}.${match[3]}`:null;
}
export function compareVersions(a,b){
 const pa=String(a).split('.').map(Number),pb=String(b).split('.').map(Number);
 for(let i=0;i<3;i++){if(pa[i]!==pb[i])return (pa[i]||0)-(pb[i]||0);}
 return 0;
}
// The recorded cache entries ({version, file, sha256, cachedAt} plus,
// since batch 12, platformFile / platformSha256), oldest first. A missing
// or unreadable index reads as an empty cache; entries that do not carry
// the full record are invisible, as are entries whose file is not a bare
// file name inside the cache directory (isBareFileName). The same fence
// applies to platformFile when one is recorded: a platform file that is
// not a bare name fences the whole entry out. An entry with NO platform
// record (written before batch 12) stays in the result — it is unusable
// (see isCompleteEntry) but still listed, so ensure can see it and
// re-pack it as a pair. Every consumer (find, freshness, pruning) reads
// through here, so a fenced-out entry is skipped, treated as no cache,
// and never deleted.
export function readCacheIndex(dir,fsImpl=fs){
 let parsed;
 try{parsed=JSON.parse(fsImpl.readFileSync(path.join(dir,CACHE_INDEX),'utf8'));}catch{return [];}
 if(!parsed||!Array.isArray(parsed.entries))return [];
 return parsed.entries.filter(e=>e&&typeof e.version==='string'&&isBareFileName(e.file)&&typeof e.sha256==='string'&&Number.isFinite(Date.parse(e.cachedAt))&&(e.platformFile===undefined||isBareFileName(e.platformFile)));
}
// A complete entry records both tarballs of the pair with both hashes.
// Anything less (a pre-batch-12 entry, a half-written record) cannot be
// installed from, so find skips it and ensure does not call it fresh.
const isCompleteEntry=e=>isBareFileName(e.platformFile)&&typeof e.platformSha256==='string'&&TARBALL_NAME.test(e.platformFile);
function writeCacheIndex(dir,entries,fsImpl){
 fsImpl.writeFileSync(path.join(dir,CACHE_INDEX),JSON.stringify({entries},null,2)+'\n',{mode:0o600});
}
// The newest complete cached pair whose two files still hash to the
// sha256 values their index entry records, or null when there is none.
// Entries are tried newest version first, so a corrupted or incomplete
// newest entry falls back to an older intact pair; a pair that fails
// verification is never returned.
export function findCachedTarball(dir,fsImpl=fs){
 const entries=readCacheIndex(dir,fsImpl).slice().sort((a,b)=>compareVersions(b.version,a.version)||(Date.parse(b.cachedAt)-Date.parse(a.cachedAt)));
 for(const entry of entries){
  if(!TARBALL_NAME.test(entry.file))continue;
  if(!isCompleteEntry(entry))continue;
  const file=path.join(dir,entry.file);
  const platformPath=path.join(dir,entry.platformFile);
  let content,platformContent;
  try{content=fsImpl.readFileSync(file);platformContent=fsImpl.readFileSync(platformPath);}catch{continue;}
  if(sha256(content)===entry.sha256&&sha256(platformContent)===entry.platformSha256)return {path:file,platformPath,version:entry.version,sha256:entry.sha256};
 }
 return null;
}

// Ensure orchestration with injectable side effects (deps.readVersion
// reports the installed version, deps.pack downloads one package spec's
// tarball into a scratch directory, deps.now is the clock), so every
// branch is unit-testable without the network, npm or the real cache.
// A fresh complete pair for the installed version is a pure no-op:
// nothing is downloaded and nothing is pruned. Both packs must succeed
// before anything is renamed into place or written to the index, so a
// failed pack never leaves a half-recorded entry behind. Pruning only
// ever removes files the dropped index entries name and that match the
// tarball name pattern (the main and the platform file alike) — foreign
// files in the cache directory are never touched.
export function ensureClaudeCache({dir,now,maxAgeDays=7,keep=2,readVersion,pack,fsImpl=fs}){
 const version=readVersion();
 if(!version)throw Error('claude is not installed or its version could not be read; nothing to cache.');
 const maxAgeMs=maxAgeDays*86400000;
 const entries=readCacheIndex(dir,fsImpl);
 const existing=entries.find(e=>e.version===version);
 if(existing&&TARBALL_NAME.test(existing.file)&&isCompleteEntry(existing)&&fsImpl.existsSync(path.join(dir,existing.file))&&fsImpl.existsSync(path.join(dir,existing.platformFile))&&(now-Date.parse(existing.cachedAt))<maxAgeMs){
  return {cached:false,reason:'fresh',version};
 }
 fsImpl.mkdirSync(dir,{recursive:true,mode:0o700});
 const scratch=fsImpl.mkdtempSync(path.join(dir,'.pack-'));
 try{
  const mainSpec=`${CLAUDE_PACKAGE}@${version}`;
  const packed=pack(mainSpec,scratch);
  if(!packed?.ok||!packed.file)throw Error(`npm pack ${mainSpec} failed (status ${packed?.status??'unknown'}).`);
  const platformSpec=`${platformPackageName()}@${version}`;
  const packedPlatform=pack(platformSpec,scratch);
  if(!packedPlatform?.ok||!packedPlatform.file)throw Error(`npm pack ${platformSpec} failed (status ${packedPlatform?.status??'unknown'}).`);
  const digest=sha256(fsImpl.readFileSync(packed.file));
  const platformDigest=sha256(fsImpl.readFileSync(packedPlatform.file));
  const file=tarballName(version);
  const platformFile=platformTarballName(version);
  fsImpl.renameSync(packed.file,path.join(dir,file));
  fsImpl.renameSync(packedPlatform.file,path.join(dir,platformFile));
  const entry={version,file,sha256:digest,platformFile,platformSha256:platformDigest,cachedAt:new Date(now).toISOString()};
  const merged=[...entries.filter(e=>e.version!==version),entry]
   .sort((a,b)=>(Date.parse(b.cachedAt)-Date.parse(a.cachedAt))||compareVersions(b.version,a.version));
  const kept=merged.slice(0,Math.max(1,keep));
  for(const dropped of merged.slice(kept.length)){
   if(TARBALL_NAME.test(dropped.file))fsImpl.rmSync(path.join(dir,dropped.file),{force:true});
   if(typeof dropped.platformFile==='string'&&TARBALL_NAME.test(dropped.platformFile))fsImpl.rmSync(path.join(dir,dropped.platformFile),{force:true});
  }
  writeCacheIndex(dir,kept,fsImpl);
  return {cached:true,version,file,sha256:digest,platformFile,platformSha256:platformDigest};
 }finally{
  fsImpl.rmSync(scratch,{recursive:true,force:true});
 }
}
function defaultReadVersion(){
 const entry=collectAgentStatus().find(t=>t.name==='claude');
 return entry?.installed?parseClaudeVersion(entry.version):null;
}
const defaultPack=(spec,dir)=>{
 const result=spawnSync('npm',['pack',spec],{cwd:dir,encoding:'utf8',timeout:300000,stdio:['ignore','pipe','pipe']});
 if(result.status!==0)return {ok:false,status:result.status};
 const name=(result.stdout||'').trim().split('\n').pop()?.trim();
 const file=name?path.join(dir,name):null;
 return file&&fs.existsSync(file)?{ok:true,file}:{ok:false,status:result.status};
};
function main(){
 const args=process.argv.slice(2);
 const command=args[0];
 if(command==='ensure'&&args.length===1){
  try{
   const result=ensureClaudeCache({dir:cacheDir(),now:Date.now(),readVersion:defaultReadVersion,pack:defaultPack});
   console.log(JSON.stringify(result,null,2));
  }catch(error){
   console.log(JSON.stringify({error:error.message},null,2));
   process.exitCode=1;
  }
  return;
 }
 console.log('用法：\n  node claude-cache.mjs ensure');
 if(command&&command!=='--help')process.exitCode=1;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){try{main();}catch(error){console.error(error.message);process.exitCode=1;}}
