import * as h from '../../dist/index.js';
const {Atom,Joint,Elective,Negate,Always,Never,RequireAction,RequireRelation,NotM3,AndK,OrK} = h;
const a=Atom('a'), b=Atom('b','alice');
const actions=[a,b,Negate(a),Negate(b),Joint(a,b),Elective(a,b),Negate(Joint(a,b)),Negate(Elective(a,b)),Joint(a,Elective(b,Negate(a)))];
const choose=(options,n)=>options[n%options.length];
const div=(a,b)=>Math.floor(a/b);
const rel=n=>({relationType:choose(['Duty','Privilege','Power','Immunity'],n),action:choose(actions,div(n,3)),holder:choose(['alice','bob','charlie'],div(n,7)),counterparty:choose(['alice','bob','charlie'],div(n,11)),jurisdiction:choose(['j','k'],div(n,13))});
function cond(n) { switch(n%8) {
  case 0:return Always; case 1:return Never; case 2:return RequireAction(a); case 3:return RequireAction(Joint(a,b));
  case 4:return RequireRelation(rel(div(n,3))); case 5:return NotM3(RequireRelation(rel(div(n,5))));
  case 6:return AndK(RequireRelation(rel(div(n,7))),RequireAction(b));
  default:return OrK(RequireRelation(rel(div(n,11))),RequireRelation(rel(div(n,17))));
}}
function* numbers(seed) { for (;;) { seed=(seed*48271+1)%2147483647; yield seed; } }
function makeContext(seed) {
  const n=numbers(seed),values=Array.from({length:10},()=>n.next().value);
  const ruleFor=i=>({rulePriority:i%3+1,condition:cond(values[i*2]),conclusion:rel(values[i*2+1])});
  let ctx=h.addJurisdiction({jurisdictionId:'k',jurisdictionPriority:2,rules:[ruleFor(3),ruleFor(4)]},h.emptyContext);
  ctx=h.addJurisdiction({jurisdictionId:'j',jurisdictionPriority:1,rules:[ruleFor(0),ruleFor(1),ruleFor(2)]},ctx);
  for (const action of [a,b]) {const result=h.observe(action,true,ctx);if(!result.ok)throw new Error('observation failed');ctx=result.value;}
  return ctx;
}
const codes={DuplicatePriority:'DP',DuplicateJurisdictionPriority:'DJ',UnknownJurisdiction:'UJ',CyclicDependencies:'CY',MissingObservations:'MO',InconsistentDuties:'ID'};
let output='';
for(let seed=1;seed<=5000;seed++) {
  const ctx=makeContext(seed), n=numbers(seed+20000);
  for(let i=0;i<4;i++) {const result=h.query(ctx,rel(n.next().value)); output+=`${seed}:${i}:${result.ok?(result.value?'T':'F'):codes[result.error.tag]}\n`;}
}
process.stdout.write(output);
