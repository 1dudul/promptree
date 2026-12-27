import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

export interface Selection {
  text: string;
  target: string;
  replace?: (replacement: string) => Promise<boolean>;
  close: () => void;
}

// One UI Automation helper per explicit shortcut. Never borrow the clipboard or
// synthesize keyboard input. Keep the live element and surrounding text inside
// the helper. Its only input is a single JSON value, never command text.
const windowsSelection = String.raw`
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
[Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
function Read-Range($element) {
  $current = $element.Current
  if (!$current.IsEnabled -or $current.IsPassword -or $current.IsOffscreen) { return }
  $pattern = $element.GetCurrentPattern([Windows.Automation.TextPattern]::Pattern)
  $ranges = $pattern.GetSelection()
  if ($ranges.Length -ne 1) { return }
  $selected = $ranges[0].GetText(16001)
  if ([string]::IsNullOrWhiteSpace($selected) -or $selected.Length -gt 16000) { return }
  $state = @{text=$selected; writable=$false}
  if ($current.ControlType -ne [Windows.Automation.ControlType]::Edit) { return $state }
  try {
    $value = $element.GetCurrentPattern([Windows.Automation.ValuePattern]::Pattern)
    if ($value.Current.IsReadOnly) { return $state }
    $document = $pattern.DocumentRange
    $all = $document.GetText(32769)
    if ($all.Length -gt 32768 -or !$all.Equals($value.Current.Value)) { return $state }
    $prefix = $document.Clone()
    $prefix.MoveEndpointByRange([Windows.Automation.Text.TextPatternRangeEndpoint]::End, $ranges[0], [Windows.Automation.Text.TextPatternRangeEndpoint]::Start)
    $start = $prefix.GetText(-1).Length
    if (!$all.Substring($start,$selected.Length).Equals($selected)) { return $state }
    $state = @{text=$selected; writable=$true; start=$start; all=$all; value=$value}
  } catch { }
  return $state
}
try {
  $focused = [Windows.Automation.AutomationElement]::FocusedElement
  if (!$focused.Current.HasKeyboardFocus) { exit }
  $processId = $focused.Current.ProcessId
  $target = [Diagnostics.Process]::GetProcessById($processId).ProcessName
  $identity = $focused.GetRuntimeId() -join ','
  $initial = Read-Range $focused
  if (!$initial -or !$focused.Current.HasKeyboardFocus) { exit }
  $canWrite = $initial.writable -and $identity.Length -gt 0
  $result = @{text=$initial.text; target=$target; writable=$canWrite}
  [Console]::WriteLine((ConvertTo-Json -InputObject $result -Compress))
  if (!$canWrite) { exit }
  $inputLine = [Console]::ReadLine()
  if (!$inputLine) { exit }
  $replacement = (ConvertFrom-Json -InputObject $inputLine).replacement
  if ($replacement -isnot [string] -or [string]::IsNullOrWhiteSpace($replacement) -or $replacement.Length -gt 16000) { exit }
  if ($focused.Current.ProcessId -ne $processId -or ($focused.GetRuntimeId() -join ',') -ne $identity) { exit }
  $now = Read-Range $focused
  if (!$now.writable -or !$now.all.Equals($initial.all) -or !$now.text.Equals($initial.text) -or $now.start -ne $initial.start) { exit }
  $updated = $now.all.Remove($now.start, $now.text.Length).Insert($now.start, $replacement)
  $now.value.SetValue($updated)
  if ($updated.Equals($now.value.Current.Value)) {
    try { $focused.SetFocus() } catch { }
    [Console]::WriteLine('ok')
  }
} catch { exit }
`;

export async function readSelection(): Promise<Selection | undefined> {
  if (process.platform !== 'win32') return;
  const exe = join(process.env.SystemRoot || 'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
  const proc = spawn(exe, ['-NoProfile','-NonInteractive','-NoLogo','-Command',windowsSelection], {
    windowsHide:true, stdio:['pipe','pipe','ignore'],
  });
  const lines = createInterface({input:proc.stdout,crlfDelay:Infinity});
  let timeout: NodeJS.Timeout;
  function close() {
    clearTimeout(timeout);
    if (proc.exitCode === null && !proc.killed) proc.kill();
  }
  proc.on('error',close);
  proc.stdin.on('error',close);
  proc.once('close',() => clearTimeout(timeout));
  const nextLine = (ms: number) => new Promise<string>(resolve => {
    clearTimeout(timeout);
    const finish = (line = '') => {
      clearTimeout(timeout);
      lines.off('line',finish);
      lines.off('close',ended);
      resolve(line);
    };
    const ended = () => finish();
    timeout = setTimeout(() => { close(); ended(); },ms);
    lines.once('line',finish);
    lines.once('close',ended);
  });
  try {
    const {text,target,writable} = JSON.parse(await nextLine(3500));
    if (typeof text !== 'string' || !text.trim() || text.length>16000 || typeof target !== 'string') {
      close();
      return;
    }
    if (!writable) { close(); return {text,target,close}; }
    timeout = setTimeout(close,180000);
    return {text,target,close,async replace(replacement) {
      if (proc.killed || !proc.stdin.writable || proc.exitCode !== null) return false;
      const response = nextLine(4000);
      proc.stdin.end(JSON.stringify({replacement}) + '\n');
      return (await response) === 'ok';
    }};
  } catch { close(); return; }
}
