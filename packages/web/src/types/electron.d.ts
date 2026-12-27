import type {
  HttpProxyRequest,
  WorkspaceContext,
} from '@promptree/core';

type SkillFile = { id: string; folder: string; aliases?: string[]; raw: string };
export type QuickSelection = { id: number; text: string; target: string; writable: boolean };

export interface PromptreeDesktopBridge {
  isElectron: boolean;
  platform: string;
  quickEnable(enabled: boolean): Promise<boolean>;
  quickDismiss(id: number): Promise<void>;
  quickReplace(id: number, text: string): Promise<boolean>;
  onQuickShow(cb: (selection: QuickSelection) => void): () => void;
  watchProject(root: string): Promise<void>;
  forgetProject(): Promise<void>;
  onProjectChange(cb: (root: string) => void): () => void;
  loadLocalSkills(): Promise<{files: SkillFile[]; skipped: number}>;
  saveCustomSkill(input: {name:string; description:string; content:string}): Promise<SkillFile>;
  pickWorkspace: () => Promise<WorkspaceContext | null>;
  rescanWorkspace: (rootPath: string) => Promise<WorkspaceContext | null>;
  readWorkspaceFile: (rootPath: string, relativePath: string) => Promise<string | null>;
  httpRequest: (req: HttpProxyRequest) => Promise<{ status: number; text: string }>;
  httpStreamStart: (streamId: string, req: HttpProxyRequest) => Promise<void>;
  httpStreamAbort: (streamId: string) => void;
  onHttpStreamLine: (
    cb: (payload: { streamId: string; line: string }) => void
  ) => () => void;
  onHttpStreamEnd: (
    cb: (payload: { streamId: string; error?: string }) => void
  ) => () => void;
  copyText: (text: string) => Promise<void>;

}

declare global {
  interface Window {
    promptree?: PromptreeDesktopBridge;
  }
}

export {};
