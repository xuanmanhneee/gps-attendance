import CoreBluetooth
import ExpoModulesCore

public final class BleAttendanceModule: Module, CBCentralManagerDelegate, CBPeripheralManagerDelegate {
  private var centralManager: CBCentralManager?
  private var peripheralManager: CBPeripheralManager?
  private var scanPromise: Promise?
  private var advertisePromise: Promise?
  private var scanTimeout: DispatchWorkItem?
  private var pendingServiceUuid: String?
  private var pendingScanDurationMs: Int?
  private var scanPrefixHex = ""
  private var scanResults: [String: [String: Any]] = [:]

  public func definition() -> ModuleDefinition {
    Name("BleAttendance")
    Events("onBluetoothStateChanged")

    AsyncFunction("getBluetoothStateAsync") { () -> String in
      self.ensureCentralManager()
      return self.stateName(self.centralManager?.state ?? .unknown)
    }

    AsyncFunction("startAdvertisingAsync") {
      (_serviceUuid: String, _serviceDataHex: String, iosServiceUuid: String, promise: Promise) in
      self.startAdvertising(iosServiceUuid, promise: promise)
    }

    AsyncFunction("stopAdvertisingAsync") {
      self.peripheralManager?.stopAdvertising()
      self.pendingServiceUuid = nil
    }

    AsyncFunction("scanAsync") {
      (_serviceUuid: String, iosPrefixHex: String, durationMs: Int, promise: Promise) in
      self.startScan(prefixHex: iosPrefixHex, durationMs: durationMs, promise: promise)
    }

    OnDestroy {
      self.scanTimeout?.cancel()
      self.centralManager?.stopScan()
      self.peripheralManager?.stopAdvertising()
    }
  }

  private func ensureCentralManager() {
    if centralManager == nil {
      centralManager = CBCentralManager(delegate: self, queue: .main)
    }
  }

  private func ensurePeripheralManager() {
    if peripheralManager == nil {
      peripheralManager = CBPeripheralManager(delegate: self, queue: .main)
    }
  }

  private func startAdvertising(_ uuid: String, promise: Promise) {
    guard CBUUID(string: uuid).uuidString.count == 36 else {
      promise.reject("BLE_INVALID_UUID", "The iOS BLE service UUID is invalid")
      return
    }
    peripheralManager?.stopAdvertising()
    pendingServiceUuid = uuid
    advertisePromise = promise
    ensurePeripheralManager()
    if peripheralManager?.state == .poweredOn {
      beginAdvertising()
    } else if peripheralManager?.state == .poweredOff ||
      peripheralManager?.state == .unauthorized ||
      peripheralManager?.state == .unsupported {
      advertisePromise = nil
      promise.reject("BLE_NOT_READY", "Bluetooth is not available for advertising")
    }
  }

  private func beginAdvertising() {
    guard let uuid = pendingServiceUuid, let manager = peripheralManager else { return }
    manager.startAdvertising([
      CBAdvertisementDataServiceUUIDsKey: [CBUUID(string: uuid)]
    ])
  }

  private func startScan(
    prefixHex: String,
    durationMs: Int,
    promise: Promise
  ) {
    scanTimeout?.cancel()
    scanPromise = promise
    scanPrefixHex = prefixHex.lowercased()
    scanResults = [:]
    ensureCentralManager()
    guard let manager = centralManager else {
      scanPromise = nil
      promise.reject("BLE_UNSUPPORTED", "Bluetooth is not supported on this device")
      return
    }
    if manager.state == .poweredOn {
      beginScan(durationMs: durationMs)
    } else if manager.state == .poweredOff ||
      manager.state == .unauthorized ||
      manager.state == .unsupported {
      scanPromise = nil
      promise.reject("BLE_NOT_READY", "Bluetooth is not powered on")
    } else {
      pendingScanDurationMs = durationMs
    }
  }

  private func beginScan(durationMs: Int) {
    guard let manager = centralManager, scanPromise != nil else { return }
    pendingScanDurationMs = nil
    manager.scanForPeripherals(withServices: nil, options: [
      CBCentralManagerScanOptionAllowDuplicatesKey: true
    ])
    let timeout = DispatchWorkItem { [weak self] in
      self?.finishScan()
    }
    scanTimeout = timeout
    DispatchQueue.main.asyncAfter(
      deadline: .now() + .milliseconds(max(500, min(durationMs, 10_000))),
      execute: timeout
    )
  }

  private func finishScan() {
    centralManager?.stopScan()
    scanTimeout?.cancel()
    scanTimeout = nil
    let promise = scanPromise
    scanPromise = nil
    promise?.resolve(Array(scanResults.values))
  }

  public func centralManagerDidUpdateState(_ central: CBCentralManager) {
    sendEvent("onBluetoothStateChanged", ["state": stateName(central.state)])
    if central.state == .poweredOn, let duration = pendingScanDurationMs {
      beginScan(durationMs: duration)
      return
    }
    if let promise = scanPromise,
      central.state == .poweredOff ||
        central.state == .unauthorized ||
        central.state == .unsupported {
      pendingScanDurationMs = nil
      central.stopScan()
      scanPromise = nil
      promise.reject("BLE_NOT_READY", "Bluetooth stopped during the BLE scan")
    }
  }

  public func centralManager(
    _ central: CBCentralManager,
    didDiscover peripheral: CBPeripheral,
    advertisementData: [String: Any],
    rssi RSSI: NSNumber
  ) {
    guard let serviceUuids = advertisementData[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID] else {
      return
    }
    for serviceUuid in serviceUuids {
      let normalized = serviceUuid.uuidString
        .replacingOccurrences(of: "-", with: "")
        .lowercased()
      guard normalized.hasPrefix(scanPrefixHex) else { continue }
      scanResults[normalized] = [
        "serviceUuid": serviceUuid.uuidString,
        "rssi": RSSI.intValue
      ]
    }
  }

  public func peripheralManagerDidUpdateState(_ peripheral: CBPeripheralManager) {
    sendEvent("onBluetoothStateChanged", ["state": stateName(peripheral.state)])
    if peripheral.state == .poweredOn {
      beginAdvertising()
    } else if peripheral.state == .poweredOff ||
      peripheral.state == .unauthorized ||
      peripheral.state == .unsupported {
      advertisePromise?.reject("BLE_NOT_READY", "Bluetooth is not powered on")
      advertisePromise = nil
    }
  }

  public func peripheralManager(
    _ peripheral: CBPeripheralManager,
    didStartAdvertising error: Error?
  ) {
    guard let promise = advertisePromise else { return }
    advertisePromise = nil
    if let error {
      promise.reject("BLE_ADVERTISE_FAILED", error.localizedDescription, error)
    } else {
      promise.resolve(nil)
    }
  }

  private func stateName(_ state: CBManagerState) -> String {
    switch state {
    case .poweredOn:
      return "PoweredOn"
    case .poweredOff:
      return "PoweredOff"
    case .unauthorized:
      return "Unauthorized"
    case .unsupported:
      return "Unsupported"
    case .resetting, .unknown:
      return "Unknown"
    @unknown default:
      return "Unknown"
    }
  }
}
