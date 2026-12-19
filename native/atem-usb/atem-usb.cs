// Pomocnik: sterowanie ATEM po USB przez SDK Blackmagic (BMDSwitcherAPI — instaluje się z ATEM Software Control;
// sam program nie musi być uruchomiony). Bez plików SDK w projekcie: biblioteka typów jest wczytywana z zainstalowanej DLL
// i zamieniana na typy .NET w locie, a metody wołane przez refleksję — dzięki temu nie trzeba znać GUID-ów na sztywno.
//
// Użycie (wynik zawsze jako jedna linia JSON na stdout):
//   atem-usb.exe probe              — co SDK oferuje (DLL, interfejsy, metody łączenia i sterowania kamerą)
//   atem-usb.exe af <wejście>       — autofocus kamery Blackmagic na danym wejściu ATEM (1–8)
//   atem-usb.exe af <wejście> <adres> — jak wyżej, z podanym adresem do ConnectTo (np. do prób)
//
// Kompilacja (.NET Framework 4, jest w każdym Windows 10/11):
//   C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe -nologo -platform:x64 -out:atem-usb.exe atem-usb.cs
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using System.Reflection.Emit;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32;

static class AtemUsb
{
    [DllImport("oleaut32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
    static extern void LoadTypeLibEx(string file, int regKind, [MarshalAs(UnmanagedType.Interface)] out object typeLib);

    class Sink : ITypeLibImporterNotifySink
    {
        public void ReportEvent(ImporterEventKind k, int code, string msg) { }
        public Assembly ResolveRef(object typeLib) { return null; }
    }

    static readonly List<string> log = new List<string>();
    static string Esc(string s) { return (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", " ").Replace("\n", " "); }
    static void Out(bool ok, string error, string extra)
    {
        var sb = new StringBuilder("{\"ok\":" + (ok ? "true" : "false"));
        if (error != null) sb.Append(",\"error\":\"" + Esc(error) + "\"");
        if (extra != null) sb.Append("," + extra);
        sb.Append(",\"log\":[" + string.Join(",", log.Select(l => "\"" + Esc(l) + "\"")) + "]}");
        Console.WriteLine(sb.ToString());
    }

    // Gdzie jest BMDSwitcherAPI64.dll: rejestr (zarejestrowana klasa COM / biblioteka typów), potem typowe katalogi.
    static string FindDll()
    {
        var cands = new List<string>();
        try
        {
            using (var tl = Registry.ClassesRoot.OpenSubKey("TypeLib"))
                if (tl != null)
                    foreach (var id in tl.GetSubKeyNames())
                        using (var k = tl.OpenSubKey(id))
                        {
                            if (k == null) continue;
                            foreach (var ver in k.GetSubKeyNames())
                                using (var v = k.OpenSubKey(ver))
                                {
                                    var name = (v == null ? null : v.GetValue("") as string) ?? "";
                                    if (name.IndexOf("Switcher", StringComparison.OrdinalIgnoreCase) < 0) continue;
                                    foreach (var p in new[] { "0\\win64", "0\\win32" })
                                        using (var w = v.OpenSubKey(p)) { var f = w == null ? null : w.GetValue("") as string; if (!string.IsNullOrEmpty(f)) cands.Add(f); }
                                }
                        }
        }
        catch (Exception e) { log.Add("rejestr: " + e.Message); }
        foreach (var root in new[] { Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86), Environment.GetFolderPath(Environment.SpecialFolder.CommonProgramFiles), Environment.SystemDirectory })
        {
            if (string.IsNullOrEmpty(root) || !Directory.Exists(root)) continue;
            var bmd = Path.Combine(root, "Blackmagic Design");
            try { if (Directory.Exists(bmd)) cands.AddRange(Directory.GetFiles(bmd, "BMDSwitcherAPI*.dll", SearchOption.AllDirectories)); } catch { }
            var sys = Path.Combine(root, "BMDSwitcherAPI64.dll"); if (File.Exists(sys)) cands.Add(sys);
        }
        foreach (var c in cands) log.Add("kandydat: " + c);
        return cands.Where(File.Exists).OrderByDescending(c => c.Contains("64")).FirstOrDefault();
    }

    static Assembly Import(string dll)
    {
        object lib;
        LoadTypeLibEx(dll, 2 /* REGKIND_NONE */, out lib);
        var dir = Path.Combine(Path.GetTempPath(), "kns-atem-usb"); Directory.CreateDirectory(dir);
        var file = "BMDSwitcherInterop.dll";
        var ab = new TypeLibConverter().ConvertTypeLibToAssembly(lib, Path.Combine(dir, file), TypeLibImporterFlags.None, new Sink(), null, null, "BMDSwitcherInterop", null);
        return ab;
    }

    static Type Find(Assembly a, Func<Type, bool> f) { return a.GetTypes().FirstOrDefault(f); }

    // Łączenie: ConnectTo(adres, out switcher, out powód). Dla USB adres nie jest znany z dokumentacji — próbujemy kolejno.
    static object Connect(Assembly a, string address)
    {
        var cls = Find(a, t => t.IsClass && t.Name.StartsWith("CBMDSwitcherDiscovery"));
        if (cls == null) throw new Exception("SDK bez klasy CBMDSwitcherDiscovery");
        var disc = Activator.CreateInstance(cls);
        var itf = Find(a, t => t.IsInterface && t.Name == "IBMDSwitcherDiscovery");
        var m = itf.GetMethods().FirstOrDefault(x => x.Name == "ConnectTo");
        if (m == null) throw new Exception("brak ConnectTo");
        var tries = address != null ? new[] { address } : new[] { "", "usb", "USB", "127.0.0.1", "192.168.10.240" };
        foreach (var addr in tries)
        {
            var args = new object[m.GetParameters().Length]; args[0] = addr;
            try
            {
                m.Invoke(disc, args);
                if (args.Length > 1 && args[1] != null) { log.Add("połączono, adres: \"" + addr + "\""); return args[1]; }
                log.Add("adres \"" + addr + "\": brak przełącznika" + (args.Length > 2 ? " (" + args[2] + ")" : ""));
            }
            catch (TargetInvocationException e) { log.Add("adres \"" + addr + "\": " + (e.InnerException ?? e).Message + (args.Length > 2 && args[2] != null ? " (" + args[2] + ")" : "")); }
        }
        throw new Exception("nie udało się połączyć z ATEM (USB) — szczegóły w log");
    }

    static string Methods(Type t) { return t == null ? "brak" : string.Join("; ", t.GetMethods().Select(m => m.Name + "(" + string.Join(", ", m.GetParameters().Select(p => p.ParameterType.Name + " " + p.Name)) + ")")); }

    // Autofocus: kategoria 0 (obiektyw), parametr 1 (autofocus, polecenie bez wartości). W SDK — IBMDSwitcherCameraControl;
    // polecenie „void” wysyłamy przez SetFlags z pustą listą (tak samo jak w protokole sieciowym: typ 0, 0 wartości).
    static void Autofocus(Assembly a, object sw, uint input)
    {
        var cc = Find(a, t => t.IsInterface && t.Name == "IBMDSwitcherCameraControl");
        if (cc == null) throw new Exception("SDK bez IBMDSwitcherCameraControl");
        log.Add("IBMDSwitcherCameraControl: " + Methods(cc));
        var names = new[] { "SetFlags", "SetInt8s", "SetInt16s", "SetInt32s" };
        Exception last = null;
        foreach (var n in names)
        {
            var m = cc.GetMethods().FirstOrDefault(x => x.Name == n);
            if (m == null) continue;
            var ps = m.GetParameters();
            var args = new object[ps.Length];
            // (destination, category, parameter, count, values) — reszta domyślna
            for (int i = 0; i < ps.Length; i++)
            {
                var pt = ps[i].ParameterType.IsByRef ? ps[i].ParameterType.GetElementType() : ps[i].ParameterType;
                args[i] = pt.IsValueType ? Activator.CreateInstance(pt) : null;
            }
            args[0] = Convert.ChangeType(input, ps[0].ParameterType.IsByRef ? ps[0].ParameterType.GetElementType() : ps[0].ParameterType);
            if (ps.Length > 1) args[1] = Convert.ChangeType(0u, ps[1].ParameterType);
            if (ps.Length > 2) args[2] = Convert.ChangeType(1u, ps[2].ParameterType);
            try { m.Invoke(sw, args); log.Add("wysłano autofocus przez " + n); return; }
            catch (Exception e) { last = e is TargetInvocationException && e.InnerException != null ? e.InnerException : e; log.Add(n + ": " + last.Message); }
        }
        throw new Exception("autofocus nie przeszedł: " + (last == null ? "brak metod" : last.Message));
    }

    static int Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        var mode = args.Length > 0 ? args[0] : "probe";
        try
        {
            var dll = FindDll();
            if (dll == null) { Out(false, "Nie znaleziono SDK ATEM — zainstaluj ATEM Software Control (Blackmagic).", null); return 2; }
            log.Add("SDK: " + dll);
            var a = Import(dll);
            if (mode == "probe")
            {
                var disc = Find(a, t => t.IsInterface && t.Name == "IBMDSwitcherDiscovery");
                log.Add("IBMDSwitcherDiscovery: " + Methods(disc));
                log.Add("IBMDSwitcherCameraControl: " + Methods(Find(a, t => t.IsInterface && t.Name == "IBMDSwitcherCameraControl")));
                log.Add("klasy: " + string.Join(", ", a.GetTypes().Where(t => t.IsClass).Select(t => t.Name)));
                string name = null;
                try
                {
                    var sw = Connect(a, args.Length > 1 ? args[1] : null);
                    var isw = Find(a, t => t.IsInterface && t.Name == "IBMDSwitcher");
                    var gp = isw == null ? null : isw.GetMethods().FirstOrDefault(x => x.Name == "GetProductName");
                    if (gp != null) { var pa = new object[gp.GetParameters().Length]; gp.Invoke(sw, pa); name = pa.Length > 0 ? pa[0] as string : null; }
                    log.Add("mikser: " + name);
                }
                catch (Exception e) { log.Add("łączenie: " + e.Message); }
                Out(name != null, name == null ? "SDK jest, ale połączenie po USB się nie udało" : null, "\"product\":\"" + Esc(name) + "\"");
                return name != null ? 0 : 1;
            }
            if (mode == "af")
            {
                uint input = args.Length > 1 ? uint.Parse(args[1]) : 1;
                var sw = Connect(a, args.Length > 2 ? args[2] : null);
                Autofocus(a, sw, input);
                Out(true, null, "\"input\":" + input);
                return 0;
            }
            Out(false, "nieznany tryb: " + mode, null); return 2;
        }
        catch (Exception e)
        {
            var inner = e is TargetInvocationException && e.InnerException != null ? e.InnerException : e;
            Out(false, inner.Message, null); return 1;
        }
    }
}
