param(
  [string]$InitialDirectory = '',
  [switch]$SelfTest
)

$ErrorActionPreference = 'Stop'

# Modern Windows folder picker (IFileOpenDialog with FOS_PICKFOLDERS). It only
# returns a destination folder; the caller decides whether to create anything.
if (-not ('PackerDialog.ModernFolderPicker' -as [type])) {
  Add-Type -ReferencedAssemblies System.Windows.Forms,System.Drawing -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using System.Windows.Forms;

namespace PackerDialog {
  [ComImport, Guid("42f85136-db7e-439c-85f1-e4075d135fc8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  internal interface IFileDialog {
    [PreserveSig] int Show(IntPtr parent);
    void SetFileTypes(uint cFileTypes, IntPtr rgFilterSpec);
    void SetFileTypeIndex(uint iFileType);
    void GetFileTypeIndex(out uint piFileType);
    void Advise(IntPtr pfde, out uint pdwCookie);
    void Unadvise(uint dwCookie);
    void SetOptions(uint fos);
    void GetOptions(out uint pfos);
    void SetDefaultFolder(IShellItem psi);
    void SetFolder(IShellItem psi);
    void GetFolder(out IShellItem ppsi);
    void GetCurrentSelection(out IShellItem ppsi);
    void SetFileName([MarshalAs(UnmanagedType.LPWStr)] string pszName);
    void GetFileName([MarshalAs(UnmanagedType.LPWStr)] out string pszName);
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string pszTitle);
    void SetOkButtonLabel([MarshalAs(UnmanagedType.LPWStr)] string pszText);
    void SetFileNameLabel([MarshalAs(UnmanagedType.LPWStr)] string pszLabel);
    void GetResult(out IShellItem ppsi);
    void AddPlace(IShellItem psi, int fdap);
    void SetDefaultExtension([MarshalAs(UnmanagedType.LPWStr)] string pszDefaultExtension);
    void Close(int hr);
    void SetClientGuid(ref Guid guid);
    void ClearClientData();
    void SetFilter(IntPtr pFilter);
  }
  [ComImport, Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")] internal class FileOpenDialog { }
  [ComImport, Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  internal interface IShellItem {
    void BindToHandler(IntPtr pbc, ref Guid bhid, ref Guid riid, out IntPtr ppv);
    void GetParent(out IShellItem ppsi);
    void GetDisplayName(uint sigdnName, out IntPtr ppszName);
    void GetAttributes(uint sfgaoMask, out uint psfgaoAttribs);
    void Compare(IShellItem psi, uint hint, out int piOrder);
  }
  public static class ModernFolderPicker {
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern int SHCreateItemFromParsingName(string path, IntPtr pbc, ref Guid riid, out IShellItem item);
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr hWnd);
    private const uint FOS_PICKFOLDERS = 0x20, FOS_FORCEFILESYSTEM = 0x40, FOS_PATHMUSTEXIST = 0x800, FOS_NOCHANGEDIR = 0x8;
    private const uint SIGDN_FILESYSPATH = 0x80058000;
    public static string Pick(string initialDirectory, string title) {
      IFileDialog dialog = (IFileDialog)new FileOpenDialog();
      try {
        uint options;
        dialog.GetOptions(out options);
        dialog.SetOptions(options | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST | FOS_NOCHANGEDIR);
        dialog.SetTitle(string.IsNullOrWhiteSpace(title) ? "选择备份保存位置" : title);
        dialog.SetOkButtonLabel("选择此文件夹");
        if (!string.IsNullOrWhiteSpace(initialDirectory)) {
          Guid shellItemGuid = new Guid("43826d1e-e718-42ee-bc55-a1e261c37bfe");
          IShellItem folder;
          if (SHCreateItemFromParsingName(initialDirectory, IntPtr.Zero, ref shellItemGuid, out folder) == 0) {
            try { dialog.SetFolder(folder); } finally { Marshal.ReleaseComObject(folder); }
          }
        }
        using (Form owner = new Form()) {
          owner.FormBorderStyle = FormBorderStyle.None;
          owner.ShowInTaskbar = false;
          owner.TopMost = true;
          owner.StartPosition = FormStartPosition.CenterScreen;
          owner.Size = new System.Drawing.Size(1, 1);
          owner.BackColor = System.Drawing.Color.White;
          owner.TransparencyKey = System.Drawing.Color.White;
          owner.Show();
          SetForegroundWindow(owner.Handle);
          Application.DoEvents();
          int hr = dialog.Show(owner.Handle);
          if (hr != 0) return null;
        }
        IShellItem result;
        dialog.GetResult(out result);
        try {
          IntPtr buffer;
          result.GetDisplayName(SIGDN_FILESYSPATH, out buffer);
          try { return Marshal.PtrToStringUni(buffer); } finally { Marshal.FreeCoTaskMem(buffer); }
        } finally { Marshal.ReleaseComObject(result); }
      } finally {
        Marshal.ReleaseComObject(dialog);
      }
    }
  }
}
'@
}

if ($SelfTest) {
  [Console]::Out.Write('SELFTEST_OK')
  exit 0
}

try {
  $start = $InitialDirectory
  if ([string]::IsNullOrWhiteSpace($start) -or -not (Test-Path -LiteralPath $start -PathType Container)) {
    $start = [Environment]::GetFolderPath('MyDocuments')
  }
  if ([string]::IsNullOrWhiteSpace($start) -or -not (Test-Path -LiteralPath $start -PathType Container)) {
    $start = $env:USERPROFILE
  }
  $selected = [PackerDialog.ModernFolderPicker]::Pick($start, '选择备份保存位置')
  if (-not [string]::IsNullOrWhiteSpace($selected)) {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($selected)
    [Console]::Out.Write([Convert]::ToBase64String($bytes))
  }
  exit 0
} catch {
  [Console]::Error.Write($_.Exception.Message)
  exit 1
}
