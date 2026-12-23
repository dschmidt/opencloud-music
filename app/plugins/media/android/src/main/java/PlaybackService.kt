package io.github.dschmidt.opencloud_music.media

import android.app.PendingIntent
import android.content.Intent
import androidx.media3.cast.CastPlayer
import androidx.media3.cast.SessionAvailabilityListener
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.ForwardingPlayer
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSourceBitmapLoader
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.ResolvingDataSource
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.session.CacheBitmapLoader
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionError
import com.google.android.gms.cast.framework.CastContext
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.SettableFuture
import java.util.concurrent.Executors

const val ITEM = "item:"

/**
 * Plays in the background, with the notification, the lock screen, headphone buttons, track info
 * over Bluetooth and Android Auto, all of which Media3 brings with the session. Next and previous
 * go to the web player while it plays one of its items, and on a Cast device while one is connected.
 */
@UnstableApi
class PlaybackService : MediaLibraryService() {
  private lateinit var local: ExoPlayer
  private var cast: CastPlayer? = null
  private var session: MediaLibrarySession? = null
  private val background = Executors.newCachedThreadPool()

  override fun onCreate() {
    super.onCreate()
    val http = DefaultHttpDataSource.Factory().setAllowCrossProtocolRedirects(true)
    val data = ResolvingDataSource.Factory(DefaultDataSource.Factory(this, http)) { spec ->
      val headers = Bridge.library?.headers.orEmpty()
      if (headers.isEmpty()) spec else spec.withAdditionalHeaders(headers)
    }
    local = ExoPlayer.Builder(this)
      .setMediaSourceFactory(DefaultMediaSourceFactory(data))
      .setAudioAttributes(
        AudioAttributes.Builder().setUsage(C.USAGE_MEDIA).setContentType(C.AUDIO_CONTENT_TYPE_MUSIC).build(),
        true
      )
      .setHandleAudioBecomingNoisy(true)
      .setWakeMode(C.WAKE_MODE_NETWORK)
      .build()
    val builder = MediaLibrarySession.Builder(this, WebPlayerControls(local), Callback())
      .setBitmapLoader(CacheBitmapLoader(DataSourceBitmapLoader.Builder(this).setDataSourceFactory(data).build()))
    packageManager.getLaunchIntentForPackage(packageName)?.let {
      builder.setSessionActivity(
        PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
      )
    }
    session = builder.build()
    connectCast()
  }

  override fun onGetSession(controllerInfo: MediaSession.ControllerInfo) = session

  override fun onTaskRemoved(rootIntent: Intent?) {
    val player = session?.player
    if (player == null || !player.playWhenReady || player.mediaItemCount == 0) {
      stopSelf()
    }
  }

  override fun onDestroy() {
    session?.run {
      player.release()
      release()
    }
    local.release()
    cast?.release()
    session = null
    background.shutdown()
    super.onDestroy()
  }

  private fun connectCast() {
    val context = try {
      CastContext.getSharedInstance(this)
    } catch (e: Exception) {
      return
    }
    val player = CastPlayer(context)
    player.setSessionAvailabilityListener(object : SessionAvailabilityListener {
      override fun onCastSessionAvailable() = switchTo(player, local)

      override fun onCastSessionUnavailable() = switchTo(local, player)
    })
    cast = player
    if (player.isCastSessionAvailable) {
      switchTo(player, local)
    }
  }

  /** goes on with the same items at the same position on the other player */
  private fun switchTo(target: Player, from: Player) {
    val items = (0 until from.mediaItemCount).map(from::getMediaItemAt)
    val index = from.currentMediaItemIndex
    val position = from.currentPosition
    val playing = from.playWhenReady
    from.stop()
    from.clearMediaItems()
    if (items.isNotEmpty()) {
      target.setMediaItems(items, index, position)
      target.prepare()
      target.playWhenReady = playing
    }
    session?.player = WebPlayerControls(target)
  }

  private inner class WebPlayerControls(player: Player) : ForwardingPlayer(player) {
    private fun toWebPlayer(command: String): Boolean {
      val forward = Bridge.onCommand ?: return false
      if (currentMediaItem?.mediaId?.startsWith(ITEM) != true) {
        return false
      }
      forward(command)
      return true
    }

    override fun seekToNext() {
      if (!toWebPlayer("next")) super.seekToNext()
    }

    override fun seekToNextMediaItem() {
      if (!toWebPlayer("next")) super.seekToNextMediaItem()
    }

    override fun seekToPrevious() {
      if (!toWebPlayer("previous")) super.seekToPrevious()
    }

    override fun seekToPreviousMediaItem() {
      if (!toWebPlayer("previous")) super.seekToPreviousMediaItem()
    }

    override fun getAvailableCommands(): Player.Commands =
      super.getAvailableCommands().buildUpon().addAll(*NAVIGATION).build()

    override fun isCommandAvailable(command: Int) = command in NAVIGATION || super.isCommandAvailable(command)
  }

  private inner class Callback : MediaLibrarySession.Callback {
    override fun onGetLibraryRoot(
      session: MediaLibrarySession,
      browser: MediaSession.ControllerInfo,
      params: LibraryParams?
    ): ListenableFuture<LibraryResult<MediaItem>> = Futures.immediateFuture(LibraryResult.ofItem(Library.root(), params))

    override fun onGetChildren(
      session: MediaLibrarySession,
      browser: MediaSession.ControllerInfo,
      parentId: String,
      page: Int,
      pageSize: Int,
      params: LibraryParams?
    ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> = inBackground {
      val library = Bridge.library
        ?: return@inBackground LibraryResult.ofError(SessionError.ERROR_SESSION_AUTHENTICATION_EXPIRED)
      val items = when {
        parentId == Library.ROOT -> library.artists()
        parentId.startsWith("artist:") -> library.albums(parentId.removePrefix("artist:"))
        parentId.startsWith("album:") -> library.songs(parentId.removePrefix("album:"))
        else -> emptyList()
      }
      val from = (page * pageSize).coerceAtMost(items.size)
      LibraryResult.ofItemList(items.subList(from, (from + pageSize).coerceAtMost(items.size)), params)
    }

    override fun onGetItem(
      session: MediaLibrarySession,
      browser: MediaSession.ControllerInfo,
      mediaId: String
    ): ListenableFuture<LibraryResult<MediaItem>> = inBackground {
      val library = Bridge.library
      if (library == null || !mediaId.startsWith("song:")) {
        LibraryResult.ofError(SessionError.ERROR_BAD_VALUE)
      } else {
        LibraryResult.ofItem(library.song(mediaId.removePrefix("song:")), null)
      }
    }

    override fun onAddMediaItems(
      mediaSession: MediaSession,
      controller: MediaSession.ControllerInfo,
      mediaItems: MutableList<MediaItem>
    ): ListenableFuture<MutableList<MediaItem>> = inBackground { mediaItems.map(::playable).toMutableList() }
  }

  /** a controller hands over no URI, only what it asks for: the URI of an item, or a song of the library */
  private fun playable(item: MediaItem): MediaItem {
    if (item.localConfiguration != null) {
      return item
    }
    item.requestMetadata.mediaUri?.let { uri ->
      return item.buildUpon().setUri(uri).setMimeType(item.requestMetadata.extras?.getString("mimeType")).build()
    }
    val library = Bridge.library ?: throw IllegalStateException("not signed in")
    return library.song(item.mediaId.removePrefix("song:"))
  }

  private fun <T> inBackground(work: () -> T): ListenableFuture<T> {
    val future = SettableFuture.create<T>()
    background.execute {
      try {
        future.set(work())
      } catch (e: Exception) {
        future.setException(e)
      }
    }
    return future
  }

  companion object {
    private val NAVIGATION = intArrayOf(
      Player.COMMAND_SEEK_TO_NEXT,
      Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
      Player.COMMAND_SEEK_TO_PREVIOUS,
      Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
    )
  }
}
