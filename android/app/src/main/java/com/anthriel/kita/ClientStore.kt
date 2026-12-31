package com.anthriel.kita

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

internal class ClientStore(context: Context) {
    private val prefs = context.getSharedPreferences("remote", Context.MODE_PRIVATE)
    private val alias = "kita-spotify"
    private fun vault() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    private fun key(): SecretKey {
        val existing = vault().getKey(alias, null) as? SecretKey
        if (existing != null) return existing
        val spec = KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build()
        return KeyGenerator.getInstance("AES","AndroidKeyStore").run { init(spec); generateKey() }
    }
    fun save(id: String) {
        require(id.matches(Regex("[a-fA-F0-9]{32}")))
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val blob = cipher.iv + cipher.doFinal(id.toByteArray())
        check(prefs.edit().putString("app",Base64.encodeToString(blob,Base64.NO_WRAP)).commit())
    }
    fun read(): String? = runCatching {
        val blob = Base64.decode(prefs.getString("app", null) ?: return null, Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE,key(),GCMParameterSpec(128,blob,0,12))
        String(cipher.doFinal(blob,12,blob.size-12))
    }.getOrNull()
    fun forget(){
        prefs.edit().clear().apply()
        vault().deleteEntry(alias)
    }
}