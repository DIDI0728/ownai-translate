# publish.ps1 — 一键发布 OwnAI Translate 到 GitHub（公开仓库）
#
# 用法：在你自己的电脑终端（有网络的环境）里，进入项目目录后运行：
#   .\publish.ps1
#
# 若提示"禁止运行脚本"（PowerShell 执行策略限制），请先执行一次：
#   Set-ExecutionPolicy -Scope CurrentUser RemoteSigned
# 或不想改动系统设置时，单次绕过执行策略：
#   powershell -ExecutionPolicy Bypass -File .\publish.ps1
#
# 脚本会自动：
#   1. 检测并安装 git（winget）
#   2. 检测并安装 GitHub CLI（winget）
#   3. 引导你在浏览器中完成 gh 登录授权
#   4. 初始化 git 仓库并提交
#   5. 创建公开仓库 ownai-translate 并推送
#
# 最终仓库地址：https://github.com/DIDI0728/ownai-translate

# 注意：不要改为 'Stop'！PS 5.1 下原生命令写 stderr 时，
# Stop 模式会把 2>$null 变成致命错误，导致脚本中途退出。
$ErrorActionPreference = 'Continue'

$RepoName = 'ownai-translate'
$RepoOwner = 'DIDI0728'
$RepoDesc = 'OwnAI Translate · 用自己的 AI 翻译任意网页（双语对照，自动跳过代码块）'
$RepoUrl = "https://github.com/$RepoOwner/$RepoName"

Set-Location $PSScriptRoot

function Find-Tool {
  param([string[]]$Names)
  foreach ($n in $Names) {
    $cmd = Get-Command $n -ErrorAction SilentlyContinue
    if ($cmd) { return $cmd.Source }
  }
  return $null
}

function Refresh-Path {
  $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' +
              [Environment]::GetEnvironmentVariable('Path', 'User') + ';' + $env:Path
}

# ---------- 1. git ----------
$git = Find-Tool @('git')
if (-not $git) {
  Write-Host '[1/5] 未检测到 git，正在通过 winget 安装 Git（可能需要几分钟）...'
  winget install --id Git.Git -e --source winget --accept-package-agreements --accept-source-agreements
  Refresh-Path
  $git = Find-Tool @('git')
  if (-not $git) { throw 'git 安装失败：请手动安装 https://git-scm.com 后重新运行本脚本。' }
}
Write-Host "[1/5] git 就绪: $git"

# ---------- 2. gh CLI ----------
$gh = Find-Tool @('gh')
if (-not $gh) {
  Write-Host '[2/5] 未检测到 GitHub CLI，正在通过 winget 安装（可能需要几分钟）...'
  winget install --id GitHub.cli -e --source winget --accept-package-agreements --accept-source-agreements
  Refresh-Path
  $gh = Find-Tool @('gh')
  if (-not $gh) { throw 'gh 安装失败：请手动安装 https://cli.github.com 后重新运行本脚本。' }
}
Write-Host "[2/5] GitHub CLI 就绪: $gh"

# ---------- 3. gh 登录 ----------
Write-Host '[3/5] 检查 gh 登录状态...'
gh auth status 2>&1 | Out-Null
if ($LASTEXITCODE -ne 0) {
  Write-Host ''
  Write-Host '需要完成 gh 登录授权（gh CLI 与浏览器登录是两回事，只需授权一次）。'
  Write-Host '终端会显示一个一次性代码，并自动打开浏览器——'
  Write-Host '你在浏览器里已经登录 GitHub 的话，粘贴代码并点 Authorize 即可。'
  Write-Host ''
  gh auth login --hostname github.com --git-protocol https --web
  gh auth status 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'gh 登录失败：请手动运行 gh auth login 后重试。' }
}
Write-Host '[3/5] gh 登录状态正常'

# ---------- 4. git 身份 ----------
Write-Host '[4/5] 检查 git 提交身份...'
$name = git config user.name 2>$null
$email = git config user.email 2>$null
if (-not $name) { git config user.name $RepoOwner }
if (-not $email) {
  $email = Read-Host '请输入你的 GitHub 邮箱（用于提交记录，如 name@example.com）'
  if (-not $email) { throw '未提供邮箱，无法提交。' }
  git config user.email $email
}
Write-Host "[4/5] git 身份: $(git config user.name) <$(git config user.email)>"

# ---------- 5. init + commit + 建仓推送 ----------
Write-Host '[5/5] 初始化仓库并推送...'
if (-not (Test-Path .git)) {
  git init -b main 2>&1 | Out-Null
  if ($LASTEXITCODE -ne 0) { git init }   # 旧版 git 不支持 -b
}
git add .
git commit -m 'OwnAI Translate: 用自己的 AI 翻译任意网页（双语对照）' --allow-empty

# 以 gh 实际登录的账号为准（避免硬编码属主与真实账号不一致）
$Owner = gh api user -q .login 2>$null
if (-not $Owner) { $Owner = $RepoOwner }
$RepoFull = "$Owner/$RepoName"
$RepoUrl = "https://github.com/$RepoFull"

gh repo view "$RepoFull" --json name 2>&1 | Out-Null
if ($LASTEXITCODE -eq 0) {
  Write-Host "仓库已存在：$RepoUrl"
  git remote remove origin 2>&1 | Out-Null
  git remote add origin "https://github.com/$RepoFull.git"
} else {
  Write-Host "创建公开仓库 $RepoName（属主：$Owner）..."
  gh repo create $RepoName --public --source . --remote origin --description $RepoDesc
  if ($LASTEXITCODE -ne 0) {
    throw "创建仓库失败：可能仓库名已被占用，或网络问题。可手动在 GitHub 网页创建后重跑，或改 publish.ps1 里的 `$RepoName。"
  }
}

# 首次尝试普通推送
$pushOut = git push -u origin main 2>&1
if ($LASTEXITCODE -ne 0) {
  Write-Host ''
  Write-Host '推送被拒，远程详情：'
  $pushOut | ForEach-Object { Write-Host "  $_" }
  git fetch origin 2>&1 | Out-Null
  $hasRemoteMain = git rev-parse --verify origin/main 2>$null
  if ($hasRemoteMain) {
    Write-Host ''
    Write-Host '原因：远程仓库已有内容（可能之前自动生成了 README 等），与本地历史不兼容。'
    Write-Host '远程当前文件：'
    git ls-tree --name-only origin/main | ForEach-Object { Write-Host "  $_" }
    Write-Host ''
    $choice = Read-Host '处理方式：[A] 强制覆盖远程内容（推荐，仓库是你自己的） [B] 拉取合并后再推送 [回车默认 A]'
    if ($choice -eq 'B' -or $choice -eq 'b') {
      Write-Host '正在拉取合并远程内容...'
      git pull origin main --no-rebase --allow-unrelated-histories 2>&1 | ForEach-Object { Write-Host "  $_" }
      git push -u origin main 2>&1 | ForEach-Object { Write-Host "  $_" }
    } else {
      Write-Host '正在强制覆盖远程内容（--force-with-lease，仅当远程未被再次改动时生效）...'
      git push -u origin main --force-with-lease 2>&1 | ForEach-Object { Write-Host "  $_" }
    }
  } else {
    Write-Host '远程没有 main 分支，推送失败详情如上。'
    Write-Host '若提示权限不足：请确认 gh 登录的账号就是仓库属主（运行 gh api user -q .login 查看）。'
  }
  if ($LASTEXITCODE -ne 0) { throw '推送失败：请根据上面的提示处理后重试。' }
}

Write-Host ''
Write-Host "=============================================="
Write-Host "✅ 发布完成！"
Write-Host "   仓库地址: $RepoUrl"
Write-Host "   克隆地址: https://github.com/$RepoOwner/$RepoName.git"
Write-Host "=============================================="
