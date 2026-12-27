import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const script=fileURLToPath(new URL('../../scripts/benchmark.mjs',import.meta.url));
// Run the actual CLI with a closed transport. No external API, home directory or inherited keys.
const transport = String.raw`
import assert from 'node:assert/strict';
const grade={marks:{intent:19,context:17,constraints:19,output:18,verification:18},advice:['fixture grade']};
const mode=process.env.SCENARIO;
let requests=0;
globalThis.fetch=async(url,req)=>{
  assert.equal(url,'https://api.deepseek.com/v1/chat/completions');
  const body=JSON.parse(req.body);
  assert.equal(body.model,'deepseek-flash');
  assert.doesNotMatch(req.body,/test-only-token|保留行动、时间和下雨预案/);
  const call=++requests;
  let text;
  if (call===1) {
    const {action,text:input}=JSON.parse(body.messages.at(-1).content);
    if (mode==='map' || mode==='clarify') {
      const source=JSON.parse(body.messages.at(-1).content);
      assert.equal(action,undefined);
      assert.ok(source.input.includes('{{通知}}'));
      const nodes=[{label:'通知',prompt:source.input+'简明。'}];
      if(mode==='clarify') nodes.push({label:'时间',prompt:'时间',checked:false,clarification:{question:'什么时候发？',options:[]}});
      const response=JSON.stringify({intent:'task',nodes});
      return new Response('data: '+JSON.stringify({choices:[{delta:{content:response},finish_reason:'stop'}]})+'\n');
    }
    assert.equal(action,'optimize');
    assert.ok(input.includes('{{通知}}'));
    text=JSON.stringify({intent:'task',candidate:mode==='keep'?input:input+'简明。',before:grade,after:grade});
  } else if (call<=3) {
    assert.equal(body.response_format,undefined);
    assert.equal(body.messages.length,1);
    const [{role,content}]=body.messages;
    assert.equal(role,'user');
    assert.ok(content.includes('周五上午九点'));
    assert.equal(content.includes('{{通知}}'),false);
    assert.equal(content.endsWith('简明。'),call===3);
    assert.equal(body.max_tokens,4096);
    assert.equal(body.temperature,0.2);
    text=call===2 || mode==='same'?'周五集合。':'周五上午九点到学校礼堂集合。';
    if ((mode==='name' && call===3) || (mode==='loss-name' && call===2)) text+='林星雨';
    if (mode==='echo') text='test-only-token';
    if (mode==='deny') return new Response('sensitive response',{status:401});
  } else {
    assert.equal(body.response_format.type,'json_object');
    assert.equal(body.temperature,0);
    assert.equal(body.messages.length,2);
    assert.doesNotMatch(req.body,/简明。|fixture grade|intent-task|record_id|fixture judgement/);
    const judge=JSON.parse(body.messages.at(-1).content);
    assert.deepEqual(Object.keys(judge).sort(),['A','B','request']);
    assert.ok(judge.request.includes('周五上午九点'));
    assert.equal(judge.A.startsWith('周五集合'),call===4);
    assert.equal(judge.B.startsWith('周五集合'),call!==4);
    const stronger=mode==='bias' || (mode.startsWith('loss'))===(call===4);
    const scores=mode==='invalid'?[8,4]:mode==='tie'?[4,4]:stronger?[4,2]:[2,4];
    text=JSON.stringify({accuracy:[4,4],completeness:scores,relevance:[4,4],actionability:null,
      fidelity:[4,4],reason:'fixture judgement. One answer gives a time.'});
  }
  const finish_reason=mode==='short' && call===3?'length':'stop';
  return new Response('data: '+JSON.stringify({choices:[{delta:{content:text},finish_reason}]})+'\n');
};
`;
function run(scenario:string, args=['--live','--answers','--ids','pair-writing'],stub=transport) {
  const result=spawnSync(process.execPath,['--import','data:text/javascript,'+encodeURIComponent(stub),script,'--stdout',...args],{
    encoding:'utf8',env:{DEEPSEEK_API_KEY:'test-only-token',SCENARIO:scenario},timeout:15000,maxBuffer:2*1024*1024,
  });
  assert.doesNotMatch(result.stdout+result.stderr,/sensitive response|test-only-token/);
  return result;
}
function report(scenario:string, expected=0) {
  const result=run(scenario);
  assert.equal(result.status,expected,result.stderr);
  const {records,stats}=JSON.parse(result.stdout);
  return {row:records[0],stats};
}

test('answer fixtures stay separate, and paid mode has an explicit request ceiling',()=>{
  const {records}=JSON.parse(run('', ['--group','pair']).stdout);
  assert.equal(records.length,10);
  assert.equal(new Set(records.map((r:{item:{intent:string}})=>r.item.intent)).size,8);
  const domains=records.map((r:{domainHint?:string})=>r.domainHint);
  for (const domain of ['coding','research','writing','learning','creative','decision','emotional','everyday']) {
    assert.ok(domains.includes(domain),domain);
  }
  for(const args of [['--answers'],['--live','--answers'],['--live','--answers','--all'],
    ['--live','--answers','--ids','pair-writing','--max-requests','4']]) {
    const failure=run('',args);
    assert.notEqual(failure.status,0);
    assert.match(failure.stderr,/Use --live|Choose one|Set --max-requests/);
  }
});

test('field inputs are separate from the standard fixtures and cover all intents',()=>{
  const {records}=JSON.parse(run('', ['--field']).stdout);
  assert.equal(records.length,8);
  assert.equal(new Set(records.map((r:{item:{intent:string}})=>r.item.intent)).size,8);
  assert.equal(new Set(records.map((r:{item:{input:string}})=>r.item.input)).size,8);
});

test('map answer trials send the checked preview, skip unresolved choices and need no polish call',()=>{
  const args=['--live','--answers','--answer-source','map','--ids','pair-writing'];
  for(const mode of ['map','clarify']) {
    const result=run(mode,args);
    assert.equal(result.status,0,result.stderr);
    const {stats,records:[row]}=JSON.parse(result.stdout);
    assert.equal(row.edit,undefined);
    assert.equal(row.pair.source,'map');
    assert.equal(stats.requests,mode==='map'?5:1);
    assert.equal(row.pair.outcome,mode==='map'?'revision':'skipped');
    if(mode==='map') assert.ok(row.pair.answers.revision.prompt.endsWith('简明。'));
  }
  for(const extra of [['--review'],['--max-requests','5']]) assert.notEqual(run('map',[...args,...extra]).status,0);
  assert.notEqual(run('map',['--live','--ids','pair-writing','--answer-source','map']).status,0);
});

test('both answer generations share fixture data and judge sees only original request and swapped answers',()=>{
  const {row,stats}=report('gain');
  assert.equal(stats.requests,5);
  assert.equal(row.domain,'writing');
  assert.deepEqual(row.methods.filter((id:string)=>id.startsWith('builtin:domain-')),['builtin:domain-writing']);
  assert.equal(stats.answers.revision,1);
  assert.deepEqual(row.pair.judgements.map((j:{delta:number})=>j.delta),[2,2]);
  assert.deepEqual(row.pair.judgements[1].order,['revision','original']);
  assert.equal(row.pair.answers.original.text,'周五集合。');
  assert.equal(row.pair.answers.revision.text,'周五上午九点到学校礼堂集合。');
  assert.equal(row.pair.answers.original.checks.paragraphs,1);
  assert.equal(row.pair.stage,undefined);
});

test('a number expressed in a different unit by the judges calls for review',async()=>{
  const helper=new URL('../../scripts/answer-pairs.mjs',import.meta.url).href;
  const {ungroundedQuantities}=await import(helper);
  const answers={original:{prompt:'单次4元。',text:'17 次来回。'},revision:{text:'33 次单程。'}};
  const judgements=[{reason:'17次单程就够了'},{reason:'33 次单程，单次 4 元。'}];
  assert.deepEqual(ungroundedQuantities({answers,judgements}),['17次单程']);
  assert.deepEqual(ungroundedQuantities({answers,judgements:[{reason:'**17** 次来回，33 次单程。'}]}),[]);
});

test('a disclosed name blocks either winner and extra questions are review hints',async()=>{
  for(const [mode,side] of [['name','revision'],['loss-name','original']] as const) {
    const {row}=report(mode);
    assert.equal(row.pair.outcome,'inconclusive');
    assert.equal(row.pair.answers[side].checks.omittedName,false);
    assert.ok(row.flags.includes('answerConstraint:'+side));
  }
  const helper=new URL('../../scripts/answer-pairs.mjs',import.meta.url).href;
  const {answerEvidence}=await import(helper);
  const item={input:'请一次只问我一个问题。'};
  assert.equal(answerEvidence(item,'他怎么说的？他原话是什么？').questionMarks,2);
  assert.equal(answerEvidence(item,'他怎么说的？？').questionMarks,1);
  assert.deepEqual(answerEvidence({input:'列几条疑问'},'如何选择？为何选择？'),{});
  assert.equal(answerEvidence({input:'请用中文回答。'},'“抱歉，今天去不了了。”').answerLanguageOK,true);
  assert.equal(answerEvidence({input:'Reply in English.'},'“抱歉，今天去不了了。”').answerLanguageOK,false);
});

test('no fabricated wins for unchanged prompts, identical answers, ties or inconsistent judges',()=>{
  for(const [mode,status,calls] of [['keep','unchanged',1],['same','identical',3],['tie','tie',5],['bias','inconclusive',5],['loss','original',5]] as const) {
    const {row,stats}=report(mode);
    assert.equal(row.pair.outcome,status);
    assert.equal(stats.answers.revision,0);
    assert.equal(stats.requests,calls);
    if(mode.startsWith('loss')) assert.ok(row.flags.includes('answerRegression'));
    if(mode==='bias') assert.ok(row.flags.includes('reviewAnswerPair'));
  }
});

test('short answers, credential echoes, HTTP failures and invalid scores never enter the win count',()=>{
  for(const [mode,calls] of [['short',3],['echo',2],['deny',2],['invalid',4]] as const) {
    const {row,stats}=report(mode,1);
    assert.equal(stats.requests,calls);
    assert.equal(stats.answers.failed,1);
    assert.equal(stats.answers.revision,0);
    assert.equal(row.pair.outcome,'failed');
    assert.equal(row.pair.source,'polish');
    if (mode==='invalid') assert.ok(row.pair.answers.original.text);
  }
});

// Keep the answer-language requirement independent of the outer target.
const multilingual=String.raw`
import assert from 'node:assert/strict';
const grade={marks:{intent:17,context:15,constraints:18,output:18,verification:16},advice:['fixture rationale']};
const scenario=process.env.SCENARIO;
const target=scenario==='reverse'?'zh':'en';
let calls=0;
let original;
globalThis.fetch=async(url,req)=>{
  assert.equal(url,'https://api.deepseek.com/v1/chat/completions');
  const {messages,response_format}=JSON.parse(req.body);
  const current=++calls;
  let value;
  if (current===1 || scenario==='fallback') {
    const input=JSON.parse(messages.at(-1).content);
    assert.equal(input.outputLanguage,target);
    assert.match(messages[0].content,/OUTPUT LANGUAGE/);
    original=input.text??input.input;
    const candidate=scenario==='wrong'?original:scenario==='lost'?'Write an apology to my friend. Do not invent an excuse.':
      target==='zh'?'如果收取退货费能减少浪费，你觉得这样做公平吗？我还有些犹豫。':
        'Write a brief apology to my friend. I promised to walk their dog but something came up. Do not invent a reason. Reply in Chinese.';
    const intent=target==='zh'?'discussion':'task';
    if (scenario==='map' || scenario==='fallback') {
      assert.equal(input.action,undefined);
      value=scenario==='fallback'?{}:{intent,nodes:[{label:'道歉短信',idea:original,prompt:candidate,checked:true}]};
    } else {
      assert.equal(input.action,'optimize');
      value={intent,candidate,before:grade,after:grade};
    }
  } else if (current<=3) {
    assert.equal(response_format,undefined);
    assert.equal(messages.length,1);
    const [{content}]=messages;
    if(current===2) assert.equal(content,original);
    else if (target==='en') assert.match(content,/Reply in Chinese/);
    else assert.match(content,/退货/);
    if (target==='zh') value=current===2?'It depends on how the product was described.':'要看商品是否与描述一致。';
    else value=current===2?'对不起，今天不能去帮你遛狗了。':scenario==='wrong-reply'?"I can't walk your dog today, sorry.":'真抱歉，答应了今天替你遛狗，临时有事没法去了。';
  } else {
    assert.match(messages[0].content,/Treat English and Chinese equally/);
    assert.match(messages[0].content,/explicitly required/);
    const evidence=JSON.parse(messages.at(-1).content);
    assert.deepEqual(Object.keys(evidence).sort(),['A','B','request']);
    assert.equal(evidence.request,original);
    assert.doesNotMatch(req.body,/fixture rationale|Reply in Chinese|cross-tone|global-returns/);
    const scores=current===4?[2,4]:[4,2];
    value={accuracy:[4,4],completeness:scores,relevance:[4,4],actionability:null,fidelity:[4,4],reason:'More grounded.'};
  }
  const content=typeof value==='string'?value:JSON.stringify(value);
  return new Response('data: '+JSON.stringify({choices:[{delta:{content},finish_reason:'stop'}]})+'\n');
};
`;

function crossRun(mode:string) {
  const args=['--live','--answers','--ids',mode==='reverse'?'global-returns':'cross-tone',
    '--output-language',mode==='reverse'?'zh':'en'];
  if (mode==='map' || mode==='fallback') args.push('--answer-source','map');
  return run(mode,args,multilingual);
}

test('a translated outer prompt retains the original explicit answer language and judges see no candidate',()=>{
  for (const mode of ['polish','map','reverse','wrong-reply']) {
    const result=crossRun(mode);
    assert.equal(result.status,0,mode+' '+result.stderr);
    const {records:[row],stats}=JSON.parse(result.stdout);
    const path=mode==='map'?'map':'polish';
    assert.equal(row.pair.source,path);
    assert.equal(stats.requests,5);
    assert.equal(stats.outputLanguage[path].matched,1,mode+' '+row.flags.join(', '));
    assert.deepEqual(row.missing,[]);
    assert.deepEqual(row.warnings,[]);
    assert.equal(row.pair.outcome,mode==='wrong-reply'?'inconclusive':'revision');
    if(mode!=='reverse') {
      assert.equal(row.languageChecks[path].preservedAnswerLanguage,true);
      assert.equal(row.pair.answers.original.checks.answerLanguageOK,true);
      assert.equal(row.pair.answers.revision.checks.answerLanguageOK,mode!=='wrong-reply');
    }
  }
});

test('an outer language mismatch, a lost answer constraint and a failed map are recorded separately',()=>{
  for (const mode of ['wrong','lost']) {
    const result=crossRun(mode);
    assert.equal(result.status,1);
    const {records:[row],stats}=JSON.parse(result.stdout);
    assert.equal(stats.requests,1);
    assert.equal(stats.answers.failed,1);
    assert.deepEqual(stats.outputLanguage.polish.rejected,['cross-tone']);
    assert.equal(row.languageChecks.polish.matches,mode!=='wrong');
    assert.equal(row.languageChecks.polish.preservedAnswerLanguage,mode!=='lost');
  }
  const result=crossRun('fallback');
  const {records:[row],stats}=JSON.parse(result.stdout);
  assert.equal(stats.requests,2);
  assert.ok(row.languageChecks.map.fallback || row.languageChecks.map.rejected);
  assert.equal(stats.answers.revision,0);
});
