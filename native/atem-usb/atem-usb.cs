// Pomocnik: sterowanie ATEM po USB przez SDK Blackmagic (BMDSwitcherAPI — instaluje się z ATEM Software Control;
// sam program nie musi być uruchomiony). Bez plików SDK w projekcie: biblioteka typów jest wczytywana z zainstalowanej DLL
// i zamieniana na typy .NET w locie, a metody wołane przez refleksję — dzięki temu nie trzeba znać GUID-ów na sztywno.
//
// Użycie (wynik zawsze jako jedna linia JSON na stdout):
//   atem-usb.exe probe              — co SDK oferuje (DLL, interfejsy, metody łączenia i sterowania kamerą)
//   atem-usb.exe af <wejście>       — autofocus kamery Blackmagic na danym wejściu ATEM (1–8)
//   atem-usb.exe af <wejście> <adres> — jak wyżej, z podanym adresem do ConnectTo (np. do prób)
//   atem-usb.exe serve              — praca ciągła dla aplikacji: na stdout linie JSON ze stanem miksera (co jest na wizji
//                                     i w podglądzie, wejścia), ze stdin polecenia, po jednym w linii:
//                                       program <id> | preview <id> | cut | auto | af <wejście>
//                                       cc <wejście> <kategoria> <parametr> <typ> <wartości po przecinku>
//                                     typ jak w protokole: 0 flagi, 1 int8, 2 int16, 3 int32, 4 int64, 128 liczby (float).
//                                     Odpowiedź: {"type":"reply","cmd":…,"ok":…}. Koniec stdin — koniec pracy.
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
using System.Threading;
using System.Collections.Concurrent;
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

    /* ---------- wywołania przez tablicę metod COM (wskaźniki na wartości, których refleksja nie przekaże) ---------- */
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int SetVals(IntPtr self, uint dest, uint cat, uint param, uint count, IntPtr values);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int CreateIter(IntPtr self, ref Guid iid, out IntPtr ppv);

    static T Slot<T>(object obj, Type itf, string name, out IntPtr self) where T : class
    {
        var m = itf.GetMethods().FirstOrDefault(x => x.Name == name);
        if (m == null) throw new Exception("brak metody " + itf.Name + "." + name);
        self = Marshal.GetComInterfaceForObject(obj, itf);
        var vtbl = Marshal.ReadIntPtr(self);
        var fn = Marshal.ReadIntPtr(vtbl, Marshal.GetComSlotForMethodInfo(m) * IntPtr.Size);
        return Marshal.GetDelegateForFunctionPointer(fn, typeof(T)) as T;
    }

    // Sterowanie kamerą (jak CCmd w protokole sieciowym): typ 0 — BOOL (int32 w COM), 1 int8, 2 int16, 3 int32, 4 int64, 128 — double.
    static void CameraControl(Assembly a, object sw, uint input, uint cat, uint param, int type, string[] vals)
    {
        var cc = Find(a, t => t.IsInterface && t.Name == "IBMDSwitcherCameraControl");
        if (cc == null) throw new Exception("SDK bez IBMDSwitcherCameraControl");
        string name; int size;
        switch (type)
        {
            case 0: name = "SetFlags"; size = 4; break;
            case 1: name = "SetInt8s"; size = 1; break;
            case 2: name = "SetInt16s"; size = 2; break;
            case 3: name = "SetInt32s"; size = 4; break;
            case 4: name = "SetInt64s"; size = 8; break;
            case 128: name = "SetFloats"; size = 8; break;
            default: throw new Exception("nieznany typ " + type);
        }
        var buf = vals.Length == 0 ? IntPtr.Zero : Marshal.AllocHGlobal(size * vals.Length);
        try
        {
            for (int i = 0; i < vals.Length; i++)
            {
                var v = vals[i].Trim(); var at = IntPtr.Add(buf, i * size);
                var inv = System.Globalization.CultureInfo.InvariantCulture;
                if (type == 0 || type == 3) Marshal.WriteInt32(at, (int)double.Parse(v, inv));
                else if (type == 1) Marshal.WriteByte(at, unchecked((byte)(sbyte)double.Parse(v, inv)));
                else if (type == 2) Marshal.WriteInt16(at, (short)double.Parse(v, inv));
                else if (type == 4) Marshal.WriteInt64(at, (long)double.Parse(v, inv));
                else Marshal.WriteInt64(at, BitConverter.DoubleToInt64Bits(double.Parse(v, inv)));
            }
            IntPtr self;
            var fn = Slot<SetVals>(sw, cc, name, out self);
            try { var hr = fn(self, input, cat, param, (uint)vals.Length, buf); if (hr < 0) throw new Exception(name + ": błąd 0x" + hr.ToString("X8")); }
            finally { Marshal.Release(self); }
        }
        finally { if (buf != IntPtr.Zero) Marshal.FreeHGlobal(buf); }
    }

    // Lista obiektów z iteratora SDK: IBMDSwitcher.CreateIterator(IID iteratora) → Next(out obiekt) aż do końca.
    static List<object> Iterate(Assembly a, object sw, string iterName)
    {
        var isw = Find(a, t => t.IsInterface && t.Name == "IBMDSwitcher");
        var it = Find(a, t => t.IsInterface && t.Name == iterName);
        if (isw == null || it == null) throw new Exception("SDK bez " + iterName);
        IntPtr self, ppv; var iid = it.GUID;
        var fn = Slot<CreateIter>(sw, isw, "CreateIterator", out self);
        try { var hr = fn(self, ref iid, out ppv); if (hr < 0 || ppv == IntPtr.Zero) throw new Exception("CreateIterator(" + iterName + "): 0x" + hr.ToString("X8")); }
        finally { Marshal.Release(self); }
        var iter = Marshal.GetObjectForIUnknown(ppv); Marshal.Release(ppv);
        var next = it.GetMethods().First(x => x.Name == "Next");
        var list = new List<object>();
        for (int i = 0; i < 100; i++)
        {
            var args = new object[1];
            try { next.Invoke(iter, args); } catch { break; }
            if (args[0] == null) break;
            list.Add(args[0]);
        }
        return list;
    }

    static object Call(Type itf, object obj, string name, params object[] args)
    {
        var m = itf.GetMethods().FirstOrDefault(x => x.Name == name);
        if (m == null) throw new Exception("brak " + itf.Name + "." + name);
        var ps = m.GetParameters(); var full = new object[ps.Length];
        for (int i = 0; i < ps.Length; i++) full[i] = i < args.Length ? Convert.ChangeType(args[i], ps[i].ParameterType.IsByRef ? ps[i].ParameterType.GetElementType() : ps[i].ParameterType) : null;
        try { m.Invoke(obj, full); } catch (TargetInvocationException e) { throw e.InnerException ?? e; }
        return full.Length > args.Length ? full[args.Length] : null; // pierwszy parametr „out”
    }

    static void Serve(Assembly a, string address)
    {
        var cmds = new BlockingCollection<string>();
        var reader = new Thread(() => { string l; while ((l = Console.ReadLine()) != null) cmds.Add(l); cmds.CompleteAdding(); }) { IsBackground = true };
        reader.Start();
        var tMe = Find(a, t => t.IsInterface && t.Name == "IBMDSwitcherMixEffectBlock");
        var tIn = Find(a, t => t.IsInterface && t.Name == "IBMDSwitcherInput");
        var tSw = Find(a, t => t.IsInterface && t.Name == "IBMDSwitcher");
        object sw = null, me = null; string lastState = null, lastErr = null; long prog = -1, prev = -1;
        string product = "", inputs = "[]";
        while (!cmds.IsCompleted)
        {
            if (sw == null)
            {
                try
                {
                    log.Clear();
                    sw = Connect(a, address);
                    product = Convert.ToString(Call(tSw, sw, "GetProductName"));
                    me = Iterate(a, sw, "IBMDSwitcherMixEffectBlockIterator").FirstOrDefault();
                    var ins = new List<string>();
                    foreach (var inp in Iterate(a, sw, "IBMDSwitcherInputIterator"))
                    {
                        try
                        {
                            var id = Convert.ToInt64(Call(tIn, inp, "GetInputId"));
                            var nm = Convert.ToString(Call(tIn, inp, "GetLongName"));
                            var port = Convert.ToString(Call(tIn, inp, "GetPortType"));
                            ins.Add("{\"id\":" + id + ",\"name\":\"" + Esc(nm) + "\",\"camera\":" + (port.IndexOf("External", StringComparison.OrdinalIgnoreCase) >= 0 ? "true" : "false") + "}");
                        }
                        catch { }
                    }
                    inputs = "[" + string.Join(",", ins) + "]";
                    lastState = null; lastErr = null;
                }
                catch (Exception e)
                {
                    sw = null; me = null;
                    var err = e.Message;
                    if (err != lastErr) { lastErr = err; Console.WriteLine("{\"type\":\"state\",\"connected\":false,\"error\":\"" + Esc(err) + "\",\"log\":[" + string.Join(",", log.Select(l => "\"" + Esc(l) + "\"")) + "]}"); }
                    string c0; if (cmds.TryTake(out c0, 3000)) Console.WriteLine("{\"type\":\"reply\",\"cmd\":\"" + Esc(c0) + "\",\"ok\":false,\"error\":\"ATEM po USB niepołączony\"}");
                    continue;
                }
            }
            try
            {
                if (me != null) { prog = Convert.ToInt64(Call(tMe, me, "GetProgramInput")); prev = Convert.ToInt64(Call(tMe, me, "GetPreviewInput")); }
                var st = "{\"type\":\"state\",\"connected\":true,\"product\":\"" + Esc(product) + "\",\"program\":" + prog + ",\"preview\":" + prev + ",\"inputs\":" + inputs + "}";
                if (st != lastState) { lastState = st; Console.WriteLine(st); }
            }
            catch (Exception e) { Console.WriteLine("{\"type\":\"state\",\"connected\":false,\"error\":\"" + Esc("połączenie przerwane: " + e.Message) + "\"}"); sw = null; me = null; lastErr = null; continue; }
            string cmd;
            if (!cmds.TryTake(out cmd, 250)) continue;
            var p = cmd.Trim().Split(' ');
            try
            {
                switch (p[0])
                {
                    case "program": Call(tMe, me, "SetProgramInput", long.Parse(p[1])); break;
                    case "preview": Call(tMe, me, "SetPreviewInput", long.Parse(p[1])); break;
                    case "cut": Call(tMe, me, "PerformCut"); break;
                    case "auto": Call(tMe, me, "PerformAutoTransition"); break;
                    case "af": CameraControl(a, sw, uint.Parse(p[1]), 0, 1, 0, new string[0]); break;
                    case "cc": CameraControl(a, sw, uint.Parse(p[1]), uint.Parse(p[2]), uint.Parse(p[3]), int.Parse(p[4]), p.Length > 5 && p[5].Length > 0 ? p[5].Split(',') : new string[0]); break;
                    default: throw new Exception("nieznane polecenie");
                }
                Console.WriteLine("{\"type\":\"reply\",\"cmd\":\"" + Esc(cmd) + "\",\"ok\":true}");
            }
            catch (Exception e) { Console.WriteLine("{\"type\":\"reply\",\"cmd\":\"" + Esc(cmd) + "\",\"ok\":false,\"error\":\"" + Esc(e.Message) + "\"}"); }
        }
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
            if (mode == "serve") { Serve(a, args.Length > 1 ? args[1] : null); return 0; }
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
                try { CameraControl(a, sw, input, 0, 1, 0, new string[0]); log.Add("wysłano autofocus (SetFlags)"); }
                catch (Exception e) { log.Add("SetFlags przez tablicę metod: " + e.Message); Autofocus(a, sw, input); }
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
