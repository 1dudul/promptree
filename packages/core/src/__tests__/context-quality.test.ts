import test from 'node:test';
import assert from 'node:assert/strict';
import {assessRevision, buildDecomposeTreeMessages, contextCandidates, memoryScope, optimizationMessages,
  packContext, readMemory, type MemoryItem, type SessionRecord} from '../index.js';

const draft={id:'a',rawInput:'怎样理解傅里叶变换？'};
const enabled={enabled:true,topics:''};
const notes:MemoryItem[]=[
  {...enabled,id:'bio',category:'background',text:'学过电路',topics:'电路，傅里叶,FPGA'},
  {...enabled,id:'style',category:'preferences',text:'先举例'},
  {...enabled,id:'project',category:'project',text:'电机',scope:memoryScope(draft)},
  {...enabled,id:'disabled',category:'preferences',text:'private',enabled:false},
];

test('context is scoped, opt-in, topic-aware, and never includes local metadata',()=>{
  assert.deepEqual(contextCandidates(notes,draft).map(n=>n.id),['bio','style','project']);
  assert.deepEqual(contextCandidates(notes,{...draft,id:'b'},'聊聊周末').map(n=>n.id),['style']);
  assert.deepEqual(contextCandidates(notes,draft,'fpga 采样').map(n=>n.id),['bio','style','project']);
  assert.deepEqual(contextCandidates(notes,{...draft,intent:'emotional'},'今天心情不好').map(n=>n.id),['style']);
  assert.deepEqual(packContext(notes,['style','disabled','old']),{preferences:['先举例']});
  assert.deepEqual(packContext(notes,[]),{});
  assert.equal(memoryScope({id:'new',project:{root:'local'} as SessionRecord['project']}),'root:local');
});
test('malformed, duplicate and oversized notes never silently become active',()=>{
  const data=readMemory([null,{},...notes,notes[0],{...notes[2],id:'other',scope:''},{...notes[1],id:'missing',enabled:1}]);
  assert.equal(data.length,5);
  assert.equal(data.at(-1)?.enabled,false);
  assert.throws(()=>packContext(Array(6).fill({...notes[0],text:'x'.repeat(600)}),['bio']));
});
test('context is data only, excluded from scoring and verbatim splitting',()=>{
  const personalContext={background:['NEVER_SCORE_THIS']};
  const input={text:'explain',language:'en',strategy:'polish' as const,personalContext};
  const edit=optimizationMessages({...input,action:'optimize'});
  const params={rawInput:'explain',templateId:'feature' as const,personalContext};
  for(const messages of [edit,buildDecomposeTreeMessages(params)]){
    assert.doesNotMatch(messages[0].content,/NEVER_SCORE_THIS/);
    assert.deepEqual(JSON.parse(messages[1].content).personalContext,personalContext);
  }
  for(const messages of [optimizationMessages({...input,action:'score'}),buildDecomposeTreeMessages({...params,rewrite:true})]) {
    assert.doesNotMatch(JSON.stringify(messages),/NEVER_SCORE_THIS/);
  }
});
test('a numeric uplift cannot override lost constraints, new scope or speaker reversal',()=>{
  for (const [a,b] of [
    ['给我几个故事','给我几个故事，几个故事之间要有区别。'],['介绍一下小米。','介绍一下小米——是指谷物还是公司？'],['给我讲讲苹果。','给我讲讲苹果。你是指水果还是公司？'],['我该买哪个？','你的预算是多少？'],['只花500元','可以花1500元'],
    ['只想聊聊，先别给建议','给点建议吧'],['一次只问一个问题','连问几个问题'],
    ['我想聊聊','我想聊聊。验收标准如下'],['给我几个想法','请至少列出五个想法'],
  ]) assert.equal(assessRevision(a,b,'decision','zh').verdict,'review',a);
  assert.equal(assessRevision('Use 20 words in English','In English, use 20 words.','task','en').verdict,'useful');
  assert.equal(assessRevision('Hi!','Hi!','casual','en').verdict,'keep');
  assert.equal(assessRevision('Use 20 words in English','In English, use 20 words.','task','en').verdict,'useful');
  assert.equal(assessRevision('Hi!','Hi.','casual','en').verdict,'review');
  assert.equal(assessRevision('Is it true?','Is it true and why?','discussion','en',[],{benefit:'Ask for reasons',risk:'None'}).verdict,'useful');
  assert.equal(assessRevision('Hi','Hello','casual','en',[],{benefit:'',risk:''}).verdict,'review');
  assert.equal(assessRevision('Hi','Hello','casual','en',[],{risk:'没有改变意图，但添加了额外要求'}).verdict,'review');
  assert.ok(assessRevision('Hi','Hello','casual','en',[],{risk:'没有保留用户的真实语气'}).warnings.length);
});
