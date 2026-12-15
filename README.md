# TT 云端同步 (tt-cloud-sync)

为 [TauriTavern](https://github.com/Darkatse/TauriTavern) 打造的极简「单一数据源」云端同步前端扩展。

直接复用 TauriTavern 内置的 [TT-Sync](https://github.com/Darkatse/TT-Sync) 同步引擎，无需修改 TT 本体，也无需安装 Node.js 服务端插件。

## 核心特点

- **单一数据源体验**：不再纠结“该上传还是下载”，点击 **「立即同步」** 即可按序安全拉取最新并推送本地改动；支持启动自动拉取、切回前台自动拉取、对话结束静置自动上传。
- **防误盖与防残档**：全程锁定 `Incremental`（不删除多余文件）+ `prefer-newer`（优先保留较新文件）；AI 正在生成回复期间自动暂停同步，避免传出半截残档。
- **零遮挡入口与分类面板**：状态图标直接嵌入聊天输入框底栏，不遮挡聊天内容；内置 48 项原生数据集的分类 Tab、双列可折叠勾选、已选项高亮、快捷预设与一键清空。
- **过程完全透明**：实时展示同步阶段、文件/字节进度和当前传输文件名；采用人性化相对时间（如「6 分钟前」），保留最近 10 条可展开的文件级日志，失败时明确提示是否动过本地原档。
- **三步绑定引导**：首次打开自动检测是否已绑定 TT-Sync 服务器，未绑定时可直接在面板内粘贴 `tauritavern://tt-sync/pair?...` 配对链接完成绑定。

## 第一步：部署 TT-Sync 云端服务端

本扩展依赖一个运行中的 [TT-Sync](https://github.com/Darkatse/TT-Sync) 服务端（Rust 单文件，常驻内存仅约 8–20 MB，1 核 512 MB 的 Linux VPS 即可稳定运行）。

完整部署、开机自启、防火墙放行、配对与多用户隔离教程见：
👉 **[TT-Sync 服务器部署指南](docs/tt-sync-server-setup.md)**

快速概览（Linux VPS）：

```bash
# 1. 安装单文件二进制
curl -fsSL https://raw.githubusercontent.com/Darkatse/TT-Sync/main/scripts/install.sh | sh -s -- --dir ~/.local/bin

# 2. 初始化（替换 YOUR_VPS_IP 为你的公网 IP）
mkdir -p ~/tt-sync/state ~/tt-sync/data
~/.local/bin/tt-sync --state-dir ~/tt-sync/state --config-file ~/tt-sync/state/config.toml \
  init --path ~/tt-sync/data --layout tauri-tavern \
  --public-url https://YOUR_VPS_IP:8443 --listen 0.0.0.0:8443

# 3. 放行 8443/tcp 并后台常驻（详见 docs/tt-sync-server-setup.md）
# 4. 生成一次性配对链接
~/.local/bin/tt-sync --state-dir ~/tt-sync/state --config-file ~/tt-sync/state/config.toml \
  pair open --rw --expires 30m
```

## 第二步：在 TauriTavern 中安装本插件

在 TauriTavern（桌面端 / 移动端）的 **「扩展 → 安装扩展」** 中粘贴本仓库链接：

```text
https://github.com/hanabiovo/tt-cloud-sync.git
```

安装完成后重启或刷新 TauriTavern：
1. 在聊天输入框底栏左侧即可看到**云朵同步图标**（也可在「扩展」抽屉里找到 **TT 云端同步**）；
2. 点开面板，若尚未绑定服务器，在「服务器」页粘贴配对链接完成绑定；
3. 首次同步建议：先在「范围」页选 **「全量搬家」**，在数据最全的设备上点 **「仅上传」**、再到另一台设备上点 **「仅拉取」** 完成初始配平；配平后切回 **「日常同步」** 或 **「仅聊天」**，打开「无感自动同步」即可长期使用。

## 使用前提

- 运行在 **TauriTavern** 客户端（原版浏览器 SillyTavern 不支持 Tauri 内部同步命令）。
- 已部署并运行一个可访问的 TT-Sync 服务端。
