import { languageError, matchesPromptLanguage, outputLanguage, splitBilingual, translationWarnings, type OutputLanguage } from './output-language.js';
import { extractPromptVariables } from './export.js';
import { assessRevision, personalClaimAdded, priorityBecameLimit, uncertaintyLost } from './quality.js';
import { duplicatedVariables, revisionWarnings } from './fidelity.js';
import { prepareExploration, purposeChoice } from './exploration.js';
import { inferIntent, isIntent } from './intent.js';
import { isPlaceholderMap, readMapTitle, tutoringGap, wantsQuestions } from './brief.js';
import { isGuidedLearning } from './skills.js';
import { narrowedPreference, repeatedScope, requestMethod } from './methods.js';
import { allNodes, validateTree } from './graph.js';
import { createNodeId, extractJsonObject, parseTreeDecomposeOutput, splitSections } from './parser.js';
import type { ChatMessage, MapSource, TreeDecomposeResult } from './types.js';

export function suggestSearch(input: string): string {
  const contest = input.normalize('NFKC').match(/(?:20)?(\d{2})\s*年?\s*(?:全国大学生电子设计竞赛|电赛)\s*([a-z])\s*题/i);
  if (contest) return '20' + contest[1] + '年 全国大学生电子设计竞赛 ' + contest[2].toUpperCase() + '题 赛题原文 PDF';
  return input.trim().replace(/\s+/g, ' ').slice(0, 150);
}

export function checkedUrl(url?: string) {
  if (!url) return;
  try {
    const parsed = new URL(url);
    if (['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password) return parsed.href;
  } catch { /* imported data may not be a URL */ }
}

function readMap(raw: string, input: string, sources: MapSource[], en: boolean, rewrite: boolean, answers: string[], existing: boolean, target?: OutputLanguage, opening=false) {
  let text = raw.trim().replace(/^\uFEFF/,'');
  if (/^\[/.test(text)) {
    try { text = JSON.stringify({ nodes: JSON.parse(text) }); } catch { return; }
  }
  let data = extractJsonObject(text);
  // Some replies omit the closing brace of the short purpose object. Only
  // accept an unambiguous repair that parses as a complete map, never a slice.
  if (!data && !rewrite) {
    const repaired=text.replace(/("purpose"\s*:\s*\{\s*"state"\s*:\s*"clear")(\s*,\s*"nodes"\s*:\s*\[)/,'$1}$2');
    if(repaired!==text) {
      const parsed=extractJsonObject(repaired);
      if(Array.isArray(parsed?.nodes)) {data=parsed;text=repaired;}
    }
  }
  if (data && !Array.isArray(data.nodes) && !Array.isArray(data.tree)) {
    const root = data.tree ?? data.root ?? data;
    if (root && typeof root === 'object' && 'children' in root && Array.isArray(root.children)) {
      text = JSON.stringify({ nodes:root.children, relations:data.relations });
    }
  }
  const evidenceText = [input, ...answers, ...sources.map(s=>s.text)].join('\n');
  const result = parseTreeDecomposeOutput(text,!rewrite,evidenceText,en,sources);
  if (!result.nodes.length) return;
  if (rewrite) return result;
  const brief = opening ? [input,...answers].join('\n') : input;
  const learning = isGuidedLearning(brief);
  // The generated lesson is ordered prose. Hand-drawn links, if any, are
  // merged separately by reconcileTree and never removed here.
  if (learning && wantsQuestions(brief) && !sources.length) result.relations=[];
  result.intent = isIntent(data?.intent) ? data.intent : inferIntent(brief);
  const title=readMapTitle(data?.mapTitle);
  if(title) result.mapTitle=title;

  const nodes = allNodes(result.nodes);
  const contest = input.length <= 70 && /(?:电赛|竞赛|考试).{0,15}[a-z0-9一二三四五六七八九十]\s*题/i.test(input.normalize('NFKC'));
  if (contest && !/(?:发挥|选做|全部|所有|全做|完整|满分)/.test([input,...answers].join(' '))) {
    for (const n of nodes) {
      if (/^(?:完成|实现|测试)?(?:发挥部分|选做部分|选做题)/.test(n.label)) {
        for (const item of allNodes([n])) item.checked = false;
      }
    }
  }
  // A search summary can help identify a task but cannot establish completeness.
  const onlyNumber = /^(?:请|帮我|请帮我)?(?:完成|做|做完|搞定)?(?:20)?\d\d年?(?:全国大学生电子设计竞赛|电赛)[a-z]题[。.!！]?$/i.test(input.normalize('NFKC').replace(/\s/g,''));
  if (onlyNumber && !sources.some(s=>!s.url)) {
    for (const n of nodes) {
      if (!n.children.length && !n.clarification && /^(?:获取|查找|索取|下载|补充).{0,28}(?:原文|题面|赛题|PDF)/i.test(n.label)) n.checked=false;
    }
  }
  const questions = nodes.filter(n=>n.clarification);
  const mentionsSource = /原文|题面|材料|题目|赛题|statement|document|pdf/i;
  if (contest && !sources.some(s=>!s.url) && !answers.some(a=>mentionsSource.test(a)) &&
      questions.length < 3 && !questions.some(n=>mentionsSource.test(n.clarification!.question))) {
    const label = en?'Task statement':'赛题原文';
    const question = sources.length
      ? (en?'Can you attach the original PDF or paste the full task to verify the search excerpts?':'已检索到摘要。能上传赛题 PDF 或粘贴题面，核对完整要求吗？')
      : (en?'Can you attach the task PDF, paste the requirements, or enable search?':'请通过“参考资料”上传赛题 PDF、粘贴任务要求，或开启联网检索后重新拆解。');
    const request = nodes.find(n=>!n.children.length && !n.clarification && !n.evidence &&
      /请提供|请上传|请补充/.test(n.prompt) && mentionsSource.test(n.prompt));
    const missing = {pendingIdea:'question' as const,label,idea:question,prompt:label,checked:false,clarification:{question,options:[],multiple:false,status:'pending' as const}};
    if (request) Object.assign(request,missing);
    else result.nodes.unshift({...missing,id:createNodeId(),expanded:true,children:[]});
  }
  const current = allNodes(result.nodes).filter(n=>n.clarification);
  if (onlyNumber && !answers.length && current.length < 3 &&
      !current.some(n=>/交付|产出|成果|哪种形式|哪方面|什么帮助|deliverable/i.test(n.label+n.clarification!.question))) {
    const label = en?'Desired output':'交付形式';
    const question = en?'What should AI prepare for you?':'这次想让 AI 帮你产出什么？';
    const options = en?['Requirements checklist','Design review','Implementation plan','Report outline']:
      ['题面与验收清单','方案论证','分步实施计划','设计报告提纲'];
    result.nodes.push({pendingIdea:'question',id:createNodeId(),label,idea:question,prompt:label,checked:false,expanded:true,children:[],
      clarification:{question,options,multiple:false,status:'pending'}});
  }
  if (onlyNumber && !answers.length) {
    // Providers sometimes repeat deliverable options as whole unchecked
    // branches, or wrap a single question in a mandatory planning step.
    const choice = allNodes(result.nodes).find(n=>n.clarification && /交付|产出|成果|deliverable/i.test(n.label+n.clarification.question));
    if (choice) {
      result.nodes = result.nodes.flatMap(n=>{
        if (n===choice || n.evidence || n.clarification) return [n];
        if (/^(?:确定|明确|选择|确认).{0,10}(?:交付|产出|成果)/.test(n.label) && n.children.length && n.children.every(c=>!c.checked && !c.evidence && !c.children.length)) {
          const leaves = n.children.filter(c=>c.clarification);
          const options = n.children.filter(c=>!c.clarification).map(c=>c.label);
          if (options.length >= 2 && options.length <= 6) choice.clarification!.options = options;
          return leaves;
        }
        if (!n.checked && !n.children.length && choice.clarification!.options.includes(n.label)) return [];
        return [n];
      });
    }
    for (const n of result.nodes) {
      if (n.evidence && !n.children.length && /^(?:获取|确认|查找|提供).{0,25}(?:题面|原文|赛题)/.test(n.label) &&
          /[a-z]题/i.test(n.evidence.quote) && !sources.some(s=>!s.url)) {
        n.label = en?'Candidate task':'检索到的赛题';
        n.idea = n.evidence.quote;
        n.prompt = (en?'Verify the full task before proceeding. Search result: ':'先核对完整题面。检索到的候选赛题为“') + n.evidence.quote + (en?'':'”。');
        n.checked = true;
      }
    }
  }
  if (!contest && !existing && !sources.length && !answers.length) {
    const checked=nodes.filter(n=>n.checked && !n.pendingIdea);
    purposeChoice(result,input,data?.purpose,en);
    if (learning && result.nodes[1]?.openingQuestion) {
      result.nodes[0].label=en?'Study goal':'学习目标';
      result.nodes[1].label=en?'Study approach':'怎么复习';
    }
    // A new clarification replaces unchecked suggestions. Preserve the supplied
    // translation of the single original idea, never an assumed answer.
    if (target && result.nodes[0]?.originalIdea===input && !nodes.includes(result.nodes[0]) && checked.length===1)
      result.nodes[0].prompt=checked[0].prompt;
  }
  prepareExploration(result,data?.directions,input,contest || sources.length > 0);
  if (!allNodes(result.nodes).some(n=>n.checked)) {
    result.nodes.unshift({id:createNodeId(),label:en?'Original goal':'原始目标',idea:input,prompt:input,checked:true,expanded:true,children:[]});
  }
  const cross=target && (target==='both' || !matchesPromptLanguage(input,target));
  const selectedText=allNodes(result.nodes).filter(n=>n.checked && !n.pendingIdea);
  if (!cross && result.intent==='creative' && !sources.length && (!existing || opening)) {
    for (const n of selectedText) {
      if (narrowedPreference(brief,n.prompt)) return;
      if (narrowedPreference(brief,n.label)) n.label=en?'Creative constraints':'创作限制';
      if (n.idea && narrowedPreference(brief,n.idea)) n.originalIdea=n.idea=n.prompt;
    }
    if (result.mapTitle && narrowedPreference(brief,result.mapTitle)) delete result.mapTitle;
  }
  if (opening || (learning && !existing && !sources.length && !allNodes(result.nodes).some(n=>n.clarification))) {
    if (isPlaceholderMap(selectedText.map(n=>n.label))) return;
    const versions = target==='both' ? ['zh','en'] as const : [undefined];
    for (const lang of versions) {
      const complete=selectedText.map(n=>lang ? splitBilingual(n.prompt)?.[lang] : n.prompt).join('\n');
      if (tutoringGap(brief,complete)) return;
      if (opening && (complete.trim()===input.trim() || !complete.trim())) return;
      if (opening && !cross && (personalClaimAdded(brief,complete) || priorityBecameLimit(brief,complete) || uncertaintyLost(brief,complete) || revisionWarnings(brief,complete).length)) return;
    }
  }
  if (opening && !target) {
    const combined = selectedText.map(n=>n.prompt).join('\n');
    const actual=extractPromptVariables(combined), expected=extractPromptVariables(brief);
    if (expected.length!==actual.length || expected.some(v=>!actual.includes(v)) || duplicatedVariables(brief,combined).length || duplicatedVariables(combined,brief).length) return;
  }
  if (target) {
    const selected=allNodes(result.nodes).filter(n=>n.checked && !n.pendingIdea);
    if (!selected.length || selected.some(n=>!matchesPromptLanguage(n.prompt,target))) return;
    const expected=extractPromptVariables(brief);
    for(const lang of target==='both' ? ['zh','en'] as const : [target] as const) {
      const whole=selected.map(n=>splitBilingual(n.prompt)?.[lang] ?? n.prompt).join('\n');
      const actual=extractPromptVariables(whole);
      if (expected.length!==actual.length || expected.some(name=>!actual.includes(name)) || duplicatedVariables(brief,whole).length || duplicatedVariables(whole,brief).length) return;
      if (cross && translationWarnings(brief,whole).length) return;
    }
  }
  // Initial task prompts also copy from checked fragments. Missing literals or
  // invented variables must be repaired before a draft can be silently adopted.
  if (!cross && result.intent==='task' && !existing && !sources.length && !answers.length && !contest) {
    const selected=allNodes(result.nodes).filter(n=>n.checked && !n.pendingIdea);
    const complete=selected.map(n=>n.prompt).join('\n');
    const expected=extractPromptVariables(input), actual=extractPromptVariables(complete);
    if (expected.length!==actual.length || expected.some(name=>!actual.includes(name))) return;
    if (priorityBecameLimit(input,complete) || uncertaintyLost(input,complete) || personalClaimAdded(input,complete)) {
      // Preserve choices, without committing to a narrower scope or a claim
      // the author never made.
      result.nodes=[{id:selected[0].id,label:en?'My idea':'我的想法',idea:input,originalIdea:input,prompt:input,checked:true,expanded:true,children:[]},
        ...result.nodes.filter(n=>n.pendingIdea && !n.checked)];
      result.relations=[];
    } else if (revisionWarnings(input,complete).length || duplicatedVariables(input,complete).length) {
      if (selected.length!==1) return;
      selected[0].prompt=selected[0].idea=selected[0].originalIdea=input;
    }
  }
  // Non-task previews contain only the selected fragments, without the raw input.
  // Retry if a provider silently dropped a placeholder or borrowed one from evidence.
  if (!cross && result.intent !== 'task') {
    // First maps have no review step. For a single conversational fragment, keep
    // the original if the same candidate would require manual review in Polish.
    const checked=allNodes(result.nodes).filter(n=>n.checked && !n.pendingIdea);
    if (!existing && !sources.length && !answers.length && checked.length===1 && !checked[0].children.length) {
      const n=checked[0];
      const assessment=assessRevision(input,n.prompt,result.intent,en?'en':'zh',revisionWarnings(input,n.prompt));
      if (assessment.verdict==='review') n.prompt=n.idea=n.originalIdea=input;
    }
    const expected = extractPromptVariables(brief);
    const message = allNodes(result.nodes).filter(n=>n.checked && !n.pendingIdea).map(n=>n.prompt).join('\n');
    if (!existing && !sources.length && !answers.length && checked.length>1 &&
        (personalClaimAdded(input,message) || uncertaintyLost(input,message) || revisionWarnings(input,message).length)) return;
    const actual = extractPromptVariables(message);
    if (result.intent === 'knowledge' && !learning && !sources.length && !answers.length && input.length < 160) {
      // A short question must not be replaced with a scripted answer or an unsolicited lesson plan.
      const leading = /(?:先|直接|首先)(?:直接)?回答[“”"：: ]*(?:是|否|不|对|错|yes|no)|(?:first |directly )?answer ["“']?(?:yes|no)\b/i;
      const budget=requestMethod(input,result.intent) ? Math.max(140,input.length*3) : Math.max(85,input.length*3);
      if ((!leading.test(input) && leading.test(message)) || message.length > budget) {
        if (checked.length!==1 || checked[0].children.length || existing) return;
        checked[0].prompt=checked[0].idea=checked[0].originalIdea=input;
      }
    }
    if (expected.length !== actual.length || expected.some(name => !actual.includes(name)) || duplicatedVariables(brief,message).length) return;
  }
  // Only remove invalid prerequisites proposed in this response. Existing links
  // are reconciled afterwards and keep their normal validation warnings.
  const invalid = new Set(validateTree(result.nodes,result.relations)
    .filter(issue=>issue.type !== 'conflict').map(issue=>issue.relation));
  // Keep all source-backed details accessible without opening every leaf at once.
  if (allNodes(result.nodes).length > 10) {
    for (const n of result.nodes) {
      if (!allNodes([n]).some(item=>item.pendingIdea)) n.expanded = false;
    }
  }
  const ids = new Set(allNodes(result.nodes).map(n=>n.id));
  result.relations = result.relations.filter(r=>ids.has(r.fromId) && ids.has(r.toId) && !invalid.has(r));
  return result;
}

function collectQuestions(raw: string) {
  const data = extractJsonObject(raw);
  const candidates = data ? (Array.isArray(data.questions) ? data.questions : [data.question])
    : !/[{}\[\]]/.test(raw) && raw.length < 800 ? raw.split(/\n|(?<=[?？])/).filter(s=>/[?？]\s*$/.test(s)) : [];
  return candidates.map(q=>typeof q === 'string' ? q : q?.question)
    .filter((q):q is string=>typeof q === 'string' && !!q.trim() && q.length<=240).slice(0,3);
}

function localMap(input: string, questions: string[], en: boolean, allowPurpose: boolean): TreeDecomposeResult {
  const nodes: object[] = [{label:en?'Original goal':'原始目标',prompt:input,idea:input}];
  for (const [i,question] of questions.entries()) {
    const label=(en?'Clarification ':'待补充 ')+(i+1);
    nodes.push({label,idea:question,prompt:label,checked:false,clarification:{question,options:[]}});
  }
  const result = {...parseTreeDecomposeOutput(JSON.stringify({nodes})), intent:inferIntent(input)};
  if (allowPurpose) purposeChoice(result,input,undefined,en);
  prepareExploration(result,undefined,input,/(?:电赛|竞赛|考试).{0,15}题/i.test(input));
  return result;
}

type MapParams = {
  messages: ChatMessage[];
  input: string;
  sources: MapSource[];
  answers?: string[];
  en: boolean;
  rewrite: boolean;
  existing: boolean;
  /** Recompose a temporary purpose picker, never discard a manually edited map. */
  opening?: boolean;
  singleAttempt?: boolean;
  outputLanguage?: OutputLanguage;
  request: (messages:ChatMessage[],attempt:number)=>Promise<{text:string;reason?:string}>;
};

/** One bounded retry for bad model output. Transport errors and cancellation propagate. */
export async function generateMap(params: MapParams): Promise<{result:TreeDecomposeResult;notice:string}> {
  const {input, sources, en, rewrite, messages, existing} = params;
  const target=rewrite ? undefined : outputLanguage(params.outputLanguage);
  const allowPurpose = !existing && !sources.length && !params.answers?.length;
  let problem = '';
  const recompose = !rewrite && (params.opening || isGuidedLearning(input) || (!existing && !sources.length && requestMethod(input)));
  let overlap:TreeDecomposeResult|undefined;
  for (let attempt=0;attempt<(params.singleAttempt?1:2);attempt++) {
    const instructions = attempt ? messages.map(m=>m.role==='system' ? {...m,content:m.content+
      (overlap ? '\nRetry: the first node repeated restrictions from later nodes. Give only subject and requested outcome in the opening sentence. Move every boundary into the relevant later fragment once. The whole prompt must not appear in any one node.' :
      recompose ? '\nRetry: write valid JSON. Preserve the original observation, including the exact frequency, feeling, consequence and pace in checked prompts. Keep all numbers, units, materials, exclusions, uncertainties, quotes, and literal {{variables}}. Leave unknowns unspecified, including exam type and grade. No new prohibitions. Use the requested schema and languages. For reflection copy the first personal sentence verbatim before inviting one specific instance. For learning honour the requested sequence.' :
      target ? '\nRetry: produce compact JSON. Use just ONE checked node with no children for this draft. Keep a separate question if needed. Translate even when purpose is unclear. Keep labels separate. For both, supply prompt in English and promptZh in Chinese on each node. Preserve all numbers, quoted data, answer language, exclusions and exact {{variables}} once per original occurrence per version.' :
      '\nRetry: the previous response could not be used. Return one compact JSON object with nonempty nodes. Keep labels short. Include each literal {{variable}}, code block, quoted source, number, unit, prohibition and formatting restriction verbatim in the checked prompts. Copy the original in one checked node if splitting would lose anything. Use separate unchecked question nodes if evidence is missing. For a simple question copy it verbatim in one checked prompt. Never pre-answer it. No Markdown or prefatory text.') } : m) : messages;
    const {text,reason} = await params.request(instructions,attempt);
    if (reason === 'content_filter' || reason === 'refusal') throw Error(en?'The provider declined this request.':'服务商未接受此次请求。');
    const truncated=reason==='length' || reason==='max_tokens';
    const result = !truncated && readMap(text,input,sources,en,rewrite,params.answers ?? [],existing,target,params.opening);
    if (result) {
      if (!params.singleAttempt && !target && allowPurpose && recompose &&
          repeatedScope(input,allNodes(result.nodes).filter(n=>n.checked && !n.pendingIdea).map(n=>n.prompt))) {
        if (attempt) return {result,notice:en?'Some constraints may appear in multiple branches.':'部分限制可能在多个分支重复，请核对。'};
        overlap=result;
        continue;
      }
      const cited = allNodes(result.nodes).some(n=>n.evidence);
      const notice = sources.length && !cited ? (en?'No verified excerpts. Check the map against the sources.':'没有匹配到原文引句，请对照资料核实。') : '';
      return {result,notice};
    }
    if (overlap) return {result:overlap,notice:en?'Some constraints may appear in multiple branches.':'部分限制可能在多个分支重复，请核对。'};
    problem = truncated ? (en?'Response truncated':'回复被截断') : !text.trim() ? (en?'Empty response':'模型回复为空') : (en?'Invalid map format':'回复格式异常');
    if (!target && !rewrite && !truncated && !existing) {
      const questions = collectQuestions(text);
      if (questions.length) return {result:localMap(input,questions,en,allowPurpose),notice:en?'Questions from the model. Answer and remap.':'模型返回了追问，补充后可重新拆解。'};
    }
  }
  if (params.opening) throw Error(en?'Could not verify the new wording. Your answer was kept. Remap to retry.':'新稿未通过核对，原话和回答已保留。可从中心节点重新拆解。');
  if (target) throw languageError(en);
  if (existing) throw Error(problem + (en?' twice. Existing map preserved.':'，重试后仍不可用，已保留原图。'));
  if (rewrite) return { result:{nodes:splitSections(input),relations:[],thinking:''},notice:problem+(en?' · split locally':'，已按原文分段。') };
  // A malformed response is not evidence that the user left their goal unclear.
  // Only ask about a genuinely missing prerequisite. localMap also handles
  // bare intentions such as buying an item or naming something.
  const questions: string[] = [];
  if (!sources.length && !params.answers?.length && /(?:电赛|竞赛|考试).{0,15}[a-z0-9一二三四五六七八九十]\s*题/i.test(input.normalize('NFKC'))) {
    questions.push(en ? 'Can you attach the task or paste its requirements?' : '能上传题面或粘贴赛题要求吗？');
  }
  return { result: localMap(input, questions, en, allowPurpose),
    notice: problem + (en ? ' · original kept locally after one retry' : '，重试后已在本地保留原话。') };
}
