<script setup lang="ts">
import { computed, ref } from 'vue';
import { FileUp, Plus, RefreshCw, Search, X } from 'lucide-vue-next';
import { parseSkill, skillBudget, type Skill } from '@promptree/core';
import { useSkills } from '@/composables/useSkills';
import { useSettings } from '@/composables/useSettings';
import { inheritFiles } from '@/composables/useReferences';
import { useSession } from '@/composables/useSession';

const emit = defineEmits<{ setup: [] }>();
const { settings, hasValidModelConfig } = useSettings();
const { available, activeSkills, busy, skipped, size, notice, toggle, refresh, create } = useSkills();
const { activeSession, createSession, decomposeIdea, isDecomposing, expandingNodeId } = useSession();
const dialog = ref<HTMLDialogElement>();
const en = computed(() => settings.locale === 'en');
const desktop = !!window.promptree?.loadLocalSkills;
const query = ref('');
const focus = ref('');
const writing = ref(false);
const name = ref(''), description = ref(''), body = ref('');
const saving = ref(false);
const picker = ref<HTMLInputElement>();
async function importFile() {
  const file = picker.value?.files?.[0];
  if (!file) return;
  picker.value!.value = '';
  try {
    if (file.size > 256 * 1024) throw Error();
    const parsed = parseSkill({id:'', folder:file.name.replace(/\.md$/i,''), raw:await file.text()});
    if (!parsed.content || parsed.content.length > skillBudget) throw Error();
    name.value = parsed.name.replace(/[^\p{L}\p{N}_-]+/gu,'-').slice(0,80);
    description.value = parsed.description.slice(0,300);
    body.value = parsed.content;
    notice.value = '';
    writing.value = true;
  } catch {
    notice.value = en.value ? 'Choose a Markdown file with 1–32,000 characters of instructions.' : '请选择 Markdown 文件，正文需要 1 至 32,000 字符。';
  }
}
const groups = computed(() => {
  const matching = available.value.filter(s => [s.name,s.description,s.folder,...(s.aliases ?? [])].join(' ').toLowerCase().includes(query.value.toLowerCase().trim()));
  return [
    {title: en.value ? 'Built-in' : '内置', items: matching.filter(s => s.id.startsWith('builtin:'))},
    {title: en.value ? 'Local' : '本地', items: matching.filter(s => !s.id.startsWith('builtin:'))},
  ];
});
const current = computed(() => {
  const rows = groups.value.flatMap(g => g.items);
  return rows.find(s => s.id === focus.value) ?? rows[0];
});
const enabled = (skill: Skill) => activeSkills.value.some(s => s.id === skill.id);
function open() {
  query.value = '';
  writing.value = false;
  focus.value = activeSkills.value[0]?.id ?? '';
  dialog.value?.showModal();
  void refresh();
}
defineExpose({ open });
async function save() {
  saving.value = true;
  notice.value = '';
  try {
    const s = await create({name:name.value.trim(), description:description.value.trim(), content:body.value.trim()});
    focus.value = s.id;
    query.value = name.value = description.value = body.value = '';
    writing.value = false;
    toggle(s);
  } catch {
    notice.value = en.value ? 'Cannot save. Check the name, duplicates and permissions.' : '无法保存，请检查名称、重名或目录权限。';
  } finally { saving.value = false; }
}
function retry() {
  const s = activeSession.value;
  dialog.value?.close();
  if (!hasValidModelConfig()) return emit('setup');
  const next = createSession(s.templateId);
  next.rawInput = s.rawInput;
  inheritFiles(s,next);
  void decomposeIdea(s.impactModelRevision === settings.modelRevision);
}
</script>

<template>
  <dialog ref="dialog" class="skills" aria-labelledby="skills-heading" @keydown.stop>
    <header class="flex flex-wrap gap-x-3 items-center px-5 py-4">
      <h2 class="text-base font-semibold" id="skills-heading">{{en?'Skills':'Skills · 生成规则'}}</h2>
      <span class="muted mr-auto">{{activeSkills.length}} {{ en?'on':'已启用' }} · {{size.toLocaleString()}} / {{skillBudget.toLocaleString()}} {{en?'chars':'字符'}}</span>
      <button v-if="desktop" data-testid="skill-refresh" class="action" :disabled="busy" @click="refresh"><RefreshCw class="size-3.5" :class="{'animate-spin':busy}"/>{{en?'Refresh':'刷新'}}</button>
      <input ref="picker" data-testid="skill-file" hidden type="file" accept=".md,text/markdown" @change="importFile"/>
      <button class="action" @click="picker?.click()"><FileUp class="size-3.5"/>{{en?'Import':'导入'}}</button>
      <button data-testid="skill-new" class="action" @click="writing=true;notice='' "><Plus class="size-4"/>{{en?'New skill':'新建技能'}}</button>
      <button :aria-label="en?'Close':'关闭'" class="action" @click="dialog?.close()"><X class="size-4"/></button>
    </header>
    <div class="workspace">
      <aside class="overflow-y-auto p-3">
        <label class="relative block"><Search class="absolute top-2.5 left-2 size-3.5 muted"/><input data-testid="skill-search" type="search" v-model="query" style="padding-left:28px" :placeholder="en?'Search skills':'搜索名称、描述或目录'" @input="writing=false"/></label>
        <section v-for="g in groups" :key="g.title">
          <h3 class="muted mx-2 mt-4 mb-1">{{g.title}} · {{g.items.length}}</h3>
          <div class="row" v-for="s in g.items" :key="s.id" :class="{chosen:!writing && current?.id===s.id}">
            <input type="checkbox" data-testid="skill-check" :aria-label="s.name" :checked="enabled(s)" :disabled="!s.content || busy" @change="($event.target as HTMLInputElement).checked=enabled(s);focus=s.id;writing=false;toggle(s)"/>
            <button class="flex-1 text-left min-w-0 py-2" @click="focus=s.id;writing=false">
              <span class="block truncate font-medium" :title="s.name">{{s.name}}</span>
              <small v-if="!en && s.id.startsWith('builtin:')" class="muted block truncate" :title="s.description">{{s.description.split(' · ')[0]}}</small>
              <small class="muted block truncate" v-if="s.id.startsWith('local:')">{{s.folder || (en?'Browser':'浏览器')}}{{s.aliases?.length ? ' +'+s.aliases.length : ''}}</small>
            </button>
          </div>
        </section>
        <p class="muted mx-2 mt-2 leading-5" v-if="desktop">{{en?'Reads SKILL.md under':'自动读取以下目录下的 SKILL.md'}}<br/>~/.promptree/skills · ~/.codex/skills · ~/.agents/skills · ~/.claude/skills · ~/.gemini/skills · ~/.gemini/config/skills · ~/.prompt-mama/skills</p>
        <p v-if="skipped" class="m-2 text-amber-600">{{skipped}} {{en?'unreadable or oversized files skipped':'个文件过大或不可读，已跳过'}}</p>
      </aside>
      <section class="overflow-auto p-5 break-words">
        <form v-if="writing" @submit.prevent="save" class="grid gap-3">
          <h3 class="text-sm font-semibold">{{en?'New local skill':'新建本地技能'}}</h3>
          <input required maxlength="80" pattern="[\p{L}\p{N}_\-]+" v-model="name" data-testid="skill-name" :placeholder="en?'Name (letters, numbers, - or _)':'名称（中英文、数字、短横线或下划线）'"/>
          <input maxlength="300" v-model="description" :placeholder="en?'When to use (optional)':'适用场景（选填）'"/>
          <textarea required rows="7" maxlength="32000" v-model="body" data-testid="skill-body" :placeholder="en?'Rules in Markdown':'写下拆解方法、表达偏好、验收标准或好坏示例。支持 Markdown 正文。'"/>
          <span class="muted">{{desktop ? '~/.promptree/skills/'+(name||'…')+'/SKILL.md' : (en?'Saved in this browser':'保存到当前浏览器')}}</span>
          <div class="flex justify-end gap-2"><button type="button" class="action" @click="writing=false">{{en?'Cancel':'取消'}}</button><button data-testid="skill-save" class="action primary" :disabled="!body.trim() || !name.trim() || saving || busy">{{en?'Save & enable':'保存并启用'}}</button></div>
        </form>
        <template v-else-if="current">
          <div class="flex items-center gap-3">
            <h3 class="font-semibold text-[15px] min-w-0 mr-auto">{{current.name}}</h3>
            <button data-testid="skill-toggle" class="action shrink-0" :class="{primary:!enabled(current)}" :disabled="!current.content || busy" @click="toggle(current)">{{enabled(current)? (en?'Disable':'停用'):(en?'Enable':'启用')}}</button>
          </div>
          <p class="mt-2">{{current.description}}</p>
          <p class="muted my-3">{{current.folder && current.id.startsWith('local:') ? [current.folder,...(current.aliases ?? [])].map(path=>'~/'+path+'/SKILL.md').join(' · ')+' · ' : ''}}{{current.content.length.toLocaleString()}} {{en?'characters':'字符'}}</p>
          <div data-testid="skill-content" class="whitespace-pre-wrap leading-6 border-t border-[var(--border-hairline)] pt-3">{{current.content}}</div>
        </template>
        <p v-else class="muted">{{en?'No matching skills':'没有匹配的技能'}}</p>
      </section>
    </div>
    <footer class="px-5 py-4">
      <p v-if="notice" role="alert" class="text-amber-600 mb-2">{{notice}}</p>
      <p class="muted">{{en?'Applies across drafts. AI requests, including automatic edits, send relevant built-in sections and enabled local skill text to the model. No scripts run.':'选择对所有草稿生效。拆分和润色（含自动润色）会发送适用的内置规则和已启用的本地技能正文。不会运行脚本。'}} </p>
      <div class="flex items-center gap-2 mt-3">
        <template v-if="activeSession.scenario==='idea' && activeSession.tree.length && activeSession.rawInput.trim() && !writing">
          <span class="muted mr-auto">{{en?'Remap the original idea and attached files in a new draft.':'用原始想法和当前附件另建草稿，保留原图。'}}</span>
          <button data-testid="skill-retry" class="action border border-[var(--border-strong)]" :disabled="busy||isDecomposing||!!expandingNodeId" @click="retry">{{hasValidModelConfig()?(en?'Remap as new':'另建并重新拆分'):(en?'Set up API':'配置 API')}}</button>
        </template>
        <button data-testid="skill-done" class="action primary" :class="{'ml-auto':writing||!activeSession.tree.length||activeSession.scenario!=='idea'}" @click="dialog?.close()">{{en?'Done':'完成'}}</button>
      </div>
    </footer>
  </dialog>
</template>

<style scoped>
.skills{width:min(840px,96vw);margin:auto;color:var(--text-primary);background:var(--bg-surface);border:1px solid var(--border-hairline);border-radius:16px;box-shadow:0 18px 80px #0002;font-size:13px}
.skills::backdrop{background:#10151d55}
.workspace{display:grid;grid-template-columns:34% 1fr;height:min(470px,58vh);border-block:1px solid var(--border-hairline)}
aside{background:var(--bg-canvas);border-right:1px solid var(--border-hairline)}
.muted{font-size:12px;color:var(--text-secondary)}
.row,.action{display:flex;align-items:center;gap:7px;padding:0 9px;border-radius:8px}
.action{min-height:31px;white-space:nowrap;font-size:12px}
.row:hover,.action:hover{background:var(--bg-subtle)}
.row.chosen{background:var(--accent-cheap-soft);color:var(--accent-cheap)}
.action.primary{background:#047857;color:white;padding-inline:15px}
.action.primary:hover{background:#065f46}
input[type=checkbox]{accent-color:#047857;cursor:pointer}
input:not([type=checkbox]):not([type=file]),textarea{background:var(--bg-surface);color:inherit;border:1px solid var(--border-strong);border-radius:8px;padding:7px 9px;width:100%}
button:disabled{opacity:.5}
@media(max-width:640px){.workspace{grid-template-columns:1fr;grid-template-rows:40% 60%}footer>div{flex-wrap:wrap}}
</style>
