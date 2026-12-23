const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

// Windows reports named forms in hundredths of an inch. Custom form bounds use tenths of a millimetre.
const query = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Drawing
$p = New-Object System.Drawing.Printing.PrinterSettings
if ($env:AXON_PRINT_DEVICE) { $p.PrinterName = $env:AXON_PRINT_DEVICE }
if (!$p.IsValid) { throw 'Printer unavailable' }
$sizes = @($p.PaperSizes | ForEach-Object { ,@(($_.Width * 0.254), ($_.Height * 0.254)) })
Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public static class AxonPaper { [DllImport("winspool.drv", EntryPoint="DeviceCapabilitiesW", CharSet=CharSet.Unicode)] public static extern int Query(string device,string port,short cap,System.IntPtr output,System.IntPtr mode); }'
$min = [AxonPaper]::Query($p.PrinterName,$null,4,[IntPtr]::Zero,[IntPtr]::Zero)
$max = [AxonPaper]::Query($p.PrinterName,$null,5,[IntPtr]::Zero,[IntPtr]::Zero)
@{name=$p.PrinterName;sizes=$sizes;min=$min;max=$max} | ConvertTo-Json -Depth 4 -Compress
`;

async function resolvePaper(options) {
  let info;
  try {
    const exe = path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
    const { stdout } = await promisify(execFile)(exe, ['-NoProfile', '-NonInteractive', '-Command', query], {
      env: { ...process.env, AXON_PRINT_DEVICE: options.deviceName === '@default' ? '' : options.deviceName },
      windowsHide: true,
      timeout: 12000,
      encoding: 'utf8',
    });
    info = JSON.parse(stdout.trim());
  } catch {
    throw new Error('تعذّر التحقق من قياسات الطابعة في Windows. تحقق من تعريفها.');
  }
  const { width, height } = options;
  const listed = info.sizes.some(([w, h]) => Math.abs(w - width) < 0.7 && Math.abs(h - height) < 0.7);
  const dimensions = (packed) => [(packed & 65535) / 10, (packed >>> 16) / 10];
  const [minW, minH] = dimensions(info.min),
    [maxW, maxH] = dimensions(info.max);
  const variable =
    info.min > 0 && info.max > 0 && width >= minW && width <= maxW && height >= minH && height <= maxH;
  if (!listed && !variable)
    throw new Error(
      'تعريف الطابعة لا يعلن دعم هذا القياس. اختر قياساً مدعوماً أو سجّل القياس المخصص في Windows.',
    );
  return info.name;
}
module.exports = { resolvePaper };
