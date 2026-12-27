import { revisionWarnings } from './fidelity.js';

/** Undefined means keep the prompt's own language, independent of interface locale. */
export type OutputLanguage = 'en' | 'zh' | 'both';
export function outputLanguage(value: unknown): OutputLanguage | undefined {
  return value === 'en' || value === 'zh' || value === 'both' ? value : undefined;
}

export function bilingualPrompt(zh:string,en:string) {
  return '[中文]\n'+zh.trim()+'\n\n[English]\n'+en.trim();
}
export function splitBilingual(text:string) {
  const match = /^\[中文\]\s*\n([\s\S]+?)\n\s*\[English\]\s*\n([\s\S]+)$/i.exec(text.trim());
  if (match && match[1].trim() && match[2].trim()) return {zh:match[1].trim(),en:match[2].trim()};
}
export function promptLanguageParts(text:string) {
  const parts=splitBilingual(text);
  return parts ? [parts.zh,parts.en] : [text];
}

// Keep the target beside the data. The requested response language belongs to the recipient.
export function languageFields(target:OutputLanguage|undefined,field:'prompt'|'candidate',source:string) {
  if (!target) return {};
  const answerLanguage=/中文|英文|英语|汉语|翻译|译成|\b(?:chinese|english|translate)\b/i.test(source)
    ? 'Keep the original deliverable language instructions unchanged.'
    : 'The source does not specify Chinese or English for the answer. Leave the answer language unspecified.';
  const recipient=/客户|客户群|顾客|甲方|买家|\b(?:customer|client|buyer)s?\b/i.test(source);
  const status=/交期|寄出|发货|交付|订单|进度|进展|退款|\b(?:shipping|shipped|delivery|status|progress|order|refund)\b/i.test(source);
  return {outputLanguage:target, answerLanguage,
    ...(recipient && status && {writingBoundary:'Include in the prompt itself: use only the supplied facts and make no additional promises, even routine follow-ups. Keep any follow-up already authorized.'}),
    requiredFields:target==='both'
    ? {[field]:'English instructions',[field+'Zh']:'简体中文提示词'}
    : {[field]:target==='en'?'English prompt only':'简体中文提示词'}};
}

// Quoted data, a placeholder or a code listing is not a language signal.
function prose(text:string) {
  return text.replace(/\{\{[^{}\n]+\}\}|\x60{3}[\s\S]*?\x60{3}|\x60[^\x60\n]*\x60|https?:\/\/\S+|“[^”]*”|「[^」]*」|"[^"\n]+"/gi,' ');
}
export function matchesPromptLanguage(text:string, target:OutputLanguage): boolean {
  const pair=splitBilingual(text);
  if(target==='both') return !!pair && matchesPromptLanguage(pair.zh,'zh') && matchesPromptLanguage(pair.en,'en');
  if(pair || !text.trim()) return false;
  const natural=prose(text);
  const han=natural.match(/\p{Script=Han}/gu)?.length ?? 0;
  const words=natural.match(/[A-Za-z]+/g)?.length ?? 0;
  if (target==='zh') return han>0 && (words<=3 || han*3>=words);
  // A short untranslated edit at the end of a long English draft still needs a conversion.
  if (natural.split(/\n+/).some(line=>/\p{Script=Han}{4}/u.test(line) && !/[a-z]{2}/i.test(line))) return false;
  return words>0 && (han===0 || words>=han*2);
}

export function languageRule(target: OutputLanguage | undefined, field: 'prompt' | 'candidate') {
  if (!target) return '';
  const where = field === 'candidate' ? 'the candidate' : 'every prompt field including children';
  const output = target === 'both'
    ? 'Write '+where+' in English. Add a sibling string field "'+field+'Zh" in Simplified Chinese containing the same requirements. Give two complete equivalent versions, without language headings. Each version must preserve the exact placeholder names and multiplicities independently.'
    : 'Write '+where+' in natural '+(target==='en'?'English':'Simplified Chinese')+' even if the source is in a different language.';
  return [
    'OUTPUT LANGUAGE OVERRIDE for the outer prompt only. This overrides any preference for original language, unchanged wording or verbatim copying of the request. '+output,
    'Even if editing is unnecessary or clarification is pending, translate the existing request faithfully. Do not answer it. Keep facts, uncertainties, quantities, names, identifiers, code, URLs, quoted source text and {{variables}} verbatim. Keep digits as digits. Use natural idioms of the target language. Render explicit prohibitions with explicit negatives. Preserve any specified language of the requested deliverable as a separate instruction. Translate the instruction around source material, never the data itself. Never add or remove a request for the eventual answer to be in a particular language.',
    field==='prompt' ? 'Keep labels, ideas, clarification options and optional directions in the source language. Write only the prompt fields for the recipient. Each fragment should contribute a distinct requirement. For a placeholder put it on ONE checked node only per source occurrence, even when writing child nodes. Other nodes refer to the supplied material without braces. For unclear or missing purpose the idea field stays verbatim but prompt still requires translation. No extra criteria or relation labels.' : 'Keep feedback in the interface language. A language change alone does not earn a higher score. Return all required marks and feedback.',
  ].join(' ');
}

export function languageError(en:boolean) {
  return new Error(en ? 'Output language or protected details did not match. Original kept.' : 'Output language · 生成语言或关键信息不符合要求，已保留原稿。');
}

// Match quantity, unit and bound together. A bare number elsewhere in a
// quotation, order number or another line is not evidence for a price or limit.
function measures(raw:string) {
  const text=raw.normalize('NFKC').toLowerCase().replace(/\b(\d+),(?=\d{3}\b)/g,'$1');
  const units:[string,RegExp][]=[
    ['CNY',/^(?:元|人民币|yuan\b|rmb\b|cny\b)/],['USD',/^(?:美元|美金|dollars?\b|usd\b)/],
    ['ms',/^(?:毫秒|ms\b|milliseconds?\b)/],['s',/^(?:秒|seconds?\b|secs?\b)/],['min',/^(?:分钟|minutes?\b|mins?\b)/],['h',/^(?:小时|hours?\b|hrs?\b)/],
    ['day',/^(?:天|日内|days?\b)/],['week',/^(?:周|星期|weeks?\b)/],['month',/^(?:个月|months?\b)/],
    ['%',/^(?:%|percent\b)/],['GB',/^gb\b/],['MB',/^mb\b/],['km',/^(?:公里|km\b|kilometers?\b)/],['px',/^(?:像素|px\b)/],
  ];
  const found=[];
  for (const m of text.matchAll(/\d+(?:\.\d+)?/g)) {
    let before=text.slice(Math.max(0,m.index-46),m.index).trimEnd();
    const prefix=before.match(/(?:人民币|美元|usd|cny|rmb|[$¥])$/)?.[0];
    if (prefix) before=before.slice(0,-prefix.length).trimEnd();
    const tail=text.slice(m.index+m[0].length).replace(/^[\s-]*/,'');
    const unit=prefix ? (/人民币|cny|rmb|¥/.test(prefix)?'CNY':'USD') : units.find(([,pattern])=>pattern.test(tail))?.[0];
    const bound=/(?:最多|不超过|不多于|至多|不晚于|上限为?|≤|<=|at most|up to|no (?:more|later) than|within|capped at|maximum of|must not exceed|do not exceed)$/.test(before)?'max'
      : /(?:至少|不少于|不低于|下限为?|≥|>=|at least|no (?:less|fewer) than|minimum of)$/.test(before)?'min'
      : /(?:小于|低于|<|less than|under)$/.test(before)?'less'
      : /(?:大于|高于|>|more than|over)$/.test(before)?'more':'';
    if(unit || bound) found.push({number:m[0],unit,bound});
  }
  return found;
}

// Cross-language literal checks. Word-based warnings (e.g. “每次”) cannot be
// tested by exact string comparison after translation. Keep machine literals,
// non-disclosure, uncertainty and explicit answer-language boundaries intact.
export function translationWarnings(source:string, text:string): string[] {
  const problems:string[]=[];
  const pool=measures(text);
  for (const term of measures(source)) {
    const index=pool.findIndex(other=>other.number===term.number && (!term.unit || term.unit===other.unit) && (!term.bound || term.bound===other.bound));
    if(index<0) problems.push([term.bound,term.number,term.unit].filter(Boolean).join(' '));
    else pool.splice(index,1);
  }
  const absent=revisionWarnings(source,text).filter(x=> /[\x60]|https?:\/\/|^(?:jsonl?|csv|html|xml|markdown|tsv|yaml)$/i.test(x));
  const fixed=source.replace(/％/g,'%').match(/\x60{3}[\s\S]*?\x60{3}|\x60[^\x60\n]+\x60|https?:\/\/[^\s<>，。！？）”]+|\b[A-Z][A-Z\d]+-\d+[A-Z\d-]*\b|\d+(?:\.\d+)?%?/g) ?? [];
  const normalize=(s:string)=>s.replace(/\r\n/g,'\n').replace(/％/g,'%');
  const actual=normalize(text);
  const digits=new Set(actual.match(/\d+(?:\.\d+)?%?/g)??[]);
  for(const token of fixed) {
    if(/^\d/.test(token)?!digits.has(token):!actual.includes(normalize(token))) absent.push(token.slice(0,72));
  }
  if (/翻译|改写|润色|提取|保留|原文|译成|\b(?:translate|rewrite|extract|quote|preserve)\b/i.test(source)) {
    for (const m of source.matchAll(/“([^”]+)”|「([^」]+)」|"([^"\n]+)"/g)) {
      const literal=m[1]??m[2]??m[3];
      if(!text.includes(literal)) absent.push(literal.slice(0,72));
    }
  }
  if (!/中文|英文|英语|汉语|翻译|译成|\b(?:chinese|english|translate)\b/i.test(source) &&
      /(?:用|以)(?:英文|中文|英语)(?:回复|回答|写|输出)|\b(?:reply|write|answer|respond|output|compose|draft)\b[^.!?\n]{0,60}\bin (?:english|chinese)\b/i.test(text)) {
    problems.push('新增作答语言 / Added answer language');
  }
  const constraints:[RegExp,RegExp,string][]=[
    [/(?:别|不得|不要|禁止|不许|避免|不能).{0,12}(?:姓名|名字)|(?:do not|don't|never|without|omit|exclude)[^.!?\n]{0,35}\bnames?\b/i,/(?:别|不要|不|禁止|严禁|去除|避免|隐去|省略).{0,12}(?:姓名|名字)|(?:do not|don.t|never|without|omit|exclude|avoid|leave out|remove|no)\b[^.!?\n]{0,35}\bnames?\b|\bnames? (?:must|should) not\b/i,'隐去姓名 / Omit names'],
    [/每周|每星期|一周.{0,3}次|\b(?:weekly|per week|a week|each week)\b/i,/每周|每星期|一周|\b(?:weekly|per week|a week|each week|every week)\b/i,'每周 / Weekly'],
    [/每月|每个月|\b(?:per month|each month|every month)\b/i,/每月|每个月|一个月|\b(?:monthly|per month|a month|each month|every month)\b/i,'每月 / Monthly'],
    [/每次.{0,6}一个问题|一次.{0,6}一个问题|one question at a time/i,/一次.{0,6}一个问题|每次.{0,6}一个问题|one question (?:at a time|per turn)|only one question/i,'一次一个问题 / One question at a time'],
    [/(?:用|以|只要)(?:简体|繁体)?中文(?:回答|回复|输出|写|作答)|\b(?:write|reply|respond|answer|output).{0,25}\bin (?:simplified |traditional )?chinese\b/i,/中文|汉语|\bchinese\b/i,'中文 / Chinese'],
    [/(?:用|以|只要)英文?(?:语)?(?:回答|回复|输出|写|作答)|\b(?:write|reply|respond|answer|output).{0,25}\bin english\b/i,/英文|英语|\benglish\b/i,'英文 / English'],
    [/(?:别|禁止|不得|不要|不能|严禁)(?:把|提|写|承诺|公开|透露|披露|编|加|用|给|动|改|删|包含|上传|联网|出现)|\b(?:do not|don.t|never|without)\b/i,/不|勿|别|禁止|严禁|避免|无需|排除|去掉|省略|仅|只|\b(?:not|never|no|without|avoid|exclude|omit|only|unspecified|vague|refrain|leave out|unchanged|intact|prevent)\b|n['’]t\b/i,'禁止事项 / Exclusion'],
    [/还没定|待定|暂定|尚未确定|尚未确认|未定|\b(?:tentative|unconfirmed|not yet confirmed|tbd)\b/i,/还没|暂|待定|未|不确定|没定|\b(?:tentative|unconfirmed|unspecified|undecided|unknown|pending|not|yet|tbd|unsettled|uncertain|unresolved|open)\b|n['’]t\b/i,'未确定 / Unconfirmed'],
  ];
  for (const [when,required,name] of constraints) if (when.test(source) && !required.test(text)) absent.push(name);
  for (const lang of ['Chinese','English']) {
    const zh=lang==='Chinese'?'中文':'英(?:文|语)';
    const negative=new RegExp('(?:不要|禁止|不得|别|不能)(?:使?用|以)'+zh+'|(?:do not|don.t|never) (?:write|answer|reply|respond|output)[^.!?\\n]{0,25}\\bin '+lang,'i');
    if (negative.test(source)!==negative.test(text)) problems.push(lang);
  }
  return [...new Set([...absent,...problems])];
}
