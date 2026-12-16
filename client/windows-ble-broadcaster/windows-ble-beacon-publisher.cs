using Windows.Foundation;
using Windows.Devices.Bluetooth.Advertisement;
using Windows.Storage.Streams;

namespace GpsAttendance.WindowsBleBroadcaster;

internal sealed class WindowsBleBeaconPublisher : IAsyncDisposable
{
    private readonly BluetoothLEAdvertisementPublisher _publisher;
    private readonly TypedEventHandler<
        BluetoothLEAdvertisementPublisher,
        BluetoothLEAdvertisementPublisherStatusChangedEventArgs> _statusChanged;
    private readonly Task _failure;

    private WindowsBleBeaconPublisher(
        BluetoothLEAdvertisementPublisher publisher,
        TypedEventHandler<
            BluetoothLEAdvertisementPublisher,
            BluetoothLEAdvertisementPublisherStatusChangedEventArgs> statusChanged,
        Task failure)
    {
        _publisher = publisher;
        _statusChanged = statusChanged;
        _failure = failure;
    }

    public Task Failure => _failure;

    public static async Task<WindowsBleBeaconPublisher> StartAsync(
        string serviceUuid,
        string sessionShortId,
        int floor,
        string rollingToken,
        CancellationToken cancellationToken)
    {
        var serviceData = CreateServiceData(
            serviceUuid,
            sessionShortId,
            floor,
            rollingToken);
        using var writer = new DataWriter();
        writer.WriteBytes(serviceData);
        var advertisement = new BluetoothLEAdvertisement();
        advertisement.DataSections.Add(new BluetoothLEAdvertisementDataSection
        {
            DataType = 0x21,
            Data = writer.DetachBuffer(),
        });

        var publisher = new BluetoothLEAdvertisementPublisher(advertisement);
        var started = new TaskCompletionSource<BluetoothLEAdvertisementPublisherStatusChangedEventArgs>(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var failure = new TaskCompletionSource(
            TaskCreationOptions.RunContinuationsAsynchronously);
        var hasStarted = false;
        TypedEventHandler<
            BluetoothLEAdvertisementPublisher,
            BluetoothLEAdvertisementPublisherStatusChangedEventArgs> statusChanged =
            (_, args) =>
            {
                if (args.Status == BluetoothLEAdvertisementPublisherStatus.Started)
                {
                    hasStarted = true;
                }
                if (args.Status != BluetoothLEAdvertisementPublisherStatus.Created &&
                    args.Status != BluetoothLEAdvertisementPublisherStatus.Waiting)
                {
                    started.TrySetResult(args);
                }
                if (hasStarted &&
                    (args.Status == BluetoothLEAdvertisementPublisherStatus.Aborted ||
                     args.Status == BluetoothLEAdvertisementPublisherStatus.Stopped))
                {
                    failure.TrySetException(
                        new InvalidOperationException(
                            $"Windows đã dừng phát BLE (trạng thái: {args.Status}; lỗi: {args.Error})."));
                }
            };
        publisher.StatusChanged += statusChanged;

        try
        {
            publisher.Start();
            var completed = await Task.WhenAny(
                started.Task,
                Task.Delay(TimeSpan.FromSeconds(5), cancellationToken));
            cancellationToken.ThrowIfCancellationRequested();
            if (completed != started.Task)
            {
                throw new TimeoutException(
                    "Windows không xác nhận trạng thái bắt đầu quảng bá BLE trong 5 giây.");
            }

            var statusEvent = await started.Task;
            if (statusEvent.Status != BluetoothLEAdvertisementPublisherStatus.Started)
            {
                throw new InvalidOperationException(
                    $"Windows không bắt đầu phát BLE (trạng thái: {statusEvent.Status}; lỗi: {statusEvent.Error}).");
            }

            return new WindowsBleBeaconPublisher(
                publisher,
                statusChanged,
                failure.Task);
        }
        catch
        {
            publisher.StatusChanged -= statusChanged;
            publisher.Stop();
            throw;
        }
    }

    public ValueTask DisposeAsync()
    {
        _publisher.StatusChanged -= _statusChanged;
        _publisher.Stop();
        return ValueTask.CompletedTask;
    }

    internal static byte[] CreateServiceData(
        string serviceUuid,
        string sessionShortId,
        int floor,
        string rollingToken)
    {
        if (!Guid.TryParse(serviceUuid, out var uuid))
        {
            throw new InvalidOperationException("Backend trả về Service UUID không hợp lệ.");
        }
        if (!System.Text.RegularExpressions.Regex.IsMatch(
                sessionShortId,
                "^[0-9a-fA-F]{8}$"))
        {
            throw new InvalidOperationException("Backend trả về mã phiên BLE không hợp lệ.");
        }
        if (!System.Text.RegularExpressions.Regex.IsMatch(
                rollingToken,
                "^[0-9a-fA-F]{10}$"))
        {
            throw new InvalidOperationException("Backend trả về token BLE không hợp lệ.");
        }
        if (floor is < -128 or > 127)
        {
            throw new InvalidOperationException(
                "Tầng của phiên nằm ngoài phạm vi mã hóa BLE hiện tại (-128..127).");
        }

        var uuidBytes = Convert.FromHexString(uuid.ToString("N"));
        Array.Reverse(uuidBytes);

        var data = new byte[26];
        uuidBytes.CopyTo(data, 0);
        Convert.FromHexString(sessionShortId).CopyTo(data, 16);
        data[20] = unchecked((byte)(sbyte)floor);
        Convert.FromHexString(rollingToken).CopyTo(data, 21);
        return data;
    }
}
