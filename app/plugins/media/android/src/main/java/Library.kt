package io.github.dschmidt.opencloud_music.media

import android.net.Uri
import android.os.Bundle
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** where the Subsonic API of the signed-in server is, and how to sign in to it */
data class Library(
  val apiUrl: String,
  val username: String,
  val password: String?,
  val token: String?,
) {
  val headers: Map<String, String>
    get() = token?.let { mapOf("Authorization" to "Bearer $it") } ?: emptyMap()

  fun url(endpoint: String, params: Map<String, String> = emptyMap()): Uri {
    val builder = Uri.parse(apiUrl.trimEnd('/') + "/rest/" + endpoint).buildUpon()
      .appendQueryParameter("v", "1.16.1")
      .appendQueryParameter("c", "opencloud-music-android")
      .appendQueryParameter("f", "json")
    if (token == null) {
      builder.appendQueryParameter("u", username)
      password?.let { builder.appendQueryParameter("p", it) }
    }
    params.forEach { (key, value) -> builder.appendQueryParameter(key, value) }
    return builder.build()
  }

  private fun get(endpoint: String, params: Map<String, String> = emptyMap()): JSONObject {
    val connection = URL(url(endpoint, params).toString()).openConnection() as HttpURLConnection
    headers.forEach { (key, value) -> connection.setRequestProperty(key, value) }
    try {
      val body = connection.inputStream.bufferedReader().use { it.readText() }
      val response = JSONObject(body).getJSONObject("subsonic-response")
      if (response.optString("status") != "ok") {
        throw IllegalStateException(response.optJSONObject("error")?.optString("message") ?: "the server failed")
      }
      return response
    } finally {
      connection.disconnect()
    }
  }

  fun artists(): List<MediaItem> =
    get("getArtists").getJSONObject("artists").optJSONArray("index").objects()
      .flatMap { it.optJSONArray("artist").objects() }
      .map { folder("artist:" + it.getString("id"), it.getString("name"), MediaMetadata.MEDIA_TYPE_ARTIST, it.optString("coverArt")) }

  fun albums(artist: String): List<MediaItem> =
    get("getArtist", mapOf("id" to artist)).getJSONObject("artist").optJSONArray("album").objects()
      .map { folder("album:" + it.getString("id"), it.getString("name"), MediaMetadata.MEDIA_TYPE_ALBUM, it.optString("coverArt")) }

  fun songs(album: String): List<MediaItem> =
    get("getAlbum", mapOf("id" to album)).getJSONObject("album").optJSONArray("song").objects().map(::song)

  fun song(id: String): MediaItem = song(get("getSong", mapOf("id" to id)).getJSONObject("song"))

  private fun song(song: JSONObject): MediaItem =
    MediaItem.Builder()
      .setMediaId("song:" + song.getString("id"))
      .setUri(url("stream", mapOf("id" to song.getString("id"))))
      .setMimeType(song.optString("contentType").ifEmpty { null })
      .setMediaMetadata(
        MediaMetadata.Builder()
          .setTitle(song.optString("title"))
          .setArtist(song.optString("artist"))
          .setAlbumTitle(song.optString("album"))
          .setDurationMs(song.optLong("duration") * 1000)
          .setArtworkUri(song.optString("coverArt").ifEmpty { null }?.let(::cover))
          .setIsBrowsable(false)
          .setIsPlayable(true)
          .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
          .build()
      )
      .build()

  private fun folder(id: String, title: String, type: Int, coverArt: String): MediaItem =
    MediaItem.Builder()
      .setMediaId(id)
      .setMediaMetadata(
        MediaMetadata.Builder()
          .setTitle(title)
          .setArtworkUri(coverArt.ifEmpty { null }?.let(::cover))
          .setIsBrowsable(true)
          .setIsPlayable(false)
          .setMediaType(type)
          .build()
      )
      .build()

  fun cover(coverArt: String): Uri = url("getCoverArt", mapOf("id" to coverArt, "size" to "512"))

  companion object {
    const val ROOT = "root"

    fun root(): MediaItem =
      MediaItem.Builder()
        .setMediaId(ROOT)
        .setMediaMetadata(
          MediaMetadata.Builder()
            .setTitle("Music")
            .setIsBrowsable(true)
            .setIsPlayable(false)
            .setMediaType(MediaMetadata.MEDIA_TYPE_FOLDER_MIXED)
            .setExtras(Bundle())
            .build()
        )
        .build()
  }
}

private fun JSONArray?.objects(): List<JSONObject> =
  if (this == null) emptyList() else (0 until length()).map { getJSONObject(it) }
