using System.Net;
using System.Net.Http;
using System.Text;
using Windows.Devices.Bluetooth;

namespace GpsAttendance.WindowsBleBroadcaster;

internal static class Program
{
    private static readonly TimeSpan BeaconRefreshInterval = TimeSpan.FromSeconds(25);
    private static readonly TimeSpan SessionPollInterval = TimeSpan.FromSeconds(5);

    private static async Task<int> Main(string[] args)
    {
        var background = args.Contains("--background", StringComparer.OrdinalIgnoreCase);
        AgentLog.Initialize(background);
        using var instanceMutex = new Mutex(
            initiallyOwned: true,
            name: @"Local\GpsAttendanceBleAgent",
            createdNew: out var isFirstInstance);
        if (!isFirstInstance)
        {
            AgentLog.Info("BLE agent đã chạy; bỏ qua lần khởi chạy trùng.");
            return 0;
        }

        using var cancellation = new CancellationTokenSource();
        Console.CancelKeyPress += (_, eventArgs) =>
        {
            eventArgs.Cancel = true;
            cancellation.Cancel();
        };

        try
        {
            if (!background)
            {
                Console.WriteLine("GPS Attendance - Windows BLE Broadcaster");
                Console.WriteLine("Ctrl+C dừng phát và thoát.");
            }

            var settings = AgentSettingsStore.Load();
            var isFirstRun = settings is null;
            if (settings is null)
            {
                if (background)
                {
                    throw new InvalidOperationException(
                        "Agent chưa được thiết lập. Hãy chạy broadcaster một lần để đăng nhập.");
                }
                settings = PromptForSettings();
            }

            var baseUri = ValidateBackendUrl(settings.BackendUrl);
            using var api = new AttendanceApiClient(baseUri);
            await LoginWithRetryAsync(api, settings, background, cancellation.Token);

            if (isFirstRun)
            {
                AgentSettingsStore.Save(settings);
                AgentLog.Info("Đã lưu cấu hình được bảo vệ bằng Windows DPAPI.");
            }
            var adapter = await BluetoothAdapter.GetDefaultAsync();
            if (adapter is null)
            {
                throw new InvalidOperationException(
                    "Windows không tìm thấy bộ điều hợp Bluetooth.");
            }
            if (!adapter.IsLowEnergySupported)
            {
                throw new InvalidOperationException(
                    "Bộ điều hợp Bluetooth không hỗ trợ Bluetooth Low Energy.");
            }
            if (!adapter.IsPeripheralRoleSupported)
            {
                throw new InvalidOperationException(
                    "Bộ điều hợp hoặc driver Windows không hỗ trợ BLE Peripheral/Advertising.");
            }

            if (!background)
            {
                WindowsAgentStartup.Register();
                AgentLog.Info("Đã đăng ký tự chạy ẩn khi user đăng nhập Windows.");
            }

            AgentLog.Info("Đã đăng nhập; đang tự động theo dõi và phát BLE cho mọi phiên đủ điều kiện đang mở.");
            await WatchSessionsAsync(api, cancellation.Token);

            return 0;
        }
        catch (OperationCanceledException) when (cancellation.IsCancellationRequested)
        {
            AgentLog.Info("Đã dừng phát BLE.");
            return 0;
        }
        catch (Exception error)
        {
            AgentLog.Error($"Không thể phát BLE: {error.Message}");
            return 1;
        }
    }

    private static AgentSettings PromptForSettings()
    {
        Console.Write("Backend URL [http://127.0.0.1:3000]: ");
        var backendUrl = Console.ReadLine()?.Trim();
        if (string.IsNullOrEmpty(backendUrl))
        {
            backendUrl = "http://127.0.0.1:3000";
        }
        ValidateBackendUrl(backendUrl);

        Console.Write("Tài khoản organizer/giảng viên: ");
        var username = Console.ReadLine()?.Trim();
        if (string.IsNullOrWhiteSpace(username))
        {
            throw new InvalidOperationException("Tài khoản không được để trống.");
        }

        Console.Write("Mật khẩu: ");
        var password = ReadSecret();
        if (string.IsNullOrEmpty(password))
        {
            throw new InvalidOperationException("Mật khẩu không được để trống.");
        }

        return new AgentSettings(backendUrl, username, password);
    }

    private static Uri ValidateBackendUrl(string backendUrl)
    {
        if (!Uri.TryCreate(backendUrl, UriKind.Absolute, out var baseUri))
        {
            throw new InvalidOperationException("Backend URL không hợp lệ.");
        }

        var isLoopback =
            baseUri.Host.Equals("localhost", StringComparison.OrdinalIgnoreCase) ||
            (IPAddress.TryParse(baseUri.Host, out var ipAddress) &&
             IPAddress.IsLoopback(ipAddress));
        if (baseUri.Scheme != Uri.UriSchemeHttps &&
            !(baseUri.Scheme == Uri.UriSchemeHttp && isLoopback))
        {
            throw new InvalidOperationException(
                "Backend URL phải dùng HTTPS; HTTP chỉ được phép với localhost/127.0.0.1.");
        }

        return baseUri;
    }

    private static async Task LoginWithRetryAsync(
        AttendanceApiClient api,
        AgentSettings settings,
        bool background,
        CancellationToken cancellationToken)
    {
        var retryDelay = TimeSpan.FromSeconds(5);
        while (true)
        {
            try
            {
                await api.LoginAsync(
                    settings.Username,
                    settings.Password,
                    cancellationToken);
                return;
            }
            catch (Exception error) when (
                background && IsTransient(error, cancellationToken))
            {
                AgentLog.Error(
                    $"Backend chưa sẵn sàng; sẽ thử đăng nhập lại sau {retryDelay.TotalSeconds:0} giây: {error.Message}");
                await Task.Delay(retryDelay, cancellationToken);
                retryDelay = TimeSpan.FromSeconds(
                    Math.Min(retryDelay.TotalSeconds * 2, 60));
            }
        }
    }

    private static async Task WatchSessionsAsync(
        AttendanceApiClient api,
        CancellationToken cancellationToken)
    {
        AttendanceSession? selectedSession = null;
        WindowsBleBeaconPublisher? publisher = null;
        var nextSessionPollAt = DateTimeOffset.MinValue;
        var nextBeaconRefreshAt = DateTimeOffset.MinValue;
        var waitingMessageShown = false;

        try
        {
            while (!cancellationToken.IsCancellationRequested)
            {
                var now = DateTimeOffset.UtcNow;
                if (now >= nextSessionPollAt)
                {
                    IReadOnlyList<AttendanceSession>? sessions = null;
                    try
                    {
                        sessions = await api.GetOpenBleSessionsAsync(cancellationToken);
                    }
                    catch (Exception error) when (
                        IsTransient(error, cancellationToken))
                    {
                        AgentLog.Error(
                            $"Không kết nối được backend; tiếp tục thử lại: {error.Message}");
                    }

                    if (sessions is not null)
                    {
                        var nextSession = SelectSession(sessions, selectedSession?.Id);
                        if (nextSession is null)
                        {
                            if (selectedSession is not null)
                            {
                                if (publisher is not null)
                                {
                                    await publisher.DisposeAsync();
                                    publisher = null;
                                }
                                AgentLog.Info(
                                    $"Phiên '{selectedSession.Title}' đã đóng; đã dừng phát BLE.");
                                selectedSession = null;
                            }
                            else if (!waitingMessageShown)
                            {
                                AgentLog.Info(
                                    "Đang chờ phiên BLE mở...");
                                waitingMessageShown = true;
                            }
                        }
                        else
                        {
                            waitingMessageShown = false;
                            if (selectedSession?.Id != nextSession.Id)
                            {
                                if (publisher is not null)
                                {
                                    await publisher.DisposeAsync();
                                    publisher = null;
                                }
                                AgentLog.Info(
                                    $"Đã chọn phiên '{nextSession.Title}' để phát BLE.");
                                nextBeaconRefreshAt = DateTimeOffset.MinValue;
                            }
                            selectedSession = nextSession;
                        }
                    }

                    nextSessionPollAt = DateTimeOffset.UtcNow + SessionPollInterval;
                }

                now = DateTimeOffset.UtcNow;
                if (
                    selectedSession is not null &&
                    (publisher is null || now >= nextBeaconRefreshAt)
                )
                {
                    if (publisher is not null)
                    {
                        await publisher.DisposeAsync();
                        publisher = null;
                    }

                    BleBeaconToken? beaconToken = null;
                    try
                    {
                        beaconToken = await api.GetBeaconTokenAsync(
                            selectedSession.Id,
                            cancellationToken);
                    }
                    catch (AttendanceApiException error) when (
                        error.Code == "ATTENDANCE_SESSION_NOT_OPEN")
                    {
                        nextSessionPollAt = DateTimeOffset.MinValue;
                        continue;
                    }
                    catch (Exception error) when (
                        IsTransient(error, cancellationToken))
                    {
                        AgentLog.Error(
                            $"Chưa lấy được beacon token; sẽ thử lại: {error.Message}");
                        nextBeaconRefreshAt =
                            DateTimeOffset.UtcNow + SessionPollInterval;
                    }

                    if (beaconToken is not null)
                    {
                        publisher = await WindowsBleBeaconPublisher.StartAsync(
                            beaconToken.ServiceUuid,
                            beaconToken.SessionShortId,
                            beaconToken.Floor,
                            beaconToken.RollingToken,
                            cancellationToken);
                        AgentLog.Info(
                            $"BLE đang phát · tầng {beaconToken.Floor} · token đổi sau tối đa {beaconToken.ExpiresInSeconds}s.");
                        nextBeaconRefreshAt = DateTimeOffset.UtcNow + BeaconRefreshInterval;
                    }
                }

                var nextWakeAt = selectedSession is null
                    ? nextSessionPollAt
                    : Min(nextSessionPollAt, nextBeaconRefreshAt);
                var delay = Task.Delay(
                    nextWakeAt > DateTimeOffset.UtcNow
                        ? nextWakeAt - DateTimeOffset.UtcNow
                        : TimeSpan.Zero,
                    cancellationToken);
                if (publisher is not null)
                {
                    if (await Task.WhenAny(delay, publisher.Failure) == publisher.Failure)
                    {
                        await publisher.Failure;
                    }
                    await delay;
                }
                else
                {
                    await delay;
                }
            }
        }
        finally
        {
            if (publisher is not null)
            {
                await publisher.DisposeAsync();
            }
        }
    }

    private static AttendanceSession? SelectSession(
        IReadOnlyList<AttendanceSession> sessions,
        int? currentSessionId)
    {
        return sessions.FirstOrDefault(session => session.Id == currentSessionId) ??
            sessions
                .OrderBy(session => session.CloseAt)
                .ThenBy(session => session.OpenAt)
                .ThenBy(session => session.Id)
                .FirstOrDefault();
    }

    private static DateTimeOffset Min(DateTimeOffset left, DateTimeOffset right)
    {
        return left <= right ? left : right;
    }

    private static bool IsTransient(Exception error, CancellationToken cancellationToken)
    {
        if (cancellationToken.IsCancellationRequested) return false;
        if (error is HttpRequestException or TaskCanceledException) return true;
        return error is AttendanceApiException apiError &&
            (apiError.StatusCode == System.Net.HttpStatusCode.RequestTimeout ||
             apiError.StatusCode == System.Net.HttpStatusCode.TooManyRequests ||
             (int)apiError.StatusCode >= 500);
    }

    private static string ReadSecret()
    {
        var value = new StringBuilder();
        while (true)
        {
            var key = Console.ReadKey(intercept: true);
            if (key.Key == ConsoleKey.Enter)
            {
                Console.WriteLine();
                return value.ToString();
            }
            if (key.Key == ConsoleKey.Backspace)
            {
                if (value.Length > 0)
                {
                    value.Length--;
                    Console.Write("\b \b");
                }
                continue;
            }
            if (!char.IsControl(key.KeyChar))
            {
                value.Append(key.KeyChar);
                Console.Write('*');
            }
        }
    }
}
