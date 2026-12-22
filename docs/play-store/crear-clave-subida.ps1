# Kayak Seguro — crea la CLAVE DE SUBIDA (upload key) para Google Play en tu PC con Windows.
#
# Cómo usarlo:
#   1. Clic derecho en este archivo → "Ejecutar con PowerShell"
#      (o en PowerShell:  powershell -ExecutionPolicy Bypass -File .\crear-clave-subida.ps1)
#   2. Escribe dos veces una contraseña larga que sólo tú sepas. Anótala en un lugar seguro.
#   3. El script guarda la clave en Documentos\KayakSeguro-clave\upload-keystore.jks, copia su versión base64 al
#      portapapeles y abre la página de secretos de GitHub del repositorio.
#
# La contraseña nunca se guarda en ningún archivo ni sale de tu PC: sólo la pegas tú en los secretos de GitHub.
# Si pierdes la clave o la contraseña, Google permite cambiar la clave de subida desde Play Console
# (Prueba y lanzamiento → Configuración → Integridad de la app), porque la firma final la guarda Google.

$ErrorActionPreference = 'Stop'
Write-Host ''
Write-Host '=== Kayak Seguro: clave de subida para Google Play ===' -ForegroundColor Cyan

# 1) keytool viene con Java (JDK). Si no está, se puede instalar con winget.
$keytool = (Get-Command keytool -ErrorAction SilentlyContinue).Source
if (-not $keytool) {
  $jdk = Get-ChildItem 'C:\Program Files\Microsoft\jdk-*', 'C:\Program Files\Eclipse Adoptium\jdk-*', 'C:\Program Files\Java\jdk*' -ErrorAction SilentlyContinue |
    Sort-Object Name -Descending | Select-Object -First 1
  if ($jdk -and (Test-Path (Join-Path $jdk.FullName 'bin\keytool.exe'))) { $keytool = Join-Path $jdk.FullName 'bin\keytool.exe' }
}
if (-not $keytool) {
  Write-Host 'No encontré Java (keytool). Instálalo con este comando en PowerShell y vuelve a ejecutar el script:' -ForegroundColor Yellow
  Write-Host '    winget install --id Microsoft.OpenJDK.17 -e'
  Read-Host 'Presiona Enter para salir'
  exit 1
}

# 2) Carpeta de destino
$dir = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'KayakSeguro-clave'
New-Item -ItemType Directory -Force -Path $dir | Out-Null
$jks = Join-Path $dir 'upload-keystore.jks'
if (Test-Path $jks) {
  Write-Host "Ya existe $jks. No la sobrescribo: si quieres una nueva, mueve o borra esa primero." -ForegroundColor Yellow
  Read-Host 'Presiona Enter para salir'
  exit 1
}

# 3) Contraseña (mínimo 12 caracteres)
function Read-Plain([string]$prompt) {
  $s = Read-Host -AsSecureString $prompt
  $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
  try { [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }
}
do {
  $p1 = Read-Plain 'Contraseña nueva para la clave (mínimo 12 caracteres)'
  $p2 = Read-Plain 'Repítela'
  if ($p1.Length -lt 12) { Write-Host 'Muy corta: usa al menos 12 caracteres.' -ForegroundColor Yellow; continue }
  if ($p1 -ne $p2) { Write-Host 'No son iguales, intenta de nuevo.' -ForegroundColor Yellow; continue }
  break
} while ($true)

# 4) Crear la clave (RSA 2048, válida ~27 años). La contraseña va por variable de entorno, no en la línea de comandos.
$env:KS_PW = $p1
try {
  & $keytool -genkeypair -v -storetype PKCS12 -keystore $jks -alias upload -keyalg RSA -keysize 2048 -validity 10000 `
    -dname 'CN=Kayak Seguro, O=Kayak Seguro, C=CL' -storepass:env KS_PW -keypass:env KS_PW | Out-Null
  $fp = (& $keytool -list -v -keystore $jks -alias upload -storepass:env KS_PW) | Select-String 'SHA256:' | Select-Object -First 1
} finally {
  Remove-Item Env:KS_PW -ErrorAction SilentlyContinue
  $p1 = $null; $p2 = $null
}

# 5) Base64 al portapapeles para el secreto ANDROID_KEYSTORE_BASE64
$b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($jks))
Set-Clipboard -Value $b64

Write-Host ''
Write-Host "Listo. Clave guardada en: $jks" -ForegroundColor Green
if ($fp) { Write-Host "Huella $($fp.Line.Trim())" }
Write-Host ''
Write-Host 'Ahora en GitHub crea estos 4 secretos (New repository secret):' -ForegroundColor Cyan
Write-Host '  ANDROID_KEYSTORE_BASE64   → pega con Ctrl+V (ya está copiado)'
Write-Host '  ANDROID_KEYSTORE_PASSWORD → tu contraseña'
Write-Host '  ANDROID_KEY_PASSWORD      → la misma contraseña'
Write-Host '  ANDROID_KEY_ALIAS         → upload'
Write-Host ''
Write-Host 'Guarda una copia de upload-keystore.jks y la contraseña en un lugar seguro (pendrive o gestor de contraseñas).'
Start-Process 'https://github.com/djgad/kayak-seguro/settings/secrets/actions/new'
Read-Host 'Presiona Enter para terminar (después de crear los 4 secretos)'
Set-Clipboard -Value ' '
