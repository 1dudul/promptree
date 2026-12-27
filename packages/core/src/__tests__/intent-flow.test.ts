import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import {
  assemblePromptFromTree, defaultSkillIds, generateMap, inferIntent, intents, isIntentSkill,
  optimizationIntent, optimizationMessages, parseOptimization, parseSkill, previewPrompt,
  reconcileTree, revisionWarnings, rubricFor, skillsForIntent, splitSections, withSkills,
  type OptimizationInput, type SessionRecord,
} from '../index.js';

const bundled = [...defaultSkillIds, ...intents.map(id => 'builtin:intent-' + id)].map(id => {
  const folder = id.slice(8);
  return parseSkill({id,folder,raw:readFileSync(new URL('../../../../skills/' + folder + '/SKILL.md',import.meta.url),'utf8')});
});
const local = {id:'local:intent-creative', name:'custom',description:'',content:'user rule'};
const selected = [...bundled.filter(s=>!isIntentSkill(s)),local];
const grade = {marks:{intent:20,context:19,constraints:18,output:17,verification:16},advice:['Keep your voice']};
const input: OptimizationInput = {action:'optimize',strategy:'polish',language:'zh',text:'你好！'};

test('automatic methods load only the chosen intent, preserving manual methods and operation boundaries',()=>{
  for (const id of intents) {
    const methods = skillsForIntent(selected,bundled,id);
    assert.deepEqual(methods.filter(isIntentSkill).map(s=>s.id),['builtin:intent-'+id]);
    assert.equal(methods.includes(local),true);
    assert.equal(methods.some(s=>defaultSkillIds.includes(s.id)),id==='task');
    const messages = withSkills(optimizationMessages(input),methods,'compose');
    assert.ok(messages[0].content.includes('user rule'));
    assert.ok(messages[0].content.includes('## 成稿'));
    assert.ok(!messages[0].content.includes('## 拆解'));
    assert.equal(JSON.parse(messages[1].content).text,input.text);
  }
  assert.equal(skillsForIntent(selected,bundled),selected);
});

test('semantic classification can correct the local hint, then stays fixed for both independent reviews',()=>{
  const raw = JSON.stringify({intent:'reflection',before:grade,after:grade,candidate:'我想从上次的经历聊起。'});
  const {before,after}=parseOptimization(raw,input,'fixture');
  assert.equal(before.intent,'reflection');
  assert.equal(after?.intent,before.intent);
  const score = {...input,action:'score' as const,intent:before.intent};
  assert.equal(parseOptimization(raw.replace('reflection','task'),score,'fixture').before.intent,'reflection');
  assert.ok(!optimizationMessages(score)[0].content.includes('Concrete deliverable'));
  assert.equal(parseOptimization(raw.replace('reflection','invalid'),input,'fixture').before.intent,'casual');
  assert.equal(optimizationIntent({...input,action:'change'}),'task');
  assert.equal(optimizationIntent({...input,context:{section:'语气',goal:'我该辞职吗？'}}),'decision');
});

test('every rubric has five distinct dimensions using compatible marks, unchanged texts cannot gain points',()=>{
  assert.equal(new Set(intents.map(id=>JSON.stringify(rubricFor(id)))).size,8);
  for(const intent of intents) {
    const criteria=rubricFor(intent);
    assert.deepEqual(criteria.map(([key])=>key),Object.keys(grade.marks));
    assert.equal(new Set(criteria.map(row=>row[1])).size,5);
    const {before,after}=parseOptimization(JSON.stringify({intent,before:grade,candidate:input.text,
      after:{...grade,marks:{...grade.marks,verification:20}}}),input,'fixture');
    assert.equal(before.total,90);
    assert.deepEqual(after,before);
  }
  assert.deepEqual(revisionWarnings('我每次都拖延','我常常拖延'),['每次']);
});

test('a conversational map copies only chosen wording, including confirmed answers, without a delivery wrapper',async()=>{
  const raw='我想和你谈谈。';
  const {result} = await generateMap({messages:[],input:raw,sources:[],en:false,rewrite:false,existing:false,
    request:async()=>({text:JSON.stringify({intent:'emotional',nodes:[
      {label:'最近',prompt:'今天有点累。'}, {label:'回应',prompt:'先听我说说。'},
      {label:'建议',prompt:'试试冥想',basis:'suggestion'}, {label:'其他',prompt:'不想谈这个',checked:false},
    ]})})});
  const graph=reconcileTree([],[],result);
  assert.equal(graph.intent,'emotional');
  const session: SessionRecord={...graph,tree:graph.nodes,rawInput:raw,scenario:'idea',language:'en',
    id:'test',title:'',createdAt:0,updatedAt:0,templateId:'feature',thinkingLog:'',treeDirty:true,
    versions:[],activeVersionId:'',finalPrompt:'',cheapInputTokens:0,cheapOutputTokens:0};
  assert.equal(previewPrompt(session),'今天有点累。\n\n先听我说说。');
  session.tree[1].clarification={status:'answered',answer:'别给建议。',options:[],multiple:false,question:'怎么回应？'};
  assert.ok(previewPrompt(session).endsWith('别给建议。'));
  session.tree[0].checked=session.tree[1].checked=false;
  assert.equal(previewPrompt(session),'');
  assert.equal(assemblePromptFromTree({rawInput:input.text,nodes:splitSections(input.text)}),input.text);
});

test('task assembly only inserts a long input once when the checked fragment already contains it',()=>{
  const rawInput='整理 {{访谈}}，保留 {{格式}}';
  const result=assemblePromptFromTree({rawInput,intent:'task',nodes:splitSections('提取 {{访谈}} 中的困难。')});
  assert.equal(result.split('{{访谈}}').length,2);
  assert.ok(result.includes('{{格式}}'));
});

test('a knowledge prompt must preserve variables and cannot dictate a yes/no answer', async()=>{
  for (const bad of ['请先回答“是的”，再解释{{现象}}。','为什么会这样？']) {
    const input='{{现象}}是不是因为天气变化？';
    const {result}=await generateMap({messages:[],input,sources:[],en:false,rewrite:false,existing:false,
      request:async()=>({text:JSON.stringify({intent:'knowledge',nodes:[{label:'现象',prompt:bad}]})})});
    assert.equal(result.nodes[0].prompt,input);
  }
});

test('fallback maps preserve the conversation instead of asking for files and deliverables',async()=>{
  const text='嗨，今天过得怎么样？';
  assert.equal(inferIntent(text),'casual');
  const {result}=await generateMap({messages:[],input:text,sources:[],en:false,rewrite:false,existing:false,request:async()=>({text:'{}'})});
  assert.equal(result.nodes.length,1);
  assert.equal(result.intent,'casual');
  assert.equal(result.nodes[0].prompt,text);
});
