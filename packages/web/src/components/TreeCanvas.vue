<script setup lang="ts">
import {managing,memory} from '@/composables/useMemory';
import ExploreIdeas from './ExploreIdeas.vue';
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import {
  ContactRound,
  ArrowRight,
  ArrowUp,
  Check,
  CircleHelp,
  Lightbulb,
  ChevronsDownUp,
  ChevronsUpDown,
  Link2,
  Music2,
  FileText,
  FolderOpen,
  SlidersHorizontal,
  LockKeyhole,
  Loader2,
  Maximize2,
  Mic,
  MicOff,
  Minus,
  Plus,
  Redo2,
  Search,
  Sparkles,
  Square,
  Trash2,
  Undo2,
  X,
} from 'lucide-vue-next';
import { decideSuggestion, allNodes, nodePath, getRelationLabel, validateTree, protectedPath, type RelationType } from '@promptree/core';
import { openPlayerExample } from '@/utils/exampleMap';
import MapCard from './MapCard.vue';
import { useMapEdits } from '@/composables/useMapEdits';
import ReferencePanel from './ReferencePanel.vue';
import { mapInputs } from '@/composables/useReferences';
import ProjectBar from './ProjectBar.vue';
import { useSession } from '@/composables/useSession';
import { useVoiceInput } from '@/composables/useVoiceInput';
import {
  computeHorizontalTreeLayout,
  computeMindMapLayout,
  computeRelationArcs,
  type PositionedNode,
} from '@/utils/treeLayout';

const props = defineProps<{previewOpen:boolean;canLocate?:boolean;focusMap:()=>boolean}>();
const emit = defineEmits<{
  (e: 'generate-prompt'): void;
  (e: 'optimize-original'): void;
  (e: 'inspect-node', nodeId: string): void;
  (e: 'need-api-key'): void;
  (e: 'open-workspace'): void;
}>();

const {
  activeSession,
  savedTemplates,
  committedNodes, pushUndoSnapshot,
  selectedNodeId,
  treeCounts,
  isDecomposing, previewTree,
  expandingNodeId,

  canUndo,
  canRedo,
  liveThinking,
  errorMessage,
  undo,
  redo,
  applyTemplate,
  selectNode,
  toggleNodeCheck,
  toggleNodeExpand,
  setAllExpanded,
  updateNodeLabel,
  addNode,
  reparentNode,
  deleteNode,
  addRelation,
  deleteRelation,
  decomposeIdea,
  expandNodeWithAi,
  updateIdea,
  createSession,
  stopActiveRequest,
} = useSession();

const RELATION_STYLES: Record<
  string,
  { stroke: string; badgeClass: string; dashed?: boolean }
> = {
  depends: {
    stroke: '#2563eb',
    badgeClass: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/40 dark:bg-blue-950/80 dark:text-blue-300',
  },
  dataflow: {
    stroke: '#059669',
    badgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-950/80 dark:text-emerald-300',
  },
  conflict: {
    stroke: '#e11d48',
    badgeClass: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-500/40 dark:bg-rose-950/80 dark:text-rose-300',
    dashed: true,
  },
  sync: {
    stroke: '#7c3aed',
    badgeClass: 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-500/40 dark:bg-violet-950/80 dark:text-violet-300',
  },
};

const DEFAULT_RELATION_STYLE = {
  stroke: '#475569',
  badgeClass: 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-300',
};

function getRelationStyle(type: RelationType) {
  return RELATION_STYLES[type] ?? DEFAULT_RELATION_STYLE;
}

const RELATION_TYPES: RelationType[] = ['depends', 'dataflow', 'sync', 'conflict'];

const relationViewMode = ref<'all' | 'selected' | 'hidden'>('all');
const linkingFromId = ref<string | null>(null);
const linkingToId = ref<string | null>(null);
let dragLink = false;
const linkingType = ref<RelationType>('depends');
const linkingLabel = ref('');

// Drag-to-reparent state
const draggingNodeId = ref<string | null>(null);
const dropTargetId = ref<string | null>(null);

// Canvas node search (Ctrl+F)
const searchOpen = ref(false);
const searchQuery = ref('');
const searchIndex = ref(0);
const searchInputRef = ref<HTMLInputElement | null>(null);

import { useSettings } from '@/composables/useSettings';
import { useI18n } from '@/composables/useI18n';
const { settings, hasValidModelConfig } = useSettings();
const { t, locale } = useI18n();

function sourceBadge(id:string) {
  const state = nodeById.value.get(id)?.sourceState;
  return state && (locale.value === 'zh' ? {new:'新增', changed:'变更',missing:'可能移除',review:'待核对'} : {new:'New',changed:'Changed',missing:'Missing?',review:'Review'})[state];
}
const nodeById = computed(() => new Map(allNodes(activeSession.value.tree).map(n => [n.id, n])));
const en = computed(()=>locale.value==='en');
const refs = computed(()=>mapInputs(activeSession.value));
const rewriting = computed(()=>activeSession.value.scenario==='rewrite');
function optimizeOriginal(){
  if(!hasValidModelConfig()) return emit('need-api-key');
  const s=activeSession.value;
  const original=s.rawInput.trim();
  if(!original) return;
  s.language=locale.value;
  s.title=original.slice(0,30);
  addNode(null,en.value?'Original prompt':'原始提示词');
  s.tree[0].prompt=original;
  selectNode(s.tree[0].id);
  emit('optimize-original');
}
function startManually(){
  const s = activeSession.value;
  const text = s.rawInput.trim();
  if (!text) return;
  s.title = text.slice(0,30);
  s.language = locale.value;
  const blocks = text.split(/\n\s*\n|\n(?=#{1,5} )/).filter(Boolean);
  for (const block of blocks) {
    const part = block.trim();
    if (!part) continue;
    addNode(null,part.replace(/^#+\s*/, '').slice(0,28) || (en.value?'Section':'段落'));
    const n = s.tree.at(-1)!;
    n.prompt = part;
    if (!rewriting.value) n.originalIdea = n.idea = part;
  }
  if (rewriting.value) inspect(s.tree[0].id);
  else { selectNode(null); nextTick(fitToView); }
}
function tryExample(){
  const s = activeSession.value.rawInput.trim() ? createSession() : activeSession.value;
  openPlayerExample(s,en.value);
  selectNode(null);
  nextTick(fitToView);
}

const BRANCH_COLORS = ['#059669','#0284c7','#8b5cf6','#d97706','#e11d48'];

const viewportRef = ref<HTMLDivElement | null>(null);
const panX = ref(24);
const panY = ref(24);
const scale = ref(1);
const isPanning = ref(false);
let panStartX = 0;
let panStartY = 0;

// Inline edit / add popups
const editingNodeId = ref<string | null>(null);
const editText = ref('');


const addingParentId = ref<string | null | undefined>(undefined); // undefined = closed, null = root
const newNodeText = ref('');
const addInputRef = ref<HTMLInputElement | null>(null);

const instructions = ref<Record<string,string>>(Object.create(null));
const toolsOpen = ref(false);
const rootOpen = ref(false);

const { isSupported: voiceSupported, isListening, toggleListening } = useVoiceInput(
  (transcript) => {
    const cur = activeSession.value.rawInput;
    activeSession.value.rawInput = cur ? `${cur} ${transcript}` : transcript;
  }
);

const rootTitle = computed(() => {
  const title = activeSession.value.mapTitle?.trim();
  if (title) return title;
  const raw = activeSession.value.rawInput.trim();
  if (!raw) return en.value ? 'My idea' : '我的想法';
  return raw
    .replace(/^(帮我|请帮我|我想|我要|做一个|做个|写一个|开发一个)+/, '')
    .split(/[，。；,;\n]/)[0].slice(0, 18) || raw.slice(0, 12);
});

const originalIdea = computed(() => {
  const {rawInput, intake} = activeSession.value;
  return intake?.answer ? [rawInput, '', intake.question, intake.answer].join('\n') : rawInput;
});

const displayedTree = computed(() => previewTree.value.length ? previewTree.value : activeSession.value.tree);
const mapMode = computed(() => (activeSession.value.layout ?? (activeSession.value.scenario==='idea' ? 'map':'tree'))==='map');
const viewWidth=ref(0), viewHeight=ref(0);
function canvasSpace(width: number, height: number) {
  const top = activeSession.value.project ? 120 : width < 640 ? 106 : 80;
  const bottom = width <= 960 && !props.previewOpen ? 130 : 82;
  return {width: width - 56, height: Math.max(160, height - top - bottom), top};
}
const layout = computed(() => mapMode.value
  ? computeMindMapLayout(rootTitle.value, displayedTree.value, canvasSpace(viewWidth.value, viewHeight.value))
  : computeHorizontalTreeLayout(rootTitle.value, displayedTree.value));
const {placed, changes, chosen, pending, busy, scope, cancel, propose, apply, impact, reviewed, reviewImpact} = useMapEdits(()=>emit('need-api-key'));
const {enabled:impactEnabled, state:impactState, detail:impactDetail, suggestions:impacts}=impact;
const autoImpact=ref(true);
const issues = computed(()=>validateTree(activeSession.value.tree,activeSession.value.relations));
const warnings = computed(()=>new Set(issues.value.flatMap(i=>[i.from.id,i.to.id])));
const questions = computed(()=>[...nodeById.value.values()].filter(n=>n.clarification?.status==='pending' && !protectedPath(activeSession.value.tree,n.id)));
const thoughts = computed(()=>[...nodeById.value.values()].filter(n=>n.pendingIdea==='suggestion' && !protectedPath(activeSession.value.tree,n.id)));
function nextThought(){
  const list=thoughts.value;
  if(list.length)goTo(list[(list.findIndex(n=>n.id===cardId.value)+1)%list.length].id);
}
const cardId = ref<string|null>(null);
const nodeCard = ref<InstanceType<typeof MapCard>>();
const intentField = ref<HTMLInputElement>();
const card = computed(()=>cardId.value ? nodeById.value.get(cardId.value) : undefined);
const target = computed(() => card.value && !protectedPath(activeSession.value.tree,card.value.id) ? card.value : null);
watch(() => props.previewOpen, open => { if (open) cardId.value=null; });
const refineInput = computed({
  get: () => instructions.value[cardId.value ?? ''] ?? '',
  set: (text: string) => { instructions.value[cardId.value ?? ''] = text; },
});
function closeCard() {
  const wasQuestion=card.value?.clarification && layout.value.nodes.length<=4;
  cardId.value=null;
  selectNode(null);
  if (wasQuestion) nextTick(fitToView);
}
const position = computed(()=>layout.value.nodes.find(n=>n.id===cardId.value));
const related = computed(()=>new Set(activeSession.value.relations.filter(r=>[r.fromId,r.toId].includes(selectedNodeId.value??'')).flatMap(r=>[r.fromId,r.toId])));
const impactTargets = computed(()=>new Set(impacts.value.map(({change,sourceId}) =>
  change.kind==='link' && change.id===sourceId ? change.to : change.id)));
const affected = computed(()=>changes.value.length ? new Set(changes.value.flatMap(c=>c.kind==='link'?[c.id,c.to]:[c.id])) : impactTargets.value);
const cardStyle = computed(()=>{
  const n=position.value;
  if (!n) return {};
  const w=viewWidth.value,h=viewHeight.value;
  const x=panX.value+n.x*scale.value,y=panY.value+n.y*scale.value;
  const right=x+n.width*scale.value+16;
  const prefersLeft=card.value?.clarification?.status==='pending' && x>=362 && x+n.width*scale.value/2<w/2;
  const left=!prefersLeft && right+350<=w ? right : x-352;
  const top=Math.max(72,Math.min(y-75,h-(w<=960?40:0)-(card.value?.clarification?.status==='pending'?534:390)));
  return {left:Math.max(10,Math.min(w-346,left))+'px',top:top+'px',maxHeight:Math.max(140,h-(w<=960?128:94)-top)+'px'};
});
function toggleLayout(){
  activeSession.value.layout=mapMode.value?'tree':'map';
  cardId.value=null; nextTick(fitToView);
}
function goTo(id:string){
  if (!props.focusMap()) return;
  const n=layout.value.nodes.find(n=>n.id===id);
  const vp=viewportRef.value;
  if (n && vp && panX.value+n.x*scale.value>12 && panX.value+(n.x+n.width)*scale.value<vp.clientWidth-12 &&
    panY.value+n.y*scale.value>100 && panY.value+(n.y+n.height)*scale.value<vp.clientHeight-85) {
    selectNode(id);
  } else showMatch(id);
  cardId.value=id;
}
function inspect(id:string){cardId.value=null;selectNode(id);emit('inspect-node',id);}
function splitNode(id:string){
  if (activeSession.value.scenario==='project') return expandNodeWithAi(id);
  return propose(en.value?'Suggest distinct child nodes.':'细分为不重复的子节点，只返回新增建议。',id);
}
function acceptChanges(){

  const isImpact=reviewed.value.length>0;
  const question=changes.value.find((c,i)=>c.kind==='question' && chosen.value.includes(i));
  if(apply()){
    if(!isImpact) delete instructions.value[scope.value ?? ''];
    closeCard();nextTick(()=>question ? goTo(question.id) : fitToView());
  }
}
watch(changes,async list=>{
  if (list.length) { await nextTick(); reviewPanel.value?.focus(); }
});
const reviewPanel=ref<HTMLElement>();
watch(placed,async id=>{
  if (!id) return;
  await nextTick();fitToView();
  if (nodeById.value.has(id)) goTo(id);
});
function inspire(){
  return propose(en.value?'Find one helpful new angle.':'从实际使用场景找一个我可能忽略的关键问题或新想法。',target.value?.id ?? null,false,false,true);
}
function relationTitle(type:string){return en.value?type:getRelationLabel(type);}
function nextQuestion(){
  const list=questions.value;
  if(list.length)goTo(list[(list.findIndex(n=>n.id===cardId.value)+1)%list.length].id);
}

const relationArcs = computed(() =>
  computeRelationArcs(layout.value.nodes, activeSession.value.relations ?? [])
);

const visibleRelationArcs = computed(() => {
  if (relationViewMode.value === 'hidden') return [];
  if (relationViewMode.value === 'selected') {
    if (!selectedNodeId.value) return [];
    return relationArcs.value.filter(
      (r) => r.fromId === selectedNodeId.value || r.toId === selectedNodeId.value
    );
  }
  return relationArcs.value;
});

const linkingFromLabel = computed(() => {
  if (!linkingFromId.value) return '';
  return layout.value.nodes.find((n) => n.id === linkingFromId.value)?.label ?? '';
});

const searchMatches = computed(() => {
  const q = searchQuery.value.trim().toLowerCase();
  if (!q) return [];
  return allNodes(displayedTree.value).filter(n =>
    n.label.toLowerCase().includes(q) || n.idea?.toLowerCase().includes(q) || n.prompt?.toLowerCase().includes(q) || n.files?.some(p => p.toLowerCase().includes(q))
  );
});

function showMatch(id: string) {
  for (const n of nodePath(displayedTree.value,id).slice(0,-1)) n.expanded = true;
  const item = layout.value.nodes.find(n=>n.id === id);
  if (item) focusOnNode(item);
}

const searchMatchIds = computed(() => new Set(searchMatches.value.map((n) => n.id)));

function focusOnNode(node: PositionedNode) {
  const vp = viewportRef.value;
  if (!vp) return;
  const vw = vp.clientWidth;
  const vh = vp.clientHeight;
  const targetScale = Math.max(scale.value, 0.85);
  scale.value = Number(targetScale.toFixed(2));
  panX.value = Math.round(vw / 2 - (node.x + node.width / 2) * scale.value);
  panY.value = Math.round(vh / 2 - (node.y + node.height / 2) * scale.value);
  selectNode(node.id);
}

async function openNodeSearch() {
  searchOpen.value = true;
  await nextTick();
  searchInputRef.value?.focus();
  searchInputRef.value?.select();
}

function closeNodeSearch() {
  searchOpen.value = false;
  searchQuery.value = '';
  searchIndex.value = 0;
}

function jumpNextSearchMatch() {
  if (searchMatches.value.length === 0) return;
  const idx = searchIndex.value % searchMatches.value.length;
  showMatch(searchMatches.value[idx].id);
  searchIndex.value = (idx + 1) % searchMatches.value.length;
}

watch(searchQuery, () => {
  searchIndex.value = 0;
  if (searchMatches.value.length > 0) {
    showMatch(searchMatches.value[0].id);
  }
});

// Drag-to-reparent handlers
function onNodeDragStart(e: DragEvent, node: PositionedNode) {
  if (node.isRoot) return;
  dragLink = e.shiftKey;
  cardId.value = null;
  draggingNodeId.value = node.id;
  e.dataTransfer?.setData('text/plain', node.id);
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
}

function onNodeDragOver(e: DragEvent, target: PositionedNode) {
  if (!draggingNodeId.value || draggingNodeId.value === target.id) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
  dropTargetId.value = target.id;
}

function onNodeDragLeave(target: PositionedNode) {
  if (dropTargetId.value === target.id) {
    dropTargetId.value = null;
  }
}

function onNodeDrop(e: DragEvent, target: PositionedNode) {
  e.preventDefault();
  const sourceId = draggingNodeId.value;
  draggingNodeId.value = null;
  dropTargetId.value = null;
  if (!sourceId || sourceId === target.id) return;
  if (dragLink || e.shiftKey) {
    if (!target.isRoot && !protectedPath(activeSession.value.tree,target.id)) {
      startLinking(sourceId);
      if (linkingFromId.value===sourceId) linkingToId.value=target.id;
    }
    return;
  }
  reparentNode(sourceId, target.isRoot ? null : target.id);
}

function onNodeDragEnd() {
  draggingNodeId.value = null;
  dropTargetId.value = null;
}

function cycleRelationView() {
  if (relationViewMode.value === 'all') relationViewMode.value = 'selected';
  else if (relationViewMode.value === 'selected') relationViewMode.value = 'hidden';
  else relationViewMode.value = 'all';
}

function startLinking(nodeId: string) {
  cardId.value = null;
  if (protectedPath(activeSession.value.tree,nodeId)) return;
  selectNode(nodeId);
  linkingToId.value = null;
  linkingFromId.value = nodeId;
  fitToView();
  linkingLabel.value = '';
  if (relationViewMode.value === 'hidden') relationViewMode.value = 'all';
}

function confirmLink() {
  if (linkingFromId.value && linkingToId.value) {
    addRelation(linkingFromId.value, linkingToId.value, linkingType.value, linkingLabel.value);
    cancelLinking();
  }
}

function cancelLinking() {
  linkingToId.value = null;
  linkingFromId.value = null;
  linkingLabel.value = '';
}

function fitToView() {
  const vp = viewportRef.value;
  if (!vp || layout.value.nodes.length === 0) return;

  const vw = vp.clientWidth;
  const vh = vp.clientHeight;
  // Bounds of the rendered branches, not the padded layout boxes of both mirrored halves.
  const nodes = layout.value.nodes;
  const arcs = visibleRelationArcs.value;
  const left = Math.min(...nodes.map(n => n.x), ...arcs.map(a => a.labelX - 72));
  const right = Math.max(...nodes.map(n => n.x + n.width), ...arcs.map(a => a.labelX + 72));
  const top = Math.min(...nodes.map(n => n.y), ...arcs.map(a => a.labelY - 18));
  const bottom = Math.max(...nodes.map(n => n.y + n.height), ...arcs.map(a => a.labelY + 18));
  const {top:topSafe, height:usableH, width:usableW} = canvasSpace(vw, vh);
  const minScale = activeSession.value.project ? 0.65 : vw < 600 ? 0.28 : 0.42;
  // Leave space for the first question on a compact map. It should not push
  // the original idea offscreen or sit on top of the selected node.
  const question = position.value;
  const reserve = vw>=850 && nodes.length<=4 && question && card.value?.clarification?.status==='pending' ? 364 : 0;
  const offset = question && question.x+question.width/2 < (left+right)/2 ? reserve : 0;
  const fit = Math.min(1, (usableW - reserve) / (right-left), usableH / (bottom-top));
  scale.value = Math.max(minScale, Math.floor(fit * 100) / 100);
  panX.value = Math.round(offset+(vw - reserve - (left+right) * scale.value) / 2);
  panY.value = Math.round(topSafe + (usableH - (top+bottom) * scale.value) / 2);
}

let resizeObserver: ResizeObserver | null = null;

function handleCanvasKeydown(e: KeyboardEvent) {
  if (document.querySelector('dialog[open]')) return;
  if (e.key === 'Escape') {
    if (changes.value.length) { cancel();return; }
    if (linkingFromId.value) {
      cancelLinking();
      return;
    }
    if (toolsOpen.value || rootOpen.value) { toolsOpen.value=rootOpen.value=false;return; }
    if (cardId.value) { closeCard();return; }
    if (searchOpen.value) {
      closeNodeSearch();
      return;
    }
  }
  const tag = (document.activeElement?.tagName || '').toLowerCase();
  const isTyping = tag === 'input' || tag === 'textarea' || tag === 'select';

  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f' && activeSession.value.tree.length > 0) {
    e.preventDefault();
    openNodeSearch();
    return;
  }

  if (!isTyping && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
    return;
  }
  if (!isTyping && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    redo();
    return;
  }

  if (!selectedNodeId.value || editingNodeId.value || addingParentId.value !== undefined) return;
  if (isTyping || tag === 'button') return;

  if (e.key === 'Tab') {
    e.preventDefault();
    openAddDialog(selectedNodeId.value);
  } else if (e.key === 'Enter') {
    e.preventDefault();
    openAddDialog(nodePath(activeSession.value.tree,selectedNodeId.value).at(-2)?.id ?? null);
  } else if (e.key === '/') {
    e.preventDefault();goTo(selectedNodeId.value);
    void nextTick(()=>viewportRef.value?.querySelector<HTMLInputElement>('[data-testid=map-local]')?.focus());
  } else if (e.key === ' ') {
    e.preventDefault();
    toggleNodeCheck(selectedNodeId.value);
  } else if (e.key === 'Delete') {
    e.preventDefault();
    deleteNode(selectedNodeId.value);
  }
}

watch(
  () => [displayedTree.value.length, layout.value.nodes.length] as const,
  async ([len, nodeCount], [prevLen, prevCount]) => {
    if (len > 0 && (prevLen === 0 || (isDecomposing.value && nodeCount > prevCount))) {
      await nextTick();
      fitToView();
    }
  }
);

// Final AI maps may replace a small clarification pair after the stream has
// ended. Fit the replacement, including any new title and deeper branches.
watch(() => activeSession.value.tree, () => {
  if (cardId.value && !nodeById.value.has(cardId.value)) closeCard();
  nextTick(fitToView);
});

watch(() => activeSession.value.id, () => { closeNodeSearch(); cancelLinking();toolsOpen.value=rootOpen.value=false;addingParentId.value=undefined;editingNodeId.value=null;cardId.value=null;instructions.value=Object.create(null);nextTick(fitToView); });

onMounted(async () => {
  window.addEventListener('keydown', handleCanvasKeydown);
  if (viewportRef.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver((entries) => {
      const {width,height}=entries[0].contentRect;
      viewWidth.value=width;
      viewHeight.value=height;
      if (width > 0 && height > 0 && displayedTree.value.length) fitToView();
    });
    resizeObserver.observe(viewportRef.value);
  }
  if (activeSession.value.tree.length > 0) {
    await nextTick();
    fitToView();
  }
});

onUnmounted(() => {
  window.removeEventListener('keydown', handleCanvasKeydown);
  resizeObserver?.disconnect();
});

function handlePointerDown(e: PointerEvent) {
  if ((e.target as HTMLElement).closest('[data-node-interactive="true"]')) return;
  toolsOpen.value=rootOpen.value=false;
  closeCard();
  isPanning.value = true;
  panStartX = e.clientX - panX.value;
  panStartY = e.clientY - panY.value;
}

function handlePointerMove(e: PointerEvent) {
  if (!isPanning.value) return;
  panX.value = e.clientX - panStartX;
  panY.value = e.clientY - panStartY;
}

function handlePointerUp() {
  isPanning.value = false;
}

function handleWheel(e: WheelEvent) {
  if (activeSession.value.tree.length === 0) return;
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) {
    const delta = e.deltaY > 0 ? -0.08 : 0.08;
    adjustZoom(delta);
  } else {
    panX.value -= e.deltaX;
    panY.value -= e.deltaY;
  }
}

function adjustZoom(delta: number) {
  const next = Math.min(1.45, Math.max(0.28, Number((scale.value + delta).toFixed(2))));
  const ratio = next / scale.value;
  panX.value = (panX.value - viewWidth.value / 2) * ratio + viewWidth.value / 2;
  panY.value = (panY.value - viewHeight.value / 2) * ratio + viewHeight.value / 2;
  scale.value = next;
}

async function triggerDecompose() {
  if (!hasValidModelConfig()) {
    emit('need-api-key');
    return;
  }
  if (refs.value.busy) return;
  if (!rewriting.value && refs.value.online && !refs.value.query.trim()) {
    errorMessage.value = en.value?'Enter search terms':'请填写联网检索词';return;
  }
  closeCard();
  rootOpen.value=false;
  const draft=activeSession.value;
  const initial=!draft.tree.length && draft.scenario==='idea' && !refs.value.files.length && !refs.value.extra.trim() && !refs.value.online;
  await decomposeIdea(autoImpact.value);
  if(initial && activeSession.value===draft && !draft.mapNotice && questions.value.length===1) {
    await nextTick();
    if (!cardId.value && !props.previewOpen) {
      nextQuestion();
      if (layout.value.nodes.length<=4) fitToView();
    }
  }
}

function handleHeroKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.isComposing && (e.ctrlKey || e.metaKey)) {
    e.preventDefault();
    if (!hasValidModelConfig() && !activeSession.value.tree.length) startManually();
    else triggerDecompose();
  }
}

function toggleBranch(id:string) {
  toggleNodeExpand(id);
  if (activeSession.value.project || mapMode.value) nextTick(fitToView);
}

function locatesPrompt(node: PositionedNode) {
  return props.previewOpen && props.canLocate && activeSession.value.scenario === 'idea' &&
    node.checked && !nodeById.value.get(node.id)?.pendingIdea;
}

function handleCardClick(node: PositionedNode) {
  if (linkingFromId.value) {
    if (linkingFromId.value !== node.id) {
      linkingToId.value = node.id;
      confirmLink();
      return;
    }
    cancelLinking();
    return;
  }
  if (locatesPrompt(node)) {
    selectNode(node.id);
    return;
  }
  if (activeSession.value.scenario !== 'project' && !props.focusMap()) return;
  if (activeSession.value.project && node.hasChildren && !node.expanded) toggleBranch(node.id);
  selectNode(node.id);
  if (activeSession.value.scenario==='project') inspect(node.id);
  else if (cardId.value===node.id) closeCard();
  else {
    cardId.value=node.id;
  }
}

async function startEditNode(node: PositionedNode) {
  if (node.isRoot) return;
  cardId.value=null;
  editingNodeId.value = node.id;
  editText.value = node.label;
  await nextTick();
  viewportRef.value?.querySelector<HTMLInputElement>('[data-testid=rename]')?.select();
}

function commitEditNode() {
  if (!editingNodeId.value) return;
  const trimmed = editText.value.trim();
  if (trimmed) {
    updateNodeLabel(editingNodeId.value, trimmed);
  }
  editingNodeId.value = null;
}

async function openAddDialog(parentId: string | null) {
  cardId.value=null;
  addingParentId.value = parentId;
  newNodeText.value = '';
  await nextTick();
  addInputRef.value?.focus();
}

function commitAddNode() {
  if (addingParentId.value === undefined) return;
  const trimmed = newNodeText.value.trim();
  if (trimmed) {
    addNode(addingParentId.value, trimmed);
    nextTick(fitToView);
  }
  addingParentId.value = undefined;
  newNodeText.value = '';
}

async function submitRefine() {
  if ((card.value && !target.value) || card.value?.clarification?.status==='skipped') return;
  const id = target.value?.id ?? null;
  const instruction = refineInput.value;
  if (card.value?.pendingIdea==='suggestion' && !busy.value && instruction.trim()) {
    pushUndoSnapshot();
    if (decideSuggestion(activeSession.value,card.value.id,true,instruction)) {
      activeSession.value.treeDirty=true;
      activeSession.value.updatedAt=Date.now();
      committedNodes(undefined,card.value.id);
      delete instructions.value[card.value.id];closeCard();
    }
    return;
  }
  if(!instruction.trim() || busy.value || changes.value.length)return;
  if (id && card.value?.clarification?.status==='pending') {
    if (nodeCard.value?.submitAnswer()) closeCard();
    return;
  }
  if (!id && activeSession.value.scenario==='idea' && !hasValidModelConfig()) {
    addNode(null,instruction.trim());delete instructions.value[''];nextTick(fitToView);return;
  }
  const applied = await propose(instruction, id, false, true);
  if (applied && !id) nextTick(fitToView);
  if (applied && instructions.value[id ?? ''] === instruction) delete instructions.value[id ?? ''];
}
</script>

<template>
  <div
    ref="viewportRef" style="container-type:inline-size"
    class="relative h-full w-full overflow-clip select-none pm-dot-grid"
    :class="isPanning ? 'cursor-grabbing' : activeSession.tree.length ? 'cursor-grab' : ''"
    @pointerdown="handlePointerDown"
    @pointermove="handlePointerMove"
    @pointerup="handlePointerUp"
    @pointerleave="handlePointerUp"
    @wheel="handleWheel"
  >
    <!-- Start with an idea. Other entry points stay available without a mode picker. -->
    <div v-if="!activeSession.tree.length && !isDecomposing" class="h-full flex flex-col items-center p-5 overflow-y-auto">
      <div data-node-interactive="true" class="w-full max-w-[640px] my-auto py-5">
        <div class="text-center mb-7">
          <svg aria-hidden="true" class="mx-auto mb-5" width="108" height="50" viewBox="0 0 108 50" fill="none" stroke-width="1.8">
            <path d="M52 25H37C21 25 32 9 15 9H9M36 25C21 25 32 41 15 41H9" stroke="#10b981"/>
            <path d="M55 25H71C86 25 76 9 94 9H99" stroke="#38a1c8"/>
            <path d="M71 25C86 25 76 41 94 41H99" stroke="#9672dd"/>
            <g fill="var(--bg-surface)"><circle cx="9" cy="9" r="4" stroke="#10b981"/><circle cx="9" cy="41" r="4" stroke="#10b981"/><circle cx="99" cy="9" r="4" stroke="#38a1c8"/><circle cx="99" cy="41" r="4" stroke="#9672dd"/></g>
            <rect x="39" y="14" width="30" height="22" rx="8" fill="var(--text-primary)"/>
            <path d="M49 25h10" stroke="var(--bg-surface)" stroke-linecap="round"/>
          </svg>
          <h1 class="text-2xl font-semibold tracking-tight">{{ rewriting ? (en?'Which prompt would you like to improve?':'想改进哪段提示词？') : (en?'What do you have in mind?':'你在想什么？') }}</h1>
          <p class="mt-2 text-[13px] text-[var(--text-secondary)]">{{ rewriting ? (en?'Keep the original for comparison.':'保留原文，随时对照修改。') : (en?'Sketch an idea. Shape it on a mind map. Copy your prompt.':'随便说几句，在导图上慢慢想清楚。') }}</p>
        </div>
        <div class="idea-composer">
          <textarea data-testid="input" v-model="activeSession.rawInput" :aria-label="en?'Your idea or prompt':'你的想法或提示词'" :placeholder="rewriting ? (en?'Paste your prompt here…':'粘贴原始提示词…') : (en?'For example, a music player that highlights lyrics like karaoke…':'比如，我想做一个番茄钟，像个小挂件放在桌面上…')" class="p-2 w-full bg-transparent text-[15px] resize-y outline-none leading-7" :rows="rewriting?6:3" @keydown="handleHeroKeydown"/>
          <div v-if="!rewriting && refs.online" class="flex items-center gap-2 text-xs px-2 py-2 text-[var(--text-secondary)]">
            <span class="shrink-0">{{en?'Search terms':'检索词'}}</span><input data-testid="search-terms" v-model="refs.query" class="flex-1 min-w-0 bg-[var(--bg-subtle)] rounded-md p-1.5" maxlength="300"/>
            <span>{{en?'1 paid search':'额外计费 1 次搜索'}}</span>
          </div>
          <div class="flex flex-wrap items-center gap-2 text-xs">
            <ReferencePanel v-if="!rewriting" @generate="triggerDecompose"/>
            <button class="inline-flex items-center gap-1 p-1.5 text-[var(--text-secondary)] hover:text-emerald-700 dark:hover:text-emerald-400" :title="en?'Personal context':'我的背景'" :aria-label="en?'Personal context':'我的背景'" data-testid="context-open" @click="managing=true">
              <ContactRound class="size-4" :class="{'text-emerald-600':memory.some(item=>item.enabled)}"/><span class="hidden sm:inline">{{en?'Context':'背景'}}</span>
            </button>
            <button v-if="voiceSupported" @click="toggleListening" :title="t('canvas.voice')" class="p-2"><MicOff v-if="isListening" class="size-4 text-rose-600"/><Mic v-else class="size-4"/></button>
            <button class="text-[var(--text-secondary)] hover:text-emerald-600 max-w-[36%] truncate" @click="emit('need-api-key')">{{ hasValidModelConfig() ? settings.model.model : (en?'Connect a model':'连接 AI 模型') }}</button>
            <button data-testid="manual" class="ml-auto p-2 disabled:opacity-50" :class="{'primary-action':!hasValidModelConfig()}" :disabled="!activeSession.rawInput.trim()" @click="startManually">{{ rewriting ? (en?'Split locally':'本地分段') : (en?'Start manually':'手动创建') }}</button>
            <button v-if="rewriting" data-testid="quick" class="p-2 text-emerald-700 dark:text-emerald-400 disabled:opacity-50" :disabled="!activeSession.rawInput.trim()" @click="optimizeOriginal">{{en?'Polish prompt':'直接润色全文'}}</button>
            <button v-if="hasValidModelConfig()" data-testid="decompose" :disabled="!activeSession.rawInput.trim()||refs.busy" class="primary-action" @click="triggerDecompose">
              {{ rewriting ? (en?'Analyze prompt':'拆解提示词') : (en?'Create map':'生成导图') }}<ArrowRight class="size-4"/>
            </button>
          </div>
        </div>
        <label v-if="!rewriting && hasValidModelConfig()" class="mt-3 flex justify-center gap-2 items-center text-xs text-[var(--text-secondary)] cursor-pointer"><input type="checkbox" v-model="autoImpact" class="accent-emerald-700" data-testid="impact-default"/>{{en?'Organize the map after the first clarification. Polish edits and check related ideas. One extra API call each time.':'首次确认需求后自动整理全图，编辑时润色并检查关联（每次额外 1 次请求）'}}</label>
        <p v-if="errorMessage" role="alert" class="mt-3 text-center text-xs text-rose-600">{{ errorMessage }}</p>
        <div class="entry-links">
          <button v-if="!rewriting" data-testid="example" @click="tryExample"><Music2/>{{en?'Explore an example':'体验播放器示例'}}</button>
          <button :data-testid="rewriting?'idea':'rewrite'" @click="activeSession.scenario=rewriting?'idea':'rewrite'"><FileText/>{{ rewriting ? (en?'Back to idea':'返回想法') : (en?'Existing prompt':'优化已有提示词') }}</button>
          <button data-testid="project" @click="emit('open-workspace')"><FolderOpen/>{{ en?'Existing project':'从已有项目生成' }}</button>
        </div>
        <div v-if="savedTemplates.length" class="entry-links">
          <button v-for="tpl in savedTemplates.slice(0,3)" :key="tpl.id" @click="applyTemplate(tpl.id)">{{ t('canvas.templatePrefix', { name: tpl.name }) }}</button>
        </div>
      </div>
    </div>

    <!-- LOADING OVERLAY while generating first tree -->
    <div
      v-else-if="displayedTree.length === 0 && isDecomposing"
      class="h-full w-full flex flex-col items-center justify-center px-6 gap-3"
    >
      <div class="flex items-center gap-2 text-sm font-medium text-[var(--text-primary)]">
        <Loader2 class="w-4 h-4 animate-spin text-emerald-600" />
        <span>{{ t('canvas.decomposing') }}</span>
      </div>
      <p
        v-if="liveThinking"
        class="max-w-md text-center text-xs text-[var(--text-secondary)] leading-relaxed"
      >
        {{ liveThinking }}
      </p>
      <button
        type="button"
        class="mt-1 h-7 px-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-xs text-[var(--text-secondary)]"
        @click="stopActiveRequest"
      >
        {{ t('canvas.cancel') }}
      </button>
    </div>

    <!-- INTERACTIVE VISUAL TREE DIAGRAM CANVAS -->
    <template v-else>
      <ProjectBar v-if="activeSession.project" @focus="id => { showMatch(id); emit('inspect-node',id); }" @open="emit('open-workspace')" />
      <div v-else-if="activeSession.scenario!=='project' && (rootOpen || isDecomposing)"
        data-node-interactive="true"
        class="absolute top-14 left-1/2 -translate-x-1/2 z-30 flex items-start gap-1.5 p-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-[0_2px_12px_rgba(0,0,0,0.04)] max-w-[640px] w-[calc(100%-24px)]"
      >
        <textarea :rows="isDecomposing ? 1 : activeSession.intake?.answer ? 6 : 3" @wheel.stop
          :value="originalIdea" readonly data-testid="original-idea" :aria-label="en?'Original idea and clarification':'最初的想法与澄清回答'"
          class="flex-1 px-2 py-1 bg-transparent text-[13px] leading-5 text-[var(--text-primary)] min-w-0 max-h-[40vh] resize-y"
          @keydown="handleHeroKeydown"
        />
        <button
          v-if="isDecomposing"
          type="button"
          class="h-7 px-2.5 rounded-lg bg-[var(--bg-subtle)] text-xs text-[var(--text-primary)] flex items-center gap-1 shrink-0"
          @click="stopActiveRequest"
        >
          <Square class="w-3 h-3 fill-current" />
          <span>{{ t('canvas.stop') }}</span>
        </button>
        <button
          v-else
          type="button" data-testid="remap"
          class="h-7 px-2.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--border-hairline)] text-xs text-[var(--text-primary)] flex items-center gap-1 shrink-0 transition-colors"
          @click="triggerDecompose"
        >
          <Sparkles class="w-3 h-3 text-emerald-600" />
          <span>{{ t('canvas.redecompose') }}</span>
        </button>
      </div>

      <!-- Canvas Node Search overlay (Ctrl+F) -->
      <div
        v-if="searchOpen"
        data-node-interactive="true"
        class="absolute top-3 right-4 z-30 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-md w-64"
      >
        <Search class="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
        <input
          ref="searchInputRef"
          v-model="searchQuery"
          type="text"
          :placeholder="t('canvas.searchPlaceholder')"
          class="flex-1 bg-transparent text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none min-w-0"
          @keydown.enter.prevent="jumpNextSearchMatch"
          @keydown.esc.prevent="closeNodeSearch"
        />
        <span
          v-if="searchQuery.trim()"
          class="text-[10.5px] font-mono text-[var(--text-muted)] tabular-nums shrink-0"
        >
          {{ searchMatches.length }}
        </span>
        <button
          type="button"
          class="text-[var(--text-muted)] hover:text-[var(--text-primary)] shrink-0"
          @click="closeNodeSearch"
        >
          <X class="w-3.5 h-3.5" />
        </button>
      </div>

      <!-- Linking mode floating bar -->
      <div
        v-if="linkingFromId"
        data-node-interactive="true"
        class="absolute top-16 left-1/2 -translate-x-1/2 z-30 px-3 py-2 rounded-xl border border-[var(--text-primary)] bg-[var(--bg-surface)] shadow-lg flex items-center gap-2 flex-wrap max-w-[92%]"
      >
        <span class="text-xs font-medium text-[var(--text-primary)] whitespace-nowrap">
          <template v-if="linkingToId">{{linkingFromLabel}} → {{nodeById.get(linkingToId)?.label}}</template>
          <template v-else>{{ t('canvas.linkingPrefix', { name: linkingFromLabel }) }}</template>
        </span>

        <div class="flex items-center gap-1">
          <button
            v-for="rt in RELATION_TYPES"
            :key="rt"
            type="button"
            class="px-2 py-0.5 rounded-md text-[11px] border transition-colors"
            :class="
              linkingType === rt
                ? getRelationStyle(rt).badgeClass + ' font-medium'
                : 'border-[var(--border-hairline)] text-[var(--text-muted)] hover:text-[var(--text-primary)]'
            "
            :data-testid="'link-'+rt" @click="linkingType = rt"
          >
            {{ relationTitle(rt) }}
          </button>
        </div>

        <input
          v-model="linkingLabel" @keydown.enter.prevent="confirmLink"
          type="text"
          :placeholder="t('canvas.linkingLabelPlaceholder')"
          class="h-6 w-28 px-2 rounded border border-[var(--border-hairline)] bg-[var(--bg-canvas)] text-[11px] text-[var(--text-primary)] focus:outline-none"
        />

        <button v-if="linkingToId" class="text-xs px-2 py-1 rounded bg-emerald-700 text-white" data-testid="map-link-confirm" @click="confirmLink">{{en?'Link':'确认连线'}}</button>
        <button
          type="button"
          class="h-6 px-2 rounded text-[11px] text-[var(--text-muted)] hover:text-[var(--text-primary)]"
          @click="cancelLinking"
        >
          {{ t('canvas.cancel') }}
        </button>
      </div>

      <!-- Subtle live AI thinking pill (only shown briefly while thinking/expanding) -->
      <div
        v-if="liveThinking"
        data-node-interactive="true"
        class="absolute top-16 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 shadow-sm text-[11.5px] text-[var(--text-secondary)] flex items-center gap-2 max-w-lg truncate"
      >
        <Loader2 class="w-3 h-3 animate-spin text-emerald-600 shrink-0" />
        <span class="truncate">{{ liveThinking }}</span>
      </div>

      <!-- Error banner -->
      <div
        v-if="errorMessage"
        data-node-interactive="true"
        class="absolute top-16 left-1/2 -translate-x-1/2 z-20 px-3 py-1.5 rounded-lg border border-rose-200 bg-rose-50 text-xs text-rose-600"
      >
        {{ errorMessage }}
      </div>

      <!-- Pannable + Zoomable Tree Layer -->
      <div
        class="absolute top-0 left-0 origin-top-left will-change-transform"
        :class="isPanning ? '' : 'transition-transform duration-200 ease-out'"
        :style="{
          transform: `translate(${panX}px, ${panY}px) scale(${scale})`,
          width: `${layout.width}px`,
          height: `${layout.height}px`,
        }"
      >
        <!-- SVG Bezier Curves (Tree hierarchy + Cross-node complex relations) -->
        <svg
          class="absolute inset-0 pointer-events-none overflow-visible"
          :width="layout.width"
          :height="layout.height"
        >
          <defs>
            <marker
              v-for="rt in RELATION_TYPES"
              :id="`arrow-${rt}`"
              :key="rt"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" :fill="getRelationStyle(rt).stroke" />
            </marker>
            <marker
              id="arrow-custom"
              viewBox="0 0 10 10"
              refX="8"
              refY="5"
              markerWidth="6"
              markerHeight="6"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" :fill="DEFAULT_RELATION_STYLE.stroke" />
            </marker>
          </defs>

          <path
            v-for="edge in layout.edges"
            :key="edge.id"
            :d="edge.path"
            fill="none"
            :stroke="edge.active ? BRANCH_COLORS[edge.branchIndex % BRANCH_COLORS.length] : 'var(--tree-edge-muted)'"
            :stroke-width="edge.active ? 1.75 : 1.25"
            :stroke-dasharray="edge.active ? undefined : '4 4'"
            stroke-linecap="round"
          />

          <!-- Cross-node relation arcs -->
          <path
            v-for="rel in visibleRelationArcs" data-testid="map-edge"
            :key="rel.id"
            :d="rel.path"
            fill="none"
            :stroke="getRelationStyle(rel.type).stroke"
            :stroke-width="
              selectedNodeId && (rel.fromId === selectedNodeId || rel.toId === selectedNodeId)
                ? 2.1
                : 1.4
            "
            :stroke-opacity="
              !selectedNodeId || rel.fromId === selectedNodeId || rel.toId === selectedNodeId
                ? rel.active
                  ? 0.85
                  : 0.35
                : 0.22
            "
            :stroke-dasharray="getRelationStyle(rel.type).dashed ? '5 4' : undefined"
            :marker-end="`url(#arrow-${RELATION_STYLES[rel.type] ? rel.type : 'custom'})`"
            :marker-start="rel.type === 'sync' || rel.type === 'conflict' ? `url(#arrow-${RELATION_STYLES[rel.type] ? rel.type : 'custom'})` : undefined"
            stroke-linecap="round"
          />
        </svg>

        <!-- Cross-node relation midpoint pills -->
        <div :title="rel.label"
          v-for="rel in visibleRelationArcs"
          :key="`badge-${rel.id}`" @click.stop="goTo(rel.fromId)"
          data-node-interactive="true"
          class="group/rel cursor-pointer absolute -translate-x-1/2 -translate-y-1/2 z-10 px-1.5 py-0.5 rounded-full border text-[10px] leading-none flex items-center gap-1 whitespace-nowrap shadow-sm transition-opacity"
          :class="[
            getRelationStyle(rel.type).badgeClass,
            !selectedNodeId || rel.fromId === selectedNodeId || rel.toId === selectedNodeId
              ? rel.active
                ? 'opacity-95'
                : 'opacity-45'
              : 'opacity-25 hover:opacity-95',
          ]"
          :style="{ left: `${rel.labelX}px`, top: `${rel.labelY}px` }"
        >
          <span class="font-medium">{{ relationTitle(rel.type) }}</span>
          <span v-if="rel.label && (rel.fromId===selectedNodeId || rel.toId===selectedNodeId)" class="opacity-80 truncate max-w-20" :title="rel.label">· {{ rel.label }}</span>
          <button
            type="button"
            class="hidden group-hover/rel:inline-flex items-center justify-center ml-0.5 hover:opacity-70"
            title="删除这条关系"
            @click.stop="deleteRelation(rel.id)"
          >
            <X class="w-2.5 h-2.5" />
          </button>
        </div>

        <!-- Visual Tree Nodes -->
        <div
          v-for="node in layout.nodes"
          :key="node.id"
          data-node-interactive="true"
          class="group absolute flex items-center"
          :style="{
            left: `${node.x}px`,
            top: `${node.y}px`,
            width: `${node.width}px`,
            height: `${node.height}px`,
          }"
        >
          <!-- ROOT NODE -->
          <div
            v-if="node.isRoot"
            class="w-full h-full rounded-xl bg-[var(--text-primary)] text-[var(--bg-surface)] px-3.5 flex items-center justify-between gap-2 shadow-[0_4px_14px_rgba(0,0,0,0.12)] transition-all"
            :class="[draggingNodeId ? 'drop-surface' : '', dropTargetId === node.id ? 'ring-2 ring-emerald-400 scale-[1.03]' : '']"
            @dragenter="onNodeDragOver($event, node)"
            @dragover="onNodeDragOver($event, node)"
            @dragleave="onNodeDragLeave(node)"
            @drop="onNodeDrop($event, node)"
          >
            <button type="button" class="min-w-0 text-left" @click.stop="activeSession.scenario==='project' ? emit('generate-prompt') : rootOpen=!rootOpen" :title="en?'View original idea':'查看最初的想法'">
              <span class="line-clamp-2 text-[14px] leading-[19px] font-semibold [overflow-wrap:anywhere]" data-testid="map-title" :title="node.label">{{ node.label }}</span>
              <span class="block text-[11px] tabular-nums opacity-80 mt-0.5">
                {{ treeCounts.checked }}/{{ treeCounts.total }} {{ en?'selected':'已勾选' }}
              </span>
            </button>
            <button
              type="button"
              class="w-5 h-5 rounded-md bg-white/15 hover:bg-white/25 flex items-center justify-center shrink-0 transition-colors"
              :title="en?'Add idea':'添加想法'" data-testid="map-add-root"
              @click.stop="openAddDialog(null)"
            >
              <Plus class="w-3.5 h-3.5" />
            </button>
          </div>

          <!-- MODULE / FEATURE NODE CARD -->
          <div
            v-else
            :inert="previewTree.length > 0"
            draggable="true" :data-node-id="node.id" :title="locatesPrompt(node) ? (en?'Show in prompt · Double-click to rename':'点击定位提示词 · 双击修改名称') : (en?'Drag to move • Shift + drag to link':'拖动调整层级 · Shift + 拖动建立关系')"
            class="relative w-full h-full rounded-xl border px-3 py-1.5 flex items-center gap-2.5 cursor-pointer transition-all"
            :style="{'--branch-color':BRANCH_COLORS[node.branchIndex % BRANCH_COLORS.length]}"
            :class="[
              nodeById.get(node.id)?.pendingIdea ? 'draft-node '+nodeById.get(node.id)?.pendingIdea : node.checked
                ? 'bg-[var(--bg-surface)] border-[var(--border-strong)] hover:border-emerald-600 shadow-[0_2px_8px_rgba(0,0,0,0.05)]'
                : 'bg-[var(--bg-surface)]/75 border-[var(--border-hairline)] opacity-60 hover:opacity-95 hover:border-[var(--border-strong)]',
              node.hasChildren && node.checked && mapMode && !nodeById.get(node.id)?.pendingIdea ? 'branch-group' : '',
              affected.has(node.id) ? 'ring-4 ring-amber-300' : related.has(node.id) && selectedNodeId!==node.id ? 'ring-2 ring-sky-400/50' : '',
              selectedNodeId === node.id ? 'ring-2 ring-emerald-500/50 border-emerald-600' : '',
              expandingNodeId === node.id ? 'ring-2 ring-emerald-500/40' : '',
              searchMatchIds.has(node.id) ? 'ring-2 ring-amber-400' : '',
              dropTargetId === node.id ? 'ring-2 ring-emerald-500 border-emerald-500 bg-emerald-50/40 dark:bg-emerald-950/30 scale-[1.03]' : '',
              draggingNodeId === node.id ? 'opacity-40' : draggingNodeId ? 'drop-surface' : '',
            ]"
            @click.stop="handleCardClick(node)"
            @dblclick.stop="startEditNode(node)"
            @dragstart="onNodeDragStart($event, node)"
            @dragenter="onNodeDragOver($event, node)"
            @dragover="onNodeDragOver($event, node)"
            @dragleave="onNodeDragLeave(node)"
            @drop="onNodeDrop($event, node)"
            @dragend="onNodeDragEnd"
          >
            <button v-if="nodeById.get(node.id)?.pendingIdea" class="shrink-0" :aria-label="node.label"
              :data-testid="nodeById.get(node.id)?.pendingIdea==='question'?'question-node':'thought-node'" @click.stop="goTo(node.id)">
              <CircleHelp v-if="nodeById.get(node.id)?.pendingIdea==='question'" class="size-4"/><Lightbulb v-else class="size-4"/>
            </button>
            <button v-else
              type="button"
              class="p-1.5 -m-1.5 shrink-0 flex items-center justify-center rounded-lg hover:bg-[var(--bg-subtle)]/70 transition-colors"
              :title="node.checked ? '取消勾选此模块' : '勾选纳入总提示词'"
              @click.stop="toggleNodeCheck(node.id)"
            >
              <span
                class="w-4 h-4 rounded-md flex items-center justify-center border transition-colors"
                :class="
                  node.checked
                    ? 'bg-[var(--text-primary)] border-[var(--text-primary)] text-[var(--bg-surface)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-canvas)]'
                "
              >
                <Check v-if="node.checked" class="w-2.5 h-2.5 stroke-[2.8]" />
              </span>
            </button>

            <!-- Label & dedicated prompt preview -->
            <div class="min-w-0 flex-1">
              <input
                v-if="editingNodeId === node.id"
                data-testid="rename"
                v-model="editText"
                type="text"
                class="w-full h-6 px-1 rounded border border-[var(--text-primary)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] focus:outline-none"
                @click.stop
                @blur="commitEditNode"
                @keydown.enter.prevent="commitEditNode"
                @keydown.esc.prevent="editingNodeId = null"
              />
              <template v-else>
                <div class="flex items-center gap-1.5 min-w-0">
                  <LockKeyhole v-if="nodeById.get(node.id)?.decision === 'locked'" class="w-3 h-3 shrink-0 text-[var(--text-secondary)]" />
                  <span
                    v-else-if="node.depth === 1 && !nodeById.get(node.id)?.pendingIdea"
                    class="w-1.5 h-1.5 rounded-full shrink-0"
                    style="background:var(--branch-color)"
                  />
                  <span
                    :title="node.label"
                    class="min-w-0 text-[13px] leading-[19px] line-clamp-2 [overflow-wrap:anywhere]"
                    :style="{'-webkit-line-clamp': node.labelLines}"
                    :class="node.depth === 1 ? 'font-semibold text-[var(--text-primary)]' : 'font-medium text-[var(--text-primary)]'"
                  >
                    {{ node.label }}
                  </span>
                  <span
                    v-if="nodeById.get(node.id)?.sourceState" class="text-[10px] shrink-0 font-medium text-emerald-600 dark:text-emerald-400"
                  >{{ sourceBadge(node.id) }}</span>
                  <span v-if="warnings.has(node.id)" class="shrink-0 text-rose-600 text-[11px]">{{en?'Check':'需核对'}}</span>
                  <span v-else-if="nodeById.get(node.id)?.clarification?.status==='pending'" class="shrink-0 text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-950 rounded-md px-1 text-[10px]">{{en?'Question':'待确认'}}</span>
                  <span v-else-if="nodeById.get(node.id)?.clarification?.status==='answered'" class="shrink-0 text-emerald-600 text-[10px]">{{en?'Answered':'已确认'}}</span>
                  <span v-else-if="nodeById.get(node.id)?.pendingIdea==='suggestion'" class="shrink-0 text-[11px]">{{en?'AI idea':'AI 建议'}}</span>
                  <span v-else-if="nodeById.get(node.id)?.clarification?.status==='skipped'" class="shrink-0 text-[11px]">{{en?'Later':'稍后'}}</span>
                  <span v-else-if="!node.checked" class="shrink-0 text-[10px]">{{en?'Optional':'可选'}}</span>
                </div>
                <div v-if="node.preview" class="text-[12px] leading-[17px] text-[var(--text-secondary)] mt-0.5 line-clamp-2 [overflow-wrap:anywhere]"
                  :title="node.preview" :style="{'-webkit-line-clamp': node.previewLines}">
                  {{ node.preview }}
                </div>
              </template>
            </div>

            <!-- Right-edge collapse/expand pill (when node has children) -->
            <button
              v-if="node.hasChildren"
              type="button"
              :class="node.left ? '-left-2.5':'-right-2.5'" class="absolute top-1/2 -translate-y-1/2 z-10 h-5 min-w-[20px] px-1 rounded-full border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[10px] font-mono text-[var(--text-secondary)] hover:border-[var(--text-primary)] hover:text-[var(--text-primary)] flex items-center justify-center shadow-sm"
              :title="node.expanded ? '收起子分支' : '展开子分支'"
              @click.stop="toggleBranch(node.id)"
            >
              {{ node.expanded ? '−' : node.childCount }}
            </button>

            <!-- Zero-gap hover bridge + always-visible toolbar on selected node -->
            <div
              v-if="!linkingFromId && cardId!==node.id && !nodeById.get(node.id)?.pendingIdea" class="absolute bottom-full right-0 pb-1.5 z-30 transition-opacity"
              :class="
                expandingNodeId === node.id || selectedNodeId === node.id
                  ? 'opacity-100 pointer-events-auto'
                  : 'opacity-0 pointer-events-none group-hover:opacity-100 group-hover:pointer-events-auto'
              "
              @click.stop
            >
              <div class="flex items-center gap-0.5 px-1 py-0.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-md">
                <button
                  type="button"
                  class="h-5 w-5 rounded flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)]"
                  title="手动添加子项 (Tab)"
                  @click="openAddDialog(node.id)"
                >
                  <Plus class="w-3 h-3" />
                </button>

                <button
                  type="button"
                  class="h-5 w-5 rounded flex items-center justify-center text-[var(--text-muted)] hover:text-rose-500 hover:bg-[var(--bg-subtle)]"
                  title="删除节点 (Delete)"
                  @click="deleteNode(node.id)"
                >
                  <Trash2 class="w-3 h-3" />
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div v-if="!linkingFromId && !isDecomposing" data-node-interactive="true" :class="activeSession.project?'top-16':'top-3'" class="absolute left-3 right-3 z-20 flex flex-wrap gap-2 text-xs pointer-events-none [&>button]:pointer-events-auto">
        <button data-testid="map-layout" class="map-chip" @click="toggleLayout">{{mapMode?(en?'Mind map':'思维导图'):(en?'Tree':'层级树')}} ⇄</button>
        <button class="map-chip inline-flex gap-1.5 items-center" data-testid="impact-toggle" :aria-pressed="impactEnabled" :title="en?'The first clarification organizes the map. Each edit or addition checks selected, unlocked fragments. One extra API call each time.':'首次确认需求后整理全图。修改或新增时发送勾选、未锁定的节点片段。每次额外调用 1 次 API。'" @click="impact.toggle"><span class="size-2 rounded-full" :class="impactEnabled?'bg-emerald-500':'bg-zinc-400'"/>{{activeSession.scenario==='idea'?(en?'Polish & check':'自动润色与关联'):(en?'Auto check':'自动检查关联')}} · {{impactEnabled?(en?'On':'开'):(en?'Off':'关')}}</button>
        <ReferencePanel v-if="activeSession.scenario==='idea'" on-map :disabled="busy" @generate="triggerDecompose"/>
        <button v-if="questions.length" data-testid="map-questions" class="map-chip text-amber-700 dark:text-amber-300" @click="nextQuestion">{{en?'Questions':'待确认'}} · {{questions.length}}</button>
        <ExploreIdeas v-if="activeSession.scenario==='idea'" :disabled="busy || isDecomposing || !!changes.length" @need-api="emit('need-api-key')" @applied="nextTick(fitToView)"/>
        <button v-if="thoughts.length" data-testid="map-thoughts" class="map-chip inline-flex items-center gap-1 text-sky-700 dark:text-sky-300" @click="nextThought"><Lightbulb class="size-3.5"/>{{en?'AI ideas':'AI 建议'}} · {{thoughts.length}}</button>
        <button v-if="issues.length" class="map-chip text-rose-600" @click="goTo(issues[0].from.id)">{{en?'Check links':'关系待核对'}} · {{issues.length}}</button>
      </div>
      <div v-if="impactState!=='idle' && !linkingFromId && !isDecomposing" :class="activeSession.project || viewWidth < 460?'top-28':'top-14'" class="absolute left-4 z-30 flex gap-2 items-center text-xs map-chip max-w-[90%]" data-node-interactive="true" data-testid="impact-status" aria-live="polite" :title="impactDetail">
        <template v-if="impactState==='checking'"><Loader2 class="size-4 animate-spin"/>{{en?'Reviewing…':'正在整理…'}}</template>
        <button v-else-if="impactState==='ready'" class="text-emerald-700 dark:text-emerald-300 font-semibold" data-testid="impact-review" :disabled="busy" @click="reviewImpact">{{en?'Review suggestions':'查看关联建议'}} · {{impacts.length}} → <span class="font-normal">{{impactTargets.size}} {{en?'nodes':'个节点'}}</span></button>
        <button v-else-if="impactState==='failed'" class="text-rose-600" data-testid="impact-retry" @click="impact.retry">{{en?'AI unavailable · Retry':'AI 处理失败，已保留原文 · 重试'}}</button>
        <span v-else>{{en?'No changes suggested':'暂无关联建议'}} · {{impactDetail}}</span>
        <button data-testid="impact-dismiss" :aria-label="en?'Dismiss':'关闭关联检查'" @click="impact.reset"><X class="size-4"/></button>
      </div>
      <MapCard v-if="card && position && !linkingFromId && !previewTree.length && !changes.length" :key="card.id" :node="card" :issues="issues" :busy="busy" :style="cardStyle"
        ref="nodeCard" v-model:answer-text="refineInput" @focus-answer="intentField?.focus()"
        @save-idea="text=>updateIdea(card!.id,text)" @check-impact="impact.inspect(card.id)" @close="closeCard" @inspect="inspect(card.id)" @connect="startLinking(card.id)" @go="goTo"
        @ask="text=>propose(text,card!.id)" @expand="splitNode(card.id)"
        @recommend="propose(en?'Recommend a single choice for the pending question.':'推荐一个选项，写入本段建议稿。',card.id,true)" />
      <div v-if="pending" data-node-interactive="true" class="absolute top-4 z-40 right-3 map-chip flex gap-2 items-center text-xs"><Loader2 class="animate-spin size-4"/>{{en?'Preparing suggestions':'正在整理建议'}}<button data-testid="map-stop" @click="cancel">{{en?'Stop':'停止'}}</button></div>
      <section v-if="changes.length" ref="reviewPanel" tabindex="-1" aria-label="Review" data-node-interactive="true" class="map-review" data-testid="map-review" @keydown.esc.stop="cancel" @wheel.stop>
        <div class="flex items-center gap-2"><h2 class="font-semibold text-base flex-1">{{reviewed.length?(en?'Related nodes':'关联建议'):scope?nodeById.get(scope)?.label:(en?'Whole map':'整张导图')}} · {{en?'Review changes':'确认修改'}}</h2><button @click="cancel"><X class="size-4"/></button></div>
        <p v-if="reviewed.length" class="my-2 text-xs text-[var(--text-secondary)]">{{en?'The original change is saved. Only checked suggestions will be applied.':'原节点已保存。只会应用勾选的关联建议，放弃不会撤销原修改。'}}</p>
        <p v-else class="my-2 text-xs text-[var(--text-secondary)]">{{en?'Only selected edits will be applied. Omitted branches stay on the map.':'仅应用勾选的建议。取消勾选分支会保留原节点和连线。'}}</p>
        <label v-for="(c,i) in changes" :key="i" class="flex gap-3 items-start py-3 cursor-pointer border-t border-[var(--border-hairline)]">
          <input v-model="chosen" type="checkbox" :value="i" class="accent-emerald-700 mt-1" data-testid="map-pick"/>
          <span class="flex-1 min-w-0">
            <b>{{en?c.kind:({answer:'建议回答',edit:'修改',add:'新增',omit:'取消勾选',question:'追问',link:'连线'})[c.kind]}} · {{nodeById.get(c.id)?.label || rootTitle}}</b>
            <span v-if="reviewed[i]" class="block my-1 text-amber-700 dark:text-amber-300" data-testid="impact-reason"><template v-if="c.kind==='edit'">{{en?'Based on ':'依据「'}}{{reviewed[i].evidence || nodeById.get(reviewed[i].sourceId)?.label}}{{en?' · ':'」 · '}}</template>{{reviewed[i].reason}}</span>
            <span v-if="c.kind==='edit'||c.kind==='answer'" class="block text-[var(--text-secondary)] line-through">{{nodeById.get(c.id)?.idea || nodeById.get(c.id)?.prompt}}</span>
            <span v-if="c.kind==='add'" class="block font-medium">{{c.label}}</span>
            <span v-if="c.kind==='edit'||c.kind==='add'||c.kind==='answer'" class="block whitespace-pre-wrap text-emerald-700 dark:text-emerald-300">{{c.idea || c.prompt}}</span>
            <details v-if="(c.kind==='edit'||c.kind==='add'||c.kind==='answer') && c.idea && c.idea!==c.prompt" class="mt-2 text-[var(--text-secondary)]" @click.stop>
              <summary>{{en?'See prompt':'查看提示词'}}</summary><span class="whitespace-pre-wrap">{{c.prompt}}</span>
            </details>
            <span v-if="c.kind==='link'"> {{relationTitle(c.type)}} {{c.type==='sync'||c.type==='conflict'?'↔':'→'}} {{nodeById.get(c.to)?.label}} · {{c.label}}</span>
            <span v-if="c.kind==='question'" class="block">{{c.clarification.question}} {{c.clarification.options.join(' / ')}}<small class="block text-[var(--text-secondary)]">{{en?'Accept to open this question. No answer will be selected.':'采用后打开问题，由你选择答案。'}}</small></span>
          </span>
        </label>
        <div class="sticky bottom-0 bg-[var(--bg-surface)] flex justify-end gap-3 py-3">
          <button data-testid="map-discard" @click="cancel">{{en?'Discard':'放弃'}}</button>
          <button data-testid="map-apply" class="px-4 py-2 rounded-lg text-white bg-emerald-700 disabled:opacity-40" :disabled="!chosen.length" @click="acceptChanges">{{en?'Apply':'采用所选'}} · {{chosen.length}}</button>
        </div>
      </section>

      <!-- Inline add-node quick modal -->
      <div
        v-if="addingParentId !== undefined"
        data-node-interactive="true"
        class="absolute top-16 left-1/2 -translate-x-1/2 z-30 w-72 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface)] shadow-lg p-2.5 flex items-center gap-2"
      >
        <input
          ref="addInputRef" data-testid="map-add-input"
          v-model="newNodeText"
          type="text"
          :placeholder="addingParentId === null ? t('canvas.addModulePlaceholder') : t('canvas.addChildPlaceholder')"
          class="flex-1 h-7 px-2 bg-transparent text-xs text-[var(--text-primary)] focus:outline-none"
          @keydown.enter.prevent="commitAddNode"
          @keydown.esc.prevent="addingParentId = undefined"
        />
        <button
          type="button"
          class="h-7 px-2.5 rounded-lg bg-[var(--text-primary)] text-[var(--bg-surface)] text-xs"
          @click="commitAddNode"
        >
          {{ t('canvas.add') }}
        </button>
      </div>

      <!-- Responsive Bottom Dock (never overlaps even when wide A/B drawer is open) -->
      <div
        data-node-interactive="true"
        class="map-dock absolute bottom-3 left-3 right-3 z-20 flex items-center gap-2 pointer-events-none"
      >
        <!-- Left: Zoom, Undo/Redo, Search, Expand/Collapse & Relations -->
        <div
          class="map-tools pointer-events-auto max-w-full flex items-center gap-0.5 p-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-sm shadow-sm text-xs text-[var(--text-secondary)] shrink-0"
        >
          <button
            type="button"
            class="h-7 w-7 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center justify-center"
            :title="t('canvas.zoomOut')"
            @click="adjustZoom(-0.1)"
          >
            <Minus class="w-3.5 h-3.5" />
          </button>
          <span class="px-1 font-mono text-[11px] tabular-nums">
            {{ Math.round(scale * 100) }}%
          </span>
          <button
            type="button"
            class="h-7 w-7 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center justify-center"
            :title="t('canvas.zoomIn')"
            @click="adjustZoom(0.1)"
          >
            <Plus class="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            class="h-7 w-7 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center justify-center"
            :title="t('canvas.fitView')"
            @click="fitToView"
          >
            <Maximize2 class="w-3.5 h-3.5" />
          </button>
          <span class="w-px h-4 bg-[var(--border-hairline)] mx-0.5" />
          <button
            type="button"
            :disabled="!canUndo"
            class="h-7 w-7 rounded-lg hover:bg-[var(--bg-subtle)] disabled:opacity-30 flex items-center justify-center"
            data-testid="map-undo" :title="t('canvas.undo')"
            @click="undo"
          >
            <Undo2 class="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            :disabled="!canRedo"
            class="h-7 w-7 rounded-lg hover:bg-[var(--bg-subtle)] disabled:opacity-30 flex items-center justify-center"
            :title="t('canvas.redo')"
            @click="redo"
          >
            <Redo2 class="w-3.5 h-3.5" />
          </button>
          <button class="h-7 w-7 grid place-items-center rounded-lg hover:bg-[var(--bg-subtle)]" :title="en?'Map tools':'导图工具'" :aria-expanded="toolsOpen" @click="toolsOpen=!toolsOpen"><SlidersHorizontal class="size-3.5"/></button>
          <div v-if="toolsOpen" class="absolute bottom-full mb-2 flex gap-1 items-center map-chip">
          <button
            type="button"
            class="h-7 w-7 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center justify-center"
            :title="t('canvas.searchNodes')"
            @click="openNodeSearch"
          >
            <Search class="w-3.5 h-3.5" />
          </button>
          <span class="w-px h-4 bg-[var(--border-hairline)] mx-0.5" />
          <button
            type="button"
            class="h-7 w-7 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center justify-center"
            :title="t('canvas.expandAll')"
            @click="setAllExpanded(true); nextTick(fitToView)"
          >
            <ChevronsUpDown class="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            class="h-7 w-7 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center justify-center"
            :title="t('canvas.collapseAll')"
            @click="setAllExpanded(false); nextTick(fitToView)"
          >
            <ChevronsDownUp class="w-3.5 h-3.5" />
          </button>
          <span class="w-px h-4 bg-[var(--border-hairline)] mx-0.5" />
          <button
            type="button"
            class="h-7 px-2 rounded-lg hover:bg-[var(--bg-subtle)] flex items-center gap-1 text-[11px] whitespace-nowrap"
            :class="relationViewMode === 'hidden' ? 'text-[var(--text-muted)]' : 'text-[var(--text-primary)]'"
            :title="t('canvas.relationsToggleTitle')"
            @click="cycleRelationView"
          >
            <Link2 class="w-3 h-3" />
            <span>
              {{
                relationViewMode === 'all'
                  ? t('canvas.relationsAll', { count: activeSession.relations.length })
                  : relationViewMode === 'selected'
                    ? t('canvas.relationsSelected')
                    : t('canvas.relationsHidden')
              }}
            </span>
          </button>
        </div>

        </div>
        <div v-if="activeSession.scenario!=='project' && !isDecomposing && !linkingFromId && !props.previewOpen" class="intent-bar pointer-events-auto" v-show="!changes.length">
          <button v-if="card" class="scope-label" :title="en?'Clear selection':'取消选择'" @click="closeCard"><span class="truncate">{{card.label}}</span><X class="size-3 shrink-0"/></button>
          <span v-else class="scope-label"><Sparkles class="size-3.5"/>{{en?'Whole map':'整张图'}}</span>
          <input ref="intentField" :data-testid="card?'map-local':'map-global'" v-model="refineInput" type="text"
            :disabled="busy || (!!card && !target) || card?.clarification?.status==='skipped'"
            :placeholder="card?.clarification?.status==='skipped' ? (en?'Reopen to answer':'重新打开问题后即可回答') : card?.pendingIdea==='suggestion' ? (en?'Write your version to accept…':'用自己的话改写并采纳…') : card?.clarification?.status==='pending' ? (en?'Answer this question…':'直接回答这个问题…') : card && !target ? (en?'Unlock to edit':'解锁后可修改') : card ? (en?'How should this idea change?':'想怎么改这个想法？') : (en?'What would you like to add or change?':hasValidModelConfig()?'还有什么想补充或改变的？':'写下另一个想法，回车添加…')"
            class="flex-1 min-w-0 bg-transparent text-[13px] placeholder:text-[var(--text-secondary)] focus:outline-none"
            @keydown.enter.prevent="!$event.isComposing && submitRefine()"/>
          <button v-if="activeSession.scenario==='idea' && !refineInput.trim() && !card?.pendingIdea && card?.clarification?.status!=='pending' && card?.clarification?.status!=='skipped'" type="button" data-testid="inspire" :disabled="busy || (!!card && !target)" class="inspire" :title="en?'Ask AI for a fresh angle':'让 AI 从当前想法中找一个新角度'" @click="inspire"><Lightbulb class="size-4"/>{{en?'Inspire me':'找灵感'}}</button>
          <button type="button" :data-testid="card?'map-send':'map-global-send'" :disabled="!refineInput.trim() || busy || (!!card && !target) || card?.clarification?.status==='skipped'"
            :title="card?.pendingIdea==='suggestion' ? (en?'Accept my version':'采纳我的版本') : card?.clarification?.status==='pending' ? (en?'Save answer':'确认回答') : en?'Send':'发送'" class="h-8 w-8 rounded-full bg-emerald-700 text-white disabled:bg-[var(--bg-subtle)] disabled:text-[var(--text-muted)] flex items-center justify-center shrink-0" @click="submitRefine">
            <ArrowUp class="size-4"/>
          </button>
        </div>
      </div>
    </template>
  </div>
</template>
<style scoped>
/* Keep the card as the drop target across its title, preview and controls.
   Changing targets under the pointer can cancel a drop on Linux Chromium. */
.drop-surface :deep(*) { pointer-events: none; }
.map-chip{background:var(--bg-surface);padding:8px 12px;border:1px solid var(--border-hairline);border-radius:10px;box-shadow:0 2px 10px #13182008;cursor:pointer}
.map-chip:hover{border-color:var(--border-strong)}
.branch-group{background:color-mix(in srgb,var(--branch-color) 6%,var(--bg-surface))}
.draft-node{background:color-mix(in srgb,currentColor 5%,var(--bg-surface));border-style:dashed}
.draft-node.suggestion{color:#0369a1;border-color:#4198c6}
:global(.dark) .draft-node.suggestion{color:#7dd3fc}
.inspire{color:var(--accent-cheap);border-color:currentColor;background:var(--accent-cheap-soft)}
.draft-node.question{color:#a15a0b;border-color:#d7a355}
:global(.dark) .draft-node.question{color:#f6c675}
.inspire{display:inline-flex;align-items:center;gap:4px;padding:6px 9px;border-radius:14px;font-size:12px;white-space:nowrap}
.map-review{position:absolute;bottom:76px;right:16px;z-index:41;width:min(calc(100% - 32px),410px);max-height:calc(100% - 158px);box-shadow:0 10px 38px #142c2421;overflow:auto;padding:20px 20px 0;background:var(--bg-surface);color:var(--text-primary);border:1px solid var(--border-strong);border-radius:16px;cursor:default;overflow-wrap:anywhere;font-size:13px;user-select:text}
.map-review:focus{outline:none}
.map-review:focus-visible{outline:2px solid var(--accent-cheap);outline-offset:2px}

.idea-composer,.intent-bar {
  background:var(--bg-surface);border:1px solid var(--border-strong);
  padding:12px;border-radius:18px;box-shadow:0 6px 28px #112a2310,0 1px 3px #112a2308;
}
.idea-composer > textarea:focus-visible {outline:none}
.idea-composer:focus-within,.intent-bar:focus-within { border-color:var(--accent-cheap);box-shadow:0 0 0 3px var(--accent-cheap-soft) }
.primary-action {display:flex;gap:8px;align-items:center;background:#047857;color:white;border-radius:10px;padding:10px 16px;}
.primary-action:disabled {opacity:.55}
.entry-links {margin-top:22px;display:flex;justify-content:center;align-items:center;flex-wrap:wrap;gap:8px 20px;color:var(--text-secondary);font-size:12px}
.entry-links button {display:inline-flex;align-items:center;gap:6px;padding:4px}
.entry-links button:hover{color:var(--accent-cheap)}
.entry-links svg{width:15px;height:15px}
.intent-bar {width:min(500px,100%);display:flex;align-items:center;gap:10px;padding:8px;border-radius:24px;position:absolute;left:50%;bottom:8px;transform:translateX(-50%)}
.scope-label {display:flex;align-items:center;gap:5px;max-width:30%;white-space:nowrap;font-size:12px;color:var(--text-secondary);padding:4px 8px;}
button.scope-label {color:var(--accent-cheap);background:var(--accent-cheap-soft);border-radius:14px}
@container (max-width: 960px){.intent-bar{position:static;transform:none;order:-1;margin:auto}.map-tools{margin:auto}.map-dock{flex-direction:column}}
</style>
