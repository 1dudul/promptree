// Opt-in paid integration check. Run after pnpm build:core, with DEEPSEEK_API_KEY or a private terminal.
import { stdin } from 'node:process';
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  applyPromptVariables, LlmClient, createDefaultCheapModel, optimizationMessages, optimizationIntent, parseOptimization,
  defaultSkillIds, parseSkill, withSkills, skillsForIntent, buildDecomposeTreeMessages,
  inferIntent, generateMap, previewPrompt, revisionWarnings,
} from '../dist/index.js';

const extra = process.argv.includes('--extra');
const samples = extra ? {
  task: '帮我把“我今天有点孤独，先别给建议”翻译成英文，保留口语感。',
  knowledge: '潮汐是不是因为月亮把水吸走了？能不能给小学生讲讲？',
  discussion: '我们是不是偏离目标了？请质疑我的判断。',
  decision: '刚开始学摄影，相机和手机选哪个？我更在意随手能带出门。',
  creative: '给一家开在旧车站里的书店取几个名字，不要出现“站”字。',
  emotional: '最近我对什么都提不起兴趣，就想找个人听我说说。',
  reflection: '我总把拒绝别人的话咽回去，想弄明白自己在顾虑什么。一次只问我一个问题。',
  casual: '你在吗？随便聊聊吧。',
} : {
  task: '帮我从 {{访谈}} 里整理出用户用产品时碰到的困难，别替他们猜原因。',
  knowledge: '为什么人越长大，感觉时间过得越快？',
  discussion: '你觉得 AI 会取代程序员吗？',
  decision: '我该换工作吗？新工作的工资高了，但通勤时间也会翻倍。',
  creative: '帮我想几个以“消失的影子”为主题的短片点子，别走恐怖路线。',
  emotional: '我今天有点难过，想找个人说说，先别给我建议。',
  reflection: '为什么我每次快做完一件事的时候，反而开始拖延？',
  casual: '嗨，今天过得怎么样？',
};
async function secret() {
  if (process.env.DEEPSEEK_API_KEY) return process.env.DEEPSEEK_API_KEY;
  if (!stdin.isTTY) throw Error('Set DEEPSEEK_API_KEY');
  stdin.setRawMode(true);
  stdin.setEncoding('utf8');
  console.log('DeepSeek API key (hidden)');
  let key = '';
  try {
    for await (const chunk of stdin) {
      if (chunk.includes('\x03')) process.exit(1);
      key += chunk;
      if (/[\r\n]/.test(key)) break;
    }
  } finally { stdin.setRawMode(false); stdin.pause(); }
  return key.trim();
}
const api = new LlmClient();
const model = {...createDefaultCheapModel(),apiKey:await secret()};
const folder = fileURLToPath(new URL('../../../skills/', import.meta.url));
const builtins = readdirSync(folder,{withFileTypes:true}).filter(f=>f.isDirectory()).map(({name}) =>
  parseSkill({id:'builtin:'+name,folder:name,raw:readFileSync(resolve(folder,name,'SKILL.md'),'utf8')}));
const selected = defaultSkillIds.map(id=>builtins.find(s=>s.id===id));
const methods = (intent,text) => skillsForIntent(selected, builtins, intent, text);
const output = resolve(extra ? 'output/studio/intent-extra' : 'output/studio/intent-tests');
mkdirSync(output,{recursive:true});
async function request(messages) {
  let reason;
  const text = await api.stream(model,messages,{signal:AbortSignal.timeout(90000),jsonObject:true,onChunk(){},onFinishReason(r){reason=r}});
  return {text,reason};
}
async function evaluate(input) {
  const messages = optimizationMessages(input);
  const {text} = await request(input.action==='score' ? messages : withSkills(messages, methods(optimizationIntent(input),input.text), 'compose'));
  return parseOptimization(text,input,model.model);
}
async function trial([expected,text]) {
  if (process.argv.includes('--answers')) {
    const row = JSON.parse(readFileSync(resolve(output,expected+'.json'),'utf8'));
    if (row.text !== text || row.text === row.after.text) return;
    const values = {访谈:'【用户甲：每次导出都卡在九成，得重来一次。用户乙：我没遇到什么问题，希望以后有夜间模式。主持人：可能因为网络慢？用户甲：不清楚。用户丙：我找不到分享按钮。】'};
    const answers = [];
    for (const draft of [text,row.after.text]) {
      const prompt = applyPromptVariables(draft,values);
      const answer = await api.stream({...model,maxTokens:1200},[{role:'user',content:prompt}],{
        signal:AbortSignal.timeout(90000),onChunk(){},
      });
      answers.push({prompt,answer});
    }
    writeFileSync(resolve(output,expected+'.answers.json'),JSON.stringify(answers,null,2));
    console.log(expected,answers.map(a=>a.answer.length));
    return;
  }
  const input = {text,action:'optimize',language:'zh',strategy:'polish',instruction:'',context:{}};
  const {before,after,reason} = await evaluate(input);
  const row = {expected,text,model:model.model,hint:inferIntent(text),before,after,reason,warnings:revisionWarnings(text,after.text)};
  console.log(expected,before.intent,before.total,after.total,after.text);
  const save = () => writeFileSync(resolve(output,expected+'.json'),JSON.stringify(row,null,2));
  save();
  if (process.argv.includes('--map')) {
    const messages=withSkills(buildDecomposeTreeMessages({rawInput:text,language:'zh',templateId:'feature'}),methods(row.hint,text),'map');
    const {result,notice}=await generateMap({messages,input:text,sources:[],en:false,rewrite:false,existing:false,request});
    const preview=previewPrompt({tree:result.nodes,rawInput:text,scenario:'idea',intent:result.intent,relations:result.relations});
    row.map={intent:result.intent,preview,notice,nodes:result.nodes};
    console.log(expected,'map',result.intent,JSON.stringify(preview));
    save();
  }
  if (process.argv.includes('--review')) {
    row.reviews=[];
    for (const draft of new Set([text,after.text])) {
      const review = await evaluate({action:'score',language:'zh',strategy:'structured',text:draft,intent:before.intent});
      row.reviews.push(review.before);
    }
    save();
    console.log(expected,'reviews',row.reviews.map(r=>r.total));
  }
  if (expected!==row.hint || expected!==row.before.intent || (row.map && (row.map.intent!==expected || !row.map.preview || row.map.notice)) || row.warnings.length) process.exitCode=1;
}
const only=process.argv.slice(2).filter(s=>!s.startsWith('--'));
const queue=Object.entries(samples).filter(([id])=>!only.length || only.includes(id));
if (!queue.length) throw Error('No matching cases');
await Promise.all(Array.from({length:3},async()=>{
  while(queue.length){
    const item=queue.shift();
    try { await trial(item); }
    catch(e){ console.error(item[0],e.message.match(/^HTTP \d+/)?.[0] || e.name); process.exitCode=1; }
  }
}));
