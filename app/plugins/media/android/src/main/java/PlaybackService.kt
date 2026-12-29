package io.github.dschmidt.opencloud_music.media

import android.app.PendingIntent
import android.content.Intent
import android.os.Bundle
import androidx.core.content.ContextCompat
import androidx.media3.common.PlaybackException
import androidx.media3.datasource.HttpDataSource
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

/** the cover URL of the server, which a Cast device loads by itself */
const val REMOTE_COVER = "remoteCover"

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
  private lateinit var store: Store

  /** the one of the page, or the saved sign-in when there is no page, as for Android Auto */
  private fun library(): Library? = Bridge.library ?: store.library()?.also { Bridge.library = it }

  /** asks the library, and once more with a new token when the server no longer takes the old one */
  private fun <T> withLibrary(work: (Library) -> T): T? {
    val library = library() ?: return null
    return try {
      work(library)
    } catch (e: AuthenticationException) {
      renew(library)
      library()?.let(work)
    }
  }

  private fun renew(library: Library) {
    store.renew(library)
    if (Bridge.library == library) {
      Bridge.library = null
    }
  }

  /** lets the app that browses load the covers, which the [CoverProvider] keeps to itself */
  private fun grantCovers(browser: MediaSession.ControllerInfo, items: List<MediaItem>) {
    items.mapNotNull { it.mediaMetadata.artworkUri?.takeIf { uri -> uri.scheme == "content" } }.forEach {
      grantUriPermission(browser.packageName, it, Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
  }

  override fun onCreate() {
    super.onCreate()
    store = Store(this)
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
    local.addListener(RememberLast(local))
    local.addListener(RenewOnAuthenticationError(local))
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
    val player = CastPlayer(context, CastItems())
    player.setSessionAvailabilityListener(object : SessionAvailabilityListener {
      override fun onCastSessionAvailable() = switchTo(player, local)

      override fun onCastSessionUnavailable() = switchTo(local, player)
    })
    cast = player
    player.addListener(RememberLast(player))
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

  /** keeps the song that plays and where, for the media card after a restart */
  private inner class RememberLast(private val player: Player) : Player.Listener {
    override fun onEvents(player: Player, events: Player.Events) {
      if (events.containsAny(Player.EVENT_IS_PLAYING_CHANGED, Player.EVENT_MEDIA_ITEM_TRANSITION, Player.EVENT_POSITION_DISCONTINUITY)) {
        songId(this.player.currentMediaItem)?.let { store.saveLast(it, this.player.currentPosition) }
      }
    }
  }

  /** gets a new token when the server no longer takes the one a song was loaded with, and tries again */
  private inner class RenewOnAuthenticationError(private val player: Player) : Player.Listener {
    private var retried: String? = null

    override fun onPlayerError(error: PlaybackException) {
      val cause = error.cause as? HttpDataSource.InvalidResponseCodeException ?: return
      val item = player.currentMediaItem ?: return
      if (cause.responseCode != 401 || retried == item.mediaId) {
        return
      }
      retried = item.mediaId
      val library = Bridge.library ?: return
      background.execute {
        renew(library)
        library()
        ContextCompat.getMainExecutor(this@PlaybackService).execute { player.prepare() }
      }
    }

    override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
      retried = null
    }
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
    ): ListenableFuture<LibraryResult<MediaItem>> {
      val extras = Bundle().apply {
        putBoolean(SEARCH_SUPPORTED, true)
        putInt(CONTENT_STYLE_BROWSABLE, 2)
        putInt(CONTENT_STYLE_PLAYABLE, 1)
      }
      return Futures.immediateFuture(LibraryResult.ofItem(Library.root(), LibraryParams.Builder().setExtras(extras).build()))
    }

    override fun onGetChildren(
      session: MediaLibrarySession,
      browser: MediaSession.ControllerInfo,
      parentId: String,
      page: Int,
      pageSize: Int,
      params: LibraryParams?
    ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> = inBackground {
      val items = withLibrary { it.children(parentId) }
        ?: return@inBackground LibraryResult.ofError(SessionError.ERROR_SESSION_AUTHENTICATION_EXPIRED)
      val from = (page * pageSize).coerceAtMost(items.size)
      val shown = items.subList(from, (from + pageSize).coerceAtMost(items.size))
      grantCovers(browser, shown)
      LibraryResult.ofItemList(shown, params)
    }

    override fun onGetItem(
      session: MediaLibrarySession,
      browser: MediaSession.ControllerInfo,
      mediaId: String
    ): ListenableFuture<LibraryResult<MediaItem>> = inBackground {
      val song = mediaId.takeIf { it.startsWith("song:") }?.let { id -> withLibrary { it.song(id.removePrefix("song:")) } }
      if (song == null) {
        LibraryResult.ofError(SessionError.ERROR_BAD_VALUE)
      } else {
        grantCovers(browser, listOf(song))
        LibraryResult.ofItem(song, null)
      }
    }

    override fun onSearch(
      session: MediaLibrarySession,
      browser: MediaSession.ControllerInfo,
      query: String,
      params: LibraryParams?
    ): ListenableFuture<LibraryResult<Void>> = inBackground {
      val found = withLibrary { it.search(query) }.orEmpty()
      searches[query] = found
      session.notifySearchResultChanged(browser, query, found.size, params)
      LibraryResult.ofVoid()
    }

    override fun onGetSearchResult(
      session: MediaLibrarySession,
      browser: MediaSession.ControllerInfo,
      query: String,
      page: Int,
      pageSize: Int,
      params: LibraryParams?
    ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> = inBackground {
      val found = searches[query] ?: withLibrary { it.search(query) }.orEmpty()
      val from = (page * pageSize).coerceAtMost(found.size)
      val shown = found.subList(from, (from + pageSize).coerceAtMost(found.size))
      grantCovers(browser, shown)
      LibraryResult.ofItemList(shown, params)
    }

    override fun onSetMediaItems(
      mediaSession: MediaSession,
      controller: MediaSession.ControllerInfo,
      mediaItems: MutableList<MediaItem>,
      startIndex: Int,
      startPositionMs: Long
    ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> = inBackground {
      val single = mediaItems.singleOrNull()
      val album = single?.takeIf { it.mediaId.startsWith("song:") }?.let { picked ->
        withLibrary { library ->
          val song = library.song(picked.mediaId.removePrefix("song:"))
          library.albumOf(song)?.let(library::songs)
        }
      }
      val index = album?.indexOfFirst { it.mediaId == single.mediaId } ?: -1
      if (album != null && index >= 0) {
        MediaSession.MediaItemsWithStartPosition(album, index, startPositionMs)
      } else {
        MediaSession.MediaItemsWithStartPosition(mediaItems.flatMap(::playable), startIndex.coerceAtLeast(0), startPositionMs)
      }
    }

    override fun onAddMediaItems(
      mediaSession: MediaSession,
      controller: MediaSession.ControllerInfo,
      mediaItems: MutableList<MediaItem>
    ): ListenableFuture<MutableList<MediaItem>> = inBackground { mediaItems.flatMap(::playable).toMutableList() }

    override fun onPlaybackResumption(
      mediaSession: MediaSession,
      controller: MediaSession.ControllerInfo,
      isForPlayback: Boolean
    ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> = inBackground {
      val (song, position) = store.last() ?: throw IllegalStateException("nothing played yet")
      val item = withLibrary { it.song(song) } ?: throw IllegalStateException("not signed in")
      MediaSession.MediaItemsWithStartPosition(listOf(item), 0, position)
    }
  }

  /**
   * A controller hands over no URI, only what it asks for: the URI of an item, a song of the
   * library, or what a spoken request names.
   */
  private fun playable(item: MediaItem): List<MediaItem> {
    if (item.localConfiguration != null) {
      return listOf(item)
    }
    item.requestMetadata.mediaUri?.let { uri ->
      return listOf(item.buildUpon().setUri(uri).setMimeType(item.requestMetadata.extras?.getString("mimeType")).build())
    }
    item.requestMetadata.searchQuery?.let { query ->
      return withLibrary { it.songsFor(query) } ?: throw IllegalStateException("not signed in")
    }
    return listOf(withLibrary { it.song(item.mediaId.removePrefix("song:")) } ?: throw IllegalStateException("not signed in"))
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

  /** a song of the library, or the track of an item of the web player; a station has none */
  private fun songId(item: MediaItem?): String? =
    item?.mediaId?.takeIf { it.startsWith("song:") }?.removePrefix("song:")
      ?: item?.requestMetadata?.extras?.getString("trackId")

  private val searches = java.util.concurrent.ConcurrentHashMap<String, List<MediaItem>>()

  companion object {
    private const val SEARCH_SUPPORTED = "android.media.browse.SEARCH_SUPPORTED"
    private const val CONTENT_STYLE_BROWSABLE = "android.media.browse.CONTENT_STYLE_BROWSABLE_HINT"
    private const val CONTENT_STYLE_PLAYABLE = "android.media.browse.CONTENT_STYLE_PLAYABLE_HINT"
    private val NAVIGATION = intArrayOf(
      Player.COMMAND_SEEK_TO_NEXT,
      Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM,
      Player.COMMAND_SEEK_TO_PREVIOUS,
      Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
    )
  }
}
