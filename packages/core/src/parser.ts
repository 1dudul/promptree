import { bilingualPrompt, matchesPromptLanguage, outputLanguage, splitBilingual } from './output-language.js';
import { revisionWarnings } from './fidelity.js';
import { isGuidedLearning } from './skills.js';
import { requestMethod } from './methods.js';
import { extractPromptVariables } from './export.js';
import { inferIntent, isIntent, type Intent } from './intent.js';
import { allNodes, relationKey, validateTree } from './graph.js';
import type { SessionRecord } from './types.js';
import type {
  FeatureNode,
  NodeExpandResult,
  NodeRelation,
  RelationType,
  TreeDecomposeResult,
} from './types.js';

export function readClarification(value: unknown): FeatureNode['clarification'] {
  if (!value || typeof value !== 'object') return;
  const data = value as Record<string, unknown>;
  if (typeof data.question !== 'string' || !data.question.trim()) return;
  const options = Array.isArray(data.options) ? data.options.filter((v): v is string =>
    typeof v === 'string' && !!v.trim()).map(v => v.trim().slice(0, 80)) : [];
  return { question: data.question.trim().slice(0, 240), options: [...new Set(options)].slice(0, 6),
    multiple: data.multiple === true, status: 'pending' };
}

export const THINKING_DELIMITER = '<<<THINKING>>>';
export const TREE_JSON_DELIMITER = '<<<TREE_JSON>>>';
export const CHILDREN_JSON_DELIMITER = '<<<CHILDREN_JSON>>>';

let nodeSeq = 1;
export function createNodeId(prefix = 'n'): string {
  return `${prefix}_${Date.now().toString(36)}_${(nodeSeq++).toString(36)}`;
}

// Repair only unescaped whitespace inside a JSON string. Keep quoted punctuation
// and user-supplied escapes intact, even if they look like a trailing comma.
function cleanJsonWhitespace(value: string) {
  let quoted = false;
  let result = '';
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (quoted && c === '\\' && i + 1 < value.length) {
      result += c + value[++i];
      continue;
    }
    if (c === '"') quoted = !quoted;
    if (!quoted && c === ',') {
      let j = i + 1;
      while (j < value.length && /\s/.test(value[j])) j++;
      if (value[j] === '}' || value[j] === ']') continue;
    }
    result += quoted && c === '\n' ? '\\n' : quoted && c === '\r' ? '\\r' : quoted && c === '\t' ? '\\t' : c;
  }
  return result;
}

/**
 * Extracts a JSON object reliably even when cheap/weak models include
 * <think> tags, markdown code fences, or trailing commas.
 */
export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  try {
    const parsed = JSON.parse(cleaned);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // continue
  }

  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch?.[1]) {
    try {
      const parsed = JSON.parse(fenceMatch[1].trim());
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // continue
    }
  }

  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const slice = cleaned.slice(firstBrace, lastBrace + 1);
    try {
      const parsed = JSON.parse(slice);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      const noTrailing = cleanJsonWhitespace(slice);
      try {
        const parsed = JSON.parse(noTrailing);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return parsed as Record<string, unknown>;
        }
      } catch {
        return null;
      }
    }
  }

  return null;
}

import type { Evidence, MapSource } from './types.js';

// Only copy verifiable quotes. Titles and links come from the selected sources,
// never from the model. PDF layout often injects whitespace between glyphs.
function readEvidence(value: unknown, sources: MapSource[]): Evidence | undefined {
  const item = value as {source?: string;quote?:string};
  if (typeof item?.source !== 'string' || !/^S[1-9]\d*$/.test(item.source) || typeof item.quote !== 'string') return;
  const source = sources[Number(item.source.slice(1))-1];
  const normalize = (s:string) => s.normalize('NFKC').replace(/\s+/g,'');
  const quote = item.quote.trim();
  if (!source || normalize(quote).length<4 || quote.length>180 || !normalize(source.text).includes(normalize(quote))) return;
  return {title:source.title,quote,url:source.url};
}

export function normalizeFeatureNodes(rawList: unknown[], depth = 0, captureIdeas = true, sources: MapSource[] = []): FeatureNode[] {
  if (!Array.isArray(rawList) || depth > 8) return [];

  return rawList
    .slice(0, 30)
    .map((item) => {
      if (typeof item === 'string') {
        return {
          id: createNodeId(),
          label: item.trim(),
          ...(captureIdeas && { idea: item.trim(), originalIdea: item.trim() }),
          prompt: item.trim(),
          checked: true,
          expanded: depth < 2,
          children: [],
        };
      }
      const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const label =
        typeof o.label === 'string' && o.label.trim()
          ? o.label.trim()
          : typeof o.name === 'string' && o.name.trim()
            ? o.name.trim()
            : '';
      const note =
        typeof o.note === 'string' && o.note.trim() ? o.note.trim() : undefined;
      const idea = captureIdeas && typeof o.idea === 'string' ? o.idea.trim() : '';
      const prompt =
        typeof o.prompt === 'string' && o.prompt.trim()
          ? o.prompt.trim()
          : idea || note || label;
      const children = normalizeFeatureNodes(
        Array.isArray(o.children) ? o.children : [],
        depth + 1,
        captureIdeas, sources
      );
      const clarification = readClarification(o.clarification);
      const pending = captureIdeas && (o.basis === 'choice' || o.basis === 'suggestion' || !!clarification);
      // A provider can return a whole proposed branch despite the leaf schema.
      // Each descendant remains a separate decision, even after its parent is accepted.
      if (pending) {
        for (const child of allNodes(children)) {
          child.checked = false;
          child.pendingIdea ??= child.clarification ? 'question' : 'suggestion';
        }
      }
      const reason = typeof o.reason === 'string' ? o.reason.trim().slice(0,180) : '';
      const checked = !pending && o.checked !== false;

      return {
        id: typeof o.id === 'string' && o.id ? o.id : createNodeId(),
        label,
        note,
        evidence: readEvidence(o.evidence,sources),
        ...(pending && {pendingIdea:clarification ? 'question' as const : 'suggestion' as const}),
        ...(pending && reason && {suggestionReason:reason}),
        ...(captureIdeas && { idea: idea || prompt, originalIdea: idea || prompt }),
        prompt: captureIdeas && typeof o.promptZh==='string' && o.promptZh.trim() ? bilingualPrompt(o.promptZh,prompt) : prompt,
        checked: checked || children.some(c => c.checked),
        clarification,
        criteria: Array.isArray(o.criteria) ? o.criteria.filter((v): v is string => typeof v === 'string' && !!v.trim()).slice(0, 20) : undefined,
        expanded: depth < 2,
        children,
      };
    })
    .filter((n) => Boolean(n.label));
}

export const RELATION_LABELS: Record<string, string> = {
  depends: '依赖',
  dataflow: '数据流',
  conflict: '互斥',
  sync: '联动',
};

export function getRelationLabel(type: RelationType): string {
  return RELATION_LABELS[type] ?? String(type || '关联');
}

function flattenNodeLookup(nodes: FeatureNode[]): {
  byId: Map<string, FeatureNode>;
  byLabel: Map<string, FeatureNode>;
} {
  const byId = new Map<string, FeatureNode>();
  const byLabel = new Map<string, FeatureNode>();
  const ambiguous = new Set<string>();
  const walk = (list: FeatureNode[]) => {
    for (const n of list) {
      byId.set(n.id, n);
      const label = n.label.trim().toLowerCase();
      if (byLabel.has(label)) ambiguous.add(label);
      else byLabel.set(label, n);
      if (n.children.length > 0) walk(n.children);
    }
  };
  walk(nodes);
  for (const label of ambiguous) byLabel.delete(label);
  return { byId, byLabel };
}

function normalizeRelationType(raw: unknown): RelationType {
  const s = String(raw || '').toLowerCase().trim();
  if (!s) return 'depends';
  if (s.includes('data') || s.includes('flow') || s.includes('数据') || s.includes('输出')) {
    return 'dataflow';
  }
  if (s.includes('conflict') || s.includes('mutex') || s.includes('互斥') || s.includes('二选一')) {
    return 'conflict';
  }
  if (s.includes('sync') || s.includes('collab') || s.includes('联动') || s.includes('双向')) {
    return 'sync';
  }
  if (s.includes('depend') || s.includes('依赖') || s.includes('前置')) {
    return 'depends';
  }
  // Preserve custom extensible relation type names cleanly
  return s.slice(0, 16);
}

export function normalizeRelations(
  rawList: unknown[],
  nodes: FeatureNode[]
): NodeRelation[] {
  if (!Array.isArray(rawList) || rawList.length === 0) return [];
  const { byId, byLabel } = flattenNodeLookup(nodes);
  const seen = new Set<string>();
  const results: NodeRelation[] = [];

  const resolveRef = (ref: unknown): FeatureNode | undefined => {
    if (typeof ref !== 'string' || !ref.trim()) return undefined;
    const key = ref.trim();
    return byId.get(key) ?? byLabel.get(key.toLowerCase());
  };

  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    const fromNode = resolveRef(o.fromId ?? o.from ?? o.source);
    const toNode = resolveRef(o.toId ?? o.to ?? o.target);
    if (!fromNode || !toNode || fromNode.id === toNode.id) continue;

    const type = normalizeRelationType(o.type ?? o.relation ?? o.kind);
    const dedupeKey = relationKey(fromNode.id, toNode.id, type);
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    results.push({
      id: typeof o.id === 'string' && o.id ? o.id : createNodeId('rel'),
      fromId: fromNode.id,
      toId: toNode.id,
      type,
      label: typeof o.label === 'string' && o.label.trim() ? o.label.trim().slice(0, 18) : undefined,
    });
  }

  return results;
}

export function serializeRelationsToText(
  relations: NodeRelation[],
  nodes: FeatureNode[],
  options: { onlyChecked?: boolean; en?:boolean } = {}
): string {
  if (!relations.length) return '';
  const { byId } = flattenNodeLookup(nodes);
  const lines: string[] = [];

  for (const rel of relations) {
    const from = byId.get(rel.fromId);
    const to = byId.get(rel.toId);
    if (!from || !to) continue;
    if (options.onlyChecked && (from.pendingIdea || to.pendingIdea || !from.checked || !to.checked)) continue;

    if (options.en) {
      const verbs:Record<string,string>={depends:'depends on',sync:'stays in sync with',conflict:'conflicts with',dataflow:'passes data to'};
      lines.push('- '+from.label+' '+(verbs[rel.type]??'relates to')+' '+to.label+(rel.label?' ('+rel.label+')':''));
      continue;
    }
    const typeName = getRelationLabel(rel.type);
    const arrow = rel.type === 'conflict' || rel.type === 'sync' ? '⇄' : '→';
    const detail = rel.label ? `（${rel.label}）` : '';
    lines.push(`- **${from.label}** ${arrow}【${typeName}】${arrow} **${to.label}**${detail}`);
  }

  return lines.join('\n');
}

// Duration defaults are easy to mistake for confirmed user constraints. Keep a
// model-suggested interval available as an option, never as an automatic choice.
function reviewDurations(nodes: FeatureNode[], source: string, en: boolean) {
  const durations = (text: string) => Array.from(text.normalize('NFKC')
    .replace(/\\(?:mathrm|text|operatorname)\s*\{\s*(ms|s|h|秒|分钟)\s*\}/gi, '$1')
    .replace(/\\[,;!]/g,' ').matchAll(/(\d+(?:\.\d+)?)\s*(毫秒|秒钟?|分钟|小时|milliseconds?\b|seconds?\b|minutes?\b|hours?\b|mins?\b|secs?\b|ms\b|s\b|h\b)/gi), m => {
    const unit = m[2].toLowerCase();
    return Number(m[1]) + (/^(毫秒|ms|millisecond)/.test(unit) ? 'ms' : /^(秒|s)/.test(unit) ? 's' : /^(分钟|m)/.test(unit) ? 'min' : 'h');
  });
  const known = new Set(durations(source));
  const unsupported = (text: string) => durations(text).some(d => parseFloat(d) > 0 && !known.has(d));
  for (const n of allNodes(nodes)) {
    if (!unsupported([n.label, n.idea, n.prompt, ...(n.criteria ?? [])].join(' '))) continue;
    const suggestion = n.prompt;
    if (unsupported(n.label)) n.label = en ? 'Timing' : '时长设置';
    n.checked = n.children.some(child => child.checked);
    if (!n.children.length) n.pendingIdea='question';
    n.originalPrompt = suggestion;
    n.prompt = n.idea = n.label;
    delete n.criteria;
    n.clarification ??= {
      question: en ? 'What timing should apply?' : '采用什么时长方案？',
      options: suggestion.length <= 80 ? [suggestion] : [], multiple: false, status: 'pending',
    };
  }
}

// Some providers return a flat node table with child ids. Reconnect each row
// once, ignoring dangling references, duplicate parents and cyclic edges.
function resolveChildIds(rows: unknown[]): unknown[] {
  type Row = {id?:unknown;children?:unknown};
  const index = new Map<string, Row>();
  for (const item of rows) {
    const row = item as Row;
    if (typeof row?.id === 'string' && row.id) index.set(row.id,row);
  }
  const owner = new Map<Row, Row>();
  for (const item of rows) {
    const row = item as Row;
    if (!Array.isArray(row?.children)) continue;
    row.children = row.children.flatMap((child:unknown):unknown[]=>{
      if (typeof child !== 'string') return [child];
      const target = index.get(child);
      if (!target) return /^(?:n|node)[_-]?\d+$/i.test(child) ? [] : [child];
      if (owner.has(target)) return [];
      let depth = 0;
      for (let parent: Row | undefined = row; parent; parent = owner.get(parent)) {
        if (parent === target || ++depth > 8) return [];
      }
      owner.set(target,row);
      return [target];
    });
  }
  return rows.filter(row=>!owner.has(row as Row));
}

export function parseTreeDecomposeOutput(fullText: string, captureIdeas = true, source?: string, en = false, sources: MapSource[] = []): TreeDecomposeResult {
  // Capture optional <think> content as part of thinking if model uses reasoning tags
  const thinkMatches = Array.from(fullText.matchAll(/<think>([\s\S]*?)<\/think>/gi))
    .map((m) => m[1].trim())
    .filter(Boolean);
  const withoutThink = fullText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  const jsonIdx = withoutThink.indexOf(TREE_JSON_DELIMITER);
  let thinking = '';
  let jsonPart = withoutThink;

  if (jsonIdx !== -1) {
    thinking = withoutThink
      .slice(0, jsonIdx)
      .replace(THINKING_DELIMITER, '')
      .trim();
    jsonPart = withoutThink.slice(jsonIdx + TREE_JSON_DELIMITER.length).trim();
  } else if (thinkMatches.length > 0) {
    thinking = thinkMatches.join('\n');
  }

  const obj = extractJsonObject(jsonPart);
  const rawNodes =
    (obj && Array.isArray(obj.nodes) && obj.nodes) ||
    (obj && Array.isArray(obj.tree) && obj.tree) ||
    [];
  const nodes = normalizeFeatureNodes(captureIdeas ? resolveChildIds(rawNodes) : rawNodes, 0, captureIdeas, sources);
  if (captureIdeas && source !== undefined) reviewDurations(nodes, source, en);
  let questions = 0;
  for (const n of allNodes(nodes)) if (n.clarification && ++questions > 3) {
    delete n.clarification;
    if (n.pendingIdea==='question') n.pendingIdea='suggestion';
  }
  const rawRelations =
    (obj && Array.isArray(obj.relations) && obj.relations) ||
    (obj && Array.isArray(obj.edges) && obj.edges) ||
    [];
  const flat = allNodes(nodes);
  const seen = new Set<string>(), ambiguous = new Set(['__root__']);
  for (const n of flat) {
    if (seen.has(n.id)) ambiguous.add(n.id);
    seen.add(n.id);
  }
  for (const n of flat) if (ambiguous.has(n.id)) n.id = createNodeId();
  const relations = normalizeRelations(rawRelations, nodes);

  if (!thinking && obj && typeof obj.thinking === 'string') {
    thinking = obj.thinking.trim();
  }

  return {
    thinking: thinking || '已从核心模块、交互体验与工程边界完成初步拆解。',
    nodes,
    relations,
  };
}

export function parseNodeExpandOutput(fullText: string, captureIdeas=false): NodeExpandResult {
  const withoutThink = fullText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const markerIdx =
    withoutThink.indexOf(CHILDREN_JSON_DELIMITER) !== -1
      ? withoutThink.indexOf(CHILDREN_JSON_DELIMITER)
      : withoutThink.indexOf(TREE_JSON_DELIMITER);
  const markerLen =
    withoutThink.indexOf(CHILDREN_JSON_DELIMITER) !== -1
      ? CHILDREN_JSON_DELIMITER.length
      : TREE_JSON_DELIMITER.length;

  let thinking = '';
  let jsonPart = withoutThink;

  if (markerIdx !== -1) {
    thinking = withoutThink
      .slice(0, markerIdx)
      .replace(THINKING_DELIMITER, '')
      .trim();
    jsonPart = withoutThink.slice(markerIdx + markerLen).trim();
  }

  const obj = extractJsonObject(jsonPart);
  const rawChildren =
    (obj && Array.isArray(obj.children) && obj.children) ||
    (obj && Array.isArray(obj.nodes) && obj.nodes) ||
    [];

  return {
    thinking: thinking || '已围绕该节点拆出更细粒度的可组合子项。',
    children: normalizeFeatureNodes(rawChildren, 1, captureIdeas),
  };
}

/**
 * Formats the tree (either checked-only or full) as a clean indented Markdown list.
 */
export function serializeTreeToOutline(
  nodes: FeatureNode[],
  options: { onlyChecked?: boolean; en?:boolean } = {},
  depth = 0
): string {
  const lines: string[] = [];
  const indent = '  '.repeat(depth);

  for (const node of nodes) {
    if (options.onlyChecked && (node.pendingIdea || node.decision === 'excluded' || node.decision === 'undecided')) continue;
    const childText = serializeTreeToOutline(node.children, options, depth + 1);
    const hasIncludedChild = Boolean(childText);

    if (options.onlyChecked && !node.checked && !hasIncludedChild) {
      continue;
    }

    const mark = options.onlyChecked ? '-' : node.checked ? '- [x]' : '- [ ]';
    const detailText = options.onlyChecked && (!node.checked || node.prompt?.trim() === node.label.trim()) ? '' : node.prompt?.trim()
      ? `\n${indent}  > ${node.prompt.trim().replace(/\n/g, `\n${indent}  > `)}`
      : node.note
        ? `（${node.note}）`
        : '';
    lines.push(`${indent}${mark} **${node.label}**${detailText}`);
    if (!options.onlyChecked) lines.push(indent + '  ID=' + node.id + ' · ' + (node.decision ?? 'auto'));
    if (!options.onlyChecked || node.checked) for (const item of node.criteria ?? []) lines.push(indent + (options.en ? '  - Check ' : '  - 验收：') + item);
    if ((!options.onlyChecked || node.checked) && node.files?.length) lines.push(indent + (options.en ? '  - Files ' : '  - 相关文件：') + node.files.join(', '));
    if (childText) {
      lines.push(childText);
    }
  }

  return lines.join('\n');
}

/**
 * Best-effort incremental parser for partially streamed `<<<TREE_JSON>>>` buffers.
 * Closes unclosed strings/brackets/braces so completed top-level & child nodes can
 * bloom onto the visual tree canvas in real time while the LLM is still streaming!
 */
export function parsePartialTreeNodes(rawBuffer: string): FeatureNode[] {
  const withoutThink = rawBuffer.replace(/<think>[\s\S]*?<\/think>/gi, '');
  const idx = withoutThink.indexOf(TREE_JSON_DELIMITER);
  let slice = (idx === -1 ? withoutThink : withoutThink.slice(idx + TREE_JSON_DELIMITER.length)).trim();
  slice = slice.replace(/^```(?:json)?\s*/i, '');
  const firstBrace = slice.indexOf('{');
  if (firstBrace === -1) return [];
  slice = slice.slice(firstBrace);

  // Repair truncated JSON by tracking string state and open delimiters
  let inString = false;
  let escaped = false;
  const stack: string[] = [];
  let lastValidCut = slice.length;

  for (let i = 0; i < slice.length; i++) {
    const ch = slice[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === '{') stack.push('}');
    else if (ch === '[') stack.push(']');
    else if ((ch === '}' || ch === ']') && stack.length > 0) {
      stack.pop();
      if (stack.length <= 2) {
        lastValidCut = i + 1;
      }
    }
  }

  // Try closing from current end (trimming incomplete trailing key/value)
  const candidates: string[] = [];
  const baseTrimmed = slice
    .slice(0, lastValidCut)
    .replace(/,\s*$/, '');
  if (baseTrimmed) {
    // Recount stack on baseTrimmed
    const st: string[] = [];
    let str = false;
    let esc = false;
    for (let i = 0; i < baseTrimmed.length; i++) {
      const c = baseTrimmed[i];
      if (esc) { esc = false; continue; }
      if (c === '\\' && str) { esc = true; continue; }
      if (c === '"') { str = !str; continue; }
      if (str) continue;
      if (c === '{') st.push('}');
      else if (c === '[') st.push(']');
      else if ((c === '}' || c === ']') && st.length > 0) st.pop();
    }
    candidates.push(baseTrimmed + st.reverse().join(''));
  }

  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand.replace(/,\s*([}\]])/g, '$1')) as Record<string, unknown>;
      const rawNodes =
        (Array.isArray(parsed.nodes) && parsed.nodes) ||
        (Array.isArray(parsed.tree) && parsed.tree) ||
        [];
      if (rawNodes.length > 0) {
        return normalizeFeatureNodes(rawNodes);
      }
    } catch {
      // keep waiting for more chunks
    }
  }
  return [];
}

// Keep the original goal visible, but avoid expanding long material twice when the
// selected task already inserts it. Never rewrite a user's selected node text.
function taskGoal(raw: string, outline: string) {
  const references = new Set(extractPromptVariables(outline));
  return raw.trim().replace(/\{\{\s*([^{}\r\n]+?)\s*\}\}/g, (token,key:string) =>
    references.has(key.trim()) ? key.trim() : token);
}

// Preserve a missing source or literal in older drafts. Once the author changes
// scope, replaying the original could reintroduce an unchecked or revised task.
function taskIntro(raw:string,selected:string,tree:FeatureNode[]) {
  const input=raw.trim();
  if (!input || selected.includes(input)) return '';
  const committed=allNodes(tree).filter(n=>!n.pendingIdea);
  if (committed.some(n=>!n.checked || n.decision==='excluded' || n.decision==='undecided' ||
    n.originalPrompt!==undefined && n.originalPrompt!==n.prompt || n.originalIdea!==undefined && n.originalIdea!==n.idea && !n.clarification)) return '';
  const included=new Set(extractPromptVariables(selected));
  const absentVariable=extractPromptVariables(input).some(key=>!included.has(key));
  if (absentVariable || revisionWarnings(input,selected).length) return taskGoal(input,selected);
  const meaningful=(s:string)=>s.toLowerCase().replace(/[\p{P}\p{S}\s]/gu,'');
  const source=meaningful(input), draft=meaningful(selected);
  if (!source || draft.includes(source)) return '';
  // Raw context can be the only mention of the subject in a legacy outline.
  const overlap=Array.from(input.toLowerCase().matchAll(/[a-z0-9]{3,}|(?=([\u3400-\u9fff]{2}))/g),m=>m[1] || m[0]);
  if (overlap.length && !overlap.some(word=>draft.includes(word))) return taskGoal(input,selected);
  if (input.length>160 && draft.length<source.length*0.65) return taskGoal(input,selected);
  return '';
}

export function assemblePromptFromTree(params: {
  prose?:boolean;
  rawInput: string;
  intent?: Intent;
  language?: 'en' | 'zh';
  nodes: FeatureNode[];
  relations?: NodeRelation[];
}): string {
  const intent = isIntent(params.intent) ? params.intent : inferIntent(params.rawInput);
  if (intent !== 'task' && params.nodes.length) {
    const parts: string[] = [];
    const visible: FeatureNode[] = [];
    function visit(nodes: FeatureNode[]) {
      for (const n of nodes) {
        if (n.pendingIdea || n.decision === 'excluded' || n.decision === 'undecided') continue;
        if (n.checked) {
          visible.push(n);
          if (n.prompt.trim()) parts.push(n.prompt.trim());
          const answer = n.clarification?.status === 'answered' && n.clarification.answer;
          if (answer && !n.prompt.includes(answer)) parts.push(answer);
        }
        visit(n.children);
      }
    }
    visit(params.nodes);
    const ids = new Set(visible.map(n => n.id));
    for (const link of params.relations ?? []) {
      if (ids.has(link.fromId) && ids.has(link.toId) && link.label?.trim() && !parts.includes(link.label.trim())) parts.push(link.label.trim());
    }
    return parts.join('\n\n');
  }
  if (!params.nodes.length) return params.rawInput.trim();
  const en=params.language==='en';
  const selected:FeatureNode[]=[];
  function collect(nodes:FeatureNode[]) {
    for (const n of nodes) {
      if (n.pendingIdea || n.decision==='excluded' || n.decision==='undecided') continue;
      if (n.checked) selected.push(n);
      collect(n.children);
    }
  }
  collect(params.nodes);
  const constraints=decisionConstraints(params.nodes,params.relations??[],en);
  if (!selected.length) return (en?'Nothing selected. Do not proceed.':'未选择任何模块，请勿执行。')+constraints;
  const options={onlyChecked:true,en};
  const ids=new Set(selected.map(n=>n.id));
  const relationsText=serializeRelationsToText((params.relations??[]).filter(r=>ids.has(r.fromId) && ids.has(r.toId)),params.nodes,options);
  const prompts=selected.map(n=>n.prompt.trim());
  const intro=taskIntro(params.rawInput,prompts.join('\n'),params.nodes);
  const simple=(params.prose || selected.length<=3 || !params.rawInput && selected.length<=6) && !relationsText && selected.every(n=>n.prompt.trim() &&
    !n.criteria?.length && !n.files?.length && !n.children.some(child=>child.checked && !child.pendingIdea && child.children.length));
  // Short tasks should copy as usable requests, with no framework or boilerplate.
  const body=simple ? prompts.join('\n\n') : serializeTreeToOutline(params.nodes,options);
  const links=relationsText ? (en?'## Dependencies and interactions':'# 模块间关系与协作约束')+'\n'+relationsText : '';
  return [intro,body,links,constraints.trim()].filter(Boolean).join('\n\n');
}

export function countCheckedNodes(nodes: FeatureNode[]): { checked: number; total: number } {
  let checked = 0;
  let total = 0;
  for (const n of nodes) {
    total++;
    if (n.checked) checked++;
    if (n.children.length > 0) {
      const sub = countCheckedNodes(n.children);
      checked += sub.checked;
      total += sub.total;
    }
  }
  return { checked, total };
}

export function findNodePath(
  nodes: FeatureNode[],
  targetId: string,
  trail: string[] = []
): { node: FeatureNode; path: string[] } | null {
  for (const n of nodes) {
    const nextTrail = [...trail, n.label];
    if (n.id === targetId) return { node: n, path: nextTrail };
    if (n.children.length > 0) {
      const found = findNodePath(n.children, targetId, nextTrail);
      if (found) return found;
    }
  }
  return null;
}

export function decisionConstraints(tree: FeatureNode[], relations: NodeRelation[], en=false) {
  const lines: string[] = [];
  for (const node of allNodes(tree)) {
    if (node.pendingIdea) continue;
    if (node.checked && node.clarification?.status === 'answered' && node.clarification.answer && !node.prompt.includes(node.clarification.answer)) {
      lines.push((en?'- Confirmed ':'- 已确认 ') + node.clarification.question + ' ' + node.clarification.answer);
    }
    if (node.decision === 'excluded') lines.push((en?'- Exclude ':'- 明确排除，不得实现：') + node.label);
    if (node.decision === 'undecided') lines.push((en?'- Await confirmation before acting on ':'- 尚待用户确认，暂不执行：') + node.label);
    if (node.checked && node.decision === 'locked') lines.push((en?'- Keep unchanged ':'- 已锁定，严格保留：') + node.label);
  }
  const names = en ? { depends:'missing dependency', conflict:'conflict', cycle:'cyclic dependency' } : { depends: '缺少依赖', conflict: '互斥', cycle: '循环依赖' };
  for (const issue of validateTree(tree, relations)) {
    if (issue.from.pendingIdea || issue.to.pendingIdea) continue;
    lines.push((en?'- Pause and confirm the ':'- 请暂停相关模块并确认') + names[issue.type] + (en?' between ':'：') + issue.from.label + ' → ' + issue.to.label);
  }
  return lines.length ? (en?'\n\n## Decisions and unresolved questions\n':'\n\n# 用户决策与待解决问题（优先于原始目标）\n') + lines.join('\n') : '';
}

// A semantic split must not silently paraphrase or duplicate the original.
export function preservesSections(raw: string, nodes: FeatureNode[]): boolean {
  let remaining = raw.trim();
  for (const node of allNodes(nodes)) {
    const part = node.prompt.trim();
    if (!node.checked || !part || !remaining.startsWith(part)) return false;
    remaining = remaining.slice(part.length).trimStart();
  }
  return !remaining;
}

export function splitSections(raw: string): FeatureNode[] {
  return raw.split(/\n\s*\n|\n(?=#{1,5} )/)
    .map(s => s.trim())
    .filter(Boolean)
    .map(prompt => ({
      id: createNodeId(), label: prompt.slice(0, 28), prompt, checked: true, expanded: true, children: [],
    }));
}

export function previewPrompt(session: SessionRecord): string {
  const en = session.language === 'en';
  if (!session.tree.length) return session.rawInput.trim();
  if (!allNodes(session.tree).some(n => n.checked && !n.pendingIdea)) return '';
  if (session.scenario === 'rewrite' || session.scenario === 'project') {
    const parts: string[] = [];
    function visit(nodes: FeatureNode[]) {
      for (const n of nodes) {
        if (!n.checked || n.decision === 'excluded' || n.decision === 'undecided') continue;
        if (session.scenario === 'rewrite' || n.prompt !== n.sourceDescription) {
          const text = n.prompt.trim();
          if (text) parts.push(text);
        }
        visit(n.children);
      }
    }
    visit(session.tree);
    if (parts.length && parts.every(p=>splitBilingual(p))) {
      const side=(lang:'zh'|'en')=>parts.map(p=>splitBilingual(p)![lang]).join('\n\n');
      return session.outputLanguage && session.outputLanguage!=='both' ? side(session.outputLanguage) : bilingualPrompt(side('zh'),side('en'));
    }
    return parts.join('\n\n');
  }
  const intent = isIntent(session.intent) ? session.intent : inferIntent(session.rawInput);
  const brief=[session.rawInput,session.intake?.answer].join('\n');
  const prose=isGuidedLearning(brief) || (!!session.mapTitle && !session.mapSources?.length &&
    session.tree.length<=6 && !!requestMethod(brief,intent));
  const target=outputLanguage(session.outputLanguage);
  const active=allNodes(session.tree).filter(n=>n.checked && !n.pendingIdea && n.decision!=='excluded' && n.decision!=='undecided');
  const unpaired=active.filter(n=>!splitBilingual(n.prompt));
  const paired=active.length && !unpaired.length;
  // With a pending edit, keep a single working draft in the edit's language.
  // Repeating bilingual blocks here would also repeat uploaded text on the next polish.
  const partial=unpaired.length>0 && unpaired.length<active.length;
  // A map stays in the author's language. Assemble whole, independently usable
  // versions rather than alternating languages or prepending the source request.
  if (partial || paired || (target && target!=='both' && active.every(n=>matchesPromptLanguage(n.prompt,target)))) {
    function render(language:'en'|'zh') {
      let index=0;
      function localize(nodes:FeatureNode[]):FeatureNode[] {
        return nodes.map(n=>{
          const prompt=splitBilingual(n.prompt)?.[language] ?? n.prompt;
          const label=matchesPromptLanguage(n.label,language) || !n.checked ? n.label : (language==='en'?'Part ':'部分 ')+(++index);
          const clarification=n.translatedAnswerPrompt===n.prompt ? undefined : n.clarification;
          return {...n,label,prompt,clarification,children:localize(n.children)};
        });
      }
      return assemblePromptFromTree({intent,prose,language,rawInput:'',nodes:localize(session.tree),relations:session.relations});
    }
    if (partial) return render(matchesPromptLanguage(unpaired[0].prompt,'zh')?'zh':'en');
    return target && target!=='both' ? render(target) : bilingualPrompt(render('zh'),render('en'));
  }
  return assemblePromptFromTree({intent,prose,language:en?'en':'zh',rawInput:session.rawInput,nodes:session.tree,relations:session.relations});
}

export function effectivePrompt(session: SessionRecord): string {
  return !session.treeDirty && session.finalPrompt?.trim() ? session.finalPrompt : previewPrompt(session);
}
