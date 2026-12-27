import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { intents } from '../index.js';

const script=fileURLToPath(new URL('../../scripts/benchmark.mjs',import.meta.url));
function cli(args:string[], mock?:string) {
  const prelude = mock ? ['--import','data:text/javascript,'+encodeURIComponent(mock)] : [];
  return spawnSync(process.execPath,[...prelude,script,'--stdout',...args],{
    encoding:'utf8',timeout:10000,maxBuffer:1024*1024,
    // No parent process credentials, no profile settings, no writes.
    env:mock?{DEEPSEEK_API_KEY:'offline-fixture'}:{},
  });
}
type Row={item:{id:string;intent:string;group:string;input:string};hint:string;flags:string[]};
function result(args:string[], mock?:string) {
  const run=cli(args,mock);
  assert.equal(run.status,0,run.stderr);
  const data=JSON.parse(run.stdout);
  return {records:data.records as Row[],stats:data.stats};
}

test('benchmark defaults to 300 distinct offline fixtures with matching confusion totals',()=>{
  const {records,stats}=result([]);
  assert.equal(records.length,300);
  assert.equal(new Set(records.map(x=>x.item.input)).size,300);
  assert.deepEqual(stats.groups,{basic:160,ambiguous:40,mixed:40,restraint:30,expression:30});
  assert.ok(stats.languages.en>=40 && stats.languages.zh>=200);
  assert.equal(stats.requests,undefined);
  assert.equal(stats.local.hits+stats.local.misses.length,300);
  assert.deepEqual(stats.local.misses,records.filter(x=>x.hint!==x.item.intent).map(x=>x.item.id));
  for(const intent of intents) assert.equal(records.filter(x=>x.item.intent===intent && x.item.group==='basic').length,20);
});

test('a seeded smoke run covers each intent, supports repeatable slices and rejects unbounded paid runs',()=>{
  const args=['--sample','8','--seed','smoke'];
  const sample=result(args).records;
  assert.deepEqual(sample,result(args).records);
  assert.equal(new Set(sample.map(r=>r.item.intent)).size,8);
  assert.ok(result(['--group','ambiguous','--sample','5']).records.every(r=>r.item.group==='ambiguous'));
  const ids=['task-20','ambiguous-01','restraint-14'];
  assert.deepEqual(result(['--ids',ids.join(',')]).records.map(r=>r.item.id),ids);
  for(const invalid of [['--live'],['--live','--sample','0'],['--ids','missing'],['--review'],['--live','--all','--sample','1']]) {
    const run=cli(invalid);
    assert.notEqual(run.status,0);
    assert.doesNotMatch(run.stderr,/DEEPSEEK_API_KEY/);
  }
});

test('practice covers all intents with twelve distinct prompts separate from the default set',()=>{
  const {records,stats}=result(['--group','practice']);
  assert.deepEqual(stats.groups,{practice:12});
  assert.equal(new Set(records.map(x=>x.item.id)).size,12);
  assert.equal(new Set(records.map(x=>x.item.input)).size,12);
  assert.deepEqual(new Set(records.map(x=>x.item.intent)),new Set(intents));
  assert.deepEqual(records.filter(r=>r.hint!==r.item.intent).map(x=>x.item.id),[]);
  assert.deepEqual(result(['--ids','practice-creative']).records.map(r=>r.item.id),['practice-creative']);
  assert.equal(stats.requests,undefined);
});

test('comparison pairs only unchanged fixtures and identifies a resolved local mismatch',()=>{
  const args=['--ids','task-01,creative-01'];
  const {records}=result(args);
  records[0].hint='casual';
  records[1].item.input='Updated wording';
  const report=JSON.stringify({options:{},stats:{},records});
  const stub=
    'import fs from "node:fs"; import {syncBuiltinESMExports} from "node:module";'+
    'const read=fs.readFileSync; fs.readFileSync=(p,...args)=>p==="baseline"?'+JSON.stringify(report)+
    ':read(p,...args); syncBuiltinESMExports();';
  const {stats}=result([...args,'--compare','baseline'],stub);
  assert.deepEqual(stats.comparison,{matched:1,skipped:1,added:[],resolved:[{id:'task-01',flag:'localIntent'}]});
});

test('English and cross-language fixtures remain independent of other suites and paid calls stay bounded',()=>{
  const {records,stats}=result(['--global']);
  assert.equal(records.length,10);
  assert.deepEqual(stats.languages,{en:10});
  assert.equal(new Set(records.map(r=>r.item.intent)).size,8);
  assert.ok(records.every(r=>r.item.group==='global'));
  const crossArgs=['--ids','cross-update,cross-choice,cross-tone','--output-language','en'];
  const cross=result(crossArgs);
  assert.deepEqual(cross.stats.languages,{zh:3});
  assert.deepEqual(cross.stats.groups,{cross:3});
  const other=[...result([]).records,...result(['--field']).records,...result(['--group','pair']).records];
  const all=[...records,...cross.records,...other];
  assert.equal(new Set(all.map(r=>r.item.input)).size,all.length);
  assert.equal(new Set(all.map(r=>r.item.id)).size,all.length);
  assert.equal(result(['--global','--sample','3']).records.length,3);
  assert.equal(result(['--global','--ids','global-game']).records.length,1);
  for (const invalid of [
    ['--global','--field'], ['--global','--ids','cross-choice'], ['--global','--output-language','fr'],
    ['--live','--global','--answers','--max-requests','49'],
    ['--live','--global','--answers','--answer-source','map','--max-requests','59'],
    ['--live','--answers',...crossArgs,'--max-requests','14'],
  ]) {
    const invalidRun=cli(invalid);
    assert.notEqual(invalidRun.status,0);
    assert.doesNotMatch(invalidRun.stderr,/DEEPSEEK_API_KEY/);
  }
  const previous=JSON.stringify({options:{'output-language':'zh'},stats:{},records:cross.records});
  const stub='import fs from "node:fs"; import {syncBuiltinESMExports} from "node:module";'+
    'const read=fs.readFileSync; fs.readFileSync=(p,...args)=>p==="baseline"?'+JSON.stringify(previous)+
    ':read(p,...args); syncBuiltinESMExports();';
  assert.match(cli([...crossArgs,'--compare','baseline'],stub).stderr,/matching .*--output-language/);
});

// Stub global fetch before the CLI loads the real transport. A real endpoint is never called.
const mock = String.raw`
  import assert from 'node:assert/strict';
  const grade={marks:{intent:18,context:17,constraints:19,output:17,verification:16},advice:['Keep the question.']};
  globalThis.fetch=async(url,req)=>{
    assert.equal(url,'https://api.deepseek.com/v1/chat/completions');
    const payload=JSON.parse(req.body);
    const query=JSON.parse(payload.messages.at(-1).content);
    assert.equal(query.pitfall,undefined);
    assert.equal(query.guidance,undefined);
    let reply;
    if(query.action==='score') {
      assert.deepEqual(Object.keys(query).sort(),['action','intent','language','strategy','text']);
      assert.equal(query.intent,'casual');
      reply={before:grade};
    } else if(query.action==='optimize') {
      assert.equal(query.intent,undefined);
      reply={intent:'casual',candidate:query.text,before:grade,after:grade};
    } else {
      reply={intent:'casual',nodes:[{label:'问候',prompt:query.input,checked:true}]};
    }
    return new Response('data: '+JSON.stringify({choices:[{delta:{content:JSON.stringify(reply)},finish_reason:'stop'}]})+'\n');
  };
`;
test('offline transport fixture tests live scoring, mapping, privacy and unchanged-text reuse',()=>{
  const args=['--live','--ids','restraint-01','--map','--review','--strict'];
  const {records,stats}=result(args,mock);
  assert.equal(stats.model.hits,1);
  assert.equal(stats.mapping.hits,1);
  assert.equal(stats.requests,3);
  assert.equal(stats.scores.unchanged,1);
  assert.deepEqual(records[0].flags,[]);
  assert.ok(!JSON.stringify({records,stats}).includes('offline-fixture'));
});

test('provider errors end a live run without including the response body',()=>{
  const run=cli(['--live','--ids','task-01,task-02,task-03'],
    'globalThis.fetch=async()=>new Response("private response body",{status:401})');
  assert.equal(run.status,1);
  assert.doesNotMatch(run.stdout+run.stderr,/private response body|offline-fixture/);
  const {stats}=JSON.parse(run.stdout);
  assert.equal(stats.errors.length,3);
  assert.ok(stats.requests<=2);
});
