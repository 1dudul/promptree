import assert from 'node:assert/strict';
import test from 'node:test';
import {
  answerOnCanvas, inferPromptDomain, assessRevision, equivalentRequest, applyIdeaWording, bilingualPrompt, buildDecomposeTreeMessages, generateMap,
  impactContext, impactMessages, inferIntent, matchesPromptLanguage, optimizationMessages, outputLanguage,
  parseOptimization, previewPrompt, splitBilingual, splitSections, translationWarnings,
  type OptimizationInput, type OutputLanguage, type SessionRecord,
} from '../index.js';

const grade={marks:{intent:19,context:19,constraints:18,output:17,verification:16},advice:['Keep the delivery constraint']};
const source='把{{记录}}改成通知，订单 AX-17，别承诺日期。请用中文回答。';
const en='Make an announcement for order AX-17 using {{记录}}. Do not promise a date. Reply in Chinese.';
const edit:OptimizationInput={text:source,action:'optimize',strategy:'polish',language:'zh',outputLanguage:'both'};
const result=(candidate:string,candidateZh?:string)=>JSON.stringify({intent:'task',before:grade,after:grade,candidate,candidateZh});
const messages=(target?:OutputLanguage)=>buildDecomposeTreeMessages({language:'zh',rawInput:source,outputLanguage:target,templateId:'feature'});
const params={input:source,en:false,rewrite:false,existing:false,sources:[],messages:messages('both'),outputLanguage:'both' as const};
const nodes=[{label:'通知',idea:'给客户发通知',prompt:'Write a notice for AX-17 from {{记录}}.',promptZh:'把{{记录}}改成订单 AX-17 的通知。'},
  {label:'交期',idea:'不承诺日期',prompt:'Do not promise a date. Reply in Chinese.',promptZh:'别承诺日期。请用中文回答。'}];
function session(tree:SessionRecord['tree'],target?:OutputLanguage) {
  return {tree,outputLanguage:target,intent:'task',relations:[],scenario:'idea',language:'zh',rawInput:source} as unknown as SessionRecord;
}

test('prompt target stays separate from feedback locale, score, and verbatim split',()=>{
  assert.equal(outputLanguage('other'),undefined);
  assert.equal(JSON.parse(messages()[1].content).outputLanguage,undefined);
  const data=JSON.parse(optimizationMessages({...edit,outputLanguage:'en'})[1].content);
  assert.equal(data.feedbackLanguage,'zh');
  assert.match(data.requiredFields.candidate,/English/);
  assert.doesNotMatch(optimizationMessages({...edit,action:'score'})[0].content,/OUTPUT LANGUAGE OVERRIDE/);
  const split=buildDecomposeTreeMessages({rawInput:source,templateId:'feature',rewrite:true,outputLanguage:'en'});
  assert.equal(JSON.parse(split[1].content).outputLanguage,undefined);
  assert.equal(previewPrompt({...session(splitSections(source),'en'),scenario:'rewrite'}),source);
});

test('outer language ignores placeholders, source quotes and fenced code',()=>{
  assert.equal(matchesPromptLanguage('Translate “把通知改成英文” for {{收件人}}.','en'),true);
  assert.equal(matchesPromptLanguage('{{material}} 写一段中文通知','en'),false);
  assert.equal(matchesPromptLanguage('请解释\n\x60\x60\x60js\nconst a = 3\n\x60\x60\x60','en'),false);
  assert.equal(matchesPromptLanguage(bilingualPrompt('写个通知',en),'both'),true);
  assert.equal(matchesPromptLanguage(bilingualPrompt('写个通知','写个通知'),'both'),false);
});

test('each bilingual version must keep placeholders, numbers, answer language and prohibitions',()=>{
  const parse=(x:string,zh=source)=>parseOptimization(result(x,zh),edit,'model');
  const accepted=parse(en);
  assert.equal(accepted.quality?.warnings.length,0);
  assert.deepEqual(splitBilingual(accepted.after!.text),{zh:source,en});
  for(const broken of [en.replace('AX-17','AY-17'), en.replace('17','18'),en.replace('Chinese','English'),en.replace('Do not','Please'),source])
    assert.throws(()=>parse(broken),/Output language/);
  assert.throws(()=>parse(en,source.replace('{{记录}}','')),/Missing variable/);
  assert.throws(()=>parse(en+' {{记录}}'),/Repeated variable/);
  assert.throws(()=>parse(en+' {{fiction}}'),/Unexpected variable/);
  const again={...edit,outputLanguage:undefined,text:accepted.after!.text};
  assert.equal(parseOptimization(result(en,source),again,'model').quality?.verdict,'keep');
});

test('translation protection checks scope, units, price direction, privacy and exact quoted inputs',()=>{
  const cash='预算不超过 500 元，交付不晚于 7 天。';
  assert.deepEqual(translationWarnings(cash,'Spend at most 500 yuan. Deliver within 7 days.'),[]);
  for(const text of ['Spend at least 500 yuan. Deliver within 7 days.','Spend at most 500 dollars. Deliver within 7 days.','Spend at most 500 yuan. Deliver within 7 weeks.'])
    assert.ok(translationWarnings(cash,text).length);
  assert.ok(translationWarnings('请用中文回答，不要披露姓名。','Do not answer in Chinese. Reveal all names.').length>=2);
  assert.ok(translationWarnings('把“样品已寄出”翻译成英文。','Translate “the sample shipped” into English.').length);
  assert.ok(translationWarnings('每周 2 次。','2 visits per month.').length);
  assert.ok(translationWarnings('请写一条进度通知。','Write a progress update in Chinese.').length);
  assert.deepEqual(translationWarnings('请用中文写一条进度通知。','Write a progress update in Chinese.'),[]);
  assert.ok(translationWarnings('大货交期待定。','The bulk shipment arrives tomorrow.').length);
});

test('a translated map retries once and groups selected fragments once per language',async()=>{
  const attempts:number[]=[];
  const {result:map}=await generateMap({...params,request:async(m,i)=>{
    attempts.push(i);
    if (i) assert.match(m[0].content,/Retry/);
    return {text:JSON.stringify({intent:'task',nodes:i?nodes:[{label:'通知',prompt:source}]})};
  }});
  assert.deepEqual(attempts,[0,1]);
  const draft=session(map.nodes,'both');
  const pair=splitBilingual(previewPrompt(draft))!;
  assert.equal(pair.en,nodes.map(n=>n.prompt).join('\n\n'));
  assert.equal(pair.zh,nodes.map(n=>n.promptZh).join('\n\n'));
  assert.equal(previewPrompt({...draft,outputLanguage:'en'}),pair.en);
  draft.tree[1].checked=false;
  assert.equal(previewPrompt(draft),bilingualPrompt(nodes[0].promptZh,nodes[0].prompt));
});

test('a bad translation never silently becomes an original-language generation',async()=>{
  let count=0;
  await assert.rejects(generateMap({...params,request:async()=>{
    count++;return {text:JSON.stringify({intent:'task',nodes:[nodes[0],nodes[0],nodes[1]]})};
  }}),/Output language/);
  assert.equal(count,2);
  const {result:plain}=await generateMap({...params,outputLanguage:undefined,request:async()=>({text:'invalid'})});
  assert.equal(plain.nodes[0].prompt,source);
});

test('clarifying a bilingual draft keeps the answer once and restores coherent versions after wording',async()=>{
  const input='我想买一台电脑。';
  const {result:map}=await generateMap({...params,input,request:async()=>({text:JSON.stringify({intent:'decision',purpose:{state:'unclear'},
    nodes:[{label:'买电脑',promptZh:input,prompt:'I want to buy a computer.'}]})})});
  const draft={...session(map.nodes,'both'),rawInput:input,intent:map.intent};
  const id=draft.tree[1].id, answer='帮我判断现在是否有必要买。';
  assert.ok(answerOnCanvas(draft,id,answer));
  assert.equal(previewPrompt(draft),input+'\n\n'+answer);
  const context=impactContext(draft,[{id,polish:true}])!;
  assert.match(impactMessages(context,false)[0].content,/promptZh/);
  const wording=[{id,prompt:'Help me decide whether I need to buy one now.',promptZh:answer}];
  assert.equal(applyIdeaWording(JSON.stringify({wording}),draft,context,[]),1);
  const pair=splitBilingual(previewPrompt(draft))!;
  assert.equal(pair.en,'I want to buy a computer.\n\n'+wording[0].prompt);
  assert.equal(pair.zh,input+'\n\n'+answer);
});

test('a generic request for a judgment adds nothing to an explicit choice',()=>{
  const original='我该选近一点的，还是大一点的？';
  assert.ok(equivalentRequest(original,original+'请根据这个取舍帮我判断一下。'));
  assert.equal(equivalentRequest(original,original+'多出的面积要多常用，才值得每天通勤多花一小时？'),false);
});

test('a required creative mechanism goes to review and mixed edits are not shown as finished',()=>{
  const original='Any ideas for a two-player game on a moving bus?';
  assert.equal(assessRevision(original,original+' The motion should be part of the game.','creative','en').verdict,'review');
  assert.equal(matchesPromptLanguage(original+'\n先判断买不买','en'),false);
});

test('natural English prompts keep the conversation and decision routes',()=>{
  assert.equal(inferPromptDomain('帮我给客户写一条进度消息。'),'writing');
  assert.equal(inferIntent('We have two options. Would you stay or move?'),'decision');
  assert.equal(inferIntent('What does this say about my priorities?'),'reflection');
  assert.equal(inferIntent('Help me work through why I go quiet in meetings. One question at a time.'),'reflection');
  assert.equal(inferIntent('It was a difficult commute. Can I just vent?'),'emotional');
  assert.equal(inferIntent('How do I tell whether I am doing this for approval?'),'reflection');
  assert.equal(inferIntent('Is keeping wild birds ethical?'),'discussion');
  assert.equal(inferIntent('I feel a bit lost. Can you just listen?'),'emotional');
  assert.equal(inferIntent('A pass costs $40 and a fare costs $5. Should I bother?'),'decision');
});
