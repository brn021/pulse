// Synthetic history only. No Sheet or network access.
const assert = require('node:assert/strict');
const vm = require('node:vm');
const html = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'index.html'), 'utf8');
const script = html.match(/<script>([\s\S]*?)<\/script>/)[1].replace(/\nboot\(\);\s*$/, '\n');
const store = new Map();
const ctx = vm.createContext({
  document: { addEventListener() {} },
  localStorage: { getItem: k => store.get(k) ?? null, setItem: (k,v) => store.set(k,v) },
  fetch() { throw Error('Plan preview must not contact the Sheet'); },
  console, setTimeout, clearTimeout
});
const run = code => vm.runInContext(code, ctx);
const read = expr => JSON.parse(run('JSON.stringify('+expr+')'));
run('window=globalThis');
run(script);
run('R=()=>{}; window.scrollTo=()=>{}');
const row = (SessionID,Date,Workout,Exercise,Weight,Reps,Note='') =>
  ({SessionID,Date,Workout,Exercise,Weight,Reps,Note});
ctx.fixtures = [
  row('a','2026-11-07','Gym A','High-to-Low Cable Fly',11,14),
  row('a','2026-11-07','Gym A','Dips',15,9,'assist'),
  row('b','2026-11-08','Gym B','Plate loaded row',33,11),
  row('c','2026-11-11','Gym C','Ab Machine (Gymleco 370)',27,13),
  row('c','2026-11-11','Gym C','Leg Extension',31,12),
  row('c','2026-11-11','Gym C','Seated Leg Curl',32,8),
  row('home','2026-11-12','Home Training','KB Squat + Shoulder Press',16,13,'press'),
  row('home','2026-11-12','Home Training','KB Squat + Shoulder Press',18,7,'no press'),
  row('home','2026-11-12','Home Training','Kneeling Pullover',6,10),
  row('old','2026-12-05','Gym A','Dips (body weight)',0,11),
  {...row('pull','2026-12-10','Home Training','Pull-ups','',5),BW:'Y'},
  row('legacy','2026-12-12','Gym C','Ktbell squat into shoulder press',20,8)
];
run('DATA.workouts=fixtures; reconstruct()');
const snapshot = () => read('[DATA,SESSIONS]');
const before = snapshot();
assert.equal(run('PLAN_NAME'),'Plan v6');
assert.deepEqual(read('["2026-12-21","2026-12-27","2026-12-28","2027-01-31","2027-02-01"].map(blockLabel)'),
  ['Week 1 of 6','Week 1 of 6','Week 2 of 6','Week 6 of 6','Block complete · Review']);
assert.deepEqual(read('PLAN_DAY'),{'Gym A':6,'Gym B':0,'Gym C':3,'Home Training':4});
assert.deepEqual(read('ACTIVE_WORKOUTS.map(w=>newSession(w).ex.reduce((n,e)=>n+e.sets.length,0))'),[18,15,9,21]);
assert.doesNotMatch(run('renderPlan()'),/Friday is a fallback|Gymleco 370|Kneeling Pullover/);

run('go("Gym C")');
assert.deepEqual(read('CUR.ex.map(e=>e.n)'),['Leg Extension','Seated Leg Curl','High-to-Low Cable Fly','Hip Abduction Machine','Seated Calf Raise','Standing Rope Cable Crunch']);
assert.deepEqual(read('CUR.ex.map(e=>e.sets[0].kg)'),[31,32,11,'',40,'']);
run('go("Gym A")');
assert.deepEqual(read('[CUR.ex[3].n,CUR.ex[3].bw,CUR.ex[3].sets[0].last]'),['Dips',true,11]);
assert.ok(!run('CUR.ex.some(e=>e.n==="High-to-Low Cable Fly")'));
run('chooseExercise(6)');
assert.deepEqual(read('[CUR.ex[6].n,CUR.ex[6].sets[0].kg]'),['Leg Extension',31]);
run('go("Gym B"); addLegCurl(); addLegCurl()');
assert.deepEqual(read('[CUR.ex.length,CUR.ex[1].sets[0].kg,CUR.ex[3].n,CUR.ex[3].sets[0].kg]'),[9,33,'Seated Leg Curl',32]);
run('go("Home Training")');
assert.deepEqual(read('CUR.ex.map(e=>[e.n,e.sets.length,e.t])'),[['KB Swing',3,'12'],['Pull-ups (close grip)',3,'12'],['KB Squat + Press',3,'12']]);
assert.deepEqual(read('[CUR.ex[0].kg,CUR.ex[2].kg,CUR.ex[2].sets[0].last]'),[12,20,8]);
assert.match(run('renderSession()'),/grip unspecified/);
run('chooseExercise(0); chooseExercise(1); up(1,0,"reps","8"); chooseExercise(1)');
assert.equal(run('MODAL.title'),'Switch exercise?');
run('closeModal(); menu(); go("Home Training")');
assert.equal(run('CUR.ex[0].n'),'Glute Bridge');
assert.deepEqual(read('buildPayload().exercises.map(e=>[e.name,e.bw,e.sets[0].reps])'),[['Pull-ups (wider grip)',true,8]]);
assert.deepEqual(snapshot(),before);

// Old saved workouts must round-trip with the old names, notes and each individual load.
for(const s of before[1]){
  ctx.sid=s.id;
  const saved=read('buildPayload(sessionToDraft(SESSIONS.find(s=>s.id===sid))).exercises');
  assert.deepEqual(saved,s.exercises);
}
run(`const old={wk:"Gym A",date:"2026-12-01",planVersion:"Plan v5",ex:[newExercise(EXERCISE_CHOICES.lowerChest[0])]};
  old.ex[0].sets[0].reps="9"; saveDrafts({"Gym A":old}); go("Gym A");`);
assert.deepEqual(read('CUR'),read('old'));
assert.match(run('renderSession()'),/Earlier plan draft/);
run('chooseExercise(0); closeModal()');
assert.deepEqual(read('loadDrafts()["Gym A"]'),read('old'));
assert.deepEqual(snapshot(),before);
run(`DATA.workouts=DATA.workouts.concat([
  {...fixtures[10],SessionID:"v6a",Date:"2026-12-24",Exercise:"Pull-ups (close grip)",Reps:11},
  {...fixtures[10],SessionID:"v6b",Date:"2026-12-31",Exercise:"Pull-ups (wider grip)",Reps:7}
]); reconstruct(); go("Home Training");`);
assert.equal(run('CUR.ex[1].sets[0].last'),11);
run('chooseExercise(1)');
assert.equal(run('CUR.ex[1].sets[0].last'),7);
assert.equal(run('sessionToDraft(SESSIONS.at(-1)).ex[1].n'),'Pull-ups (wider grip)');
console.log('PASS: v6 block, moved exercises, weekend options, distinct grips, old loads, notes, sessions and draft safety.');
