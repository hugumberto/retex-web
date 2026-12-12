// Scripts que configuram a impressora de etiquetas (ITPP130) no computador de
// quem imprime, com o tamanho de etiqueta guardado nos parâmetros.
//
// Porquê: o portal imprime com window.print() e declara `@page { size }`, mas
// o Chrome só deixa escolher tamanhos que o driver anuncia. Sem um tamanho com
// as medidas da etiqueta, o Chrome escolhe outro papel da lista e a impressora
// avança o rolo por esse comprimento — várias etiquetas gastas por cada uma
// impressa.
//
// Os scripts são texto com marcadores (__W__, __H__, …) substituídos aqui,
// para não misturar a interpolação do JS com a do bash e do PowerShell.

export const PRINTER_SETUP_FILES = {
  mac: 'configurar-impressora-retex.sh',
  windows: 'configurar-impressora-retex.ps1',
} as const;

export type PrinterSetupOs = keyof typeof PRINTER_SETUP_FILES;

const mmToPoints = (mm: number) => Math.round((mm / 25.4) * 72);

/** Nome com que o tamanho aparece no diálogo de impressão. */
export const printerPaperName = (widthMm: number, heightMm: number) =>
  `${widthMm}x${heightMm}mm Retex`;

const MAC_TEMPLATE = String.raw`#!/bin/bash
#
# Configura a impressora de etiquetas ITPP130 para as etiquetas do portal Retex
# (__W__ x __H__ mm). Gerado pelo portal em Parâmetros > Etiquetas de impressão.
#
# Uso, no Terminal:   bash ~/Downloads/configurar-impressora-retex.sh
#
# O que faz:
#   1. confirma que o driver do fabricante está instalado;
#   2. encontra a impressora ligada por USB;
#   3. acrescenta ao driver o tamanho "__NAME__" (o Chrome não mostra tamanhos
#      personalizados, só os que o driver anuncia);
#   4. cria (ou atualiza) a fila ITPP130 com esse tamanho, sem deslocamentos,
#      e põe-na como impressora predefinida.
# Pode ser corrido as vezes que for preciso.

set -u

QUEUE="ITPP130"
SIZE_ID="__SIZE_ID__"
SIZE_NAME="__NAME__"
WIDTH_PT=__WPT__
HEIGHT_PT=__HPT__
VENDOR_PPD="/Library/Printers/PPDs/Contents/Resources/ITPP130 Label printer.ppd.gz"

ok()   { printf '\033[0;32m✓\033[0m %s\n' "$*"; }
info() { printf '\033[0;34m▸\033[0m %s\n' "$*"; }
fail() {
  printf '\033[0;31m✗\033[0m %s\n' "$*" >&2
  printf '\nPrime Enter para fechar.'
  read -r _
  exit 1
}

echo "Configuração da impressora de etiquetas Retex (__W__ x __H__ mm)"
echo

[ -f "$VENDOR_PPD" ] || fail "O driver da ITPP130 não está instalado neste Mac. Instala primeiro o driver do fabricante e volta a correr este script."
ok "Driver do fabricante encontrado"

URI="$(lpinfo -v 2>/dev/null | awk '/usb:\/\/.*ITPP130/ { print $2; exit }')"
[ -n "$URI" ] || fail "Não encontrei a ITPP130 por USB. Confirma que está ligada ao Mac e à corrente, e tenta de novo."
ok "Impressora encontrada ($URI)"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
PPD="$WORK/ITPP130-retex.ppd"

# Tira um tamanho com o mesmo identificador (de uma execução anterior) e volta
# a pô-lo, logo a seguir à linha Default* de cada grupo, que passa a apontá-lo.
gzcat "$VENDOR_PPD" | awk -v id="$SIZE_ID" -v name="$SIZE_NAME" -v w="$WIDTH_PT" -v h="$HEIGHT_PT" '
  /^\*(PageSize|PageRegion|ImageableArea|PaperDimension) / {
    split($2, parts, "/")
    if (parts[1] == id) next
  }
  /^\*DefaultPageSize: / {
    print "*DefaultPageSize: " id
    print "*PageSize " id "/" name ": \"<</PageSize[" w " " h "]/ImagingBBox null>>setpagedevice\""
    next
  }
  /^\*DefaultPageRegion: / {
    print "*DefaultPageRegion: " id
    print "*PageRegion " id "/" name ": \"<</PageSize[" w " " h "]/ImagingBBox null>>setpagedevice\""
    next
  }
  /^\*DefaultImageableArea: / {
    print "*DefaultImageableArea: " id
    print "*ImageableArea " id "/" name ": \"0 0 " w " " h "\""
    next
  }
  /^\*DefaultPaperDimension: / {
    print "*DefaultPaperDimension: " id
    print "*PaperDimension " id "/" name ": \"" w " " h "\""
    next
  }
  { print }
' > "$PPD"

grep -q "^\*PageSize $SIZE_ID/" "$PPD" || fail "Não consegui acrescentar o tamanho ao driver (formato do driver inesperado)."
ok "Tamanho \"$SIZE_NAME\" acrescentado ao driver"

# Utilizadores administradores podem gerir impressoras sem sudo; os outros têm
# de dar a password de um administrador.
admin() {
  lpadmin "$@" 2>"$WORK/err" && return 0
  info "É preciso a password de administrador deste Mac."
  sudo lpadmin "$@"
}

admin -p "$QUEUE" -D "ITPP130B (etiquetas Retex)" -E -v "$URI" -P "$PPD" \
  -o PageSize="$SIZE_ID" -o AdjustHoriaontal=0 -o AdjustVertical=0 \
  || fail "Não consegui criar a impressora."
lpoptions -p "$QUEUE" -o PageSize="$SIZE_ID" -o AdjustHoriaontal=0 -o AdjustVertical=0 >/dev/null
lpoptions -d "$QUEUE" >/dev/null

lpoptions -p "$QUEUE" -l | grep -q "\*$SIZE_ID" || fail "A impressora foi criada mas o tamanho predefinido não ficou certo."
ok "Impressora \"$QUEUE\" pronta e definida como predefinida"

echo
echo "No portal, ao imprimir as etiquetas no Chrome:"
echo "  • Destino: ITPP130B (etiquetas Retex)"
echo "  • Esquema: Vertical"
echo "  • Mais definições > Tamanho do papel: $SIZE_NAME"
echo "  • Margens: Nenhuma; Escala: Predefinição"
echo
printf 'Prime Enter para fechar.'
read -r _
`;

const WINDOWS_TEMPLATE = String.raw`# Configura a impressora de etiquetas para as etiquetas do portal Retex
# (__W__ x __H__ mm). Gerado pelo portal em Parâmetros > Etiquetas de impressão.
#
# Uso: botão direito no ficheiro > Executar com o PowerShell, e aceitar o pedido
# de administrador.
#
# O que faz:
#   1. cria (ou atualiza) o formulário de papel "__NAME__" no Windows, para os
#      drivers que aceitam formulários;
#   2. escolhe, entre os papéis que o driver anuncia, o que serve para a
#      etiqueta (o mesmo tamanho ou, senão, a mesma altura e o mais estreito
#      que seja pelo menos tão largo) e põe-no como papel predefinido.
# Pode ser corrido as vezes que for preciso.

$ErrorActionPreference = 'Stop'
$FormName = '__NAME__'
$WidthMm = __W__
$HeightMm = __H__

function Finish([int]$code) {
  Write-Host ''
  Read-Host 'Prime Enter para fechar' | Out-Null
  exit $code
}
function Ok([string]$message) { Write-Host ('[OK] ' + $message) -ForegroundColor Green }
function Warn([string]$message) { Write-Host ('[!] ' + $message) -ForegroundColor Yellow }
function Fail([string]$message) {
  Write-Host ('[ERRO] ' + $message) -ForegroundColor Red
  Finish 1
}

# Criar formulários de papel exige administrador: volta a abrir-se elevado.
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Start-Process powershell.exe -Verb RunAs -ArgumentList @(
    '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', ('"' + $PSCommandPath + '"')
  )
  exit 0
}

Write-Host ('Configuração da impressora de etiquetas Retex (' + $WidthMm + ' x ' + $HeightMm + ' mm)')
Write-Host ''

# 1. Impressora --------------------------------------------------------------

$candidates = @(Get-Printer | Where-Object { $_.Name -match 'ITPP' -or $_.DriverName -match 'ITPP' })
if ($candidates.Count -eq 0) {
  $candidates = @(Get-Printer | Where-Object { $_.Type -eq 'Local' })
}
if ($candidates.Count -eq 0) {
  Fail 'Não há impressoras instaladas. Instala primeiro o driver do fabricante da impressora de etiquetas.'
}
if ($candidates.Count -eq 1) {
  $printer = $candidates[0]
} else {
  Write-Host 'Qual é a impressora de etiquetas?'
  for ($i = 0; $i -lt $candidates.Count; $i++) {
    Write-Host ('  [' + ($i + 1) + '] ' + $candidates[$i].Name)
  }
  $choice = 0
  [void][int]::TryParse((Read-Host 'Número'), [ref]$choice)
  if ($choice -lt 1 -or $choice -gt $candidates.Count) { Fail 'Escolha inválida.' }
  $printer = $candidates[$choice - 1]
}
Ok ('Impressora: ' + $printer.Name)

# 2. Formulário de papel -----------------------------------------------------
# Os formulários são do Windows, não do driver: os drivers que os aceitam
# passam a mostrar este tamanho na lista de papéis.

Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;

public static class RetexPaperForms {
  [StructLayout(LayoutKind.Sequential)]
  struct SIZEL { public int cx; public int cy; }

  [StructLayout(LayoutKind.Sequential)]
  struct RECTL { public int left; public int top; public int right; public int bottom; }

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct FORM_INFO_1 {
    public uint Flags;
    public string pName;
    public SIZEL Size;
    public RECTL ImageableArea;
  }

  [StructLayout(LayoutKind.Sequential)]
  struct PRINTER_DEFAULTS { public IntPtr pDatatype; public IntPtr pDevMode; public int DesiredAccess; }

  const int SERVER_ACCESS_ADMINISTER = 0x1;
  const int SERVER_ACCESS_ENUMERATE = 0x2;

  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool OpenPrinter(string name, out IntPtr handle, ref PRINTER_DEFAULTS defaults);

  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool ClosePrinter(IntPtr handle);

  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool AddForm(IntPtr handle, uint level, ref FORM_INFO_1 form);

  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool SetForm(IntPtr handle, string name, uint level, ref FORM_INFO_1 form);

  // Medidas em milésimos de milímetro, como pede a API do spooler.
  public static void Upsert(string name, int widthMicrons, int heightMicrons) {
    var defaults = new PRINTER_DEFAULTS { DesiredAccess = SERVER_ACCESS_ADMINISTER | SERVER_ACCESS_ENUMERATE };
    IntPtr server;
    if (!OpenPrinter(null, out server, ref defaults)) throw new Win32Exception(Marshal.GetLastWin32Error());
    try {
      var form = new FORM_INFO_1 {
        Flags = 0,
        pName = name,
        Size = new SIZEL { cx = widthMicrons, cy = heightMicrons },
        ImageableArea = new RECTL { left = 0, top = 0, right = widthMicrons, bottom = heightMicrons }
      };
      if (AddForm(server, 1, ref form)) return;
      if (!SetForm(server, name, 1, ref form)) throw new Win32Exception(Marshal.GetLastWin32Error());
    } finally {
      ClosePrinter(server);
    }
  }
}
'@

try {
  [RetexPaperForms]::Upsert($FormName, $WidthMm * 1000, $HeightMm * 1000)
  Ok ('Tamanho de papel "' + $FormName + '" criado no Windows')
} catch {
  Fail ('Não consegui criar o tamanho de papel: ' + $_.Exception.Message)
}

# 3. Papel predefinido da impressora -----------------------------------------
# Usa um papel que o driver anuncia (ver a escolha mais abaixo) e a
# orientação vertical; sem papel que sirva, pede um tamanho à medida.

$defaultSet = $false
$script:PaperLabel = $null
try {
  Add-Type -AssemblyName System.Printing
  $server = New-Object System.Printing.LocalPrintServer
  $queue = New-Object System.Printing.PrintQueue($server, $printer.Name, [System.Printing.PrintSystemDesiredAccess]::AdministratePrinter)

  $toDip = 96 / 25.4
  $wantW = $WidthMm * $toDip
  $wantH = $HeightMm * $toDip
  $tolerance = 1.5 * $toDip  # 1,5 mm

  $sizes = @($queue.GetPrintCapabilities().PageMediaSizeCapability | Where-Object { $_.Width -and $_.Height })

  # O mesmo tamanho; senão a mesma altura (o passo do rolo, que é o que evita
  # gastar etiquetas) e o mais estreito que ainda leve a etiqueta inteira. O
  # portal desenha a etiqueta no canto da página, por isso sobrar largura não faz
  # mal; sobrar altura faz.
  $media = $sizes |
    Where-Object { [math]::Abs($_.Width - $wantW) -le $tolerance -and [math]::Abs($_.Height - $wantH) -le $tolerance } |
    Select-Object -First 1
  if (-not $media) {
    $media = $sizes |
      Where-Object { [math]::Abs($_.Height - $wantH) -le $tolerance -and $_.Width -ge ($wantW - $tolerance) } |
      Sort-Object Width |
      Select-Object -First 1
  }
  if ($media) {
    # O nome que o Edge mostra é o do driver; os papéis próprios do driver não
    # têm nome no PrintTicket (Unknown), por isso procura-se pelas medidas.
    $mediaWmm = $media.Width / $toDip
    $mediaHmm = $media.Height / $toDip
    $script:PaperLabel = ('{0:N1} x {1:N1} mm' -f $mediaWmm, $mediaHmm)
    try {
      Add-Type -AssemblyName System.Drawing
      $settings = New-Object System.Drawing.Printing.PrinterSettings
      $settings.PrinterName = $printer.Name
      # PaperSize em centésimos de polegada.
      $named = $settings.PaperSizes |
        Where-Object { [math]::Abs($_.Width * 0.254 - $mediaWmm) -le 1.5 -and [math]::Abs($_.Height * 0.254 - $mediaHmm) -le 1.5 } |
        Select-Object -First 1
      if ($named) { $script:PaperLabel = $named.PaperName + ' (' + $script:PaperLabel + ')' }
    } catch { }
    Ok ('Papel do driver: ' + $script:PaperLabel)
  } else {
    $media = New-Object System.Printing.PageMediaSize($wantW, $wantH)
    Warn ('O driver não anuncia nenhum papel com ' + $HeightMm + ' mm de altura; foi pedido um tamanho à medida.')
    Warn ('Se gastar mais de uma etiqueta por impressão, cria nas Preferências de impressão um papel de ' + $WidthMm + ' x ' + $HeightMm + ' mm.')
  }

  foreach ($property in 'DefaultPrintTicket', 'UserPrintTicket') {
    $ticket = $queue.$property
    if ($ticket) {
      $ticket.PageMediaSize = $media
      # Os papéis de etiqueta destes drivers já vêm deitados (mais largos que
      # altos): em paisagem a página rodava e gastava duas etiquetas.
      $ticket.PageOrientation = [System.Printing.PageOrientation]::Portrait
      $queue.$property = $ticket
    }
  }
  $queue.Commit()
  $defaultSet = $true
  Ok 'Papel predefinido da impressora atualizado'
} catch {
  Warn ('Não consegui mudar o papel predefinido automaticamente: ' + $_.Exception.Message)
}

Write-Host ''
if (-not $defaultSet) {
  Write-Host 'Faz este passo à mão:'
  Write-Host '  Definições > Bluetooth e dispositivos > Impressoras e scanners > a impressora de etiquetas'
  Write-Host ('  > Preferências de impressão > tamanho do papel/etiqueta: ' + $WidthMm + ' x ' + $HeightMm + ' mm, margens a 0.')
  Write-Host ''
}
$paperHint = $script:PaperLabel
if (-not $paperHint) { $paperHint = $FormName + ' (ou um de ' + $WidthMm + ' x ' + $HeightMm + ' mm do driver)' }
Write-Host 'No portal, ao imprimir as etiquetas no Edge ou no Chrome:'
Write-Host ('  - Impressora: ' + $printer.Name)
Write-Host '  - Esquema: Vertical'
Write-Host ('  - Mais definições > Tamanho do papel: ' + $paperHint)
Write-Host '  - Margens: Nenhuma'
Write-Host '  - Escala: Tamanho real (nunca "Ajustar à área imprimível")'
Write-Host ''
Write-Host ('Se o papel indicado não existir na lista, cria um de ' + $WidthMm + ' x ' + $HeightMm + ' mm nas Preferências')
Write-Host 'de impressão da impressora: há drivers de etiquetas que só mostram os tamanhos que eles próprios definem.'
Finish 0
`;

const fill = (template: string, widthMm: number, heightMm: number) => {
  const wpt = mmToPoints(widthMm);
  const hpt = mmToPoints(heightMm);
  return template
    .replaceAll('__SIZE_ID__', `w${wpt}h${hpt}`)
    .replaceAll('__NAME__', printerPaperName(widthMm, heightMm))
    .replaceAll('__WPT__', String(wpt))
    .replaceAll('__HPT__', String(hpt))
    .replaceAll('__W__', String(widthMm))
    .replaceAll('__H__', String(heightMm));
};

export function buildPrinterSetupScript(
  os: PrinterSetupOs,
  widthMm: number,
  heightMm: number
): string {
  if (os === 'mac') return fill(MAC_TEMPLATE, widthMm, heightMm);
  // O PowerShell 5 lê um .ps1 sem BOM como ANSI e estraga os acentos; e o
  // Bloco de Notas antigo só quebra linhas com CRLF.
  return '﻿' + fill(WINDOWS_TEMPLATE, widthMm, heightMm).replace(/\n/g, '\r\n');
}

export function downloadPrinterSetupScript(
  os: PrinterSetupOs,
  widthMm: number,
  heightMm: number
) {
  const blob = new Blob([buildPrinterSetupScript(os, widthMm, heightMm)], {
    type: 'text/plain;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = PRINTER_SETUP_FILES[os];
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
