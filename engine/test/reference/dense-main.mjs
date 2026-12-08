import * as h from '../../dist/index.js';
const {Atom,Joint,Elective,Negate,Always,Never,RequireAction,RequireRelation}=h;
const a=Atom('a'),b=Atom('b'),c=Atom('c');
const actions=[a,b,c,Negate(a),Negate(b),Joint(a,b),Elective(a,b),Negate(Joint(a,b)),Joint(Negate(Joint(a,b)),c),Joint(a,Elective(b,c))];
const choose=(items,n)=>items[n%items.length], div=(n,d)=>Math.floor(n/d);
const rel=n=>{const type=choose(['Duty','Duty','Duty','Privilege','Power','Immunity'],n);return {relationType:type,action:choose(actions,div(n,7)),holder:type==='Immunity'?'bob':'alice',counterparty:type==='Immunity'?'alice':'bob',jurisdiction:'j'};};
const condition=n=>{switch(n%8){case 0:return Never;case 1:return RequireAction(a);case 2:return RequireAction(Negate(b));case 3:return RequireRelation(rel(div(n,13)));default:return Always;}};
function* numbers(seed){for(;;){seed=(seed*48271+1)%2147483647;yield seed;}}
function model(seed){const gen=numbers(seed),v=Array.from({length:12},()=>gen.next().value),rule=i=>({rulePriority:i+1,condition:condition(v[2*i]),conclusion:rel(v[2*i+1])});
 let ctx=h.addJurisdiction({jurisdictionId:'j',jurisdictionPriority:1,rules:[rule(0),rule(1),rule(2),rule(3)]},h.emptyContext);
 ctx=h.addJurisdiction({jurisdictionId:'statute',jurisdictionPriority:2,rules:[rule(4),rule(5)]},ctx);
 for(const [action,observed] of [[a,true],[b,false],[c,true]]){const r=h.observe(action,observed,ctx);if(!r.ok)throw new Error('invalid observation');ctx=r.value;}return ctx;}
const codes={DuplicatePriority:'DP',DuplicateJurisdictionPriority:'DJ',UnknownJurisdiction:'UJ',CyclicDependencies:'CY',MissingObservations:'MO',InconsistentDuties:'ID'};
let output='';for(let seed=1;seed<=2000;seed++){const ctx=model(seed),n=numbers(seed+30000);for(let i=0;i<12;i++){const r=h.query(ctx,rel(n.next().value));output+=`${seed}:${i}:${r.ok?(r.value?'T':'F'):codes[r.error.tag]}\n`;}}process.stdout.write(output);
