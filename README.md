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

客户端通过 WebView2 加载 `client/app/` 下的前端，并把虚拟域名映射到该目录。前端资源带版本号破缓存（`V12110`）。

## 版本与更新日志

按 `版本号命名规则.txt`：格式 `V主版本.次版本.修订号`，修订号满 9 进次版本，次版本满 9 进主版本。只增不减、不复用旧号。

**当前版本：V12.1.1（2026-12-29）**

- **V12.1.1** · 启动与运行流畅度优化 / 视频与可视化网页按需加载
  - B 站视频与内嵌可视化网页改为按需加载，启动和切页不再自动打开外部页面；离开教程页自动暂停释放，可在媒体区开启自动加载
  - 聊天刷新与资料同步降频，消息列表只在真正有新消息时更新，长时间挂着不再越来越卡
  - 网络请求增加超时并改为后台处理，弱网或服务器波动时界面不再卡住等待
- **V12.1.0** · 教程全量补强 / 入门与考纲章节深度对齐
  - 入门 00~26 章与 GESP/CSP 专项 47~56 章共 37 章整体重写，统一到「为什么这么想 → 完整可编译代码 → 复杂度/执行分析 → 易错清单 → 配套练习」结构
  - 教程总量从约 9.8 万字扩到约 16.2 万字，入门与提高阶段详细度拉齐，保留原有指令与交互提示
- **V12.0.0** · 分级引导式题解 / 看题解按难度扣小白币 / 做题按难度加币
  - 题解改为三级阶梯引导（方向提示 → 关键步骤 → 完整引导），只讲思路不直接给答案代码，另附洛谷题解、讨论、B 站与搜索等站外来源
  - 查看引导明确提示扣币额与做完本题/本章可得的币；扣币按难度远高于奖励，同一题同一级只扣一次
  - 做完题、学完章的小白币奖励按难度发放，难度越高奖励越高；作者设备免扣
- **V11.9.0** · GESP/CSP 全真题库 / 逐题解题指导 / 更多可内嵌可视化站点
  - 收录 GESP 216 题、CSP-J 40 题、CSP-S 39 题、CSP-X 40 题，可按类别/年份/级别/关键词筛选
  - 每道题新增结构化解题指导与配套章节跳转；内嵌可视化网页扩至 15 个
- **V11.8.8** · 内嵌交互可视化网页 / 特权改认设备凭证
  - 教程页按章节自动打开 VisuAlgo 对应专题；特权识别绑定设备凭证，换网络不再丢权限
- **V11.8.7** · 教程大扩容 / 视频与动画 / 作者权限修复
  - 重写第 27~46 章教程，多重背包补齐完整推导；新增 B 站播放器与本地算法动画；刷新/重启保持当前页面

完整历史日志见服务端 `server.js` 中的 `CHANGELOG`（官网 `/changelog` 由它渲染）。发版时必须同步更新此处、仓库简介、服务端 `DESKTOP_VER`、`CHANGELOG`、客户端 `APP_VER` 与 `index.html` 的 `?v=` 缓存参数。
