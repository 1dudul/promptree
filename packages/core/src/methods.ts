import { inferIntent, type Intent } from './intent.js';
import { inferPromptDomain, isGuidedLearning, type PromptDomain } from './skills.js';

// Each method describes the useful difference in the *recipient's answer*.
// These are composition hints, not permanent user constraints or extra API calls.
type Method = { focus:string; parts:string[]; optional?:string };
const methods = {
  coding: {
    focus:'Find the nearest case a naive implementation would get wrong. Turn the stated behavior and its exception into observable outcomes. Where identity or matching matters ask which information can distinguish the cases and how to handle insufficient evidence. Restating the outcomes does not address this. Never assume an identifier exists, choose a stack, or ask the user to design the solution.',
    parts:['requested artifact and scope only','trigger and observable effect','similar-looking case that should behave differently, when relevant','ask how to distinguish those cases and what happens with insufficient information, only when relevant'],
    optional:'a boundary case that could expose a defect',
  },
  writing: {
    focus:'Identify the reader and the risky inference they might draw. Use supplied facts to steer what the reader must understand, what remains conditional and what the author can actually commit to. Keep the natural relationship and level of formality. Do not supply a new date, explanation, commitment or follow-up policy.',
    parts:['message type, recipient and purpose','known facts and what remains tentative. Keep any earliest date as a lower bound, never an approximate date or promise','tone boundary. For external updates ask the writer to stay within the known facts and commitments'],
    optional:'one alternative framing for a real communication risk',
  },
  research: {
    focus:'For requests to analyze supplied observations use intent task. Have the recipient compare like with like using the actual denominators and units, distinguish observation from explanation, and test a plausible competing explanation already in the request. Ask for the missing like-for-like comparison that would separate them, not just a general caveat about uncertainty. Do not invent results, sample design or citations. Do not prescribe statistics for a qualitative question.',
    parts:['question the analysis must resolve','evidence with original units and a fair comparison basis','state the competing explanation and ask what like-for-like comparison would distinguish the two explanations'],
    optional:'an additional check if the relevant evidence is available',
  },
  everyday: {
    focus:'For planning, connect each concrete constraint to a choice the plan must make. Work backwards from a hard finish, then have the recipient present a consistent forward sequence. If resources are shared, ask them to check that the prior step frees each resource before its next use. Keep stated transition time or uncertainty. Never add fixed times, equipment, errands or a new obligation.',
    parts:['name the plan and time window only, no substeps or obligations yet','sequence activities so the scarce resource is free for the next step, or account for uncertain duration','reserve time for remaining obligations by planning backwards, then show one consistent sequence in execution order'],
    optional:'a fallback if the tightest part overruns',
  },
  concept: {
    focus:'Keep the learner’s starting intuition. Ask how to compare the observations fairly. Use only terms already supplied. Clarify what is held fixed as a tentative question. Do not introduce a second technical term, a theory or a distinction as a fact. Never assume two terms denote different things. No chain of extra questions or implied solution.',
    parts:['starting intuition and puzzle verbatim','a SINGLE short follow-up on how a quantity changes if another given quantity stays fixed. No new terms, answer or extra subquestions'],
  },
  decision: {
    focus:'Preserve the actual choice, the known options and what is uncertain. Tie the recommendation to the condition that would reverse it. For fixed versus repeated costs ask for the break-even point in comparable units. Where the horizon is uncertain, discuss what happens to the purchased asset at that point without assuming any resale price or usage. Where a time period and usage units differ, avoid assuming frequency or that those periods are mutually exclusive options. Answer conditionally instead of asking the author to supply unknown quantities.',
    parts:['only the options and the choice, no costs or conditions yet','known costs or trade-off and where the balance would shift, using the stated units','uncertainty and what would reverse the recommendation'],
    optional:'one non-obvious consideration grounded in the user’s circumstances',
  },
  creative: {
    focus:'Name a plausible alternative reading of the scene and ask what makes the intended one recognizable. Leave how it is done entirely open. Copy stated restrictions as written. A preference about using a device for one effect is not a ban on the device. Never prescribe a motif, clue, specific sensory channel, fixed number, implementation or output format.',
    parts:['ask for the creative work by subject and medium ONLY. Do not mention location, style, resources or restrictions here','copy each resource and restriction verbatim here only, with a neutral label','ask how the audience will recognize the intended effect under those conditions. No prescribed method'],
    optional:'a distinct creative angle the author could choose',
  },
  discussion: {
    focus:'Use the actual tension in the observations. Ask what would distinguish opposing interpretations or change the conclusion. If different steps got faster and slower, ask how to judge the result across the whole process, including work shifted to someone else. The comparison across both observations is essential to the original judgment. It goes inside the checked question, never as an optional suggestion. Do not invent a start or end point that omits either observation. Keep it conversational and open. Do not force a report, metrics list or argument for one side.',
    parts:['observed facts on both sides only, no question yet','ask the original question and name the fair basis for judgment across both sides, in the same sentence'],
  },
  reflection: {
    focus:'Anchor the exploration in the moment the speaker actually described. If they want a guided conversation, invite noticing what happened immediately before or after the choice. Keep the cause open. Respect the exact pace and wait for an answer. Put one brief invitation to start with a single concrete instance in the revised message if the author has not already said where to begin. A pace alone does not locate that moment. Do not write the actual question on behalf of the recipient, give a list of possible motives or attach a diagnosis.',
    parts:['copy the original observation verbatim, including exact frequency and the feeling or consequence that follows','what I want to understand by revisiting one particular instance','copy my pacing instruction verbatim, wait for my reply'],
  },
  listen: {
    focus:'Preserve this already personal message verbatim. Its tone, ambiguity and boundaries carry the meaning. Use a short subject-specific label. No advice, diagnosis, interview, task structure, suggested improvements or follow-up instructions.',
    parts:['the original exchange preserved as one thought'],
  },
} satisfies Record<string,Method>;

const taskDomains:Partial<Record<PromptDomain,Method>> = {coding:methods.coding,writing:methods.writing,research:methods.research,creative:methods.creative,everyday:methods.everyday,decision:methods.decision};

/** A preference about how to use a technique is weaker than banning it.
 * Only detect an explicit narrowing of the same named technique. */
export function narrowedPreference(source:string,draft:string) {
  const items=source.matchAll(/(?:不想|不太想|尽量不|避免)(?:依赖|依靠|靠|用)([\u3400-\u9fff]{2,8}?)(?:来|去|做|表现|表达|制造|营造|煽情|说明|解释|烘托|推动|吸引)|\b(?:avoid relying on|rather not (?:rely on|use)) ([a-z-]+) (?:to|for)\b/gi);
  for (const [,zh,en] of items) {
    const ban=zh ? new RegExp('(?:无|禁止|不许|不能有|不允许|不得使用|不要使用|不用|杜绝)'+zh+'(?!来|去|做|表现|表达|制造|营造|煽情|说明|解释|烘托|推动|吸引)')
      : new RegExp('\\b(?:no|without|ban|never use) '+en+'\\b(?! (?:to|for)\\b)','i');
    if (ban.test(draft) && !ban.test(source)) return true;
  }
  return false;
}
const transformation=/(?:翻译|译成|改写|润色|逐字|照抄|提取|只输出|原文如下|只改|只返回)|\b(?:translate|rewrite|extract|transcribe|proofread|return only|output only|verbatim)\b/i;

/** A specific obstacle deserves a method. Do not impose a workflow on a bare
 * intention, quoted source, simple exchange, or a single factual question. */
export function requestMethod(text:string, intent:Intent=inferIntent(text)): Method|undefined {
  const input=text.trim();
  if (!input || input.length>1800 || transformation.test(input) || isGuidedLearning(input) || /(?:电赛|竞赛|考试).{0,15}[a-z0-9一二三四五六七八九十]\s*题/i.test(input.normalize('NFKC'))) return;
  if (intent==='casual' || intent==='emotional') return methods.listen;
  const outside=input.replace(/“[^”]*”|「[^」]*」|"[^"\n]*"|\x60[^\x60]*\x60/g,' ');
  const multiple=outside.split(/[,，。！!？?；;\n]|\.\s/).filter(x=>x.trim().length>1).length>1;
  const tension=/但|反而|明明|却|还是|担心|限制|只能|只有|不想|不能|不要|不得|一边|每次|\b(?:but|while|although|only|without|instead|despite|must|versus|vs|can't|cannot|still)\b/i.test(outside);
  if (!multiple && !tension) return;
  switch (intent) {
    case 'discussion': return tension ? methods.discussion : undefined;
    case 'decision': return methods.decision;
    case 'creative': return methods.creative;
    case 'reflection': return /陪我|梳理|引导|问我|提问|一次只问|\b(?:ask me|talk (?:it|this) through|walk me through|help me understand myself)\b/i.test(outside) ? methods.reflection : undefined;
    case 'knowledge': return tension || /原理|为什么|区别|怎么理解|\b(?:why|difference|confus\w*)\b/i.test(outside) ? methods.concept : undefined;
    case 'task': {
      const domain=inferPromptDomain(outside,intent);
      return domain && taskDomains[domain];
    }
  }
}

export function methodGuide(method:Method, stage:'map'|'polish'|'score') {
  const common='Apply this method only if it fits the actual request. Preserve explicit choices and constraints over the method. '+method.focus;
  if(stage==='score') return 'Evaluate the effect on this exact request. Treat this as a lens only, not a checklist or mandatory deliverables. '+method.focus;
  if(method===methods.listen) return common+' Preserve requested translation if applicable. Keep all sentences in one node. Return no directions or children.';
  const guide=common+' Put the useful distinction IN the prompt, not just in labels, advice or optional ideas. Each addition must change how a plausible weak response would handle a specific detail. No new facts, unrelated analysis or invented decisions. Keep the result concise. Never repeat the original in full and then restate its clauses.';
  if(stage==='polish') return guide+' Keep a natural message. Merge overlapping sentences. A paraphrase of the stated constraints alone is not a useful revision. Remove improvements that the user has already expressed clearly.'+
    (method===methods.creative?' State only what the audience should perceive. Finish with a short open question about what distinguishes the intended effect from an alternative reading. Never specify a time, a clue, an event or what just happened. Leave all creative devices in advice.':'');
  return [guide,
    'For a multi-part request use sibling nodes in this reading order where relevant: '+method.parts.join(' → ')+'. Use the person’s own topic for short labels. These are roles, not labels. Merge or omit inapplicable parts. Keep one question intact when it cannot be split naturally. A label and idea must preserve any qualifiers from the prompt. Prefer a neutral topic over an abbreviated ban.',
    'Use distinct top-level nodes, not a summary with children. Each condition, number or boundary belongs in exactly one fragment. Read the joined prompt again. Remove repeated meanings even if phrased differently. Prefer one short sentence per node. Ask a clarification only if no useful conditional answer is possible. Do not ask the user to solve the task. For prose, relations must be [].',
    'Treat the schema as a maximum for this short message. Each checked node must make a unique difference when unchecked. Merge redundant fragments. Do not explain an instruction by repeating its opposite. Preserve explicit requirements over length.',
    method.optional ? 'When useful, include one unchecked suggestion under the relevant branch: '+method.optional+'. Give the concrete benefit in reason. Keep it outside the checked text.' : 'Keep extra avenues in optional directions, outside the checked text.',
  ].join(' ');
}

/** A summary may repeat a whole set of independently editable constraints.
 * Only flag verbatim fragments from the author's own brief on a new map. */
export function repeatedScope(source:string, fragments:string[]) {
  if (fragments.length<2) return false;
  const normalize=(s:string)=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,'');
  const [first,...rest]=fragments.map(normalize);
  const brief=normalize(source).replace(/[\p{P}]/gu,'');
  // An opening node copying every clause defeats toggling individual later
  // branches. A single original observation with a follow-up is legitimate.
  if (rest.length>=2 && brief.length>=20 && first.replace(/[\p{P}]/gu,'').includes(brief)
      && source.split(/[，,；;。.!?！？\n]/).filter(x=>x.trim()).length>=3) return true;
  const clauses=source.split(/[，。！？；,;!?\n]|\.\s/).map(c=>c.trim()).filter(c=>
    /^(?:也?不[要能想用]|别|只能|只有|仅限|不得|禁止|without |only |no |don't |do not )/i.test(c));
  return clauses.some(c=>{
    const key=normalize(c);
    return key.length>=5 && first.includes(key) && rest.some(n=>n.includes(key));
  });
}

/** Prompt fragments remain individually selectable after composition. */
export function methodSchema(method:Method, intent:Intent, bilingual:boolean) {
  const node=(role:string,id:string)=>({id,label:'concrete short topic',idea:'short thought',
    ...(bilingual?{promptZh:'Chinese fragment'}:{}),prompt:role,basis:'explicit',checked:true});
  return JSON.stringify({mapTitle:'subject and goal',intent,
    nodes:method.parts.map((part,i)=>({
      ...node(part,'n'+(i+1)),
      ...(i===method.parts.length-1 && method.optional ? {children:[{
        ...node(method.optional,'optional'),basis:'suggestion',checked:false,reason:'why it might help',
      }]}:{}),
    })),relations:[],directions:[],
  });
}
