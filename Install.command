#!/bin/sh
set -eu
cd "$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
export PATH="$HOME/.local/bin:$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"

node_ready() {
  command -v node >/dev/null 2>&1 && [ "$(node -p 'Number(process.versions.node.split(".")[0])>=20' 2>/dev/null)" = true ]
}
# Official build from nodejs.org, checked against its published SHA-256 list.
# It goes into the owner's home folder and never replaces an existing Node.js.
install_node() {
  if [ -e "$HOME/.local/node" ]; then
    echo "$HOME/.local/node 已經存在，但版本太舊或不能用。請先移走這個資料夾，再重新開啟安裝器。"
    return 1
  fi
  case "$(uname -m)" in arm64) arch=arm64;; x86_64) arch=x64;; *) echo '不支援這台電腦的處理器。'; return 1;; esac
  work=$(mktemp -d "${TMPDIR:-/tmp}/herdr-node.XXXXXX")
  trap 'rm -rf "$work"' EXIT
  site=https://nodejs.org/dist/latest-v24.x
  echo '正在下載 Node.js…'
  curl -fsSL --proto '=https' -o "$work/sums" "$site/SHASUMS256.txt" || return 1
  line=$(grep -E "  node-v24\.[0-9]+\.[0-9]+-darwin-$arch\.tar\.gz\$" "$work/sums") || return 1
  file=${line##* }
  curl -fL --proto '=https' --progress-bar -o "$work/$file" "$site/$file" || return 1
  (cd "$work" && printf '%s\n' "$line" | shasum -a 256 -c - >/dev/null) || { echo '下載的檔案和官方不一致，已停止。'; return 1; }
  mkdir "$work/node"
  tar -xzf "$work/$file" -C "$work/node" --strip-components 1 || return 1
  mkdir -p "$HOME/.local"
  mv "$work/node" "$HOME/.local/node"
  rm -rf "$work"
  trap - EXIT
}
# An older copy found first must not hide the one this installer fetched.
use_own_node() { export PATH="$HOME/.local/node/bin:$PATH"; node_ready; }

if ! node_ready && ! use_own_node; then
  echo 'Herdr 需要 Node.js，這台電腦還沒有（或版本太舊）。'
  printf '要從 nodejs.org 下載官方版本嗎？ [y/N] '
  read -r answer || answer=
  case "$answer" in y|Y) ;; *) echo '已取消。你也可以自己從 https://nodejs.org/ 安裝，再重新開啟安裝器。'; exit 1;; esac
  if ! install_node || ! use_own_node; then
    echo 'Node.js 沒有裝成功。請從 https://nodejs.org/ 安裝 Node.js 24 LTS，再重新開啟安裝器。'
    exit 1
  fi
fi
echo 'Herdr Workbench：先檢查電腦上已有的工具，再列出安裝範圍；登入與權限由你親自確認。'
exec node setup.mjs --confirm "$@"
