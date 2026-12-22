// kjm 学习环境 安装向导 —— 纯 Win32，Dev-C++ 可编译
// 单文件安装包：cab 数据追加在 exe 尾部，标记 "KJMCAB" + 8位长度
#ifndef _WIN32_WINNT
#define _WIN32_WINNT 0x0600
#endif
#include <windows.h>
#include <shobjidl.h>
#include <shlobj.h>
#include <tlhelp32.h>
#include <stdio.h>
#include <stdlib.h>
#include <string>
#include <vector>
using namespace std;

typedef BOOL (WINAPI *PFN_special)(HWND, LPWSTR, int, BOOL);

static bool makeShortcut(const wstring &lnkPath, const wstring &target, const wstring &workdir) {
  CoInitialize(NULL);
  IShellLinkW *sl = NULL;
  HRESULT hr = CoCreateInstance(CLSID_ShellLink, NULL, CLSCTX_INPROC_SERVER,
                                IID_IShellLinkW, (void**)&sl);
  if (FAILED(hr) || !sl) { CoUninitialize(); return false; }
  sl->SetPath(target.c_str());
  sl->SetWorkingDirectory(workdir.c_str());
  sl->SetDescription(L"kjm \u5b66\u4e60\u73af\u5883");
  // 显式指定航天图标，确保桌面快捷方式显示应用封面而不是系统默认图标
  wstring ico = workdir + L"\\hangtian.ico";
  sl->SetIconLocation(ico.c_str(), 0);
  IPersistFile *pf = NULL;
  hr = sl->QueryInterface(IID_IPersistFile, (void**)&pf);
  bool ok = false;
  if (SUCCEEDED(hr) && pf) { ok = SUCCEEDED(pf->Save(lnkPath.c_str(), TRUE)); pf->Release(); }
  sl->Release();
  CoUninitialize();
  return ok;
}

static bool readCabFromSelf(vector<unsigned char> &out) {
  wchar_t self[MAX_PATH]; GetModuleFileNameW(NULL, self, MAX_PATH);
  HANDLE h = CreateFileW(self, GENERIC_READ, FILE_SHARE_READ, NULL, OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, NULL);
  if (h == INVALID_HANDLE_VALUE) return false;
  LARGE_INTEGER size; GetFileSizeEx(h, &size);
  const int tailLen = 14;
  if (size.QuadPart < tailLen) { CloseHandle(h); return false; }
  SetFilePointer(h, (LONG)(size.QuadPart - tailLen), NULL, FILE_BEGIN);
  char tail[tailLen]; DWORD n = 0; ReadFile(h, tail, tailLen, &n, NULL);
  if (n != tailLen || memcmp(tail, "KJMCAB", 6) != 0) { CloseHandle(h); return false; }
  int cabLen = atoi(tail + 6);
  if (cabLen <= 0 || cabLen > size.QuadPart - tailLen) { CloseHandle(h); return false; }
  SetFilePointer(h, (LONG)(size.QuadPart - tailLen - cabLen), NULL, FILE_BEGIN);
  out.resize(cabLen);
  ReadFile(h, &out[0], cabLen, &n, NULL);
  CloseHandle(h);
  return (int)n == cabLen;
}

static wstring getFolder(int csidl) {
  wchar_t buf[MAX_PATH]; buf[0] = 0;
  SHGetSpecialFolderPathW(NULL, buf, csidl, FALSE);
  return wstring(buf);
}
static bool dirExists(const wstring &p) { DWORD a = GetFileAttributesW(p.c_str()); return a != INVALID_FILE_ATTRIBUTES && (a & FILE_ATTRIBUTE_DIRECTORY); }

static void delTree(const wstring &dir) {
  wstring pattern = dir + L"\\*";
  WIN32_FIND_DATAW fd; HANDLE h = FindFirstFileW(pattern.c_str(), &fd);
  if (h != INVALID_HANDLE_VALUE) {
    do {
      if (wcscmp(fd.cFileName, L".") == 0 || wcscmp(fd.cFileName, L"..") == 0) continue;
      wstring p = dir + L"\\" + fd.cFileName;
      if (fd.dwFileAttributes & FILE_ATTRIBUTE_DIRECTORY) delTree(p);
      else DeleteFileW(p.c_str());
    } while (FindNextFileW(h, &fd));
    FindClose(h);
  }
  RemoveDirectoryW(dir.c_str());
}

static void writeRegUninstall(const wstring &dir) {
  HKEY k = NULL;
  RegCreateKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\kjmIDE",
    0, NULL, 0, KEY_SET_VALUE, NULL, &k, NULL);
  if (!k) return;
  wchar_t self[MAX_PATH]; GetModuleFileNameW(NULL, self, MAX_PATH);
  const wchar_t *disp = L"kjm \u5b66\u4e60\u73af\u5883";
  RegSetValueExW(k, L"DisplayName", 0, REG_SZ, (const BYTE*)disp, (DWORD)((wcslen(disp)+1)*2));
  wstring un = wstring(L"\"") + self + L"\" /uninstall";
  RegSetValueExW(k, L"UninstallString", 0, REG_SZ, (const BYTE*)un.c_str(), (DWORD)((un.size()+1)*2));
  RegSetValueExW(k, L"InstallLocation", 0, REG_SZ, (const BYTE*)dir.c_str(), (DWORD)((dir.size()+1)*2));
  RegCloseKey(k);
}

static void runUninstall() {
  HKEY k = NULL; wchar_t dir[MAX_PATH] = {0}; DWORD sz = sizeof(dir);
  if (RegOpenKeyExW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\kjmIDE", 0, KEY_READ, &k) == ERROR_SUCCESS) {
    RegQueryValueExW(k, L"InstallLocation", NULL, NULL, (BYTE*)dir, &sz); RegCloseKey(k);
    RegDeleteKeyW(HKEY_CURRENT_USER, L"Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\kjmIDE");
  }
  wstring d(dir);
  if (!d.empty()) {
    wstring desk = getFolder(0x10) + L"\\kjm \u5b66\u4e60\u73af\u5883.lnk";
    wstring prog = getFolder(0x02) + L"\\kjm \u5b66\u4e60\u73af\u5883.lnk";
    DeleteFileW(desk.c_str()); DeleteFileW(prog.c_str());
    delTree(d);
  }
  MessageBoxW(NULL, L"\u5378\u8f7d\u5b8c\u6210", L"kjm", MB_ICONINFORMATION);
}

static HWND g_edit = NULL, g_status = NULL, g_btn = NULL;
static wstring g_target;

// 关闭正在运行的旧客户端，否则 tar 覆盖 kjm-ide.exe 会因文件被占用而失败（安装失败）
static DWORD g_closePid = 0;
static BOOL CALLBACK closeWindowProc(HWND hw, LPARAM) {
  DWORD p = 0; GetWindowThreadProcessId(hw, &p);
  if (p == g_closePid) PostMessageW(hw, WM_CLOSE, 0, 0);
  return TRUE;
}
static void closeRunningClient(const wstring &dir) {
  wstring exeName = L"kjm-ide.exe";
  wstring targetExe = dir + L"\\" + exeName;
  HANDLE snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
  if (snap == INVALID_HANDLE_VALUE) return;
  PROCESSENTRY32W pe; ZeroMemory(&pe, sizeof(pe)); pe.dwSize = sizeof(pe);
  vector<DWORD> pids;
  if (Process32FirstW(snap, &pe)) {
    do {
      if (exeName.compare(pe.szExeFile) != 0) continue;
      DWORD pid = pe.th32ProcessID;
      // 通过进程完整路径确认是这个安装目录里的客户端，避免误杀别处同名程序
      HANDLE ph = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, FALSE, pid);
      if (ph) {
        wchar_t img[MAX_PATH] = {0}; DWORD len = MAX_PATH;
        BOOL ok = QueryFullProcessImageNameW(ph, 0, img, &len);
        CloseHandle(ph);
        if (ok && wstring(img).compare(targetExe) != 0) continue;
      }
      pids.push_back(pid);
    } while (Process32NextW(snap, &pe));
  }
  CloseHandle(snap);
  for (size_t i = 0; i < pids.size(); ++i) {
    DWORD pid = pids[i];
    // 先给主窗口发 WM_CLOSE 让它正常退出（WebView2 子进程会跟着关），等最多 3 秒
    HANDLE ph = OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    g_closePid = pid;
    EnumWindows(closeWindowProc, 0);
    if (ph) { WaitForSingleObject(ph, 3000); CloseHandle(ph); }
    // 仍在运行则强制结束
    ph = OpenProcess(PROCESS_TERMINATE | SYNCHRONIZE, FALSE, pid);
    if (ph) {
      DWORD code = 0; GetExitCodeProcess(ph, &code);
      if (code == STILL_ACTIVE) { TerminateProcess(ph, 0); WaitForSingleObject(ph, 1500); }
      CloseHandle(ph);
    }
  }
  if (!pids.empty()) Sleep(500); // 等文件句柄释放
}

static bool doInstall(const wstring &dir) {
  if (!dirExists(dir) && !CreateDirectoryW(dir.c_str(), NULL)) return false;
  closeRunningClient(dir);
  SetWindowTextW(g_status, L"\u6b63\u5728\u91ca\u653e\u6587\u4ef6...");
  vector<unsigned char> cab;
  if (!readCabFromSelf(cab)) { SetWindowTextW(g_status, L"\u6570\u636e\u8bfb\u53d6\u5931\u8d25"); return false; }
  wstring cabPath = dir + L"\\_install.zip";
  HANDLE f = CreateFileW(cabPath.c_str(), GENERIC_WRITE, 0, NULL, CREATE_ALWAYS, FILE_ATTRIBUTE_NORMAL, NULL);
  if (f == INVALID_HANDLE_VALUE) return false;
  DWORD n = 0; WriteFile(f, &cab[0], (DWORD)cab.size(), &n, NULL); CloseHandle(f);
  // 用 Win10 自带 tar.exe 解压 zip（无窗口，支持子目录和中文）
  wstring cmd = wstring(L"C:\\Windows\\System32\\tar.exe -xf \"") + cabPath + L"\" -C \"" + dir + L"\"";
  STARTUPINFOW si; ZeroMemory(&si, sizeof(si)); si.cb = sizeof(si); si.wShowWindow = SW_HIDE; si.dwFlags = STARTF_USESHOWWINDOW;
  PROCESS_INFORMATION pi; ZeroMemory(&pi, sizeof(pi));
  wchar_t buf[4096]; wcscpy(buf, cmd.c_str());
  if (!CreateProcessW(NULL, buf, NULL, NULL, FALSE, CREATE_NO_WINDOW, NULL, NULL, &si, &pi)) { DeleteFileW(cabPath.c_str()); return false; }
  WaitForSingleObject(pi.hProcess, 120000);
  DWORD code = 0; GetExitCodeProcess(pi.hProcess, &code);
  CloseHandle(pi.hProcess); CloseHandle(pi.hThread);
  DeleteFileW(cabPath.c_str());
  if (code != 0) return false;

  SetWindowTextW(g_status, L"\u6b63\u5728\u521b\u5efa\u5feb\u6377\u65b9\u5f0f...");
  wstring exe = dir + L"\\kjm-ide.exe";
  wstring desk = getFolder(0x10) + L"\\kjm \u5b66\u4e60\u73af\u5883.lnk";
  wstring prog = getFolder(0x02) + L"\\kjm \u5b66\u4e60\u73af\u5883.lnk";
  makeShortcut(desk, exe, dir); makeShortcut(prog, exe, dir);
  writeRegUninstall(dir);
  return true;
}

static LRESULT CALLBACK WndProc(HWND h, UINT m, WPARAM w, LPARAM l) {
  if (m == WM_COMMAND) {
    int id = LOWORD(w);
    if (id == 2) {
      wchar_t buf[MAX_PATH] = {0};
      BROWSEINFOW bi; ZeroMemory(&bi, sizeof(bi)); bi.hwndOwner = h; bi.lpszTitle = L"\u9009\u62e9\u5b89\u88c5\u76ee\u5f55";
      LPITEMIDLIST pid = SHBrowseForFolderW(&bi);
      if (pid) { SHGetPathFromIDListW(pid, buf); SetWindowTextW(g_edit, buf); CoTaskMemFree(pid); }
    } else if (id == 3) {
      wchar_t buf[MAX_PATH]; GetWindowTextW(g_edit, buf, MAX_PATH); g_target = buf;
      if (g_target.empty()) return 0;
      EnableWindow(g_btn, FALSE);
      bool ok = doInstall(g_target);
      SetWindowTextW(g_status, ok ? L"\u5b89\u88c5\u5b8c\u6210\uff01" : L"\u5b89\u88c5\u5931\u8d25");
      if (ok) {
        const wchar_t *msg = L"\u5b89\u88c5\u5b8c\u6210\uff01\n\n\u5feb\u6377\u65b9\u5f0f\u5df2\u653e\u5230\u684c\u9762\u548c\u5f00\u59cb\u83dc\u5355\u3002\n\u73b0\u5728\u542f\u52a8\u5417\uff1f";
        if (MessageBoxW(h, msg, L"kjm \u5b66\u4e60\u73af\u5883", MB_YESNO | MB_ICONINFORMATION) == IDYES) {
          wstring exe = g_target + L"\\kjm-ide.exe";
          STARTUPINFOW si; ZeroMemory(&si, sizeof(si)); si.cb = sizeof(si);
          PROCESS_INFORMATION pi; ZeroMemory(&pi, sizeof(pi));
          wchar_t b[2048]; wcscpy(b, exe.c_str());
          CreateProcessW(NULL, b, NULL, NULL, FALSE, 0, NULL, g_target.c_str(), &si, &pi);
        }
        PostQuitMessage(0);
      } else EnableWindow(g_btn, TRUE);
    }
  }
  if (m == WM_DESTROY) PostQuitMessage(0);
  return DefWindowProcW(h, m, w, l);
}

int WINAPI WinMain(HINSTANCE hinst, HINSTANCE, LPSTR lp, int) {
  CoInitialize(NULL);
  if (strstr(lp, "/uninstall")) { runUninstall(); CoUninitialize(); return 0; }
  WNDCLASSEXW wc; ZeroMemory(&wc, sizeof(wc));
  wc.cbSize = sizeof(wc); wc.hInstance = hinst; wc.lpfnWndProc = WndProc;
  wc.lpszClassName = L"KjmInstaller"; wc.hIcon = LoadIcon(NULL, IDI_APPLICATION);
  wc.hbrBackground = (HBRUSH)(COLOR_WINDOW + 1);
  RegisterClassExW(&wc);
  HWND h = CreateWindowExW(0, L"KjmInstaller", L"kjm \u5b66\u4e60\u73af\u5883 \u5b89\u88c5",
    WS_OVERLAPPEDWINDOW & ~WS_THICKFRAME & ~WS_MAXIMIZEBOX,
    CW_USEDEFAULT, CW_USEDEFAULT, 530, 260, NULL, NULL, hinst, NULL);
  if (!h) return 1;
  CreateWindowW(L"STATIC", L"kjm \u5b66\u4e60\u73af\u5883 \u5b89\u88c5\u5411\u5bfc", WS_CHILD|WS_VISIBLE, 24,22,480,24,h,NULL,hinst,NULL);
  CreateWindowW(L"STATIC", L"\u5b89\u88c5\u76ee\u5f55\uff1a", WS_CHILD|WS_VISIBLE, 24,70,90,22,h,NULL,hinst,NULL);
  g_edit = CreateWindowW(L"EDIT", L"C:\\Program Files\\kjm \u5b66\u4e60\u73af\u5883", WS_CHILD|WS_VISIBLE|WS_BORDER|ES_AUTOHSCROLL, 24,96,400,26,h,NULL,hinst,NULL);
  CreateWindowW(L"BUTTON", L"\u6d4f\u89c8...", WS_CHILD|WS_VISIBLE|BS_PUSHBUTTON, 432,96,74,26,h,(HMENU)2,hinst,NULL);
  g_btn = CreateWindowW(L"BUTTON", L"\u7acb\u5373\u5b89\u88c5", WS_CHILD|WS_VISIBLE|BS_PUSHBUTTON, 24,145,120,32,h,(HMENU)3,hinst,NULL);
  g_status = CreateWindowW(L"STATIC", L"\u51c6\u5907\u5c31\u7eea", WS_CHILD|WS_VISIBLE, 160,152,360,24,h,NULL,hinst,NULL);
  CreateWindowW(L"STATIC", L"\u5b89\u88c5\u540e\u4f1a\u5728\u684c\u9762\u548c\u5f00\u59cb\u83dc\u5355\u521b\u5efa\u5feb\u6377\u65b9\u5f0f\uff0c\u53ef\u5728\u63a7\u5236\u9762\u677f\u5378\u8f7d\u3002", WS_CHILD|WS_VISIBLE, 24,200,490,22,h,NULL,hinst,NULL);
  // 界面字体：微软雅黑常规体（不加粗）
  {
    HFONT font = CreateFontW(-16, 0, 0, 0, FW_NORMAL, 0, 0, 0,
      DEFAULT_CHARSET, OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS,
      CLEARTYPE_QUALITY, DEFAULT_PITCH | FF_DONTCARE, L"Microsoft YaHei");
    if (font) {
      SendMessageW(h, WM_SETFONT, (WPARAM)font, TRUE);
      HWND child = GetWindow(h, GW_CHILD);
      while (child) {
        SendMessageW(child, WM_SETFONT, (WPARAM)font, TRUE);
        child = GetWindow(child, GW_HWNDNEXT);
      }
    }
  }
  ShowWindow(h, SW_SHOW); UpdateWindow(h);
  MSG msg;
  while (GetMessageW(&msg, NULL, 0, 0) > 0) { TranslateMessage(&msg); DispatchMessageW(&msg); }
  CoUninitialize();
  return 0;
}
