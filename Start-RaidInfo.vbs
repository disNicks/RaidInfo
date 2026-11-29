Option Explicit
Dim shell, files, root, node, candidate, command, item, code
Set shell = CreateObject("WScript.Shell")
Set files = CreateObject("Scripting.FileSystemObject")
root = files.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = root
node = root & "\runtime\node.exe"
If Not files.FileExists(node) Then
  node = ""
  For Each item In Split(shell.ExpandEnvironmentStrings("%PATH%"), ";")
    candidate = Replace(item, Chr(34), "") & "\node.exe"
    If files.FileExists(candidate) Then
      node = candidate
      Exit For
    End If
  Next
End If
If node = "" Then
  candidate = shell.ExpandEnvironmentStrings("%USERPROFILE%") & "\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
  If files.FileExists(candidate) Then node = candidate
End If
If node = "" Then
  MsgBox "Node.js is missing. Extract the whole RaidInfo folder, including runtime.", vbCritical, "RaidInfo"
  WScript.Quit 1
End If
command = Chr(34) & node & Chr(34) & " " & Chr(34) & root & "\launch.mjs" & Chr(34) & " --background"
For Each item In WScript.Arguments
  If item = "--no-open" Then command = command & " --no-open"
Next
On Error Resume Next
code = shell.Run(command, 0, True)
If Err.Number <> 0 Then
  MsgBox Err.Description, vbCritical, "RaidInfo"
  WScript.Quit 1
End If
On Error GoTo 0
If code <> 0 Then MsgBox "RaidInfo could not start. See .local\startup.log and .local\background.log.", vbCritical, "RaidInfo"
WScript.Quit code
