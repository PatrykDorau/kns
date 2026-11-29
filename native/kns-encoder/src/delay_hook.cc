// Moduł N-API linkuje do „node.exe”; w Electronie funkcje N-API są w electron.exe (albo w KNS.exe po spakowaniu).
// Przy opóźnionym ładowaniu podmieniamy „node.exe” na proces, w którym moduł działa (tak samo robi node-gyp).
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#include <delayimp.h>
#include <string.h>

static FARPROC WINAPI load_hook(unsigned event, DelayLoadInfo* info) {
  if (event != dliNotePreLoadLibrary) return NULL;
  if (_stricmp(info->szDll, "node.exe") != 0) return NULL;
  return (FARPROC)GetModuleHandle(NULL);
}
extern "C" const PfnDliHook __pfnDliNotifyHook2 = load_hook;
