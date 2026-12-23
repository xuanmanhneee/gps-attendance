# GPS Attendance Windows BLE Broadcaster

This foreground Windows console app advertises the same rotating BLE payload as the native Android client. The Admin web page cannot transmit BLE advertisements.

## Requirements

- Windows 10 version 2004 (build 19041) or later.
- A Bluetooth adapter and driver that support Bluetooth LE Peripheral/Advertising.
- .NET 10 SDK.
- A reachable GPS Attendance backend URL and an organizer/admin account.

## Run

Publish the Windows app once (for example, from a terminal in the repository root):

```powershell
dotnet publish client\windows-ble-broadcaster\windows-ble-broadcaster.csproj -c Release -r win-x64 --self-contained false -o client\windows-ble-broadcaster\publish
```

For first-time setup, double-click `publish\windows-ble-broadcaster.exe`. Enter the organizer username and password once; press Enter at the backend URL prompt to use `http://127.0.0.1:3000` with local Docker Compose. Non-loopback HTTP is rejected; use HTTPS for a remote backend. After a successful login, the app encrypts its settings with Windows DPAPI for the current Windows user and registers a hidden background launch at that user's next logon.

After setup, no terminal or credentials are needed: Windows starts the host-agent hidden at logon. It polls `GET /v0/attendance-sessions` every 5 seconds for BLE-enabled open sessions with a configured room floor (-5 through 120) — all sessions when signed in as `admin`, or only sessions created by the signed-in `organizer` — and automatically starts advertising when a session opens. The agent retries if the backend is still starting. No backend-container changes are needed; the agent connects to the API and uses the host Bluetooth adapter.

The app advertises one session at a time. It keeps advertising the current session while it remains open; otherwise, if several sessions are open, it selects the one closing soonest (then earliest opening time and lowest session ID). It stops advertising when the selected session closes and resumes monitoring for the next one. The password is masked at setup; credentials are stored DPAPI-encrypted in `%LOCALAPPDATA%\GpsAttendanceBle\agent.dat`, while access/refresh tokens stay in memory. The app refreshes the rolling beacon token every 25 seconds and writes background diagnostics to `%LOCALAPPDATA%\GpsAttendanceBle\agent.log`. Press `Ctrl+C` to stop the foreground app and advertising.

## BLE protocol

The app requests each beacon token from `GET /v0/attendance-sessions/{id}/ble-beacon-token`; it does not calculate or store the HMAC secret. It advertises a 128-bit Service Data AD structure containing the backend Service UUID in Bluetooth little-endian byte order, followed by the 10-byte session ID, floor, and rolling HMAC payload. The complete structure occupies 28 bytes, leaving room for the standard 3-byte Flags structure within the 31-byte legacy advertising limit. The publisher reports later Windows `Aborted`/`Stopped` statuses and their WinRT error instead of treating the initial `Started` status as proof that a phone received the advertisement.

If Windows reports that Peripheral/Advertising is unsupported or the publisher cannot start, update the Bluetooth driver or use the existing Android broadcaster. Browser-based Admin cannot replace a native broadcaster.
