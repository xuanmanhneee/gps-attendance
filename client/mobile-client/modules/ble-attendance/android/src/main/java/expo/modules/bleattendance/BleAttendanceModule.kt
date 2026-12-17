package expo.modules.bleattendance

import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothManager
import android.bluetooth.le.AdvertiseCallback
import android.bluetooth.le.AdvertiseData
import android.bluetooth.le.AdvertiseSettings
import android.bluetooth.le.BluetoothLeScanner
import android.bluetooth.le.BluetoothLeAdvertiser
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import android.util.Log
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import kotlin.math.roundToInt

private const val MAX_UNIQUE_SCAN_RESULTS = 128
private const val TAG = "BleAttendance"

class BleAttendanceModule : Module() {
  private data class ScanSample(
    val serviceUuid: String,
    var totalRssi: Long = 0,
    var sampleCount: Int = 0,
  ) {
    fun add(rssi: Int) {
      totalRssi += rssi
      sampleCount += 1
    }

    fun averageRssi(): Int = (totalRssi.toDouble() / sampleCount).roundToInt()
  }

  private val handler = Handler(Looper.getMainLooper())
  private var advertiser: BluetoothLeAdvertiser? = null
  private var advertisingCallback: AdvertiseCallback? = null
  private var scanCallback: ScanCallback? = null
  private var scanPromise: Promise? = null
  private var scanTimeout: Runnable? = null
  private var stateReceiver: BroadcastReceiver? = null
  private val scanResults = linkedMapOf<String, ScanSample>()
  private var scanCallbackCount = 0
  private var serviceDataRecordCount = 0
  private var rawServiceData128RecordCount = 0
  private var matchingServiceUuidCount = 0
  private var tenBytePayloadCount = 0

  override fun definition() = ModuleDefinition {
    Name("BleAttendance")
    Events("onBluetoothStateChanged")

    AsyncFunction("getBluetoothStateAsync") {
      bluetoothState()
    }

    AsyncFunction("startAdvertisingAsync") {
        serviceUuid: String,
        serviceDataHex: String,
        _iosServiceUuid: String,
        promise: Promise ->
      startAdvertising(serviceUuid, serviceDataHex, promise)
    }

    AsyncFunction("stopAdvertisingAsync") {
      stopAdvertising()
    }

    AsyncFunction("scanAsync") {
        serviceUuid: String,
        _iosPrefixHex: String,
        durationMs: Int,
        promise: Promise ->
      startScan(serviceUuid, durationMs, promise)
    }

    OnStartObserving {
      registerStateReceiver()
    }

    OnStopObserving {
      unregisterStateReceiver()
    }

    OnDestroy {
      unregisterStateReceiver()
      stopAdvertising()
      stopScan()
    }
  }

  private fun context(): Context? = appContext.reactContext

  private fun adapter(): BluetoothAdapter? =
    context()?.getSystemService(BluetoothManager::class.java)?.adapter

  private fun bluetoothState(): String {
    val bluetoothAdapter = adapter() ?: return "Unsupported"
    return if (bluetoothAdapter.isEnabled) "PoweredOn" else "PoweredOff"
  }

  private fun startAdvertising(
    serviceUuid: String,
    serviceDataHex: String,
    promise: Promise,
  ) {
    val context = context()
    val bluetoothAdapter = adapter()
    if (context == null || bluetoothAdapter == null) {
      promise.reject("BLE_UNSUPPORTED", "Bluetooth is not supported on this device", null)
      return
    }
    if (!bluetoothAdapter.isEnabled) {
      promise.reject("BLE_POWERED_OFF", "Bluetooth is turned off", null)
      return
    }
    if (!hasPermission(context, android.Manifest.permission.BLUETOOTH_ADVERTISE)) {
      promise.reject("BLE_PERMISSION_DENIED", "Bluetooth advertising permission is missing", null)
      return
    }
    val bytes = decodeHex(serviceDataHex)
    if (bytes == null || bytes.size != 10) {
      promise.reject("BLE_INVALID_PAYLOAD", "BLE service data must contain exactly 10 bytes", null)
      return
    }
    val uuid = try {
      ParcelUuid.fromString(serviceUuid)
    } catch (error: IllegalArgumentException) {
      promise.reject("BLE_INVALID_UUID", "The BLE service UUID is invalid", error)
      return
    }
    val bleAdvertiser = bluetoothAdapter.bluetoothLeAdvertiser
    if (bleAdvertiser == null) {
      promise.reject("BLE_ADVERTISING_UNSUPPORTED", "BLE advertising is not supported", null)
      return
    }

    stopAdvertising()
    advertiser = bleAdvertiser
    val data = AdvertiseData.Builder()
      .addServiceData(uuid, bytes)
      .setIncludeDeviceName(false)
      .setIncludeTxPowerLevel(false)
      .build()
    val settings = AdvertiseSettings.Builder()
      .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
      .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_MEDIUM)
      .setConnectable(false)
      .build()
    val callback = object : AdvertiseCallback() {
      override fun onStartSuccess(settingsInEffect: AdvertiseSettings) {
        promise.resolve(null)
      }

      override fun onStartFailure(errorCode: Int) {
        advertisingCallback = null
        promise.reject("BLE_ADVERTISE_FAILED", "BLE advertising failed with code $errorCode", null)
      }
    }
    advertisingCallback = callback
    try {
      bleAdvertiser.startAdvertising(settings, data, callback)
    } catch (error: SecurityException) {
      advertisingCallback = null
      promise.reject("BLE_PERMISSION_DENIED", "Bluetooth advertising permission is missing", error)
    } catch (error: IllegalArgumentException) {
      advertisingCallback = null
      promise.reject("BLE_ADVERTISE_FAILED", "BLE advertising payload was rejected", error)
    }
  }

  private fun stopAdvertising() {
    val currentAdvertiser = advertiser
    val currentCallback = advertisingCallback
    if (currentAdvertiser != null && currentCallback != null) {
      try {
        currentAdvertiser.stopAdvertising(currentCallback)
      } catch (_: SecurityException) {
        // The OS may revoke permission after advertising has already stopped.
      }
    }
    advertisingCallback = null
    advertiser = null
  }

  private fun startScan(serviceUuid: String, durationMs: Int, promise: Promise) {
    val context = context()
    val bluetoothAdapter = adapter()
    if (context == null || bluetoothAdapter == null) {
      promise.reject("BLE_UNSUPPORTED", "Bluetooth is not supported on this device", null)
      return
    }
    if (!bluetoothAdapter.isEnabled) {
      promise.reject("BLE_POWERED_OFF", "Bluetooth is turned off", null)
      return
    }
    if (!hasPermission(context, android.Manifest.permission.BLUETOOTH_SCAN)) {
      promise.reject("BLE_PERMISSION_DENIED", "Bluetooth scan permission is missing", null)
      return
    }
    val bleScanner = bluetoothAdapter.bluetoothLeScanner
    if (bleScanner == null) {
      promise.reject("BLE_SCAN_UNSUPPORTED", "BLE scanning is not supported", null)
      return
    }
    val uuid = try {
      ParcelUuid.fromString(serviceUuid)
    } catch (error: IllegalArgumentException) {
      promise.reject("BLE_INVALID_UUID", "The BLE service UUID is invalid", error)
      return
    }

    stopScan()
    scanPromise = promise
    scanResults.clear()
    scanCallbackCount = 0
    serviceDataRecordCount = 0
    rawServiceData128RecordCount = 0
    matchingServiceUuidCount = 0
    tenBytePayloadCount = 0
    Log.d(TAG, "Starting BLE scan for service UUID ${uuid.uuid}")
    val callback = object : ScanCallback() {
      override fun onScanResult(callbackType: Int, result: ScanResult) {
        scanCallbackCount += 1
        val scanRecord = result.scanRecord ?: return
        val rawBytes = scanRecord.bytes ?: return
        val serviceDataEntries = scanRecord.serviceData
        if (!serviceDataEntries.isNullOrEmpty()) serviceDataRecordCount += 1
        val parsedServiceData = serviceDataEntries?.entries
          ?.firstOrNull { (serviceUuid, _) ->
            serviceUuid.uuid.toString().equals(uuid.uuid.toString(), ignoreCase = true)
          }
          ?.value
        val rawServiceData = extractServiceData128(rawBytes, uuid.uuid.toString())
        rawServiceData128RecordCount += rawServiceData.recordCount
        val serviceData = parsedServiceData ?: rawServiceData.matchingPayload
        if (result.rssi >= -45) {
          Log.d(
            TAG,
            "Nearby BLE result: rssi=${result.rssi}, rawBytes=${rawBytes.size}, " +
              "serviceData128=${rawServiceData.recordCount}, " +
              "uuidMatch=${serviceData != null}, payloadBytes=${serviceData?.size ?: 0}",
          )
        }
        if (serviceData == null) return
        matchingServiceUuidCount += 1
        if (serviceData.size == 10) tenBytePayloadCount += 1
        val serviceDataHex = serviceData.toHex()
        if (
          serviceDataHex !in scanResults &&
          scanResults.size >= MAX_UNIQUE_SCAN_RESULTS
        ) {
          return
        }
        scanResults
          .getOrPut(serviceDataHex) { ScanSample(serviceUuid) }
          .add(result.rssi)
      }

      override fun onScanFailed(errorCode: Int) {
        finishScan(
          errorCode,
          "BLE scanning failed with code $errorCode",
        )
      }
    }
    scanCallback = callback
    val settings = ScanSettings.Builder()
      .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
      .build()
    try {
      bleScanner.startScan(null, settings, callback)
      scanTimeout = Runnable { finishScan() }
      handler.postDelayed(scanTimeout!!, durationMs.coerceIn(500, 10_000).toLong())
    } catch (error: SecurityException) {
      stopScan()
      promise.reject("BLE_PERMISSION_DENIED", "Bluetooth scan permission is missing", error)
    } catch (error: IllegalArgumentException) {
      stopScan()
      promise.reject("BLE_SCAN_FAILED", "BLE scan could not be started", error)
    }
  }

  private fun finishScan(errorCode: Int? = null, message: String? = null) {
    val promise = scanPromise ?: return
    Log.d(
      TAG,
      "BLE scan summary: callbacks=$scanCallbackCount, serviceDataRecords=$serviceDataRecordCount, " +
        "rawServiceData128=$rawServiceData128RecordCount, " +
        "uuidMatches=$matchingServiceUuidCount, tenBytePayloads=$tenBytePayloadCount",
    )
    stopScan()
    if (errorCode != null) {
      promise.reject("BLE_SCAN_FAILED", message ?: "BLE scan failed", null)
    } else {
      promise.resolve(
        scanResults.map { (serviceDataHex, sample) ->
          mapOf(
            "serviceUuid" to sample.serviceUuid,
            "serviceDataHex" to serviceDataHex,
            "rssi" to sample.averageRssi(),
          )
        },
      )
    }
    scanPromise = null
  }

  private fun stopScan() {
    scanTimeout?.let(handler::removeCallbacks)
    scanTimeout = null
    val currentCallback = scanCallback
    val scanner = adapter()?.bluetoothLeScanner
    if (currentCallback != null && scanner != null) {
      try {
        scanner.stopScan(currentCallback)
      } catch (_: SecurityException) {
        // The OS may revoke permission after scanning has stopped.
      }
    }
    scanCallback = null
  }

  private fun registerStateReceiver() {
    val context = context() ?: return
    if (stateReceiver != null) return
    val receiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context?, intent: Intent?) {
        if (intent?.action == BluetoothAdapter.ACTION_STATE_CHANGED) {
          sendEvent("onBluetoothStateChanged", mapOf("state" to bluetoothState()))
        }
      }
    }
    stateReceiver = receiver
    val filter = IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      context.registerReceiver(receiver, filter, Context.RECEIVER_NOT_EXPORTED)
    } else {
      @Suppress("DEPRECATION")
      context.registerReceiver(receiver, filter)
    }
  }

  private fun unregisterStateReceiver() {
    val context = context()
    val receiver = stateReceiver
    if (context != null && receiver != null) {
      try {
        context.unregisterReceiver(receiver)
      } catch (_: IllegalArgumentException) {
        // Receiver was already unregistered by the host lifecycle.
      }
    }
    stateReceiver = null
  }

  private fun hasPermission(context: Context, permission: String): Boolean {
    if (Build.VERSION.SDK_INT < 23) return true
    if (Build.VERSION.SDK_INT < 31 &&
      permission in setOf(
        android.Manifest.permission.BLUETOOTH_SCAN,
        android.Manifest.permission.BLUETOOTH_ADVERTISE,
      )
    ) {
      return context.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) ==
        PackageManager.PERMISSION_GRANTED
    }
    return context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED
  }

  private fun decodeHex(value: String): ByteArray? {
    if (value.length % 2 != 0 || !value.matches(Regex("^[0-9a-fA-F]*$"))) return null
    return try {
      ByteArray(value.length / 2) { index ->
        value.substring(index * 2, index * 2 + 2).toInt(16).toByte()
      }
    } catch (_: NumberFormatException) {
      null
    }
  }

  private data class RawServiceData128(
    val recordCount: Int,
    val matchingPayload: ByteArray?,
  )

  private fun extractServiceData128(raw: ByteArray, targetUuid: String): RawServiceData128 {
    var index = 0
    var recordCount = 0
    var matchingPayload: ByteArray? = null
    while (index < raw.size) {
      val length = raw[index].toInt() and 0xFF
      if (length == 0) break
      val nextIndex = index + 1 + length
      if (nextIndex > raw.size) break
      val type = raw[index + 1].toInt() and 0xFF
      if (type == 0x21) {
        recordCount += 1
        if (length >= 17) {
          val uuidBytes = raw.copyOfRange(index + 2, index + 18)
          val parsedUuid = uuidBytesToStringLittleEndian(uuidBytes)
          if (
            matchingPayload == null &&
            parsedUuid.equals(targetUuid, ignoreCase = true)
          ) {
            matchingPayload = raw.copyOfRange(index + 18, nextIndex)
          }
        }
      }
      index = nextIndex
    }
    return RawServiceData128(recordCount, matchingPayload)
  }

  private fun uuidBytesToStringLittleEndian(bytes: ByteArray): String {
    val hex = bytes.reversedArray().toHex()
    return "${hex.substring(0, 8)}-${hex.substring(8, 12)}-${hex.substring(12, 16)}-" +
      "${hex.substring(16, 20)}-${hex.substring(20, 32)}"
  }

  private fun ByteArray.toHex(): String =
    joinToString("") { byte -> "%02x".format(byte) }
}
