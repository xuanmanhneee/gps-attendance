namespace GpsAttendance.WindowsBleBroadcaster;

internal static class AgentLog
{
    private static readonly object Sync = new();
    private static bool _background;

    public static void Initialize(bool background)
    {
        _background = background;
    }

    public static void Info(string message) => Write("INFO", message, isError: false);

    public static void Error(string message) => Write("ERROR", message, isError: true);

    private static void Write(string level, string message, bool isError)
    {
        var line = $"{DateTimeOffset.Now:O} [{level}] {message}{Environment.NewLine}";
        lock (Sync)
        {
            if (!_background)
            {
                if (isError) Console.Error.Write(line);
                else Console.Write(line);
            }

            Directory.CreateDirectory(AgentSettingsStore.DataDirectory);
            if (
                File.Exists(AgentSettingsStore.LogPath) &&
                new FileInfo(AgentSettingsStore.LogPath).Length >= 1_000_000
            )
            {
                File.Move(
                    AgentSettingsStore.LogPath,
                    AgentSettingsStore.LogPath + ".old",
                    overwrite: true);
            }
            File.AppendAllText(AgentSettingsStore.LogPath, line);
        }
    }
}
