import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const roots = ['.promptree/skills', '.prompt-mama/skills', '.codex/skills', '.agents/skills',
  '.claude/skills', '.gemini/skills', '.gemini/config/skills'];

// Accept only real folders under a fixed root. The renderer never supplies a path.
async function directory(home: string, relative: string, create = false) {
  let dir = home;
  for (const segment of relative.split('/')) {
    dir = join(dir, segment);
    if (create) await mkdir(dir, { mode: 0o700 }).catch(err => {
      if (err.code !== 'EEXIST') throw err;
    });
    if (!(await lstat(dir)).isDirectory()) throw Error('Invalid skill directory');
  }
  return dir;
}

function entry(folder: string, raw: string) {
  // Changed files require a fresh opt-in, even at the same path.
  const id = 'local:' + createHash('sha256').update(folder + '\0' + raw).digest('hex');
  return { id, folder, raw, aliases: [] as string[] };
}

export async function loadLocalSkills(home = homedir()) {
  const unique = new Map<string, ReturnType<typeof entry>>();
  let skipped = 0;
  let remaining = 8 * 1024 * 1024;
  for (const root of roots) {
    try {
      const dir = await directory(home, root);
      for (const item of await readdir(dir, { withFileTypes: true })) {
        if (!item.isDirectory() || item.name.startsWith('.')) continue;
        try {
          const path = join(dir, item.name, 'SKILL.md');
          const stat = await lstat(path);
          if (!stat.isFile() || stat.size > Math.min(remaining, 256 * 1024)) { skipped++; continue; }
          remaining -= stat.size;
          const skill = entry(root + '/' + item.name, await readFile(path, 'utf8'));
          const previous = unique.get(skill.raw);
          if (previous) previous.aliases.push(skill.folder);
          else unique.set(skill.raw, skill);
        } catch (err) { if ((err as NodeJS.ErrnoException).code !== 'ENOENT') skipped++; }
      }
    } catch (err) { if ((err as NodeJS.ErrnoException).code !== 'ENOENT') skipped++; }
  }
  return { files: [...unique.values()], skipped };
}

export async function saveCustomSkill(input: {name:string; description:string; content:string}, home = homedir()) {
  const { name, description, content } = input;
  if (typeof name !== 'string' || !/^[\p{L}\p{N}_-]{1,80}$/u.test(name) ||
      /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name) || typeof content !== 'string' ||
      !content.trim() || content.length > 32000 || typeof description !== 'string' || description.length > 300)
    throw Error('Invalid skill');
  const folder = roots[0] + '/' + name;
  const dir = await directory(home, folder, true);
  const raw = ['---', 'name: ' + name, 'description: ' + JSON.stringify(description), '---', '', content.trim(), ''].join('\n');
  await writeFile(join(dir, 'SKILL.md'), raw, { flag: 'wx', mode: 0o600 });
  return entry(folder, raw);
}
