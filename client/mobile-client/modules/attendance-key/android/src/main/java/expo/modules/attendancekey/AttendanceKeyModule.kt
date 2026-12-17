package expo.modules.attendancekey

import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.Signature
import java.security.spec.ECGenParameterSpec

class AttendanceKeyModule : Module() {
  private val alias = "gps-attendance-sign-v1"

  @Synchronized
  private fun entry(): KeyStore.PrivateKeyEntry {
    val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    if (!store.containsAlias(alias)) {
      val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_SIGN)
        .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
        .setDigests(KeyProperties.DIGEST_SHA256)
        .build()
      KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC, "AndroidKeyStore").apply {
        initialize(spec)
        generateKeyPair()
      }
    }
    return store.getEntry(alias, null) as KeyStore.PrivateKeyEntry
  }

  override fun definition() = ModuleDefinition {
    Name("AttendanceKey")

    AsyncFunction("publicKey") {
      Base64.encodeToString(entry().certificate.publicKey.encoded, Base64.NO_WRAP)
    }

    AsyncFunction("sign") { message: String ->
      val signature = Signature.getInstance("SHA256withECDSA")
      signature.initSign(entry().privateKey)
      signature.update(message.toByteArray(Charsets.UTF_8))
      Base64.encodeToString(signature.sign(), Base64.NO_WRAP)
    }
  }
}
