<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Globe, Paperclip, X, Plus, ExternalLink } from 'lucide-vue-next';
import { checkedUrl, officialDeepSeek, suggestSearch } from '@promptree/core';
import { mapInputs, readAttachment, sizeOf, sourceBudget } from '@/composables/useReferences';
import { useSession } from '@/composables/useSession';
import { useSettings } from '@/composables/useSettings';

const props=defineProps<{ onMap?:boolean; disabled?:boolean }>();
const emit=defineEmits<{ generate:[] }>();
const {activeSession:s}=useSession();
const {settings}=useSettings();
const en=computed(()=>settings.locale==='en');
const state=computed(()=>mapInputs(s.value));
const dialog=ref<HTMLDialogElement>();
const picker=ref<HTMLInputElement>();
const supported=computed(()=>officialDeepSeek(settings.model));
const count=computed(()=>state.value.files.length+(state.value.extra.trim()?1:0));
const invalid=computed(()=>props.disabled||state.value.busy||(state.value.online && (!state.value.query.trim()||!supported.value)));
const endpoint=computed(()=>{
  try { return new URL(settings.model.baseUrl).host; } catch { return ''; }
});
const size=computed(()=>sizeOf(state.value.files));

watch(()=>s.value.id,()=>{dialog.value?.close();});
watch([()=>settings.modelRevision,()=>s.value.id],()=>{if(!supported.value)state.value.online=false},{immediate:true});
watch(count,(next,prior)=>{if(next && !prior && !state.value.destination)state.value.destination=settings.modelRevision;});
watch(()=>s.value.rawInput,(raw,prev)=>{if(state.value.online && (!state.value.query || state.value.query===suggestSearch(prev))) state.value.query=suggestSearch(raw);});
function open(){dialog.value?.showModal()}
function toggle(){
  if(!supported.value){open();return;}
  state.value.online=!state.value.online;
  if(state.value.online && !state.value.query)state.value.query=suggestSearch(s.value.rawInput);
}
async function attach(){
  const target=state.value;
  const files=Array.from(picker.value?.files??[]);
  picker.value!.value='';
  if(!files.length || target.busy)return;
  if(!count.value)target.destination=settings.modelRevision;
  target.busy=true;
  target.error='';
  const errors:string[]=[];
  try {
    for(const file of files){
      try {
        if(target.files.length>=6)throw Error(en.value?'Six files maximum':'最多添加 6 份文件');
        if(target.files.some(f=>f.name===file.name))throw Error(en.value?'Remove the old copy first':'已存在同名资料，请先移除旧版');
        const attachment=await readAttachment(file,en.value,sourceBudget-sizeOf(target.files));
        target.files.push(attachment);
      } catch(e){errors.push(file.name+' · '+(e as Error).message);}
    }
  } finally { target.busy=false;target.error=errors.join(' / '); }
}
function run(){
  if(invalid.value)return;
  dialog.value?.close();emit('generate');
}
</script>
<template>
  <button data-node-interactive="true" data-testid="references" :disabled="disabled" :class="[onMap?'map-chip pointer-events-auto':'p-1.5',{'text-emerald-700 dark:text-emerald-400':count||state.online}]" class="inline-flex gap-1 items-center text-xs" @click="open">
    <Paperclip class="size-3.5"/>{{en?'Sources':'参考资料'}}<span v-if="count">{{count}}</span><span v-else-if="onMap && s.mapSources?.length">· {{s.mapSources.length}}</span><span v-if="onMap && s.mapNotice" class="text-amber-600" :title="s.mapNotice">!</span><Globe v-if="onMap && state.online" class="size-3.5"/>
  </button>
  <button v-if="!onMap" data-testid="web-toggle" :aria-pressed="state.online" class="text-xs p-1.5 rounded-md flex gap-1 items-center" :class="state.online?'bg-[var(--accent-cheap-soft)] text-emerald-700 dark:text-emerald-400':'text-[var(--text-secondary)]'" @click="toggle"><Globe class="size-3.5"/>{{en?'Web':'联网搜索'}}</button>
  <Teleport to="body">
    <dialog ref="dialog" class="references pointer-events-auto" data-node-interactive="true" aria-labelledby="sources-title" @keydown.stop @wheel.stop>
      <header class="flex justify-between items-center mb-3"><h2 id="sources-title" class="font-semibold text-base">{{en?'Reference material':'参考资料'}}</h2><button :aria-label="en?'Close':'关闭'" @click="dialog?.close()"><X class="size-4"/></button></header>
      <div class="text-xs secondary leading-5">{{en?'Files are read locally. Mapping sends extracted text to the selected model. The draft keeps source names, links and matched excerpts. Reattach files after restarting.':'文件在本机解析，生成导图时才将提取的文字发给当前模型。草稿保留来源名称、链接和匹配的引句。重启后如需重新拆解，请重新添加文件。'}}</div>
      <p class="text-xs mt-2 break-words">{{en?'Send to':'发送至'}} {{settings.model.model}} · {{endpoint}}</p>
      <div class="flex gap-2 items-center my-3">
        <input ref="picker" data-testid="source-file" type="file" hidden multiple accept=".pdf,.txt,.md,.markdown,.csv,.json,.log" @change="attach"/>
        <button data-testid="add-source" class="button" :disabled="state.busy" @click="picker?.click()"><Plus class="size-4"/>{{state.busy?(en?'Reading…':'解析中…'):(en?'Add files':'添加文件')}}</button>
        <span class="text-xs secondary">PDF · TXT · MD · CSV · JSON · LOG</span>
        <span class="text-xs ml-auto secondary">{{size.toLocaleString()}} / 42,000</span>
      </div>
      <div v-if="state.error" role="alert" class="text-rose-600 mb-2">{{state.error}}</div>
      <div v-for="(f,i) in state.files" :key="f.name" class="mb-3">
        <div class="flex items-start gap-2"><details class="flex-1 min-w-0"><summary class="break-all">{{f.name}} · {{f.pages.length}} {{en?'sections':'页 / 段'}} · {{sizeOf([f])}} {{en?'chars':'字符'}}</summary><pre v-for="p in f.pages" :key="p.title">{{p.title}}
{{p.text}}</pre></details>
        <button data-testid="remove-source" :disabled="state.busy" @click="state.files.splice(i,1)">{{en?'Remove':'移除'}}</button></div>
        <p v-if="f.warning" class="text-amber-600">{{f.warning}}</p>
      </div>
      <textarea data-testid="source-extra" maxlength="6000" v-model="state.extra" rows="3" :placeholder="en?'Paste the task statement or add missing context…':'也可以粘贴题目原文、使用场景或补充条件…'"/>
      <label class="flex items-center gap-2 font-medium mt-3"><input type="checkbox" data-testid="source-web" class="accent-emerald-700" :disabled="!supported" :checked="state.online" @change="toggle"/><Globe class="size-4"/>{{en?'Search the web with DeepSeek':'使用 DeepSeek 联网搜索'}}</label>
      <p class="secondary text-xs leading-5 mt-1">{{supported?(en?'Only the search terms go to the Search API. One additional billable search per map. Results are summaries, not full pages.':'搜索接口只接收检索词，每次建图额外计费一次。检索结果为摘要，完整要求请以原文为准。'):(en?'Select the official DeepSeek API in Settings to use search.':'联网需要在设置中选用 DeepSeek 官方接口。')}}</p>
      <input v-if="state.online" v-model="state.query" maxlength="300" class="mt-2" data-testid="source-query" type="text" :placeholder="en?'Search terms':'检索词'"/>
      <details v-if="s.mapSources?.length" class="mt-3" data-testid="source-list" :open="onMap"><summary>{{en?'Sources from last map':'上次建图使用的资料'}} · {{s.mapSources.length}}</summary>
        <div v-for="(src,i) in s.mapSources" :key="i" class="mt-2 text-xs break-words">
          <a v-if="checkedUrl(src.url)" :href="checkedUrl(src.url)" target="_blank" rel="noopener noreferrer" class="text-emerald-700 dark:text-emerald-400">{{src.title}} <ExternalLink class="size-3 inline"/></a><span v-else>{{src.title}}</span>
        </div>
      </details>
      <p v-if="s.mapNotice" class="mt-2 text-amber-600">{{s.mapNotice}}</p>
      <footer class="flex items-center justify-end mt-4 gap-3">
        <span class="mr-auto secondary text-xs">{{onMap?(en?'Uses confirmed answers. Remapping can be undone.':'会带上已确认的答案，重新拆解可撤销。'):(en?'Applies to this draft':'仅用于当前草稿')}}</span>
        <button class="button" @click="dialog?.close()">{{en?'Done':'完成'}}</button>
        <button v-if="s.rawInput.trim()" class="button primary" data-testid="source-run" :disabled="invalid" @click="run">{{onMap?(en?'Remap':'重新拆解'):(en?'Create map':'生成导图')}}</button>
      </footer>
    </dialog>
  </Teleport>
</template>
<style scoped>
.map-chip{background:var(--bg-surface);padding:8px 12px;border:1px solid var(--border-hairline);border-radius:10px;box-shadow:0 2px 10px #13182008;cursor:pointer}
.map-chip:hover{border-color:var(--border-strong)}
.references{width:min(600px,94vw);margin:auto;padding:20px;background:var(--bg-surface);color:var(--text-primary);border-radius:16px;max-height:88vh;overflow:auto;font-size:13px;box-shadow:0 14px 80px #0002}
.references::backdrop{background:#10151d55}
.secondary{color:var(--text-secondary)}
.button{display:inline-flex;gap:5px;align-items:center;border-radius:8px;padding:7px 11px;border:1px solid var(--border-strong);white-space:nowrap}
.primary{background:#047857;border-color:#047857;color:white}
summary{cursor:pointer}
pre,textarea,input[type=text]{display:block;font:inherit;line-height:1.6;width:100%;white-space:pre-wrap;overflow-wrap:anywhere;max-height:180px;overflow:auto;padding:10px;border:1px solid var(--border-strong);border-radius:9px;background:var(--bg-canvas)}
pre{margin-top:4px;font-size:12px}
button:disabled{opacity:.5}
</style>
