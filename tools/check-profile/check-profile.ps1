<#
  Проверка переноса настоящего профиля Aether в PROJECT-DARK.

  Настоящий профиль только читается. Программа делает две копии: одна остаётся нетронутой, вторую открывает
  портативный Aether. В отчёт попадают количества записей, без адресов, названий и ключей.

  -Restore          вернуть профиль из сохранённой копии (текущий при этом переименовывается, не удаляется)
  -Answers          ответы через запятую, без вопросов на экране; только для автоматической проверки
  -AutoCloseSeconds закрыть Aether самому через столько секунд; только для автоматической проверки
#>
param(
  [string]$ProfilePath = (Join-Path $env:APPDATA 'Aether Browser'),
  [string]$WorkRoot = (Join-Path $env:USERPROFILE 'Aether-check'),
  [switch]$Restore,
  [string]$Answers = '',
  [int]$AutoCloseSeconds = 0
)
Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false
$unattended = $Answers -ne ''
$stamp = Get-Date -Format 'MMdd-HHmmss'

function Say([string]$text, [string]$color = 'Gray') { Write-Host $text -ForegroundColor $color }
function Step([string]$text) { Write-Host ''; Write-Host $text -ForegroundColor Cyan }
function Fail([string]$text) { throw (New-Object System.InvalidOperationException $text) }

# SQLite, который есть в самой Windows 10 и 11. Ничего ставить не нужно.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Text;
public static class AetherSqlite {
  const string Dll = "winsqlite3.dll";
  [DllImport(Dll, CallingConvention = CallingConvention.StdCall)] static extern int sqlite3_open_v2(byte[] file, out IntPtr db, int flags, IntPtr vfs);
  [DllImport(Dll, CallingConvention = CallingConvention.StdCall)] static extern int sqlite3_prepare_v2(IntPtr db, byte[] sql, int bytes, out IntPtr statement, IntPtr tail);
  [DllImport(Dll, CallingConvention = CallingConvention.StdCall)] static extern int sqlite3_step(IntPtr statement);
  [DllImport(Dll, CallingConvention = CallingConvention.StdCall)] static extern IntPtr sqlite3_column_text(IntPtr statement, int column);
  [DllImport(Dll, CallingConvention = CallingConvention.StdCall)] static extern int sqlite3_finalize(IntPtr statement);
  [DllImport(Dll, CallingConvention = CallingConvention.StdCall)] static extern int sqlite3_close(IntPtr db);
  static byte[] Utf8(string text) { return Encoding.UTF8.GetBytes(text + "\0"); }
  // The first column of the first row, or null. Only databases that are copies are opened.
  public static string First(string file, string sql) {
    IntPtr db, statement;
    int code = sqlite3_open_v2(Utf8(file), out db, 2 /* read and write, never create */, IntPtr.Zero);
    try {
      if (code != 0) throw new InvalidOperationException("SQLite " + code + " (open)");
      code = sqlite3_prepare_v2(db, Utf8(sql), -1, out statement, IntPtr.Zero);
      if (code != 0) throw new InvalidOperationException("SQLite " + code + ": " + sql);
      try {
        code = sqlite3_step(statement);
        if (code == 101) return null;
        if (code != 100) throw new InvalidOperationException("SQLite " + code + ": " + sql);
        IntPtr text = sqlite3_column_text(statement, 0);
        if (text == IntPtr.Zero) return null;
        int length = 0;
        while (Marshal.ReadByte(text, length) != 0) length++;
        byte[] bytes = new byte[length];
        Marshal.Copy(text, bytes, 0, length);
        return Encoding.UTF8.GetString(bytes);
      } finally { sqlite3_finalize(statement); }
    } finally { sqlite3_close(db); }
  }
}
'@

function Test-AetherRunning {
  if (Get-Process -Name 'Aether Browser' -ErrorAction SilentlyContinue) { return $true }
  # Chromium держит этот файл, пока профиль открыт, и убирает его при закрытии.
  return Test-Path -LiteralPath (Join-Path $ProfilePath 'lockfile')
}

function Wait-AetherClosed {
  while (Test-AetherRunning) {
    if ($unattended) { Fail 'Aether открыт. Закройте его и запустите проверку снова.' }
    Say 'Aether сейчас открыт. Закройте его окно. Если значок Aether остался у часов, завершите его через этот значок.' Yellow
    [void](Read-Host 'Когда закроете, нажмите Enter')
  }
}

function Copy-Folder([string]$from, [string]$to) {
  & robocopy.exe $from $to /E /COPY:DAT /DCOPY:DAT /R:2 /W:1 /XJ /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { Fail "Не удалось скопировать папку (код robocopy $LASTEXITCODE). Проверьте, хватает ли места на диске." }
}

# Каждый файл: путь, размер и SHA-256.
function Get-Prints([string]$folder) {
  $root = (Get-Item -LiteralPath $folder -Force).FullName.TrimEnd('\')
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $prints = @{}
  foreach ($file in Get-ChildItem -LiteralPath $root -Recurse -Force -File) {
    $stream = New-Object System.IO.FileStream($file.FullName, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
    try { $prints[$file.FullName.Substring($root.Length + 1)] = "$($file.Length) " + [BitConverter]::ToString($sha.ComputeHash($stream)) } finally { $stream.Dispose() }
  }
  $sha.Dispose()
  return $prints
}

function Compare-Prints($left, $right) {
  $different = @($left.Keys | Where-Object { $right[$_] -ne $left[$_] })
  $different += @($right.Keys | Where-Object { -not $left.ContainsKey($_) })
  return $different.Count
}

# База читается во временной копии: даже чтение SQLite создаёт рядом служебные файлы.
function Get-Facts([string]$folder, [string]$scratch) {
  [void](New-Item -ItemType Directory -Path $scratch -Force)
  foreach ($name in 'aether.db', 'aether.db-wal') {
    $source = Join-Path $folder $name
    if (Test-Path -LiteralPath $source) { Copy-Item -LiteralPath $source -Destination $scratch }
  }
  $db = Join-Path $scratch 'aether.db'
  $count = {
    param($table, $where)
    if ([AetherSqlite]::First($db, "SELECT count(*) FROM sqlite_master WHERE type='table' AND name='$table'") -eq '0') { return 0 }
    return [int][AetherSqlite]::First($db, "SELECT count(*) FROM $table $where")
  }
  $facts = [ordered]@{
    'Версия базы' = [int][AetherSqlite]::First($db, 'PRAGMA user_version')
    'База цела' = [AetherSqlite]::First($db, 'PRAGMA integrity_check')
    'Закладки' = & $count 'bookmarks' "WHERE type='bookmark'"
    'Папки закладок' = & $count 'bookmarks' "WHERE type='folder'"
    'Адреса в истории' = & $count 'history' ''
    'Разрешения сайтов' = & $count 'permissions' ''
    'Чаты с ИИ' = & $count 'ai_chats' ''
    'Статьи для чтения' = & $count 'reader_articles' ''
    'Сохранённые ключи моделей' = & $count 'kv' "WHERE key LIKE 'ai.key.%'"
  }
  return $facts
}

function Invoke-Restore {
  Step 'Возврат профиля из копии'
  $copies = @()
  if (Test-Path -LiteralPath $WorkRoot) {
    $copies = @(Get-ChildItem -LiteralPath $WorkRoot -Directory | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'copy-ok.txt') } | Sort-Object CreationTime)
  }
  if (-not $copies.Count) { Fail "Сохранённых копий в папке $WorkRoot нет." }
  $chosen = $copies[-1]
  if ($copies.Count -gt 1 -and -not $unattended) {
    Say 'Копий несколько. Для возврата к старой версии выберите последнюю, сделанную до установки новой:'
    for ($i = 0; $i -lt $copies.Count; $i++) { Say "  $($i + 1). $($copies[$i].CreationTime.ToString('dd.MM.yyyy HH:mm'))" }
    $number = 0
    while (-not ([int]::TryParse((Read-Host 'Номер копии'), [ref]$number) -and $number -ge 1 -and $number -le $copies.Count)) { }
    $chosen = $copies[$number - 1]
  }
  Say "Копия: $(Join-Path $chosen.FullName 'copy')"
  Say 'Текущий профиль будет переименован и останется рядом. Всё, что вы сделали в браузере после копии, будет в нём.'
  if (-not $unattended -and (Read-Host 'Вернуть профиль из этой копии? 1 = да, 2 = нет') -ne '1') { Say 'Ничего не изменено.'; return }
  Wait-AetherClosed
  $copy = Join-Path $chosen.FullName 'copy'
  if (Test-Path -LiteralPath $ProfilePath) {
    $aside = "$ProfilePath.before-$stamp"
    Move-Item -LiteralPath $ProfilePath -Destination $aside
    Say "Текущий профиль теперь здесь: $aside"
  }
  Copy-Folder $copy $ProfilePath
  if (Compare-Prints (Get-Prints $copy) (Get-Prints $ProfilePath)) { Fail "Профиль вернулся не полностью. Копия цела: $copy" }
  Say 'Готово: профиль такой же, как в копии.' Green
  Say 'Если нужна старая версия Aether, поставьте её сейчас, до первого запуска браузера.'
}

function Find-Portable {
  $folders = @($PSScriptRoot)
  try { $folders += (New-Object -ComObject Shell.Application).NameSpace('shell:Downloads').Self.Path } catch { $folders += (Join-Path $env:USERPROFILE 'Downloads') }
  $sums = @($folders | ForEach-Object { Join-Path $_ 'SHA256SUMS.txt' } | Where-Object { Test-Path -LiteralPath $_ })
  if (-not $sums.Count) { Fail 'Нет файла SHA256SUMS.txt. Скачайте его из черновика релиза в эту папку и запустите проверку снова.' }
  $known = @(Get-Content -LiteralPath $sums[0] | ForEach-Object { ($_ -split '\s+')[0].ToUpperInvariant() })
  $arch = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'x64' }
  $found = @(foreach ($folder in $folders) { if ($folder -and (Test-Path -LiteralPath $folder)) { Get-ChildItem -LiteralPath $folder -File -Filter "Aether-Browser-*-portable-$arch*.exe" } })
  if (-not $found.Count) { Fail "Не нашёл портативный Aether. Скачайте из черновика релиза файл, имя которого кончается на portable-$arch.exe, в «Загрузки» или в эту папку и запустите проверку снова." }
  foreach ($file in $found) { if ($known -contains (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash) { return $file } }
  Fail "Файл $($found[0].Name) не совпадает с контрольной суммой: он скачан не полностью или это другая сборка. Скачайте его снова из черновика релиза."
}

function Ask([string]$question, [int]$index) {
  if ($unattended) { return ($Answers -split ',')[$index].Trim() }
  while ($true) {
    $answer = (Read-Host "$question  1 = да, 2 = нет, 3 = не пользовался").Trim()
    if ($answer -in '1', '2', '3') { return $answer }
  }
}

function Invoke-Check {
  Say 'Проверка переноса профиля Aether. Ваш настоящий профиль только читается, меняется лишь его копия.' White
  if (-not (Test-Path -LiteralPath (Join-Path $ProfilePath 'aether.db'))) { Fail "Профиля Aether на этом ПК нет: в папке $ProfilePath нет базы aether.db. Переносить нечего, можно просто ставить новую версию." }

  Step '1 из 5. Портативный Aether'
  $exe = Find-Portable
  Say "$($exe.Name): контрольная сумма совпала." Green
  Wait-AetherClosed

  Step '2 из 5. Копия профиля. На большом профиле это несколько минут'
  $size = [long](Get-ChildItem -LiteralPath $ProfilePath -Recurse -Force -File | Measure-Object -Property Length -Sum).Sum
  $drive = New-Object System.IO.DriveInfo ([System.IO.Path]::GetPathRoot($WorkRoot))
  if ($drive.AvailableFreeSpace -lt 2 * $size + 2GB) { Fail "Мало места на диске $($drive.Name.TrimEnd('\')). Нужно примерно $([math]::Ceiling((2 * $size + 2GB) / 1GB)) ГБ." }
  $work = Join-Path $WorkRoot $stamp
  $copy = Join-Path $work 'copy'
  $try = Join-Path $work 'try'
  $data = Join-Path $try 'Aether Data'
  [void](New-Item -ItemType Directory -Path $copy, $try -Force)
  $before = Get-Prints $ProfilePath
  Copy-Folder $ProfilePath $copy
  if (Compare-Prints $before (Get-Prints $copy)) { Fail 'Копия не совпала с профилем. Закройте Aether полностью и запустите проверку снова.' }
  Set-Content -LiteralPath (Join-Path $work 'copy-ok.txt') -Encoding UTF8 -Value "Копия проверена: $($before.Count) файлов совпали по SHA-256."
  Say "Копия цела: $($before.Count) файлов совпали. Она здесь: $copy" Green

  Step '3 из 5. Вторая копия, для пробы'
  Copy-Folder $copy $data
  Copy-Item -LiteralPath $exe.FullName -Destination $try
  $was = Get-Facts $copy (Join-Path $work 'read-before')
  $db = Join-Path $data 'aether.db'
  # Проба не должна писать в общую папку синхронизации с другими компьютерами.
  if ([AetherSqlite]::First($db, "SELECT count(*) FROM kv WHERE key='sync.config'") -ne '0') {
    [void][AetherSqlite]::First($db, "DELETE FROM kv WHERE key IN ('sync.config','sync.key','sync.state')")
    Say 'В пробной копии синхронизация отключена. В настоящем профиле она осталась.'
  }
  $clears = [AetherSqlite]::First($db, "SELECT count(*) FROM kv WHERE key='settings' AND value LIKE '%""clearOnExit"":true%'") -ne '0'

  Step '4 из 5. Проба'
  Say 'Сейчас откроется новый Aether с копией ваших данных. Посмотрите:'
  Say '  - закладки (Ctrl+Shift+O) и историю (Ctrl+H);'
  Say '  - сайт, на котором вы входили в аккаунт. Обновите его страницу: Ctrl+R;'
  Say '  - тему, вкладки и рабочие пространства;'
  Say '  - подключение модели: Настройки, Центр управления ИИ.'
  Say 'Затем закройте его и вернитесь в это окно. Если значок Aether остался у часов, завершите его через этот значок.'
  Say 'Windows может написать о неизвестном издателе: контрольная сумма уже сверена, выберите «Подробнее», затем «Выполнить в любом случае».'
  if (-not $unattended) { [void](Read-Host 'Нажмите Enter, чтобы открыть') }
  try { $started = Start-Process -FilePath (Join-Path $try $exe.Name) -WorkingDirectory $try -PassThru } catch { Fail 'Aether не запустился: запуск отменён или его запретила Windows.' }
  $opened = Get-Date
  $seen = $false
  while (-not $started.HasExited -or (Get-Process -Name 'Aether Browser' -ErrorAction SilentlyContinue)) {
    Start-Sleep -Milliseconds 500
    $windows = @(Get-Process -Name 'Aether Browser' -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 })
    if ($windows.Count) { $seen = $true }
    if ($AutoCloseSeconds -and ((Get-Date) - $opened).TotalSeconds -gt $AutoCloseSeconds) { foreach ($window in $windows) { [void]$window.CloseMainWindow() }; Start-Sleep -Seconds 2 }
  }
  if (-not $seen) { Fail 'Окно Aether не появилось.' }

  Step '5 из 5. Итог'
  $questions = 'Закладки и папки на месте?', 'История на месте?', 'На сайте, где вы входили, вы всё ещё вошли?', 'Тема, вкладки и пространства прежние?', 'Подключение модели на месте и ключ не просит заново?'
  $replies = @(for ($i = 0; $i -lt $questions.Count; $i++) { Ask $questions[$i] $i })
  $now = Get-Facts $data (Join-Path $work 'read-after')
  $untouched = -not (Compare-Prints $before (Get-Prints $ProfilePath))
  $good = $untouched -and $now['База цела'] -eq 'ok' -and $replies -notcontains '2'
  $lines = @('Проверка переноса профиля Aether', "Дата: $(Get-Date -Format 'yyyy-MM-dd HH:mm')", "Windows: $([Environment]::OSVersion.Version)", "Сборка: $($exe.Name)", '', 'Было -> стало:')
  foreach ($name in $was.Keys) {
    $mark = ''
    if ($was[$name] -is [int] -and $now[$name] -lt $was[$name]) {
      $mark = '  СТАЛО МЕНЬШЕ'
      if ($clears -and $name -eq 'Адреса в истории') { $mark = '  очищено: включена очистка при выходе' } else { $good = $false }
    }
    $lines += "  ${name}: $($was[$name]) -> $($now[$name])$mark"
  }
  $lines += '', 'Ваши ответы:'
  for ($i = 0; $i -lt $questions.Count; $i++) { $lines += "  $($questions[$i]) $(@{ '1' = 'да'; '2' = 'НЕТ'; '3' = 'не пользовался' }[$replies[$i]])" }
  $lines += '', "Настоящий профиль не изменился: $(if ($untouched) { 'да' } else { 'НЕТ' })", "Копия профиля: $($before.Count) файлов, все совпали", '', "ИТОГ: $(if ($good) { 'перенос прошёл' } else { 'есть расхождения, новую версию пока не ставьте' })"
  $report = Join-Path $work 'report.txt'
  Set-Content -LiteralPath $report -Encoding UTF8 -Value $lines
  Write-Host ''
  foreach ($line in $lines) { Say $line $(if ($line -match 'НЕТ|МЕНЬШЕ|расхождения') { 'Yellow' } elseif ($line -match '^ИТОГ') { 'Green' } else { 'Gray' }) }
  Write-Host ''
  Say "Отчёт: $report"
  Say "Папку $work не удаляйте, пока не поработаете в новой версии. В ней ваши входы на сайты: никому её не отправляйте."
  if ($good) { Say 'Теперь можно ставить setup.exe. Если что-то не понравится, restore-profile.cmd вернёт профиль из копии.' Green }
  return $good
}

try {
  if ($Restore) { Invoke-Restore; exit 0 }
  if (Invoke-Check) { exit 0 } else { exit 2 }
} catch [System.InvalidOperationException] {
  Write-Host ''
  Say $_.Exception.Message Yellow
  if (-not $Restore) { Say 'Ваш настоящий профиль не изменён.' }
  exit 1
} catch {
  Write-Host ''
  Say "Проверка остановилась из-за ошибки: $($_.Exception.Message)" Red
  Say "Строка $($_.InvocationInfo.ScriptLineNumber)"
  if (-not $Restore) { Say 'Ваш настоящий профиль не изменён.' }
  exit 1
}
