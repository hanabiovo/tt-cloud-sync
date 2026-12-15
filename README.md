# TT 云端同步 (tt-cloud-sync)

为 [TauriTavern](https://github.com/Darkatse/TauriTavern) 打造的极简「单一数据源」云端同步前端扩展。

直接复用 TauriTavern 内置的 [TT-Sync](https://github.com/Darkatse/TT-Sync) 同步引擎，无需修改 TT 本体，也无需安装 Node.js 服务端插件。

## 核心特点

- **单一数据源体验**：不再纠结“该上传还是下载”，点击「立即双向对齐」即可按序安全拉取最新并推送本地改动。
- **防误盖兜底**：默认锁定 `Incremental`（不删除多余文件）+ `prefer-newer`（优先保留较新文件），AI 正在生成回复时自动暂停同步，避免传出残档。
- **过程完全透明**：实时展示同步阶段、文件/字节进度、当前正在传输的文件名，并保留最近 5 次同步日志（失败时明确告知是否动过本地原档）。
- **按需局部刷新**：拉取完成后仅在当前聊天文件被更新时局部刷新当前聊天，不再每次粗暴重载整个页面。
- **三步绑定引导**：首次打开自动检测是否已绑定 TT-Sync 服务器，未绑定时可直接在面板内粘贴 `tauritavern://tt-sync/pair?...` 邀请链接完成配置。

## 安装方式

在 TauriTavern 的「扩展 → 安装扩展」中直接粘贴本仓库链接：

```text
https://github.com/hanabiovo/tt-cloud-sync.git
```

安装完成后重启或刷新 TauriTavern 即可在页面右下角看到同步状态点（也可在「扩展」抽屉里找到 **TT 云端同步**）。

## 使用前提

1. 运行在 **TauriTavern** 客户端（桌面端 / 移动端均可，原版浏览器 SillyTavern 不支持 Tauri 内部同步命令）。
2. 已部署并运行一个 [TT-Sync](https://github.com/Darkatse/TT-Sync) 远程同步服务端，并获取到配对链接。
