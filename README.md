# TT 云端同步 (tt-cloud-sync)

为 [TauriTavern](https://github.com/Darkatse/TauriTavern) 打造的「单一数据源」云端同步前端扩展，直接调用 TT 内置的 [TT-Sync](https://github.com/Darkatse/TT-Sync) 同步引擎，无需修改 TT 本体。

## 核心功能

- **多端自动同步**：支持一键双向同步、启动/切回前台自动拉取、聊天静置自动上传，按数据集自定义同步范围（日常同步 / 全量搬家 / 仅聊天等预设）。
- **防误盖与防残档**：默认锁定增量不删档与保留较新策略；AI 生成回复期间暂停同步；离线产生未上传改动时自动挂起防覆盖保护，需确认后恢复。
- **删除清理与安全校验**：支持带二次确认的「清理已删文件」（镜像删除）；配合可选伴生接口可实现跨设备聊天删除传播、本地 `SHA-256` 版本基线核对、30 天云端回收站与历史版本一键回退。
- **同步日志与排障**：保留最近 10 条实际发生文件变动或出错的同步记录，方便核对传输明细。

## 使用前提

- 客户端为 **TauriTavern**（桌面端 / 移动端，原版浏览器 SillyTavern 不支持）。
- 已在 Linux VPS 上部署并运行一个可访问的 [TT-Sync](https://github.com/Darkatse/TT-Sync) 服务端（常驻内存约 8–20 MB）。

## 快速开始

### 1. 部署 TT-Sync 服务端

完整安装、开机自启、防火墙放行与多用户隔离步骤见 **[TT-Sync 服务器部署指南](docs/tt-sync-server-setup.md)**。

```bash
# 安装单文件二进制
curl -fsSL https://raw.githubusercontent.com/Darkatse/TT-Sync/main/scripts/install.sh | sh -s -- --dir ~/.local/bin

# 初始化（将 YOUR_VPS_IP 替换为你的公网 IP）
mkdir -p ~/tt-sync/state ~/tt-sync/data
~/.local/bin/tt-sync --state-dir ~/tt-sync/state --config-file ~/tt-sync/state/config.toml \
  init --path ~/tt-sync/data --layout tauri-tavern \
  --public-url https://YOUR_VPS_IP:8443 --listen 0.0.0.0:8443

# 放行 8443/tcp 并后台常驻后，生成一次性配对链接
~/.local/bin/tt-sync --state-dir ~/tt-sync/state --config-file ~/tt-sync/state/config.toml \
  pair open --rw --mirror --expires 30m
```

### 2. 安装并绑定插件

1. 在 TauriTavern 的 **「扩展 → 安装扩展」** 中输入仓库地址并安装：
   ```text
   https://github.com/hanabiovo/tt-cloud-sync.git
   ```
2. 重启或刷新后，点击聊天输入框底栏左侧的云朵图标打开面板。
3. 在 **「服务器」** 页粘贴上一步生成的 `tauritavern://tt-sync/pair?...` 配对链接完成绑定。

### 3. 首次同步与日常使用

1. **初始配平**：在 **「范围」** 页选 **「全量搬家」**，先在数据最全的设备上点 **「仅上传」**，再到另一台设备上点 **「仅拉取」**。
2. **日常运转**：配平后切回 **「日常同步」** 或 **「仅聊天」**，打开 **「无感自动同步」** 即可。

## 可选进阶：历史版本回退与云端回收站

官方 `TT-Sync` 服务端只保留每个文件的最新单副本。如需防止误删聊天/世界书/预设，可在 VPS 上额外挂载外置 Git 版本库与轻量伴生 HTTP 接口：

- 版本库放在同步目录之外，不会向客户端回传多余文件；
- 在插件 **「服务器」** 页填入伴生接口地址与 Token 后，即可在 **「同步 → 特殊操作 → 通过备份回退」** 中使用云端回收站还原与历史版本一键回退，并启用基于文件哈希核对的跨设备聊天删除同步。

配置方法见 **[TT-Sync 服务器部署指南 · 外置自动版本库章节](docs/tt-sync-server-setup.md#九可选外置自动版本库与面板一键回退)**。

## 注意事项

- **关于同步删除**：日常同步默认不删除云端已有文件；如需彻底删除，可使用 **「清理已删文件」** 或配置伴生接口启用回收站删除传播。
- **关于 `secrets.api_keys`**：密钥传输加密但服务端硬盘为明文存储，仅建议在个人独享 VPS 上勾选。
- **系统校时**：同步依赖文件修改时间判断新旧，请确保各设备开启系统自动校时。
