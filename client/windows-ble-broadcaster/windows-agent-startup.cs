using System.Reflection;
using System.Text;
using Microsoft.Win32;

namespace GpsAttendance.WindowsBleBroadcaster;

internal static class WindowsAgentStartup
{
    private const string RunKeyPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string RunValueName = "GpsAttendanceBleAgent";
    private const string ScriptFileName = "start-agent.vbs";

    public static void Register()
    {
        var scriptPath = Path.Combine(
            AgentSettingsStore.DataDirectory,
            ScriptFileName);
        var commandLine = BuildAgentCommandLine();
        var escapedCommand = commandLine.Replace("\"", "\"\"");
        var script =
            "Set shell = CreateObject(\"WScript.Shell\")\r\n" +
            $"shell.Run \"{escapedCommand}\", 0, False\r\n";
        File.WriteAllText(scriptPath, script, Encoding.Unicode);

        var scriptHost = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.System),
            "wscript.exe");
        using var runKey = Registry.CurrentUser.CreateSubKey(RunKeyPath, writable: true)
            ?? throw new InvalidOperationException(
                "Không thể đăng ký agent chạy cùng Windows.");
        runKey.SetValue(
            RunValueName,
            $"\"{scriptHost}\" \"{scriptPath}\"",
            RegistryValueKind.String);
    }

    private static string BuildAgentCommandLine()
    {
        var processPath = Environment.ProcessPath ??
            throw new InvalidOperationException(
                "Không xác định được đường dẫn của broadcaster.");
        var commandLine = $"\"{processPath}\"";
        if (
            Path.GetFileNameWithoutExtension(processPath).Equals(
                "dotnet",
                StringComparison.OrdinalIgnoreCase)
        )
        {
            var assemblyPath = Assembly.GetEntryAssembly()?.Location;
            if (string.IsNullOrWhiteSpace(assemblyPath))
            {
                throw new InvalidOperationException(
                    "Không xác định được assembly để đăng ký chạy cùng Windows.");
            }
            commandLine += $" \"{assemblyPath}\"";
        }

        return commandLine + " --background";
    }
}
