import ExpoModulesCore
import Foundation
import Security
import CryptoKit

public class AttendanceKeyModule: Module {
  private let lock = NSLock()
  private let tag = Data("gps-attendance-sign-v1".utf8)

  private func privateKey() throws -> SecKey {
    lock.lock()
    defer { lock.unlock() }
    let query: [String: Any] = [
      kSecClass as String: kSecClassKey,
      kSecAttrApplicationTag as String: tag,
      kSecAttrKeyClass as String: kSecAttrKeyClassPrivate,
      kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
      kSecReturnRef as String: true
    ]
    var item: CFTypeRef?
    let status = SecItemCopyMatching(query as CFDictionary, &item)
    if status == errSecSuccess, let item = item { return item as! SecKey }
    guard status == errSecItemNotFound else {
      throw NSError(domain: NSOSStatusErrorDomain, code: Int(status))
    }

    var error: Unmanaged<CFError>?
    guard let access = SecAccessControlCreateWithFlags(nil,
      kSecAttrAccessibleWhenUnlockedThisDeviceOnly, .privateKeyUsage, &error)
    else { throw error!.takeRetainedValue() }
    let attrs: [String: Any] = [
      kSecAttrKeyType as String: kSecAttrKeyTypeECSECPrimeRandom,
      kSecAttrKeySizeInBits as String: 256,
      kSecAttrTokenID as String: kSecAttrTokenIDSecureEnclave,
      kSecPrivateKeyAttrs as String: [
        kSecAttrIsPermanent as String: true,
        kSecAttrApplicationTag as String: tag,
        kSecAttrAccessControl as String: access
      ] as [String: Any]
    ]
    guard let key = SecKeyCreateRandomKey(attrs as CFDictionary, &error)
    else { throw error!.takeRetainedValue() }
    return key
  }

  public func definition() -> ModuleDefinition {
    Name("AttendanceKey")

    AsyncFunction("publicKey") { () throws -> String in
      guard let key = SecKeyCopyPublicKey(try self.privateKey()) else {
        throw NSError(domain: NSOSStatusErrorDomain, code: Int(errSecInvalidKeyRef))
      }
      var error: Unmanaged<CFError>?
      guard let point = SecKeyCopyExternalRepresentation(key, &error)
      else { throw error!.takeRetainedValue() }
      return try P256.Signing.PublicKey(x963Representation: point as Data)
        .derRepresentation.base64EncodedString()
    }

    AsyncFunction("sign") { (message: String) throws -> String in
      var error: Unmanaged<CFError>?
      guard let signature = SecKeyCreateSignature(try self.privateKey(),
        .ecdsaSignatureMessageX962SHA256, Data(message.utf8) as CFData, &error)
      else { throw error!.takeRetainedValue() }
      return (signature as Data).base64EncodedString()
    }
  }
}
