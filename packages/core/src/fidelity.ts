// Code, URLs and explicitly delimited source are data. Compare them exactly even
// if the candidate differs by only one character or a change of letter case.
const transform = /翻译|译成|改写|润色|总结|提取|原文|原话|摘录|转写|逐字|改成|翻成|照抄|保留|\b(?:translate|rewrite|summari[zs]e|extract|transcribe|verbatim|preserve|quote)\b/i;
function fixedParts(text:string) {
  const blocks:string[]=text.match(/\x60{3}[^\n]*\n[\s\S]*?\x60{3}|\x60[^\x60\n]+\x60|https?:\/\/[^\s<>)，。！？”]+/gi)??[];
  if (transform.test(text)) {
    for (const m of text.matchAll(/“([^”]+)”|「([^」]+)」|"([^"\n]+)"/g)) {
      const content=m[1]??m[2]??m[3];
      if (content.length>1) blocks.push(content);
    }
  }
  return blocks;
}

// Repeating a placeholder can multiply a long attachment after interpolation.
// Use occurrence counts here. The UI's variable list is intentionally unique.
export function duplicatedVariables(original:string, candidate:string):string[] {
  const count=(s:string)=>{
    const result=new Map<string,number>();
    for (const [,key] of s.matchAll(/\{\{\s*([^{}\r\n]+?)\s*\}\}/g))
      result.set(key,(result.get(key)??0)+1);
    return result;
  };
  const source=count(original);
  return Array.from(count(candidate)).filter(([key,n])=>source.has(key) && n>source.get(key)!).map(([key])=>key);
}

// Publication boundaries are easily weakened by an inserted qualifier, e.g.
// “don't disclose X” becoming “don't disclose X as current”. Preserve the
// entire short exclusion. Normalize only equivalent negative request markers.
export function lostDisclosureRules(original: string, candidate: string): string[] {
  const clauses = /(?:别|不要|不得|禁止|不可|不能)(?:把|将)[^，。；！？,;!?\n]{1,32}?(?:发出去|发出来|发给|公开|写进|放进|贴出|列出|披露|透露|发布|写出来)|(?:别|不要|不得|禁止|不可|不能)(?:提及|提(?!供|醒|示|问|议|交|取|前|出|高|升)|公开|泄露|披露|列出|写出|出现|透露|附上|展示|发布|包含)[^，。；！？,;!?\n]{1,28}|\b(?:do not|don't|never) (?:publish|disclose|mention|reveal|include|share|display|send) [^.!?,;\n]{1,60}/gi;
  const key = (s: string) => s.normalize('NFKC').toLowerCase().replace(/^(?:别|不要|不得|禁止|不可|不能)/,'别')
    .replace(/^别将/,'别把').replace(/^别提及/,'别提').replace(/^别(出现|包含|提|展示)任何/,'别$1').replace(/^(?:do not|don't|never) /,'!').replace(/\s+/g,'');
  const revised = new Set((candidate.match(clauses) ?? []).map(key));
  return (original.match(clauses) ?? []).filter(rule=>!revised.has(key(rule)));
}

// Compare literals locally. A warning asks the user to check the wording, not the model to grade itself.
export function revisionWarnings(original: string, candidate: string): string[] {
  const normalized = (text: string) => text.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  const patterns = [
    /(?:不超过|不少于|最多|至少|恰好|仅限|小于|大于|≤|≥|<|>|at most|at least|under|no more than|exactly)?[ \t]{0,4}(?:\d{1,12}(?:\.\d{1,8})?|[一二三四五六七八九十百两]{1,8})[ \t]{0,4}(?:个段落|段落|段|字节|字|行|条|页|句|分钟|小时|秒|天|次|%|％|words?\b|paragraphs?\b|characters?\b|minutes?\b|seconds?\b)/gi,
    /\b(?:JSONL?|CSV|XML|YAML|Markdown|HTML|TSV)\b/gi,
    /(?:仅|只|严格)(?:能|允许|可)?(?:输出|返回|生成|使用|包含|基于|从)|\b(?:return|output|use|based on) only\b|\bonly (?:return|output|use|include)\b/gi,
    /(?:不超过|不少于|低于|高于|≤|≥|<|>|最多|至少|at most|at least)\s*\d+(?:\.\d+)?\s*(?:元|人民币|毫秒|kHz|MHz|GHz|Hz|mV|mA|ms|MB|GB|km|cm|kg|USD|px)/gi,
    /每次|总是|从不|偶尔|有时|从来不|\b(?:always|never|sometimes|every time)\b/gi,
    /(?:不得|禁止|不要|不可|严禁|不能|不)(?:编造|虚构|捏造|泄露|收集|上传|联网|添加|包含)|只用中文|仅用中文/g,
  ];
  const literals = (text: string) => patterns.flatMap(pattern => text.match(pattern) ?? []).map(s => s.trim());
  const revised = new Set(literals(candidate).map(normalized));
  const lost=[...lostDisclosureRules(original,candidate),...literals(original).filter(s=>!revised.has(normalized(s)))];
  const output=candidate.replace(/\r\n/g,'\n');
  for (const value of fixedParts(original.replace(/\r\n/g,'\n'))) {
    if (!output.includes(value)) lost.push(value.length>72 ? value.slice(0,68)+'…' : value);
  }
  return [...new Set(lost)];
}
