# kjmjc

kjm C++ 学习环境，包含服务端（Node.js）和桌面客户端（Win32 + WebView2）。

## 目录结构

- `server/` — Node.js 服务端：教程/题库、商城、社交、在线 IDE 编译、管理后台
- `client/` — 桌面客户端：C++ 源码 + WebView 前端（教程/IDE/测试/商城）

## 配置（重要）

本仓库为公开仓库，**所有密钥均已脱敏**。运行前必须配置以下环境变量，否则用的是占位符：

| 环境变量 | 用途 | 默认值（占位） |
| --- | --- | --- |
| `ADMIN_PASS` | 管理员初始密码 | `CHANGE_ME_ADMIN_PASS` |
| `KJM_DEPLOY_KEY` | data 备份接口密钥 | `CHANGE_ME_DEPLOY_KEY` |
| `KJM_PUBLIC_HOST` | 对外访问域名 | `https://your-domain.example.com` |
| `FEEDBACK_EMAIL` | 页脚反馈邮箱 | `you@example.com` |
| `SHARE_CODE` | 分享码（服务端注入前端） | `CHANGE_ME_SHARE_CODE` |

客户端是浏览器端 JS，读不到环境变量，需手动改两处配置：
- `client/app/app.js` 顶部的 `KJM_HOST` 和 `SHARECODE`
- `client/kjm_ide.cpp` 顶部的 `g_host` 和 `g_code`

## 服务端

```bash
cd server
node server.js
```

默认监听 `process.env.PORT || 3000`，绑定 `0.0.0.0`。

运行时会在 `server/data/` 生成用户数据、商品、聊天等 JSON，该目录已在 `.gitignore` 中排除，不会入库。

管理员密码首次启动写入 `server/data/admin_secret.json`，之后以文件为准，可在后台修改。

## 客户端

用 MinGW / TDM-GCC 编译（需 C++11），图标资源需先 `windres icon.rc icon.res`：

```bash
cd client
windres icon.rc icon.res
g++ -std=c++11 -O2 -static-libgcc -mwindows kjm_ide.cpp icon.res -o kjm-ide.exe \
  -I sdk -lole32 -luuid -lwininet -lshlwapi -lgdi32 -lcomctl32
```

`-mwindows` 不能少，否则会带控制台窗口；`icon.res` 不能少，否则没有应用图标。

客户端通过 WebView2 加载 `client/app/` 下的前端，并把虚拟域名映射到该目录。前端资源带版本号破缓存（`V1178`）。

## 版本

当前版本 V11.7.8（2026-12-19）。更新记录见服务端 `server.js` 里的 `CHANGELOG`。
