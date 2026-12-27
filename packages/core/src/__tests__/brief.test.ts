import test from 'node:test';
import assert from 'node:assert/strict';
import { allNodes, answerOnCanvas, buildDecomposeTreeMessages, generateMap, inferIntent, openingAnswer, optimizationMessages, previewPrompt, readMapTitle, setChecked, tutoringGap, wantsQuestions, type SessionRecord } from '../index.js';

const input='我想通过运动控制系统考试，但我之前上课一点没听。';
const help='让AI看我的现有资料，从我的资料和考试范围出发。希望你先提问，再根据我的回答讲解。';
const base={messages:[],en:false,rewrite:false,existing:false,sources:[],input};
const reply=(obj:unknown)=>async()=>({text:JSON.stringify(obj)});
const draft={mapTitle:'运动控制系统备考',intent:'task',nodes:[
  {label:'考试目标',prompt:'请带我复习运动控制系统，目标是通过考试。我之前上课没听。'},
  {label:'按范围选起点',prompt:'请对照考试范围和我提供的资料，选择一个后续会用到的概念。'},
  {label:'先问再等',prompt:'就这个概念先问我一道题，等我回答。'},
  {label:'按思路讲解',prompt:'找出我最先想偏的那一步，结合例题讲解。答对了就接着问。',children:[
    {label:'换条件自测',basis:'suggestion',checked:true,prompt:'换个条件让我再试。',reason:'检验理解。'},
  ]}],relations:[{fromId:'n1',toId:'n2',type:'depends',label:'需要先提问'}]};
const answered={...base,existing:true,opening:true,singleAttempt:true,answers:[help]};

test('a temporary purpose answer can be recomposed without treating it as a permanent branch',async()=>{
  const {result}=await generateMap({...base,request:reply({purpose:{state:'unclear',options:['帮我规划复习。','像老师一样带着我学，先问我再讲。']},nodes:[{label:'考试',prompt:input}]})});
  const s={scenario:'idea' as const,tree:result.nodes,rawInput:input,relations:result.relations};
  const question=s.tree[1];
  assert.equal(question.clarification?.options.length,2);
  assert.equal(question.label,'怎么复习');
  assert.ok(question.openingQuestion);
  assert.equal(openingAnswer(s),undefined);
  assert.ok(answerOnCanvas(s,question.id,help));
  assert.equal(openingAnswer(s)?.answer,help);
  delete question.openingQuestion; // old v0.5.0 draft
  s.tree[0].label='我的想法';
  question.label='我需要的帮助';
  assert.equal(openingAnswer(s)?.answer,help);
  assert.equal(openingAnswer({...s,scenario:'rewrite'}),undefined);
  assert.equal(openingAnswer({...s,mapSources:[{title:'my notes'}]}),undefined);
  assert.equal(openingAnswer({...s,tree:[...s.tree,s.tree[0]]}),undefined);
  question.decision='locked';
  assert.equal(openingAnswer(s),undefined);
});

test('course map becomes connected prose, optional practice never leaks through parent or bulk selection',async()=>{
  const {result}=await generateMap({...answered,request:reply(draft)});
  const session={scenario:'idea',rawInput:input,intake:{question:'怎么学？',answer:help},tree:result.nodes,relations:result.relations,intent:result.intent} as SessionRecord;
  assert.equal(result.mapTitle,'运动控制系统备考');
  assert.equal(result.relations.length,0);
  const suggestion=allNodes(session.tree).at(-1)!;
  assert.equal(suggestion.pendingIdea,'suggestion');
  setChecked(session.tree,result.nodes[3].id,true);
  assert.equal(suggestion.checked,false);
  const message=previewPrompt(session);
  assert.match(message,/考试范围.*资料/);
  assert.match(message,/等我回答/);
  assert.doesNotMatch(message,/我的想法|我需要的帮助|换个条件|模块间关系|\*\*/);
  setChecked(session.tree,result.nodes[1].id,false);
  assert.doesNotMatch(previewPrompt(session),/考试范围/);
});

test('opening a prompt with weak or incomplete wording preserves the saved answer after only one call',async()=>{
  for (const weak of [input, '我是零基础，请直接讲解。', '让AI看我的资料，按考试范围先问再讲。','请先提问，等我回答后讲解。']) {
    let calls=0;
    await assert.rejects(generateMap({...answered,request:async()=>{calls++;return reply({nodes:[{label:'备考',prompt:weak}]})();}}),/原话和回答已保留/);
    assert.equal(calls,1);
  }
  await assert.rejects(generateMap({...answered,answers:[help+'用{{笔记}}'],request:reply(draft)}),/原话和回答已保留/);
  const supplied=structuredClone(draft);
  supplied.nodes[1].prompt+='笔记为{{笔记}}。';
  assert.ok((await generateMap({...answered,answers:[help+'用{{笔记}}'],request:reply(supplied)})).result.nodes.length);
});

test('interactive coaching instructions are conditional on the actual request',()=>{
  const ask='I need to pass my exam. Ask me one question at a time and wait for my answer.';
  assert.equal(inferIntent(ask),'knowledge');
  assert.ok(wantsQuestions(ask));
  assert.ok(wantsQuestions('别直接讲，先提问。'));
  assert.equal(wantsQuestions('我想复习，别先问我，直接讲。'),false);
  assert.equal(tutoringGap(input+'请按资料讲解，不要先提问。','按资料直接讲解。'),undefined);
  const map=buildDecomposeTreeMessages({rawInput:input,answers:[{question:'怎么学？',answer:help}],templateId:'feature'});
  assert.match(map[0].content,/separate siblings/);
  assert.match(map[0].content,/mapTitle/);
  const simple={action:'optimize',language:'zh',strategy:'polish'} as const;
  assert.match(optimizationMessages({...simple,text:input+help})[0].content,/Operationalize the loop/);
  assert.doesNotMatch(optimizationMessages({...simple,text:'为什么电机会发热？'})[0].content,/Operationalize the loop/);
  assert.doesNotMatch(optimizationMessages({...simple,text:input+help,context:{section:'先提问'}})[0].content,/Operationalize the loop/);
  assert.equal(readMapTitle('我需要的帮助'),undefined);
  assert.equal(readMapTitle({}),undefined);
  assert.ok(tutoringGap(input+help,'如果考试范围还没给我，先问我。请对照资料提问，等我回答再讲解。'));
});
