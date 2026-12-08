import test from 'node:test';
import assert from 'node:assert/strict';
import * as h from '../dist/index.js';

const {Atom, Joint, Elective, Negate, Always, Never, RequireAction, RequireRelation, NotM3, T, F, U} = h;
const a = Atom('a'), b = Atom('b'), c = Atom('c');
const relation = (relationType, action, holder='alice', counterparty='bob', jurisdiction='j') => ({relationType, action, holder, counterparty, jurisdiction});
const rule = (rulePriority, conclusion, condition=Always) => ({rulePriority, condition, conclusion});
const authority = (jurisdictionId, jurisdictionPriority, rules=[]) => ({jurisdictionId,jurisdictionPriority,rules});
const context = (rules=[]) => h.addJurisdiction(authority('j',1,rules), h.emptyContext);
const value = result => { assert.equal(result.ok, true, JSON.stringify(result)); return result.value; };
const ask = (ctx, type, action, holder='alice', counterparty='bob') => value(h.query(ctx, relation(type,action,holder,counterparty)));
const errorTag = result => { assert.equal(result.ok,false); return result.error.tag; };

test('M3 connectives and action algebra', () => {
  for (const x of [T,F,U]) for (const y of [T,F,U]) {
    assert.equal(h.notM3(h.notM3(x)),x);
    assert.equal(h.notM3(h.andK(x,y)),h.orK(h.notM3(x),h.notM3(y)));
  }
  assert.equal(h.condM3(U,T,T),U);
  assert.equal(h.equivalentAction(Joint(a,Joint(b,a)),Joint(b,a)),true);
  assert.equal(h.equivalentAction(Negate(Joint(a,b)),Elective(Negate(a),Negate(b))),true);
  assert.equal(h.equivalentAction(Negate(Negate(a)),a),true);
  assert.equal(h.equivalentAction(a,Negate(a)),false);
  // Compare supplementary Unicode by code point, as Haskell does.
  assert.equal(h.equivalentAction(Joint(Atom('\uE000'),Atom('𐀀')),Joint(Atom('𐀀'),Atom('\uE000'))),true);
});
test('observations are atomic, explicit, immutable and needed only by RequireAction', () => {
  const unobserved = context([rule(1,relation('Duty',a))]);
  assert.equal(ask(unobserved,'Duty',a),true);
  assert.equal(errorTag(h.observe(Joint(a,b),true,unobserved)),'NonAtomicObservation');
  assert.throws(() => h.observe(a,'true',unobserved), TypeError);
  assert.equal(errorTag(h.evalElement(unobserved,RequireAction(a))),'MissingObservations');
  const trigger = context([rule(1,relation('Duty',c),RequireAction(Joint(a,b)))]);
  assert.equal(errorTag(h.validate(trigger)),'MissingObservations');
  const first = value(h.observe(a,true,trigger));
  const second = value(h.observe(b,true,first));
  assert.equal(errorTag(h.validate(first)),'MissingObservations');
  assert.equal(ask(second,'Duty',c),true);
  const changed = value(h.observe(b,false,second));
  assert.equal(ask(changed,'Duty',c),false);
  assert.equal(ask(second,'Duty',c),true);
});
test('abstention, privilege, immunity and revival', () => {
  const absent = context();
  for (const type of ['Duty','Privilege','Power','Immunity']) assert.equal(ask(absent,type,a),false);
  const privilege = context([rule(1,relation('Privilege',a))]);
  assert.equal(ask(privilege,'Privilege',a),true);
  assert.equal(ask(privilege,'Duty',Negate(a)),false);
  const immunity = context([rule(1,relation('Immunity',a))]);
  assert.equal(ask(immunity,'Immunity',a),true);
  assert.equal(ask(immunity,'Power',a,'bob','alice'),false);
  const revived = context([rule(1,relation('Duty',a)),rule(2,relation('Duty',Negate(a))),rule(3,relation('Privilege',a))]);
  assert.equal(ask(revived,'Duty',a),true);
  assert.equal(ask(revived,'Duty',Negate(a)),false);
});
test('elective duty remains whole, joint duties cover their components', () => {
  const elective = context([rule(1,relation('Duty',Elective(a,b)))]);
  assert.equal(ask(elective,'Duty',Elective(a,b)),true);
  assert.equal(ask(elective,'Duty',a),false);
  assert.equal(ask(elective,'Duty',b),false);
  const joint = context([rule(1,relation('Duty',Joint(Elective(a,b),c)))]);
  assert.equal(ask(joint,'Duty',Elective(a,b)),true);
  assert.equal(ask(joint,'Duty',c),true);
  assert.equal(ask(joint,'Duty',a),false);
});
test('exact joint denial and separate support', () => {
  const joint = Joint(a,b);
  const denied = context([rule(10,relation('Power',joint)),rule(20,relation('Immunity',joint,'bob','alice'))]);
  assert.equal(ask(denied,'Power',joint),false);
  assert.equal(ask(denied,'Power',a),true);
  assert.equal(ask(denied,'Immunity',joint,'bob','alice'),true);
  const overridden = context([rule(10,relation('Immunity',joint,'bob','alice')),rule(20,relation('Power',a)),rule(21,relation('Power',b))]);
  assert.equal(ask(overridden,'Power',joint),true);
  assert.equal(ask(overridden,'Immunity',joint,'bob','alice'),false);
});
test('joint exclusion defeats only lower supported components', () => {
  const exclusion = Negate(Joint(a,b));
  const zombie = context([rule(10,relation('Duty',a)),rule(15,relation('Privilege',exclusion)),rule(20,relation('Duty',b))]);
  assert.equal(ask(zombie,'Duty',a),false);
  assert.equal(ask(zombie,'Duty',b),true);
  assert.equal(ask(zombie,'Duty',Joint(a,b)),false);
  const lower = context([rule(5,relation('Duty',exclusion)),rule(10,relation('Duty',a)),rule(20,relation('Duty',b))]);
  assert.equal(ask(lower,'Duty',exclusion),false);
  assert.equal(ask(lower,'Duty',Joint(a,b)),true);
  const higher = context([rule(10,relation('Duty',a)),rule(12,relation('Duty',b)),rule(20,relation('Duty',exclusion))]);
  assert.equal(ask(higher,'Duty',a),false);
  assert.equal(ask(higher,'Duty',b),true);
  assert.equal(ask(higher,'Duty',exclusion),true);
  const inconsistent = context([rule(10,relation('Duty',Joint(a,b))),rule(20,relation('Duty',exclusion))]);
  assert.equal(errorTag(h.validate(inconsistent)),'InconsistentDuties');
});
test('priority permutations and activity for both exclusion types', () => {
  const permutations = [[1,2,3],[1,3,2],[2,1,3],[2,3,1],[3,1,2],[3,2,1]];
  for (const [pa,pb,pe] of permutations) for (const aa of [false,true]) for (const ab of [false,true]) for (const ae of [false,true]) for (const type of ['Duty','Privilege']) {
    const exclusion = relation(type,Negate(Joint(a,b)));
    const model = context([rule(pa,relation('Duty',a),aa?Always:Never),rule(pb,relation('Duty',b),ab?Always:Never),rule(pe,exclusion,ae?Always:Never)]);
    const effective = ae && !(aa && ab && pa>pe && pb>pe);
    assert.equal(ask(model,'Duty',a),aa && !(effective && pe>pa && ab && pb>pa));
    assert.equal(ask(model,'Duty',b),ab && !(effective && pe>pb && aa && pa>pb));
    assert.equal(value(h.query(model,exclusion)),effective);
  }
});
test('cross-jurisdiction precedence, prerequisites and validation', () => {
  const target = authority('j',1,[rule(100,relation('Duty',a))]);
  const superior = authority('statute',2,[rule(1,relation('Privilege',Negate(a)))]);
  const model = h.addJurisdiction(superior,h.addJurisdiction(target,h.emptyContext));
  assert.equal(ask(model,'Duty',a),false);
  assert.equal(ask(model,'Privilege',Negate(a)),true);
  const duplicate = h.addJurisdiction(authority('k',1),context());
  assert.equal(errorTag(h.validate(duplicate)),'DuplicateJurisdictionPriority');
  const duplicateLocal = context([rule(1,relation('Duty',a)),rule(1,relation('Duty',b))]);
  assert.equal(errorTag(h.validate(duplicateLocal)),'DuplicatePriority');
  const exactDuplicate = context([rule(1,relation('Duty',a)),rule(1,relation('Duty',a))]);
  assert.equal(value(h.validate(exactDuplicate)),undefined);
  const loop = context([rule(1,relation('Duty',a),RequireRelation(relation('Duty',b))),rule(2,relation('Duty',b),RequireRelation(relation('Duty',a)))]);
  assert.equal(errorTag(h.validate(loop)),'CyclicDependencies');
  const silent = context([rule(1,relation('Power',b),NotM3(RequireRelation(relation('Duty',a))))]);
  assert.equal(ask(silent,'Power',b),true);
  assert.equal(errorTag(h.query(model,relation('Duty',a,'alice','bob','unknown'))),'UnknownJurisdiction');
});
test('signed 32-bit priority boundary', () => {
  value(h.validate(h.addJurisdiction(authority('j',-2147483648,[rule(2147483647,relation('Duty',a))]),h.emptyContext)));
  for (const p of [-2147483649,2147483648,1.5,NaN,Infinity]) {
    assert.throws(() => h.addJurisdiction(authority('j',p),h.emptyContext),RangeError);
    assert.throws(() => h.addJurisdiction(authority('j',0,[rule(p,relation('Duty',a))]),h.emptyContext),RangeError);
  }
});
