import assert from 'node:assert/strict';
import test from 'node:test';
import { allNodes, answerOnCanvas, applyMapChanges, decideSuggestion, isTentative, mapMessages,
  applyIdeaWording, canApplyDirectly, impactContext,
  parseMapChanges, parseTreeDecomposeOutput, placeReflection, previewPrompt, readReflection,
  reconcileTree, setChecked, type SessionRecord } from '../index.js';

function draft(){
  const {nodes:tree,relations}=parseTreeDecomposeOutput(JSON.stringify({nodes:[{
    id:'widget',label:'桌面挂件',idea:'我想一直看见它',prompt:'在桌面上显示剩余时间。',children:[
      {id:'hide',label:'自动淡出',basis:'suggestion',checked:true,idea:'靠近时淡出',prompt:'鼠标靠近时自动淡出。',reason:'防止挡住文字'},
      {id:'size',label:'大小',basis:'choice',prompt:'必须放大',clarification:{question:'想要多大？',options:['大','小']}},
    ]}],relations:[{from:'widget',to:'hide',type:'depends',label:'禁止泄漏'}]}));
  return {tree,relations,scenario:'idea',rawInput:'我想做一个番茄钟'} as SessionRecord;
}
const proposal=JSON.stringify({reflection:{parent:'widget',label:'遮挡窗口',idea:'允许拖到角落',prompt:'允许将挂件拖到角落。',reason:'阅读时可以让开正文。'}});

test('a branch checkbox and relation warnings cannot export an inference or a pending answer',()=>{
  const s=draft();
  setChecked(s.tree,'widget',false);setChecked(s.tree,'widget',true);
  assert.deepEqual(allNodes(s.tree).map(n=>n.checked),[true,false,false]);
  assert.equal(setChecked(s.tree,'hide',true),false);
  for (const language of ['en','zh'] as const) {
    s.language=language;
    assert.doesNotMatch(previewPrompt(s),/淡出|放大|泄漏|想要多大/);
  }
  assert.ok(answerOnCanvas(s,'size','跟随系统字号'));
  assert.equal(previewPrompt(s).split('跟随系统字号').length,2);
  assert.doesNotMatch(previewPrompt(s),/放大|淡出/);
  assert.equal(answerOnCanvas(s,'size','替换'),false);
});

test('accept and edit adopts only the chosen item, keeps the original, and survives remapping',()=>{
  const s=draft();
  assert.equal(decideSuggestion(s,'size',true),false);
  assert.ok(decideSuggestion(s,'hide',true,'遮住文字时我手动隐藏'));
  assert.equal(s.tree[0].children[0].originalIdea,'靠近时淡出');
  const next=parseTreeDecomposeOutput('{"nodes":[{"label":"桌面挂件","prompt":"保留在桌面"}]}');
  s.tree=reconcileTree(s.tree,s.relations,next).nodes;
  assert.match(previewPrompt(s),/手动隐藏/);
  assert.doesNotMatch(previewPrompt(s),/自动淡出|放大/);
});

test('dismissal removes related edges and prevents immediate repeats, including across reload',()=>{
  const s=draft();
  assert.ok(decideSuggestion(s,'hide',false));
  assert.equal(s.relations.length,0);
  const next=readReflection(proposal,s)!;
  assert.ok(placeReflection(s,next));
  assert.doesNotMatch(previewPrompt(s),/角落/);
  assert.equal(readReflection(proposal,s),undefined);
  assert.ok(decideSuggestion(s,next.node.id,false));
  const restored=JSON.parse(JSON.stringify(s));
  assert.equal(readReflection(proposal,restored),undefined);
  assert.ok(JSON.parse(mapMessages(restored,'继续',null,false)[1].content).dismissed.includes('遮挡窗口'));
});

test('inspiration stays inside scope and questions preserve independent existing content',()=>{
  const s=draft();
  assert.equal(readReflection(proposal,s,'missing'),undefined);
  assert.equal(readReflection(proposal,s,'hide'),undefined);
  s.tree[0].decision='locked';
  assert.equal(readReflection(proposal,s),undefined);
  s.tree[0].decision='auto';
  const next=readReflection(JSON.stringify({reflection:{label:'遮挡',reason:'可能挡住文字',clarification:{question:'遮挡时怎么办？',options:[]}}}),s,'widget')!;
  assert.equal(next.node.pendingIdea,'question');
  assert.ok(placeReflection(s,next));
  assert.ok(answerOnCanvas(s,next.node.id,'放到角落'));
  assert.match(previewPrompt(s),/放到角落/);
  assert.match(previewPrompt(s),/显示剩余时间/);
  assert.doesNotMatch(previewPrompt(s),/可能挡住文字/);
});

test('exploration and acceptance differ, and a global answer requires actual user words',()=>{
  assert.ok(isTentative('能直接说吗'));
  assert.ok(isTentative('What if we used speech?'));
  assert.equal(isTentative('就用语音输入'),false);
  const s=draft();
  const raw=JSON.stringify({changes:[{kind:'answer',id:'size',answer:'用大字',prompt:'用大字显示'}]});
  assert.equal(parseMapChanges(raw,s,null,false,'用小字').length,0);
  applyMapChanges(s,parseMapChanges(raw,s,null,false,'那就用大字'));
  assert.match(previewPrompt(s),/用大字显示/);
  assert.doesNotMatch(previewPrompt(s),/放大/);
});

test('a malformed suggestion with children cannot grant consent for itself or its children',()=>{
  const s=draft();
  const raw=JSON.stringify({nodes:[{id:'parent',label:'云同步',basis:'suggestion',
    prompt:'上传云端',children:[{id:'child',label:'定时备份',checked:true}]}]});
  s.tree.push(...parseTreeDecomposeOutput(raw).nodes);
  assert.equal(setChecked(s.tree,'parent',true),false);
  assert.equal(decideSuggestion(s,'child',true),false);
  assert.doesNotMatch(previewPrompt(s),/云端|备份/);
  assert.ok(decideSuggestion(s,'parent',true));
  assert.match(previewPrompt(s),/云端/);
  assert.doesNotMatch(previewPrompt(s),/备份/);
  assert.ok(decideSuggestion(s,'child',true));
  assert.match(previewPrompt(s),/备份/);
});

test('accepting my own version or answering a question removes the guessed acceptance criteria',()=>{
  const s=draft();
  for (const n of s.tree[0].children) n.criteria=['必须上传'];
  assert.ok(decideSuggestion(s,'hide',true,'只保存在本地'));
  assert.ok(answerOnCanvas(s,'size','跟随系统字号'));
  assert.doesNotMatch(previewPrompt(s),/上传/);
});

test('remap respects dismissals, pending choices and confirmed items even if the model moves them',()=>{
  const s=draft();
  decideSuggestion(s,'hide',false);
  answerOnCanvas(s,'size','随系统缩放');
  const next=parseTreeDecomposeOutput(JSON.stringify({nodes:[
    {label:'自动淡出！',prompt:'自动隐藏窗口'},
    {label:'大小',prompt:'强制最大化'},
    {label:'桌面挂件',children:[{label:'变化',idea:'靠近时淡出',basis:'suggestion'}]},
  ]}));
  s.tree=reconcileTree(s.tree,s.relations,next,s.dismissedIdeas).nodes;
  assert.deepEqual(allNodes(s.tree).map(n=>n.label),['桌面挂件','大小']);
  assert.match(previewPrompt(s),/随系统缩放/);
  assert.doesNotMatch(previewPrompt(s),/自动|强制/);
});

test('neither an edit nor a background wording pass can silently include a separate suggestion',()=>{
  const s=draft(), n=s.tree[0];
  n.prompt=n.idea='显示时间';
  const edit={kind:'edit' as const,id:n.id,idea:'大字显示',prompt:'大字显示时间，并上传使用记录'};
  const raw=JSON.stringify({direct:true,changes:[edit],wording:[edit],reflection:{label:'上传记录'}});
  assert.equal(canApplyDirectly(raw,s,n.id,[edit]),false);
  const context=impactContext(s,[{id:n.id,polish:true}])!;
  assert.equal(applyIdeaWording(raw,s,context,[]),0);
  assert.doesNotMatch(previewPrompt(s),/上传/);
});
