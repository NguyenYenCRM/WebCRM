package io.github.nguyenyencrm.webcrm

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

private const val STORE = "AndroidKeyStore"
private const val ALIAS = "webcrm-bi-mat"
private const val CIPHER = "AES/GCM/NoPadding"
private const val IV = 12

/** Ghi trọn vẹn rồi mới thay file cũ, nên tắt máy giữa chừng cũng không mất dữ liệu. */
fun AtomicFile.replace(data: ByteArray) {
    val stream = startWrite()
    try {
        stream.write(data)
        finishWrite(stream)
    } catch (error: Exception) {
        failWrite(stream)
        throw error
    }
}

/** Phiên đăng nhập, khóa AI và mật khẩu, mã hóa bằng khóa nằm trong Android Keystore nên file chép sang máy khác không đọc được. */
class Secrets(private val context: Context) {
    private fun file(name: String): AtomicFile {
        require(name in setOf("sync", "ai", "passwords")) { "Không có ngăn $name" }
        return AtomicFile(File(context.filesDir, "bi-mat-$name.bin"))
    }

    private fun key(create: Boolean): SecretKey {
        val store = KeyStore.getInstance(STORE).apply { load(null) }
        (store.getKey(ALIAS, null) as SecretKey?)?.let { return it }
        check(create) { "Mất khóa mã hóa" }
        val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, STORE).apply { init(spec) }.generateKey()
    }

    /** Chưa lưu gì thì là null; có mà không giải mã được thì báo lỗi, để giao diện không ghi đè lên. */
    fun read(name: String): String? {
        val file = file(name)
        if (!file.baseFile.exists()) return null
        val data = file.readFully()
        val cipher = Cipher.getInstance(CIPHER).apply { init(Cipher.DECRYPT_MODE, key(false), GCMParameterSpec(128, data, 0, IV)) }
        cipher.updateAAD(name.toByteArray())
        return cipher.doFinal(data, IV, data.size - IV).decodeToString()
    }

    fun write(name: String, text: String?) {
        val file = file(name)
        if (text == null) return file.delete()
        val cipher = Cipher.getInstance(CIPHER).apply { init(Cipher.ENCRYPT_MODE, key(true)) }
        cipher.updateAAD(name.toByteArray())
        file.replace(cipher.iv + cipher.doFinal(text.toByteArray()))
    }
}
