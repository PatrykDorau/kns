// Natywny koder transmisji (jak w OBS): tekstura D3D11 z okna renderowanego poza ekranem (Electron, useSharedTexture)
// → konwersja BGRA→NV12 na karcie (D3D11 Video Processor) → sprzętowy koder H.264 (Media Foundation: na NVIDIA — NVENC,
// na Intel — QuickSync, na AMD — AMF) → gotowe H.264 (Annex B) do JS, dalej do FFmpeg tylko do wysłania.
// Obraz nie opuszcza karty i nie przechodzi przez proces karty Chromium — koder nie czeka w kolejce za interfejsem i filmami.
//
// JS: const e = new Encoder({ width, height, fps, kbps }, chunk => ...)
//     e.encode(ntHandleBuffer, slots[, later])  — w zdarzeniu 'paint'; slots — ile terminów pokrywa obraz; later — bez czekania
//       na kartę (texture.release() dopiero po e.settle(), zwykle przy następnej klatce)
//     e.settle() — czeka, aż karta skończy czytać ostatnią teksturę okna (zwykle od dawna gotowe)
//     e.key(); e.stats(); e.close()
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0A00
#endif
#ifndef NTDDI_VERSION
#define NTDDI_VERSION 0x0A000006
#endif
#include <napi.h>
#include <windows.h>
#include <d3d11_4.h>
#include <dxgi1_2.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mftransform.h>
#include <mferror.h>
#include <codecapi.h>
#include <strmif.h>
#include <wrl/client.h>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <deque>
#include <map>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

using Microsoft::WRL::ComPtr;
using clk = std::chrono::steady_clock;

static std::string hrs(const char* what, HRESULT hr) {
  char b[160]; snprintf(b, sizeof b, "%s (0x%08lX)", what, (unsigned long)hr); return b;
}
#define CHK(x, what) do { HRESULT _hr = (x); if (FAILED(_hr)) { err = hrs(what, _hr); return false; } } while (0)

struct Chunk { std::vector<uint8_t> data; bool key; };
struct Work { int slot; int repeat; };

class Native {
 public:
  int w = 1920, h = 1080, fps = 30, kbps = 6000;
  std::string err, name;
  ComPtr<ID3D11Device> dev; ComPtr<ID3D11Device1> dev1; ComPtr<ID3D11DeviceContext> ctx;
  ComPtr<ID3D11VideoDevice> vdev; ComPtr<ID3D11VideoContext> vctx;
  ComPtr<ID3D11VideoProcessorEnumerator> vpe; ComPtr<ID3D11VideoProcessor> vp;
  ComPtr<ID3D11Query> done;
  ComPtr<IMFDXGIDeviceManager> dm; UINT token = 0;
  ComPtr<IMFTransform> mft; ComPtr<IMFMediaEventGenerator> ev; ComPtr<ICodecAPI> codec;
  DWORD inId = 0, outId = 0;
  LUID luid{};
  static const int RING = 8;
  ComPtr<ID3D11Texture2D> nv12[RING]; ComPtr<ID3D11VideoProcessorOutputView> ov[RING];
  int next = 0, last = -1; // last — tekstura ostatniego obrazu (powtórzenia, gdy okno nie dało nowej klatki)
  bool dead = false; // start kodera się nie udał — błąd zostaje (bez ponawiania co klatkę)

  // kolejka do kodera (wątek kodera) — najwyżej MAXQ obrazów; nadmiar: najnowszy zastępuje, terminy się sumują
  std::mutex m; std::condition_variable cv; std::deque<Work> q; bool quit = false;
  std::thread th; std::atomic<int> needInput{0};
  std::atomic<long long> encoded{0}, replaced{0}, chunks{0};
  std::map<long long, clk::time_point> sentAt; double latSum = 0, latMax = 0; long long latN = 0;
  std::atomic<bool> forceKey{false};
  bool unsettled = false; double waitMax = 0; // czekanie wątku głównego na kartę (ms, najdłuższe od ostatnich statystyk)
  Napi::ThreadSafeFunction tsfn;

  bool openDevice(HANDLE hnd, ComPtr<ID3D11Texture2D>& tex) {
    ComPtr<IDXGIFactory1> f; CHK(CreateDXGIFactory1(IID_PPV_ARGS(&f)), "DXGI");
    ComPtr<IDXGIAdapter1> a;
    for (UINT i = 0; f->EnumAdapters1(i, &a) != DXGI_ERROR_NOT_FOUND; i++, a.Reset()) {
      DXGI_ADAPTER_DESC1 d; a->GetDesc1(&d);
      if (d.Flags & DXGI_ADAPTER_FLAG_SOFTWARE) continue;
      ComPtr<ID3D11Device> dv; ComPtr<ID3D11DeviceContext> cx;
      const D3D_FEATURE_LEVEL fl[] = { D3D_FEATURE_LEVEL_11_1, D3D_FEATURE_LEVEL_11_0 };
      if (FAILED(D3D11CreateDevice(a.Get(), D3D_DRIVER_TYPE_UNKNOWN, nullptr, D3D11_CREATE_DEVICE_VIDEO_SUPPORT | D3D11_CREATE_DEVICE_BGRA_SUPPORT, fl, 2, D3D11_SDK_VERSION, &dv, nullptr, &cx))) continue;
      ComPtr<ID3D11Device1> d1; if (FAILED(dv.As(&d1))) continue;
      ComPtr<ID3D11Texture2D> t;
      if (FAILED(d1->OpenSharedResource1(hnd, IID_PPV_ARGS(&t)))) continue; // tekstura z innej karty
      dev = dv; dev1 = d1; ctx = cx; tex = t; luid = d.AdapterLuid;
      char nm[128]; WideCharToMultiByte(CP_UTF8, 0, d.Description, -1, nm, sizeof nm, nullptr, nullptr); name = nm;
      ComPtr<ID3D10Multithread> mt; if (SUCCEEDED(ctx.As(&mt))) mt->SetMultithreadProtected(TRUE);
      return true;
    }
    err = "Żadna karta nie otworzyła tekstury okna"; return false;
  }

  bool initVp(UINT iw, UINT ih) {
    CHK(dev.As(&vdev), "VideoDevice"); CHK(ctx.As(&vctx), "VideoContext");
    D3D11_VIDEO_PROCESSOR_CONTENT_DESC cd{};
    cd.InputFrameFormat = D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE;
    cd.InputFrameRate = { (UINT)fps, 1 }; cd.OutputFrameRate = { (UINT)fps, 1 };
    cd.InputWidth = iw; cd.InputHeight = ih; cd.OutputWidth = w; cd.OutputHeight = h;
    cd.Usage = D3D11_VIDEO_USAGE_PLAYBACK_NORMAL;
    CHK(vdev->CreateVideoProcessorEnumerator(&cd, &vpe), "VideoProcessorEnumerator");
    CHK(vdev->CreateVideoProcessor(vpe.Get(), 0, &vp), "VideoProcessor");
    D3D11_VIDEO_PROCESSOR_COLOR_SPACE in{}; in.RGB_Range = 0; // pełny zakres RGB
    D3D11_VIDEO_PROCESSOR_COLOR_SPACE out{}; out.YCbCr_Matrix = 1; out.Nominal_Range = D3D11_VIDEO_PROCESSOR_NOMINAL_RANGE_16_235; // BT.709, zakres TV
    vctx->VideoProcessorSetStreamColorSpace(vp.Get(), 0, &in);
    vctx->VideoProcessorSetOutputColorSpace(vp.Get(), &out);
    vctx->VideoProcessorSetStreamAutoProcessingMode(vp.Get(), 0, FALSE);
    vctx->VideoProcessorSetStreamFrameFormat(vp.Get(), 0, D3D11_VIDEO_FRAME_FORMAT_PROGRESSIVE);
    for (int i = 0; i < RING; i++) {
      D3D11_TEXTURE2D_DESC td{}; td.Width = w; td.Height = h; td.MipLevels = 1; td.ArraySize = 1; td.Format = DXGI_FORMAT_NV12;
      td.SampleDesc.Count = 1; td.Usage = D3D11_USAGE_DEFAULT; td.BindFlags = D3D11_BIND_RENDER_TARGET | D3D11_BIND_VIDEO_ENCODER;
      if (FAILED(dev->CreateTexture2D(&td, nullptr, &nv12[i]))) { td.BindFlags = D3D11_BIND_RENDER_TARGET; CHK(dev->CreateTexture2D(&td, nullptr, &nv12[i]), "NV12"); }
      D3D11_VIDEO_PROCESSOR_OUTPUT_VIEW_DESC od{}; od.ViewDimension = D3D11_VPOV_DIMENSION_TEXTURE2D;
      CHK(vdev->CreateVideoProcessorOutputView(nv12[i].Get(), vpe.Get(), &od, &ov[i]), "OutputView");
    }
    D3D11_QUERY_DESC qd{ D3D11_QUERY_EVENT, 0 }; CHK(dev->CreateQuery(&qd, &done), "Query");
    return true;
  }

  bool initMft() {
    CHK(MFStartup(MF_VERSION, MFSTARTUP_NOSOCKET), "MFStartup");
    CHK(MFCreateDXGIDeviceManager(&token, &dm), "DeviceManager");
    CHK(dm->ResetDevice(dev.Get(), token), "ResetDevice");
    MFT_REGISTER_TYPE_INFO outT{ MFMediaType_Video, MFVideoFormat_H264 };
    ComPtr<IMFAttributes> ea; CHK(MFCreateAttributes(&ea, 1), "Attributes");
    ea->SetBlob(MFT_ENUM_ADAPTER_LUID, (UINT8*)&luid, sizeof luid);
    IMFActivate** acts = nullptr; UINT32 n = 0;
    HRESULT hr = MFTEnum2(MFT_CATEGORY_VIDEO_ENCODER, MFT_ENUM_FLAG_HARDWARE | MFT_ENUM_FLAG_SORTANDFILTER, nullptr, &outT, ea.Get(), &acts, &n);
    if (FAILED(hr) || !n) { err = "Brak sprzętowego kodera H.264 na tej karcie"; return false; }
    hr = acts[0]->ActivateObject(IID_PPV_ARGS(&mft));
    WCHAR* fn = nullptr; UINT32 fl = 0;
    if (SUCCEEDED(acts[0]->GetAllocatedString(MFT_FRIENDLY_NAME_Attribute, &fn, &fl))) { char nm[256]; WideCharToMultiByte(CP_UTF8, 0, fn, -1, nm, sizeof nm, nullptr, nullptr); name = std::string(nm) + " · " + name; CoTaskMemFree(fn); }
    for (UINT32 i = 0; i < n; i++) acts[i]->Release();
    CoTaskMemFree(acts);
    CHK(hr, "ActivateObject");
    ComPtr<IMFAttributes> at; CHK(mft->GetAttributes(&at), "MFT attributes");
    at->SetUINT32(MF_TRANSFORM_ASYNC_UNLOCK, TRUE);
    at->SetUINT32(MF_LOW_LATENCY, TRUE);
    CHK(mft.As(&ev), "MFT events");
    if (mft->GetStreamIDs(1, &inId, 1, &outId) == E_NOTIMPL) { inId = 0; outId = 0; }
    CHK(mft->ProcessMessage(MFT_MESSAGE_SET_D3D_MANAGER, (ULONG_PTR)dm.Get()), "SET_D3D_MANAGER");
    if (SUCCEEDED(mft.As(&codec))) {
      VARIANT v; VariantInit(&v);
      v.vt = VT_UI4; v.ulVal = eAVEncCommonRateControlMode_CBR; codec->SetValue(&CODECAPI_AVEncCommonRateControlMode, &v);
      v.vt = VT_UI4; v.ulVal = (ULONG)kbps * 1000; codec->SetValue(&CODECAPI_AVEncCommonMeanBitRate, &v);
      v.vt = VT_UI4; v.ulVal = (ULONG)fps * 2; codec->SetValue(&CODECAPI_AVEncMPVGOPSize, &v);
      v.vt = VT_UI4; v.ulVal = 0; codec->SetValue(&CODECAPI_AVEncMPVDefaultBPictureCount, &v);
      v.vt = VT_BOOL; v.boolVal = VARIANT_TRUE; codec->SetValue(&CODECAPI_AVLowLatencyMode, &v);
    }
    ComPtr<IMFMediaType> ot; CHK(MFCreateMediaType(&ot), "MediaType");
    ot->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video); ot->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_H264);
    ot->SetUINT32(MF_MT_AVG_BITRATE, kbps * 1000);
    MFSetAttributeSize(ot.Get(), MF_MT_FRAME_SIZE, w, h); MFSetAttributeRatio(ot.Get(), MF_MT_FRAME_RATE, fps, 1);
    MFSetAttributeRatio(ot.Get(), MF_MT_PIXEL_ASPECT_RATIO, 1, 1);
    ot->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive);
    ot->SetUINT32(MF_MT_MPEG2_PROFILE, eAVEncH264VProfile_High);
    CHK(mft->SetOutputType(outId, ot.Get(), 0), "SetOutputType");
    ComPtr<IMFMediaType> it; CHK(MFCreateMediaType(&it), "MediaType");
    it->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video); it->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_NV12);
    MFSetAttributeSize(it.Get(), MF_MT_FRAME_SIZE, w, h); MFSetAttributeRatio(it.Get(), MF_MT_FRAME_RATE, fps, 1);
    it->SetUINT32(MF_MT_INTERLACE_MODE, MFVideoInterlace_Progressive);
    CHK(mft->SetInputType(inId, it.Get(), 0), "SetInputType");
    CHK(mft->ProcessMessage(MFT_MESSAGE_NOTIFY_BEGIN_STREAMING, 0), "BEGIN_STREAMING");
    CHK(mft->ProcessMessage(MFT_MESSAGE_NOTIFY_START_OF_STREAM, 0), "START_OF_STREAM");
    return true;
  }

  // wątek kodera: zdarzenia asynchronicznego MFT (potrzebuje klatki / ma wynik) + kolejka obrazów
  void loop() {
    CoInitializeEx(nullptr, COINIT_MULTITHREADED);
    while (true) {
      { std::unique_lock<std::mutex> l(m); if (quit) break; }
      ComPtr<IMFMediaEvent> e;
      HRESULT hr = ev->GetEvent(MF_EVENT_FLAG_NO_WAIT, &e);
      if (hr == MF_E_NO_EVENTS_AVAILABLE) {
        std::unique_lock<std::mutex> l(m);
        cv.wait_for(l, std::chrono::milliseconds(1), [&] { return quit || (needInput > 0 && !q.empty()); });
        if (quit) break;
        if (needInput > 0 && !q.empty()) { l.unlock(); feed(); }
        continue;
      }
      if (FAILED(hr)) break;
      MediaEventType t; e->GetType(&t);
      if (t == METransformNeedInput) { needInput++; feed(); }
      else if (t == METransformHaveOutput) output();
    }
    CoUninitialize();
  }
  void feed() {
    while (needInput > 0) {
      Work wk;
      { std::lock_guard<std::mutex> l(m); if (q.empty()) return; wk = q.front(); if (wk.repeat <= 1) q.pop_front(); else q.front().repeat--; }
      ComPtr<IMFMediaBuffer> buf; ComPtr<IMFSample> s;
      if (FAILED(MFCreateDXGISurfaceBuffer(__uuidof(ID3D11Texture2D), nv12[wk.slot].Get(), 0, FALSE, &buf))) continue;
      MFCreateSample(&s); s->AddBuffer(buf.Get());
      long long k = encoded++;
      LONGLONG t = k * 10000000LL / fps;
      s->SetSampleTime(t); s->SetSampleDuration(10000000LL / fps);
      if (forceKey.exchange(false) && codec) { VARIANT v; VariantInit(&v); v.vt = VT_UI4; v.ulVal = 1; codec->SetValue(&CODECAPI_AVEncVideoForceKeyFrame, &v); }
      { std::lock_guard<std::mutex> l(m); sentAt[t] = clk::now(); if (sentAt.size() > 600) sentAt.clear(); }
      needInput--;
      if (FAILED(mft->ProcessInput(inId, s.Get(), 0))) { /* zgubiona — licznik i tak idzie dalej */ }
    }
  }
  void output() {
    MFT_OUTPUT_STREAM_INFO si{}; mft->GetOutputStreamInfo(outId, &si);
    MFT_OUTPUT_DATA_BUFFER ob{}; ob.dwStreamID = outId;
    ComPtr<IMFSample> own;
    if (!(si.dwFlags & (MFT_OUTPUT_STREAM_PROVIDES_SAMPLES | MFT_OUTPUT_STREAM_CAN_PROVIDE_SAMPLES))) {
      ComPtr<IMFMediaBuffer> b; MFCreateMemoryBuffer(si.cbSize ? si.cbSize : w * h, &b); MFCreateSample(&own); own->AddBuffer(b.Get()); ob.pSample = own.Get();
    }
    DWORD st = 0;
    HRESULT hr = mft->ProcessOutput(0, 1, &ob, &st);
    if (ob.pEvents) ob.pEvents->Release();
    if (FAILED(hr)) { if (ob.pSample && !own) ob.pSample->Release(); return; }
    IMFSample* s = ob.pSample;
    ComPtr<IMFMediaBuffer> cb;
    if (SUCCEEDED(s->ConvertToContiguousBuffer(&cb))) {
      BYTE* p = nullptr; DWORD len = 0;
      if (SUCCEEDED(cb->Lock(&p, nullptr, &len))) {
        auto* c = new Chunk{ std::vector<uint8_t>(p, p + len), MFGetAttributeUINT32(s, MFSampleExtension_CleanPoint, 0) != 0 };
        cb->Unlock();
        LONGLONG t = 0;
        if (SUCCEEDED(s->GetSampleTime(&t))) {
          std::lock_guard<std::mutex> l(m);
          auto i = sentAt.find(t);
          if (i != sentAt.end()) { double ms = std::chrono::duration<double, std::milli>(clk::now() - i->second).count(); latSum += ms; latN++; if (ms > latMax) latMax = ms; sentAt.erase(i); }
        }
        chunks++;
        if (tsfn.BlockingCall(c, [](Napi::Env env, Napi::Function cbk, Chunk* c) {
          auto b = Napi::Buffer<uint8_t>::Copy(env, c->data.data(), c->data.size());
          cbk.Call({ b, Napi::Boolean::New(env, c->key) });
          delete c;
        }) != napi_ok) delete c;
      }
    }
    if (!own) s->Release();
  }

  // w zdarzeniu 'paint': tekstura okna → NV12 w pierścieniu (na karcie), czekamy aż karta skończy (potem texture.release())
  // czekanie na kartę (wątek główny Electrona — w tym czasie nie obsługuje okien ani taktu klatek): mierzone do statystyk
  void settle() {
    if (!unsettled || !ctx) return;
    auto t = clk::now();
    while (ctx->GetData(done.Get(), nullptr, 0, 0) == S_FALSE) std::this_thread::yield();
    unsettled = false;
    double ms = std::chrono::duration<double, std::milli>(clk::now() - t).count(); if (ms > waitMax) waitMax = ms;
  }
  bool submit(HANDLE hnd, int slots, bool later = false) {
    ComPtr<ID3D11Texture2D> src;
    if (dead) return false;
    if (!dev) {
      if (!openDevice(hnd, src)) { dead = true; return false; }
      D3D11_TEXTURE2D_DESC d0; src->GetDesc(&d0);
      if (!initVp(d0.Width, d0.Height) || !initMft()) { dead = true; return false; }
      th = std::thread([this] { loop(); });
    } else if (FAILED(dev1->OpenSharedResource1(hnd, IID_PPV_ARGS(&src)))) { err = "OpenSharedResource1"; return false; }
    D3D11_TEXTURE2D_DESC sd; src->GetDesc(&sd);
    int slot;
    { std::lock_guard<std::mutex> l(m); slot = next; next = (next + 1) % RING; } // zawsze nowa tekstura — starszą koder może jeszcze czytać
    ComPtr<ID3D11VideoProcessorInputView> iv;
    D3D11_VIDEO_PROCESSOR_INPUT_VIEW_DESC id{}; id.ViewDimension = D3D11_VPIV_DIMENSION_TEXTURE2D;
    HRESULT hr = vdev->CreateVideoProcessorInputView(src.Get(), vpe.Get(), &id, &iv);
    if (FAILED(hr)) { err = hrs("InputView", hr); return false; }
    // cała tekstura okna → cały kadr wysyłki (720p: zmniejszenie na karcie; inne skalowanie ekranu niż 100% — dopasowanie)
    RECT r{ 0, 0, (LONG)sd.Width, (LONG)sd.Height }, o{ 0, 0, (LONG)w, (LONG)h };
    vctx->VideoProcessorSetStreamSourceRect(vp.Get(), 0, TRUE, &r);
    vctx->VideoProcessorSetStreamDestRect(vp.Get(), 0, TRUE, &o);
    vctx->VideoProcessorSetOutputTargetRect(vp.Get(), TRUE, &o);
    D3D11_VIDEO_PROCESSOR_STREAM vs{}; vs.Enable = TRUE; vs.pInputSurface = iv.Get();
    hr = vctx->VideoProcessorBlt(vp.Get(), ov[slot].Get(), 0, 1, &vs);
    if (FAILED(hr)) { err = hrs("VideoProcessorBlt", hr); return false; }
    ctx->End(done.Get()); ctx->Flush(); unsettled = true;
    if (!later) settle();
    {
      std::lock_guard<std::mutex> l(m);
      // kolejka pełna (koder nie nadąża): nowszy obraz zastępuje ostatni czekający, terminy się sumują
      if (q.size() >= 3) { replaced++; q.back().slot = slot; q.back().repeat += slots; }
      else q.push_back({ slot, slots });
      last = slot;
    }
    cv.notify_one();
    return true;
  }

  // ostatni obraz jeszcze k razy (okno chwilowo bez nowych klatek — strumień musi płynąć równo)
  bool repeat(int k) {
    { std::lock_guard<std::mutex> l(m); if (dead || last < 0 || !th.joinable()) return false; if (!q.empty() && q.back().slot == last) q.back().repeat += k; else q.push_back({ last, k }); }
    cv.notify_one();
    return true;
  }
  void close() {
    { std::lock_guard<std::mutex> l(m); quit = true; }
    cv.notify_all();
    if (th.joinable()) th.join();
    if (mft) { mft->ProcessMessage(MFT_MESSAGE_NOTIFY_END_OF_STREAM, 0); mft->ProcessMessage(MFT_MESSAGE_NOTIFY_END_STREAMING, 0); ComPtr<IMFShutdown> sh; if (SUCCEEDED(mft.As(&sh))) sh->Shutdown(); }
    mft.Reset(); ev.Reset(); codec.Reset(); dm.Reset();
    if (tsfn) { tsfn.Release(); tsfn = nullptr; }
  }
};

class Encoder : public Napi::ObjectWrap<Encoder> {
 public:
  static Napi::Object Init(Napi::Env env, Napi::Object exports) {
    auto f = DefineClass(env, "Encoder", {
      InstanceMethod("encode", &Encoder::Encode), InstanceMethod("repeat", &Encoder::Repeat), InstanceMethod("key", &Encoder::Key), InstanceMethod("settle", &Encoder::Settle),
      InstanceMethod("stats", &Encoder::Stats), InstanceMethod("close", &Encoder::Close) });
    exports.Set("Encoder", f);
    return exports;
  }
  Encoder(const Napi::CallbackInfo& info) : Napi::ObjectWrap<Encoder>(info) {
    auto o = info[0].As<Napi::Object>();
    n.w = o.Get("width").ToNumber().Int32Value(); n.h = o.Get("height").ToNumber().Int32Value();
    n.fps = o.Get("fps").ToNumber().Int32Value(); n.kbps = o.Get("kbps").ToNumber().Int32Value();
    n.tsfn = Napi::ThreadSafeFunction::New(info.Env(), info[1].As<Napi::Function>(), "kns-encoder", 0, 1);
  }
  ~Encoder() { n.close(); }
 private:
  Native n;
  Napi::Value Encode(const Napi::CallbackInfo& info) {
    auto b = info[0].As<Napi::Buffer<uint8_t>>();
    if (b.Length() < sizeof(HANDLE)) return Napi::String::New(info.Env(), "zły uchwyt tekstury");
    HANDLE h; memcpy(&h, b.Data(), sizeof h);
    int slots = info.Length() > 1 ? std::max(1, info[1].ToNumber().Int32Value()) : 1;
    bool later = info.Length() > 2 && info[2].ToBoolean().Value();
    n.settle(); // poprzednia tekstura (jeśli JS jej jeszcze nie zwolnił) — zapytanie jest jedno
    if (!n.submit(h, slots, later)) return Napi::String::New(info.Env(), n.err);
    return info.Env().Undefined();
  }
  Napi::Value Repeat(const Napi::CallbackInfo& info) { return Napi::Boolean::New(info.Env(), n.repeat(std::max(1, info[0].ToNumber().Int32Value()))); }
  Napi::Value Key(const Napi::CallbackInfo& info) { n.forceKey = true; return info.Env().Undefined(); }
  Napi::Value Settle(const Napi::CallbackInfo& info) { n.settle(); return info.Env().Undefined(); }
  Napi::Value Stats(const Napi::CallbackInfo& info) {
    auto o = Napi::Object::New(info.Env());
    std::lock_guard<std::mutex> l(n.m);
    o.Set("name", n.name); o.Set("encoded", (double)n.encoded); o.Set("chunks", (double)n.chunks); o.Set("replaced", (double)n.replaced);
    int debt = 0; for (auto& x : n.q) debt += x.repeat;
    o.Set("q", debt); o.Set("lat", n.latN ? n.latSum / n.latN : 0.0); o.Set("latMax", n.latMax); o.Set("waitMax", n.waitMax); n.waitMax = 0;
    n.latSum = 0; n.latN = 0; n.latMax = 0;
    return o;
  }
  Napi::Value Close(const Napi::CallbackInfo& info) { n.close(); return info.Env().Undefined(); }
};

Napi::Object InitAll(Napi::Env env, Napi::Object exports) { return Encoder::Init(env, exports); }
NODE_API_MODULE(kns_encoder, InitAll)
