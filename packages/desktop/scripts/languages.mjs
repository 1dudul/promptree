// Run after building the app, with an optional packaged executable as argument.
// All requests use a loopback fixture. Copies stay in the Electron test process.
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {createServer} from 'node:http';
import {tmpdir} from 'node:os';
import {basename, dirname, join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {_electron} from 'playwright-core';
import electron from 'electron';

const idea='为 {{topic}} 写一封邀请函，语气友好。';
const nodes=[
  {label:'邀请函',idea:'活动邀请',promptZh:'为 {{topic}} 写一封邀请函。',prompt:'Write an invitation for {{topic}}.'},
  {label:'语气',idea:'友好',promptZh:'语气友好。',prompt:'Use a friendly tone.'},
];
const source='给 {{guest}} 写一封简短的感谢信。';
const english='Write a short thank-you note to {{guest}}.';
const revised='Write a brief thank-you note to {{guest}}.';
const chinese='请给 {{guest}} 写一封简短的感谢信。';
const pair=(zh,en)=>'[中文]\n'+zh+'\n\n[English]\n'+en;
const mapZh=nodes.map(n=>n.promptZh).join('\n\n');
const mapEn=nodes.map(n=>n.prompt).join('\n\n');
const grade={marks:{intent:19,context:19,constraints:19,output:19,verification:19},advice:['保留收件人变量。']};
const requests=[];
const errors=[];
const server=createServer(async(req,res)=>{
  try {
    let raw='';
    for await(const chunk of req) raw+=chunk;
    const {messages,model}=JSON.parse(raw);
    assert.equal(model,'language-fixture');
    const text=messages.at(-1).content;
    const payload=messages.length===1 ? {trial:text} : JSON.parse(text);
    requests.push(payload);
    let reply;
    if (payload.trial) {
      reply='Trial answer';
    } else if (payload.input===idea) {
      assert.match(messages[0].content,/promptZh/);
      reply={intent:'task',purpose:{state:'clear'},nodes};
    } else {
      assert.equal(payload.action,'optimize');
      const both=payload.outputLanguage==='both';
      if (both) assert.match(messages[0].content,/candidateZh/);
      reply={intent:'task',before:grade,after:grade,reason:'保持原意。',quality:{benefit:'表达更自然。',risk:''},
        candidate:both?revised:english,...(both && {candidateZh:chinese})};
    }
    const content=typeof reply==='string'?reply:JSON.stringify(reply);
    res.writeHead(200,{'content-type':'text/event-stream'});
    res.end('data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\ndata: [DONE]\n\n');
  } catch (error) {
    errors.push(error.message);
    res.writeHead(400).end('Unexpected test request');
  }
});

const temp=mkdtempSync(join(tmpdir(),'promptree-languages-'));
const env={...process.env,HOME:temp,USERPROFILE:temp};
delete env.ELECTRON_RUN_AS_NODE;
delete env.PROMPTREE_DEV_URL;
const args=['--user-data-dir='+join(temp,'profile')];
if(!process.argv[2]) args.unshift(resolve(fileURLToPath(new URL('../',import.meta.url))));
if(process.env.GITHUB_ACTIONS && process.platform==='linux') args.push('--no-sandbox');
let app,page;
try {
  await new Promise((done,fail)=>server.once('error',fail).listen(0,'127.0.0.1',done));
  app=await _electron.launch({executablePath:process.argv[2]?resolve(process.argv[2]):electron,args,env,timeout:30000});
  await app.evaluate(({clipboard})=>{
    clipboard.writeText=text=>{globalThis.testCopy=text};
    clipboard.readText=()=>globalThis.testCopy ?? '';
  });
  page=await app.firstWindow();
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(9000);
  const test=id=>page.getByTestId(id);
  const click=id=>test(id).first().click();
  const sessions=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('promptree_sessions_v7')));
  const assertCount=count=>{
    assert.deepEqual(errors,[]);
    assert.equal(requests.length,count,'Unexpected model request count');
  };
  const copy=async(id='copy-prompt')=>{
    await app.evaluate(()=>{globalThis.testCopy=undefined});
    await click(id);
    return app.evaluate(()=>globalThis.testCopy);
  };
  const language=test('output-language');
  const changeUI=name=>page.locator('header').getByRole('button',{name,exact:true}).click();
  await test('input').waitFor();
  await page.evaluate(port=>localStorage.setItem('promptree_settings_v7',JSON.stringify({locale:'zh',model:{
    providerId:'openai',protocol:'openai',model:'language-fixture',apiKey:'dummy',baseUrl:'http://127.0.0.1:'+port+'/v1',
  }})),server.address().port);
  await page.reload();
  await test('impact-default').uncheck();
  assert.equal(await language.inputValue(),'');
  await test('input').fill(idea);
  await language.selectOption('both');
  await changeUI('EN');
  assert.equal(await language.inputValue(),'both');
  assert.equal(await language.locator('option').first().innerText(),'Match source');
  await changeUI('中');
  assert.equal(await language.inputValue(),'both');
  assertCount(0);

  // One generation must produce two coherent versions of the entire map.
  await click('decompose');
  await click('preview');
  await test('copy-zh').waitFor();
  assertCount(1);
  assert.equal(requests[0].outputLanguage,'both');
  assert.deepEqual((await sessions())[0].tree.map(n=>n.prompt),nodes.map(n=>pair(n.promptZh,n.prompt)));
  assert.equal(await copy(),pair(mapZh,mapEn));
  assert.equal(await copy('copy-zh'),mapZh);
  assert.equal(await copy('copy-en'),mapEn);
  await page.getByPlaceholder('复制时替换的值').fill('Open Day');
  assert.equal(await copy('copy-zh'),mapZh.replace('{{topic}}','Open Day'));
  assert.equal(await copy('copy-en'),mapEn.replace('{{topic}}','Open Day'));
  await page.reload();
  await test('preview').waitFor();
  assert.equal(await language.inputValue(),'both');
  assert.equal(await copy(),pair(mapZh,mapEn));
  assertCount(1);

  // Pick a target after creating a draft. No request before explicit generation,
  // and no replacement of a draft before the author accepts the proposal.
  await click('new');
  await test('input').fill(source);
  await test('impact-default').uncheck();
  await click('manual');
  assert.equal(await copy(),source);
  await language.selectOption('zh');
  await language.selectOption('en');
  await test('generate-language').waitFor();
  assert.match(await test('generate-language').innerText(),/生成英文版/);
  assert.equal(await copy(),source);
  assertCount(1);
  await click('generate-language');
  await test('accept').waitFor();
  assertCount(2);
  assert.equal(requests[1].text,source);
  assert.equal(requests[1].feedbackLanguage,'zh');
  assert.equal(requests[1].outputLanguage,'en');
  assert.equal(await copy(),source);
  await click('accept');
  assert.equal(await copy(),english);
  await test('generate-language').waitFor({state:'hidden'});
  await page.reload();
  await test('preview').waitFor();
  assert.equal(await language.inputValue(),'en');
  assert.equal(await copy(),english);
  assert.deepEqual((await sessions()).slice(0,2).map(s=>s.outputLanguage),['en','both']);
  await changeUI('EN');
  assert.equal(await language.inputValue(),'en');
  await language.selectOption('both');
  await page.getByPlaceholder('Value for copy').fill('Local guest');
  assertCount(2);
  await click('generate-language');
  await test('accept').waitFor();
  assertCount(3);
  assert.equal(requests[2].feedbackLanguage,'en');
  assert.equal(requests[2].outputLanguage,'both');
  assert.equal(requests[2].text,english);
  assert.doesNotMatch(JSON.stringify(requests),/Open Day|Local guest/);
  assert.equal(await copy(),english.replace('{{guest}}','Local guest'));

  // Trial substitutions and language choices stay independent of copy values.
  await click('compare');
  assert.equal(await test('trial-run').isDisabled(),true);
  await test('trial-value').fill('Guest A');
  await test('trial-language').selectOption('zh');
  assert.equal(await test('trial-prompt').last().innerText(),chinese.replace('{{guest}}','Guest A'));
  await test('trial-language').selectOption('en');
  assertCount(3);
  await click('trial-run');
  await test('trial-accept').waitFor();
  assertCount(5);
  assert.deepEqual(requests.slice(3).map(r=>r.trial).sort(),[english,revised].map(s=>s.replace('{{guest}}','Guest A')).sort());
  await click('trial-accept');
  await test('trial').waitFor({state:'hidden'});
  assert.equal(await copy('copy-en'),revised.replace('{{guest}}','Local guest'));
  assert.equal(await copy('copy-zh'),chinese.replace('{{guest}}','Local guest'));
  assert.doesNotMatch(JSON.stringify(await sessions()),/Guest A|Local guest|Open Day/);
  await page.reload();
  assert.equal(await language.inputValue(),'both');
  assert.equal(await copy(),pair(chinese,revised));
  assertCount(5);
  console.log('Passed bilingual map, per-language copy, UI locale, draft persistence, manual conversion, approval, variables and trial selection');
} catch (error) {
  if (page && !page.isClosed()) console.error(await page.getByRole('alert').allTextContents().catch(()=>[]));
  if (errors.length) console.error(errors);
  throw error;
} finally {
  server.close();
  await app?.close();
  if (dirname(temp)===resolve(tmpdir()) && basename(temp).startsWith('promptree-languages-'))
    rmSync(temp,{recursive:true,force:true,maxRetries:5});
}
