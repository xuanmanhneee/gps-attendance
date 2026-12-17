using System.Net;
using System.Text;
using Windows.Devices.Bluetooth;

namespace GpsAttendance.WindowsBleBroadcaster;

internal static class Program
{
    private static readonly TimeSpan BeaconRefreshInterval = TimeSpan.FromSeconds(25);

    private static async Task<int> Main()
    {
        using var cancellation = new CancellationTokenSource();
        Console.CancelKeyPress += (_, eventArgs) =>
        {
            eventArgs.Cancel = true;
            cancellation.Cancel();
        };

        try
        {
            Console.WriteLine("GPS Attendance - Windows BLE Broadcaster");
            Console.WriteLine("Ctrl+C dừng phát và thoát.");
            Console.Write("Backend URL (ví dụ https://attendance.example.edu): ");
            var backendUrl = Console.ReadLine()?.Trim();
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

            Console.Write("Tài khoản giảng viên: ");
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

            using var api = new AttendanceApiClient(baseUri);
            await api.LoginAsync(username, password, cancellation.Token);

            var sessions = await api.GetOpenBleSessionsAsync(cancellation.Token);
            if (sessions.Count == 0)
            {
                throw new InvalidOperationException(
                    "Không có phiên BLE đang mở do tài khoản này tạo.");
            }

            var selectedSession = SelectSession(sessions);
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

            Console.WriteLine($"Đang phát: {selectedSession.Title}");
            Console.WriteLine(
                $"Phòng: {selectedSession.Location?.Room?.Code ?? "?"} · Tầng {selectedSession.Location?.Room?.Floor ?? "?"}");

            while (!cancellation.IsCancellationRequested)
            {
                var beaconToken = await api.GetBeaconTokenAsync(
                    selectedSession.Id,
                    cancellation.Token);
                await using (var publisher = await WindowsBleBeaconPublisher.StartAsync(
                    beaconToken.ServiceUuid,
                    beaconToken.SessionShortId,
                    beaconToken.Floor,
                    beaconToken.RollingToken,
                    cancellation.Token))
                {
                    Console.WriteLine(
                        $"BLE đang phát · tầng {beaconToken.Floor} · token đổi sau tối đa {beaconToken.ExpiresInSeconds}s.");
                    var refreshDelay = Task.Delay(
                        BeaconRefreshInterval,
                        cancellation.Token);
                    if (await Task.WhenAny(refreshDelay, publisher.Failure) ==
                        publisher.Failure)
                    {
                        await publisher.Failure;
                    }
                    await refreshDelay;
                }
            }

            return 0;
        }
        catch (OperationCanceledException) when (cancellation.IsCancellationRequested)
        {
            Console.WriteLine("\nĐã dừng phát BLE.");
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine($"\nKhông thể phát BLE: {error.Message}");
            return 1;
        }
    }

    private static AttendanceSession SelectSession(IReadOnlyList<AttendanceSession> sessions)
    {
        Console.WriteLine("\nCác phiên BLE đang mở:");
        for (var index = 0; index < sessions.Count; index++)
        {
            var session = sessions[index];
            var room = session.Location?.Room;
            Console.WriteLine(
                $"{index + 1}. {session.Title} — {room?.Code ?? "Chưa có phòng"}, tầng {room?.Floor ?? "?"}");
        }

        while (true)
        {
            Console.Write("Chọn phiên: ");
            var input = Console.ReadLine();
            if (int.TryParse(input, out var selection) &&
                selection >= 1 &&
                selection <= sessions.Count)
            {
                return sessions[selection - 1];
            }

            Console.WriteLine("Số thứ tự không hợp lệ.");
        }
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
