import CryptoKit
import DeviceCheck
import ExpoModulesCore
import Foundation

public class GpsAttendanceAppleAppAttestModule: Module {
  public func definition() -> ModuleDefinition {
    Name("GpsAttendanceAppleAppAttest")

    Function("isSupported") {
      DCAppAttestService.shared.isSupported
    }

    AsyncFunction("generateKey") { () async throws -> String in
      let service = DCAppAttestService.shared
      guard service.isSupported else {
        throw self.unsupportedError()
      }

      return try await withCheckedThrowingContinuation {
        (continuation: CheckedContinuation<String, Error>) in
        service.generateKey { keyId, error in
          if let error {
            continuation.resume(throwing: error)
          } else if let keyId {
            continuation.resume(returning: keyId)
          } else {
            continuation.resume(throwing: self.missingResultError())
          }
        }
      }
    }

    AsyncFunction("attestKey") {
      (keyId: String, nonce: String) async throws -> String in
      let service = DCAppAttestService.shared
      guard service.isSupported else {
        throw self.unsupportedError()
      }
      let clientDataHash = Data(SHA256.hash(data: Data(nonce.utf8)))

      return try await withCheckedThrowingContinuation {
        (continuation: CheckedContinuation<String, Error>) in
        service.attestKey(keyId, clientDataHash: clientDataHash) {
          attestation, error in
          if let error {
            continuation.resume(throwing: error)
          } else if let attestation {
            continuation.resume(
              returning: attestation.base64EncodedString()
            )
          } else {
            continuation.resume(throwing: self.missingResultError())
          }
        }
      }
    }

    AsyncFunction("generateAssertion") {
      (keyId: String, nonce: String) async throws -> String in
      let service = DCAppAttestService.shared
      guard service.isSupported else {
        throw self.unsupportedError()
      }
      let clientDataHash = Data(SHA256.hash(data: Data(nonce.utf8)))

      return try await withCheckedThrowingContinuation {
        (continuation: CheckedContinuation<String, Error>) in
        service.generateAssertion(keyId, clientDataHash: clientDataHash) {
          assertion, error in
          if let error {
            continuation.resume(throwing: error)
          } else if let assertion {
            continuation.resume(returning: assertion.base64EncodedString())
          } else {
            continuation.resume(throwing: self.missingResultError())
          }
        }
      }
    }
  }

  private func unsupportedError() -> NSError {
    NSError(
      domain: "GpsAttendanceAppleAppAttest",
      code: 1,
      userInfo: [
        NSLocalizedDescriptionKey:
          "Apple App Attest is unavailable on this device or build."
      ]
    )
  }

  private func missingResultError() -> NSError {
    NSError(
      domain: "GpsAttendanceAppleAppAttest",
      code: 2,
      userInfo: [
        NSLocalizedDescriptionKey:
          "Apple App Attest returned no result and no error."
      ]
    )
  }
}
