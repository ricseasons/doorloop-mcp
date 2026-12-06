# Reads and writes the DoorLoop API key and web login in Windows Credential Manager, the Windows keychain.
# Usage: wincred.ps1 read | exists | write | delete [account]   (account defaults to api-key)
#   write takes the key on stdin, so it never appears on a command line.
param(
    [Parameter(Mandatory = $true)][ValidateSet('read', 'exists', 'write', 'delete')][string]$Action,
    [ValidateSet('api-key', 'web-session')][string]$Account = 'api-key'
)
$ErrorActionPreference = 'Stop'
# The API key keeps its original target name so existing installs still find it.
$Target = if ($Account -eq 'api-key') { 'doorloop-mcp' } else { "doorloop-mcp/$Account" }
$User = $Account
$Label = if ($Account -eq 'api-key') { 'DoorLoop API key' } else { 'DoorLoop web login' }
# Windows caps one saved credential at 2560 bytes (1280 characters as stored here). The web login is
# usually longer, so a long value is split across "<target>/part1", "/part2", ... and the main entry holds
# only "#parts:<count>". Base64 and API keys never start with "#", so a plain saved value can't be mistaken.
$ChunkSize = 1000

Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;

public static class DoorLoopCred {
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct CREDENTIAL {
        public int Flags;
        public int Type;
        public string TargetName;
        public string Comment;
        public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
        public int CredentialBlobSize;
        public IntPtr CredentialBlob;
        public int Persist;
        public int AttributeCount;
        public IntPtr Attributes;
        public string TargetAlias;
        public string UserName;
    }

    const int CRED_TYPE_GENERIC = 1;
    const int CRED_PERSIST_LOCAL_MACHINE = 2;

    [DllImport("advapi32.dll", EntryPoint = "CredReadW", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CredRead(string target, int type, int flags, out IntPtr credential);

    [DllImport("advapi32.dll", EntryPoint = "CredWriteW", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CredWrite(ref CREDENTIAL credential, int flags);

    [DllImport("advapi32.dll", EntryPoint = "CredDeleteW", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern bool CredDelete(string target, int type, int flags);

    [DllImport("advapi32.dll")]
    static extern void CredFree(IntPtr buffer);

    public static string Read(string target) {
        IntPtr p;
        if (!CredRead(target, CRED_TYPE_GENERIC, 0, out p)) return null;
        try {
            CREDENTIAL c = (CREDENTIAL)Marshal.PtrToStructure(p, typeof(CREDENTIAL));
            return Marshal.PtrToStringUni(c.CredentialBlob, c.CredentialBlobSize / 2);
        } finally {
            CredFree(p);
        }
    }

    public static void Write(string target, string user, string comment, string secret) {
        byte[] bytes = Encoding.Unicode.GetBytes(secret);
        CREDENTIAL c = new CREDENTIAL();
        c.Type = CRED_TYPE_GENERIC;
        c.TargetName = target;
        c.UserName = user;
        c.Comment = comment;
        c.Persist = CRED_PERSIST_LOCAL_MACHINE;
        c.CredentialBlobSize = bytes.Length;
        c.CredentialBlob = Marshal.AllocHGlobal(bytes.Length);
        try {
            Marshal.Copy(bytes, 0, c.CredentialBlob, bytes.Length);
            if (!CredWrite(ref c, 0)) throw new Win32Exception(Marshal.GetLastWin32Error());
        } finally {
            Marshal.FreeHGlobal(c.CredentialBlob);
        }
    }

    public static bool Delete(string target) {
        return CredDelete(target, CRED_TYPE_GENERIC, 0);
    }
}
'@

function Read-Saved {
    $value = [DoorLoopCred]::Read($Target)
    if ($null -eq $value -or $value -notmatch '^#parts:(\d+)$') { return $value }
    $sb = New-Object System.Text.StringBuilder
    for ($i = 1; $i -le [int]$Matches[1]; $i++) {
        $part = [DoorLoopCred]::Read("$Target/part$i")
        if ($null -eq $part) { return $null }
        [void]$sb.Append($part)
    }
    return $sb.ToString()
}

function Remove-Parts {
    $i = 1
    while ([DoorLoopCred]::Delete("$Target/part$i")) { $i++ }
}

switch ($Action) {
    'read' {
        $key = Read-Saved
        if ($null -eq $key) { exit 1 }
        [Console]::Out.Write($key)
    }
    'exists' {
        if ($null -eq (Read-Saved)) { exit 1 }
    }
    'write' {
        $key = [Console]::In.ReadToEnd().Trim()
        if (-not $key) { [Console]::Error.WriteLine('No key given.'); exit 1 }
        Remove-Parts
        if ($key.Length -le $ChunkSize) {
            [DoorLoopCred]::Write($Target, $User, $Label, $key)
        } else {
            $count = [int][Math]::Ceiling($key.Length / $ChunkSize)
            for ($i = 0; $i -lt $count; $i++) {
                $part = $key.Substring($i * $ChunkSize, [Math]::Min($ChunkSize, $key.Length - $i * $ChunkSize))
                [DoorLoopCred]::Write("$Target/part$($i + 1)", $User, "$Label (part $($i + 1) of $count)", $part)
            }
            [DoorLoopCred]::Write($Target, $User, $Label, "#parts:$count")
        }
    }
    'delete' {
        $removed = [DoorLoopCred]::Delete($Target)
        Remove-Parts
        if (-not $removed) { exit 1 }
    }
}
