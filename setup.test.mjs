import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {deploymentPlan} from './setup.mjs';
const sourceDir=path.dirname(fileURLToPath(import.meta.url));
// Every local module a deployed file imports must itself be deployed.
// Tests run inside the repo, where a module missing from the deployment
// plan still resolves, so only comparing the plan's target set against
// the transitive relative-import closure catches a forgotten list entry.
test('deployment plan ships every local module imported by the files it deploys',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'workbench-plan-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const home=path.join(root,'app-home'),bin=path.join(root,'bin'),project=path.join(root,'project');fs.mkdirSync(project);
 const input={home,bin,core:path.join(root,'core'),antigravityHooks:path.join(root,'google/hooks.json'),minimaxHooks:path.join(root,'minimax/hooks.json'),launchAgents:path.join(root,'agents'),origin:'https://unit.tail.test',login:'owner@example.test',projectRoot:project};
 const tools=Object.fromEntries(['node','hc','claude','codex','mcode'].map(n=>[n,path.join(bin,n)]));
 const plan=deploymentPlan(input,tools);
 const targets=new Set(plan.files.map(f=>path.normalize(f.target)));
 const contents=new Map(plan.files.map(f=>[path.normalize(f.target),String(f.content)]));
 const specifiers=/\b(?:from|import)\s*\(?\s*['"](\.\.?\/[^'"]+)['"]/g;
 const missing=[],visited=new Set(),queue=[...targets].filter(target=>target.endsWith('.mjs'));
 while(queue.length){
  const file=queue.shift();if(visited.has(file))continue;visited.add(file);
  let text=contents.get(file);
  if(text===undefined){ // Not in the plan: fall back to the repo source so the walk can report every gap at once.
   const repoFile=path.join(sourceDir,path.relative(home,file));
   try{text=fs.readFileSync(repoFile,'utf8');}catch{continue;}
  }
  for(const match of text.matchAll(specifiers)){
   const resolved=path.resolve(path.dirname(file),match[1]);
   if(!targets.has(resolved)&&!missing.includes(resolved))missing.push(resolved);
   if(resolved.endsWith('.mjs')&&!visited.has(resolved))queue.push(resolved);
  }
 }
 assert.deepEqual(missing.map(file=>path.relative(home,file)),[],'modules imported by deployed files but missing from the deployment plan');
});
test('every AI tool that can be is told to ask before something is sent, next to what the owner set up',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'workbench-guard-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const home=path.join(root,"app's home"),bin=path.join(root,'bin'),project=path.join(root,'project'),google=path.join(root,'google.json'),minimax=path.join(root,'minimax.json');fs.mkdirSync(project);
 fs.writeFileSync(google,JSON.stringify({mine:{PreToolUse:[{matcher:'x',hooks:[]}]}}));fs.writeFileSync(minimax,JSON.stringify({enabled:true,hooks:{PreToolUse:[{matcher:'bash',hooks:[{type:'command',name:'Mine',command:'true'}]},{matcher:'*',hooks:[{type:'command',name:'Herdr guard',command:'old'}]}]}}));
 const plan=deploymentPlan({home,bin,core:path.join(root,'core'),antigravityHooks:google,minimaxHooks:minimax,launchAgents:path.join(root,'agents'),origin:'https://unit.tail.test',login:'owner@example.test',projectRoot:project},Object.fromEntries(['node','hc','claude','codex','mcode'].map(n=>[n,path.join(bin,n)])));
 const file=target=>JSON.parse(plan.files.find(f=>f.target===target).content),claude=file(path.join(home,'team-claude-settings.json'));
 assert.equal(claude.hooks.PreToolUse.length,1);assert.equal(claude.hooks.PreToolUse[0].hooks[0].onFailure,'block');assert.match(claude.hooks.PreToolUse[0].hooks[0].command,/guard\.mjs' 'claude'$/);assert(claude.hooks.Stop.length);
 assert.deepEqual(file(google).mine,{PreToolUse:[{matcher:'x',hooks:[]}]});assert.match(file(google)['herdr-workbench-guard'].PreToolUse[0].hooks[0].command,/antigravity'$/);
 assert.deepEqual(file(minimax).hooks.PreToolUse.map(group=>group.hooks[0].name),['Mine','Herdr guard']);
});
