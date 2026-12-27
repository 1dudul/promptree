<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import { Check, Compass, Loader2, Plus, RefreshCw, X } from 'lucide-vue-next';
import {
  allNodes, directionMessages, directionNodes, extractJsonObject, ideaKey, inferIntent,
  readDirections, type Direction,
} from '@promptree/core';
import { requestContext } from '@/composables/useMemory';
import { useSettings } from '@/composables/useSettings';
import { useSession } from '@/composables/useSession';
import { skillMessages, skillRevision } from '@/composables/useSkills';
import { sharedLlmClient } from '@/utils/transport';

const props = defineProps<{ disabled?: boolean }>();
const emit = defineEmits<{ applied: []; 'need-api': [] }>();
const {activeSession:s, pushUndoSnapshot, committedNodes, notify} = useSession();
const {settings, hasValidModelConfig} = useSettings();
const en = computed(() => settings.locale === 'en');
const dialog = ref<HTMLDialogElement>();
const custom = ref('');
const picked = ref<string[]>([]);
const busy = ref(false);
const status = ref('');
const options = computed(() => readDirections(s.value.directions, s.value.tree, s.value.rawInput, s.value.dismissedIdeas));
const chosen = computed(() => options.value.filter(d => picked.value.includes(d.prompt)));
const count = computed(() => chosen.value.length + Number(!!custom.value.trim()));
const fingerprint = computed(() => JSON.stringify([s.value.id,s.value.rawInput,s.value.tree,skillRevision.value,settings.modelRevision]));
let controller: AbortController | undefined;
let round = 0;
function stop() {
  controller?.abort();
  controller = undefined;
  busy.value = false;
}
watch(() => s.value.id, () => { stop(); dialog.value?.close(); round = 0; });
watch(fingerprint, () => {
  if (busy.value) {
    stop();
    status.value = en.value ? 'Draft or model changed. Try again.' : '想法或模型已变化，请重试。';
  }
});
onUnmounted(stop);
function open() {
  custom.value = status.value = '';
  picked.value = [];
  dialog.value?.showModal();
}
function toggle(prompt: string) {
  picked.value = picked.value.includes(prompt) ? picked.value.filter(p => p !== prompt) : [...picked.value,prompt];
  status.value = '';
}
async function refresh() {
  if (busy.value || props.disabled || chosen.value.length >= 4) return;
  if (!hasValidModelConfig()) { dialog.value?.close(); emit('need-api'); return; }
  const session = s.value, revision = settings.modelRevision, baseline = fingerprint.value;
  const request = controller = new AbortController();
  const stale = () => request.signal.aborted || !dialog.value?.open || baseline !== fingerprint.value || session !== s.value;
  status.value = '';
  busy.value = true;
  try {
    const context = await requestContext(session, 'explore', revision);
    if (!context || stale()) return;
    const messages = directionMessages(session, en.value, context, round++);
    if (!messages) {
      status.value = en.value ? 'Check an unlocked idea first.' : '请先勾选一个未锁定的想法。';
      return;
    }
    const raw = await sharedLlmClient.stream({...settings.model},
      skillMessages(messages, 'edit', session.intent ?? inferIntent(session.rawInput)),
      { jsonObject:true, signal:request.signal, onChunk(){} });
    if (stale()) return;
    const seen = [...(session.dismissedIdeas ?? []), ...options.value.flatMap(d=>[d.label,d.prompt])];
    const fresh = readDirections(extractJsonObject(raw)?.directions, session.tree, session.rawInput, seen);
    if (!fresh.length) {
      status.value = en.value ? 'No distinct directions found. Your choices are unchanged.' : '暂时没有不同的方向，保留了原来的选择。';
      return;
    }
    session.directions = [...chosen.value, ...fresh].slice(0,4);
  } catch (error) {
    if (!stale()) status.value = (error as Error).message;
  } finally {
    if (controller === request) stop();
  }
}
function apply() {
  if (busy.value || props.disabled || !count.value) return;
  const items: Direction[] = [...chosen.value];
  const text = custom.value.trim();
  if (text) {
    const existing = [s.value.rawInput,...allNodes(s.value.tree).map(n=>n.prompt),...items.map(d=>d.prompt)];
    if (!ideaKey(text) || existing.some(p=>ideaKey(p) === ideaKey(text))) {
      status.value = en.value ? 'Write a distinct question or remove the duplicate.' : '请写一个不同的问题，或删去重复内容。';
      return;
    }
    const label = Array.from(text.split(/\r?\n/)[0]).slice(0,24).join('');
    items.push({label,prompt:text});
  }
  const added = directionNodes(items);
  pushUndoSnapshot();
  s.value.tree.push(...added);
  s.value.treeDirty = true;
  s.value.updatedAt = Date.now();
  committedNodes(undefined, text ? added.at(-1)?.id : undefined);
  dialog.value?.close();
  notify(en.value ? 'Added to the map · Undo available' : '已加入导图，可撤销');
  emit('applied');
}
</script>

<template>
  <button type="button" class="direction-chip" data-testid="explore" aria-haspopup="dialog"
    :class="{available: options.length}" :disabled="disabled" @click="open">
    <Compass :size="15" />{{en?'Explore':'探索方向'}}<b v-if="options.length">{{options.length}}</b>
  </button>
  <Teleport to="body">
    <dialog ref="dialog" aria-labelledby="explore-title" data-testid="direction-panel" @close="stop" @keydown.stop>
      <header>
        <h2 id="explore-title">{{en?'What else would you like to ask?':'还想从哪些角度问？'}}</h2>
        <button class="icon" :aria-label="en?'Close':'关闭'" @click="dialog?.close()"><X :size="18" /></button>
      </header>
      <div class="source" :title="s.rawInput">{{s.rawInput}}</div>
      <div class="angles">
        <button v-for="option in options" :key="option.prompt" type="button" data-testid="direction-option"
          :aria-pressed="picked.includes(option.prompt)" class="choice" :disabled="busy" @click="toggle(option.prompt)">
          <i><Check v-if="picked.includes(option.prompt)" :size="13" :stroke-width="3" /></i>
          <span><b>{{option.label}}</b>{{option.prompt}}</span>
        </button>
        <label class="custom">
          <Plus :size="17" />
          <textarea v-model="custom" rows="2" maxlength="500" data-testid="direction-own"
            :aria-label="en?'Your own question':'自己补充问题'" :placeholder="en?'Add your own question…':'也可以自己补充一个问题…'" @input="status=''" />
        </label>
        <p v-if="status" role="status">{{ status }}</p>
      </div>
      <footer>
        <div class="actions">
          <button v-if="busy" data-testid="direction-stop" @click="stop"><Loader2 class="animate-spin" :size="15"/>{{en?'Stop':'停止'}}</button>
          <button v-else data-testid="direction-refresh" :disabled="disabled || chosen.length>=4" @click="refresh">
            <RefreshCw :size="15"/>{{options.length ? (en?'New angles':'换一组') : (en?'Find angles':'让 AI 找方向')}}
          </button>
          <button class="primary" :disabled="busy || disabled || !count" data-testid="direction-add" @click="apply">
            {{en?'Add to map':'加入导图'}}<span v-if="count">· {{count}}</span>
          </button>
        </div>
        <p class="hint">{{en?'Finding new angles sends checked, unlocked ideas to the model.':'找新方向会将已勾选、未锁定的想法发送给模型。'}}</p>
      </footer>
    </dialog>
  </Teleport>
</template>

<style scoped>
.direction-chip,header,.choice,.custom,footer button,.actions,.icon{display:flex;align-items:center;gap:6px}
.direction-chip{padding:8px 12px;background:var(--bg-surface);border:1px solid var(--border-hairline);border-radius:10px;box-shadow:0 2px 10px #13182008;pointer-events:auto}
.direction-chip.available, .direction-chip:hover {color:var(--accent-cheap)}
.direction-chip b{padding:0 5px;border-radius:5px;background:var(--accent-cheap-soft);font-variant-numeric:tabular-nums}
button:not(:disabled){cursor:pointer}
button:disabled{opacity:.5}
dialog{margin:auto;width:min(512px,94vw);max-height:90dvh;overflow:auto;padding:0 20px;font-size:14px;line-height:1.55;color:var(--text-primary);background:var(--bg-surface);border:1px solid var(--border-hairline);border-radius:16px;box-shadow:0 18px 70px #0002;overflow-wrap:anywhere}
dialog::backdrop{background:#11182055}
header,.actions{justify-content:space-between}
header{padding-top:16px}
.icon{padding:6px;border-radius:8px;color:var(--text-secondary)}
.icon:hover,.choice:hover{background:var(--bg-subtle)}
h2{font-size:17px;font-weight:650}
.source{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;color:var(--text-secondary);margin-top:3px}
.angles{display:grid;gap:9px;padding:16px 0 0}
.choice,.custom{align-items:flex-start;gap:10px;border:1px solid var(--border-hairline);border-radius:11px;padding:10px 12px;text-align:left;color:var(--text-secondary);min-width:0}
.choice b{display:block;font-weight:600;color:var(--text-primary);margin-bottom:2px}
.choice i,.custom svg{flex:none;margin-top:3px}
.choice i{display:grid;place-items:center;width:16px;height:16px;border-radius:5px;border:1px solid var(--border-strong)}
.choice[aria-pressed=true]{background:var(--accent-cheap-soft);border-color:var(--accent-cheap)}
.choice[aria-pressed=true] i{background:#047857;border-color:#047857;color:#fff}
.custom:focus-within{border-color:var(--accent-cheap)}
textarea{flex:1;min-width:0;resize:vertical;background:transparent;color:var(--text-primary);outline:none;max-height:132px}
footer{position:sticky;bottom:0;padding:14px 0;background:var(--bg-surface)}
footer button{min-height:36px;color:var(--accent-cheap)}
.primary{padding:7px 14px;border-radius:9px;background:#047857;color:white}
.hint{font-size:12px;color:var(--text-muted);margin-top:8px}
</style>
