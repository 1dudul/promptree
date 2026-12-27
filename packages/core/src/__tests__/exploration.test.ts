import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allNodes, answerOnCanvas, assemblePromptFromTree, buildDecomposeTreeMessages,
  directionMessages, directionNodes, generateMap, readDirections, reconcileTree,
  type FeatureNode, type Intent,
} from '../index.js';

const input = '你觉得 AI 会取代程序员吗？';
const samples = [
  {label:'工作边界',prompt:'哪些工作的替代难度被低估了？'},
  {label:'反方证据',prompt:'哪些变化会让你推翻当前判断？'},
  {label:'个人选择',prompt:'想继续从事软件开发，哪些能力值得投入？'},
];
const base = {messages:[], sources:[], en:false, rewrite:false, existing:false};
const original = {label:'职业变化',prompt:input};
function example(intent: Intent, text = input, nodes: unknown[] = [original]) {
  return generateMap({...base,input:text,request:async()=>({text:JSON.stringify({intent,nodes,directions:samples})})});
}
const question = (label:string, text:string) => ({label,basis:'choice',checked:true,
  clarification:{question:text,options:['我想从零开始选','请比较我的候选项']}});

test('one map call separates optional angles from the actual message and original question',async()=>{
  const messages=buildDecomposeTreeMessages({rawInput:input,templateId:'feature'});
  const split=buildDecomposeTreeMessages({rawInput:input,templateId:'feature',rewrite:true});
  assert.ok(messages[0].content.includes('"directions"'));
  assert.ok(!split[0].content.includes('"directions"'));
  let calls=0;
  const {result}=await generateMap({...base,input,messages,request:async()=>{
    calls++;
    return {text:JSON.stringify({intent:'discussion',nodes:[original],directions:samples})};
  }});
  assert.equal(calls,1);
  assert.deepEqual(result.directions,samples);
  assert.equal(result.nodes.length,1);
  const draft={rawInput:input,nodes:result.nodes,intent:result.intent};
  assert.equal(assemblePromptFromTree(draft),input);
  const selection=directionNodes([result.directions![0], result.directions![2]]);
  result.nodes.push(...selection);
  assert.equal(new Set(selection.map(n=>n.id)).size,2);
  assert.ok(selection.every(n=>n.confirmedIdea && n.checked));
  assert.equal(assemblePromptFromTree(draft),[input,samples[0].prompt,samples[2].prompt].join('\n\n'));
  assert.deepEqual(readDirections(samples,result.nodes,input),[samples[1]]);
  const remapped=reconcileTree(result.nodes,[],{nodes:[result.nodes[0]],thinking:'',relations:[]});
  assert.ok(selection.every(node=>remapped.nodes.some(n=>n.prompt===node.prompt)));
});

test('one purpose question outranks downstream details and its answers stay off the prompt until chosen',async()=>{
  const goal='考虑更新办公设备';
  const {result}=await example('decision',goal,[{label:'买电脑',prompt:goal},
    question('用途','你先想解决哪个问题？'),question('预算','你的预算是多少？'),question('品牌','想买什么品牌？')]);
  const pending=allNodes(result.nodes).filter(n=>n.clarification);
  assert.equal(pending.length,1);
  assert.equal(pending[0].label,'用途');
  assert.equal(result.directions,undefined);
  assert.equal(assemblePromptFromTree({rawInput:goal,...result}),goal);
  assert.ok(answerOnCanvas({tree:result.nodes,relations:[]},pending[0].id,'请比较我的候选项'));
  const prompt=assemblePromptFromTree({rawInput:goal,...result});
  assert.match(prompt,/请比较我的候选项/);
  assert.doesNotMatch(prompt,/从零|用途|预算|品牌/);
});

test('a creative draft cannot silently add a second prohibition',async()=>{
  const input='写几个一分钟的小故事，不要对白。';
  for(const prompt of [input+'不写内心独白。','写几个一分钟的小故事，不要对白或旁白。','写几个一分钟的小故事。']) {
    const {result}=await example('creative',input,[{label:'故事',prompt}]);
    assert.equal(assemblePromptFromTree({rawInput:input,...result}),input);
  }
});

test('one missing prerequisite overrides model guesses and stays out of the prompt',async()=>{
  const input='讲讲小米。';
  const purpose={state:'missing',question:'指的是哪一种小米？',options:['我指的是谷物。','我指的是公司。']};
  const request=async()=>({text:JSON.stringify({intent:'knowledge',purpose,nodes:[{label:'种植',prompt:'介绍小米种植'}],directions:samples})});
  const {result}=await generateMap({...base,input,request});
  assert.equal(result.nodes[1].clarification?.question,purpose.question);
  assert.equal(result.directions,undefined);
  assert.equal(assemblePromptFromTree({rawInput:input,...result}),input);
  const answered=await generateMap({...base,input,request,answers:[purpose.options[0]]});
  assert.equal(answered.result.nodes.length,1);
});

test('the naming object is asked for only if missing, and never silently inferred',async()=>{
  for(const input of ['帮我起个名。','取几个名字吧','Suggest a name.']) {
    const {result}=await example('creative', input, [{label:'婴儿',prompt:'给孩子取名'}]);
    assert.match(result.nodes[1].clarification!.question,/取名|naming/);
    assert.equal(result.directions,undefined);
    assert.equal(assemblePromptFromTree({rawInput:input,...result}),input);
  }
  const {result}=await example('creative','给小猫起个名');
  assert.equal(result.nodes.some(n=>!!n.clarification),false);
});

test('a purchase is not a request for a shopping list or for device specifications',async()=>{
  const terminal = question('用途','电脑拿来干什么？');
  const request = async()=>({text:JSON.stringify({intent:'decision',
    purpose:{state:'unclear',options:['编程','绘图','文书']},
    nodes:[{label:'推荐',prompt:'先给我推荐几款。'},terminal]})});
  for(const goal of ['我想买一台电脑。','打算买台相机','I am planning to buy a bike.']) {
    const {result}=await generateMap({...base,input:goal,request});
    assert.equal(assemblePromptFromTree({rawInput:goal,...result}),goal);
    assert.ok(result.nodes[1].clarification?.options.some(s=>/判断|whether/.test(s)));
    assert.ok(result.nodes[1].clarification?.options.some(s=>/推荐|Recommend/.test(s)));
    assert.equal(result.nodes[1].checked,false);
  }
  const missing=await generateMap({...base,input:'我想买台电脑。',request:async()=>({text:JSON.stringify({
    intent:'decision',purpose:{state:'missing',question:'你有多少预算？'},nodes:[terminal]})})});
  assert.match(missing.result.nodes[1].clarification!.question,/帮你做什么/);
  for(const parameters of [{input:'我想买电脑，请推荐一台'},{existing:true},{answers:['我想先看推荐']},
    {sources:[{title:'候选',text:'电脑A'}]}]) {
    const {result}=await generateMap({...base,input:'我想买电脑',request,...parameters});
    assert.equal(result.nodes[0].label,'推荐');
  }
});

test('purpose options generalize across goals and cannot silently commit the user',async()=>{
  const goal='我们团队想做一个读书应用。';
  const options=['帮我验证需求','帮我梳理使用场景','制定原型计划'];
  const {result}=await generateMap({...base,input:goal,request:async()=>({text:JSON.stringify({
    intent:'task',purpose:{state:'unclear',options},nodes:[{label:'界面设计',prompt:'先做界面设计'}],
  })})});
  assert.deepEqual(result.nodes[1].clarification?.options,options);
  assert.doesNotMatch(assemblePromptFromTree({rawInput:goal,...result}),/界面设计|验证需求|使用场景|原型计划/);
});

test('discard questions echoed by a provider and leave greetings and disclosures alone',async()=>{
  for (const [intent,goal] of [['casual','在吗？'],['emotional','我有点失落，只想说说']] as const) {
    const {result}=await example(intent,goal,[{label:'原话',prompt:goal},question('问题','想和我分享一下吗？')]);
    assert.equal(result.nodes.length,1);
    assert.equal(result.directions,undefined);
    assert.equal(assemblePromptFromTree({rawInput:goal,...result}),goal);
  }
  const {result}=await example('discussion',input,[question('观点',input)]);
  assert.equal(result.nodes.length,1);
  assert.equal(result.nodes[0].prompt,input);
  assert.equal(result.nodes[0].clarification,undefined);
});

test('invalid, duplicate, previously dismissed and templated suggestions cannot become branches',()=>{
  const list = [null, {label:'A'}, {label:'问题',prompt:input}, {label:'变量',prompt:'我对 {{秘密}} 有什么看法？'},
    ...samples, {label:'不同标题',prompt:'哪些工作的替代难度被低估了?'},
    {label:'近似',prompt:'有哪些工作的替代难度被低估了？'},
    {label:'工作边界',prompt:'完全不同'}, {label:'不完整',prompt:'x'.repeat(241)}];
  assert.deepEqual(readDirections(list,[],input,[samples[1].prompt]),[samples[0],samples[2]]);
  assert.deepEqual(readDirections('broken',[],input),[]);
});

test('manual refresh shares only included prompts and expressly approved context',()=>{
  const [node,locked,hidden,child] = directionNodes([...samples,{label:'隐藏',prompt:'敏感子节点'}]);
  hidden.checked=false;
  locked.decision='locked';
  locked.children=[child];
  node.evidence={title:'private.pdf',quote:'private material'};
  const s={tree:[node,locked,hidden] as FeatureNode[],intent:'discussion' as const};
  const first=directionMessages(s,false)!;
  assert.deepEqual(JSON.parse(first[1].content),{intent:s.intent,selected:[node.prompt]});
  const context = {preferences:['保留原来的口吻']};
  const second=directionMessages(s,false,context,1)!;
  assert.deepEqual(JSON.parse(second[1].content).personalContext,context);
  assert.ok(!second[0].content.includes(context.preferences[0]));
  assert.ok(!second[0].content.includes(node.prompt));
  assert.equal(directionMessages({tree:[locked,hidden]},false),undefined);
  node.prompt='A'.repeat(24001);
  assert.throws(()=>directionMessages(s,false));
});
