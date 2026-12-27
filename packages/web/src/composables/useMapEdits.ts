import { skillMessages, skillRevision } from './useSkills';
import { computed, ref, watch, onUnmounted } from 'vue';
import {
  allNodes,
  inferIntent,
  canApplyDirectly,
  readReflection, placeReflection, extractJsonObject, isTentative,
  type Reflection,
  mapMessages,
  parseMapChanges,
  applyMapChanges,
  type MapChange,
  type ImpactSuggestion,
} from '@promptree/core';
import { sharedLlmClient } from '@/utils/transport';
import { useSession } from './useSession';
import { useSettings } from './useSettings';
import { useImpact } from './useImpact';

export function useMapEdits(needApi: () => void) {
  const {
    activeSession: s,
    pushUndoSnapshot,
    committedNodes,
    notify,
    isDecomposing,
    expandingNodeId,
  } = useSession();
  const { settings, hasValidModelConfig } = useSettings();
  const changes = ref<MapChange[]>([]);
  const chosen = ref<number[]>([]);
  const pending = ref(false);
  const busy = computed(() => pending.value || isDecomposing.value || !!expandingNodeId.value);
  const scope = ref<string | null>(null);
  const revision = computed(() =>
    JSON.stringify([
      skillRevision.value,
      settings.modelRevision,
      s.value.id,
      s.value.rawInput,
      s.value.outputLanguage,
      s.value.relations,
      s.value.dismissedIdeas,
      allNodes(s.value.tree).map((n) => [
        n.id,
        n.label,
        n.prompt,
        n.idea,
        n.checked,n.pendingIdea,
        n.decision,
        n.clarification,
        n.children.map((c) => c.id),
      ]),
    ])
  );
  const impact = useImpact(revision, needApi);
  const reviewed = ref<ImpactSuggestion[]>([]);
  let reflection: Reflection | undefined;
  const placed = ref('');
  function place() {
    if (reflection && placeReflection(s.value,reflection)) placed.value=reflection.node.id;
    reflection=undefined;
  }
  let baseline = '';
  let instruction = '';
  let request: AbortController | undefined;
  const en = computed(() => settings.locale === 'en');
  function cancel() {
    request?.abort();
    request = undefined;
    pending.value = false;
    reflection=undefined;
    instruction = '';
    reviewed.value = [];
    changes.value = [];
    chosen.value = [];
  }
  watch(() => s.value.id, cancel);
  onUnmounted(cancel);
  function check() {
    if (revision.value === baseline) return true;
    notify(en.value ? 'Map or model changed. Request new suggestions.' : '导图或模型已变化，请重新生成建议');
    cancel();
    return false;
  }
  async function propose(text: string, id: string | null = null, recommend = false, userInput = false, inspire = false) {
    if (busy.value || !text.trim() || changes.value.length) return;
    if (!hasValidModelConfig()) return needApi();
    reflection=undefined;
    scope.value = id;
    instruction = userInput && !recommend && s.value.scenario === 'idea' ? text.trim() : '';
    const controller = (request = new AbortController());
    pending.value = true;
    baseline = revision.value;
    try {
      const messages = mapMessages(s.value, text.trim(), id, en.value, recommend, inspire);
      const raw = await sharedLlmClient.stream({ ...settings.model }, skillMessages(messages, 'edit', s.value.scenario === 'idea' ? s.value.intent ?? inferIntent(s.value.rawInput) : undefined), {
        signal: controller.signal,
        jsonObject: true,
        onChunk: () => {},
      });
      if (controller.signal.aborted || !check()) return;
      const data=extractJsonObject(raw);
      const isIdea=s.value.scenario==='idea';
      const valid = inspire || (data?.reflection && !data.changes) ? [] : parseMapChanges(raw, s.value, id, recommend, instruction);
      if (isIdea && !recommend) reflection = readReflection(raw,s.value,id);
      if (!valid.length && reflection) {
        pushUndoSnapshot();
        place();
        s.value.updatedAt=Date.now();
        return true;
      }
      if (inspire) return notify(en.value?'Nothing new to suggest. Try a more specific branch.':'暂时没有新建议，可以选中一个具体想法再试。');
      // Only literal additions can bypass review. The optional wording pass
      // is shared with direct edits and runs under the same user setting.
      const add=valid[0];
      if (instruction && !isTentative(instruction) && data?.direct===true && Array.isArray(data.changes) && data.changes.length===1 && valid.length===1 &&
          add.kind==='add' && add.idea===instruction && instruction.includes(add.label) &&
          (!add.id || allNodes(s.value.tree).some(n=>n.id===add.id && n.checked))) {
        pushUndoSnapshot();
        applyMapChanges(s.value,[{...add,prompt:instruction}],instruction);
        const added=allNodes(s.value.tree).find(n=>n.lastInstruction===instruction && n.label===add.label);
        place();
        committedNodes(undefined,added?.id);
        s.value.treeDirty=true;
        s.value.updatedAt=Date.now();
        notify(en.value?'Added to the map':'已添加到导图');
        return true;
      }
      if (!valid.length) return notify(en.value ? 'No applicable changes' : '没有可应用的建议，原稿已保留');
      if (instruction && !isTentative(instruction) && id && valid[0]?.kind==='edit' &&
          valid[0].idea===instruction && canApplyDirectly(raw, s.value, id, valid)) {
        pushUndoSnapshot();
        applyMapChanges(s.value, valid, instruction);
        place();
        committedNodes();
        s.value.treeDirty = true;
        s.value.updatedAt = Date.now();
        notify(en.value ? 'Idea and prompt updated · Undo with Ctrl / ⌘ + Z' : '想法和提示词已更新，可按 Ctrl / ⌘ + Z 撤销');
        return true;
      }
      changes.value = valid;
      chosen.value = data?.reflection || (instruction && isTentative(instruction)) ? [] : valid.map((_, i) => i);
    } catch (error) {
      if (!controller.signal.aborted) notify((error as Error).message.slice(0, 150));
    } finally {
      if (request === controller) {
        pending.value = false;
        request = undefined;
      }
    }
  }
  function reviewImpact() {
    if (busy.value || changes.value.length) return;
    const items = impact.take();
    if (!items.length) return;
    baseline = revision.value;
    scope.value = null;
    reviewed.value = items;
    changes.value = items.map((i) => i.change);
    // An inferred consequence is never a confirmed user decision.
    chosen.value = [];
  }
  function apply() {
    if (!chosen.value.length || busy.value || !check()) return false;
    pushUndoSnapshot();
    applyMapChanges(
      s.value,
      changes.value.filter((_, i) => chosen.value.includes(i)),
      instruction || undefined
    );
    place();
    if (!reviewed.value.length) committedNodes();
    s.value.treeDirty = true;
    s.value.updatedAt = Date.now();
    notify(en.value ? 'Selected changes applied' : '已应用所选建议');
    cancel();
    return true;
  }
  return { placed, changes, chosen, pending, busy, scope, cancel, propose, apply, impact, reviewed, reviewImpact };
}
