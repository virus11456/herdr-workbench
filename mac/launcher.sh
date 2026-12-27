#!/bin/sh
# Started by double-clicking the app. The installer asks questions, so it runs
# in Terminal, from a temporary copy that still works after the disk is ejected.
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")/../Resources/herdr-workbench" && pwd)
work=$(mktemp -d "${TMPDIR:-/tmp}/herdr-install.XXXXXX")
cp -R "$here" "$work/herdr-workbench"
cat > "$work/herdr.command" <<'SCRIPT'
#!/bin/sh
main() {
  work=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
  clear
  if sh "$work/herdr-workbench/Install.command"; then
    printf '\n安裝完成，可以關掉這個視窗。\n'
  else
    printf '\n沒有安裝完成。請看上面的說明，處理好後再打開「安裝 Herdr」。\n'
  fi
  case "$work" in */herdr-install.??????) cd /; rm -rf "$work";; esac
  exit 0
}
main
SCRIPT
chmod 700 "$work/herdr.command"
exec open -a Terminal "$work/herdr.command"
