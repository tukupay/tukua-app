// Offline screen smoke test. Native UI, device APIs and auth are mocked. No school calls or writes.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const ts = require('typescript'), React = require('react'), {renderToStaticMarkup} = require('react-dom/server');
const root = path.resolve(__dirname, '../src');
const read = name => fs.readFileSync(name, 'utf8');
const stack = read(path.join(root,'navigation/DashboardStack.tsx'));
const routes = new Map([...stack.matchAll(/<Stack.Screen\s+name="(\w+)"\s+component=\{(\w+)\}/g)].map(m=>[m[1],m[2]]));
const imports = new Map([...stack.matchAll(/import\s*\{\s*(\w+)\s*\}\s*from\s*'([^']+)'/g)].map(m=>[m[1],m[2]]));
for (const m of stack.matchAll(/(\w+): \(\) =>\s*require\('([^']+)'\)\.(\w+)/g)) {
  if (stack.includes('getComponent={lazyCamera.'+m[1]+'}')) routes.set(m[1],m[3]);
  imports.set(m[3],m[2]);
}
let role;
for (const m of stack.matchAll(/import (\w+) from '([^']+)'/g)) imports.set(m[1],m[2]);
function noop(){return null;}
const stub = new Proxy(noop,{get(_,k){if (k==='prototype') return noop.prototype;
if(['contextTypes','childContextTypes','defaultProps','getDerivedStateFromProps','displayName','propTypes'].includes(k)) return undefined;
if(k==='then'||k==='$$typeof')return undefined;if(k===Symbol.toPrimitive)return () => '';return stub;}});
const native = {
  Platform: { OS:'android',select: o=>o.android??o.default }, StyleSheet:{create:x=>x, hairlineWidth:1},
  useWindowDimensions:()=>({height:800,width:360}), Dimensions:{get:()=>({height:800,width:360})},
  useSafeAreaInsets:()=>({top:24,bottom:20,left:0,right:0}),useBottomBarSpace:()=>70,
  useNavigation:()=>stub,useRoute:()=>({params:{}}), useAppTheme:()=>({palette:{}}),
  asTextList:()=>[], DISCIPLINE_STATUSES:[], COMMON_DISCIPLINE_CATEGORIES:[], receiptRowToPdfInput:()=>({amount:1200}),
  useGateScanDirection:()=>({direction:'in'}),useCameraPermissions:()=>[null,noop],useDialog:()=>({}),useModulePadding:()=>({top:20,bottom:20}),termKey:()=>"2026-1",DISCIPLINE_SEVERITIES:[], useAuth:()=>({profile:{fullName:'Test Person'}}),useWebViewControl:()=>({}),useTokenGate:()=>({}),
  useDeskAuth:()=>({persona:role,personaLabel:role,deskToken:'fake',selectedSchool:{id:'s',name:'Test'},selectedStudent:{id:'p'},selectedStudentId:'p',schoolContextReady:true,schools:[],linkedStudents:[],activeRoles:[role],schoolRoleOptions:[]}),
  useLearnerAccess:()=>({}), useIsFocused:()=>true, Colors:{primary:'#000'},
};
const mocked = new Proxy(native,{get:(o,k)=>k in o?o[k]:stub});
const cache = new Map();
function load(file) {
  if(cache.has(file))return cache.get(file);
  const code=ts.transpileModule(read(file),{fileName:file,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
  const mod={exports:{}};
  const req = id => id==='react'||id==='react/jsx-runtime'?require(id):id.endsWith('dashboardActions')?actions:id.endsWith('heroContent')?load(path.join(root,'screens/dashboard/heroContent.ts')):id.endsWith('moneyFormat')?load(path.join(root,'lib/moneyFormat.ts')):mocked;
  new Function('require','module','exports',code)(req,mod,mod.exports);
  cache.set(file,mod.exports);
  return mod.exports;
}
const actions=load(path.join(root,'screens/dashboard/dashboardActions.ts'));
let failures=0;
for(role of ['teacher','parent','student']) {
  const tiles=actions.flattenDashboardSections(actions.dashboardSectionsForPersona(role));
  assert.ok(tiles.length>5);
  const extra = {
    teacher: 'DisciplineStudent EditDisciplineIncident EnterMarks TeacherMarksheet EnterMarksEntry ScanMarksheet TeacherTimetable BulkSms ClassRegister RecordDiscipline GateCheckIn AdmitStudent',
    parent: 'ParentReportForm ParentClassAnalysis ReceiptView SchoolPaymentsPending',
    student: 'StudentExamDetail ReceiptView GateQr',
  };
  const pages=new Set(['DashboardHome','Notifications','DisciplineDetail','MeetingRoom','LeaveSchool',...extra[role].split(' ')]);
  for(const a of tiles){
    if(a.nativeScreen)pages.add(a.nativeScreen);
    else if(a.deskPath)pages.add('DeskModule');
    else assert.ok(a.tukuaPath || a.tukuaTab || a.externalAction,role+' missing destination '+a.id);
  }
  for(const name of pages){
    try{
      const component=routes.get(name), src=imports.get(component);
      assert.ok(src,'unregistered '+name+' '+component);
      const file=load(path.resolve(root,'navigation',src+'.tsx'));
      const fn=file[component]||file.default;
      assert.equal(typeof fn,'function');
      renderToStaticMarkup(React.createElement(fn,{route:{name,params:{examId:'exam',title:'Test',classId:'class',studentId:'p',subjectId:'subject',receipt:{},incident:{}}},navigation:stub}));
    }catch(e){failures++;console.log('FAIL',role,name,e.message.slice(0,140),e.stack.split('\n')[1].slice(0,105));}
  }
  console.log(role,tiles.length,'tiles',pages.size,'screen renders', [...pages].join(','));
}
if(failures)process.exitCode=1;
