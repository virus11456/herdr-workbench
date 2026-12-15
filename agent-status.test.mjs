import test from 'node:test';import assert from 'node:assert/strict';
import {CLI_SPECS,INSTALL_GUIDANCE,parseVersionOutput,extractJsonObject,parseClaudeAuthStatus,parseCodexLoginStatus,buildCliEntry} from './agent-status.mjs';
const spec=name=>CLI_SPECS.find(s=>s.name===name);

test('parseVersionOutput keeps the first line and caps its length',()=>{
 assert.equal(parseVersionOutput('claude 2.1.346\nextra line\n'),'claude 2.1.346');
 assert.equal(parseVersionOutput('x'.repeat(200)).length,120);
 assert.equal(parseVersionOutput(''),null);
 assert.equal(parseVersionOutput(null),null);
});
test('parseClaudeAuthStatus surfaces only public identity fields when logged in',()=>{
 const parsed=parseClaudeAuthStatus(JSON.stringify({loggedIn:true,authMethod:'claude.ai',email:'user@example.com',subscriptionType:'max',orgName:'Example Org',loginExpiresAt:'2027-01-11T00:00:00.000Z'}));
 assert.deepEqual(parsed,{loggedIn:true,account:'user@example.com',plan:'max',authMethod:'claude.ai'});
});
test('parseClaudeAuthStatus reports logged out without identity fields',()=>{
 assert.deepEqual(parseClaudeAuthStatus(JSON.stringify({loggedIn:false})),{loggedIn:false});
});
test('parseClaudeAuthStatus tolerates non-JSON and missing loggedIn',()=>{
 assert.equal(parseClaudeAuthStatus('not json').loggedIn,null);
 assert.equal(parseClaudeAuthStatus(JSON.stringify({authMethod:'claude.ai'})).loggedIn,null);
});
test('parseClaudeAuthStatus reads the JSON object through surrounding stderr noise',()=>{
 const json=JSON.stringify({loggedIn:true,authMethod:'claude.ai',email:'user@example.com',subscriptionType:'max'});
 const expected={loggedIn:true,account:'user@example.com',plan:'max',authMethod:'claude.ai'};
 assert.deepEqual(parseClaudeAuthStatus(json+'\nWarning: a thing happened\nAnother noisy line'),expected);
 assert.deepEqual(parseClaudeAuthStatus('Warning: before the object\n'+json),expected);
 assert.deepEqual(parseClaudeAuthStatus('note {not json}\n'+json),expected);
});
test('parseClaudeAuthStatus is not confused by braces inside JSON string values',()=>{
 const parsed=parseClaudeAuthStatus(JSON.stringify({loggedIn:true,email:'a{b}@example.com',authMethod:'claude.ai'})+'\ntrailing } noise {');
 assert.equal(parsed.loggedIn,true);
 assert.equal(parsed.account,'a{b}@example.com');
});
test('extractJsonObject returns null when no balanced object parses',()=>{
 assert.equal(extractJsonObject('plain text, no braces'),null);
 assert.equal(extractJsonObject('{unclosed'),null);
 assert.deepEqual(extractJsonObject('pre {"a":1} post'),{a:1});
});
test('parseCodexLoginStatus stays fail-safe: a verdict off the first line is unknown',()=>{
 assert.equal(parseCodexLoginStatus('unrelated first line\nLogged in using ChatGPT').loggedIn,null);
});
test('parseCodexLoginStatus reads the ChatGPT line and the logged-out line',()=>{
 assert.deepEqual(parseCodexLoginStatus('Logged in using ChatGPT\n'),{loggedIn:true,authMethod:'ChatGPT'});
 assert.deepEqual(parseCodexLoginStatus('Not logged in\n'),{loggedIn:false});
 assert.equal(parseCodexLoginStatus('something else entirely').loggedIn,null);
});
test('buildCliEntry marks a missing CLI as not installed with unknown login',()=>{
 const entry=buildCliEntry(spec('claude'),{path:null,versionText:null,statusText:null,presence:null});
 assert.equal(entry.installed,false);
 assert.equal(entry.loggedIn,null);
 assert.equal('version' in entry,false);
});
test('buildCliEntry parses a live claude probe end to end',()=>{
 const entry=buildCliEntry(spec('claude'),{path:'/home/unit/.local/bin/claude',versionText:'2.1.346 (Claude Code)\n',statusText:JSON.stringify({loggedIn:true,email:'user@example.com',planTier:'pro',authMethod:'claude.ai'}),presence:null});
 assert.equal(entry.installed,true);
 assert.equal(entry.version,'2.1.346 (Claude Code)');
 assert.equal(entry.loggedIn,true);
 assert.equal(entry.account,'user@example.com');
 assert.equal(entry.plan,'pro');
 assert.equal(entry.loginCheck.method,'status-command');
});
test('buildCliEntry treats a failed status command as unknown, not logged out',()=>{
 const entry=buildCliEntry(spec('codex'),{path:'/usr/bin/codex',versionText:'codex 0.164.0\n',statusText:null,presence:null});
 assert.equal(entry.loggedIn,null);
 assert.match(entry.loginCheck.detail,/failed or timed out/);
});
test('buildCliEntry uses credential presence for mcode and agy',()=>{
 for(const name of ['mcode','agy']){
  const present=buildCliEntry(spec(name),{path:'/home/unit/.local/bin/'+name,versionText:'1.0.0\n',statusText:null,presence:true});
  assert.equal(present.loggedIn,true);
  assert.equal(present.loginCheck.method,'credential-presence');
  const absent=buildCliEntry(spec(name),{path:'/home/unit/.local/bin/'+name,versionText:'1.0.0\n',statusText:null,presence:false});
  assert.equal(absent.loggedIn,false);
 }
});
test('buildCliEntry leaves hc login not applicable',()=>{
 const entry=buildCliEntry(spec('hc'),{path:'/home/unit/.local/bin/hc',versionText:'hc 0.1.23\n',statusText:null,presence:null});
 assert.equal(entry.version,'hc 0.1.23');
 assert.equal(entry.loggedIn,null);
 assert.equal(entry.loginCheck.method,'not-applicable');
});
test('every inventoried CLI has install guidance with an official source',()=>{
 for(const {name} of CLI_SPECS){
  assert.equal(typeof INSTALL_GUIDANCE[name]?.source,'string',name);
  assert.match(INSTALL_GUIDANCE[name].source,/^https:\/\//,name);
 }
});
