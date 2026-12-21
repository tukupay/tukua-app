const {test} = require('node:test');
const assert = require('node:assert/strict');
const ts = require('typescript');
const fs = require('node:fs');
const js = ts.transpileModule(fs.readFileSync(require.resolve('../src/lib/pushNotifications.ts'), 'utf8'), {
  compilerOptions: {module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022}
}).outputText;
function fixture(granted) {
  const events = [];
  let rotate;
  const n = {
    setNotificationHandler() {}, AndroidImportance:{HIGH:4},
    setNotificationChannelAsync: async id => events.push(id),
    getPermissionsAsync: async () => ({granted:false}),
    requestPermissionsAsync: async () => {events.push('permission');return {granted};},
    getDevicePushTokenAsync: async () => ({data:'test-device'}),
    addPushTokenListener: cb => { rotate=cb;return {remove(){}}; },
  };
  const mocks = {
    'expo-constants':{},'react-native':{Platform:{OS:'android'}},
    './expoNotifications':{getNotificationsModule:async()=>n,isExpoGo:false},
    '../theme/yana':{Colors:{primary:'#14532d'}},'./logger':{log:{info(){},warn(){}}},
    './deskApi':{deskFetch:async (path,options)=>events.push([path,options.body.platform,options.body.token])},
  };
  const api={};
  new Function('exports','require',js)(api,key=>mocks[key]);
  return {api,events,rotate:()=>rotate({data:'replacement'})};
}
test('channel before permission, native Android token registration and rotation',async()=>{
  const f=fixture(true);
  assert.equal(await f.api.registerMobilePushToken({ask:true}),'test-device');
  f.rotate();
  assert.deepEqual(f.events,['default','permission',...['test-device','replacement'].map(t=>['/platform/notifications/push-token','android',t])]);
});
test('background retry never prompts and a declined permission sends nothing',async()=>{
  const f=fixture(false);
  assert.equal(await f.api.registerMobilePushToken(),null);
  assert.deepEqual(f.events,['default']);
  assert.equal(await f.api.registerMobilePushToken({ask:true}),null);
  assert.deepEqual(f.events,['default','default','permission']);
});
