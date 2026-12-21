import {test} from 'node:test';
import assert from 'node:assert/strict';
import {activeModules,screenAllowed,schoolHasModule,DASHBOARD_ACTION_MODULE} from '../src/lib/schoolModules.ts';
test('switching schools never copies the first school restrictions',()=>{
  const schools=[{enabledModules:['admin','library']},{enabledModules:null}];
  assert.equal(screenAllowed('Accounts',activeModules(schools[0],schools)),false);
  assert.equal(screenAllowed('Accounts',activeModules(schools[1],schools)),true);
  assert.ok(screenAllowed('Library',activeModules(schools[0],schools)));
});
test('linked screens, direct links and tiles agree',()=>{
  for(const [key,action,screen,path] of [
    ['accounts','school-fees','Accounts','/parent/fees'],['assessment','my-grades','StudentGrades','/student/my-grades'],
    ['calendar','my-timetable','TeacherTimetable','/student/timetable'],['transport','fleet-map','FleetMap','/parent/transport'],
    ['canteen','pocket-money','StudentPocketMoney','/student/pocket-money']]){
    const mods=['admin','website','library'];
    assert.equal(DASHBOARD_ACTION_MODULE[action],key);
    assert.equal(schoolHasModule(mods,key),false);
    assert.equal(screenAllowed(screen,mods),false);
    assert.equal(screenAllowed('DeskModule',mods,{},path+'?id=1'),false);
    assert.equal(screenAllowed('DashboardHome',mods),true);
    assert.equal(screenAllowed(screen,[...mods,key]),true);
  }
});
test('payment links honour the family fees switch without hiding pocket money',()=>{
  for(const path of ['deposit','other-payments','statements','bursary']) {
    assert.equal(screenAllowed('DeskModule',null,{fees:false},'/parent/'+path),false);
    assert.equal(screenAllowed('DeskModule',['admin','canteen'],{},'/parent/'+path),false);
  }
  assert.equal(screenAllowed('DeskModule',['admin','canteen'],{fees:false},'/parent/pocket-money'),true);
});
test('per-audience switches still apply inside an enabled module',()=>{
  assert.equal(screenAllowed('Accounts',null,{fees:false}),false);
  assert.equal(screenAllowed('StudentPocketMoney',null,{fees:false}),true);
  assert.equal(screenAllowed('ParentReportForm',null,{reports:false}),false);
  assert.equal(screenAllowed('StudentGrades',null,{reports:false}),true);
  assert.equal(screenAllowed('Accounts',['ext.foo']),true);
  assert.equal(screenAllowed('Accounts',['admin','website','ext.foo','policy:explicit']),false);
});
