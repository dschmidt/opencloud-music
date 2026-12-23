package io.github.dschmidt.opencloud_music.media

import android.net.Uri
import android.os.Bundle
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** the server no longer takes the credentials */
class AuthenticationException : Exception("the server no longer takes the credentials")

/** where the Subsonic API of the signed-in server is, and how to sign in to it */
data class Library(
  val apiUrl: String,
  val username: String,
  val password: String?,
  val token: String?,
  /** the authority of the [CoverProvider] */
  val covers: String,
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
      if (connection.responseCode == HttpURLConnection.HTTP_UNAUTHORIZED) {
        throw AuthenticationException()
      }
      val body = connection.inputStream.bufferedReader().use { it.readText() }
      val response = JSONObject(body).getJSONObject("subsonic-response")
      if (response.optString("status") != "ok") {
        val error = response.optJSONObject("error")
        if (error?.optInt("code") in AUTHENTICATION_ERRORS) {
          throw AuthenticationException()
        }
        throw IllegalStateException(error?.optString("message") ?: "the server failed")
      }
      return response
    } finally {
      connection.disconnect()
    }
  }

  /** what a folder of the library holds */
  fun children(parentId: String): List<MediaItem> = when {
    parentId == ROOT -> listOf(
      category(ARTISTS, "Artists", MediaMetadata.MEDIA_TYPE_FOLDER_ARTISTS, LIST),
      category(ALBUMS, "Albums", MediaMetadata.MEDIA_TYPE_FOLDER_ALBUMS, GRID),
      category(NEWEST, "Recently added", MediaMetadata.MEDIA_TYPE_FOLDER_ALBUMS, GRID),
    )
    parentId == ARTISTS -> artists()
    parentId == ALBUMS -> albumList("alphabeticalByName")
    parentId == NEWEST -> albumList("newest")
    parentId.startsWith("artist:") -> albums(parentId.removePrefix("artist:"))
    parentId.startsWith("album:") -> songs(parentId.removePrefix("album:"))
    else -> emptyList()
  }

  private fun artists(): List<MediaItem> =
    get("getArtists").getJSONObject("artists").optJSONArray("index").objects()
      .flatMap { it.optJSONArray("artist").objects() }
      .map(::artist)

  private fun albums(artist: String): List<MediaItem> =
    get("getArtist", mapOf("id" to artist)).getJSONObject("artist").optJSONArray("album").objects().map(::album)

  private fun albumList(type: String): List<MediaItem> =
    get("getAlbumList2", mapOf("type" to type, "size" to "500")).getJSONObject("albumList2")
      .optJSONArray("album").objects().map(::album)

  fun songs(album: String): List<MediaItem> =
    get("getAlbum", mapOf("id" to album)).getJSONObject("album").optJSONArray("song").objects().map(::song)

  fun song(id: String): MediaItem = song(get("getSong", mapOf("id" to id)).getJSONObject("song"))

  /** the album a song is on */
  fun albumOf(song: MediaItem): String? = song.mediaMetadata.extras?.getString(ALBUM_ID)

  /** what search3 finds: artists and albums to browse, songs to play */
  fun search(query: String): List<MediaItem> {
    val result = get("search3", mapOf("query" to query, "artistCount" to "10", "albumCount" to "20", "songCount" to "50"))
      .getJSONObject("searchResult3")
    return result.optJSONArray("artist").objects().map(::artist) +
      result.optJSONArray("album").objects().map(::album) +
      result.optJSONArray("song").objects().map(::song)
  }

  /** the songs a spoken request asks for: the songs of an album or artist it names, or the songs it finds */
  fun songsFor(query: String): List<MediaItem> {
    val found = search(query)
    val first = found.firstOrNull() ?: return emptyList()
    return when {
      first.mediaId.startsWith("album:") -> songs(first.mediaId.removePrefix("album:"))
      first.mediaId.startsWith("artist:") -> albums(first.mediaId.removePrefix("artist:"))
        .flatMap { songs(it.mediaId.removePrefix("album:")) }
      else -> found.filter { it.mediaMetadata.isPlayable == true }
    }
  }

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
          .setTrackNumber(song.optInt("track").takeIf { it > 0 })
          .setDurationMs(song.optLong("duration") * 1000)
          .setArtworkUri(cover(song.optString("coverArt")))
          .setIsBrowsable(false)
          .setIsPlayable(true)
          .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
          .setExtras(Bundle().apply {
            putString(ALBUM_ID, song.optString("albumId").ifEmpty { null })
            putString(REMOTE_COVER, song.optString("coverArt").ifEmpty { null }?.let { remoteCover(it).toString() })
          })
          .build()
      )
      .build()

  private fun artist(artist: JSONObject): MediaItem =
    folder("artist:" + artist.getString("id"), artist.getString("name"), null, MediaMetadata.MEDIA_TYPE_ARTIST, artist.optString("coverArt"), GRID)

  private fun album(album: JSONObject): MediaItem =
    folder("album:" + album.getString("id"), album.getString("name"), album.optString("artist"), MediaMetadata.MEDIA_TYPE_ALBUM, album.optString("coverArt"), LIST)

  private fun folder(id: String, title: String, subtitle: String?, type: Int, coverArt: String, style: Int): MediaItem =
    MediaItem.Builder()
      .setMediaId(id)
      .setMediaMetadata(
        MediaMetadata.Builder()
          .setTitle(title)
          .setArtist(subtitle?.ifEmpty { null })
          .setArtworkUri(cover(coverArt))
          .setIsBrowsable(true)
          .setIsPlayable(false)
          .setMediaType(type)
          .setExtras(Bundle().apply { putInt(CONTENT_STYLE_BROWSABLE, style) })
          .build()
      )
      .build()

  private fun category(id: String, title: String, type: Int, style: Int): MediaItem =
    MediaItem.Builder()
      .setMediaId(id)
      .setMediaMetadata(
        MediaMetadata.Builder()
          .setTitle(title)
          .setIsBrowsable(true)
          .setIsPlayable(false)
          .setMediaType(type)
          .setExtras(Bundle().apply { putInt(CONTENT_STYLE_BROWSABLE, style) })
          .build()
      )
      .build()

  private fun remoteCover(coverArt: String): Uri = url("getCoverArt", mapOf("id" to coverArt, "size" to "512"))

  private fun cover(coverArt: String): Uri? = coverArt.ifEmpty { null }?.let { CoverProvider.uri(covers, it) }

  companion object {
    const val ROOT = "root"
    private const val ARTISTS = "artists"
    private const val ALBUMS = "albums"
    private const val NEWEST = "newest"
    private const val ALBUM_ID = "albumId"
    private const val CONTENT_STYLE_BROWSABLE = "android.media.browse.CONTENT_STYLE_BROWSABLE_HINT"
    private const val LIST = 1
    private const val GRID = 2
    private val AUTHENTICATION_ERRORS = setOf(40, 41, 44)

    fun root(): MediaItem =
      MediaItem.Builder()
        .setMediaId(ROOT)
        .setMediaMetadata(
          MediaMetadata.Builder()
            .setTitle("Music")
            .setIsBrowsable(true)
            .setIsPlayable(false)
            .setMediaType(MediaMetadata.MEDIA_TYPE_FOLDER_MIXED)
            .build()
        )
        .build()
  }
}

private fun JSONArray?.objects(): List<JSONObject> =
  if (this == null) emptyList() else (0 until length()).map { getJSONObject(it) }
