// Usage and scoring rules live in ../evals/README.md. No network calls without --live.
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stdin } from 'node:process';
import { answerStats, compareAnswers, fillSample, languageCheck } from './answer-pairs.mjs';
import {
  intents, inferIntent, inferPromptDomain, isIntent, extractJsonObject, allNodes, buildDecomposeTreeMessages, generateMap, previewPrompt,
  createDefaultCheapModel, LlmClient, officialDeepSeek, defaultSkillIds, parseSkill, skillsForIntent,
  withSkills, optimizationMessages, optimizationIntent, parseOptimization, revisionWarnings, translationWarnings,
} from '../dist/index.js';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const columns = ['id', 'group', 'intent', 'lang', 'input', 'anchors', 'guidance', 'pitfall', 'clarify'];
const groups = {basic:160, ambiguous:40, mixed:40, restraint:30, expression:30};
const norm = s => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
function loadCases(suite='standard') {
  const fixture={standard:'intents.tsv',pair:'answer-pairs.tsv',field:'field-pairs.tsv',global:'global.tsv',cross:'cross.tsv',practice:'practice.tsv'}[suite];
  const extra=suite!=='standard';
  const expectedGroup=suite==='field'?'pair':suite;
  const [header, ...rows] = readFileSync(new URL('../evals/'+fixture,import.meta.url),'utf8').trimEnd().split(/\r?\n/);
  if (header !== columns.join('\t')) throw Error('Unexpected fixture columns');
  const seen = new Set(), texts = new Set();
  const cases = rows.map((line, index) => {
    const fields = line.split('\t');
    const row = Object.fromEntries(columns.map((name, i) => [name, fields[i]]));
    const fail = msg => { throw Error('Line ' + (index+2) + ' / ' + row.id + ': ' + msg); };
    if (fields.length !== columns.length || fields.some(x=>!x.trim() || x.trim()!==x)) fail('Missing or padded field');
    if (!isIntent(row.intent) || !(extra?row.group===expectedGroup:Object.hasOwn(groups,row.group)) || !['zh','en'].includes(row.lang)) fail('Invalid category');
    if (seen.has(row.id) || texts.has(norm(row.input))) fail('Duplicate ID or prompt');
    if (!row.id.startsWith((row.group==='basic' ? row.intent : row.group)+'-') || !(extra?/^[a-z]+-[a-z]+$/:/-\d\d$/).test(row.id)) fail('Invalid ID');
    seen.add(row.id); texts.add(norm(row.input));
    row.anchors = row.anchors.split('+');
    if (!row.anchors.every(anchor=>anchor && norm(row.input).includes(norm(anchor)))) fail('Check anchors against input');
    if (row.group==='ambiguous' && row.clarify==='-') fail('Ambiguity needs a question target');
    if (row.group==='restraint' && (row.guidance!=='原样' || row.clarify!=='-')) fail('Expected no intervention');
    return row;
  });
  // --global can select the complete suite by itself. Keep the paid ceiling fixed.
  if (suite==='global' && (cases.length!==10 || cases.some(r=>r.lang!=='en') || new Set(cases.map(r=>r.intent)).size!==intents.length)) {
    throw Error('Expected ten English cases covering every intent');
  }
  if (extra) return cases;
  for (const [group,count] of Object.entries(groups)) {
    if(cases.filter(x=>x.group===group).length!==count) throw Error('Incorrect case count in '+group);
  }
  for (const id of intents) {
    if (cases.filter(x=>x.intent===id && x.group==='basic').length!==20) throw Error('Missing basic cases for '+id);
  }
  return cases;
}

// Seeded shuffle followed by round-robin over the least represented intents and groups.
// A small stratified smoke sample is not a population-weighted accuracy estimate.
function sample(cases, size, seed) {
  let state = 1;
  for (const c of seed) state = (Math.imul(31,state)+c.charCodeAt(0))>>>0;
  const rand = () => (state = (Math.imul(state,1664525)+1013904223)>>>0) / 4294967296;
  const pool=cases.slice(), result=[], byIntent={}, byGroup={};
  for(let i=pool.length-1;i>0;i--) {
    const j = Math.floor(rand()*(i+1));
    [pool[i],pool[j]]=[pool[j],pool[i]];
  }
  const rank=x=>(byIntent[x.intent]??0)*(size+1)+(byGroup[x.group]??0);
  while (result.length<size) {
    const best=pool.reduce((a,b)=>rank(a)<=rank(b)?a:b);
    pool.splice(pool.indexOf(best),1); result.push(best);
    byIntent[best.intent]=(byIntent[best.intent]??0)+1;
    byGroup[best.group]=(byGroup[best.group]??0)+1;
  }
  return result;
}
function select(cases, args) {
  if (args.group!==undefined) cases=cases.filter(x=>x.group===args.group);
  if (args.intent!==undefined) cases=cases.filter(x=>x.intent===args.intent);
  if (!cases.length) throw Error('No matching category');
  const choices=Number(args.ids!==undefined)+Number(args.sample!==undefined)+Number(!!args.all);
  if (choices>1 || (args.live && !choices && !args.global)) throw Error('Choose one of --ids, --sample or --all for a paid run');
  if (args.ids!==undefined) {
    const ids=args.ids.split(',');
    if (new Set(ids).size!==ids.length) throw Error('Duplicate ID');
    return ids.map(id=>{
      const item=cases.find(x=>x.id===id);
      if (!item) throw Error('Unknown or excluded ID '+id);
      return item;
    });
  }
  if (args.sample===undefined) return cases;
  const n=Number(args.sample);
  if (!Number.isInteger(n)||n<1||n>cases.length) throw Error('Invalid sample size');
  return sample(cases,n,args.seed);
}
async function secret() {
  if (process.env.DEEPSEEK_API_KEY?.trim()) return process.env.DEEPSEEK_API_KEY.trim();
  if (!stdin.isTTY) throw Error('Set DEEPSEEK_API_KEY or run in a private terminal');
  stdin.setRawMode(true);
  stdin.setEncoding('utf8');
  console.error('DeepSeek API key (hidden)');
  let key='';
  try {
    for await (const chunk of stdin) {
      if (chunk.includes('\x03')) throw Error('Cancelled');
      key+=chunk;
      if (/[\r\n]/.test(key)) break;
    }
  } finally { stdin.setRawMode(false); stdin.pause(); }
  if(!key.trim()) throw Error('Empty API key');
  return key.trim();
}
function tally(list,key) {
  const histogram={};
  for (const item of list) {
    const name=key(item);
    histogram[name]=(histogram[name]??0)+1;
  }
  return histogram;
}
function recordLanguage(row,source,text,fallback=false,rejected=false) {
  if (!row.outputLanguage) return;
  const check=typeof text!=='string' ? {target:row.outputLanguage,matches:null,fallback:false}
    : languageCheck(row.item,text,row.outputLanguage,fallback);
  if (rejected) {
    check.rejected=true;
    check.fallback=false;
    row.flags.push('outputRejected:'+source);
  }
  (row.languageChecks??={})[source]=check;
  if (check.matches===false) row.flags.push('outputLanguage:'+source);
  if (check.fallback) row.flags.push('languageFallback:'+source);
  if (check.preservedAnswerLanguage===false) row.flags.push('answerLanguageInstruction:'+source);
}
function inspectDraft(row,text) {
  const {item,outputLanguage}=row;
  const translating=outputLanguage && outputLanguage!==item.lang;
  // Literal source-language words will legitimately be translated. Keep IDs,
  // digits, placeholders and standard format names as language-neutral anchors.
  const anchors=translating ? item.anchors.flatMap(x=>x.match(/\{\{[^{}]+\}\}|\b[A-Z]{2,}(?:-\d+)?\b|\d+(?:\.\d+)?%?/g)??[]) : item.anchors;
  row.changed=item.input!==text;
  row.missing=anchors.filter(a=>!norm(text).includes(norm(a)));
  row.warnings=translating?translationWarnings(item.input,text):revisionWarnings(item.input,text);
  if (row.missing.length) row.flags.push('reviewAnchors');
  if (row.warnings.length || row.edit?.quality?.verdict==='review') row.flags.push('reviewRevision');
}
function accuracy(records,predict) {
  const valid=records.filter(r=>predict(r)!==undefined);
  const mistakes=valid.filter(r=>predict(r)!==r.item.intent);
  const hits=valid.length-mistakes.length;
  return {total:valid.length,hits,percent:valid.length?Number((100*hits/valid.length).toFixed(1)):null,
    byIntent:Object.fromEntries(intents.flatMap(intent=>{
      const subset=valid.filter(r=>r.item.intent===intent);
      return subset.length?[[intent,{hits:subset.filter(r=>predict(r)===intent).length,total:subset.length}]]:[];
    })),
    confusions:tally(mistakes,r=>r.item.intent+' → '+predict(r)),misses:mistakes.map(r=>r.item.id)};
}
function summary(records,options) {
  const base={total:records.length,languages:tally(records,r=>r.item.lang),
    groups:tally(records,r=>r.item.group),local:accuracy(records,r=>r.hint),
    domainHints:tally(records,r=>r.domainHint??'none')};
  if (!options.live) return base;
  const done=records.filter(r=>r.edit), mapped=records.filter(r=>r.map), scored=records.filter(r=>r.reviews);
  return {...base,requests:records.reduce((n,r)=>n+(r.requests??0),0),errors:records.filter(r=>r.error).map(r=>r.item.id),
    ...(options['output-language'] && {outputLanguage:{target:options['output-language'],
      ...Object.fromEntries(['polish','map'].flatMap(source=>{
        const checked=records.filter(r=>r.languageChecks?.[source]);
        return checked.length ? [[source,{total:checked.length,matched:checked.filter(r=>r.languageChecks[source].matches && !r.languageChecks[source].rejected).length,
          mismatches:checked.filter(r=>r.languageChecks[source].matches===false).map(r=>r.item.id),
          rejected:checked.filter(r=>r.languageChecks[source].rejected).map(r=>r.item.id),
          fallback:checked.filter(r=>r.languageChecks[source].fallback).map(r=>r.item.id)}]] : [];
      }))}}),
    model:accuracy(done,r=>r.rawIntent),effective:accuracy(done,r=>r.edit.before.intent),unchanged:records.filter(r=>r.changed===false).length,
    flags:tally(records.flatMap(r=>r.flags),s=>s),
    ...(options.map && {mapping:accuracy(mapped,r=>r.map.intent),optionalDirections:mapped.filter(r=>r.map.directions.length).length,
      clarification:tally(mapped,r=>r.item.clarify==='-' ? (r.map.questions.length?'unnecessary':'correctlySilent') : (r.map.questions.length?'asked':'missed'))}),
    ...(options.review&&{scores:tally(scored,r=>!r.changed?'unchanged':r.delta>0?'up':r.delta<0?'down':'tied')}),
    ...(options.answers&&{answers:answerStats(records)})};
}
function save(report,folder) {
  if (folder) writeFileSync(resolve(folder,'results.json'),JSON.stringify(report,null,2)+'\n');
}
// Pair identical fixtures only. A moved score is not evidence of a semantic regression.
function compare(records, previous, options) {
  const before=new Map(previous.records.map(r=>[r.item.id,r]));
  const added=[], resolved=[];
  let matched=0;
  const issues = r => !options.live ? (r.item.intent===r.hint?[]:['localIntent'])
    : r.error ? ['error'] : r.flags;
  for (const row of records) {
    const old=before.get(row.item.id);
    if (!old || JSON.stringify(old.item)!==JSON.stringify(row.item)) continue;
    matched++;
    const left=issues(old), right=issues(row);
    for (const flag of right) if (!left.includes(flag)) added.push({id:row.item.id,flag});
    if (!row.error) for (const flag of left) if (!right.includes(flag)) resolved.push({id:row.item.id,flag});
  }
  return {matched,skipped:records.length-matched,added,resolved};
}
async function cloud(records, options, folder) {
  const model=createDefaultCheapModel();
  if(!officialDeepSeek(model)) throw Error('Expected the official DeepSeek endpoint');
  const api=new LlmClient();
  const dir=resolve(root,'skills');
  const builtins=readdirSync(dir,{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(({name})=>
    parseSkill({id:'builtin:'+name,folder:name,raw:readFileSync(resolve(dir,name,'SKILL.md'),'utf8')}));
  const selected=defaultSkillIds.map(id=>builtins.find(s=>s.id===id));
  const methods=(intent,text)=>skillsForIntent(selected,builtins,intent,text);
  const fromMap=options['answer-source']==='map';
  const max=records.length*((fromMap?0:1)+(options.map?2:0)+(options.review?2:0)+(options.answers?4:0));
  if (options.answers) {
    const limit=Number(options['max-requests']??100);
    if (!Number.isSafeInteger(limit) || limit<max) throw Error('Set --max-requests to at least '+max+' or select fewer answer pairs');
    for(const row of records) fillSample(row.item.input);
  }
  console.error('DeepSeek '+model.model+' · '+records.length+' prompts · at most '+max+' paid requests');
  model.apiKey=await secret();
  let fatal=false;
  async function run(row) {
    const {item,outputLanguage}=row;
    const text=item.input, language=item.lang;
    row.requests=0;
    async function request(messages,settings={}) {
      // generateMap passes its numeric retry index as a second argument.
      const {jsonObject=true,maxTokens=model.maxTokens,temperature=model.temperature}=settings;
      row.requests++;
      let reason;
      const text=await api.stream({...model,maxTokens,temperature},messages,{signal:AbortSignal.timeout(90000),jsonObject,onChunk(){},onFinishReason(r){reason=r}});
      if (text.includes(model.apiKey)) throw Error('Unexpected credential in response');
      return {text,reason};
    }
    async function evaluate(input) {
      const messages=optimizationMessages(input);
      const plan=input.action==='score'?[]:methods(optimizationIntent(input),input.text);
      if(input.action==='optimize') {
        row.methods=plan.map(skill=>skill.id);
        row.domain=row.methods.find(id=>id.startsWith('builtin:domain-'))?.slice('builtin:domain-'.length);
      }
      const {text,reason}=await request(input.action==='score'?messages:withSkills(messages,plan,'compose'));
      if (['length','max_tokens','refusal','content_filter'].includes(reason)) throw Error('Incomplete response');
      if(input.action==='optimize') {
        const intent=extractJsonObject(text)?.intent;
        row.rawIntent=isIntent(intent)?intent:'missing';
        if(row.rawIntent==='missing') row.flags.push('unclassified');
      }
      try { return parseOptimization(text,input,model.model); }
      catch (e) {
        if (input.action==='optimize' && e.message?.startsWith('Output language')) {
          const raw=extractJsonObject(text);
          recordLanguage(row,'polish',raw?.candidate??raw?.after?.candidate,false,true);
        }
        throw e;
      }
    }
    if (!fromMap) {
      row.edit=await evaluate({text,action:'optimize',language,outputLanguage,strategy:'polish',instruction:'',context:{}});
      const {before,after}=row.edit;
      inspectDraft(row,after.text);
      recordLanguage(row,'polish',after.text);
      if(before.intent!==item.intent) row.flags.push('wrongIntent');
      if(row.changed && item.group==='restraint' && (!outputLanguage || outputLanguage===language)) row.flags.push('unnecessaryRewrite');
      if(row.changed && norm(text)===norm(after.text)) row.flags.push('formatOnly');
    }
    if (options.map) {
      const plan=methods(row.hint,text);
      if (fromMap) {
        row.methods=plan.map(skill=>skill.id);
        row.domain=row.methods.find(id=>id.startsWith('builtin:domain-'))?.slice('builtin:domain-'.length);
      }
      const messages=withSkills(buildDecomposeTreeMessages({rawInput:text,language,outputLanguage,templateId:'feature'}),plan,'map');
      const {result,notice}=await generateMap({messages,input:text,sources:[],en:language==='en',outputLanguage,rewrite:false,existing:false,request});
      const preview=previewPrompt({tree:result.nodes,mapTitle:result.mapTitle,rawInput:text,language,outputLanguage,scenario:'idea',intent:result.intent,relations:result.relations});
      const questions=allNodes(result.nodes).flatMap(n=>n.clarification?.status==='pending'?[n.clarification]:[]);
      const directions=result.directions??[];
      row.map={intent:result.intent,mapTitle:result.mapTitle,preview,notice,questions,directions,nodes:result.nodes,relations:result.relations};
      if (fromMap) inspectDraft(row,preview);
      recordLanguage(row,'map',preview,!!notice);
      if(result.intent!==item.intent) row.flags.push('mapIntent');
      if(notice || !preview.trim()) row.flags.push('reviewMap');
      if(questions.length && item.clarify==='-') row.flags.push('extraQuestion');
      if(!questions.length && item.clarify!=='-') row.flags.push('missedQuestion');
      if(questions.length>item.clarify.split('+').length) row.flags.push('multipleQuestions');
      if(item.group==='restraint' && directions.length) row.flags.push('unnecessaryDirections');
      if(directions.some(d=>norm(preview).includes(norm(d.prompt)))) row.flags.push('directionInPreview');
      if(directions.length && (questions.length || ['casual','emotional'].includes(item.intent))) row.flags.push('reviewDirections');
    }
    if (options.review) {
      const {before,after}=row.edit;
      const reviews=[];
      for(const draft of new Set([text,after.text])) {
        const review=await evaluate({text:draft,action:'score',language,strategy:'structured',intent:before.intent});
        reviews.push(review.before);
      }
      row.reviews=reviews;
      row.delta=reviews.at(-1).total-reviews[0].total;
      if (row.delta<0) row.flags.push('lowerScore');
    }
    if (options.answers) {
      const source=fromMap?'map':'polish';
      const candidate=fromMap?row.map.preview:row.edit.after.text;
      if (!candidate.trim()) throw Error('Empty answer candidate');
      if (fromMap && row.map.questions.length) {
        row.pair={source,outcome:'skipped',stage:'awaiting clarification'};
      } else {
        try { await compareAnswers(row,request,candidate); }
        finally { if (row.pair) row.pair.source=source; }
      }
    }
  }
  const queue=records.slice();
  await Promise.all(Array.from({length:2},async()=>{
    while(queue.length&&!fatal) {
      const row=queue.shift();
      try {await run(row);} catch(e) {
        const rejected=e.message?.startsWith('Output language');
        if (rejected && !row.languageChecks?.polish?.rejected) recordLanguage(row,'map',undefined,false,true);
        row.error=e.message?.match(/^HTTP \d+/)?.[0] || (rejected?'output language or protected details':e.name==='TimeoutError'?'timeout':e.message==='Response exceeded answer budget'?'response truncated':'request or parsing failed');
        if (/^HTTP (?:401|402|403|429)$/.test(row.error)) fatal=true;
      }
      if (folder) save({model:model.model,records},folder);
      console.error(row.item.id,row.error??(row.flags.join(', ')||'ok'));
    }
  }));
  for (const row of queue) row.error='not attempted';
  return model.model;
}

const {values:args}=parseArgs({options:{
  seed:{type:'string',default:'promptree-1'},ids:{type:'string'},intent:{type:'string'},group:{type:'string'},
  sample:{type:'string'},all:{type:'boolean'},live:{type:'boolean'},map:{type:'boolean'},review:{type:'boolean'},
  stdout:{type:'boolean'},strict:{type:'boolean'},compare:{type:'string'},
  'answer-source':{type:'string'},answers:{type:'boolean'},field:{type:'boolean'},'max-requests':{type:'string'},
  global:{type:'boolean'},'output-language':{type:'string'},
}});
if (args.field && args.global) throw Error('Choose either --global or --field');
if (args['output-language']!==undefined && !['en','zh'].includes(args['output-language'])) throw Error('Use --output-language en or zh');
if (!args.live && (args.map || args.review || args.answers)) throw Error('Use --live to enable --map, --review or --answers');
if (args['max-requests']!==undefined && !args.answers) throw Error('Use --max-requests with --answers');
if (args['answer-source']!==undefined && (!args.answers || !['polish','map'].includes(args['answer-source'])))
  throw Error('Use --answer-source map or polish with --answers');
if (args['answer-source']==='map') {
  if (args.review) throw Error('Use --review only with the direct polish path');
  args.map=true;
}
// Keep the historical 300-case suite stable. Extra cases are only included by explicit ID or group.
const cases=loadCases(args.global?'global':args.field?'field':'standard');
if (!args.field && !args.global) {
  const ids=args.ids?.split(',')??[];
  if (args.group==='pair' || ids.some(id=>id.startsWith('pair-'))) cases.push(...loadCases('pair'));
  if (ids.some(id=>id.startsWith('cross-'))) cases.push(...loadCases('cross'));
  if (ids.some(id=>id.startsWith('global-'))) cases.push(...loadCases('global'));
  if (args.group==='practice' || ids.some(id=>id.startsWith('practice-'))) cases.push(...loadCases('practice'));
}
const records=select(cases,args).map(item=>{
  const hint=inferIntent(item.input);
  return {item,hint,domainHint:inferPromptDomain(item.input,hint),outputLanguage:args['output-language'],flags:[]};
});
const previous=args.compare===undefined?undefined:JSON.parse(readFileSync(args.compare,'utf8'));
if (args.compare!==undefined) {
  if (!Array.isArray(previous?.records) || !previous.stats || !previous.options ||
      (args['answer-source']??'polish')!==(previous.options['answer-source']??'polish') ||
      args['output-language']!==previous.options['output-language'] ||
      ['live','map','review','answers'].some(key=>Boolean(args[key])!==Boolean(previous.options[key]))) {
    throw Error('Compare completed reports with matching --live, --map, --review, --answers, --answer-source and --output-language settings');
  }
  if (!compare(records,previous,args).matched) throw Error('No unchanged cases in common');
}
const time=new Date().toISOString();
const folder=args.stdout?undefined:resolve(root,'output/studio/benchmark',time.replace(/:/g,'-')+'-'+process.pid);
if (folder) mkdirSync(folder,{recursive:true});
const model=args.live?await cloud(records,args,folder):undefined;
const stats=summary(records,args);
if (previous) stats.comparison=compare(records,previous,args);
const report={time,options:args,model,stats,records};
save(report,folder);
console.log(JSON.stringify(args.stdout?report:{folder,stats},null,2));
if(stats.errors?.length || (args.strict && (args.live?records.some(r=>r.flags.length):stats.local.misses.length))) process.exitCode=1;
