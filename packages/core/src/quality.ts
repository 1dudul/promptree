import type { Intent } from './intent.js';

export interface RevisionQuality {
  verdict: 'keep'|'review'|'useful';
  warnings: string[];
  benefit?: string;
  risk?: string;
}

// Shared by mapping, edits and direct polish. No response schema here.
export const wordingGuide = [
  'First classify the obstacle internally. If the object or source is missing, clarify only the decisive gap. For a usable but underspecified request, make one consequential improvement that uses the supplied detail. For a complete prompt, only remove actual friction. Keep personal conversation in the author’s voice.',
  'Test each change against a plausible bad answer. Could the answer still satisfy the revision while ignoring the distinctive constraint? If so, connect that constraint to what the recipient should do differently, without prescribing a solution. For a design constraint, state how someone can tell it works. For an uncertain decision ask what would tip the balance. Preserve open questions that already work.',
  'Do not write new personal beliefs, difficulties, goals or experiences in the speaker’s voice. Ask about a possible explanation instead of saying it is what the speaker thinks. Preserve uncertainty, exceptions, relative times and which facts apply to which person.',
  'Use the wording the recipient will actually see. Put an essential distinction there once, without extra process instructions or a list of generic checks.',
].join(' ');

export function personalClaimAdded(original: string, candidate: string) {
  const claim = /我(?:其实|主要|一直|就是)?(?:卡在|搞不懂的是|不理解的是|以为|原以为|一直觉得|最担心的是|害怕的是|更在意的是|更看重的是)|\bi (?:assumed|thought|believed|am stuck on|am worried about|care most about)\b/i;
  return claim.test(candidate) && !claim.test(original);
}

export function uncertaintyLost(original: string, candidate: string) {
  const uncertain = /还没定|未定|待定|尚未确定|可能|预计|暂定|尚未确认|还没确定|不确定|未敲定|有待确认|还没确认|或许|不一定|\b(?:might|tentative|unconfirmed|provisional|not confirmed|may be|tbd)\b/i;
  return uncertain.test(original) && !uncertain.test(candidate);
}

export const qualityGuide = [
  'Compare candidate to the ORIGINAL, independently of numeric scores. Check who is asking whom, absolute vs tentative claims, all limits and prohibitions, what new information changes the answer, and whether extra detail would burden the speaker.',
  'Adding a generic adjective or a request that several ideas be different is not information gain. Identify how the response would change for THIS topic. State an optional, concrete axis of variation when useful, otherwise keep the original.',
  'Set risk to an empty string unless you can point to a specific likely error, unsupported assumption or changed user constraint in the candidate. Do not speculate about a possible preference for brevity or describe the absence of risk.',
  'Return "quality":{"benefit":"specific difference it makes to the downstream answer, or empty string","risk":"a concrete trade-off, changed intent, lost constraint or unwarranted addition, or empty string"}. Write in the advice language. Do not invent gains or risks. If the edit adds no value, return the original text verbatim. User-directed changes in tone or formatting can themselves be valuable.',
].join(' ');
function note(value:unknown) {
  return typeof value==='string' && value.trim().length<=240 ? value.trim() : '';
}
function norm(s:string) { return s.normalize('NFKC').toLowerCase().replace(/\s/g,''); }
// Ignore only a change in request phrasing. Do not strip arbitrary punctuation,
// negations or other words that could change literals, scope or modality.
export function equivalentRequest(original: string, candidate: string): boolean {
  const phrasing = (s: string) => s.trim()
    .replace(/(?<!不|没|无|非|毋)需要(?=覆盖|保留|包含|支持|提供|显示|列出|输出|检查|说明|验证|返回|满足|遵守|实现)/gu, '要')
    .replace(/^(?:请帮我|麻烦帮我|帮我)(?=写|改|整理|分析|解释|翻译|总结|列出|检查|设计|生成)/u, '请')
    .replace(/^(?:please |could you please |can you please )(?=[a-z])/i, 'please ');
  const generic=/(?:请)?(?:根据|结合|基于)(?:以上|这些|上述|这个)(?:内容|情况|信息|取舍|条件|因素)(?:帮我)?(?:判断|分析|比较|评估)(?:一下)?[。！!]?$/u;
  if (original.trim()!==candidate.trim() && /[？?]$/.test(original.trim()) && candidate.trim().startsWith(original.trim()) &&
      candidate.trim().slice(original.trim().length).trim().replace(generic,'')==='') return true;
  return original.trim() !== candidate.trim() && phrasing(original) === phrasing(candidate);
}
function quantities(text:string) {
  const pattern = /\d+(?:\.\d+)?(?:\s*(?:%|秒|分钟|小时|个|(?:words?|characters?|minutes?|hours?|seconds?|ms|km|cm|mm|kg|mg|kb|mb|gb|tb|hz|khz|mhz|ghz|px|usd|cny)\b))?/g;
  return (text.normalize('NFKC').toLowerCase().match(pattern) ?? []).map(norm);
}
// Apply per action, so a valid restriction on storage does not excuse changing
// a separate development priority into a hard exclusion.
export function priorityBecameLimit(original:string,candidate:string) {
  const priority=/(?:先|优先|首先)(?:做|支持|实现|完成|构建|开发|处理|考虑)|\b(?:first|initially|prioriti[sz]e)\b/i;
  const hard=/(?:只|仅)(?:做|实现|支持|开发|处理|考虑)|(?:范围|功能)(?:限于|仅限)|\b(?:first|initially)\s+only\b|\bonly (?:build|support|implement|handle)\b/i;
  return priority.test(original) && !hard.test(original) && hard.test(candidate);
}
export function assessRevision(original:string,candidate:string,intent:Intent,language:string,
  literals:string[]=[], feedback?:unknown, explicit=false, translated=false):RevisionQuality {
  if (original.trim()===candidate.trim()) return {verdict:'keep',warnings:[]};
  const raw=feedback as {benefit?:unknown;risk?:unknown}|undefined;
  const benefit=note(raw?.benefit);
  const concern=note(raw?.risk);
  const clear=/^(?:无|没有风险|未发现(?:风险|问题|明显风险)|没有|未改变|不涉及|没有改变(?:决策)?意图(?:或增加新要求)?|none|no (?:change|risk|material risk)|n\/a)[.。！!\s]*$/i;
  // A model may use the risk field to confirm a check. Only discard a plain
  // assurance. Keep mixed statements and independent local warnings intact.
  const assurance=/^(?:未|没有)(?:新增|添加|引入)[^；，,。！？]{1,24}(?:[；，,]只是(?:把|将)?原(?:句|文)已有的[^；，,。！？]{1,45})?[。.]?$/;
  const mixed=/但|可能|却|仍|不过|风险|遗漏|改变|丢失|不|导致|缺|使得|造成|误|删|忽略/;
  const risk=clear.test(concern) || (assurance.test(concern) && !mixed.test(concern)) ? '' : concern;
  const warnings=[...literals];
  // Cross-language fidelity was checked per version. Literal word comparisons
  // here would flag legitimate translations of units and conversation boundaries.
  if (translated) {
    if (risk) warnings.push(risk);
    return {verdict:warnings.length?'review':'useful',warnings,benefit,risk};
  }
  const warn=(zh:string,en:string)=>warnings.push(language==='en'?en:zh);
  const a=norm(original), b=norm(candidate);
  const newNumbers=new Set(quantities(candidate));
  const missing=quantities(original).filter(x=>!newNumbers.has(x) && !literals.some(y=>norm(y).includes(x)));
  if (missing.length) warnings.push(...missing);
  const boundaries=[
    /(?:别|不要|不用|不想|无需|不用急着|先不).{0,6}(?:建议|支招|出主意|劝我)|\b(?:no advice|just listen|don.t (?:give|offer) advice)\b/i,
    /(?:一次|每轮|每次).{0,6}(?:一个问题|一个细节|一件事)|one question at a time/i,
    /(?:不|切勿|禁止|别|避免).{0,4}(?:猜测|推测|臆测|猜原因)|(?:do not|don.t|never) (?:guess|speculate)/i,
  ];
  for(const rule of boundaries) {
    const match=original.match(rule);
    if (match && !rule.test(candidate)) warnings.push(match[0]);
  }
  if (!explicit) {
    const compact=(s:string)=>s.replace(/[\p{P}\p{S}]/gu,'');
    const prior=compact(a), revised=compact(b);
    const addition=revised.startsWith(prior) ? revised.slice(prior.length) : '';
    if (/^(?:.{0,9}(?:要有区别|各不相同|各有特色|尽量多样|清晰准确|清晰明了|高质量|具体详细)|(?:make|keep)(?:the)?(?:ideas|them|answers?)(?:different|distinct|clear|unique))$/.test(addition))
      warn('新增内容较笼统，可能不会改善回答','The extra wording is generic and may not improve the reply');
    if (personalClaimAdded(original,candidate))
      warn('改稿替你补充了个人判断或困惑','The edit attributes a new belief or difficulty to you');
    if (uncertaintyLost(original,candidate))
      warn('原文的未定事项可能被写成了定论','An uncertain detail may have become a firm commitment');
    const interview = /(?:(?:[，。？—]|^)是指.{1,24}还是|你(?:是指|指的(?:是)?|说的.+?是|想给什么|想让(?:我|AI)|希望我|需要我)|(?:可以|能否|能不能|请)(?:先|再|简单|具体)?(?:说一下|说说你|告诉我你|提供一下)|\b(?:do you mean|what would you like me to|could you tell me your)\b)/i;
    if (interview.test(candidate) && !interview.test(original)) warn('改稿中出现了对用户的反问','The edit appears to ask the user a clarification');
    const suppressAdvice=/(?:不要|别|不必|无需|不用).{0,5}(?:替我|帮我|直接|具体|明确|给出).{0,5}(?:决定|判断|推荐|做选择|建议)|\b(?:don.t|do not|avoid) (?:recommend|decid|choos)/i;
    if (intent==='decision' && suppressAdvice.test(candidate) && !suppressAdvice.test(original))
      warn('改稿限制了对方给出建议或判断','The edit restricts recommendations or judgment');
    const either=/(?:可运行|实现|代码|原型|程序|应用|工具|成品).{0,12}(?:或|或者).{0,6}(?:实现方案|设计方案|方案|思路|计划|代码)|\b(?:code|implementation|prototype) or (?:a )?(?:plan|design|proposal)\b/i;
    if (intent==='task' && either.test(candidate) && !either.test(original))
      warn('增加了互相替代的交付物，核对你实际想要的结果','Alternative deliverables were introduced');
    if (intent==='decision' && /我|\bI\b/.test(original) && !/你(?:能接受|更在意|的预算|最看重)/.test(original)
      && /你(?:能接受|更在意|的预算|最看重)/.test(candidate)) warn('核对提问者和决策者是否对调','Check whether the speaker and decision maker were reversed');
    if (intent!=='task' && !/交付要求|验收标准|deliverables|acceptance criteria/i.test(original) && /交付要求|验收标准|deliverables|acceptance criteria/i.test(candidate))
      warn('对话被加上了任务模板','A task template was added to a conversation');
    if (['casual','emotional','reflection'].includes(intent) && b.length>Math.max(a.length*2.2,60))
      warn('改稿扩写较多，核对口吻和对话节奏','Substantial expansion. Check tone and pace');
    if (intent==='emotional' && !/诊断|抑郁症|焦虑症|diagnos/i.test(original) && /诊断|抑郁症|焦虑症|diagnos/i.test(candidate))
      warn('引入了原文没有的诊断表述','Added diagnostic language');
    // A rewrite may silently turn one creative constraint into several.
    // Compare the scope of short prohibitions, including joined extra exclusions.
    const prohibitions=/(?:禁止|不要|不得|不写|不含|不加|不能有|不允许|不出现|严禁|(?:^|[,.!?\s])(?:without|do not|no)\s+)[^，,。.!！?？;；\n]{1,36}/gi;
    const restrictions=(s:string)=>(s.match(prohibitions)??[]).map(norm);
    const from=restrictions(original), to=restrictions(candidate);
    if (intent==='creative' && (from.some(x=>!to.includes(x)) || to.some(x=>!from.includes(x))))
      warn('禁止事项有变化，核对是否扩大或缩小了创作范围','Check whether the edit changed the creative restrictions');
    if (intent==='task' && priorityBecameLimit(original,candidate))
      warn('优先事项被改成了范围限制','A priority became an exclusion');
    const creativeMandate=/(?:必须|应该|需要|应当).{0,20}(?:成为|作为|融入|利用|体现)|\b(?:must|should|needs? to) (?:use|include|feature|become|be part of|incorporate|rely on)\b/i;
    if(intent==='creative' && creativeMandate.test(candidate) && !creativeMandate.test(original))
      warn('新增了创作手法，核对是否会限制其他方案','Check whether an added creative requirement rules out valid alternatives');
    const implementationChoice=/(?:按钮|按键|菜单|弹窗|提示语?|标签)(?:文案|文字|标题|名称)?(?:显示|改为|改成|写成|变为|命名为|恢复为)[“「"']|(?:button|label) (?:says|reads|labelled|labeled) [“"']/i;
    if (intent==='task' && implementationChoice.test(candidate) && !implementationChoice.test(original))
      warn('新增了具体界面文案，核对是否属于用户要求','The edit introduces new UI copy');
    const stack=/(?:必须|请使用|要求使用|采用|基于|使用|改用|引入|\b(?:use|install|buil[dt] with|switch to)\s+)\s*(React|Vue|Svelte|Angular|Tailwind(?: CSS)?|Next\.js|Express|Django|Flask|pytest|Jest|Vitest|Docker|MySQL|PostgreSQL|SQLite|Redis)\b/gi;
    if (intent==='task' && Array.from(candidate.matchAll(stack)).some(([,tool])=>!a.includes(norm(tool))))
      warn('新增了技术选型或依赖','The edit introduces a technology or dependency');
    const structure=/(?:分成?|至少|恰好|必须|不少于|列出|不少於|exactly|at least)\s*[一二三四五六七八九十两\d]+\s*(?:段|页|个|种|步|条|字|words?|examples?|steps?)/i;
    if (structure.test(candidate) && !structure.test(original)) warn('新增了数量或格式限制','New quantity or format constraint');
    if (prior===revised)
      warn('仅标点或排版有变化','Only punctuation or formatting changed');
    if (raw && typeof raw.benefit==='string' && !benefit) warn('没有说明这处改动的收益','No specific benefit identified');
  }
  if (risk) warnings.push(risk);
  return {verdict:warnings.length?'review':'useful',warnings:[...new Set(warnings)],benefit,risk};
}
