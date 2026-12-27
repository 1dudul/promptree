// Exercise the exact PowerShell helper against an in-memory AutomationElement stand-in.
// The test never calls FocusedElement, a clipboard API or any external editing/typing command.
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {join} from 'node:path';
if (process.platform!=='win32') process.exit(0);
const source = readFileSync(new URL('../src/selection.ts',import.meta.url),'utf8').split(String.fromCharCode(96))[1];
const mock = String.raw`
$global:initialText = 'ABC' + [char]0x4e2d + [char]0x6587 + 'XYZ'
$global:fixtureValue = [pscustomobject]@{Current=@{Value=$global:initialText;IsReadOnly=($env:CASE -eq 'readonly')}}
$global:fixtureValue | Add-Member ScriptMethod SetValue {
  param([string]$value)
  $this.Current.Value = $value
  [Console]::WriteLine((ConvertTo-Json -Compress -InputObject @{write=$value}))
}
$global:prefix = [pscustomobject]@{}
$global:prefix | Add-Member ScriptMethod GetText { return 'ABC' }
$global:prefix | Add-Member ScriptMethod MoveEndpointByRange { }
$global:range = [pscustomobject]@{}
$global:range | Add-Member ScriptMethod GetText {return $global:initialText.Substring(3,2)}
$global:document = [pscustomobject]@{}
$global:document | Add-Member ScriptMethod GetText {return $global:initialText}
$global:document | Add-Member ScriptMethod Clone {return $global:prefix}
$global:pattern = [pscustomobject]@{DocumentRange=$global:document}
$global:pattern | Add-Member ScriptMethod GetSelection {return ,@($global:range)}
$global:element = [pscustomobject]@{Current=@{
  IsEnabled=$true;IsPassword=($env:CASE -eq 'password');IsOffscreen=$false;HasKeyboardFocus=$true;
  ControlType=[Windows.Automation.ControlType]::Edit;ProcessId=$PID
}}
$global:counter = 0
$global:element | Add-Member ScriptMethod GetRuntimeId {
  $global:counter++
  if ($global:counter -gt 1) {
    if ($env:CASE -eq 'other') {return @(3,7)}
    if ($env:CASE -eq 'stale') {$global:fixtureValue.Current.Value = 'different'}
  }
  return @(2,7)
}
$global:element | Add-Member ScriptMethod GetCurrentPattern {
  param($pattern)
  if ($pattern -eq [Windows.Automation.TextPattern]::Pattern) {return $global:pattern}
  return $global:fixtureValue
}
$focused = $global:element
`;
const script = source.replace('$focused = [Windows.Automation.AutomationElement]::FocusedElement',mock);
assert.ok(script.includes('$focused = $global:element') && !script.includes('FocusedElement'));
const exe = join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
const replacement = '新段落 😀\n换行 $name "文本"';
for (const condition of ['password','readonly','other','stale','valid']) {
  const proc = spawnSync(exe,['-NoProfile','-NonInteractive','-NoLogo','-Command',script],{
    encoding:'utf8', env:{...process.env,CASE:condition}, input:JSON.stringify({replacement})+'\n',
    windowsHide:true,timeout:8000,
  });
  assert.equal(proc.status,0,proc.stderr);
  const lines = proc.stdout.trim().split(/\r?\n/).filter(Boolean);
  if (condition==='password') { assert.deepEqual(lines,[]); continue; }
  assert.ok(lines.length,condition+' '+proc.stderr);
  const result = JSON.parse(lines.shift());
  assert.equal(result.text,'中文');
  assert.equal(result.writable,condition!=='readonly');
  if(condition==='valid') {
    assert.deepEqual(JSON.parse(lines.shift()),{write:'ABC'+replacement+'XYZ'});
    assert.deepEqual(lines,['ok']);
  } else assert.deepEqual(lines,[]);
}
console.log('PASS Windows selection helper with mock UIA, password, read-only, stale target, stale text, Unicode replacement');
