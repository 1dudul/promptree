<script lang="ts">
import { ref } from 'vue';

// The settings row and the always-mounted listener share the registration state.
const preference = 'promptree_shortcut_v1';
const enabled = ref(false);
const conflict = ref(false);
const registering = ref(false);
async function register(on: boolean) {
  if (!window.promptree?.quickEnable || registering.value) return;
  registering.value = true;
  try {
    const ok = await window.promptree.quickEnable(on);
    enabled.value = ok && on;
    conflict.value = !ok;
    try { localStorage.setItem(preference, JSON.stringify(enabled.value)); } catch { /* Session only. */ }
  } catch { conflict.value = true; }
  finally { registering.value = false; }
}
</script>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, watch } from 'vue';
import { ArrowRight, Copy, Loader2, Replace, X } from 'lucide-vue-next';
import {
  optimizationIntent, optimizationMessages, parseOptimization, revisionWarnings, type OptimizationInput,
} from '@promptree/core';
import { activeSkills, skillMessages, skillRevision } from '@/composables/useSkills';
import { useSettings } from '@/composables/useSettings';
import { sharedLlmClient } from '@/utils/transport';
import type { QuickSelection } from '@/types/electron';

const props = defineProps<{preferences?: boolean}>();
const emit = defineEmits<{ 'open-map': [text:string]; 'need-api': [] }>();
const {settings,hasValidModelConfig} = useSettings();
const en = computed(()=>settings.locale === 'en');
const bridge = window.promptree;
const win = bridge?.platform === 'win32';
const shortcut = bridge?.platform === 'darwin' ? '⌘ ⇧ Space' : 'Ctrl + Shift + Space';
const endpoint = computed(()=>{try { return new URL(settings.model.baseUrl).origin; } catch { return ''; }});
const locals = computed(()=>activeSkills.value.filter(s=>s.id.startsWith('local:')).map(s=>s.name));
const dialog = ref<HTMLDialogElement>();
const source = ref<HTMLTextAreaElement>();
const current = ref<QuickSelection>();
const text = ref('');
const result = ref('');
const reason = ref('');
const warnings = ref<string[]>([]);
const loading = ref(false);
const replacing = ref(false);
const replaced = ref(false);
const status = ref('');
const same = computed(()=>result.value === text.value.trim());
const replacement = computed(()=> {
  const original = current.value?.text;
  if (!original || original !== text.value || !result.value || same.value || warnings.value.length) return '';
  // A selection can include the space or newline between two paragraphs.
  const value = original.slice(0,original.length-original.trimStart().length) + result.value + original.slice(original.trimEnd().length);
  return value.length <= 16000 ? value : '';
});
let unsubscribe: (()=>void)|undefined;
let request: AbortController|undefined;

function reset() {
  request?.abort(); request = undefined;
  loading.value = replaced.value = false;
  result.value = reason.value = status.value = '';
  warnings.value = [];
}
function dismiss() {
  if (replacing.value) return;
  const id = current.value?.id;
  if (id !== undefined) void bridge?.quickDismiss(id).catch(()=>{});
  current.value = undefined;
  dialog.value?.close();
  text.value = '';
  reset();
}
watch([text,()=>settings.modelRevision,skillRevision], reset, {flush:'sync'});
watch(enabled,on=>{if(!on && !props.preferences) dismiss();});

onMounted(()=>{
  if (props.preferences || !bridge?.onQuickShow) return;
  unsubscribe = bridge.onQuickShow(async selection=>{
    reset();
    current.value = selection;
    text.value = selection.text;
    await nextTick();
    if (current.value?.id !== selection.id) return;
    if (!dialog.value?.open) dialog.value?.showModal();
    if (!text.value) source.value?.focus();
  });
  try { if (localStorage.getItem(preference)==='true') void register(true); } catch { /* Default off. */ }
});
onUnmounted(()=>{
  if (props.preferences) return;
  unsubscribe?.();
  dismiss();
  if (enabled.value) void bridge?.quickEnable(false).catch(()=>{});
});

async function polish() {
  if (!text.value.trim() || !current.value || loading.value || replacing.value) return;
  if (!hasValidModelConfig()) { dismiss(); emit('need-api'); return; }
  reset();
  const controller = request = new AbortController();
  loading.value = true;
  const model = {...settings.model};
  const input: OptimizationInput = {action:'optimize',strategy:'polish',text:text.value.trim(),language:settings.locale};
  try {
    const messages = skillMessages(optimizationMessages(input),'compose',optimizationIntent(input));
    const raw = await sharedLlmClient.stream(model,messages,{signal:controller.signal,jsonObject:true,onChunk() {}});
    if (request!==controller) return;
    const review = parseOptimization(raw,input,model.model);
    if (!review.after) throw Error('No candidate');
    result.value = review.after.text;
    const { quality } = review;
    reason.value = quality?.benefit || review.reason || '';
    warnings.value = quality?.warnings ?? revisionWarnings(input.text,result.value);
    if (review.after.total < review.before.total)
      warnings.value.push(en.value?'The revision scored lower. Compare both versions.':'新稿评分下降，请对照原文。');
  } catch {
    if (request===controller) status.value = en.value ? 'Could not polish this text. Check the model and try again.' : '未能完成润色，请检查模型后重试。';
  } finally {
    if (request===controller) {loading.value=false;request=undefined;}
  }
}
async function copy() {
  if (!bridge || !result.value) return;
  try { await bridge.copyText(result.value); status.value=en.value?'Copied':'已复制'; }
  catch { status.value=en.value?'Select the text to copy it manually.':'请选中文字手动复制。'; }
}
async function replace() {
  const item = current.value;
  if (!item?.writable || !replacement.value || replacing.value || !bridge) return;
  replacing.value=true;
  const ok = await bridge.quickReplace(item.id,replacement.value).catch(()=>false);
  replacing.value=false;
  item.writable=false;
  replaced.value=ok;
  status.value=ok ? (en.value?'Replaced the selection.':'已替换原选区。')
    : (en.value?'Could not verify the replacement. Check the original field before pasting.':'无法确认替换结果，请先检查原输入框，再按需复制。');
  if (ok) setTimeout(()=>{if (current.value?.id === item.id) dismiss();},1000);
}
function map() {
  const value = (result.value || text.value).trim();
  if (!value || loading.value || replacing.value) return;
  dismiss(); emit('open-map',value);
}
</script>

<template>
  <div v-if="preferences && bridge?.quickEnable" class="space-y-2">
    <label class="flex gap-2 items-center text-sm cursor-pointer">
      <input data-testid="quick-enable" type="checkbox" class="accent-emerald-700" :checked="enabled" :disabled="registering"
        @change="(e)=>{const box=e.target as HTMLInputElement; void register(box.checked); box.checked=enabled}" />
      {{ en?'Quick polish from other apps':'在其他应用中快速润色' }}
      <kbd class="ml-auto text-xs px-2 py-1 border border-[var(--border-hairline)] rounded-md">{{shortcut}}</kbd>
    </label>
    <p class="text-xs leading-5 text-[var(--text-secondary)]">{{win
      ? (en?'While promptree is running, the shortcut reads the current selection in supported apps. Review it before sending. Replace is available only for compatible text fields.':'promptree 运行时，按快捷键读取支持的应用中选中的文字。确认后才发给模型。兼容的纯文本输入框支持替换。')
      : (en?'While promptree is running, use the shortcut to paste text and copy your revision.':'promptree 运行时，用快捷键打开润色窗口，手动粘贴原文并复制结果。')}}</p>
    <p v-if="conflict" role="alert" class="text-xs text-amber-700 dark:text-amber-400">{{en?'Shortcut unavailable. Check for a conflict or missing system permission.':'快捷键不可用，请检查按键冲突或系统权限。'}}</p>
  </div>
  <Teleport v-if="!preferences && bridge?.onQuickShow" to="body">
    <dialog ref="dialog" class="quick" aria-labelledby="quick-title" data-testid="quick-dialog" @cancel.prevent="dismiss" @keydown.stop @wheel.stop>
      <header><h2 id="quick-title">{{en?'Quick polish':'快速润色'}}</h2>
        <button class="ml-auto" :disabled="replacing" :aria-label="en?'Close':'关闭'" @click="dismiss"><X class="size-4"/></button>
      </header>
      <div v-if="current" class="space-y-3">
        <label for="quick-source" class="muted">{{en?'Original':'原文'}}{{current.target?' · '+current.target:''}}</label>
        <textarea id="quick-source" ref="source" v-model="text" data-testid="quick-source" rows="4" maxlength="16000" spellcheck="false"
          :disabled="loading || replacing || replaced" :placeholder="en?'Paste the text you want to polish…':'未获取选区，请粘贴要润色的文字…'"/>
        <template v-if="result">
          <div class="result" data-testid="quick-result"><b>{{same?(en?'Keep original':'建议保留原文'):(en?'Revision':'润色稿')}}</b>
            <p v-if="!same" class="whitespace-pre-wrap mt-2">{{result}}</p>
            <p v-if="reason" class="muted mt-2">{{reason}}</p>
          </div>
          <p v-if="warnings.length" role="alert" class="text-xs text-amber-700 dark:text-amber-400">{{en?'Check before copying':'请核对后再复制'}} · {{warnings.join(' / ')}}</p>
        </template>
        <template v-else>
          <p class="muted">{{en?'Only sent when you click Polish':'点击润色后发送至'}} · {{settings.model.model}} · {{endpoint}}
            <span v-if="locals.length"> · {{en?'Includes local skills':'包含本地技能'}} {{locals.join('、')}}</span></p>
        </template>
        <p role="status" v-if="status" class="muted">{{status}}</p>
        <footer>
          <button data-testid="quick-map" :disabled="!text.trim() || loading || replacing" @click="map">{{en?'Open as a new draft':'另存为想法'}}<ArrowRight class="size-3.5"/></button>
          <span class="grow" />
          <button v-if="loading" @click="reset"><Loader2 class="size-4 animate-spin"/>{{en?'Stop':'停止'}}</button>
          <button v-else-if="!result" data-testid="quick-polish" class="primary" :disabled="!text.trim()" @click="polish">{{hasValidModelConfig()?(en?'Polish':'润色'):(en?'Set up API':'配置 API')}}</button>
          <template v-else>
            <button data-testid="quick-copy" :disabled="replacing" @click="copy"><Copy class="size-4"/>{{en?'Copy':'复制'}}</button>
            <button v-if="current.writable && replacement" data-testid="quick-replace" class="primary" :disabled="replacing" @click="replace"><Replace class="size-4"/>{{en?'Replace in':'替换到'}} {{current.target}}</button>
          </template>
        </footer>
      </div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.quick{width:min(548px,94vw);max-height:86vh;margin:auto;padding:20px;background:var(--bg-surface);color:var(--text-primary);border:1px solid var(--border-hairline);border-radius:16px;overflow:auto;font-size:14px;box-shadow:0 16px 70px #1113;overflow-wrap:anywhere}
.quick::backdrop{background:#10151d60}
.quick header,.quick footer,.quick button{display:flex;align-items:center;gap:8px}
.quick header{margin-bottom:16px}
.quick h2{font-size:17px;font-weight:600}
.quick button{cursor:pointer;padding:8px 10px;font-size:13px;border-radius:9px}
.quick button:hover{background:var(--bg-subtle)}
.quick button:disabled{opacity:.5;cursor:default}
.quick button.primary{background:#047857;color:white;padding-inline:16px}
.quick button.primary:hover{background:#065f46}
.quick textarea{display:block;width:100%;resize:vertical;min-height:72px;max-height:36vh;padding:10px 12px;border:1px solid var(--border-strong);border-radius:10px;background:var(--bg-canvas);line-height:1.65;margin-top:6px}
.quick .result{padding:14px;background:var(--accent-cheap-soft);border-radius:10px;line-height:1.65}
.quick .muted{color:var(--text-secondary);font-size:12px;line-height:1.65}
.quick footer{border-top:1px solid var(--border-hairline);padding-top:12px;flex-wrap:wrap}
</style>
