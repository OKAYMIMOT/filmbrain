Set WshShell = CreateObject("WScript.Shell")
WshShell.CurrentDirectory = "C:\Users\miles\filmbrain"
WshShell.Run "cmd /c npm start", 0, False
