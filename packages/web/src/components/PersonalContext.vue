<script setup lang="ts">
import {computed,nextTick,onUnmounted,ref,watch} from 'vue';
import {Pencil,Trash2,X,Plus} from 'lucide-vue-next';
import {categories,contextLimit,memoryLimit,memoryScope,packContext,type Category,type MemoryItem} from '@promptree/core';
import {contextRequest as request,managing,memory,saveMemory} from '@/composables/useMemory';
import {useSession} from '@/composables/useSession';
import {useSettings} from '@/composables/useSettings';

const {activeSession:s}=useSession();
const {settings}=useSettings();
const en=computed(()=>settings.locale==='en');
const modal=ref<HTMLDialogElement>();
const entry=ref<HTMLTextAreaElement>();
const edit=ref<MemoryItem>();
const error=ref('');
const selected=ref<string[]>([]);
const category=ref<Category>('background');
const scope=computed(()=>memoryScope(s.value));
const names=computed(()=>({background:en.value?'About me':'个人背景',preferences:en.value?'Preferences':'表达偏好',project:en.value?'Project':'项目背景'}));
const samples=computed(()=>({background:en.value?'I know basic circuits and am learning signal processing.':'我学过基础电路，正在学习信号处理。',preferences:en.value?'Explain the idea through a concrete example first.':'先用具体例子解释，再介绍术语。',project:en.value?'This is a desktop app that should work offline.':'这个项目是桌面工具，需要支持离线使用。'}));
const entries=computed(()=>memory.value.filter(item=>item.category===category.value && (!item.scope || item.scope===scope.value)));
const otherProjects=computed(()=>memory.value.filter(item=>item.scope && item.scope!==scope.value));
const host=computed(()=>{try{return new URL(settings.model.baseUrl).host}catch{return ''}});
const length=computed(()=>request.value?.items.reduce((n,item)=>n+(selected.value.includes(item.id)?item.text.length:0),0)??0);
const purpose=computed(()=>({map:en.value?'Create map':'生成导图',change:en.value?'Draft changes':'生成修改提示词',optimize:en.value?'Polish':'润色提示词',explore:en.value?'Explore':'探索方向'}));
function close(){request.value?.finish();managing.value=false;edit.value=undefined;error.value='';modal.value?.close()}
watch([managing,request],async([open,pending])=>{
  if(!open&&!pending){modal.value?.close();return}
  selected.value=pending?.items.map(i=>i.id)??[];
  await nextTick();
  if((managing.value||request.value)&&!modal.value?.open)modal.value?.showModal();
});
watch(()=>[s.value.id,scope.value,settings.modelRevision],()=>{if(modal.value?.open)close()});
onUnmounted(close);
function send(withNotes:boolean){
  const current=request.value;
  if(!current || current.sessionId!==s.value.id || current.revision!==settings.modelRevision)return close();
  current.finish(withNotes?packContext(current.items,selected.value):{});
}
function write(items:MemoryItem[]){
  error.value='';
  try{saveMemory(items);return true}catch{error.value=en.value?'Could not save locally. Free some space and retry.':'无法写入本机，请检查可用空间后重试。';return false}
}
function start(item?:MemoryItem){
  edit.value=item?{...item}:{id:crypto.randomUUID(),category:category.value,text:'',topics:'',enabled:true,...(category.value==='project'&&{scope:scope.value})};
  nextTick(()=>entry.value?.focus());
}
function save(){
  const item=edit.value;
  if(!item?.text.trim())return;
  const items=memory.value.filter(x=>x.id!==item.id);
  if(items.length>=memoryLimit){error.value=en.value?'Remove a note first.':'已达上限，请先移除一条。';return}
  if(write([item,...items]))edit.value=undefined;
}
function remove(item:MemoryItem){
  if(confirm(en.value?'Delete this local note?':'删除这条本地背景？'))write(memory.value.filter(i=>i.id!==item.id));
}
</script>
<template>
  <dialog ref="modal" class="profile" aria-labelledby="personal-title" @cancel.prevent="close" @keydown.esc.stop>
    <header><h2 id="personal-title">{{request?(en?'Include these notes?':'这次带上哪些背景？'):(en?'Personal context':'我的背景')}}</h2>
      <button class="icon" :aria-label="en?'Close':'关闭'" @click="close"><X/></button></header>
    <template v-if="request">
      <p class="hint">{{purpose[request.purpose]}} · {{settings.model.model}} · {{host}}<span v-if="request.count>1"> · {{request.count}}{{en?' requests':' 次请求'}}</span></p>
      <p class="hint">{{en?'Checked notes go to this model only for this action. They can influence the saved output.':'勾选的内容仅随本次操作发给模型，生成的草稿可能包含这些信息。'}}</p>
      <label class="line" v-for="item in request.items" :key="item.id">
        <input type="checkbox" v-model="selected" :value="item.id"/><span><small>{{names[item.category]}}</small>{{item.text}}</span>
      </label>
      <p v-if="length>contextLimit" role="alert">{{en?'Select fewer notes':'请减少勾选的内容'}} · {{length}} / {{contextLimit}}</p>
      <footer><button class="btn" @click="close">{{en?'Cancel':'取消'}}</button>
        <button class="btn ml-auto" data-testid="context-skip" @click="send(false)">{{en?'Without notes':'不带背景'}}</button>
        <button class="btn primary" data-testid="context-send" :disabled="!length||length>contextLimit" @click="send(true)">{{en?'Send selected':'带上所选'}} · {{selected.length}}</button></footer>
    </template>
    <template v-else>
      <p class="hint">{{en?'Saved on this device, outside draft backups. Review before sending for mapping, exploration or polishing. Leave out secrets.':'仅保存在本机，不随草稿备份。建图、探索和润色前可逐条确认。请勿填写密钥等敏感信息。'}}</p>
      <nav v-if="!edit"><button v-for="key in categories" :key="key" :data-testid="'context-'+key" :aria-pressed="key===category" @click="category=key">{{names[key]}}</button></nav>
      <p v-if="category==='project'" class="hint">{{s.project?.root?(en?'For this project folder':'仅限当前项目目录'):(en?'For this draft':'仅限当前草稿')}} · {{s.title}}</p>
      <form v-if="edit" @submit.prevent="save">
        <label>{{names[edit.category]}}<textarea ref="entry" data-testid="context-text" v-model="edit.text" rows="3" maxlength="600" :placeholder="samples[edit.category]"/></label>
        <label>{{en?'Only for these topics (optional)':'只在这些话题下使用（选填）'}}<input data-testid="context-topics" type="text" maxlength="120" v-model="edit.topics" :placeholder="en?'Separate terms with commas':'用逗号隔开，例如 傅里叶，采样，频谱'"/></label>
        <label class="flex items-center gap-2"><input type="checkbox" v-model="edit.enabled"/>{{en?'Offer this note when relevant':'相关时提醒我使用'}}</label>
        <footer><button type="button" class="btn ml-auto" @click="edit=undefined">{{en?'Cancel':'取消'}}</button><button class="btn primary" data-testid="context-save" :disabled="!edit.text.trim()">{{en?'Save locally':'保存到本机'}}</button></footer>
      </form>
      <template v-else>
        <div v-for="item in entries" :key="item.id" class="line">
          <input type="checkbox" :checked="item.enabled" :aria-label="item.text" @change="write(memory.map(x=>x.id===item.id?{...x,enabled:!x.enabled}:x))"/>
          <span>{{item.text}}<small v-if="item.topics">{{item.topics}}</small></span>
          <button class="icon ml-auto" :aria-label="en?'Edit':'编辑'" @click="start(item)"><Pencil/></button>
          <button class="icon" :aria-label="en?'Delete':'删除'" @click="remove(item)"><Trash2/></button>
        </div>
        <p v-if="!entries.length" class="empty">{{en?'Example':'例如'}} · {{samples[category]}}</p>
        <details v-if="category==='project'&&otherProjects.length"><summary>{{en?'Remove notes from other projects':'清理其他项目的背景'}} · {{otherProjects.length}}</summary>
          <div class="line" v-for="i in otherProjects" :key="i.id"><span>{{i.text}}</span><button class="icon ml-auto" :aria-label="en?'Delete':'删除'" @click="remove(i)"><Trash2/></button></div>
        </details>
        <footer><button class="btn" data-testid="context-new" @click="start()"><Plus/>{{en?'Add note':'添加一条'}}</button><button class="btn ml-auto primary" data-testid="context-done" @click="close">{{en?'Done':'完成'}}</button></footer>
      </template>
      <p v-if="error" role="alert">{{error}}</p>
    </template>
  </dialog>
</template>
<style scoped>
.profile{margin:auto;width:min(500px,94vw);max-height:88vh;overflow:auto;padding:20px;border-radius:16px;box-shadow:0 14px 80px #0002;background:var(--bg-surface);color:var(--text-primary);font-size:13px;line-height:1.6;overflow-wrap:anywhere}
.profile::backdrop{background:#10151d55}
header,footer,.line,nav,.icon,.btn{display:flex;align-items:center;gap:8px}
header{justify-content:space-between;margin-bottom:6px}
h2{font-size:16px;font-weight:600}
small,.hint,.empty{display:block;font-size:12px;color:var(--text-secondary)}
nav{margin:14px 0 8px;gap:16px;border-bottom:1px solid var(--border-hairline)}
nav button{padding:8px 0;border-bottom:2px solid transparent}
nav button[aria-pressed=true]{border-color:var(--accent-cheap);color:var(--accent-cheap);font-weight:600}
.line,.empty{padding:12px 0;white-space:pre-wrap}
.line+.line{border-top:1px solid var(--border-hairline)}
.line span{flex:1;min-width:0}
form label{margin-top:14px;display:block}
input[type=text],textarea{display:block;padding:10px;width:100%;margin-top:5px;border:1px solid var(--border-strong);border-radius:9px;background:var(--bg-canvas)}
input[type=checkbox]{accent-color:#047857;width:16px;height:16px;flex:none}
.icon,.btn{justify-content:center;min-height:32px;min-width:32px;border-radius:8px;white-space:nowrap}
.icon:hover,.btn:hover{background:var(--bg-subtle)}
.btn{padding:6px 12px;border:1px solid var(--border-hairline)}
.btn.primary{background:#047857;color:white;border-color:transparent}
.btn.primary:hover{background:#065f46}
button:disabled{opacity:.5}
svg{width:15px;height:15px}
footer{margin-top:16px;flex-wrap:wrap}
summary{cursor:pointer}
[role=alert]{color:var(--text-secondary);font-weight:600}
</style>
