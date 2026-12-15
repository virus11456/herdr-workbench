import test from 'node:test';import assert from 'node:assert/strict';
import {SNAPSHOT_FORMAT,SERVICES,buildManifest,planRestore} from './host-snapshot.mjs';

const fixtureManifest=()=>buildManifest({
 createdAt:'2026-12-15T00:00:00.000Z',hostname:'fixture-host',platform:'linux',appHome:'/home/unit/.config/herdr-workbench',
 units:[
  {service:'herdr-workbench-web',target:'/etc/systemd/system/herdr-workbench-web.service',snapshotPath:'systemd/herdr-workbench-web.service',present:true,sha256:'aaa',dropIns:[{name:'home.conf',target:'/etc/systemd/system/herdr-workbench-web.service.d/home.conf',snapshotPath:'systemd/herdr-workbench-web.service.d/home.conf',sha256:'ddd'}]},
  {service:'herdr-workbench-queue',target:'/etc/systemd/system/herdr-workbench-queue.service',snapshotPath:'systemd/herdr-workbench-queue.service',present:true,sha256:'bbb',dropIns:[]},
 ],
 logrotate:{target:'/etc/logrotate.d/herdr-workbench',snapshotPath:'logrotate/herdr-workbench',present:true,sha256:'ccc'},
 serviceConfig:[
  {key:'service.json',target:'/home/unit/.config/herdr-workbench/service.json',snapshotPath:'config/service.json',present:true,sha256:'eee'},
  {key:'web/config.json',target:'/home/unit/.config/herdr-workbench/web/config.json',snapshotPath:'config/web-config.json',present:true,sha256:'fff'},
 ],
 clis:[{name:'claude',installed:true,version:'2.1.346 (Claude Code)',loggedIn:true,account:'user@example.com',plan:'max'}],
 installGuidance:{claude:{command:'npm install -g @anthropic-ai/claude-code',source:'https://code.claude.com/docs/en/setup'}},
 deploymentFiles:[{path:'background.mjs',size:4578},{path:'web/server.mjs',size:47145}],
 credentialsPresent:[{cli:'claude',path:'/home/unit/.claude/.credentials.json',present:true}],
});

// Key names that must never appear anywhere in a manifest, however deeply
// nested: they are the shapes credential material would travel under. The
// match is exact (case-insensitive) so the legitimate `credentialsPresent`
// section — whose entries are separately pinned to {cli, path, present} —
// is not a hit.
const DENIED_MANIFEST_KEYS=new Set(['content','token','data','secret','password','credential','credentials','passwd','apikey','api_key','api-key','access_token','refresh_token','auth_token','client_secret','secret_key','session_token','private_key','privatekey']);
// Substrings that mark a string value as credential material wherever it
// sits (a version field, an account field, a note — position is irrelevant).
const SECRET_VALUE_MARKERS=['sk-ant-','sk-proj-','refresh_token','access_token','PRIVATE KEY'];
const assertManifestCarriesNoSecrets=manifest=>{
 const walk=(value,path='')=>{
  if(typeof value==='string'){
   for(const marker of SECRET_VALUE_MARKERS)assert.ok(!value.includes(marker),'secret-like value at '+(path||'/'));
   return;
  }
  if(value&&typeof value==='object')for(const [key,child] of Object.entries(value)){
   assert.ok(!DENIED_MANIFEST_KEYS.has(key.toLowerCase()),'denied key at '+path+'/'+key);
   walk(child,path+'/'+key);
  }
 };
 walk(manifest);
};

test('buildManifest assembles the snapshot sections with hashes only',()=>{
 const manifest=fixtureManifest();
 assert.equal(manifest.format,SNAPSHOT_FORMAT);
 assert.equal(manifest.systemd.units.length,2);
 assert.equal(manifest.systemd.units[0].dropIns[0].name,'home.conf');
 assert.equal(manifest.logrotate.sha256,'ccc');
 assert.deepEqual(manifest.deploymentFiles.map(f=>f.path),['background.mjs','web/server.mjs']);
 assert.equal(manifest.clis[0].loggedIn,true);
 assert.match(manifest.limits,/existence only/);
});
test('buildManifest never carries file contents or credential material',()=>{
 const manifest=fixtureManifest();
 // Credential records are exactly {cli, path, present} — nothing else can leak.
 assert.deepEqual(Object.keys(manifest.credentialsPresent[0]).sort(),['cli','path','present']);
 assertManifestCarriesNoSecrets(manifest);
});
test('manifest leak check rejects injected keys that could carry secrets',()=>{
 const manifest=fixtureManifest();
 // An unknown top-level key (the batch-4 review mutation) must fail.
 assert.throws(()=>assertManifestCarriesNoSecrets({...manifest,data:'planted-secret'}),/denied key/);
 // So must a carrier key smuggled into a nested record.
 const nested=structuredClone(manifest);
 nested.credentialsPresent[0].access_token='planted';
 assert.throws(()=>assertManifestCarriesNoSecrets(nested),/denied key/);
});
test('manifest leak check rejects secret-shaped string values anywhere',()=>{
 const byMarker=structuredClone(fixtureManifest());
 byMarker.clis[0].version='sk-ant-api03-planted';
 assert.throws(()=>assertManifestCarriesNoSecrets(byMarker),/secret-like value/);
 const byWord=structuredClone(fixtureManifest());
 byWord.limits='this note mentions a refresh_token value';
 assert.throws(()=>assertManifestCarriesNoSecrets(byWord),/secret-like value/);
});
test('planRestore writes changed and missing files, skips identical ones',()=>{
 const manifest=fixtureManifest();
 const current={
  '/etc/systemd/system/herdr-workbench-web.service':'aaa',           // identical
  '/etc/systemd/system/herdr-workbench-web.service.d/home.conf':null, // missing
  '/etc/systemd/system/herdr-workbench-queue.service':'stale',        // differs
  '/etc/logrotate.d/herdr-workbench':'ccc',                           // identical
  '/home/unit/.config/herdr-workbench/service.json':'eee',            // identical
  '/home/unit/.config/herdr-workbench/web/config.json':'fff',         // identical
 };
 const steps=planRestore(manifest,current);
 const writes=Object.fromEntries(steps.filter(s=>s.target).map(s=>[s.target,s]));
 assert.equal(writes['/etc/systemd/system/herdr-workbench-web.service'].changed,false);
 assert.equal(writes['/etc/systemd/system/herdr-workbench-web.service.d/home.conf'].changed,true);
 assert.equal(writes['/etc/systemd/system/herdr-workbench-queue.service'].changed,true);
 assert.equal(writes['/etc/logrotate.d/herdr-workbench'].changed,false);
 assert.equal(writes['/home/unit/.config/herdr-workbench/service.json'].action,'skip');
});
test('planRestore is idempotent: a fully matching host produces no changes',()=>{
 const manifest=fixtureManifest();
 const current={
  '/etc/systemd/system/herdr-workbench-web.service':'aaa',
  '/etc/systemd/system/herdr-workbench-web.service.d/home.conf':'ddd',
  '/etc/systemd/system/herdr-workbench-queue.service':'bbb',
  '/etc/logrotate.d/herdr-workbench':'ccc',
  '/home/unit/.config/herdr-workbench/service.json':'eee',
  '/home/unit/.config/herdr-workbench/web/config.json':'fff',
 };
 const steps=planRestore(manifest,current);
 assert.equal(steps.filter(s=>s.changed).length,0);
});
test('planRestore restores missing service config but keeps a differing one',()=>{
 const manifest=fixtureManifest();
 const base={
  '/etc/systemd/system/herdr-workbench-web.service':'aaa',
  '/etc/systemd/system/herdr-workbench-web.service.d/home.conf':'ddd',
  '/etc/systemd/system/herdr-workbench-queue.service':'bbb',
  '/etc/logrotate.d/herdr-workbench':'ccc',
 };
 const missing=planRestore(manifest,{...base,'/home/unit/.config/herdr-workbench/service.json':null,'/home/unit/.config/herdr-workbench/web/config.json':'fff'});
 const missingStep=missing.find(s=>s.target.endsWith('service.json'));
 assert.equal(missingStep.action,'write-file');
 assert.equal(missingStep.onlyIfMissing,true);
 const differing=planRestore(manifest,{...base,'/home/unit/.config/herdr-workbench/service.json':'other','/home/unit/.config/herdr-workbench/web/config.json':'fff'});
 const keptStep=differing.find(s=>s.target.endsWith('service.json'));
 assert.equal(keptStep.action,'keep-current');
 assert.equal(keptStep.changed,false);
});
test('planRestore orders writes before reload, redeploy, restart and verify',()=>{
 const steps=planRestore(fixtureManifest(),{});
 const kinds=steps.map(s=>s.action);
 const lastWrite=Math.max(...kinds.map((k,i)=>k==='write-file'?i:-1));
 assert(lastWrite<kinds.indexOf('daemon-reload'));
 assert(kinds.indexOf('daemon-reload')<kinds.indexOf('redeploy'));
 assert(kinds.indexOf('redeploy')<kinds.indexOf('restart-services'));
 assert(kinds.indexOf('restart-services')<kinds.indexOf('verify'));
 assert.deepEqual(steps.find(s=>s.action==='restart-services').services,SERVICES);
});
