import assert from 'node:assert/strict';
import test from 'node:test';
import { allNodes, compatibleModel, createDefaultCheapModel, generateMap, LlmClient,
  reconcileTree, suggestSearch, validateTree } from '../index.js';

const config = {...createDefaultCheapModel(),model:'deepseek-chat',apiKey:'fixture'};
const goal = '完成25年电赛E题';
const defaults = {
  messages:[{role:'system' as const,content:'Map as JSON'}],input:goal,
  sources:[],en:false,rewrite:false,existing:false,
};
const reply = (body:unknown) => async()=>({text:JSON.stringify(body)});

test('official DeepSeek search sends only the reviewed query and returns usable excerpts', async()=>{
  const query=suggestSearch(goal);
  assert.equal(query,'2025年 全国大学生电子设计竞赛 E题 赛题原文 PDF');
  let calls=0;
  const client=new LlmClient({requestStream:async()=>assert.fail(),requestJson:async req=>{
    calls++;
    assert.equal(req.url,'https://api.deepseek.com/tools/search');
    assert.deepEqual(JSON.parse(req.body!),{query,count:6});
    return {status:200,text:JSON.stringify({results:[{url:'javascript:void(0)',summary:'drop'},
      {url:'https://example.org/e',title:'E',summary:' task '}]})};
  }});
  const other={...config,baseUrl:'https://example.org/v1'};
  assert.equal(compatibleModel(other),'deepseek-chat');
  assert.equal(compatibleModel(config),'deepseek-flash');
  await assert.rejects(client.search(other,query));
  await assert.rejects(client.search(config,' '));
  assert.deepEqual(await client.search(config,query),[{title:'E',url:'https://example.org/e',text:'task'}]);
  assert.equal(calls,1);
});

test('stream requests JSON, respects finish reasons and reports upstream errors outside IPC callbacks',async()=>{
  let failed=false;
  const client=new LlmClient({requestJson:async()=>assert.fail(),requestStream:async(req,line)=>{
    const body=JSON.parse(req.body!);
    assert.equal(body.model,'deepseek-flash');
    assert.equal(body.response_format.type,'json_object');
    assert.doesNotThrow(()=>line(failed?'data: {"error":{}}':'data: {"choices":[{"delta":{"content":"partial"},"finish_reason":"length"}]}'));
  }});
  let reason='';
  const read=()=>client.stream(config,[],{onChunk:()=>{},jsonObject:true,onFinishReason:r=>{reason=r;}});
  assert.equal(await read(),'partial');
  assert.equal(reason,'length');
  failed=true;
  await assert.rejects(read(),/Stream error/);
});

test('a truncated but parseable response gets one retry, then an alternative tree shape is accepted',async()=>{
  const {result}=await generateMap({...defaults,request:async(messages,attempt)=>{
    if (!attempt) return {text:'{"nodes":["incomplete"]}',reason:'length'};
    assert.match(messages[0].content,/Retry/);
    return {text:'{"root":{"children":[{"label":"明确交付目标"}]}}'};
  }});
  assert.equal(result.nodes[1].label,'明确交付目标');
  assert.match(result.nodes[0].clarification!.question,/PDF/);
});

test('bad data preserves the goal or the existing map and a rejection is never retried',async()=>{
  let tries=0;
  const request=async()=>{tries++;return {text:'{}'};};
  const {result,notice}=await generateMap({...defaults,request});
  assert.equal(tries,2);
  assert.match(notice,/本地/);
  assert.equal(result.nodes[0].prompt,goal);
  await assert.rejects(generateMap({...defaults,existing:true,request}),/保留原图/);
  assert.equal(tries,4);
  await assert.rejects(generateMap({...defaults,request:async()=>{tries++;return {text:'',reason:'refusal'};}}));
  assert.equal(tries,5);
});

test('questions alone create editable leaves, with a checked root even for an all-choice response',async()=>{
  for (const text of ['请提供赛题原文？','{"questions":["请提供赛题原文？"]}',
    '{"nodes":[{"label":"资料","clarification":{"question":"请提供赛题原文？","options":[]}}]}']) {
    const {result}=await generateMap({...defaults,request:async()=>({text})});
    assert.equal(result.nodes[0].prompt,goal);
    assert.equal(result.nodes[0].checked,true);
    assert.equal(result.nodes[1].clarification?.question,'请提供赛题原文？');
    assert.equal(result.nodes[1].checked,false);
  }
});

test('verified source snippets tolerate PDF whitespace and formula units, never fabricated citations',async()=>{
  const sources=[{title:'E · 1',text:'瞄 准\n装置 2s；t\\leq20\\,\\mathrm{s}'}];
  const nodes=[{label:'瞄准',prompt:'2秒',evidence:{source:'S1',quote:'瞄准装置',url:'https://wrong.org'}},
    {label:'行驶',prompt:'20 秒',evidence:{source:'S1',quote:'并不存在的段落'}},
    {label:'已确认',prompt:'30秒'}];
  const {result}=await generateMap({...defaults,sources,answers:['30s'],request:reply({nodes})});
  assert.equal(result.nodes.length,3);
  assert.ok(result.nodes.every(n=>n.checked && !n.clarification));
  assert.deepEqual(result.nodes[0].evidence,{title:'E · 1',quote:'瞄准装置',url:undefined});
  assert.equal(result.nodes[1].evidence,undefined);
  const web=await generateMap({...defaults,sources:[{...sources[0],url:'https://example.org/e'}],request:reply(nodes)});
  assert.match(web.result.nodes[0].clarification!.question,/摘要/);
  assert.doesNotMatch(web.result.nodes[0].clarification!.question,/开启联网/);
  assert.equal(web.result.nodes.find(n=>n.label==='已确认')?.checked,false);
});

test('contest choices stay optional and generated prerequisites do not block mandatory work',async()=>{
  const sources=[{title:'PDF',text:'基本要求与发挥部分'}];
  const request=reply({nodes:[{label:'基本要求',id:'basic'},
    {label:'发挥部分',id:'extra',children:[{label:'选做',id:'part'}]},
    {label:'A',id:'a'},{label:'B',id:'b'}],relations:[
      {from:'basic',to:'part',type:'depends'}, {from:'part',to:'basic',type:'depends'},
      {from:'a',to:'b',type:'depends'},{from:'b',to:'a',type:'depends'}]});
  const {result}=await generateMap({...defaults,sources,request});
  assert.equal(allNodes(result.nodes).filter(n=>!n.checked && !n.clarification).length,2);
  assert.equal(result.relations.length,1);
  assert.deepEqual(validateTree(result.nodes,result.relations),[]);
  const chosen=await generateMap({...defaults,sources,request,answers:['包含发挥部分']});
  assert.ok(allNodes(chosen.result.nodes).every(n=>n.checked));
});

test('remapping an answered choice retains its answer and selection',async()=>{
  const {result}=await generateMap({...defaults,input:'写报告',request:reply(['范围'])});
  const previous={...result.nodes[0],prompt:'基本要求',clarification:{question:'范围？',multiple:false,
    options:[],answer:'基本要求',status:'answered' as const}};
  result.nodes[0].checked=false;
  const updated=reconcileTree([previous],[],result);
  assert.equal(updated.nodes[0].checked,true);
  assert.equal(updated.nodes[0].prompt,'基本要求');
});

test('a flat list of child ids becomes a real hierarchy with no duplicate labels or circular parentage',async()=>{
  const request=reply({nodes:[{id:'n1',label:'基本要求',children:['n2','n2','n9']},
    {id:'n2',label:'第一项',children:['n1']},{id:'n3',label:'完成发挥部分测试',children:['n2']}]});
  const {result}=await generateMap({...defaults,request,sources:[{title:'文档',text:'基本要求'}]});
  assert.deepEqual(allNodes(result.nodes).map(n=>n.label),['基本要求','第一项','完成发挥部分测试','交付形式']);
  assert.equal(result.nodes[0].children[0].id,'n2');
  assert.equal(result.nodes[1].checked,false);
  assert.equal(result.nodes[2].clarification?.status,'pending');
});

test('deliverable choices are not duplicated as instructions to clarify the task',async()=>{
  const request=reply({nodes:[{label:'明确交付物',children:[{label:'题面解读',checked:false},{label:'报告提纲',checked:false}]},
    {label:'确认E题原文',prompt:'提供完整题面',evidence:{source:'S1',quote:'2025 E题 公开题名'}}]});
  const {result}=await generateMap({...defaults,request,sources:[{title:'list',text:'2025 E题 公开题名',url:'https://example.org'}]});
  assert.equal(result.nodes.length,3);
  assert.match(result.nodes[1].prompt,/候选赛题/);
  assert.deepEqual(result.nodes.at(-1)?.clarification?.options,['题面解读','报告提纲']);
});
