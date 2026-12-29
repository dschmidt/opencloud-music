package io.github.dschmidt.opencloud_music.media

import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.net.Uri
import android.os.ParcelFileDescriptor
import java.io.FileNotFoundException
import java.net.HttpURLConnection
import java.net.URL

/**
 * Serves covers as content URIs: Android Auto, the car and the media controls of the system load
 * them by themselves, and an URL of the server would carry the credentials to them.
 */
class CoverProvider : ContentProvider() {
  override fun onCreate() = true

  override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor {
    val id = uri.lastPathSegment ?: throw FileNotFoundException(uri.toString())
    val library = Bridge.library ?: context?.let { Store(it).library() }?.also { Bridge.library = it }
      ?: throw FileNotFoundException("not signed in")
    val (read, write) = ParcelFileDescriptor.createReliablePipe()
    Thread {
      ParcelFileDescriptor.AutoCloseOutputStream(write).use { output ->
        val connection = URL(library.url("getCoverArt", mapOf("id" to id, "size" to SIZE)).toString())
          .openConnection() as HttpURLConnection
        library.headers.forEach { (key, value) -> connection.setRequestProperty(key, value) }
        try {
          if (connection.contentType?.startsWith("image/") != true) {
            write.closeWithError("no cover")
            return@Thread
          }
          connection.inputStream.use { it.copyTo(output) }
        } catch (e: Exception) {
          write.closeWithError(e.message ?: "no cover")
        } finally {
          connection.disconnect()
        }
      }
    }.start()
    return read
  }

  override fun getType(uri: Uri) = "image/*"

  override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?) = null

  override fun insert(uri: Uri, values: ContentValues?) = null

  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?) = 0

  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?) = 0

  companion object {
    private const val SIZE = "512"

    fun authority(context: Context) = context.packageName + ".covers"

    fun uri(authority: String, coverArt: String): Uri =
      Uri.Builder().scheme("content").authority(authority).appendPath(coverArt).build()
  }
}
