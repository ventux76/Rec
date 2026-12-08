' Avvia Rec senza finestre di console. Doppio clic su questo file per aprire l'app.
' Al primo avvio su un nuovo PC installa da solo i componenti necessari (serve Node.js).
Option Explicit
Dim sh, fso, dir, exe, ffmpeg, extra, i

Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir
exe = dir & "\node_modules\electron\dist\electron.exe"
ffmpeg = dir & "\node_modules\ffmpeg-static\ffmpeg.exe"

If Not fso.FileExists(exe) Or Not fso.FileExists(ffmpeg) Then
  sh.Run "cmd /c title Rec - installazione componenti & npm install --no-fund --no-audit", 1, True
End If

If Not fso.FileExists(exe) Then
  MsgBox "Non riesco a installare i componenti di Rec." & vbCrLf & _
         "Controlla che Node.js sia installato (https://nodejs.org) e riprova.", vbExclamation, "Rec"
  WScript.Quit 1
End If

extra = ""
For i = 0 To WScript.Arguments.Count - 1
  extra = extra & " " & WScript.Arguments(i)
Next

sh.Run """" & exe & """ """ & dir & """" & extra, 1, False
