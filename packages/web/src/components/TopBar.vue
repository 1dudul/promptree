<script setup lang="ts">
import { ref } from 'vue';
import { outputLanguage } from '@promptree/core';
import SkillDialog from './SkillDialog.vue';
import { activeSkills } from '@/composables/useSkills';
import {
  BookOpen,
  Languages,
  Plus,
  Folder,
  Copy,
  FileText,
  Moon,
  PanelLeft,
  Settings,
  Sun,
} from 'lucide-vue-next';
import { useSettings } from '@/composables/useSettings';
import { useSession } from '@/composables/useSession';
import { useWorkspace } from '@/composables/useWorkspace';
import { useI18n } from '@/composables/useI18n';

defineProps<{
  sidebarOpen: boolean;
}>();

const emit = defineEmits<{
  (e: 'toggle-sidebar'): void;
  (e: 'open-settings', tab?: 'api' | 'limits' | 'general'): void;
  (e: 'open-workspace'): void;
  (e: 'create'): void;
  (e: 'preview'): void;
}>();

const skills = ref<InstanceType<typeof SkillDialog>>();
const { settings, toggleTheme } = useSettings();
const { workspace } = useWorkspace();
const { locale, toggleLocale, t } = useI18n();

const { activeSession, resolvedFinalPrompt, copyFinalPrompt } = useSession();
function chooseLanguage(event:Event) {
  const draft=activeSession.value;
  draft.outputLanguage=outputLanguage((event.target as HTMLSelectElement).value);
  draft.updatedAt=Date.now();
  if (draft.tree.length) emit('preview');
}
</script>

<template>
  <header
    class="py-2 shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 flex items-center justify-between gap-3 select-none app-drag"
  >
    <!-- Left -->
    <div class="flex items-center gap-0 sm:gap-1.5 min-w-0 app-no-drag">
      <button
        type="button"
        class="h-7 w-7 rounded-md flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
        :title="sidebarOpen ? t('topbar.collapseHistory') : t('topbar.history')"
        @click="emit('toggle-sidebar')"
      >
        <PanelLeft class="w-4 h-4" />
      </button>

      <span class="hidden min-[440px]:inline text-[13.5px] font-semibold tracking-tight text-[var(--text-primary)] px-1 whitespace-nowrap">
        promptree
      </span>

      <template v-if="activeSession.tree.length">
        <span class="hidden sm:inline text-[var(--border-strong)]">/</span>
        <span class="hidden sm:block max-w-[24vw] text-xs text-[var(--text-secondary)] truncate" :title="activeSession.title">{{ activeSession.title }}</span>
        <button v-if="activeSession.project || workspace" :title="t('topbar.workspaceTitle')" class="p-1" @click="emit('open-workspace')"><Folder class="size-4"/></button>
      </template>

      <button data-testid="new" class="flex shrink-0 items-center gap-1 text-xs px-2 py-1 rounded-md hover:bg-[var(--bg-subtle)]" @click="emit('create')">
        <Plus class="size-4"/>{{ locale === 'zh' ? '新建' : 'New' }}
      </button>
    </div>

    <div class="flex items-center gap-1 app-no-drag shrink-0">
      <label v-if="activeSession.scenario!=='project'" class="relative flex items-center gap-1 h-8 rounded-lg px-1.5 text-xs hover:bg-[var(--bg-subtle)]"
        :title="locale==='zh'?'提示词语言 · 生成或润色时生效':'Prompt language for generation and polishing'">
        <Languages class="size-4 pointer-events-none"/>
        <span class="sr-only">{{locale==='zh'?'提示词语言':'Prompt language'}}</span>
        <select class="cursor-pointer bg-transparent max-[740px]:absolute max-[740px]:inset-0 max-[740px]:w-full max-[740px]:opacity-0" data-testid="output-language"
          :value="activeSession.outputLanguage ?? ''" @change="chooseLanguage">
          <option value="">{{locale==='zh'?'跟随原文':'Match source'}}</option>
          <option value="zh">中文</option>
          <option value="en">English</option>
          <option value="both">{{locale==='zh'?'中英双语':'中文 + English'}}</option>
        </select>
      </label>
      <button data-testid="skills" class="flex items-center gap-1.5 rounded-lg px-2 h-8 hover:bg-[var(--bg-subtle)] text-xs" :title="activeSkills.map(s=>s.name).join(' · ') || 'Skills'" @click="skills?.open()">
        <BookOpen class="size-4"/> <span class="hidden sm:inline">Skills</span> <span class="font-medium text-emerald-700 dark:text-emerald-400">{{activeSkills.length}}</span>
      </button>
      <template v-if="activeSession.tree.length">
        <button data-testid="preview" class="flex items-center gap-1.5 rounded-lg px-2 h-8 hover:bg-[var(--bg-subtle)] text-xs" @click="emit('preview')">
          <FileText class="size-4"/>{{ locale === 'zh' ? '预览' : 'Preview' }}
        </button>
        <button data-testid="copy-prompt" class="flex items-center gap-1.5 rounded-lg px-3 h-8 text-xs bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white" :disabled="!resolvedFinalPrompt.trim()" @click="copyFinalPrompt">
          <Copy class="size-3.5"/><span class="hidden sm:inline">{{ locale === 'zh' ? '复制提示词' : 'Copy prompt' }}</span><span class="sm:hidden">{{ locale === 'zh' ? '复制' : 'Copy' }}</span>
        </button>
        <span class="mx-1 h-4 w-px bg-[var(--border-strong)]"/>
      </template>
      <button
        type="button"
        class="h-7 px-1.5 rounded-md font-mono text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
        :title="t('topbar.switchLang')"
        @click="toggleLocale"
      >
        {{ locale === 'zh' ? 'EN' : '中' }}
      </button>

      <button
        type="button"
        class="h-7 w-7 rounded-md flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
        :title="settings.theme === 'dark' ? t('topbar.lightMode') : t('topbar.darkMode')"
        @click="toggleTheme"
      >
        <Sun v-if="settings.theme === 'dark'" class="w-3.5 h-3.5" />
        <Moon v-else class="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        class="h-7 w-7 rounded-md flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors"
        :title="t('topbar.settings')"
        @click="emit('open-settings', 'api')"
      >
        <Settings class="w-3.5 h-3.5" />
      </button>
    </div>
  </header>
  <SkillDialog ref="skills" @setup="emit('open-settings', 'api')"/>
</template>
