# Pemasang Agent Absensi Lacos ERP - Windows 10/11, PowerShell 5.1+
#
#   irm https://app.lacosindonesia.com/agent/pasang-agent-absensi.ps1 | iex
#
# 1. Python 3 (dipasang lewat winget kalau belum ada) + pustaka requests (protokol mesin dibaca
#    agent sendiri - pyzk tidak dipakai lagi, lihat docs/ABSENSI_MESIN_DIAGNOSA.md)
# 2. agent di %LOCALAPPDATA%\LacosAbsensi + agent-config.json (IP mesin, secret, Comm Key)
# 3. tes sekali: baca mesin lalu kirim ke ERP - gagal = TIDAK dipasang otomatis
# 4. Task Scheduler "Lacos ERP - Agent Absensi": agent jalan tanpa jendela tiap Windows login,
#    dan dinyalakan lagi tiap 10 menit kalau mati. Keluaran: %LOCALAPPDATA%\LacosAbsensi\agent.log
# Jalankan lagi untuk memperbarui, mengganti IP/secret, atau menghapus agent.
#
# Sengaja tanpa `exit` (iex akan menutup jendela PowerShell) dan hanya ASCII (irm membaca
# berkas tanpa charset). Sumber di repo: frontend/agent/.

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$Sumber = 'https://app.lacosindonesia.com/agent'
$Folder = Join-Path $env:LOCALAPPDATA 'LacosAbsensi'
$Agent = Join-Path $Folder 'attendance-agent.py'
$Config = Join-Path $Folder 'agent-config.json'
$NamaTugas = 'Lacos ERP - Agent Absensi'

function Tulis([string]$teks, [string]$warna = 'Gray') { Write-Host $teks -ForegroundColor $warna }
function Berhenti([string]$teks) { Write-Host ''; Write-Host $teks -ForegroundColor Red; throw 'LACOS_BERHENTI' }

function Uji-Python([string]$perintah, [string[]]$awal) {
  try {
    $out = & $perintah @awal -c "import sys; print(sys.executable if sys.version_info >= (3, 8) else '')" 2>$null
    if ($LASTEXITCODE -eq 0 -and $out) {
      $exe = ([string]($out | Select-Object -Last 1)).Trim()
      if ($exe -and (Test-Path $exe)) { return $exe }
    }
  } catch { }
  return $null
}

function Cari-Python {
  if (Get-Command py -ErrorAction SilentlyContinue) { $p = Uji-Python 'py' @('-3'); if ($p) { return $p } }
  # `python` bisa berupa alias Microsoft Store yang hanya menyuruh memasang - Uji-Python menolaknya.
  if (Get-Command python -ErrorAction SilentlyContinue) { $p = Uji-Python 'python' @(); if ($p) { return $p } }
  foreach ($pola in @("$env:LOCALAPPDATA\Programs\Python\Python3*\python.exe", "$env:ProgramFiles\Python3*\python.exe")) {
    $f = Get-ChildItem $pola -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
    if ($f) { $p = Uji-Python $f.FullName @(); if ($p) { return $p } }
  }
  return $null
}

function Hentikan-Agent {
  if (Get-ScheduledTask -TaskName $NamaTugas -ErrorAction SilentlyContinue) {
    Stop-ScheduledTask -TaskName $NamaTugas -ErrorAction SilentlyContinue
  }
  # Mesin absensi melayani satu koneksi sekaligus - agent lama harus berhenti sebelum tes.
  Get-CimInstance Win32_Process -Filter "Name='pythonw.exe' OR Name='python.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine -like '*LacosAbsensi*' } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

function Hapus-Agent {
  Hentikan-Agent
  if (Get-ScheduledTask -TaskName $NamaTugas -ErrorAction SilentlyContinue) {
    Unregister-ScheduledTask -TaskName $NamaTugas -Confirm:$false
  }
  Remove-Item -Recurse -Force $Folder -ErrorAction SilentlyContinue
  Tulis 'Agent absensi dihapus dari PC ini. Data absensi yang sudah terkirim tetap ada di ERP.' 'Green'
}

function Pasang {
  Tulis ''
  Tulis '=== Pemasang Agent Absensi Lacos ERP ===' 'Cyan'
  if (-not $env:LOCALAPPDATA) { Berhenti 'LOCALAPPDATA tidak ditemukan - jalankan dari PowerShell biasa di akun Windows pengguna.' }

  $lama = $null
  if (Test-Path $Config) { try { $lama = Get-Content $Config -Raw | ConvertFrom-Json } catch { } }
  if ($lama -or (Get-ScheduledTask -TaskName $NamaTugas -ErrorAction SilentlyContinue)) {
    $pilih = Read-Host 'Agent sudah terpasang di PC ini. Ketik 1 = perbarui/ganti pengaturan, 2 = hapus agent [1]'
    if ($pilih -eq '2') { Hapus-Agent; return }
  }

  # 1. Python
  $py = Cari-Python
  if (-not $py) {
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) {
      Berhenti 'Python 3 belum terpasang dan winget tidak tersedia. Pasang Python dari https://www.python.org/downloads/ (centang "Add python.exe to PATH"), lalu jalankan perintah ini lagi.'
    }
    Tulis 'Memasang Python 3.12 lewat winget (beberapa menit)...'
    winget install -e --id Python.Python.3.12 --scope user --silent --accept-package-agreements --accept-source-agreements
    $py = Cari-Python
    if (-not $py) { Berhenti 'Python belum ditemukan sesudah dipasang. Tutup PowerShell, buka lagi, lalu jalankan perintah ini lagi.' }
  }
  Tulis "Python: $py"
  $pyw = Join-Path (Split-Path $py) 'pythonw.exe'
  if (-not (Test-Path $pyw)) {
    Tulis 'pythonw.exe tidak ada - agent akan berjalan dengan jendela kecil.' 'Yellow'
    $pyw = $py
  }

  # 2. Pustaka
  Tulis 'Memasang pustaka requests...'
  & $py -m pip --version *> $null
  if ($LASTEXITCODE -ne 0) { & $py -m ensurepip --upgrade *> $null }
  & $py -m pip install --user --upgrade --disable-pip-version-check --no-warn-script-location -q requests
  if ($LASTEXITCODE -ne 0) { Berhenti 'pip gagal memasang requests. Periksa koneksi internet PC, lalu jalankan lagi.' }

  # 3. Agent + pengaturan
  New-Item -ItemType Directory -Force -Path $Folder | Out-Null
  try {
    Invoke-WebRequest -UseBasicParsing "$Sumber/attendance-agent.py" -OutFile $Agent
  } catch {
    Berhenti "Gagal mengunduh agent dari $Sumber : $($_.Exception.Message)"
  }

  $ipLama = if ($lama -and $lama.device_ip) { [string]$lama.device_ip } else { '192.168.1.10' }
  $ip = (Read-Host "IP mesin absensi [$ipLama]").Trim()
  if (-not $ip) { $ip = $ipLama }

  $secretLama = if ($lama -and $lama.agent_secret) { [string]$lama.agent_secret } else { '' }
  $tanya = if ($secretLama) { 'Secret agent (Enter = pakai yang tersimpan)' } else { 'Secret agent (isi ATTENDANCE_AGENT_TOKEN di Cloudflare, tidak tampil saat diketik)' }
  $aman = Read-Host $tanya -AsSecureString
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($aman)
  try { $secret = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
  if (-not $secret) { $secret = $secretLama }
  $secret = ([string]$secret).Trim()
  if ($secret.Length -lt 16) { Berhenti 'Secret kosong atau kurang dari 16 karakter.' }

  $kunciLama = if ($lama -and $lama.comm_key) { [string]$lama.comm_key } else { '0' }
  $kunci = (Read-Host "Comm Key mesin (bawaan pabrik 0) [$kunciLama]").Trim()
  if (-not $kunci) { $kunci = $kunciLama }
  if ($kunci -notmatch '^\d+$') { Berhenti 'Comm Key harus angka.' }

  $isi = [ordered]@{
    device_ip    = $ip
    device_port  = 4370
    comm_key     = [int]$kunci
    agent_secret = $secret
    server_url   = 'https://api.lacosindonesia.com'
    device_sn    = 'ZKT-LOCAL-01'
    device_name  = 'ZKTeco Wi-Fi Kantor'
  } | ConvertTo-Json
  [IO.File]::WriteAllText($Config, $isi, (New-Object Text.UTF8Encoding $false))

  # 4. Tes sekali
  Hentikan-Agent
  if (-not (Test-NetConnection $ip -Port 4370 -InformationLevel Quiet -WarningAction SilentlyContinue)) {
    Berhenti "PC ini tidak bisa menjangkau $ip port 4370. Pastikan mesin menyala, satu jaringan dengan PC, dan IP-nya benar (lihat daftar perangkat di router)."
  }
  Tulis ''
  Tulis 'Tes: membaca mesin lalu mengirim ke ERP...' 'Cyan'
  [Console]::OutputEncoding = [Text.Encoding]::UTF8
  & $py $Agent --sekali
  if ($LASTEXITCODE -ne 0) {
    Berhenti 'Tes belum berhasil - agent BELUM dipasang otomatis. Baca pesan di atas: "tidak terjangkau" = cek IP/Comm Key, "401" = secret salah, "503" = secret belum diisi di Cloudflare.'
  }

  # 5. Jalan otomatis
  $pengguna = "$env:USERDOMAIN\$env:USERNAME"
  $aksi = New-ScheduledTaskAction -Execute $pyw -Argument ('"{0}"' -f $Agent) -WorkingDirectory $Folder
  $saatLogin = New-ScheduledTaskTrigger -AtLogOn -User $pengguna
  $tiap10 = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 10)
  $atur = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero)
  $pelaku = New-ScheduledTaskPrincipal -UserId $pengguna -LogonType Interactive -RunLevel Limited
  try {
    Register-ScheduledTask -TaskName $NamaTugas -Action $aksi -Trigger @($saatLogin, $tiap10) -Settings $atur -Principal $pelaku `
      -Description 'Menarik log mesin absensi tiap 30 menit (menit 20 & 50) dan mengirimnya ke Lacos ERP. Dipasang oleh pasang-agent-absensi.ps1.' -Force -ErrorAction Stop | Out-Null
    Start-ScheduledTask -TaskName $NamaTugas -ErrorAction Stop
  } catch {
    Berhenti "Gagal membuat jadwal otomatis: $($_.Exception.Message). Coba jalankan PowerShell sebagai Administrator."
  }

  Tulis ''
  Tulis 'Selesai. Agent absensi berjalan di belakang (tanpa jendela) dan menyala sendiri tiap Windows login.' 'Green'
  Tulis "Cek di ERP: Absensi > tab Device > ZKTeco Wi-Fi Kantor. Catatan agent: $Folder\agent.log"
  Tulis 'Agent mengirim data selama PC ini menyala; tap saat PC mati tersimpan di mesin dan ikut terkirim begitu PC menyala lagi.'
}

try { Pasang } catch { if ("$_" -ne 'LACOS_BERHENTI') { Write-Host "Kesalahan: $_" -ForegroundColor Red } }
