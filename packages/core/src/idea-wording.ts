import { bilingualPrompt, matchesPromptLanguage, promptLanguageParts, translationWarnings } from './output-language.js';
import { extractPromptVariables } from './export.js';
import { allNodes, protectedPath } from './graph.js';
import { extractJsonObject } from './parser.js';
import { assessRevision, equivalentRequest } from './quality.js';
import { inferIntent } from './intent.js';
import { duplicatedVariables, revisionWarnings } from './fidelity.js';
import type { ImpactContext, ImpactSuggestion } from './impact.js';
import type { MapChange } from './map-edit.js';
import type { SessionRecord } from './types.js';

// Automatic wording is deliberately conservative. Ambiguous or risky changes keep the literal idea.
function literals(text: string) {
  const lower = text.toLowerCase();
  return JSON.stringify([
    extractPromptVariables(text).sort(),
    (text.match(/\d+(?:\.\d+)?(?:%|[a-zA-Z]+)?/g) ?? []).sort(),
    (lower.match(/不|禁止|严禁|无须|无需|仅限|必须|\b(?:no|never|not|only|without|must)\b|n't/gi) ?? []).sort(),
  ]);
}

export function applyIdeaWording(raw: string, session: SessionRecord, context: ImpactContext, suggestions: ImpactSuggestion[]) {
  const data = extractJsonObject(raw);
  const wording = data?.wording;
  // A mixed reply can repeat a new suggestion in its proposed wording.
  // Keep the literal edit and let the user decide on that idea first.
  if (session.scenario !== 'idea' || data?.reflection || !Array.isArray(wording)) return 0;
  const nodes = new Map(allNodes(session.tree).map(n => [n.id, n]));
  let changed = 0;
  for (const source of context.sources) {
    if (!source.polish || suggestions.some(s => s.sourceId === source.id && s.change.kind === 'question')) continue;
    const n = nodes.get(source.id);
    if (!n?.checked || !n.idea || protectedPath(session.tree, source.id) || n.clarification?.status === 'pending') continue;
    if (n.prompt !== n.idea || n.prompt !== context.nodes.find(row => row.id === n.id)?.prompt) continue;
    const row = wording.find(x => x?.id === source.id);
    const target=session.outputLanguage;
    const primary = typeof row?.prompt === 'string' ? row.prompt.trim() : '';
    const prompt=target==='both' && typeof row?.promptZh==='string' ? bilingualPrompt(row.promptZh,primary) : primary;
    if (target && !matchesPromptLanguage(prompt,target)) continue;
    if (target && (target==='both' || !matchesPromptLanguage(n.idea,target))) {
      const source=n.idea;
      const slots=(s:string)=>JSON.stringify(extractPromptVariables(s).sort());
      if (promptLanguageParts(prompt).some(part=>part.length>Math.max(180,source.length*6) ||
        slots(source)!==slots(part) || duplicatedVariables(source,part).length || duplicatedVariables(part,source).length ||
        translationWarnings(source,part).length || translationWarnings(part,source).length)) continue;
      if (n.clarification?.answer && source.includes(n.clarification.answer)) n.translatedAnswerPrompt=prompt;
    } else {
      if (!prompt || prompt===n.idea || equivalentRequest(n.idea,prompt) || prompt.length>Math.max(140,n.idea.length*3)) continue;
      if (literals(n.idea)!==literals(prompt) || duplicatedVariables(n.idea,prompt).length || revisionWarnings(n.idea,prompt).length || revisionWarnings(prompt,n.idea).length) continue;
      if (assessRevision(n.idea,prompt,session.intent ?? inferIntent(session.rawInput),session.language ?? 'zh').verdict==='review') continue;
      if (n.clarification?.answer && !prompt.includes(n.clarification.answer)) continue;
    }
    n.prompt = prompt;
    delete n.quality;
    changed++;
  }
  if (changed) {
    session.treeDirty = true;
    session.updatedAt = Date.now();
  }
  return changed;
}

/** Direct updates are limited to one explicitly targeted, reversible idea edit. */
export function canApplyDirectly(raw: string, session: SessionRecord, scope: string, changes: MapChange[]) {
  const data = extractJsonObject(raw);
  const change = changes[0];
  if (session.scenario !== 'idea' || data?.direct !== true || data.reflection || !Array.isArray(data.changes) || data.changes.length !== 1 || changes.length !== 1) return false;
  if (change.kind !== 'edit' || change.id !== scope || !change.idea || protectedPath(session.tree, scope)) return false;
  const node = allNodes(session.tree).find(n => n.id === scope);
  if (!node?.checked || node.clarification?.status === 'pending') return false;
  if (node.clarification?.answer && !change.idea.includes(node.clarification.answer)) return false;
  const intent = session.intent ?? inferIntent(session.rawInput);
  if (assessRevision(change.idea,change.prompt,intent,session.language ?? 'zh',
      revisionWarnings(change.idea,change.prompt)).verdict === 'review') return false;
  return [[node.prompt, change.prompt], [node.idea || node.prompt, change.idea]].every(([before, after]) =>
    literals(before) === literals(after) && !revisionWarnings(before, after).length && !revisionWarnings(after, before).length
  );
}
