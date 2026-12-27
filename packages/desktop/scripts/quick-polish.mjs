// Run after pnpm build. No real global hotkey, selected text, clipboard or network calls.
import assert from 'node:assert/strict';
import {mkdtempSync, writeFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {_electron} from 'playwright-core';
import electron from 'electron';

const profile = mkdtempSync(join(tmpdir(),'promptree-shortcut-test-'));
const bootstrap = join(profile,'fixture.cjs');
const dist = process.argv[2] ? resolve(process.argv[2]) : fileURLToPath(new URL('../dist/',import.meta.url));
const env = {...process.env,HOME:profile,USERPROFILE:profile,PROMPTREE_TEST_DIST:dist};
delete env.PROMPTREE_DEV_URL;
delete env.ELECTRON_RUN_AS_NODE;
writeFileSync(bootstrap,String.raw`
const {globalShortcut, BrowserWindow, clipboard} = require('electron');
const {join} = require('node:path');
const dist = process.env.PROMPTREE_TEST_DIST;
const fixture = global.fixture = {captures:0,requests:0,commits:[],copies:[],fail:true,active:false};
globalShortcut.register = (_,callback) => {
  if (fixture.fail) return false;
  fixture.trigger = callback;
  fixture.active = true;
  return true;
};
globalShortcut.unregister = () => { fixture.active=false; };
clipboard.writeText = text => fixture.copies.push(text);
clipboard.readText = () => { throw Error('Reading the clipboard is forbidden'); };
const selection = require(join(dist,'selection.js'));
selection.readSelection = async () => {
  fixture.captures++;
  if (fixture.manual) return;
  return {
    text:fixture.risky ? '最多 40 字' : '怎么理解潮汐？',target:'Fixture',
    replace:async text=>{fixture.commits.push(text); return !fixture.stale;},
    close() {},
  };
};
BrowserWindow.prototype.isFocused = function () {return fixture.external ? false : true;};
globalThis.fetch = async (url,req) => {
  if(url!=='https://fixture.invalid/v1/chat/completions') throw Error('Unexpected endpoint');
  fixture.requests++;
  const input = JSON.parse(JSON.parse(req.body).messages.at(-1).content);
  if (input.action!=='optimize') throw Error('Unexpected request');
  const grade = {marks:{intent:16,context:17,constraints:20,output:18,verification:19},advice:['可读性']};
  const candidate = fixture.risky ? '写一段文案。' : '潮汐是如何形成的？';
  const content = JSON.stringify({candidate,before:grade,after:fixture.lower ? {...grade,marks:{...grade.marks,intent:9}} : grade,quality:{benefit:'突出成因',risk:''}});
  return new Response('data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n');
};
require(join(dist,'main.js'));
`);
let app;
try {
  app = await _electron.launch({executablePath:electron,args:[bootstrap,'--user-data-dir='+join(profile,'data')],env});
  const page = await app.firstWindow();
  page.setDefaultTimeout(5500);
  const t = id => page.getByTestId('quick-'+id);
  const fixture = () => app.evaluate(()=>{
    const {trigger,...rest} = global.fixture;
    return rest;
  });
  const activate = async (changes={}) => {
    await app.evaluate((_,changes)=>{
      Object.assign(global.fixture,{external:true},changes);
      global.fixture.trigger();
      global.fixture.external=false;
    },changes);
    await t('dialog').waitFor();
  };
  const general = async()=>{
    await page.locator('header button[title]').last().click();
    await page.getByRole('button',{name:'通用与数据'}).click();
  };
  await page.getByTestId('input').waitFor();
  await page.evaluate(()=>{
    localStorage.setItem('promptree_settings_v7',JSON.stringify({locale:'zh',model:{apiKey:'fixture',model:'mock',baseUrl:'https://fixture.invalid/v1'}}));
  });
  await page.reload();
  await general();
  assert.equal((await fixture()).active,false);
  await t('enable').click();
  await page.getByText(/快捷键不可用/).waitFor();
  assert.equal(await t('enable').isChecked(),false);
  await app.evaluate(()=>{global.fixture.fail=false;});
  await t('enable').click();
  await page.waitForFunction(()=>localStorage.getItem('promptree_shortcut_v1')==='true');
  await page.keyboard.press('Escape');
  await activate();
  assert.equal((await fixture()).requests,0);
  assert.equal(await t('source').inputValue(),'怎么理解潮汐？');
  await t('polish').click();
  await t('result').waitFor();
  assert.deepEqual((await fixture()).commits,[]);
  await t('replace').click();
  await page.getByText('已替换原选区。').waitFor();
  assert.deepEqual((await fixture()).commits,['潮汐是如何形成的？']);
  await page.keyboard.press('Escape');
  await activate({risky:true});
  await t('polish').click();
  await t('result').waitFor();
  assert.equal(await t('replace').count(),0);
  await t('copy').click();
  assert.deepEqual((await fixture()).copies,['写一段文案。']);
  await page.keyboard.press('Escape');
  await activate({risky:false,lower:true});
  await t('polish').click();
  await t('result').waitFor();
  await page.getByText(/新稿评分下降/).waitFor();
  assert.equal(await t('replace').count(),0);
  await page.keyboard.press('Escape');
  await activate({lower:false,stale:true});
  await t('polish').click();
  await t('replace').click();
  await page.getByText(/无法确认替换结果/).waitFor();
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(()=>JSON.stringify(localStorage).includes('潮汐')),false);
  await activate({manual:true});
  assert.equal(await t('source').inputValue(),'');
  await t('source').fill('手动文字');
  await t('map').click();
  assert.equal(await page.getByTestId('input').inputValue(),'手动文字');
  assert.equal((await fixture()).requests,4);
  await general();
  await t('enable').click();
  await page.waitForFunction(()=>localStorage.getItem('promptree_shortcut_v1')==='false');
  assert.equal((await fixture()).active,false);
  console.log('PASS off by default, conflict, preview, opt-in API, confirmed replacement, risk and lower score block, copy, stale target, transient memory, manual draft, disable');
} finally {
  if (app) await app.close();
  rmSync(profile,{recursive:true,force:true,maxRetries:3});
}
