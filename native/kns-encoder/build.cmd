@echo off
rem Budowanie natywnego kodera bez node-gyp (bez Pythona): MSVC + nagłówki N-API (node-api-headers) + node-addon-api.
rem Wynik: native\kns-encoder\build\kns_encoder.node. Uruchom: native\kns-encoder\build.cmd
setlocal
set "ROOT=%~dp0"
set "NM=%ROOT%..\..\node_modules"
if defined VSINSTALL goto have
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
"%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath > "%TEMP%\kns-vs.txt"
set /p VSINSTALL=<"%TEMP%\kns-vs.txt"
:have
call "%VSINSTALL%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
if not exist "%ROOT%build" mkdir "%ROOT%build"
cd /d "%ROOT%build"
lib /nologo /def:"%NM%\node-api-headers\def\node_api.def" /name:node.exe /machine:x64 /out:node_api.lib >nul || exit /b 1
cl /nologo /O2 /MT /EHsc /std:c++17 /W3 /utf-8 /LD ^
  /DNAPI_VERSION=8 /DNAPI_DISABLE_CPP_EXCEPTIONS /DUNICODE /D_UNICODE /DWIN32_LEAN_AND_MEAN /DNOMINMAX /DBUILDING_NODE_EXTENSION ^
  /I"%NM%\node-api-headers\include" /I"%NM%\node-addon-api" ^
  "%ROOT%src\encoder.cc" "%ROOT%src\delay_hook.cc" ^
  /Fe:kns_encoder.node ^
  /link /DLL /DELAYLOAD:node.exe node_api.lib delayimp.lib d3d11.lib dxgi.lib mfplat.lib mfuuid.lib mf.lib strmiids.lib ole32.lib oleaut32.lib || exit /b 1
echo OK: %ROOT%build\kns_encoder.node
