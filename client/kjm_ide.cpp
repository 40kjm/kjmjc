// kjm study-summary desktop  Win32 + WebView2
// Compiler: Dev-C++ (TDM-GCC 4.9.2), C++11 syntax
// Build: g++ -static-libgcc kjm-ide.cpp -o kjm-ide.exe -lole32 -luuid -lwininet -lshlwapi
#include <windows.h>
#include <wininet.h>
#include <shlwapi.h>
#include <shellapi.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <string>
#include <vector>
#include <utility>
#include <set>
#include <map>
#include <sstream>
#include <fstream>
#include "WebView2.h"
using namespace std;

typedef HRESULT (WINAPI *PFN_CreateEnv)(PCWSTR, PCWSTR, ICoreWebView2EnvironmentOptions *,
                                        ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler *);

static PFN_CreateEnv g_create = NULL;
static ICoreWebView2 *g_web = NULL;
static ICoreWebView2Controller *g_ctl = NULL;
static HWND g_hwnd = NULL;
static HINSTANCE g_hinst = NULL;
static wstring g_appdir;
static string g_host = "https://your-domain.example.com";
static string g_code = "YOUR_SHARE_CODE";
static bool g_online = true;
static string g_compiler = "D:/Program Files (x86)/Dev-Cpp/MinGW64/bin/g++.exe";
static string g_pendingPid, g_pendingCode;   // queued compile pid/code for online IDE
static bool g_loggingIn = false;               // guard against duplicate login
static const UINT WM_KJM_NET_REPLY = WM_APP + 17;
static volatile LONG g_netBusy = 0;            // 在途网络任务限流，防止弱网线程堆积
struct KjmAsyncReply {
    int id; string obj;
    KjmAsyncReply(int i, const string &o) : id(i), obj(o) {}
};
struct KjmNetJob {
    int id; string mode, url, body;
    KjmNetJob(int i, const string &m, const string &u, const string &b)
        : id(i), mode(m), url(u), body(b) {}
};
static string g_name = "同学";
static string g_device;                       // 本机持久设备凭证，替代 IP 作为账号身份，彻底避免同网串号
static set<string> g_readDone, g_doneProbs;  // read-done set from data.kjm / finished problems

/* ---------------- read data.kjm: RC4 + XOR ---------------- */
// feature markers below are obfuscated constants used to locate fields
static string narrowPath(const wstring &w);
static string readTextFile(const string &path);
static bool writeTextFile(const string &path, const string &data);
static const unsigned char XM = 0x5A;
static const unsigned char B_HEAD[7] = {0x31,0x30,0x37,0x3e,0x3b,0x2e,0x3b};
static const unsigned char B_NAME[4] = {0x34,0x3b,0x37,0x3f};
static const unsigned char B_READ[4] = {0x28,0x3f,0x3b,0x3e};
static const unsigned char B_DONE[4] = {0x3e,0x35,0x34,0x3f};
static const unsigned char B_CHK[5]  = {0x39,0x32,0x3f,0x39,0x31};
static const unsigned char B_KEY[16] = {0x31,0x30,0x37,0x77,0x2a,0x28,0x35,0x3d,
                                        0x77,0x2c,0x62,0x74,0x68,0x77,0x31,0x30};
static string unx(const unsigned char *p, int n) {
    string r;
    for (int i = 0; i < n; i++) r += (char)(p[i] ^ XM);
    return r;
}
static string datakey() { return unx(B_KEY, 16); }
static string rc4(const string &in, const string &key) {
    unsigned char S[256];
    for (int i = 0; i < 256; i++) S[i] = (unsigned char)i;
    int j = 0;
    for (int i = 0; i < 256; i++) {
        j = (j + S[i] + (unsigned char)key[i % (int)key.size()]) & 0xFF;
        unsigned char t = S[i]; S[i] = S[j]; S[j] = t;
    }
    string out;
    int a = 0, b = 0;
    for (size_t n = 0; n < in.size(); n++) {
        a = (a + 1) & 0xFF;
        b = (b + S[a]) & 0xFF;
        unsigned char t = S[a]; S[a] = S[b]; S[b] = t;
        out += (char)((unsigned char)in[n] ^ S[(S[a] + S[b]) & 0xFF]);
    }
    return out;
}
static int hexval(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}
static bool unhex(const string &s, string &out) {
    if (s.size() % 2) return false;
    out.clear();
    for (size_t i = 0; i < s.size(); i += 2) {
        int a = hexval(s[i]), b = hexval(s[i + 1]);
        if (a < 0 || b < 0) return false;
        out += (char)((a << 4) | b);
    }
    return true;
}
static string tohex(const string &s) {
    string r;
    for (size_t i = 0; i < s.size(); i++) {
        int h = ((unsigned char)s[i]) >> 4, l = ((unsigned char)s[i]) & 15;
        r += (char)(h < 10 ? '0' + h : 'a' + h - 10);
        r += (char)(l < 10 ? '0' + l : 'a' + l - 10);
    }
    return r;
}
static string datahash(const string &a, const string &b, const string &c) {
    string all = a + "|" + b + "|" + c;
    unsigned int h = 2166136261u;
    for (size_t i = 0; i < all.size(); i++) { h ^= (unsigned char)all[i]; h *= 16777619u; }
    string r;
    for (int i = 7; i >= 0; i--) {
        int d = (int)((h >> (i * 4)) & 0xF);
        r += (char)(d < 10 ? '0' + d : 'a' + d - 10);
    }
    return r;
}
static string dataFile() { return narrowPath(g_appdir) + "data.kjm"; }
static void loadOldProg() {
    string all = readTextFile(dataFile());
    string hexs;
    for (size_t i = 0; i < all.size(); i++) {
        char c = all[i];
        if (c != '\r' && c != '\n' && c != ' ' && c != '\t') hexs += c;
    }
    string raw;
    if (!unhex(hexs, raw)) return;
    string plain = rc4(raw, datakey());
    size_t pos = 0;
    while (pos < plain.size()) {
        size_t e = plain.find('\n', pos);
        string line = plain.substr(pos, e == string::npos ? string::npos : e - pos);
        pos = e == string::npos ? plain.size() : e + 1;
        size_t eq = line.find('=');
        if (eq == string::npos) continue;
        string k = line.substr(0, eq), v = line.substr(eq + 1);
        if (k == unx(B_NAME, 4)) g_name = v;
        else if (k == unx(B_READ, 4)) {
            size_t p = 0;
            while (p < v.size()) {
                size_t c = v.find(',', p);
                string one = v.substr(p, c == string::npos ? string::npos : c - p);
                if (!one.empty()) g_readDone.insert(one);
                p = c == string::npos ? v.size() : c + 1;
            }
        } else if (k == unx(B_DONE, 4)) {
            size_t p = 0;
            while (p < v.size()) {
                size_t c = v.find(',', p);
                string one = v.substr(p, c == string::npos ? string::npos : c - p);
                if (!one.empty()) g_doneProbs.insert(one);
                p = c == string::npos ? v.size() : c + 1;
            }
        }
    }
}
static void saveOldProg() {
    string rv, dv;
    bool first = true;
    for (set<string>::iterator it = g_readDone.begin(); it != g_readDone.end(); ++it) {
        if (!first) rv += ","; rv += *it; first = false;
    }
    first = true;
    for (set<string>::iterator it = g_doneProbs.begin(); it != g_doneProbs.end(); ++it) {
        if (!first) dv += ","; dv += *it; first = false;
    }
    string plain = unx(B_HEAD, 7) + "\n";
    plain += unx(B_NAME, 4) + "=" + g_name + "\n";
    plain += unx(B_READ, 4) + "=" + rv + "\n";
    plain += unx(B_DONE, 4) + "=" + dv + "\n";
    plain += unx(B_CHK, 5) + "=" + datahash(g_name, rv, dv) + "\n";
    string tmp = dataFile() + ".tmp";
    writeTextFile(tmp, tohex(rc4(plain, datakey())));
    MoveFileExA(tmp.c_str(), dataFile().c_str(), MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH);
}

/* ---------------- helpers ---------------- */
static string itos(int n) {
    char b[32]; sprintf(b, "%d", n); return string(b);
}
static string ll2s(long long n) {
    char b[40]; sprintf(b, "%lld", n); return string(b);
}
static wstring u2w(const string &s) {
    if (s.empty()) return wstring();
    int n = MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), NULL, 0);
    if (n <= 0) return wstring();
    wstring w((size_t)n, L'\0');
    MultiByteToWideChar(CP_UTF8, 0, s.c_str(), (int)s.size(), &w[0], n);
    return w;
}
static string w2u(const wstring &w) {
    if (w.empty()) return string();
    int n = WideCharToMultiByte(CP_UTF8, 0, w.c_str(), (int)w.size(), NULL, 0, NULL, NULL);
    if (n <= 0) return string();
    string s((size_t)n, '\0');
    WideCharToMultiByte(CP_UTF8, 0, w.c_str(), (int)w.size(), &s[0], n, NULL, NULL);
    return s;
}
// Child-process output (compiler / program) on Chinese Windows is GBK (CP_ACP).
// Convert it to UTF-8 so the WebView front end shows readable text instead of garbage.
static string gbk2u(const string &s) {
    if (s.empty()) return string();
    int n = MultiByteToWideChar(CP_ACP, 0, s.c_str(), (int)s.size(), NULL, 0);
    if (n <= 0) return s;
    wstring w((size_t)n, L'\0');
    MultiByteToWideChar(CP_ACP, 0, s.c_str(), (int)s.size(), &w[0], n);
    return w2u(w);
}
// 被测程序输出：MinGW 编译的 cout<<"中文" 输出 UTF-8 字节；但编译器报错是 GBK。
// 智能判断：整段是合法 UTF-8 就原样返回（已是前端要的编码），否则按 GBK 转。
static string out2u(const string &s) {
    if (s.empty()) return s;
    bool utf8 = true;
    for (size_t i = 0; i < s.size();) {
        unsigned char c = (unsigned char)s[i];
        if (c < 0x80) { i++; continue; }
        int need = 0; unsigned int cp = 0;
        if ((c & 0xE0) == 0xC0) { need = 1; cp = c & 0x1F; }
        else if ((c & 0xF0) == 0xE0) { need = 2; cp = c & 0x0F; }
        else if ((c & 0xF8) == 0xF0) { need = 3; cp = c & 0x07; }
        else { utf8 = false; break; }
        if (i + need >= s.size()) { utf8 = false; break; }
        for (int k = 1; k <= need; k++) {
            unsigned char cc = (unsigned char)s[i + k];
            if ((cc & 0xC0) != 0x80) { utf8 = false; break; }
            cp = (cp << 6) | (cc & 0x3F);
        }
        if (!utf8) break;
        if ((need == 1 && cp < 0x80) || (need == 2 && cp < 0x800) ||
            (need == 3 && cp < 0x10000) || (cp >= 0xD800 && cp <= 0xDFFF) ||
            cp > 0x10FFFF) { utf8 = false; break; }
        i += need + 1;
    }
    return utf8 ? s : gbk2u(s);
}
static string jesc(const string &s) {
    string o;
    for (size_t i = 0; i < s.size(); i++) {
        char c = s[i];
        if (c == '"') o += "\\\"";
        else if (c == '\\') o += "\\\\";
        else if (c == '\n') o += "\\n";
        else if (c == '\r') o += "\\r";
        else if (c == '\'') o += "\\u0027";
        else if (c == '\t') o += "\\t";
        else o += c;
    }
    return o;
}
static size_t findKey(const string &s, const char *key) {
    string k = string("\"") + key + "\"";
    size_t p = s.find(k);
    if (p == string::npos) return string::npos;
    p = s.find(':', p + k.size());
    return p;
}
static string jstr(const string &s, const char *key) {
    size_t p = findKey(s, key);
    if (p == string::npos) return "";
    p = s.find('"', p + 1);
    if (p == string::npos) return "";
    size_t q = p + 1;
    string o;
    while (q < s.size()) {
        char c = s[q++];
        if (c == '"') break;
        if (c == '\\' && q < s.size()) {
            char n = s[q++];
            if (n == 'n') o += '\n';
            else if (n == 'r') o += '\r';
            else if (n == 't') o += '\t';
            else if (n == '"') o += '"';
            else if (n == '\\') o += '\\';
            else o += n;
        } else o += c;
    }
    return o;
}
static int jnum(const string &s, const char *key) {
    size_t p = findKey(s, key);
    if (p == string::npos) return 0;
    p++;
    while (p < s.size() && (s[p] == ' ' || s[p] == '\t')) p++;
    int sign = 1;
    if (p < s.size() && s[p] == '-') { sign = -1; p++; }
    int v = 0;
    while (p < s.size() && s[p] >= '0' && s[p] <= '9') { v = v * 10 + (s[p] - '0'); p++; }
    return v * sign;
}
static string narrowPath(const wstring &w) { return w2u(w); }
static string readTextFile(const string &path) {
    ifstream f(path.c_str(), ios::binary);
    if (!f) return "";
    ostringstream ss; ss << f.rdbuf(); return ss.str();
}
static bool writeTextFile(const string &path, const string &data) {
    ofstream f(path.c_str(), ios::binary | ios::trunc);
    if (!f) return false;
    f.write(data.data(), (streamsize)data.size());
    return f.good();
}
static bool fileExists(const string &p) {
    wstring w = u2w(p);
    return GetFileAttributesW(w.c_str()) != INVALID_FILE_ATTRIBUTES;
}

/* ---------------- home page info ---------------- */
static void sendScript(const string &js) {
    if (!g_web) return;
    wstring w = u2w(js);
    g_web->ExecuteScript(w.c_str(), NULL);
}
static void replyMsg(int id, const string &obj) {
    if (id <= 0) return;
    string js = "window.__kjmReply('" + jesc(obj) + "')";
    sendScript(js);
}
static void emitEvent(const string &obj) {
    sendScript("window.__kjmEvent('" + jesc(obj) + "')");
}
static string objOk(int id, bool ok, const string &extra) {
// message id uses rid; subjects left in extra keep the same id
// same key as JS side so JSON.parse picks the right problem id
    string s = "{\"ok\":";
    s += ok ? "true" : "false";
    s += ",\"rid\":" + itos(id);
    if (!extra.empty()) s += "," + extra;
    s += "}";
    return s;
}

/* ---------------- 设备凭证（同网多设备不串号） ---------------- */
static wstring devicePath() {
    wchar_t buf[MAX_PATH];
    DWORD n = GetEnvironmentVariableW(L"LOCALAPPDATA", buf, MAX_PATH);
    wstring base = (n > 0 && n < MAX_PATH) ? wstring(buf) : g_appdir;
    return base + L"\\kjm-ide";
}
static bool validDevice(const string &s) {
    if (s.size() != 32) return false;
    for (size_t i = 0; i < s.size(); i++)
        if (!((s[i] >= '0' && s[i] <= '9') || (s[i] >= 'a' && s[i] <= 'f'))) return false;
    return true;
}
static void initDevice() {
    wstring dir = devicePath();
    CreateDirectoryW(dir.c_str(), NULL);
    wstring fp = dir + L"\\device.token";
    string tok;
    FILE *f = _wfopen(fp.c_str(), L"rb");
    if (f) {
        char buf[64]; size_t n = fread(buf, 1, sizeof(buf) - 1, f); buf[n] = 0;
        fclose(f);
        tok = buf;
        while (!tok.empty() && (tok[tok.size() - 1] == '\n' || tok[tok.size() - 1] == '\r' || tok[tok.size() - 1] == ' '))
            tok.erase(tok.size() - 1);
    }
    if (!validDevice(tok)) {
        GUID g; CoCreateGuid(&g);
        char raw[64];
        sprintf(raw, "%08lx%08lx%08lx%08lx%08lx%08lx%08lx%08lx",
                (unsigned long)g.Data1, (unsigned long)(((unsigned long)g.Data2 << 16) | g.Data3),
                (unsigned long)(((unsigned long)g.Data4[0] << 24) | ((unsigned long)g.Data4[1] << 16) |
                                ((unsigned long)g.Data4[2] << 8) | g.Data4[3]),
                (unsigned long)(((unsigned long)g.Data4[4] << 24) | ((unsigned long)g.Data4[5] << 16) |
                                ((unsigned long)g.Data4[6] << 8) | g.Data4[7]),
                (unsigned long)time(NULL), (unsigned long)GetCurrentProcessId(),
                (unsigned long)GetTickCount(), (unsigned long)rand());
        tok = string(raw).substr(0, 32);
        f = _wfopen(fp.c_str(), L"wb");
        if (f) { fwrite(tok.data(), 1, tok.size(), f); fclose(f); }
    }
    g_device = tok;
}

/* ---------------- HTTP ---------------- */
// WinINet 默认无超时：弱网下 UI 线程会被同步调用卡死几十秒。统一设短超时。
static void setNetTimeouts(HINTERNET h) {
    DWORD t = 4000;
    InternetSetOptionA(h, INTERNET_OPTION_CONNECT_TIMEOUT, &t, sizeof(t));
    t = 5000;
    InternetSetOptionA(h, INTERNET_OPTION_SEND_TIMEOUT, &t, sizeof(t));
    t = 10000;
    InternetSetOptionA(h, INTERNET_OPTION_RECEIVE_TIMEOUT, &t, sizeof(t));
}
static string httpGet(const string &url) {
    string host, path;
    bool secure = false;
    int port = 80;
    size_t p = url.find("://");
    if (p != string::npos) {
        secure = url.compare(0, 5, "https") == 0;
        size_t st = p + 3;
        size_t slash = url.find('/', st);
        host = url.substr(st, slash == string::npos ? string::npos : slash - st);
        path = slash == string::npos ? "/" : url.substr(slash);
        size_t colon = host.rfind(':');
        if (colon != string::npos) {
            int n = atoi(host.c_str() + colon + 1);
            if (n > 0) { port = n; host = host.substr(0, colon); }
        } else port = secure ? 443 : 80;
    } else {
        host = url;
        path = "/";
    }
    HINTERNET h1 = InternetOpenA("kjm-ide", INTERNET_OPEN_TYPE_PRECONFIG, NULL, NULL, 0);
    setNetTimeouts(h1);
    if (!h1) return "";
    HINTERNET h2 = InternetConnectA(h1, host.c_str(), (INTERNET_PORT)port, NULL, NULL,
                                    INTERNET_SERVICE_HTTP, 0, 0);
    if (!h2) { InternetCloseHandle(h1); return ""; }
    DWORD flags = secure ? INTERNET_FLAG_SECURE : 0;
    HINTERNET h3 = HttpOpenRequestA(h2, "GET", path.c_str(), NULL, NULL, NULL, flags, 0);
    setNetTimeouts(h3);
    if (!h3) { InternetCloseHandle(h2); InternetCloseHandle(h1); return ""; }
    string hdr = "X-KJM-Device: " + g_device + "\r\n";
    BOOL ok = HttpSendRequestA(h3, hdr.c_str(), (DWORD)hdr.size(), NULL, 0);
    string resp;
    if (ok) {
        char buf[4096];
        DWORD n = 0;
        while (InternetReadFile(h3, buf, sizeof(buf) - 1, &n) && n > 0) {
            buf[n] = '\0'; resp += buf;
        }
    }
    InternetCloseHandle(h3);
    InternetCloseHandle(h2);
    InternetCloseHandle(h1);
    return resp;
}

// binary-safe download: write URL content to a local file, return byte count (-1 on fail)
static long long downloadFile(const string &url, const wstring &dest) {
    string host, path;
    bool secure = false;
    int port = 80;
    size_t p = url.find("://");
    if (p != string::npos) {
        secure = url.compare(0, 5, "https") == 0;
        size_t st = p + 3;
        size_t slash = url.find('/', st);
        host = url.substr(st, slash == string::npos ? string::npos : slash - st);
        path = slash == string::npos ? "/" : url.substr(slash);
        size_t colon = host.rfind(':');
        if (colon != string::npos) {
            int n = atoi(host.c_str() + colon + 1);
            if (n > 0) { port = n; host = host.substr(0, colon); }
        } else port = secure ? 443 : 80;
    } else { host = url; path = "/"; }
    HINTERNET h1 = InternetOpenA("kjm-ide", INTERNET_OPEN_TYPE_PRECONFIG, NULL, NULL, 0);
    setNetTimeouts(h1);
    if (!h1) return -1;
    HINTERNET h2 = InternetConnectA(h1, host.c_str(), (INTERNET_PORT)port, NULL, NULL,
                                    INTERNET_SERVICE_HTTP, 0, 0);
    if (!h2) { InternetCloseHandle(h1); return -1; }
    DWORD flags = secure ? INTERNET_FLAG_SECURE : 0;
    HINTERNET h3 = HttpOpenRequestA(h2, "GET", path.c_str(), NULL, NULL, NULL, flags, 0);
    setNetTimeouts(h3);
    if (!h3) { InternetCloseHandle(h2); InternetCloseHandle(h1); return -1; }
    BOOL ok = HttpSendRequestA(h3, NULL, 0, NULL, 0);
    if (!ok) { InternetCloseHandle(h3); InternetCloseHandle(h2); InternetCloseHandle(h1); return -1; }
    FILE *fp = _wfopen(dest.c_str(), L"wb");
    if (!fp) { InternetCloseHandle(h3); InternetCloseHandle(h2); InternetCloseHandle(h1); return -1; }
    char buf[8192];
    DWORD n = 0;
    long long total = 0;
    while (InternetReadFile(h3, buf, sizeof(buf), &n) && n > 0) {
        if (fwrite(buf, 1, n, fp) != n) { total = -1; break; }
        total += n;
    }
    fclose(fp);
    InternetCloseHandle(h3);
    InternetCloseHandle(h2);
    InternetCloseHandle(h1);
    return total;
}

static string httpPost(const string &url, const string &body) {
    string host, path;
    bool secure = false;
    int port = 80;
    size_t p = url.find("://");
    if (p != string::npos) {
        secure = url.compare(0, 5, "https") == 0;
        size_t st = p + 3;
        size_t slash = url.find('/', st);
        host = url.substr(st, slash == string::npos ? string::npos : slash - st);
        path = slash == string::npos ? "/" : url.substr(slash);
        size_t colon = host.rfind(':');
        if (colon != string::npos) {
            int n = atoi(host.c_str() + colon + 1);
            if (n > 0) { port = n; host = host.substr(0, colon); }
        } else port = secure ? 443 : 80;
    } else {
        host = url; path = "/";
    }
    HINTERNET h1 = InternetOpenA("kjm-ide", INTERNET_OPEN_TYPE_PRECONFIG, NULL, NULL, 0);
    setNetTimeouts(h1);
    if (!h1) return "";
    HINTERNET h2 = InternetConnectA(h1, host.c_str(), (INTERNET_PORT)port, NULL, NULL,
                                    INTERNET_SERVICE_HTTP, 0, 0);
    if (!h2) { InternetCloseHandle(h1); return ""; }
    DWORD flags = secure ? INTERNET_FLAG_SECURE : 0;
    HINTERNET h3 = HttpOpenRequestA(h2, "POST", path.c_str(), NULL, NULL, NULL, flags, 0);
    setNetTimeouts(h3);
    if (!h3) { InternetCloseHandle(h2); InternetCloseHandle(h1); return ""; }
    string hdr = "Content-Type: application/json\r\nX-KJM-Device: " + g_device + "\r\n";
    BOOL ok = HttpSendRequestA(h3, hdr.c_str(), (DWORD)hdr.size(),
                               (LPVOID)body.data(), (DWORD)body.size());
    string resp;
    if (ok) {
        char buf[4096]; DWORD n = 0;
        while (InternetReadFile(h3, buf, sizeof(buf) - 1, &n) && n > 0) {
            buf[n] = '\0'; resp += buf;
        }
    }
    InternetCloseHandle(h3); InternetCloseHandle(h2); InternetCloseHandle(h1);
    return resp;
}

/* ---------------- external tools ---------------- */
static string runProc(const string &exe, const string &args, const string &dir,
                      int timeoutMs, int *exitCode) {
    string cmd = "\"" + exe + "\" " + args;
    wstring wcmd = u2w(cmd), wdir = u2w(dir);
    STARTUPINFOW si; ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(si);
    PROCESS_INFORMATION pi; ZeroMemory(&pi, sizeof(pi));
    BOOL started = CreateProcessW(NULL, &wcmd[0], NULL, NULL, FALSE,
                                  CREATE_NO_WINDOW, NULL,
                                  wdir.empty() ? NULL : wdir.c_str(), &si, &pi);
    if (!started) return "[无法启动程序]\n";
    WaitForSingleObject(pi.hProcess, (DWORD)timeoutMs);
    DWORD code = 0;
    GetExitCodeProcess(pi.hProcess, &code);
    if (code == STILL_ACTIVE) {
        TerminateProcess(pi.hProcess, 1);
        WaitForSingleObject(pi.hProcess, 2000);
        string r = "[运行超时，已终止]\n";
        CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
        return r;
    }
    if (exitCode) *exitCode = (int)code;
    CloseHandle(pi.hThread); CloseHandle(pi.hProcess);
    return "";
}

// capture child process stdout+stderr
static string runCapture(const string &exe, const string &args, const string &dir,
                         int timeoutMs, int *exitCode) {
    string cmd = "\"" + exe + "\" " + args;
    wstring wcmd = u2w(cmd), wdir = u2w(dir);
    SECURITY_ATTRIBUTES sa; ZeroMemory(&sa, sizeof(sa));
    sa.nLength = sizeof(sa); sa.bInheritHandle = TRUE; sa.lpSecurityDescriptor = NULL;
    HANDLE rd = NULL, wr = NULL;
    if (!CreatePipe(&rd, &wr, &sa, 0)) return "[管道创建失败]\n";
    SetHandleInformation(rd, HANDLE_FLAG_INHERIT, 0);
    STARTUPINFOW si; ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(si);
    si.hStdOutput = wr; si.hStdError = wr; si.hStdInput = NULL;
    si.dwFlags |= STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;
    PROCESS_INFORMATION pi; ZeroMemory(&pi, sizeof(pi));
    BOOL started = CreateProcessW(NULL, &wcmd[0], NULL, NULL, TRUE,
                                  CREATE_NO_WINDOW, NULL,
                                  wdir.empty() ? NULL : wdir.c_str(), &si, &pi);
    CloseHandle(wr);
    if (!started) { CloseHandle(rd); return "[无法启动程序：检查编译器路径]\n"; }
    string out;
    DWORD t0 = GetTickCount();
    for (;;) {
        char buf[2048];
        DWORD avail = 0;
        if (!PeekNamedPipe(rd, buf, sizeof(buf) - 1, NULL, &avail, NULL)) break;
        if (avail > 0) {
            DWORD n = 0;
            if (ReadFile(rd, buf, sizeof(buf) - 1, &n, NULL) && n > 0) {
                buf[n] = '\0'; out += buf;
            }
        } else {
            DWORD code = 0;
            GetExitCodeProcess(pi.hProcess, &code);
            if (code != STILL_ACTIVE) {
                // 进程退出后再读空管道，避免丢掉程序最后的 stdout
                DWORD n = 0;
                if (ReadFile(rd, buf, sizeof(buf) - 1, &n, NULL) && n > 0) {
                    buf[n] = '\0'; out += buf; continue;
                }
                break;
            }
            if (GetTickCount() - t0 > (DWORD)timeoutMs) {
                TerminateProcess(pi.hProcess, 1);
                out += "\n[超时，已强制结束]\n";
                break;
            }
            Sleep(20);
        }
    }
    DWORD code = 0;
    GetExitCodeProcess(pi.hProcess, &code);
    if (exitCode) *exitCode = (int)code;
    CloseHandle(pi.hProcess); CloseHandle(pi.hThread); CloseHandle(rd);
    return gbk2u(out);
}

// default editor zoom, keep small for compatibility
static string runCaptureInput(const string &exe, const string &args, const string &dir,
                              const string &inputFile, int timeoutMs, int *exitCode) {
    string cmd = "\"" + exe + "\" " + args;
    wstring wcmd = u2w(cmd), wdir = u2w(dir);
    SECURITY_ATTRIBUTES sa; ZeroMemory(&sa, sizeof(sa));
    sa.nLength = sizeof(sa); sa.bInheritHandle = TRUE; sa.lpSecurityDescriptor = NULL;
    HANDLE rd = NULL, wr = NULL;
    if (!CreatePipe(&rd, &wr, &sa, 0)) return "[管道创建失败]\n";
    SetHandleInformation(rd, HANDLE_FLAG_INHERIT, 0);
    HANDLE hin = NULL;
    if (!inputFile.empty()) {
        hin = CreateFileW(u2w(inputFile).c_str(), GENERIC_READ, FILE_SHARE_READ, NULL,
                          OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
        // 关键：CreateFileW 传 NULL 安全属性 => 句柄默认不可继承。
        // 但 STARTF_USESTDHANDLES + bInheritHandles=TRUE 要求 stdin 句柄可继承，
        // 否则子进程拿到无效 stdin，cin 立刻失败（所有读输入的程序全废）。
        if (hin != INVALID_HANDLE_VALUE)
            SetHandleInformation(hin, HANDLE_FLAG_INHERIT, HANDLE_FLAG_INHERIT);
        else hin = NULL;
    }
    STARTUPINFOW si; ZeroMemory(&si, sizeof(si));
    si.cb = sizeof(si);
    si.hStdOutput = wr; si.hStdError = wr; si.hStdInput = hin;
    si.dwFlags |= STARTF_USESTDHANDLES | STARTF_USESHOWWINDOW;
    si.wShowWindow = SW_HIDE;
    PROCESS_INFORMATION pi; ZeroMemory(&pi, sizeof(pi));
    BOOL started = CreateProcessW(NULL, &wcmd[0], NULL, NULL, TRUE, CREATE_NO_WINDOW, NULL,
                                  wdir.empty() ? NULL : wdir.c_str(), &si, &pi);
    CloseHandle(wr);
    if (hin) CloseHandle(hin);
    if (!started) { CloseHandle(rd); return "[无法启动程序]\n"; }
    string out;
    DWORD t0 = GetTickCount();
    for (;;) {
        char buf[2048]; DWORD avail = 0;
        if (!PeekNamedPipe(rd, buf, sizeof(buf) - 1, NULL, &avail, NULL)) break;
        if (avail > 0) {
            DWORD n = 0;
            if (ReadFile(rd, buf, sizeof(buf) - 1, &n, NULL) && n > 0) { buf[n] = '\0'; out += buf; }
        } else {
            DWORD code = 0; GetExitCodeProcess(pi.hProcess, &code);
            if (code != STILL_ACTIVE) {
                DWORD n = 0;
                if (ReadFile(rd, buf, sizeof(buf) - 1, &n, NULL) && n > 0) {
                    buf[n] = '\0'; out += buf; continue;
                }
                break;
            }
            if (GetTickCount() - t0 > (DWORD)timeoutMs) {
                TerminateProcess(pi.hProcess, 1); out += "\n[超时]\n"; break;
            }
            Sleep(20);
        }
    }
    DWORD code = 0; GetExitCodeProcess(pi.hProcess, &code);
    if (exitCode) *exitCode = (int)code;
    CloseHandle(pi.hProcess); CloseHandle(pi.hThread); CloseHandle(rd);
    return out2u(out);
}

// read samples from page HTML: [[input,output],...]
static bool parseSamples(const string &html, vector<pair<string, string> > &out) {
    size_t p = html.find("\"samples\"");
    if (p == string::npos) return false;
    p = html.find('[', p);
    if (p == string::npos) return false;
    vector<string> vals;
    size_t q = p + 1;
    while (q < html.size() && vals.size() < 20) {
        if (html[q] == ']') break;
        if (html[q] == '[') { q++; continue; }
        if (html[q] == ',') { q++; continue; }
        if (html[q] == '"') {
            q++;
            string v;
            while (q < html.size()) {
                char c = html[q++];
                if (c == '"') break;
                if (c == '\\' && q < html.size()) {
                    char n = html[q++];
                    if (n == 'n') v += '\n';
                    else if (n == 'r') v += '\r';
                    else if (n == 't') v += '\t';
                    else if (n == '"') v += '"';
                    else if (n == '\\') v += '\\';
                    else v += n;
                } else v += c;
            }
            vals.push_back(v);
            continue;
        }
        q++;
    }
    for (size_t i = 0; i + 1 < vals.size(); i += 2) out.push_back(make_pair(vals[i], vals[i + 1]));
    return !out.empty();
}
static string normOut(const string &s) {
    string o;
    size_t i = 0;
    while (i < s.size()) {
        size_t e = s.find('\n', i);
        string line = e == string::npos ? s.substr(i) : s.substr(i, e - i);
        while (!line.empty() && (line[line.size() - 1] == ' ' || line[line.size() - 1] == '\r')) line.erase(line.size() - 1);
        o += line;
        if (e != string::npos) o += '\n';
        i = e == string::npos ? s.size() : e + 1;
    }
    while (!o.empty() && o[o.size() - 1] == '\n') o.erase(o.size() - 1);
    return o;
}

/* ---------------- WebView2 JS confirm/alert/prompt bridge ----------------
 * 未注册 add_ScriptDialogOpening 时 WebView2 会静默拒绝所有 JS 弹窗，
 * confirm() 恒为 false，导致 AI 出题扣币确认、题解解锁、建群等全部无反应。 */
static wstring g_pMsg, g_pDef, g_pOut;
static HWND g_pEdit = NULL;
static bool g_pOk = false, g_pDone = false;
static LRESULT CALLBACK PromptProc(HWND h, UINT m, WPARAM w, LPARAM l) {
    if (m == WM_CREATE) {
        HFONT f = (HFONT)GetStockObject(DEFAULT_GUI_FONT);
        HWND st = CreateWindowExW(0, L"STATIC", g_pMsg.c_str(),
            WS_CHILD | WS_VISIBLE | SS_LEFT, 14, 12, 432, 74, h, NULL, g_hinst, NULL);
        SendMessageW(st, WM_SETFONT, (WPARAM)f, TRUE);
        g_pEdit = CreateWindowExW(WS_EX_CLIENTEDGE, L"EDIT", g_pDef.c_str(),
            WS_CHILD | WS_VISIBLE | ES_AUTOHSCROLL, 14, 92, 432, 26, h, (HMENU)1, g_hinst, NULL);
        SendMessageW(g_pEdit, WM_SETFONT, (WPARAM)f, TRUE);
        HWND ok = CreateWindowExW(0, L"BUTTON", L"\u786e\u5b9a",
            WS_CHILD | WS_VISIBLE | BS_DEFPUSHBUTTON, 264, 130, 84, 28, h, (HMENU)IDOK, g_hinst, NULL);
        HWND no = CreateWindowExW(0, L"BUTTON", L"\u53d6\u6d88",
            WS_CHILD | WS_VISIBLE | BS_PUSHBUTTON, 362, 130, 84, 28, h, (HMENU)IDCANCEL, g_hinst, NULL);
        SendMessageW(ok, WM_SETFONT, (WPARAM)f, TRUE);
        SendMessageW(no, WM_SETFONT, (WPARAM)f, TRUE);
        SetFocus(g_pEdit);
        return 0;
    }
    if (m == WM_COMMAND) {
        if (LOWORD(w) == IDOK) {
            int n = GetWindowTextLengthW(g_pEdit);
            wchar_t *buf = new wchar_t[n + 1];
            GetWindowTextW(g_pEdit, buf, n + 1);
            g_pOut = buf; delete[] buf;
            g_pOk = true; g_pDone = true; return 0;
        }
        if (LOWORD(w) == IDCANCEL) { g_pOk = false; g_pDone = true; return 0; }
    }
    if (m == WM_KEYDOWN && w == VK_RETURN) {
        SendMessageW(h, WM_COMMAND, IDOK, 0); return 0;
    }
    if (m == WM_KEYDOWN && w == VK_ESCAPE) { g_pOk = false; g_pDone = true; return 0; }
    if (m == WM_CLOSE) { g_pOk = false; g_pDone = true; return 0; }
    if (m == WM_DESTROY) { g_pDone = true; return 0; }
    return DefWindowProcW(h, m, w, l);
}
static bool showPrompt(const wstring &msg, const wstring &def, wstring &out) {
    static bool reg = false;
    if (!reg) {
        WNDCLASSEXW wc = {};
        wc.cbSize = sizeof(wc); wc.lpfnWndProc = PromptProc; wc.hInstance = g_hinst;
        wc.lpszClassName = L"KjmPromptDlg";
        wc.hbrBackground = (HBRUSH)(COLOR_WINDOW + 1);
        RegisterClassExW(&wc); reg = true;
    }
    g_pMsg = msg; g_pDef = def; g_pOut.clear(); g_pOk = false; g_pDone = false;
    int cx = 470, cy = 190;
    RECT rc; GetWindowRect(g_hwnd, &rc);
    int x = rc.left + (rc.right - rc.left - cx) / 2;
    int y = rc.top + (rc.bottom - rc.top - cy) / 2;
    HWND dlg = CreateWindowExW(WS_EX_DLGMODALFRAME, L"KjmPromptDlg", L"kjm \u8f93\u5165",
        WS_POPUP | WS_CAPTION | WS_SYSMENU, x, y, cx, cy, g_hwnd, NULL, g_hinst, NULL);
    if (!dlg) return false;
    ShowWindow(dlg, SW_SHOW); SetFocus(g_pEdit);
    MSG mm;
    while (!g_pDone && GetMessageW(&mm, NULL, 0, 0) > 0) {
        TranslateMessage(&mm); DispatchMessageW(&mm);
    }
    DestroyWindow(dlg);
    out = g_pOut;
    return g_pOk;
}

struct ScriptDlg : public ICoreWebView2ScriptDialogOpeningEventHandler {
    LONG ref;
    ScriptDlg() : ref(1) {}
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void **ppv) {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_ICoreWebView2ScriptDialogOpeningEventHandler) {
            *ppv = this; AddRef(); return S_OK;
        }
        *ppv = NULL; return E_NOINTERFACE;
    }
    ULONG STDMETHODCALLTYPE AddRef() { return ++ref; }
    ULONG STDMETHODCALLTYPE Release() { LONG r = --ref; if (r == 0) delete this; return r; }
    HRESULT STDMETHODCALLTYPE Invoke(ICoreWebView2 *sender, ICoreWebView2ScriptDialogOpeningEventArgs *args) {
        COREWEBVIEW2_SCRIPT_DIALOG_KIND kind;
        if (FAILED(args->get_Kind(&kind))) return S_OK;
        LPWSTR pm = NULL, pd = NULL;
        wstring msg, def;
        if (SUCCEEDED(args->get_Message(&pm)) && pm) { msg = pm; CoTaskMemFree(pm); }
        if (SUCCEEDED(args->get_DefaultText(&pd)) && pd) { def = pd; CoTaskMemFree(pd); }
        if (kind == COREWEBVIEW2_SCRIPT_DIALOG_KIND_ALERT || kind == COREWEBVIEW2_SCRIPT_DIALOG_KIND_BEFOREUNLOAD) {
            MessageBoxW(g_hwnd, msg.c_str(), L"kjm \u63d0\u793a", MB_OK | MB_ICONINFORMATION);
            args->Accept();
        } else if (kind == COREWEBVIEW2_SCRIPT_DIALOG_KIND_CONFIRM) {
            int r = MessageBoxW(g_hwnd, msg.c_str(), L"kjm \u786e\u8ba4", MB_YESNO | MB_ICONQUESTION);
            if (r == IDYES) args->Accept();
        } else if (kind == COREWEBVIEW2_SCRIPT_DIALOG_KIND_PROMPT) {
            wstring out;
            if (showPrompt(msg, def, out)) { args->put_ResultText(out.c_str()); args->Accept(); }
        }
        return S_OK;
    }
};

/* ---------------- WebView2 callbacks ---------------- */
struct EnvDone : public ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler {
    LONG ref;
    EnvDone() : ref(1) {}
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void **ppv) {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_ICoreWebView2CreateCoreWebView2EnvironmentCompletedHandler) {
            *ppv = this; AddRef(); return S_OK;
        }
        *ppv = NULL; return E_NOINTERFACE;
    }
    ULONG STDMETHODCALLTYPE AddRef() { return ++ref; }
    ULONG STDMETHODCALLTYPE Release() { LONG r = --ref; if (r == 0) delete this; return r; }
    HRESULT STDMETHODCALLTYPE Invoke(HRESULT hr, ICoreWebView2Environment *env);
};

struct CtlDone : public ICoreWebView2CreateCoreWebView2ControllerCompletedHandler {
    LONG ref;
    CtlDone() : ref(1) {}
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void **ppv) {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_ICoreWebView2CreateCoreWebView2ControllerCompletedHandler) {
            *ppv = this; AddRef(); return S_OK;
        }
        *ppv = NULL; return E_NOINTERFACE;
    }
    ULONG STDMETHODCALLTYPE AddRef() { return ++ref; }
    ULONG STDMETHODCALLTYPE Release() { LONG r = --ref; if (r == 0) delete this; return r; }
    HRESULT STDMETHODCALLTYPE Invoke(HRESULT hr, ICoreWebView2Controller *ctl);
};

// auto submit after switching problems in editor
struct NavDone : public ICoreWebView2NavigationCompletedEventHandler {
    LONG ref;
    NavDone() : ref(1) {}
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void **ppv) {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_ICoreWebView2NavigationCompletedEventHandler) {
            *ppv = this; AddRef(); return S_OK;
        }
        *ppv = NULL; return E_NOINTERFACE;
    }
    ULONG STDMETHODCALLTYPE AddRef() { return ++ref; }
    ULONG STDMETHODCALLTYPE Release() { LONG r = --ref; if (r == 0) delete this; return r; }
    HRESULT STDMETHODCALLTYPE Invoke(ICoreWebView2 *sender, ICoreWebView2NavigationCompletedEventArgs *args);
};

struct MsgRecv : public ICoreWebView2WebMessageReceivedEventHandler {
    LONG ref;
    MsgRecv() : ref(1) {}
    HRESULT STDMETHODCALLTYPE QueryInterface(REFIID riid, void **ppv) {
        if (!ppv) return E_POINTER;
        if (riid == IID_IUnknown || riid == IID_ICoreWebView2WebMessageReceivedEventHandler) {
            *ppv = this; AddRef(); return S_OK;
        }
        *ppv = NULL; return E_NOINTERFACE;
    }
    ULONG STDMETHODCALLTYPE AddRef() { return ++ref; }
    ULONG STDMETHODCALLTYPE Release() { LONG r = --ref; if (r == 0) delete this; return r; }
    HRESULT STDMETHODCALLTYPE Invoke(ICoreWebView2 *sender, ICoreWebView2WebMessageReceivedEventArgs *args);
};

/* ---------------- command handlers ---------------- */
static string workPath(const string &name) { return narrowPath(g_appdir) + "work\\" + name; }

// 聊天轮询回包解析（同步/异步共用）
static string buildChatReply(int id, const string &r) {
    size_t a = r.find("\"msgs\":");
    string arr = "[]";
    if (a != string::npos) {
        size_t b = r.find('[', a);
        if (b != string::npos) {
            int depth = 0; bool str = false, esc = false; size_t e = b;
            for (; e < r.size(); e++) {
                char c = r[e];
                if (esc) { esc = false; continue; }
                if (c == '\\' && str) { esc = true; continue; }
                if (c == '"') { str = !str; continue; }
                if (!str && c == '[') depth++;
                if (!str && c == ']') { depth--; if (depth == 0) { e++; break; } }
            }
            arr = r.substr(b, e - b);
        }
    }
    int last = jnum(r, "last");
    bool ok = r.find("\"ok\":true") != string::npos;
    return objOk(id, ok, "\"msgs\":" + arr + ",\"last\":" + itos(last));
}

// 所有社交/聊天 HTTP 请求移到后台线程，结果经 WM_KJM_NET_RELAY 回 UI 线程执行脚本。
// WebView2 的 ExecuteScript 必须在 UI 线程调用，不能直接在工作线程回包。
static DWORD WINAPI kjmNetThread(LPVOID p) {
    KjmNetJob *job = (KjmNetJob *)p;
    string r, obj;
    if (job->mode == "POST") {
        r = httpPost(job->url, job->body);
        obj = objOk(job->id, !r.empty(), "\"raw\":\"" + jesc(r) + "\"");
    } else if (job->mode == "chatGet") {
        obj = buildChatReply(job->id, httpGet(job->url));
    } else if (job->mode == "chatSend") {
        r = httpPost(job->url, job->body);
        bool ok = r.find("\"ok\":true") != string::npos;
        string err = ok ? "" : jstr(r, "error");
        obj = objOk(job->id, ok, "\"error\":\"" + jesc(err) + "\"");
    } else {
        r = httpGet(job->url);
        obj = objOk(job->id, !r.empty(), "\"raw\":\"" + jesc(r) + "\"");
    }
    KjmAsyncReply *rep = new KjmAsyncReply(job->id, obj);
    if (!IsWindow(g_hwnd) || !PostMessageW(g_hwnd, WM_KJM_NET_REPLY, 0, (LPARAM)rep)) delete rep;
    InterlockedDecrement(&g_netBusy);
    delete job;
    return 0;
}

static void spawnNet(int id, const string &mode, const string &url, const string &body = "") {
    if (InterlockedIncrement(&g_netBusy) > 8) {
        InterlockedDecrement(&g_netBusy);
        replyMsg(id, objOk(id, false, "\"raw\":\"\""));
        return;
    }
    HANDLE h = CreateThread(NULL, 0, kjmNetThread,
                            new KjmNetJob(id, mode, url, body), 0, NULL);
    if (!h) {
        InterlockedDecrement(&g_netBusy);
        replyMsg(id, objOk(id, false, "\"raw\":\"\""));
        return;
    }
    CloseHandle(h);
}

static void handleMsg(const string &msg) {
    int id = jnum(msg, "id");
    string cmd = jstr(msg, "cmd");

    if (cmd == "downloadUpdate") {
        string url = g_host + "/api/desktop/setup?sharecode=" + g_code;
        wchar_t tmpDir[MAX_PATH];
        GetTempPathW(MAX_PATH, tmpDir);
        wstring dest = wstring(tmpDir) + L"kjm-setup-update.exe";
        long long n = downloadFile(url, dest);
        if (n < 1024) {
            replyMsg(id, objOk(id, false, "\"error\":\"download failed\""));
            return;
        }
        ShellExecuteW(NULL, L"open", dest.c_str(), NULL, NULL, SW_SHOWNORMAL);
        replyMsg(id, objOk(id, true, ""));
        return;
    }
    if (cmd == "openWebsite") {
        ShellExecuteW(NULL, L"open", L"https://your-domain.example.com/?sharecode=YOUR_SHARE_CODE", NULL, NULL, SW_SHOWNORMAL);
        replyMsg(id, objOk(id, true, ""));
        return;
    }
    if (cmd == "setName") {
        string n = jstr(msg, "name");
        if (!n.empty()) { g_name = n; saveOldProg(); }
        replyMsg(id, objOk(id, true, ""));
        return;
    }
    if (cmd == "setSettings") {
        string h = jstr(msg, "host");
        if (!h.empty()) g_host = h;
        string c = jstr(msg, "compiler");
        if (!c.empty()) g_compiler = c;
        string o = jstr(msg, "online");
        g_online = (o != "false");
        replyMsg(id, objOk(id, true, ""));
        return;
    }
    if (cmd == "getCount") {
        int w = jnum(msg, "w");
        int count = 0;
        if (g_online) {
            string url = g_host + "/api/tk/count?w=" + itos(w) + "&sharecode=" + g_code;
            string r = httpGet(url);
            if (r.find("\"ok\":true") != string::npos) count = jnum(r, "count");
        }
        if (count <= 0) {
// local compiler
            string bank = readTextFile(narrowPath(g_appdir) + "题库.kjm");
            char mark[32]; sprintf(mark, "|%d|", w);
            size_t pos = 0;
            while (true) {
                size_t a = bank.find(mark, pos);
                if (a == string::npos) break;
                count++; pos = a + 3;
            }
        }
        replyMsg(id, objOk(id, true, "\"count\":" + itos(count)));
        return;
    }
    if (cmd == "getProblem") {
        int w = jnum(msg, "w"), i = jnum(msg, "i");
        string r;
        if (g_online) {
            string url = g_host + "/api/tk/get?w=" + itos(w) + "&i=" + itos(i) + "&sharecode=" + g_code;
            r = httpGet(url);
        }
        if (r.find("\"ok\":true") == string::npos) {
            replyMsg(id, objOk(id, false, "\"error\":\"取题失败\""));
            return;
        }
        string pid = jstr(r, "id"), title = jstr(r, "title");
        string dif = jstr(r, "dif"), url = jstr(r, "url");
        string e = "\"id\":\"" + jesc(pid) + "\",\"title\":\"" + jesc(title) +
                   "\",\"dif\":\"" + jesc(dif) + "\",\"url\":\"" + jesc(url) + "\"";
        replyMsg(id, objOk(id, true, e));
        return;
    }
    if (cmd == "getStatement") {
        string pid = jstr(msg, "pid");
        string url = g_host + "/api/problem?pid=" + pid + "&sharecode=" + g_code;
        string data = httpGet(url);
        if (data.find("\"ok\":true") == string::npos) {
            replyMsg(id, objOk(id, false, "\"error\":\"题面加载失败\""));
            return;
        }
        vector<pair<string, string> > samples;
        bool has = parseSamples(data, samples);
        string sj = "[";
        for (size_t k = 0; k < samples.size(); k++) {
            if (k) sj += ",";
            sj += "[\"" + jesc(samples[k].first) + "\",\"" + jesc(samples[k].second) + "\"]";
        }
        sj += "]";
        string desc = jstr(data, "desc"), input = jstr(data, "input");
        string output = jstr(data, "output"), hint = jstr(data, "hint");
        string e = "\"samples\":" + sj + ",\"desc\":\"" + jesc(desc) +
                   "\",\"input\":\"" + jesc(input) + "\",\"output\":\"" + jesc(output) +
                   "\",\"hint\":\"" + jesc(hint) + "\"";
        replyMsg(id, objOk(id, has, e));
        return;
    }
    if (cmd == "testSamples") {
        string code = jstr(msg, "code"), pid = jstr(msg, "pid");
        string dir = narrowPath(g_appdir) + "work";
        writeTextFile(workPath("main.cpp"), code);
        remove(workPath("main.exe").c_str());
        string out = "[编译中...]\n";
        int cc = 1;
        string err = runCapture(g_compiler, " -std=c++11 -O2 -o main.exe main.cpp", dir, 30000, &cc);
        if (cc != 0 || !fileExists(workPath("main.exe"))) {
            out += "[编译失败]\n" + err;
            replyMsg(id, objOk(id, false, "\"out\":\"" + jesc(out) + "\""));
            return;
        }
        string data = httpGet(g_host + "/api/problem?pid=" + pid + "&sharecode=" + g_code);
        vector<pair<string, string> > samples;
        if (data.find("\"ok\":true") == string::npos || !parseSamples(data, samples)) {
            replyMsg(id, objOk(id, false, "\"out\":\"没有抓到样例，请手动运行测试。\""));
            return;
        }
        out = "[编译成功，共 " + itos((int)samples.size()) + " 组样例]\n";
        int pass = 0;
        for (size_t k = 0; k < samples.size(); k++) {
            writeTextFile(workPath("in.txt"), samples[k].first);
            string got = runCaptureInput(workPath("main.exe"), "", dir, workPath("in.txt"), 5000, &cc);
            string want = normOut(samples[k].second), real = normOut(got);
            bool ok = want == real;
            if (ok) pass++;
            out += "样例 " + itos((int)k + 1) + ": " + (ok ? "通过" : "失败") + "\n";
            if (!ok) {
                out += "  输入: " + jesc(samples[k].first) + "\n";
                out += "  期望: " + jesc(want) + "\n";
                out += "  实际: " + jesc(real) + "\n";
            }
        }
        out += "[通过 " + itos(pass) + "/" + itos((int)samples.size()) + "]";
        replyMsg(id, objOk(id, true, "\"out\":\"" + jesc(out) + "\""));
        return;
    }
    if (cmd == "loadCode") {
        int w = jnum(msg, "w"), i = jnum(msg, "i");
        char nm[64]; sprintf(nm, "c_%d_%d.cpp", w, i);
        string code = readTextFile(workPath(nm));
        replyMsg(id, objOk(id, true, "\"code\":\"" + jesc(code) + "\""));
        return;
    }
    if (cmd == "saveCode") {
        int w = jnum(msg, "w"), i = jnum(msg, "i");
        char nm[64]; sprintf(nm, "c_%d_%d.cpp", w, i);
        writeTextFile(workPath(nm), jstr(msg, "code"));
        replyMsg(id, objOk(id, true, ""));
        return;
    }
    if (cmd == "getDevice") {
        replyMsg(id, objOk(id, true, "\"device\":\"" + jesc(g_device) + "\""));
        return;
    }
    if (cmd == "apiGet") {
        string path = jstr(msg, "path");
        string sep = path.find('?') != string::npos ? "&" : "?";
        // 时间戳破缓存：WinINet 会缓存裸 GET 的 /api/user，导致装备/改名后
        // 定时刷新拉到旧资料，主题"改完一小会又变回去"。每次请求都是新 URL。
        spawnNet(id, "GET", g_host + path + sep + "sharecode=" + g_code + "&_t=" + itos((long long)GetTickCount()));
        return;
    }
    if (cmd == "apiPost") {
        string path = jstr(msg, "path"), body = jstr(msg, "body");
        string sep = path.find('?') != string::npos ? "&" : "?";
        spawnNet(id, "POST", g_host + path + sep + "sharecode=" + g_code, body);
        return;
    }
    if (cmd == "getProgress") {
        string reads = "[";
        bool first = true;
        for (set<string>::iterator it = g_readDone.begin(); it != g_readDone.end(); ++it) {
            if (!first) reads += ",";
            first = false;
            reads += atoi(it->c_str()) >= 0 ? *it : "0";
        }
        reads += "]";
        replyMsg(id, objOk(id, true, "\"read\":" + reads + ",\"name\":\"" + jesc(g_name) + "\""));
        return;
    }
    if (cmd == "chatGet") {
        int since = jnum(msg, "since");
        // WinINet 会缓存相同 URL：since 没变化时管理员新消息会被旧缓存挡住，必须破缓存
        string url = g_host + "/api/chat?since=" + itos(since) + "&sharecode=" + g_code
                     + "&_t=" + itos((long long)GetTickCount());
        spawnNet(id, "chatGet", url);
        return;
    }
    if (cmd == "chatSend") {
        string name = jstr(msg, "name"), text = jstr(msg, "text");
        string body = "{\"name\":\"" + jesc(name) + "\",\"text\":\"" + jesc(text) + "\"}";
        spawnNet(id, "chatSend", g_host + "/api/chat?sharecode=" + g_code, body);
        return;
    }
    if (cmd == "saveProgress") {
        int w = jnum(msg, "w"), i = jnum(msg, "i");
        g_readDone.insert(itos(w));
        if (i >= 0) g_doneProbs.insert(itos(w) + "|" + itos(i));
        saveOldProg();
        replyMsg(id, objOk(id, true, ""));
        return;
    }
    if (cmd == "compile") {
        string code = jstr(msg, "code");
        string input = jstr(msg, "input");
        string dir = narrowPath(g_appdir) + "work";
        writeTextFile(workPath("main.cpp"), code);
        writeTextFile(workPath("in.txt"), input);
        DWORD t0 = GetTickCount();
        remove(workPath("main.exe").c_str());
        int cc = 1;
        string err = runCapture(g_compiler, " -std=c++11 -O2 -o main.exe main.cpp", dir, 30000, &cc);
        if (cc != 0 || !fileExists(workPath("main.exe"))) {
            replyMsg(id, objOk(id, false, "\"out\":\"[编译失败]\\n" + jesc(err) + "\""));
            return;
        }
        string out = "[编译成功，开始运行]\n";
        // redirect stdin from in.txt, capture stdout+stderr back to IDE
        string runOut = runCaptureInput(workPath("main.exe"), "", dir, workPath("in.txt"), 5000, &cc);
        DWORD ms = GetTickCount() - t0;
        if (!runOut.empty()) out += runOut;
        else out += "[运行完成，无输出]\n";
        if (cc != 0) out += "[进程退出码 " + itos(cc) + "]\n";
        replyMsg(id, objOk(id, true, "\"out\":\"" + jesc(out) + "\",\"ms\":" + itos((int)ms)));
        return;
    }
    if (cmd == "login") {
        g_loggingIn = true;
        if (g_web) g_web->Navigate(L"https://www.luogu.com.cn/auth/login");
        replyMsg(id, objOk(id, true, ""));
        return;
    }
    if (cmd == "submit") {
        string pid = jstr(msg, "pid");
        if (pid.empty()) { replyMsg(id, objOk(id, false, "\"out\":\"没有题号\"")); return; }
        g_pendingPid = pid;
        g_pendingCode = jstr(msg, "code");
        if (g_web) {
            wstring url = L"https://www.luogu.com.cn/problem/" + u2w(pid);
            g_web->Navigate(url.c_str());
        }
        replyMsg(id, objOk(id, true, "\"out\":\"正在打开洛谷题目页并提交，完成后会回到这里。\""));
        return;
    }
    replyMsg(id, objOk(id, false, "\"out\":\"未知命令\""));
}

/* ---------------- COM callback impl ---------------- */
HRESULT STDMETHODCALLTYPE EnvDone::Invoke(HRESULT hr, ICoreWebView2Environment *env) {
    if (FAILED(hr) || !env) return hr;
    return env->CreateCoreWebView2Controller(g_hwnd, new CtlDone());
}

HRESULT STDMETHODCALLTYPE CtlDone::Invoke(HRESULT hr, ICoreWebView2Controller *ctl) {
    if (FAILED(hr) || !ctl) return hr;
    g_ctl = ctl;
    ctl->AddRef();
    RECT rc; GetClientRect(g_hwnd, &rc);
    ctl->put_Bounds(rc);
    ctl->put_IsVisible(TRUE);
// set WebView2 bg before navigation; transparent bg makes RGBA dim
// put_DefaultBackgroundColor is on ICoreWebView2Controller2, query interface first
    ICoreWebView2Controller2 *ctl2 = NULL;
    if (SUCCEEDED(ctl->QueryInterface(IID_ICoreWebView2Controller2, (void**)&ctl2)) && ctl2) {
        COREWEBVIEW2_COLOR bg; bg.A = 255; bg.R = 0x0E; bg.G = 0x14; bg.B = 0x20;
        ctl2->put_DefaultBackgroundColor(bg);
        ctl2->Release();
    }
    if (SUCCEEDED(ctl->get_CoreWebView2(&g_web)) && g_web) {
        ICoreWebView2_3 *w3 = NULL;
        if (SUCCEEDED(g_web->QueryInterface(IID_ICoreWebView2_3, (void **)&w3)) && w3) {
            wstring appdir = g_appdir + L"app";
            w3->SetVirtualHostNameToFolderMapping(L"kjm", appdir.c_str(),
                                                  COREWEBVIEW2_HOST_RESOURCE_ACCESS_KIND_ALLOW);
            w3->Release();
        }
        EventRegistrationToken tok;
        g_web->add_ScriptDialogOpening(new ScriptDlg(), &tok);
        g_web->add_WebMessageReceived(new MsgRecv(), &tok);
        EventRegistrationToken tok2;
        g_web->add_NavigationCompleted(new NavDone(), &tok2);
// keep same style as web version; buttons call login callback
        const wchar_t *backBtn =
            L"(function(){if(location.hostname!=='www.luogu.com.cn')return;"
            L"function back(){chrome.webview.postMessage(JSON.stringify({type:'backToIde'}))};"
            L"try{if(location.pathname.indexOf('/auth/login')>=0)sessionStorage.setItem('__kjmLoginFlow','1')}catch(e){}"
            L"var __n=0,__done=false;var __t=setInterval(function(){"
            L"if(__done)return;if(__n++>900){__done=true;clearInterval(__t);return;}"
            L"try{var f=sessionStorage.getItem('__kjmLoginFlow')==='1';"
            L"var on=location.pathname.indexOf('/auth/login')>=0;"
            L"if(on){sessionStorage.setItem('__kjmLoginFlow','1');return;}"
            L"if(f){__done=true;clearInterval(__t);try{sessionStorage.removeItem('__kjmLoginFlow')}catch(e){}back()}}catch(e){}},700);"
            L"function add(){if(!document.body)return;"
            L"var b=document.createElement('button');b.textContent='\u8fd4\u56de\u5b66\u4e60\u73af\u5883';"
            L"b.style='position:fixed;right:14px;top:14px;z-index:99999;background:#2468a8;"
            L"color:#fff;border:0;padding:9px 14px;border-radius:5px;cursor:pointer;font:14px sans-serif';"
            L"b.onclick=back;"
            L"document.body.appendChild(b)}"
            L"if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',add);else add();})()";
        g_web->AddScriptToExecuteOnDocumentCreated(backBtn, NULL);
        g_web->Navigate(L"https://kjm/index.html");
    }
    return S_OK;
}

HRESULT STDMETHODCALLTYPE NavDone::Invoke(ICoreWebView2 *sender,
                                          ICoreWebView2NavigationCompletedEventArgs *args) {
    if (!sender) return S_OK;
    wchar_t *src = NULL;
    if (FAILED(sender->get_Source(&src)) || !src) return S_OK;
    wstring url(src);
    CoTaskMemFree(src);

// on login window close, return to study page and show logged-in state
    if (g_loggingIn) {
        if (url.find(L"/auth/login") == wstring::npos &&
            url.find(L"www.luogu.com.cn") != wstring::npos) {
            g_loggingIn = false;
            if (g_web) g_web->Navigate(L"https://kjm/index.html?logged=1");
            return S_OK;
        }
    }

    if (g_pendingPid.empty()) return S_OK;
    if (url.find(L"www.luogu.com.cn/problem/") == wstring::npos) return S_OK;

    string pid = g_pendingPid, code = g_pendingCode;
    g_pendingPid.clear(); g_pendingCode.clear();
    string js =
        "(function(){var i=0,t=null;"
        "function nav(o){var q='submitRid='+encodeURIComponent(o.rid||'')"
        "+'&submitStatus='+encodeURIComponent(o.status||'')"
        "+'&submitErr='+encodeURIComponent(o.error||'');"
        "chrome.webview.postMessage(JSON.stringify({type:'submitNav',q:q}))};"
        "function tip(txt){try{var d=document.getElementById('__kjmSubTip');"
        "if(!d){d=document.createElement('div');d.id='__kjmSubTip';"
        "d.style='position:fixed;left:50%;top:16px;transform:translateX(-50%);z-index:2147483647;"
        "background:#0a7d28;color:#fff;padding:12px 20px;border-radius:8px;"
        "font:16px sans-serif;box-shadow:0 3px 12px rgba(0,0,0,.35)';document.body.appendChild(d)}"
        "d.textContent=txt}catch(e){}}"
        "function cf(x){return /Just a moment|cf-challenge|challenge-platform|Turnstile|Checking your browser|\\u9a8c\\u8bc1\\u4e2d/i.test(x||'')}"
        "function submit(){fetch('/fe/api/problem/submit/" + pid + "',{method:'POST',credentials:'same-origin',"
        "headers:{'Content-Type':'application/json','X-CSRF-Token':t.content},"
        "body:JSON.stringify({code:\"" + jesc(code) + "\",lang:28,enableO2:1})})"
        ".then(function(r){return r.text().then(function(txt){return {s:r.status,x:txt}})})"
        ".then(function(res){var d=null;try{d=JSON.parse(res.x)}catch(e){}"
        "var rid=d&&(d.rid||d.submissionId);"
        "if(res.s===401||res.s===403||!rid){"
        "var msg=(d&&(d.error||d.message))||'';"
        "if(cf(res.x)||/\\u5b89\\u5168\\u9a8c\\u8bc1|\\u4eba\\u673a\\u9a8c\\u8bc1|\\u672a\\u767b\\u5f55|\\u767b\\u5f55\\u5df2\\u8fc7\\u671f/.test(res.x))"
        "msg='\\u6d1b\\u8c37\\u89e6\\u53d1\\u4e86\\u5b89\\u5168\\u9a8c\\u8bc1\\u6216\\u767b\\u5f55\\u6001\\u5931\\u6548\\uff0c\\u8bf7\\u70b9\\u3010\\u6d1b\\u8c37\\u767b\\u5f55\\u3011\\u91cd\\u65b0\\u767b\\u5f55\\u540e\\u518d\\u63d0\\u4ea4';"
        "if(!msg)msg='\\u6d1b\\u8c37\\u767b\\u5f55\\u6001\\u5931\\u6548\\uff0c\\u8bf7\\u70b9\\u3010\\u6d1b\\u8c37\\u767b\\u5f55\\u3011\\u540e\\u91cd\\u8bd5';"
        "nav({error:msg});return;}"
        "tip('\\u5df2\\u63d0\\u4ea4 R'+rid+'\\uff0c\\u8bc4\\u6d4b\\u4e2d\\u2026');"
        "var n=0;"
        "function poll(){"
        "if(n++>90){nav({rid:rid,error:'\\u8bc4\\u6d4b\\u8d85\\u65f6\\uff0c\\u8bf7\\u5230\\u6d1b\\u8c37\\u67e5\\u770b R'+rid});return;}"
        "fetch('/record/'+rid+'?_contentOnly=1',{credentials:'same-origin'}).then(function(r){return r.text().then(function(x){return {s:r.status,x:x}})})"
        ".then(function(o){"
        "if(o.s===401||o.s===403||cf(o.x)){nav({rid:rid,error:'\\u6d1b\\u8c37\\u8bc4\\u6d4b\\u7ed3\\u679c\\u8bfb\\u53d6\\u53d7\\u9650\\uff0c\\u5df2\\u63d0\\u4ea4 R'+rid+'\\uff0c\\u8bf7\\u5230\\u6d1b\\u8c37\\u67e5\\u770b'});return;}"
        "var x=null;try{x=JSON.parse(o.x)}catch(e){setTimeout(poll,1000);return;}"
        "var rec=x&&x.currentData&&x.currentData.record;var st=rec?Number(rec.status):0;"
        "if(st===0||st===1){setTimeout(poll,1000);return;}"
        "nav({rid:rid,status:st});"
        "}).catch(function(){setTimeout(poll,1000)});}"
        "setTimeout(poll,800);"
        "}).catch(function(e){nav({error:'\\u63d0\\u4ea4\\u8bf7\\u6c42\\u5931\\u8d25\\uff1a'+String(e)})});}"
        "function go(){t=document.querySelector(\"meta[name=csrf-token]\");"
        "if(!t&&i++<25){setTimeout(go,200);return;}"
        "if(!t){nav({error:'\\u6d1b\\u8c37\\u767b\\u5f55\\u6001\\u5931\\u6548\\uff0c\\u8bf7\\u70b9\\u3010\\u6d1b\\u8c37\\u767b\\u5f55\\u3011\\u540e\\u518d\\u63d0\\u4ea4'});return;}"
        "fetch('/fe/api/user',{credentials:'same-origin'}).then(function(r){return r.text().then(function(x){return {s:r.status,x:x}})})"
        ".then(function(r){if(r.s===401||r.s===403||cf(r.x)){nav({error:'\\u6d1b\\u8c37\\u89e6\\u53d1\\u5b89\\u5168\\u9a8c\\u8bc1\\uff0c\\u8bf7\\u70b9\\u3010\\u6d1b\\u8c37\\u767b\\u5f55\\u3011\\u91cd\\u65b0\\u767b\\u5f55\\u540e\\u63d0\\u4ea4'});return;}submit();})"
        ".catch(function(){submit();});}"
        "go();})()";
    sendScript(js);
    return S_OK;
}

HRESULT STDMETHODCALLTYPE MsgRecv::Invoke(ICoreWebView2 *sender,
                                          ICoreWebView2WebMessageReceivedEventArgs *args) {
    wchar_t *m = NULL;
    if (SUCCEEDED(args->TryGetWebMessageAsString(&m)) && m) {
        string text = w2u(m);
        string type = jstr(text, "type");
        if (type == "backToIde") {
            g_loggingIn = false;
            if (g_web) g_web->Navigate(L"https://kjm/index.html?logged=1");
        } else if (type == "loginDone") {
            emitEvent(text);
        } else if (type == "submitResult") {
            emitEvent(text);
        } else if (type == "submitNav") {
            // 洛谷页里 window.__kjmEvent 不存在，无法直接回注事件。
            // 改为让宿主导航回学习页，用 URL 参数把评测结果带回来，由前端启动时读取。
            string q = jstr(text, "q");
            if (g_web) {
                wstring url = L"https://kjm/index.html?" + u2w(q);
                g_web->Navigate(url.c_str());
            }
        } else {
            handleMsg(text);
        }
        CoTaskMemFree(m);
    }
    return S_OK;
}

/* ---------------- resources ---------------- */
static LRESULT CALLBACK WndProc(HWND h, UINT m, WPARAM w, LPARAM l) {
    if (m == WM_KJM_NET_REPLY) {
        KjmAsyncReply *a = (KjmAsyncReply *)l;
        replyMsg(a->id, a->obj);
        delete a;
        return 0;
    }
    if (m == WM_SIZE && g_ctl) {
        RECT rc; GetClientRect(h, &rc); g_ctl->put_Bounds(rc);
        return 0;
    }
    if (m == WM_CLOSE || m == WM_DESTROY) {
        PostQuitMessage(0);
        return 0;
    }
    return DefWindowProcW(h, m, w, l);
}

int WINAPI WinMain(HINSTANCE hinst, HINSTANCE, LPSTR, int) {
    g_hinst = hinst;
    CoInitializeEx(NULL, COINIT_APARTMENTTHREADED);

    wchar_t exe[MAX_PATH];
    GetModuleFileNameW(NULL, exe, MAX_PATH);
    wstring full(exe);
    size_t slash = full.find_last_of(L"\\/");
    g_appdir = slash == wstring::npos ? wstring(L"./") : full.substr(0, slash + 1);
    wstring dir = g_appdir + L"work";
    CreateDirectoryW(dir.c_str(), NULL);
initDevice();   // 每台设备生成并持久化唯一身份凭证
loadOldProg();   // ignore old progress format, keep archive compatible

    wstring dll = g_appdir + L"WebView2Loader.dll";
    HMODULE hmod = LoadLibraryW(dll.c_str());
    if (!hmod) {
        MessageBoxW(NULL, L"WebView2Loader.dll \u7f3a\u5931", L"kjm", MB_ICONERROR);
        return 2;
    }
    g_create = (PFN_CreateEnv)GetProcAddress(hmod, "CreateCoreWebView2EnvironmentWithOptions");
    if (!g_create) {
        MessageBoxW(NULL, L"WebView2Loader.dll \u7248\u672c\u4e0d\u5bf9", L"kjm", MB_ICONERROR);
        return 2;
    }

// load ICO from Win32 resource as icon (no GDI+)
    HICON appIcon = (HICON)LoadImageW(NULL, (g_appdir + L"hangtian.ico").c_str(),
                                      IMAGE_ICON, 0, 0, LR_LOADFROMFILE);
    if (!appIcon) appIcon = LoadIcon(NULL, IDI_APPLICATION);

    WNDCLASSEXW wc; ZeroMemory(&wc, sizeof(wc));
    wc.cbSize = sizeof(wc);
    wc.lpfnWndProc = WndProc;
    wc.hInstance = hinst;
    wc.lpszClassName = L"KjmIdeWindow";
    wc.hIcon = appIcon;
    wc.hIconSm = appIcon;
wc.hbrBackground = (HBRUSH)CreateSolidBrush(RGB(10, 16, 28)); // dark bg, less flicker on repaint
    RegisterClassExW(&wc);

    int sw = GetSystemMetrics(SM_CXSCREEN), sh = GetSystemMetrics(SM_CYSCREEN);
    int ww = sw > 1100 ? 1200 : sw - 60, hh = sh > 760 ? 800 : sh - 60;
    g_hwnd = CreateWindowExW(0, wc.lpszClassName, L"kjm \u5b66\u4e60\u73af\u5883",
                             WS_OVERLAPPEDWINDOW | WS_VISIBLE,
                             (sw - ww) / 2, (sh - hh) / 2, ww, hh,
                             NULL, NULL, hinst, NULL);
    if (!g_hwnd) return 2;

    wstring udf = g_appdir + L"data\\webview";
    HRESULT hr = g_create(NULL, udf.c_str(), NULL, new EnvDone());
    if (FAILED(hr)) return 2;

    MSG msg;
    while (GetMessageW(&msg, NULL, 0, 0) > 0) {
        TranslateMessage(&msg);
        DispatchMessageW(&msg);
    }
    if (g_ctl) g_ctl->Release();
    if (g_web) g_web->Release();
    CoUninitialize();
    return 0;
}
