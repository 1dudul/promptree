import { requestContext, forgetDraft } from './useMemory';
import { mapInputs } from './useReferences';
import { skillMessages, skillRevision } from './useSkills';
import { computed, ref, shallowRef, watch } from 'vue';
import {
  allNodes,
  effectivePrompt,
  outputLanguage,
  openingAnswer,
  readMapTitle,
  matchesPromptLanguage,
  languageError,
  splitBilingual,
  nodePath,
  protectedPath,
  reconcileTree,
  relationKey,
  setChecked,
  previewPrompt,
  preservesSections,
  splitSections,
  applyPromptVariables,
  buildDecomposeTreeMessages,
  buildExpandNodeMessages,
  CHILDREN_JSON_DELIMITER,
  countCheckedNodes,
  createNodeId,
  estimateTokens,
  extractPromptVariables,
  findNodePath,
  formatExportPrompt,
  parseNodeExpandOutput,
  parsePartialTreeNodes,
  generateMap,
  inferIntent,
  officialDeepSeek,
  THINKING_DELIMITER,

  type ExportFormat,
  type FeatureNode,
  type ImpactSource,
  type NodeRelation,
  type ProjectLink,
  type PromptTemplateId,
  type PromptVersion,
  type RelationType,
  type SavedTemplate,
  type SessionRecord,
} from '@promptree/core';
import { sharedLlmClient } from '@/utils/transport';
import { useSettings } from './useSettings';

const SESSIONS_KEY = 'promptree_sessions_v7';
const TEMPLATES_KEY = 'promptree_templates_v1';

function createId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function createBlankSession(templateId: PromptTemplateId = 'feature'): SessionRecord {
  const now = Date.now();
  return {
    id: createId('sess'),
    title: '新需求',
    createdAt: now,
    updatedAt: now,
    templateId,
    rawInput: '',
    thinkingLog: '',
    tree: [],
    relations: [],
    treeDirty: false,
    versions: [],
    activeVersionId: '',
    finalPrompt: '',
    scenario: 'idea',
    cheapInputTokens: 0,
    cheapOutputTokens: 0,
  };
}

// Read legacy drafts, but never resume a previously connected model or carry execution metadata forward.
function restoreSession(item: SessionRecord, imported = false): SessionRecord {
  const draft = { ...createBlankSession(), ...item };
  for (const key of ['executionRuns', 'compareRuns', 'includeWorkspaceContext'])
    Reflect.deleteProperty(draft, key);
  for (const n of allNodes(draft.tree)) {
    if (n.pendingIdea) n.checked=false;
    for (const key of ['history', 'assignee', 'status']) Reflect.deleteProperty(n, key);
  }
  draft.outputLanguage=outputLanguage(draft.outputLanguage);
  draft.mapTitle = readMapTitle(draft.mapTitle);
  draft.intake = readIntake(draft.intake);
  if (imported) delete draft.impactModelRevision;
  if (draft.project) {
    draft.scenario = 'project';
    const link = draft.project;
    if (imported) draft.project = undefined;
    else if ((link.mode !== 'local' && link.mode !== 'model') || !item.scenario) {
      draft.project = {
        root: link.root,
        revisions: link.revisions,
        syncedAt: link.syncedAt,
        mode: link.mode === 'local' ? 'local' : 'model',
        paused: true,
      };
    }
  }
  return draft;
}

function loadSessions(): SessionRecord[] {
  try {
    const raw = localStorage.getItem(SESSIONS_KEY);
    if (!raw) return [createBlankSession()];
    const parsed = JSON.parse(raw) as SessionRecord[];
    if (!Array.isArray(parsed) || parsed.length === 0) return [createBlankSession()];
    return parsed.map((item) => restoreSession(item));
  } catch {
    return [createBlankSession()];
  }
}

function loadSavedTemplates(): SavedTemplate[] {
  try {
    const raw = localStorage.getItem(TEMPLATES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedTemplate[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

const sessions = ref<SessionRecord[]>(loadSessions());
const savedTemplates = ref<SavedTemplate[]>(loadSavedTemplates());
const activeSessionId = ref<string>(sessions.value[0].id);
const selectedNodeId = ref<string | null>(null);
const variableValues = ref<Record<string, string>>({});

const previewTree = ref<FeatureNode[]>([]);
const isDecomposing = ref(false);
const expandingNodeId = ref<string | null>(null);

const liveThinking = ref('');
const errorMessage = ref('');
const statusToast = ref('');
const impactEvent = shallowRef<{sessionId:string; changes:ImpactSource[]}>();

function readIntake(value: SessionRecord['intake']) {
  if (typeof value?.answer==='string' && typeof value.question==='string' && value.answer.trim())
    return {question:value.question,answer:value.answer};
}

interface GraphSnapshot {
  mapTitle?:string;
  intake?:SessionRecord['intake'];
  tree: FeatureNode[];
  relations: NodeRelation[];
  mapSources?: SessionRecord['mapSources'];
  mapNotice?: string;
  intent?: SessionRecord['intent'];
  directions?:SessionRecord['directions'];
  dismissedIdeas?: string[];
}

const undoMap = ref<Record<string, GraphSnapshot[]>>({});
const redoMap = ref<Record<string, GraphSnapshot[]>>({});
const MAX_HISTORY = 40;

function cloneGraphSnapshot(session: SessionRecord): GraphSnapshot {
  return {
    mapTitle:session.mapTitle,
    intake:readIntake(session.intake),
    tree: JSON.parse(JSON.stringify(session.tree)) as FeatureNode[],
    relations: JSON.parse(JSON.stringify(session.relations ?? [])) as NodeRelation[],
    mapSources: session.mapSources?.map(source=>({...source})),
    mapNotice: session.mapNotice,
    intent: session.intent,
    directions: session.directions?.map(d=>({...d})),
    dismissedIdeas: session.dismissedIdeas?.slice(),
  };
}

function isDescendantNode(node: FeatureNode, targetId: string): boolean {
  for (const child of node.children) {
    if (child.id === targetId || isDescendantNode(child, targetId)) return true;
  }
  return false;
}

function detachNodeFromTree(nodes: FeatureNode[], targetId: string): FeatureNode | null {
  const idx = nodes.findIndex((n) => n.id === targetId);
  if (idx !== -1) {
    const [removed] = nodes.splice(idx, 1);
    return removed;
  }
  for (const n of nodes) {
    if (n.children.length > 0) {
      const found = detachNodeFromTree(n.children, targetId);
      if (found) return found;
    }
  }
  return null;
}

watch(
  () => {
    const s = sessions.value.find((item) => item.id === activeSessionId.value);
    return [s, s?.rawInput] as const;
  },
  ([session, raw], [previous, old]) => {
    if (session && previous === session && raw !== old && session.tree.length) { session.treeDirty = true; delete session.intent; delete session.directions; }
  },
  { flush: 'sync' }
);
let activeAbortController: AbortController | null = null;
watch(
  sessions,
  (val) => {
    try {
      localStorage.setItem(SESSIONS_KEY, JSON.stringify(val.slice(0, 50)));
    } catch {
      errorMessage.value = 'Storage full · 请立即导出备份 / Export a backup before closing';
    }
  },
  { deep: true }
);

watch(
  savedTemplates,
  (val) => {
    try {
      localStorage.setItem(TEMPLATES_KEY, JSON.stringify(val.slice(0, 60)));
    } catch {
      errorMessage.value = 'Storage full · 请立即导出备份 / Export a backup before closing';
    }
  },
  { deep: true }
);

function removeNodeFromTree(nodes: FeatureNode[], targetId: string): boolean {
  const idx = nodes.findIndex((n) => n.id === targetId);
  if (idx !== -1) {
    nodes.splice(idx, 1);
    return true;
  }
  for (const n of nodes) {
    if (n.children.length > 0 && removeNodeFromTree(n.children, targetId)) {
      return true;
    }
  }
  return false;
}

function extractLiveThinking(raw: string, stopMarker: string): string {
  const cleaned = raw.replace(/<think>|<\/think>/gi, '');
  const idx = cleaned.indexOf(stopMarker);
  const segment = idx !== -1 ? cleaned.slice(0, idx) : cleaned;
  return segment.replace(THINKING_DELIMITER, '').trim();
}

function triggerDownload(filename: string, mime: string, content: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function useSession() {
  const { settings, hasValidModelConfig } = useSettings();
  const activeSession = computed<SessionRecord>(() => {
    return sessions.value.find((s) => s.id === activeSessionId.value) ?? sessions.value[0];
  });

  const treeCounts = computed(() => countCheckedNodes(activeSession.value.tree));

  const selectedNodeInfo = computed(() => {
    if (!selectedNodeId.value) return null;
    return findNodePath(activeSession.value.tree, selectedNodeId.value);
  });

  const currentPrompt = computed(() => effectivePrompt(activeSession.value));
  const detectedVariables = computed(() => extractPromptVariables(currentPrompt.value));

  const resolvedFinalPrompt = computed(() => applyPromptVariables(currentPrompt.value, variableValues.value));

  const finalPromptTokens = computed(() => estimateTokens(resolvedFinalPrompt.value));

  const canUndo = computed(() => (undoMap.value[activeSession.value.id]?.length ?? 0) > 0);

  const canRedo = computed(() => (redoMap.value[activeSession.value.id]?.length ?? 0) > 0);

  function pushUndoSnapshot() {
    const s = activeSession.value;
    const stack = undoMap.value[s.id] ?? [];
    stack.push(cloneGraphSnapshot(s));
    if (stack.length > MAX_HISTORY) stack.shift();
    undoMap.value[s.id] = stack;
    redoMap.value[s.id] = [];
  }

  // Only call on an explicit edit. Restoring history, model sync and importing must stay silent.
  function committedNodes(previous?: Pick<FeatureNode,'id'|'prompt'|'label'>, polishId?: string) {
    const s = activeSession.value;
    if (!s.impactModelRevision || s.impactModelRevision !== settings.modelRevision) return;
    const snapshot = undoMap.value[s.id]?.at(-1);
    if (!snapshot && !previous) return;
    const old = new Map((previous ? [previous] : allNodes(snapshot!.tree)).map(n=>[n.id,n]));
    const changes:ImpactSource[] = [];
    for (const n of allNodes(s.tree)) {
      if(previous && n.id!==previous.id)continue;
      const was=old.get(n.id);
      if (!was) changes.push({id:n.id});
      else if(was.prompt!==n.prompt || was.label!==n.label) changes.push({id:n.id,before:{label:was.label,prompt:was.prompt}});
    }
    if (polishId && s.scenario === 'idea') {
      const changed = changes.find(n => n.id === polishId);
      if (changed) changed.polish = true;
    }
    if(changes.length) impactEvent.value={sessionId:s.id,changes};
  }

  function undo() {
    const s = activeSession.value;
    const stack = undoMap.value[s.id];
    if (!stack || stack.length === 0) return;
    const prev = stack.pop()!;
    const rStack = redoMap.value[s.id] ?? [];
    rStack.push(cloneGraphSnapshot(s));
    if (rStack.length > MAX_HISTORY) rStack.shift();
    redoMap.value[s.id] = rStack;
    s.tree = prev.tree;
    s.mapTitle=prev.mapTitle;
    s.intake=prev.intake;
    s.relations = prev.relations;
    s.mapSources = prev.mapSources;
    s.intent = prev.intent;
    s.directions=prev.directions;
    s.mapNotice = prev.mapNotice;
    s.dismissedIdeas = prev.dismissedIdeas;
    s.treeDirty = true;
    s.updatedAt = Date.now();
    notify(settings.locale === 'en' ? 'Undone' : '已撤销');
  }

  function redo() {
    const s = activeSession.value;
    const rStack = redoMap.value[s.id];
    if (!rStack || rStack.length === 0) return;
    const next = rStack.pop()!;
    const uStack = undoMap.value[s.id] ?? [];
    uStack.push(cloneGraphSnapshot(s));
    undoMap.value[s.id] = uStack;
    s.tree = next.tree;
    s.mapTitle=next.mapTitle;
    s.intake=next.intake;
    s.relations = next.relations;
    s.mapSources = next.mapSources;
    s.intent = next.intent;
    s.directions=next.directions;
    s.mapNotice = next.mapNotice;
    s.dismissedIdeas = next.dismissedIdeas;
    s.treeDirty = true;
    s.updatedAt = Date.now();
    notify(settings.locale === 'en' ? 'Redone' : '已重做');
  }

  function notify(msg: string) {
    statusToast.value = msg;
    setTimeout(() => {
      if (statusToast.value === msg) statusToast.value = '';
    }, 2200);
  }

  function createSession(templateId: PromptTemplateId = 'feature') {
    stopActiveRequest();
    const s = createBlankSession(templateId);
    s.language = settings.locale;
    s.title = settings.locale === 'en' ? 'New prompt' : '新提示词';
    sessions.value.unshift(s);
    activeSessionId.value = s.id;
    selectedNodeId.value = null;
    errorMessage.value = '';
    liveThinking.value = '';
    return activeSession.value;
  }

  function importProjectTree(
    title: string,
    rawInput: string,
    tree: FeatureNode[],
    relations: NodeRelation[],
    project?: ProjectLink
  ) {
    const session = createSession();
    Object.assign(session, { title, rawInput, tree, relations, project, scenario: 'project', treeDirty: true });
    selectedNodeId.value = tree[0]?.id ?? null;
  }

  function selectSession(id: string) {
    stopActiveRequest();
    activeSessionId.value = id;
    selectedNodeId.value = null;
    errorMessage.value = '';
    liveThinking.value = '';
  }

  function deleteSession(id: string) {
    const draft=sessions.value.find(x=>x.id===id);
    if (!draft) return;
    forgetDraft(draft);
    if (sessions.value.length <= 1) {
      sessions.value = [createBlankSession()];
      activeSessionId.value = sessions.value[0].id;
      return;
    }
    const idx = sessions.value.findIndex((s) => s.id === id);
    if (idx !== -1) {
      sessions.value.splice(idx, 1);
      if (activeSessionId.value === id) {
        activeSessionId.value = sessions.value[Math.max(0, idx - 1)].id;
      }
    }
  }

  function clearAllSessions() {
    sessions.value.forEach(forgetDraft);
    const blank = createBlankSession();
    blank.title = settings.locale === 'en' ? 'New prompt' : '新需求';
    sessions.value = [blank];
    activeSessionId.value = blank.id;
    selectedNodeId.value = null;
    undoMap.value = {};
    redoMap.value = {};
    notify(settings.locale === 'en' ? 'History cleared' : '已清空历史会话');
  }

  function saveCurrentAsTemplate(customName?: string) {
    const s = activeSession.value;
    if (!effectivePrompt(s).trim() && s.tree.length === 0) {
      notify(settings.locale === 'en' ? 'Nothing to save yet' : '当前没有可保存的内容');
      return;
    }
    const name = (customName || s.title || s.rawInput.slice(0, 20) || 'Untitled').trim();
    const tpl: SavedTemplate = {
      id: createId('tpl'),
      name,
      scenario: s.scenario,
      mapTitle:s.mapTitle,
      intake:readIntake(s.intake),
      outputLanguage: s.outputLanguage,
      intent: s.intent,
      layout: s.layout,
      createdAt: Date.now(),
      rawInput: s.rawInput,
      tree: JSON.parse(JSON.stringify(s.tree)) as FeatureNode[],
      relations: JSON.parse(JSON.stringify(s.relations ?? [])) as NodeRelation[],
      finalPrompt: effectivePrompt(s),
    };
    savedTemplates.value.unshift(tpl);
    notify(settings.locale === 'en' ? `Saved template "${name}"` : `已存为模板「${name}」`);
  }

  function applyTemplate(templateId: string) {
    const tpl = savedTemplates.value.find((t) => t.id === templateId);
    if (!tpl) return;
    const s = createBlankSession('feature');
    s.title = tpl.name;
    s.rawInput = tpl.rawInput;
    s.mapTitle=readMapTitle(tpl.mapTitle);
    s.intake=readIntake(tpl.intake);
    s.tree = JSON.parse(JSON.stringify(tpl.tree)) as FeatureNode[];
    s.scenario = tpl.scenario ?? 'idea';
    s.intent = tpl.intent;
    s.outputLanguage = outputLanguage(tpl.outputLanguage);
    s.layout = tpl.layout;
    s.language = settings.locale;
    s.relations = JSON.parse(JSON.stringify(tpl.relations)) as NodeRelation[];
    s.finalPrompt = tpl.finalPrompt;
    if (tpl.finalPrompt.trim()) {
      pushVersion(s, tpl.finalPrompt, 'V1 · Template', 'composed');
    }
    sessions.value.unshift(s);
    activeSessionId.value = s.id;
    selectedNodeId.value = null;
    notify(settings.locale === 'en' ? `Loaded "${tpl.name}"` : `已载入模板「${tpl.name}」`);
  }

  function deleteTemplate(templateId: string) {
    const idx = savedTemplates.value.findIndex((t) => t.id === templateId);
    if (idx !== -1) {
      savedTemplates.value.splice(idx, 1);
      notify(settings.locale === 'en' ? 'Template deleted' : '已删除模板');
    }
  }

  function exportSessionsBackup() {
    const payload = {
      schema: 'promptree-backup/v1',
      exportedAt: new Date().toISOString(),
      sessions: sessions.value.map((session) => ({ ...session, project: undefined, impactModelRevision: undefined })),
      templates: savedTemplates.value,
    };
    const stamp = new Date().toISOString().slice(0, 10);
    triggerDownload(
      `promptree-backup-${stamp}.json`,
      'application/json;charset=utf-8',
      JSON.stringify(payload, null, 2)
    );
    notify(settings.locale === 'en' ? 'Backup exported' : '已导出本地数据备份');
  }

  function importSessionsBackup(rawJson: string): boolean {
    try {
      const parsed = JSON.parse(rawJson) as {
        sessions?: SessionRecord[];
        templates?: SavedTemplate[];
      };
      let imported = 0;
      if (Array.isArray(parsed.sessions) && parsed.sessions.length > 0) {
        const existingIds = new Set(sessions.value.map((s) => s.id));
        const incoming = parsed.sessions
          .filter((item) => item && typeof item.id === 'string' && !existingIds.has(item.id))
          .map((item) => restoreSession(item, true));
        if (incoming.length > 0) {
          sessions.value.unshift(...incoming);
          activeSessionId.value = incoming[0].id;
          imported += incoming.length;
        }
      }
      if (Array.isArray(parsed.templates) && parsed.templates.length > 0) {
        const existingTplIds = new Set(savedTemplates.value.map((t) => t.id));
        const incomingTpls = parsed.templates.filter(
          (t) => t && typeof t.id === 'string' && !existingTplIds.has(t.id)
        );
        if (incomingTpls.length > 0) {
          savedTemplates.value.unshift(...incomingTpls);
          imported += incomingTpls.length;
        }
      }
      notify(
        settings.locale === 'en'
          ? imported > 0
            ? `Imported ${imported} items`
            : 'No new items to import'
          : imported > 0
            ? `已导入 ${imported} 条记录`
            : '没有新增记录可导入'
      );
      return true;
    } catch {
      notify(settings.locale === 'en' ? 'Invalid JSON file' : '导入失败：JSON 格式无效');
      return false;
    }
  }

  function pushVersion(
    session: SessionRecord,
    content: string,
    label: string,
    source: PromptVersion['source']
  ) {
    const version: PromptVersion = {
      id: createId('ver'),
      createdAt: Date.now(),
      label,
      content,
      source,
    };
    session.versions.push(version);
    session.activeVersionId = version.id;
    session.finalPrompt = content;
    session.updatedAt = Date.now();
  }

  function switchVersion(versionId: string) {
    const s = activeSession.value;
    const found = s.versions.find((v) => v.id === versionId);
    if (found) {
      s.activeVersionId = found.id;
      s.finalPrompt = found.content;
      s.treeDirty = false;
    }
  }

  function stopActiveRequest() {
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    isDecomposing.value = false;
    previewTree.value = [];
    expandingNodeId.value = null;
  }

  function selectNode(nodeId: string | null) {
    selectedNodeId.value = nodeId;
  }

  function isProtected(id: string, includeChildren = false) {
    const tree = activeSession.value.tree;
    const node = findNodePath(tree, id)?.node;
    if (node?.pendingIdea) {
      notify(settings.locale === 'en' ? 'Review this idea first' : '请先处理这条建议或问题');
      return true;
    }
    if (
      protectedPath(tree, id) ||
      (includeChildren && node && allNodes(node.children).some((n) => n.decision && n.decision !== 'auto'))
    ) {
      notify(settings.locale === 'en' ? 'Unlock this branch first' : '请先解锁此分支');
      return true;
    }
    return false;
  }

  function updateNodePrompt(nodeId: string, prompt: string, committed=true) {
    const found = findNodePath(activeSession.value.tree, nodeId);
    if (!found || found.node.prompt === prompt || isProtected(nodeId)) return;
    pushUndoSnapshot();
    const n = found.node;
    if (activeSession.value.scenario === 'idea') {
      n.idea ??= n.prompt;
      n.confirmedIdea = true;
    }
    n.originalPrompt ??= n.prompt;
    n.prompt = prompt;
    if (n.clarification?.answer && !prompt.includes(n.clarification.answer)) {
      n.clarification.status='pending';
      delete n.clarification.answer;
    }
    activeSession.value.treeDirty = true;
    activeSession.value.updatedAt = Date.now();
    if(committed) committedNodes();
  }

  function updateIdea(nodeId: string, text: string) {
    const s = activeSession.value;
    const n = findNodePath(s.tree, nodeId)?.node;
    const idea = text.trim();
    if (!n || !idea || s.scenario !== 'idea' || isProtected(nodeId) || idea === (n.idea || n.prompt)) return;
    pushUndoSnapshot();
    n.originalIdea ??= n.idea || n.prompt;
    n.originalPrompt ??= n.prompt;
    n.idea = n.prompt = idea;
    n.confirmedIdea=true;
    delete n.criteria;
    delete n.evidence;
    delete n.lastInstruction;
    delete n.quality;
    if (n.clarification?.answer && !idea.includes(n.clarification.answer)) {
      n.clarification.status = 'pending';
      delete n.clarification.answer;
    }
    s.treeDirty = true;
    s.updatedAt = Date.now();
    committedNodes(undefined, n.id);
  }

  function missingApiMsg(): string {
    return settings.locale === 'en'
      ? 'Please configure your Model API Key in Settings first'
      : '请先在右上角「API 设置」中配置模型 API Key';
  }

  async function copyNodePrompt(nodeId: string) {
    const found = findNodePath(activeSession.value.tree, nodeId);
    if (!found) return;
    const payload = applyPromptVariables(found.node.prompt, variableValues.value);
    try {
      if (window.promptree?.copyText) {
        await window.promptree.copyText(payload);
      } else {
        await navigator.clipboard.writeText(payload);
      }
      notify(settings.locale === 'en' ? `Copied "${found.node.label}"` : `已复制「${found.node.label}」提示词`);
    } catch {
      notify(settings.locale === 'en' ? 'Copy failed' : '复制失败');
    }
  }

  function toggleNodeCheck(nodeId: string) {
    const s = activeSession.value;
    const n = findNodePath(s.tree, nodeId)?.node;
    if (!n || isProtected(nodeId)) return;
    pushUndoSnapshot();
    if (!setChecked(s.tree, nodeId, !n.checked)) {
      notify(settings.locale === 'en' ? 'Locked items remain selected' : '已保留锁定的选项');
    }
    s.treeDirty = true;
    s.updatedAt = Date.now();
  }

  function toggleNodeExpand(nodeId: string) {
    const found = findNodePath(activeSession.value.tree, nodeId);
    if (found) {
      found.node.expanded = !found.node.expanded;
    }
  }

  function updateNodeLabel(nodeId: string, label: string, note?: string) {
    const found = findNodePath(activeSession.value.tree, nodeId);
    if (found && label.trim() && !isProtected(nodeId)) {
      pushUndoSnapshot();
      found.node.label = label.trim();
      if (note !== undefined) found.node.note = note.trim() || undefined;
      activeSession.value.treeDirty = true;
      activeSession.value.updatedAt = Date.now();
      committedNodes();
    }
  }

  function addNode(parentId: string | null, label: string) {
    const trimmed = label.trim();
    if (!trimmed || (parentId && isProtected(parentId))) return;
    const s = activeSession.value;
    pushUndoSnapshot();
    const newNode: FeatureNode = {
      id: createNodeId('u'),
      label: trimmed,
      ...(s.scenario === 'idea' ? { idea: trimmed, originalIdea: trimmed, confirmedIdea:true } : {}),
      prompt: trimmed,
      checked: true,
      expanded: true,
      children: [],
    };
    if (!parentId) {
      s.tree.push(newNode);
    } else {
      const found = findNodePath(s.tree, parentId);
      if (found) {
        for (const parent of nodePath(s.tree, parentId)) parent.checked = true;
        found.node.children.push(newNode);
        found.node.expanded = true;
        found.node.checked = true;
      }
    }
    s.treeDirty = true;
    s.updatedAt = Date.now();
    committedNodes(undefined, newNode.id);
  }

  function reparentNode(sourceId: string, targetParentId: string | null): boolean {
    if (!sourceId || sourceId === targetParentId) return false;
    const s = activeSession.value;
    const sourceFound = findNodePath(s.tree, sourceId);
    if (!sourceFound || isProtected(sourceId, true) || (targetParentId && isProtected(targetParentId)))
      return false;
    if (targetParentId && isDescendantNode(sourceFound.node, targetParentId)) {
      notify(settings.locale === 'en' ? 'Cannot drop into descendant' : '不能拖入自身的子节点');
      return false;
    }
    pushUndoSnapshot();
    const detached = detachNodeFromTree(s.tree, sourceId);
    if (!detached) return false;

    if (!targetParentId) {
      s.tree.push(detached);
    } else {
      const targetFound = findNodePath(s.tree, targetParentId);
      if (!targetFound) {
        s.tree.push(detached);
      } else {
        targetFound.node.children.push(detached);
        targetFound.node.expanded = true;
        if (detached.checked) for (const parent of nodePath(s.tree, targetParentId)) parent.checked = true;
      }
    }
    s.treeDirty = true;
    s.updatedAt = Date.now();
    notify(settings.locale === 'en' ? 'Hierarchy updated' : '已调整节点层级');
    return true;
  }

  function setAllExpanded(expanded: boolean) {
    const walk = (nodes: FeatureNode[]) => {
      for (const n of nodes) {
        n.expanded = expanded;
        if (n.children.length > 0) walk(n.children);
      }
    };
    walk(activeSession.value.tree);
  }

  function setAllChecked(checked: boolean) {
    pushUndoSnapshot();
    for (const n of activeSession.value.tree) {
      setChecked(activeSession.value.tree, n.id, checked);
    }
    activeSession.value.treeDirty = true;
    activeSession.value.updatedAt = Date.now();
  }

  function instantAssemblePrompt() {
    const s = activeSession.value;
    if (s.tree.length === 0 && !s.treeDirty) return;
    const assembled = previewPrompt(s);
    if (!assembled) return;
    const checkedCount = countCheckedNodes(s.tree).checked;
    const label =
      settings.locale === 'en'
        ? `V${s.versions.length + 1} · Built (${checkedCount})`
        : `V${s.versions.length + 1} · 拼装(${checkedCount}项)`;
    pushVersion(s, assembled, label, 'composed');
    s.treeDirty = false;
  }

  function addRelation(fromId: string, toId: string, type: RelationType, label?: string) {
    if (!fromId || !toId || fromId === toId || isProtected(fromId) || isProtected(toId)) return;
    if (![fromId,toId].every(id=>nodePath(activeSession.value.tree,id).length)) return;
    const s = activeSession.value;
    pushUndoSnapshot();
    const key = relationKey(fromId, toId, type);
    const dup = s.relations.find((r) => relationKey(r.fromId,r.toId,r.type) === key);
    if (dup) {
      if (label !== undefined) dup.label = label.trim() || undefined;
      s.treeDirty = true;
      notify(settings.locale === 'en' ? 'Link updated' : '关系已更新');
      return;
    }
    const rel: NodeRelation = {
      id: createNodeId('rel'),
      fromId,
      toId,
      type,
      label: label?.trim() || undefined,
    };
    s.relations.push(rel);
    s.treeDirty = true;
    s.updatedAt = Date.now();
    notify(settings.locale === 'en' ? 'Link created' : '已建立模块关系');
  }

  function deleteRelation(relationId: string) {
    const s = activeSession.value;
    const idx = s.relations.findIndex((r) => r.id === relationId);
    if (idx !== -1) {
      if (isProtected(s.relations[idx].fromId) || isProtected(s.relations[idx].toId)) return;
      pushUndoSnapshot();
      s.relations.splice(idx, 1);
      s.treeDirty = true;
      s.updatedAt = Date.now();
    }
  }

  function exportFormattedPrompt(format: ExportFormat = 'markdown') {
    const s = activeSession.value;
    if (!currentPrompt.value.trim() && format !== 'json') return;

    const out = formatExportPrompt({
      format,
      title: s.title || 'prompt',
      rawInput: s.rawInput,
      finalPrompt: resolvedFinalPrompt.value,
      tree: s.tree,
      relations: s.relations ?? [],
    });
    triggerDownload(out.filename, out.mime, out.content);
    notify(settings.locale === 'en' ? `Exported ${out.filename}` : `已导出 ${out.filename}`);
  }

  function deleteNode(nodeId: string) {
    const s = activeSession.value;
    if (isProtected(nodeId, true)) return;
    pushUndoSnapshot();
    if (removeNodeFromTree(s.tree, nodeId)) {
      if (selectedNodeId.value === nodeId) selectedNodeId.value = null;
      s.relations = s.relations.filter(
        (r) => Boolean(findNodePath(s.tree, r.fromId)) && Boolean(findNodePath(s.tree, r.toId))
      );
      s.treeDirty = true;
      s.updatedAt = Date.now();
    }
  }

  function composeAnswer(nodeId:string) {
    const s=activeSession.value, refs=mapInputs(s);
    if (!openingAnswer(s) || s.tree[1].id!==nodeId || !s.impactModelRevision ||
        s.impactModelRevision!==settings.modelRevision || !hasValidModelConfig() || refs.busy ||
        refs.online || refs.files.length || refs.extra.trim()) return false;
    // Use the edit's single permitted request. No search, staged attachments,
    // saved personal notes or second per-node polish on this path.
    void decomposeIdea(true,true);
    return true;
  }

  async function decomposeIdea(autoImpact = false, automaticAnswer = false) {
    const s = activeSession.value;
    const raw = s.rawInput.trim();
    const opening = openingAnswer(s);
    if (automaticAnswer && !opening) return;
    const destination = settings.modelRevision;
    const attachments = mapInputs(s);
    const en = settings.locale === 'en';
    if (attachments.busy) return;
    if (s.scenario === 'idea' && (attachments.files.length || attachments.extra.trim()) && attachments.destination !== destination) {
      let host = '';
      try { host = new URL(settings.model.baseUrl).host; } catch { return; }
      const target = settings.model.model + ' · ' + host;
      if (!window.confirm((en ? 'Model changed. Send the attached text to ' : '模型已更改。是否将参考资料正文发给 ') + target + '?')) return;
      attachments.destination = destination;
    }
    if (!raw) {
      errorMessage.value = settings.locale === 'en' ? 'Enter a task or idea first' : '请先输入需求想法';
      return;
    }
    if (!hasValidModelConfig()) {
      errorMessage.value = missingApiMsg();
      return;
    }

    const notes = s.scenario==='idea' && !automaticAnswer ? await requestContext(s,'map',destination) : {};
    if (!notes || activeSession.value!==s || destination!==settings.modelRevision || s.rawInput.trim()!==raw) return;
    stopActiveRequest();
    errorMessage.value = '';
    isDecomposing.value = true;
    liveThinking.value = '';
    s.language = settings.locale;
    s.title = raw.replace(/\s+/g, ' ').slice(0, 30);

    const request = new AbortController();
    activeAbortController = request;
    const model = {...settings.model};
    const initial = !s.tree.length;
    const rewrite = s.scenario === 'rewrite';
    const idea = s.scenario === 'idea';
    const fingerprint = () => JSON.stringify([s.rawInput,s.intake,s.tree,s.relations,s.scenario,s.outputLanguage,s.impactModelRevision,s.treeDirty,s.finalPrompt,settings.modelRevision,skillRevision.value,attachments]);
    const before = fingerprint();
    const check = () => {
      request.signal.throwIfAborted();
      if (activeSession.value !== s || before !== fingerprint()) throw Error(en ? 'Draft, references, skills or model changed. Retry.' : '草稿、资料、技能或模型已更改，请重试。');
    };
    try {
      const sources = idea ? attachments.files.flatMap(file=>file.pages) : [];
      if (idea && attachments.extra.trim()) sources.push({title:en?'Additional context':'补充说明',text:attachments.extra.trim()});
      let searchNotice='';
      if (idea && attachments.online) {
        if (!officialDeepSeek(model) || !attachments.query.trim()) throw Error(en?'Check search settings':'请确认联网检索词与 DeepSeek 官方接口');
        liveThinking.value = en?'Searching the web…':'正在联网检索…';
        try {
          const web = await sharedLlmClient.search(model,attachments.query,request.signal);
          if (!web.length) searchNotice = en?'No web matches':'未检索到网页';
          sources.push(...web);
        } catch (err) {
          check();
          const code = (err as Error).message.match(/HTTP [0-9]+/)?.[0] ?? '';
          searchNotice = (en?'Search failed, continued without web sources ':'联网失败，已使用现有信息建图 ') + code;
        }
      }
      check();
      const answers = allNodes(s.tree).flatMap(n=>n.checked && n.clarification?.status==='answered' && n.clarification.answer ? [{question:n.clarification.question,answer:n.clarification.answer}] : []);
      if (idea && s.intake) answers.unshift(s.intake);
      const combined = [raw,...answers.map(a=>a.answer)].join('\n');
      const messages = buildDecomposeTreeMessages({
        rawInput:raw,templateId:s.templateId,rewrite,language:settings.locale,limits:settings.decomposeLimits,
        outputLanguage:idea?s.outputLanguage:undefined,references:sources,answers,dismissed:s.dismissedIdeas,
        personalContext:Object.keys(notes).length?notes:undefined,
        decisions: idea && !opening ? allNodes(s.tree).filter(n=>n.confirmedIdea && n.checked && !n.pendingIdea).map(n=>({label:n.label,idea:n.idea || n.prompt})) : undefined,
      });
      const generated = await generateMap({
        input:raw,en,rewrite,sources,outputLanguage:idea?s.outputLanguage:undefined,answers:answers.map(a=>a.answer),existing:!initial,
        opening:!!opening,singleAttempt:automaticAnswer,messages:skillMessages(messages,rewrite?'split':'map',rewrite ? undefined : inferIntent(combined)),
        request:async (payload,attempt)=>{
          check();
          previewTree.value=[];
          liveThinking.value=attempt?(en?'Repairing the map…':'正在重试并修复导图…'):opening?(en?'Organizing your answer…':'正在结合你的回答整理导图与提示词…'):'';
          let buffer='', lastPartialAt=0, lastNodeTotal=0, reason='';
          const text = await sharedLlmClient.stream(model,payload,{
            signal:request.signal,jsonObject:true,onFinishReason:r=>{reason=r;},
            onChunk:delta=>{
              buffer+=delta;
              const now=Date.now();
              if (initial && now-lastPartialAt>=220 && buffer.includes('"nodes"')) {
                lastPartialAt=now;
                const nodes=parsePartialTreeNodes(buffer);
                const count=countCheckedNodes(nodes).total;
                if(count>lastNodeTotal){lastNodeTotal=count;previewTree.value=nodes;}
              }
            },
          });
          check();
          return {text,reason};
        },
      });
      check();
      const incoming=generated.result;
      // IDs such as n1 and n2 are local to a response, not persistent node identities.
      const ids = new Map<string,string>();
      for (const n of allNodes(incoming.nodes)) {
        ids.set(n.id, createNodeId());
        n.id = ids.get(n.id)!;
      }
      for (const r of incoming.relations) {
        r.id = createNodeId('rel');
        r.fromId = ids.get(r.fromId)!;
        r.toId = ids.get(r.toId)!;
      }
      const parsed = reconcileTree(initial || opening ? [] : s.tree, s.relations, incoming, idea ? s.dismissedIdeas : undefined);
      if (s.scenario === 'rewrite') {
        if (initial && parsed.nodes.length && !preservesSections(raw, parsed.nodes)) {
          parsed.nodes = splitSections(raw);
          parsed.relations = [];
          notify(settings.locale === 'en' ? 'AI changed the source. Split original paragraphs instead.' : '模型改写了原文，已按原始段落分段。');
        }
        const joined = allNodes(parsed.nodes)
          .map((n) => n.prompt)
          .join('\n');
        if (extractPromptVariables(raw).some((key) => !extractPromptVariables(joined).includes(key))) {
          throw Error('Missing variable · 拆解结果遗漏了变量，请重试或选择本地分段。');
        }
      }
      s.thinkingLog = parsed.thinking;
      if (parsed.nodes.length > 0) {
        if (!initial && !automaticAnswer) pushUndoSnapshot();
        if (opening) {
          s.intake=opening;
          selectedNodeId.value=null;
        }
        s.mapTitle=parsed.mapTitle;
        s.intent = parsed.intent;
        s.directions=parsed.directions;
        s.mapSources = sources.map(({title,url})=>({title,url}));
        s.mapNotice = [searchNotice,generated.notice].filter(Boolean).join(' · ') || undefined;
        if (s.mapNotice) notify(s.mapNotice);
        if (initial && autoImpact && s.scenario === 'idea') s.impactModelRevision = destination;
        s.tree = parsed.nodes;
        s.relations = parsed.relations;
        s.treeDirty = true;
        if (settings.autoAssembleAfterDecompose) {
          instantAssemblePrompt();
        }
      } else {
        errorMessage.value =
          settings.locale === 'en'
            ? 'Model returned no valid tree JSON. Please retry.'
            : '模型未返回有效树结构，请重试或切换模型';
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        errorMessage.value = err instanceof Error ? err.message : String(err);
      }
    } finally {
      if (request !== activeAbortController) return;
      previewTree.value = [];
      isDecomposing.value = false;
      liveThinking.value = '';
      activeAbortController = null;
    }
  }

  async function expandNodeWithAi(nodeId: string, userHint?: string) {
    const s = activeSession.value;
    const found = findNodePath(s.tree, nodeId);
    if (!found || isProtected(nodeId)) return;
    if (!hasValidModelConfig()) {
      errorMessage.value = missingApiMsg();
      return;
    }

    stopActiveRequest();
    pushUndoSnapshot();
    errorMessage.value = '';
    expandingNodeId.value = nodeId;
    liveThinking.value = '';

    const request = new AbortController();
    activeAbortController = request;
    const before = JSON.stringify([s.rawInput, s.tree, s.relations, s.outputLanguage, settings.modelRevision, skillRevision.value]);
    try {
      const messages = buildExpandNodeMessages({
        rawInput: s.rawInput,
        fullTree: s.tree,
        outputLanguage: s.scenario==='idea' ? s.outputLanguage : undefined,
        targetPath: found.path,
        existingChildren: found.node.children,
        userHint,
        rewrite: s.scenario === 'rewrite',
        language: settings.locale,
        limits: settings.decomposeLimits,
      });

      let buffer = '';
      const fullText = await sharedLlmClient.stream(settings.model, skillMessages(messages, s.scenario === 'rewrite' ? 'split' : 'map', s.scenario === 'idea' ? s.intent ?? inferIntent(s.rawInput) : undefined), {
        signal: request.signal,
        onChunk: (delta) => {
          buffer += delta;
          liveThinking.value = extractLiveThinking(buffer, CHILDREN_JSON_DELIMITER);
        },
      });

      if (request.signal.aborted || activeSession.value !== s) return;
      if (before !== JSON.stringify([s.rawInput, s.tree, s.relations, s.outputLanguage, settings.modelRevision, skillRevision.value]))
        throw Error('Draft, model or skills changed · 原稿、模型或技能已更改，请重试');
      const target=s.scenario==='idea'?s.outputLanguage:undefined;
      const parsed = parseNodeExpandOutput(fullText,!!target);
      if (target && allNodes(parsed.children).some(n=>n.checked && !matchesPromptLanguage(n.prompt,target)))
        throw languageError(settings.locale==='en');
      s.thinkingLog = parsed.thinking;
      if (parsed.children.length > 0) {
        if (s !== activeSession.value || isProtected(nodeId)) return;
        const names = new Set(
          allNodes(s.tree)
            .filter((n) => n.decision && n.decision !== 'auto')
            .map((n) => n.label.trim().toLowerCase())
        );
        const fresh = parsed.children.filter(
          (child) => !allNodes([child]).some((n) => names.has(n.label.trim().toLowerCase()))
        );
        for (const n of allNodes(fresh)) n.id = createNodeId();
        if (!fresh.length) return;
        found.node.children.push(...fresh);
        committedNodes();
        for (const parent of nodePath(s.tree, nodeId)) parent.checked = true;
        found.node.expanded = true;
        found.node.checked = true;
        s.treeDirty = true;
        notify(settings.locale === 'en' ? `Expanded "${found.node.label}"` : `已拆解「${found.node.label}」`);
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        errorMessage.value = err instanceof Error ? err.message : String(err);
      }
    } finally {
      if (request !== activeAbortController) return;
      expandingNodeId.value = null;
      liveThinking.value = '';
      activeAbortController = null;
    }
  }

  function saveVersion(content: string, source: PromptVersion['source'] = 'manual') {
    const s = activeSession.value;
    if (!content.trim()) return;
    pushVersion(s, content, 'V' + (s.versions.length + 1) + ' · ' + new Date().toLocaleTimeString(), source);
    s.treeDirty = false;
  }

  async function copyFinalPrompt(language?: 'en'|'zh'|Event) {
    const single=typeof language==='string' && splitBilingual(currentPrompt.value)?.[language];
    const payload = (single ? applyPromptVariables(single,variableValues.value) : resolvedFinalPrompt.value).trim();
    if (!payload) return;
    try {
      if (window.promptree?.copyText) {
        await window.promptree.copyText(payload);
      } else {
        await navigator.clipboard.writeText(payload);
      }
      notify(settings.locale === 'en' ? 'Copied' : '已复制');
    } catch {
      notify(settings.locale === 'en' ? 'Copy failed' : '复制失败');
    }
  }

  return {
    sessions,
    savedTemplates,
    activeSession,
    activeSessionId,
    selectedNodeId,
    selectedNodeInfo,
    variableValues,
    currentPrompt,
    detectedVariables,
    resolvedFinalPrompt,
    treeCounts,
    isDecomposing,
    previewTree,
    expandingNodeId,

    canUndo,
    canRedo,
    liveThinking,
    errorMessage,
    statusToast,
    finalPromptTokens,
    createSession,
    importProjectTree,
    invalidateGraphHistory() {
      delete undoMap.value[activeSession.value.id];
      delete redoMap.value[activeSession.value.id];
    },
    pushUndoSnapshot,
    impactEvent, committedNodes,
    saveVersion,
    selectSession,
    deleteSession,
    clearAllSessions,
    saveCurrentAsTemplate,
    applyTemplate,
    deleteTemplate,
    exportSessionsBackup,
    importSessionsBackup,
    switchVersion,
    stopActiveRequest,
    undo,
    redo,
    selectNode,
    toggleNodeCheck,
    toggleNodeExpand,
    setAllExpanded,
    setAllChecked,
    updateNodeLabel,
    updateNodePrompt,
    updateIdea,
    addNode,
    reparentNode,
    deleteNode,
    addRelation,
    deleteRelation,
    decomposeIdea,
    composeAnswer,
    expandNodeWithAi,
    copyNodePrompt,
    instantAssemblePrompt,
    exportFormattedPrompt,
    copyFinalPrompt,
    notify,
  };
}
