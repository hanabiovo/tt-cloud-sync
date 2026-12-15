# TT-Sync 服务器部署指南（Linux VPS）

本教程带你用最轻量的方式，在任意一台 Linux VPS 上部署 [TT-Sync](https://github.com/Darkatse/TT-Sync) 远程同步服务端，作为你多台 TauriTavern 设备的「单一数据源」云端中心。

- **资源占用极低**：官方 Rust 单文件程序，不依赖 Docker、Node.js 或数据库，空闲常驻内存仅约 **8–20 MB**，1 核 512 MB 内存的最低配 VPS 也能轻松运行。
- **无需域名与证书续期**：默认使用自签名 TLS 1.3 + SPKI 公钥指纹固定，直接通过 `https://<服务器IP>:8443` 连接，不存在每三个月证书轮换导致重新配对的问题。

---

## 一、部署前准备

1. 一台可 SSH 登录的 Linux VPS（Ubuntu / Debian 等均可），记下它的公网 IP（下文以 `YOUR_VPS_IP` 代替，系统用户以 `ubuntu` 为例；如果你用 `root` 登录，把命令中的 `/home/ubuntu` 替换为 `/root` 并去掉 `sudo` 即可）。
2. 一个用于同步的 TCP 端口（默认 `8443`）。

---

## 二、一键安装 TT-Sync

SSH 登录服务器后，执行官方安装脚本：

```bash
curl -fsSL https://raw.githubusercontent.com/Darkatse/TT-Sync/main/scripts/install.sh | sh -s -- --dir ~/.local/bin
```

验证安装成功：

```bash
~/.local/bin/tt-sync --version
```

正常会输出类似 `tt-sync 2.6.0`。

---

## 三、初始化目录与配置

将**状态目录**（存放身份密钥、证书、已配对设备）与**数据目录**（存放同步上来的酒馆存档）分开存放：

```bash
mkdir -p ~/tt-sync/state ~/tt-sync/data

~/.local/bin/tt-sync \
  --state-dir ~/tt-sync/state \
  --config-file ~/tt-sync/state/config.toml \
  init \
  --path ~/tt-sync/data \
  --layout tauri-tavern \
  --public-url https://YOUR_VPS_IP:8443 \
  --listen 0.0.0.0:8443
```

> 请把上面命令中的 `YOUR_VPS_IP` 替换为你 VPS 的真实公网 IP。

执行体检命令，确认所有项均显示绿色 `✓`：

```bash
~/.local/bin/tt-sync \
  --state-dir ~/tt-sync/state \
  --config-file ~/tt-sync/state/config.toml \
  doctor
```

---

## 四、配置 `systemd` 后台常驻与开机自启

写入系统服务文件（如果当前不是 `ubuntu` 用户，请将 `User`、`Group` 和路径中的 `ubuntu` 改为你的实际用户名）：

```bash
sudo tee /etc/systemd/system/tt-sync.service > /dev/null << 'EOF'
[Unit]
Description=TT-Sync Remote Synchronization Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=ubuntu
Group=ubuntu
ExecStart=/home/ubuntu/.local/bin/tt-sync --state-dir /home/ubuntu/tt-sync/state --config-file /home/ubuntu/tt-sync/state/config.toml serve
Restart=on-failure
RestartSec=3

[Install]
WantedBy=multi-user.target
EOF
```

启用并启动服务：

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now tt-sync
sudo systemctl status tt-sync --no-pager
```

看到 `active (running)` 即表示服务已在后台稳定运行。

---

## 五、放行端口与收紧目录权限

### 1. 本机防火墙放行（如启用了 UFW）

```bash
sudo ufw allow 8443/tcp
```

### 2. 云厂商控制台放行（非常重要）

如果你使用的是**腾讯云、阿里云、AWS、甲骨文**等带外层防火墙 / 安全组的云服务器，**务必登录云厂商网页控制台**，在安全组 / 防火墙入站规则中新增一条：

- **协议**：TCP
- **端口**：`8443`
- **来源**：`0.0.0.0/0`（全部 IPv4）
- **策略**：允许

> 如果在 TauriTavern 配对时遇到 `error sending request for url (https://...:8443/v2/pair/complete...)`，90% 是云厂商安全组忘记放行 `8443` 端口。

### 3. 收紧目录权限（推荐）

防止同机其他低权限进程读取你的聊天记录或 API 密钥：

```bash
chmod 700 ~/tt-sync ~/tt-sync/state ~/tt-sync/data
```

---

## 六、生成配对链接并绑定设备

每次需要绑定一台新设备（电脑、手机等），在服务器上生成一条**一次性配对链接**（默认仅读写；如果你希望在插件里使用「特殊操作 → 清理已删文件」，可加上 `--mirror` 参数）：

```bash
# 标准读写（不开启镜像删除）
~/.local/bin/tt-sync \
  --state-dir ~/tt-sync/state \
  --config-file ~/tt-sync/state/config.toml \
  pair open --rw --expires 30m

# 如需支持插件内的「清理已删文件」功能，加上 --mirror
~/.local/bin/tt-sync \
  --state-dir ~/tt-sync/state \
  --config-file ~/tt-sync/state/config.toml \
  pair open --rw --mirror --expires 30m
```

把输出中以 `tauritavern://tt-sync/pair?...` 开头的链接复制出来：
1. 打开 TauriTavern 中的 **TT 云端同步** 面板，切到 **「服务器」** 标签页（或在 TT 原生同步设置中）；
2. 粘贴链接并点击 **「绑定云端中心」**；
3. 需要绑定第二台设备（例如手机）时，**重新执行一次上面的 `pair open` 命令**生成第二条链接（每条链接用完即废）。

### 首次同步建议
1. **先备份**：首次测试前，建议在数据最全的设备上导出一份本地备份。
2. **先传后拉**：在数据最完整的那台设备上勾选范围并点一次 **「仅上传」** 给云端打底，再在另一台设备上点 **「仅拉取」** 或 **「立即同步」**。
3. **日常自动同步范围**：建议只勾选聊天记录（以及按需勾选角色卡、世界书、预设），**不建议将 `extensions.*` 扩展目录放入自动同步**，以免文件碎片过多或在运行中热覆盖扩展脚本。

---

## 七、一台 VPS 如何分给多位朋友使用？

TT-Sync 默认是单用户多设备模型：**连到同一个实例的所有设备会共享同一份角色卡、聊天记录和密钥**。

如果想把同一台 VPS 借给朋友同步，**不要把你的配对链接直接发给朋友**，而是为每位朋友单独开一个隔离实例：
1. 新建独立目录（例如 `~/tt-sync-friend1/state` 和 `~/tt-sync-friend1/data`）；
2. 初始化时换一个新端口（例如 `--listen 0.0.0.0:8444 --public-url https://YOUR_VPS_IP:8444`）；
3. 单独创建一个 `tt-sync-friend1.service` 并在安全组放行 `8444/tcp`；
4. 用该实例的配置路径执行 `pair open --rw` 生成专属配对链接发给朋友。

---

## 八、常用运维命令速查

```bash
# 查看服务运行日志
sudo journalctl -u tt-sync -n 50 --no-pager

# 查看已配对设备列表
~/.local/bin/tt-sync --state-dir ~/tt-sync/state --config-file ~/tt-sync/state/config.toml peers list

# 撤销某台设备的访问权限
~/.local/bin/tt-sync --state-dir ~/tt-sync/state --config-file ~/tt-sync/state/config.toml peers revoke <DEVICE_ID>

# 给云端数据打一份静态冷备份（存放在同步目录外）
mkdir -p ~/tt-sync-backups
tar -czf ~/tt-sync-backups/backup-$(date +%Y%m%d).tar.gz -C ~/tt-sync data
```

> **安全说明**：TT-Sync 加密的是传输链路，同步到服务器上的文件（包括你勾选了 `secrets.api_keys` 后的 `default-user/secrets.json`）在服务器硬盘上是原文件存放的。只要 VPS 为你个人独享且不与他人共用同一实例，风险即可控。

---

## 九、（可选）外置自动版本库与面板一键回退

如果希望在误删世界书条目、改坏预设或清理错会话并已上传后，仍能从云端找回历史版本，可以在 VPS 上挂载一个**外置 Git 历史库**（与 `~/tt-sync/data` 完全分离，不会在同步目录里产生 `.git` 文件）。

### 1. 安装 `inotify-tools` 并初始化外置历史库

```bash
sudo apt-get update && sudo apt-get install -y inotify-tools git

git init --separate-git-dir=~/tt-sync-history.git /tmp/tt-init-tmp
rm -rf /tmp/tt-init-tmp
chmod 700 ~/tt-sync-history.git
git --git-dir=~/tt-sync-history.git config user.name "TT-Sync History"
git --git-dir=~/tt-sync-history.git config user.email "tt-sync@local"
git --git-dir=~/tt-sync-history.git config core.quotepath false
```

写入忽略规则（排除密钥、图片、缓存、扩展，仅追踪聊天、世界书、预设和设置等纯文本文件）：

```bash
cat > ~/tt-sync-history.git/info/exclude << 'EOF'
default-user/secrets.json
default-user/thumbnails/
default-user/backgrounds/
default-user/assets/
default-user/User Avatars/
default-user/user/images/
default-user/backups/
default-user/vectors/
default-user/extensions/
extensions/
_tauritavern/agent-workspaces/
*.png
*.jpg
*.jpeg
*.webp
*.gif
*.mp4
*.webm
*.mp3
*.wav
*.ogg
*.zip
*.tar
*.tar.gz
*.tdb
EOF

git --git-dir=~/tt-sync-history.git --work-tree=~/tt-sync/data add -A
git --git-dir=~/tt-sync-history.git --work-tree=~/tt-sync/data commit -m "initial snapshot"
```

### 2. 配置自动监听脚本与常驻服务

创建 `~/tt-sync/history-watcher.sh`（收到上传变动后静置 5 秒自动提交一次增量版本）：

```bash
cat > ~/tt-sync/history-watcher.sh << 'EOF'
#!/usr/bin/env bash
set -euo pipefail

GIT_DIR="$HOME/tt-sync-history.git"
WORK_TREE="$HOME/tt-sync/data"

commit_changes() {
    git --git-dir="$GIT_DIR" --work-tree="$WORK_TREE" add -A
    if ! git --git-dir="$GIT_DIR" --work-tree="$WORK_TREE" diff --cached --quiet; then
        local ts
        ts=$(date '+%Y-%m-%d %H:%M:%S')
        git --git-dir="$GIT_DIR" --work-tree="$WORK_TREE" commit -m "sync: $ts" --quiet
    fi
}

while true; do
    inotifywait -qq -r \
        -e close_write,moved_to,delete,create \
        --exclude '/(thumbnails|backgrounds|assets|User Avatars|backups|vectors|extensions|agent-workspaces)/' \
        "$WORK_TREE/default-user" || true
    sleep 5
    commit_changes || true
done
EOF
chmod +x ~/tt-sync/history-watcher.sh
```

注册为 `systemd` 服务 `tt-sync-history.service` 并启动后，每次上传都会自动留痕。日常可直接通过命令行查历史和还原单个文件：

```bash
# 查看最近 10 次上传历史与变动文件
git --git-dir=~/tt-sync-history.git log -n 10 --stat --oneline

# 还原指定历史版本的单个文件并刷新时间（随后在 TT 点「仅拉取」即可同步回本机）
git --git-dir=~/tt-sync-history.git --work-tree=~/tt-sync/data checkout <提交号> -- "<文件路径>"
touch ~/tt-sync/data/"<文件路径>"
```

### 3. （进阶）接入插件内的可视化一键回退

如果希望直接在 `tt-cloud-sync` 面板的 **「同步 → 特殊操作 → 通过备份回退」** 中浏览版本列表并点击回退，可以在本机 `127.0.0.1:8025` 挂一个极简的 HTTP 伴生接口，提供 `GET /history` 与 `POST /restore`（校验随机 `Authorization: Bearer <Token>` 并限制路径在 `default-user/` 白名单内、禁止读取 `secrets.json`），再通过 Nginx HTTPS 反代暴露给插件，在插件的「服务器」页填入接口地址和 Token 即可使用。

