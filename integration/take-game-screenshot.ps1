param([switch]$Check,[ValidateSet('auto','Pause','PrintScreen','F1','F2','F3','F4','F5','F6','F7','F8','F9','F10','F11','F12')][string]$ScreenshotKey='auto')
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false)
function Result($value){[Console]::WriteLine(($value|ConvertTo-Json -Compress))}
try {
  Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class RaidInfoScreenshotKey {
  [StructLayout(LayoutKind.Sequential)] public struct INPUT { public uint type; public UNION value; }
  [StructLayout(LayoutKind.Explicit)] public struct UNION {
    [FieldOffset(0)] public MOUSE mouse;
    [FieldOffset(0)] public KEYBOARD keyboard;
    [FieldOffset(0)] public HARDWARE hardware;
  }
  [StructLayout(LayoutKind.Sequential)] public struct MOUSE { public int dx,dy; public uint data,flags,time; public UIntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] public struct KEYBOARD { public ushort vk,scan; public uint flags,time; public UIntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] public struct HARDWARE { public uint message; public ushort low,high; }
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr window,out uint process);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int key);
  [DllImport("user32.dll")] private static extern uint MapVirtualKey(uint key,uint mapType);
  [DllImport("user32.dll",SetLastError=true)] private static extern uint SendInput(uint count,INPUT[] inputs,int size);
  public static bool ModifiersHeld(){foreach(int key in new[]{0x10,0x11,0x12,0x5B,0x5C})if((GetAsyncKeyState(key)&0x8000)!=0)return true;return false;}
  public static int InputSize(){return Marshal.SizeOf(typeof(INPUT));}
  public static uint PressScreenshotKey(IntPtr expectedWindow,ushort key){
    if(key!=0x13 && key!=0x2C && (key<0x70 || key>0x7B))return 0;
    if(GetForegroundWindow()!=expectedWindow || ModifiersHeld() || (GetAsyncKeyState(key)&0x8000)!=0)return 0;
    var input=new INPUT[1];uint extended=key==0x2C?1U:0U;
    input[0].type=1;input[0].value.keyboard=new KEYBOARD{vk=key,scan=(ushort)(key==0x13?0x45:key==0x2C?0x37:MapVirtualKey(key,0)),flags=extended,extra=(UIntPtr)0x52414944};
    uint down=SendInput(1,input,Marshal.SizeOf(typeof(INPUT)));
    System.Threading.Thread.Sleep(60);
    input[0].value.keyboard.flags=extended|2U;
    uint up=SendInput(1,input,Marshal.SizeOf(typeof(INPUT)));
    return down+up;
  }
}
'@
  $window=[RaidInfoScreenshotKey]::GetForegroundWindow()
  $gameProcessId=[uint32]0
  [void][RaidInfoScreenshotKey]::GetWindowThreadProcessId($window,[ref]$gameProcessId)
  $gameProcess=Get-Process -Id $gameProcessId -ErrorAction SilentlyContinue
  $foregroundGame=$null -ne $gameProcess -and $gameProcess.ProcessName -eq 'EscapeFromTarkov'
  if(-not $Check -and -not $foregroundGame){Result @{state='waiting-game'};exit}
  $settings=Join-Path ([Environment]::GetFolderPath('ApplicationData')) 'Battlestate Games/Escape from Tarkov/Settings/Control.ini'
  $control=Get-Content -LiteralPath $settings -Raw | ConvertFrom-Json
  function Find-ScreenshotBinding($value){
    if($null -eq $value){return}
    if($value -is [System.Array]){foreach($item in $value){Find-ScreenshotBinding $item};return}
    if($value -is [PSCustomObject]){
      if($value.keyName -eq 'MakeScreenshot'){return $value}
      foreach($property in $value.PSObject.Properties){if($property.Value -is [PSCustomObject] -or $property.Value -is [System.Array]){Find-ScreenshotBinding $property.Value}}
    }
  }
  $binding=@(Find-ScreenshotBinding $control) | Select-Object -First 1
  $keyNames=@{Pause='Pause';SysReq='PrintScreen';Print='PrintScreen';PrintScreen='PrintScreen'}
  for($number=1;$number -le 12;$number++){$keyNames[('F'+$number)]=('F'+$number)}
  $available=@($binding.variants | ForEach-Object { $keys=@($_.keyCode);if($keys.Count -eq 1 -and $keyNames.ContainsKey([string]$keys[0])){$keyNames[[string]$keys[0]]} } | Select-Object -Unique)
  $selectedKey=if($ScreenshotKey -eq 'auto'){$available | Select-Object -First 1}elseif($available -contains $ScreenshotKey){$ScreenshotKey}else{$null}
  $supported=$null -ne $binding -and $null -ne $selectedKey -and $binding.pressType -eq 'Press'
  $bindingKey=if($supported -and $selectedKey -eq 'PrintScreen'){'Print Screen'}elseif($supported){$selectedKey}else{$null}
  $actual=@($available | ForEach-Object {if($_ -eq 'PrintScreen'){'Print Screen'}else{$_}})
  $detail=if($supported){$null}elseif($available.Count -gt 0 -and $binding.pressType -ne 'Press'){'В EFT выберите тип нажатия «Нажатие» для скриншота'}elseif($available.Count -gt 0){'Выбранная клавиша не назначена для скриншота в EFT. В игре: '+($actual -join ', ')}else{'Назначьте скриншот в EFT на одну клавишу Pause, Print Screen или F1-F12'}
  if($Check){Result @{state='checked';supportedBinding=$supported;bindingKey=$bindingKey;selectedKey=$ScreenshotKey;actualBindings=$actual;detail=$detail;foregroundGame=$foregroundGame;inputSize=[RaidInfoScreenshotKey]::InputSize()};exit}
  if(-not $supported){Result @{state='unsupported-binding';detail=$detail};exit}
  $virtualKey=if($selectedKey -eq 'Pause'){0x13}elseif($selectedKey -eq 'PrintScreen'){0x2C}else{0x70+[int]$selectedKey.Substring(1)-1}
  if([RaidInfoScreenshotKey]::ModifiersHeld() -or ([RaidInfoScreenshotKey]::GetAsyncKeyState($virtualKey) -band 0x8000) -ne 0){Result @{state='modifiers-held'};exit}
  if([RaidInfoScreenshotKey]::GetForegroundWindow() -ne $window){Result @{state='focus-changed'};exit}
  $sent=[RaidInfoScreenshotKey]::PressScreenshotKey($window,[uint16]$virtualKey)
  if($sent -eq 2){Result @{state='requested';bindingKey=$bindingKey}}else{Result @{state='input-error';detail='Windows не передала клавишу игровому окну'}}
}catch {Result @{state='input-error';detail=$_.Exception.Message}}
