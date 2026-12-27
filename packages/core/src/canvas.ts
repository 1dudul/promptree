import { matchesPromptLanguage, splitBilingual } from './output-language.js';
import { allNodes, ideaKey as key, nodePath, protectedPath } from './graph.js';
import { createNodeId, extractJsonObject, readClarification } from './parser.js';
import type { FeatureNode, SessionRecord } from './types.js';

export type CanvasDraft = Pick<SessionRecord,'tree'|'relations'|'dismissedIdeas'>;
export type Reflection = {parent: string; node: FeatureNode};

/** One optional thought, never an action or an edit to an existing node. */
export const reflectionGuide = [
  'For an idea map you may also return a single top-level "reflection". Omit it if there is no useful new decision.',
  'Use {"parent":"existing checked node id or empty for root","label":"short topic","idea":"one concrete possibility","prompt":"standalone fragment if accepted","reason":"what situation makes this useful"}.',
  'For a missing constraint or a contradiction, instead use {"parent":"id","label":"neutral topic","reason":"specific consequence","clarification":{"question":"one question","options":["one complete answer","another complete answer"],"multiple":false}}.',
  'Prioritize an actual contradiction, then a consequential gap, then a surprising option motivated by context. Do not repeat a pending or dismissed thought. Never put the same inference in the main changes or wording. No filler.',
].join(' ');

function clean(value: unknown, limit: number) {
  return typeof value === 'string' && value.trim().length<=limit ? value.trim() : '';
}
export function readReflection(raw:string, s:CanvasDraft, scope?:string|null):Reflection|undefined {
  const value=extractJsonObject(raw)?.reflection;
  if (!value || typeof value!=='object') return;
  const row=value as Record<string,unknown>;
  const parent=scope || (typeof row.parent==='string' ? row.parent : '');
  const ancestors=nodePath(s.tree,parent);
  if (parent && (!ancestors.length || protectedPath(s.tree,parent) || ancestors.some(n=>n.pendingIdea || !n.checked))) return;
  const label=clean(row.label,60), reason=clean(row.reason,180);
  const clarification=readClarification(row.clarification);
  if (!label || !reason || (row.clarification && !clarification)) return;
  const idea=clarification?.question || clean(row.idea,240);
  const prompt=clarification ? label : clean(row.prompt,900);
  if (!idea || !prompt) return;
  const nodes=allNodes(s.tree);
  const pending=nodes.filter(n=>n.pendingIdea && n.clarification?.status!=='skipped');
  if (pending.length>=3 || (!clarification && pending.filter(n=>n.pendingIdea==='suggestion').length>=2)) return;
  const previous=[...(s.dismissedIdeas ?? []),...nodes.flatMap(n=>[n.label,n.idea,n.clarification?.question])];
  if (previous.some(text=>text && [key(label),key(idea)].includes(key(text)))) return;
  return {parent,node:{id:createNodeId(),label,idea,prompt,checked:false,expanded:true,children:[],
    pendingIdea:clarification?'question':'suggestion',clarification,suggestionReason:reason}};
}

export function placeReflection(s:CanvasDraft, item:Reflection) {
  const path=nodePath(s.tree,item.parent);
  if (item.parent && (!path.length || protectedPath(s.tree,item.parent) || path.some(n=>!n.checked || n.pendingIdea))) return false;
  if (allNodes(s.tree).some(n=>key(n.label)===key(item.node.label))) return false;
  for (const n of path) n.expanded=true;
  (path.at(-1)?.children ?? s.tree).push(item.node);
  return true;
}

/** Only a direct choice can promote a suggestion; never promote its siblings. */
export function decideSuggestion(s:CanvasDraft, id:string, accept:boolean, wording?:string) {
  const path=nodePath(s.tree,id), n=path.at(-1);
  if (!n || n.pendingIdea!=='suggestion' || protectedPath(s.tree,id)) return false;
  if (accept) {
    if (wording?.trim() && wording.trim()!==n.idea) {
      n.originalIdea ??= n.idea;
      n.idea=n.prompt=n.lastInstruction=wording.trim();
      n.label=Array.from(n.idea).slice(0,28).join('');
      delete n.evidence;
      delete n.criteria;
      delete n.quality;
    }
    n.confirmedIdea=true;
    delete n.pendingIdea;
    for (const item of path) item.checked=item.expanded=true;
  } else {
    s.dismissedIdeas=[...new Set([...(s.dismissedIdeas ?? []),n.label,n.idea || n.prompt])].slice(-24);
    const branch=path.at(-2)?.children ?? s.tree;
    branch.splice(branch.indexOf(n),1);
    const removed=new Set(allNodes([n]).map(item=>item.id));
    s.relations=s.relations.filter(r=>!removed.has(r.fromId) && !removed.has(r.toId));
  }
  return true;
}

/** A standalone question has no prompt until answered. An attached question
 * preserves the already confirmed requirement. */
export function answerOnCanvas(s:CanvasDraft,id:string,answer:string) {
  const path=nodePath(s.tree,id),n=path.at(-1);
  if (!n?.clarification || n.clarification.status!=='pending' || !answer.trim() || protectedPath(s.tree,id)) return false;
  const value=answer.trim();
  const append=(text:string)=>n.pendingIdea==='question' || text.trim()===n.label.trim() ? value : text.trimEnd()+'\n'+value;
  n.originalPrompt ??= n.prompt;
  n.originalIdea ??= n.idea || n.prompt;
  n.idea=append(n.idea || n.prompt);
  const pair=splitBilingual(n.prompt);
  n.prompt=append(pair ? pair[matchesPromptLanguage(value,'zh')?'zh':'en'] : n.prompt);
  delete n.translatedAnswerPrompt;
  if (n.pendingIdea==='question') {
    delete n.criteria;
    delete n.quality;
  }
  n.confirmedIdea=true;
  n.clarification={...n.clarification,status:'answered',answer:value};
  delete n.pendingIdea;
  for (const item of path) item.checked=item.expanded=true;
  return true;
}

/** Literal new ideas can be added in one step. Keep tentative language and
 * questions in review, even when a provider claims the change is direct. */
export function isTentative(text:string) {
  return /[?？]|能不能|可不可以|是否|要不要|也许|可能|不确定|考虑一下|试试看|吗\s*$|\b(maybe|perhaps|should we|could we|can we|what if)\b/i.test(text);
}
