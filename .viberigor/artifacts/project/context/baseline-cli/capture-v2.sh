#!/usr/bin/env bash
# scene-model 新基线（任务 7.6）：旧序列 capture.sh 在场景模型下的输出，自动迁移打开之后冻结于 out-v2/。
# 与旧序列的差别：命令行不再隐式建场景，先 scene add work；mcp remove 前先移除场景对它的引用。
# 用法：在仓库根目录执行 bash .viberigor/artifacts/project/context/baseline-cli/capture-v2.sh <输出目录>
# 所有读写都落在固定的临时 HOME 下，不触碰真实用户目录。
set -u
OUT="${1:?用法: capture-v2.sh <输出目录>}"
HOME_DIR="C:/Users/018720/AppData/Local/Temp/skill-registry-baseline-home"
rm -rf "$HOME_DIR" "$OUT"
mkdir -p "$HOME_DIR" "$OUT"
# 注意：结果与路径写死在 C:/Users/018720/...，且取决于本机有没有 symlink 权限
# （本基线采集于无权限机器，输出里是 copy(symlink 不可用，已复制)）。比对只在同一环境内进行。
export USERPROFILE="$HOME_DIR" HOME="$HOME_DIR" APPDATA="$HOME_DIR/AppData/Roaming" LOCALAPPDATA="$HOME_DIR/AppData/Local"
# 固定 Agent，避免后续“默认按检测选择”改变比对基础；清除会影响路径的外部变量
export SKILLS_AGENT=workbuddy
unset CODEX_HOME CLAUDE_CONFIG_DIR CODEBUDDY_CONFIG_DIR SKILLS_AGENT_BY_APP
REPO="$(cd "$(dirname "$0")/../../../../.." && pwd)"
CLI="node $REPO/dist/index.js"
# 项目根：在沙箱的 proj 目录中运行，目录内放 .git 作为项目根标记，避免误用仓库自身作为项目根
PROJ="$HOME_DIR/proj"
mkdir -p "$PROJ/.git"
cd "$PROJ"

# 夹具：两个技能，demo-alpha 有两个版本
mk() { mkdir -p "$HOME_DIR/.skills-registry/$1/$2"; printf -- "---\nname: %s\nversion: %s\ndescription: fixture\n---\n\n# %s\n" "$1" "$2" "$1" > "$HOME_DIR/.skills-registry/$1/$2/SKILL.md"; }
mk demo-alpha 1.0.0; mk demo-alpha 1.2.0; mk demo-beta 0.1.0

n=0
run() {
  n=$((n+1))
  local name="$1"; shift
  local file
  file=$(printf "%s/%02d-%s.txt" "$OUT" "$n" "$name")
  { $CLI "$@" 2>&1; echo "exit=$?"; } > "$file"
  # 备份文件名含时间戳，归一化后才能逐字节比对
  sed -i -E 's/\.bak\.[0-9T:.-]+Z/.bak.<ts>/g' "$file"
}

run list-empty list
run store-prune-preview store prune
run scene-add-work scene add work
run add-alpha-work add demo-alpha --scene work
run add-beta-work add demo-beta --scene work
run list list
run sync-dry-run sync --dry-run
run use-work use work
run why-alpha why demo-alpha
run doctor doctor
run mcp-add mcp add demo-search --type stdio --command npx --args -y,mcp-search
run mcp-list mcp list
run harness-add harness add dev --scene work
run harness-add-mcp harness add-mcp dev --mcp demo-search
run harness-use-dry harness use dev --dry-run
run harness-use harness use dev
run harness-use-again harness use dev
run harness-restore harness restore dev
run harness-list harness list
run remove-beta remove demo-beta --scene work
run harness-use-missing-scene-add harness add orphan --scene no-such-scene
run harness-use-missing-scene harness use orphan
run harness-restore-not-found harness restore orphan
rm -f "$HOME_DIR/.workbuddy/.mcp.json" "$HOME_DIR/.workbuddy/models.json"
run harness-use-no-backup harness use dev
run harness-restore-no-backup harness restore dev
run add-project add demo-alpha --project --scene work
run list-project list
run remove-project remove demo-alpha --project --scene work
run scene-remove-mcp scene remove-mcp dev demo-search
run mcp-remove mcp remove demo-search
run list-final list
run help-noargs
echo "captured $n commands into $OUT"
