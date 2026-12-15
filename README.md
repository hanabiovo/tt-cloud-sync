# TT 云端同步 (tt-cloud-sync)

为 [TauriTavern](https://github.com/Darkatse/TauriTavern) 打造的极简「单一数据源」云端同步前端扩展。

直接复用 TauriTavern 内置的 [TT-Sync](https://github.com/Darkatse/TT-Sync) 同步引擎，无需修改 TT 本体，也无需安装 Node.js 服务端插件。

## 核心特点

- **单一数据源体验**：不再纠结“该上传还是下载”，点击 **「立即同步」** 即可按序安全拉取最新并推送本地改动；支持启动自动拉取、切回前台自动拉取、对话结束静置自动上传。
- **防误盖与防残档**：全程锁定 `Incremental`（不删除多余文件）+ `prefer-newer`（优先保留较新文件）；AI 正在生成回复期间自动暂停同步，断网未传时自动挂起「防离线覆盖保护」；支持带二次确认的「清理已删文件」与可选「通过备份回退」。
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

## 可选进阶：服务端外置版本库与面板一键回退

官方 `TT-Sync` 服务端只保留每个文件的最新单副本。如果你希望在误删世界书条目、改坏预设或清理错会话并被自动上传后，依然能找回之前的历史版本，可以在 VPS 上挂一套**极轻的外置自动版本库（可选）**：

- **零污染设计**：利用 Git 的 `--git-dir` 把历史库放在同步目录之外（例如 `~/tt-sync-history.git`），同步目录内不生成任何 `.git` 文件夹，绝不向手机或电脑回传垃圾文件。
- **按变动自动留痕**：通过 `inotifywait` 监听聊天、世界书、预设与设置文件（自动排除 `secrets.json` 密钥、缩略图、图片与扩展），每次上传静置 5 秒后自动提交一条带时间戳的增量版本，常驻内存仅约 **2 MB**。
- **面板可视化一键回退**：可选配合一个极简的 Python 标准库 HTTP 伴生接口（带随机 Bearer Token 鉴权，通过 Nginx HTTPS 反代），在插件的 **「服务器」** 页填入接口地址和 Token 后，即可在 **「同步 → 特殊操作 → 通过备份回退」** 中直接浏览云端历史版本，点击单个文件一键还原并自动拉回本机。

完整配置步骤与脚本见：[TT-Sync 服务器部署指南 · 外置自动版本库章节](docs/tt-sync-server-setup.md#九可选外置自动版本库与面板一键回退)。

## 使用前提

- 运行在 **TauriTavern** 客户端（原版浏览器 SillyTavern 不支持 Tauri 内部同步命令）。
- 已部署并运行一个可访问的 TT-Sync 服务端。

## 使用须知与常见问题

- **为什么删掉的角色卡或聊天同步后又回来了？**
  为防止误删存档，本扩展全程使用 `Incremental`（增量不删档）模式，不会自动删除云端已有文件。如需彻底删除某条记录，请在两端删除后顺手删除服务端 `data/` 目录中的对应文件。
- **云端不删文件会不会一直膨胀？**
  不会因日常聊天而膨胀：同名文件会原地覆盖更新，云端永远只保留最新一份；只有你本地主动删除的旧文件会留在云端作为防误删兜底。
- **网络波动或离线期间聊天会丢吗？**
  单设备网络波动不会丢档；如果断网期间本机产生了未上传的改动，插件会自动挂起「防离线覆盖保护」，暂停后台自动拉取并把状态点标为橙色「待确认」，等你确认后手动点「立即同步」或「仅上传」即可恢复。
- **关于同步 `secrets.api_keys`（API 密钥）**：
  传输全程加密，但落盘在服务端硬盘上为明文 JSON，仅建议在个人独享 VPS 上勾选，切勿与他人共用同一实例的配对链接。
- **系统时间建议**：
  `prefer-newer` 依赖文件修改时间判断新旧，请保持各设备开启系统自动校时。

