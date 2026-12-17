using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text.Json;

namespace GpsAttendance.WindowsBleBroadcaster;

internal sealed record AgentSettings(
    string BackendUrl,
    string Username,
    string Password);

internal static class AgentSettingsStore
{
    private static readonly JsonSerializerOptions JsonOptions =
        new(JsonSerializerDefaults.Web);

    public static string DataDirectory => Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "GpsAttendanceBle");

    public static string LogPath => Path.Combine(DataDirectory, "agent.log");

    private static string SettingsPath => Path.Combine(DataDirectory, "agent.dat");

    public static AgentSettings? Load()
    {
        if (!File.Exists(SettingsPath)) return null;

        var protectedBytes = File.ReadAllBytes(SettingsPath);
        var plaintext = Unprotect(protectedBytes);
        try
        {
            return JsonSerializer.Deserialize<AgentSettings>(plaintext, JsonOptions) ??
                throw new InvalidDataException("Agent settings could not be read.");
        }
        finally
        {
            CryptographicOperations.ZeroMemory(plaintext);
        }
    }

    public static void Save(AgentSettings settings)
    {
        Directory.CreateDirectory(DataDirectory);
        var plaintext = JsonSerializer.SerializeToUtf8Bytes(settings, JsonOptions);
        try
        {
            var protectedBytes = Protect(plaintext);
            var temporaryPath = SettingsPath + ".tmp";
            File.WriteAllBytes(temporaryPath, protectedBytes);
            File.Move(temporaryPath, SettingsPath, overwrite: true);
            CryptographicOperations.ZeroMemory(protectedBytes);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(plaintext);
        }
    }

    private static byte[] Protect(byte[] plaintext)
    {
        var input = CreateBlob(plaintext);
        try
        {
            if (!CryptProtectData(
                    ref input,
                    "GPS Attendance BLE Agent",
                    IntPtr.Zero,
                    IntPtr.Zero,
                    IntPtr.Zero,
                    CryptProtectUiForbidden,
                    out var output))
            {
                throw new Win32Exception(Marshal.GetLastWin32Error());
            }

            try
            {
                var protectedBytes = new byte[output.Length];
                Marshal.Copy(output.Data, protectedBytes, 0, output.Length);
                return protectedBytes;
            }
            finally
            {
                LocalFree(output.Data);
            }
        }
        finally
        {
            ZeroAndFree(input);
        }
    }

    private static byte[] Unprotect(byte[] protectedBytes)
    {
        var input = CreateBlob(protectedBytes);
        try
        {
            if (!CryptUnprotectData(
                    ref input,
                    IntPtr.Zero,
                    IntPtr.Zero,
                    IntPtr.Zero,
                    IntPtr.Zero,
                    CryptProtectUiForbidden,
                    out var output))
            {
                throw new Win32Exception(Marshal.GetLastWin32Error());
            }

            try
            {
                var plaintext = new byte[output.Length];
                Marshal.Copy(output.Data, plaintext, 0, output.Length);
                return plaintext;
            }
            finally
            {
                ZeroAndLocalFree(output);
            }
        }
        finally
        {
            ZeroAndFree(input);
        }
    }

    private static DataBlob CreateBlob(byte[] bytes)
    {
        var pointer = Marshal.AllocHGlobal(bytes.Length);
        Marshal.Copy(bytes, 0, pointer, bytes.Length);
        return new DataBlob { Length = bytes.Length, Data = pointer };
    }

    private static void ZeroAndFree(DataBlob blob)
    {
        if (blob.Data == IntPtr.Zero) return;
        for (var index = 0; index < blob.Length; index++)
        {
            Marshal.WriteByte(blob.Data, index, 0);
        }
        Marshal.FreeHGlobal(blob.Data);
    }

    private static void ZeroAndLocalFree(DataBlob blob)
    {
        if (blob.Data == IntPtr.Zero) return;
        for (var index = 0; index < blob.Length; index++)
        {
            Marshal.WriteByte(blob.Data, index, 0);
        }
        LocalFree(blob.Data);
    }

    private const int CryptProtectUiForbidden = 0x1;

    [StructLayout(LayoutKind.Sequential)]
    private struct DataBlob
    {
        public int Length;
        public IntPtr Data;
    }

    [DllImport("crypt32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CryptProtectData(
        ref DataBlob input,
        string description,
        IntPtr optionalEntropy,
        IntPtr reserved,
        IntPtr prompt,
        int flags,
        out DataBlob output);

    [DllImport("crypt32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CryptUnprotectData(
        ref DataBlob input,
        IntPtr description,
        IntPtr optionalEntropy,
        IntPtr reserved,
        IntPtr prompt,
        int flags,
        out DataBlob output);

    [DllImport("kernel32.dll")]
    private static extern IntPtr LocalFree(IntPtr memory);
}
