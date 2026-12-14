import test from 'node:test';import assert from 'node:assert/strict';
import {systemdUnit,logrotateConfig} from './setup-linux.mjs';
const appHome='/home/unit/.config/herdr-workbench';
test('linux systemd units pin the resource limits and start limits',()=>{
 for(const kind of ['web','queue']){
  const unit=systemdUnit(kind,appHome+'/'+kind+'.mjs',{appHome,node:'/usr/bin/node',envPath:'/usr/bin:/bin'});
  assert.match(unit,/^MemoryMax=768M$/m);
  assert.match(unit,/^CPUQuota=150%$/m);
  assert.match(unit,/^StartLimitIntervalSec=300$/m);
  assert.match(unit,/^StartLimitBurst=5$/m);
  assert(unit.includes('WorkingDirectory='+appHome));
  assert(unit.includes('ExecStart=/usr/bin/node '+appHome+'/'+kind+'.mjs'));
  assert(unit.includes('StandardOutput=append:'+appHome+'/logs/'+kind+'.log'));
 }
});
test('linux systemd units pin HOME to the install home so os.homedir() resolves there',()=>{
 for(const kind of ['web','queue']){
  const unit=systemdUnit(kind,appHome+'/'+kind+'.mjs',{appHome,node:'/usr/bin/node',envPath:'/usr/bin:/bin',home:'/home/unit'});
  assert.match(unit,/^Environment=HOME=\/home\/unit$/m);
 }
});
test('linux logrotate config bounds service and hook logs with the reviewed rules',()=>{
 const config=logrotateConfig(appHome);
 assert(config.startsWith(appHome+'/logs/*.log '+appHome+'/logs/*.jsonl {'));
 for(const rule of ['size 5M','rotate 4','compress','copytruncate','missingok','notifempty'])assert(config.includes(rule),rule);
});
