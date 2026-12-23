using System.Globalization;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace GpsAttendance.WindowsBleBroadcaster;

internal sealed class AttendanceApiClient : IDisposable
{
    private static readonly JsonSerializerOptions JsonOptions =
        new(JsonSerializerDefaults.Web);
    private static readonly Regex BeaconFloorPattern = new(
        @"^(?:floor\s*|tầng\s*)?(-?\d+)$",
        RegexOptions.IgnoreCase | RegexOptions.CultureInvariant | RegexOptions.Compiled);

    private readonly HttpClient _httpClient;
    private string? _accessToken;
    private string? _refreshToken;
    private string? _username;
    private string? _password;
    private bool _refreshInProgress;

    public AttendanceApiClient(Uri baseUri)
    {
        _httpClient = new HttpClient
        {
            BaseAddress = new Uri(baseUri.AbsoluteUri.TrimEnd('/') + "/"),
            Timeout = TimeSpan.FromSeconds(30),
        };
        _httpClient.DefaultRequestHeaders.Add(
            "ngrok-skip-browser-warning",
            "true");
    }

    public async Task LoginAsync(
        string username,
        string password,
        CancellationToken cancellationToken)
    {
        var tokens = await PostAsync<TokenResponse>(
            "v0/admin/auth/login",
            new { username, password },
            cancellationToken);
        _accessToken = tokens.AccessToken;
        _refreshToken = tokens.RefreshToken;
        _username = username;
        _password = password;
    }

    public async Task<IReadOnlyList<AttendanceSession>> GetOpenBleSessionsAsync(
        CancellationToken cancellationToken)
    {
        // Admin nhận toàn bộ phiên đang mở; organizer chỉ nhận phiên mình tạo.
        var sessions = await GetAuthenticatedAsync<List<AttendanceSession>>(
            "v0/attendance-sessions",
            cancellationToken);
        return sessions
            .Where(session =>
                session.Status == "open" &&
                session.BleVerificationMode != "DISABLED" &&
                HasSupportedBeaconFloor(session.Location?.Room?.Floor))
            .ToArray();
    }

    public Task<BleBeaconToken> GetBeaconTokenAsync(
        int sessionId,
        CancellationToken cancellationToken)
    {
        return GetAuthenticatedAsync<BleBeaconToken>(
            $"v0/attendance-sessions/{sessionId}/ble-beacon-token",
            cancellationToken);
    }

    public void Dispose() => _httpClient.Dispose();

    private static bool HasSupportedBeaconFloor(string? floorText)
    {
        if (string.IsNullOrWhiteSpace(floorText)) return false;
        var match = BeaconFloorPattern.Match(floorText.Trim());
        return match.Success &&
            int.TryParse(
                match.Groups[1].Value,
                NumberStyles.Integer,
                CultureInfo.InvariantCulture,
                out var floor) &&
            floor is >= -5 and <= 120;
    }

    private async Task<T> GetAuthenticatedAsync<T>(
        string path,
        CancellationToken cancellationToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, path);
        request.Headers.Authorization =
            new AuthenticationHeaderValue("Bearer", _accessToken);
        using var response = await _httpClient.SendAsync(request, cancellationToken);
        if (response.StatusCode == HttpStatusCode.Unauthorized)
        {
            if (_refreshInProgress)
            {
                throw new InvalidOperationException(
                    "Không thể làm mới phiên xác thực đồng thời.");
            }

            _refreshInProgress = true;
            try
            {
                if (string.IsNullOrWhiteSpace(_refreshToken))
                {
                    await ReloginAsync(cancellationToken);
                }
                else
                {
                    try
                    {
                        await RefreshAsync(cancellationToken);
                    }
                    catch (AttendanceApiException error) when (
                        error.StatusCode == HttpStatusCode.Unauthorized)
                    {
                        await ReloginAsync(cancellationToken);
                    }
                }
            }
            finally
            {
                _refreshInProgress = false;
            }

            using var retry = new HttpRequestMessage(HttpMethod.Get, path);
            retry.Headers.Authorization =
                new AuthenticationHeaderValue("Bearer", _accessToken);
            using var retryResponse =
                await _httpClient.SendAsync(retry, cancellationToken);
            return await ReadDataAsync<T>(retryResponse, cancellationToken);
        }

        return await ReadDataAsync<T>(response, cancellationToken);
    }

    private async Task RefreshAsync(CancellationToken cancellationToken)
    {
        var tokens = await PostAsync<TokenResponse>(
            "v0/admin/auth/refresh",
            new { refreshToken = _refreshToken },
            cancellationToken);
        _accessToken = tokens.AccessToken;
        _refreshToken = tokens.RefreshToken;
    }

    private Task ReloginAsync(CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(_username) || _password is null)
        {
            throw new InvalidOperationException(
                "Không có thông tin đăng nhập để khôi phục phiên agent.");
        }

        return LoginAsync(_username, _password, cancellationToken);
    }

    private async Task<T> PostAsync<T>(
        string path,
        object body,
        CancellationToken cancellationToken)
    {
        using var response = await _httpClient.PostAsJsonAsync(
            path,
            body,
            JsonOptions,
            cancellationToken);
        return await ReadDataAsync<T>(response, cancellationToken);
    }

    private static async Task<T> ReadDataAsync<T>(
        HttpResponseMessage response,
        CancellationToken cancellationToken)
    {
        var responseBody = await response.Content.ReadAsStringAsync(cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            throw new AttendanceApiException(
                response.StatusCode,
                ReadErrorCode(responseBody),
                ReadErrorMessage(responseBody) ??
                $"Backend trả về HTTP {(int)response.StatusCode}.");
        }

        var envelope = JsonSerializer.Deserialize<ApiEnvelope<T>>(
            responseBody,
            JsonOptions);
        if (envelope is null || !envelope.Success || envelope.Data is null)
        {
            throw new InvalidOperationException(
                envelope?.Message ?? "Backend trả về phản hồi không hợp lệ.");
        }

        return envelope.Data;
    }

    private static string? ReadErrorMessage(string responseBody)
    {
        try
        {
            using var document = JsonDocument.Parse(responseBody);
            if (document.RootElement.TryGetProperty("message", out var message))
            {
                return message.ValueKind switch
                {
                    JsonValueKind.String => message.GetString(),
                    JsonValueKind.Array => string.Join(
                        Environment.NewLine,
                        message.EnumerateArray().Select(item => item.ToString())),
                    _ => message.ToString(),
                };
            }
        }
        catch (JsonException)
        {
            return null;
        }

        return null;
    }

    private static string? ReadErrorCode(string responseBody)
    {
        try
        {
            using var document = JsonDocument.Parse(responseBody);
            return document.RootElement.TryGetProperty("code", out var code) &&
                code.ValueKind == JsonValueKind.String
                ? code.GetString()
                : null;
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private sealed class ApiEnvelope<T>
    {
        public bool Success { get; init; }
        public T? Data { get; init; }
        public string? Message { get; init; }
    }

    private sealed class TokenResponse
    {
        public string AccessToken { get; init; } = string.Empty;
        public string RefreshToken { get; init; } = string.Empty;
    }
}

internal sealed class AttendanceApiException : Exception
{
    public AttendanceApiException(
        HttpStatusCode statusCode,
        string? code,
        string message) : base(message)
    {
        StatusCode = statusCode;
        Code = code;
    }

    public HttpStatusCode StatusCode { get; }
    public string? Code { get; }
}

internal sealed class AttendanceSession
{
    public int Id { get; init; }
    public string Title { get; init; } = string.Empty;
    public string Status { get; init; } = string.Empty;
    public string BleVerificationMode { get; init; } = string.Empty;
    public DateTimeOffset OpenAt { get; init; }
    public DateTimeOffset CloseAt { get; init; }
    public SessionLocation? Location { get; init; }
}

internal sealed class SessionLocation
{
    public RoomLocation? Room { get; init; }
}

internal sealed class RoomLocation
{
    public string Code { get; init; } = string.Empty;
    public string? Floor { get; init; }
}

internal sealed class BleBeaconToken
{
    public string ServiceUuid { get; init; } = string.Empty;
    public string SessionShortId { get; init; } = string.Empty;
    public int Floor { get; init; }
    public string RollingToken { get; init; } = string.Empty;
    public int ExpiresInSeconds { get; init; }
}
