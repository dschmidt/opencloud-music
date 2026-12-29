package io.github.dschmidt.opencloud_music.media

import android.accounts.Account
import android.accounts.AccountManager
import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** a sign-in that outlives the page: to a Subsonic server with a password, or with an account of the OpenCloud app */
data class SavedSession(
  val serverUrl: String,
  val protocol: String,
  val username: String,
  val password: String?,
  val account: String?,
  val accountType: String?,
) {
  fun toJson(): JSONObject =
    JSONObject()
      .put("serverUrl", serverUrl)
      .put("protocol", protocol)
      .put("username", username)
      .put("password", password)
      .put("account", account)
      .put("accountType", accountType)
}

/**
 * Keeps the sign-in in the preferences of the app, a password encrypted with a key of the
 * Android keystore. An account of the OpenCloud app keeps no secret here: its token comes from
 * that app.
 */
class Store(private val context: Context) {
  private val preferences = context.getSharedPreferences("music", Context.MODE_PRIVATE)

  fun save(session: SavedSession?) {
    if (session == null) {
      preferences.edit().remove(SESSION).remove(LAST).commit()
      return
    }
    val json = session.toJson().put("password", session.password?.let(::encrypt))
    preferences.edit().putString(SESSION, json.toString()).commit()
  }

  fun load(): SavedSession? {
    val json = preferences.getString(SESSION, null)?.let(::JSONObject) ?: return null
    return SavedSession(
      json.getString("serverUrl"),
      json.getString("protocol"),
      json.getString("username"),
      json.optString("password").ifEmpty { null }?.let(::decrypt),
      json.optString("account").ifEmpty { null },
      json.optString("accountType").ifEmpty { null },
    )
  }

  /** the song that played last, and where, for the media card of Android after a restart */
  fun saveLast(songId: String, positionMs: Long) {
    preferences.edit().putString(LAST, JSONObject().put("song", songId).put("position", positionMs).toString()).apply()
  }

  fun last(): Pair<String, Long>? =
    preferences.getString(LAST, null)?.let(::JSONObject)?.let { it.getString("song") to it.getLong("position") }

  /** builds the library of the saved sign-in, with the shell for an OpenCloud; blocks, so not on the main thread */
  fun library(): Library? {
    val session = load() ?: return null
    val token = session.account?.let { name ->
      val type = session.accountType ?: return null
      AccountManager.get(context).blockingGetAuthToken(
        Account(name, type),
        "$type.oauth2.access_token",
        false
      ) ?: return null
    }
    val apiUrl = if (session.protocol == "opencloud") detect(session.serverUrl) else session.serverUrl
    return Library(apiUrl, session.username, session.password, token, CoverProvider.authority(context))
  }

  /** gives up a token the server no longer takes, so that [library] gets a new one */
  fun renew(library: Library) {
    val session = load() ?: return
    if (session.accountType != null && library.token != null) {
      AccountManager.get(context).invalidateAuthToken(session.accountType, library.token)
    }
  }

  /** the shell serves an OpenCloud only once it found it there */
  private fun detect(serverUrl: String): String {
    val origin = Shell.origin(context)
    val connection = URL("$origin/api/standalone/detect?url=" + URLEncoder.encode(serverUrl, "UTF-8"))
      .openConnection() as HttpURLConnection
    try {
      val api = JSONObject(connection.inputStream.bufferedReader().use { it.readText() }).optString("api")
      if (api.isEmpty()) {
        throw IllegalStateException("no OpenCloud at $serverUrl")
      }
      return URL(URL(origin), api).toString()
    } finally {
      connection.disconnect()
    }
  }

  private fun key(): SecretKey {
    val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    (keyStore.getEntry(KEY, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
      init(
        KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
          .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
          .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
          .build()
      )
    }.generateKey()
  }

  private fun encrypt(text: String): String {
    val cipher = Cipher.getInstance(CIPHER).apply { init(Cipher.ENCRYPT_MODE, key()) }
    val sealed = cipher.iv + cipher.doFinal(text.toByteArray())
    return Base64.encodeToString(sealed, Base64.NO_WRAP)
  }

  private fun decrypt(text: String): String? =
    try {
      val sealed = Base64.decode(text, Base64.NO_WRAP)
      val cipher = Cipher.getInstance(CIPHER).apply {
        init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, sealed, 0, 12))
      }
      String(cipher.doFinal(sealed, 12, sealed.size - 12))
    } catch (e: Exception) {
      null
    }

  companion object {
    private const val SESSION = "session"
    private const val LAST = "last"
    private const val KEY = "music-session"
    private const val CIPHER = "AES/GCM/NoPadding"
  }
}
