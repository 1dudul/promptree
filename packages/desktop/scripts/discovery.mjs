// Run after pnpm build. Exercise real windows with an isolated profile and a loopback model.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {_electron} from 'playwright-core';
import electron from 'electron';

const temp=mkdtempSync(join(tmpdir(),'promptree-discovery-'));
const calls=[];
const question='你觉得 AI 会取代程序员吗？';
const purchase='我想买一台电脑。';
const directions=[
  {label:'工作边界',prompt:'哪些任务容易被替代，哪些仍需人来判断？'},
  {label:'反方证据',prompt:'什么证据会让你改变这个判断？'},
  {label:'新人机会',prompt:'新人会从哪些工作开始积累经验？'},
];
const fresh={label:'团队规模',prompt:'大型团队和个人开发者受到的影响有什么差别？'};
const server=createServer(async(req,res)=>{
  let body='';
  for await(const chunk of req) body+=chunk;
  const input=JSON.parse(JSON.parse(body).messages.at(-1).content);
  calls.push(input);
  const grade={marks:{intent:18,context:18,constraints:18,output:18,verification:18},advice:['关注变化的证据。']};
  const reply=input.action ? {intent:'discussion',before:grade,after:grade,candidate:question+'你是指什么岗位？',
    quality:{benefit:'澄清岗位',risk:''}} : input.selected ? {directions:[fresh]} : {
    intent:input.input===question?'discussion':'decision',
    nodes:[{label:input.input===purchase?'购买电脑':'程序员的未来',prompt:input.input}],directions,
  };
  const packet={choices:[{delta:{content:JSON.stringify(reply)}}]};
  res.writeHead(200,{'content-type':'text/event-stream'});
  res.end('data: '+JSON.stringify(packet)+'\n\ndata: [DONE]\n\n');
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const env={...process.env,USERPROFILE:temp,HOME:temp};
delete env.ELECTRON_RUN_AS_NODE;
delete env.PROMPTREE_DEV_URL;
const args=['--user-data-dir='+join(temp,'profile')];
if(!process.argv[2])args.unshift(resolve(fileURLToPath(new URL('../',import.meta.url))));
if(process.env.GITHUB_ACTIONS && process.platform==='linux')args.push('--no-sandbox');
let app;
try {
  app=await _electron.launch({executablePath:process.argv[2]?resolve(process.argv[2]):electron,args,env,timeout:30000});
  const page=await app.firstWindow();
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(7000);
  const test=id=>page.getByTestId(id);
  const click=id=>test(id).first().click();
  const shot=async name=>{
    if(process.env.PROMPTREE_SHOTS)await page.screenshot({path:join(process.env.PROMPTREE_SHOTS,'discovery-'+name+'.png')});
  };
  await app.evaluate(({clipboard,BrowserWindow})=>{
    clipboard.writeText=text=>{globalThis.copied=text};
    BrowserWindow.getAllWindows()[0].setSize(1060,740);
  });
  async function copy(){
    await app.evaluate(()=>{globalThis.copied=undefined});
    await click('copy-prompt');
    return app.evaluate(()=>globalThis.copied);
  }
  await test('input').waitFor();
  await page.evaluate(port=>localStorage.setItem('promptree_settings_v7',JSON.stringify({locale:'zh',theme:'light',model:{
    providerId:'openai',protocol:'openai',model:'test-model',apiKey:'dummy',baseUrl:'http://127.0.0.1:'+port+'/v1',
  }})),server.address().port);
  await page.reload();
  await test('impact-default').uncheck();
  await test('input').fill(question);
  await shot('home');
  await click('context-open');
  const bio='我正在学编程。', style='尽量举出具体的例子。', project='只讨论小团队。';
  for(const [kind,text,topics] of [['background',bio,'程序员，开发'],['preferences',style,''],['project',project,'']]){
    await click('context-'+kind);
    await click('context-new');
    await test('context-text').fill(text);
    await test('context-topics').fill(topics);
    await click('context-save');
  }
  await click('context-done');
  await click('decompose');
  await test('context-send').waitFor();
  assert.equal(calls.length,0);
  await page.keyboard.press('Escape');
  await test('context-send').waitFor({state:'hidden'});
  assert.equal(calls.length,0);
  await click('decompose');
  const modal=page.locator('dialog.profile');
  const checkboxes=modal.getByRole('checkbox');
  await test('context-send').waitFor();
  assert.equal(await checkboxes.count(),3);
  await modal.getByRole('checkbox',{name:project}).uncheck();
  await shot('context');
  await click('context-send');
  await test('explore').waitFor();
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].personalContext,{background:[bio],preferences:[style]});
  assert.doesNotMatch(JSON.stringify(calls),/程序员，开发|draft:|只讨论小团队/);
  assert.equal(await copy(),question);
  await click('explore');
  assert.equal(await test('direction-option').count(),3);
  await test('direction-option').nth(0).click();
  await test('direction-option').nth(2).click();
  const custom='哪些技能在未来五年最值得练习？';
  await test('direction-own').fill(custom);
  await shot('directions');
  await click('direction-add');
  assert.equal(await copy(),[question,directions[0].prompt,directions[2].prompt,custom].join('\n\n'));
  await click('map-undo');
  assert.equal(await copy(),question);
  await click('explore');
  await click('direction-refresh');
  await click('context-skip');
  await test('direction-option').filter({hasText:fresh.label}).waitFor();
  assert.deepEqual(calls.at(-1).selected,[question]);
  assert.equal(calls.at(-1).personalContext,undefined);
  await page.keyboard.press('Escape');
  await test('direction-panel').waitFor({state:'hidden'});
  const sessions=await page.evaluate(()=>localStorage.getItem('promptree_sessions_v7'));
  assert.ok(sessions && ![project,style,bio].some(note=>sessions.includes(note)));
  await click('preview');
  await click('advanced-prompt');
  await click('score');
  await test('rating').waitFor();
  assert.equal(calls.at(-1).action,'score');
  assert.equal(calls.at(-1).personalContext,undefined);
  await click('optimize');
  await click('context-send');
  await test('constraint-warning').waitFor();
  assert.match(await test('constraint-warning').innerText(),/反问/);
  assert.deepEqual(calls.at(-1).personalContext,{background:[bio],preferences:[style],project:[project]});
  assert.equal(calls.at(-1).strategy,'polish');
  assert.equal(await copy(),question);
  // The accepted full text of a one-node idea should survive returning to
  // the map. This fixture deliberately proposes a flagged revision.
  await click('accept');
  await test('accept').waitFor({state:'hidden'});
  assert.equal(await copy(),question+'你是指什么岗位？');
  const first=await page.evaluate(()=>JSON.parse(localStorage.getItem('promptree_sessions_v7'))[0]);
  assert.equal(first.tree[0].idea,question);
  assert.equal(first.tree[0].prompt,question+'你是指什么岗位？');
  await click('map-undo');
  assert.equal(await copy(),question);
  await click('new');
  await test('input').fill(purchase);
  await click('decompose');
  await test('context-send').waitFor();
  assert.equal(await checkboxes.count(),1);
  assert.ok((await modal.innerText()).includes(style));
  await click('context-skip');
  await test('map-choice').first().waitFor();
  assert.equal(calls.at(-1).personalContext,undefined);
  await page.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect?.getTiming().iterations===1).map(a=>a.finished.catch(()=>{}))));
  await shot('clarify');
  assert.equal(await copy(),purchase);
  await click('map-choice');
  await click('map-confirm');
  const chosen=await copy();
  assert.ok(chosen.includes(purchase));
  assert.match(chosen,/必要买/);
  assert.doesNotMatch(chosen,/踩的坑|候选项|推荐/);
  await click('map-undo');
  assert.equal(await copy(),purchase);
  assert.equal(calls.length,5);
  assert.deepEqual(errors,[]);
  console.log('Passed: context consent, cancel, filtering, skip, score, revision risk, map, selective directions, refresh, answer, copy and undo');
} finally {
  server.close();
  await app?.close();
  rmSync(temp,{recursive:true,force:true,maxRetries:5});
}
