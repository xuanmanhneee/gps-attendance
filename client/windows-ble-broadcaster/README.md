# GPS Attendance Windows BLE Broadcaster

This foreground Windows console app advertises the same rotating BLE payload as the native Android client. The Admin web page cannot transmit BLE advertisements.

## Requirements

- Windows 10 version 2004 (build 19041) or later.
- A Bluetooth adapter and driver that support Bluetooth LE Peripheral/Advertising.
- .NET 10 SDK.
- A reachable GPS Attendance backend URL and an organizer/admin account.

## Run

From the repository root:

```powershell
dotnet run --project client\windows-ble-broadcaster\windows-ble-broadcaster.csproj
```

Enter an HTTPS backend URL, lecturer username, and password. HTTP is accepted only for loopback development addresses such as `http://127.0.0.1:3000`. The app lists open BLE sessions created by that account. Select one to start advertising; press `Ctrl+C` to stop.

The password is masked and used only for the login request. Access and refresh tokens remain in memory and are not written to disk. The app refreshes the rolling beacon token every 25 seconds and stops advertising if a refresh fails.

## BLE protocol

The app requests each beacon token from `GET /v0/attendance-sessions/{id}/ble-beacon-token`; it does not calculate or store the HMAC secret. It advertises a 128-bit Service Data AD structure containing the backend Service UUID in Bluetooth little-endian byte order, followed by the 10-byte session ID, floor, and rolling HMAC payload. The complete structure occupies 28 bytes, leaving room for the standard 3-byte Flags structure within the 31-byte legacy advertising limit. The publisher reports later Windows `Aborted`/`Stopped` statuses and their WinRT error instead of treating the initial `Started` status as proof that a phone received the advertisement.

If Windows reports that Peripheral/Advertising is unsupported or the publisher cannot start, update the Bluetooth driver or use the existing Android broadcaster. Browser-based Admin cannot replace a native broadcaster.
