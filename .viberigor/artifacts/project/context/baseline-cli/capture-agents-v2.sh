#!/usr/bin/env bash
# scene-model 新基线（任务 7.6）：capture-agents.sh 在场景模型下的输出，冻结于 out-agents-v2/。
# 与旧序列的差别：命令行不再隐式建场景，add 之前先 scene add work。
# 用法：在仓库根目录执行 bash .viberigor/artifacts/project/context/baseline-cli/capture-agents-v2.sh <输出目录>
# 注意：路径写死在 C:/Users/018720/...，且输出取决于本机有没有 symlink 权限（本基线采集于无权限机器）。
# 比对只在同一环境内进行。所有读写都落在临时 HOME 下，不触碰真实用户目录。
set -u
OUT="${1:?用法: capture-agents-v2.sh <输出目录>}"
BASE="C:/Users/018720/AppData/Local/Temp/skill-registry-baseline-agents"
rm -rf "$BASE" "$OUT"
mkdir -p "$BASE" "$OUT"
REPO="$(cd "$(dirname "$0")/../../../../.." && pwd)"
CLI="node $REPO/dist/index.js"
unset CODEX_HOME CLAUDE_CONFIG_DIR CODEBUDDY_CONFIG_DIR SKILLS_AGENT_BY_APP

capture_agent() {
  local agent="$1" viewrel="$2"
  local HOME_DIR="$BASE/$agent"
  mkdir -p "$HOME_DIR/proj/.git"
  export USERPROFILE="$HOME_DIR" HOME="$HOME_DIR" APPDATA="$HOME_DIR/AppData/Roaming" LOCALAPPDATA="$HOME_DIR/AppData/Local"
  export SKILLS_AGENT="$agent"
  cd "$HOME_DIR/proj"
  # 夹具：共享注册表里两个技能；Agent 视图目录里放一个待导入的旧技能
  for s in demo-alpha demo-beta; do
    mkdir -p "$HOME_DIR/.skills-registry/$s/1.0.0"
    printf -- "---\nname: %s\nversion: 1.0.0\ndescription: fixture\n---\n\n# %s\n" "$s" "$s" > "$HOME_DIR/.skills-registry/$s/1.0.0/SKILL.md"
  done
  mkdir -p "$HOME_DIR/$viewrel/legacy-one"
  printf -- "---\nname: legacy-one\nversion: 1.0.0\ndescription: fixture\n---\n\n# legacy-one\n" > "$HOME_DIR/$viewrel/legacy-one/SKILL.md"
  local n=0
  run() {
    n=$((n+1))
    local name="$1"; shift
    local file
    file=$(printf "%s/%s-%02d-%s.txt" "$OUT" "$agent" "$n" "$name")
    { $CLI "$@" 2>&1; echo "exit=$?"; } > "$file"
    sed -i -E 's/\.bak\.[0-9T:.-]+Z/.bak.<ts>/g' "$file"
  }
  run init-preview import
  run init-apply import --apply
  run scene-add-work scene add work
  run add add demo-alpha --scene work
  run sync sync
  run list list
  run harness-add harness add dev --scene work
  run harness-use-dry harness use dev --dry-run
  # registry-foundation C2：第 01、02 步原为 init、init --apply，改名为 import 后沿用原文件名；这里另采一步新的 init
  run init init
}

capture_agent claude-code ".claude/skills"
capture_agent codex ".codex/skills"
capture_agent codebuddy ".codebuddy/skills"
echo "captured into $OUT"
