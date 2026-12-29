package io.github.dschmidt.opencloud_music.media

import android.accounts.Account
import android.accounts.AccountManager
import android.app.Activity
import android.content.ComponentName
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.webkit.WebView
import androidx.activity.result.ActivityResult
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.media3.common.DeviceInfo
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.session.MediaBrowser
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import androidx.mediarouter.app.MediaRouteChooserDialog
import androidx.mediarouter.app.MediaRouteControllerDialog
import androidx.mediarouter.media.MediaRouteSelector
import app.tauri.annotation.ActivityCallback
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import com.google.android.gms.cast.framework.CastContext

/** the accounts of the OpenCloud Android app and its test builds, see res/values/setup.xml there */
private val ACCOUNT_TYPES = arrayOf("eu.opencloud", "eu.opencloud.qa")

private const val LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK"

private fun accessToken(accountType: String) = "$accountType.oauth2.access_token"

@InvokeArg
class Item {
  var id: Long = 0
  var url: String = ""
  var mimeType: String? = null
  var title: String? = null
  var artist: String? = null
  var album: String? = null
  var coverUrl: String? = null
  /** the cover in the library, which the system gets as a content URI, without the credentials of [coverUrl] */
  var coverArt: String? = null
  var duration: Double? = null
  /** the song of the library behind the item, for the media card after a restart */
  var trackId: String? = null
}

@InvokeArg
class LoadArgs {
  var item: Item? = null
  var autoplay: Boolean = false
  var position: Double = 0.0
}

@InvokeArg
class NextArgs {
  var item: Item? = null
}

@InvokeArg
class SeekArgs {
  var position: Double = 0.0
}

@InvokeArg
class VolumeArgs {
  var volume: Double = 1.0
}

@InvokeArg
class LibraryArgs {
  var apiUrl: String? = null
  var serverUrl: String? = null
  var protocol: String? = null
  var username: String? = null
  var password: String? = null
  var token: String? = null
  var account: String? = null
  var accountType: String? = null
}

@InvokeArg
class BrowseArgs {
  var parentId: String = ""
  var play: String? = null
}

@InvokeArg
class AccountArgs {
  var account: String = ""
  var accountType: String = ""
  var token: String? = null
}

@UnstableApi
@TauriPlugin
class MediaPlugin(private val activity: Activity) : Plugin(activity) {
  private val main = Handler(Looper.getMainLooper())
  private var controller: MediaController? = null
  private val waiting = mutableListOf<(MediaController) -> Unit>()
  private var currentItem: Long? = null
  private var page: WebView? = null
  private var devices: CastDiscovery? = null
  private var isShown = false
  private var askedForNetwork = false

  /**
   * Since Android 16 an app needs a permission for the devices of the local network. Without it
   * the system would open a picker of its own for every search.
   */
  private fun mayUseLocalNetwork(): Boolean {
    if (Build.VERSION.SDK_INT < 36) {
      return true
    }
    if (ContextCompat.checkSelfPermission(activity, LOCAL_NETWORK) == PackageManager.PERMISSION_GRANTED) {
      return true
    }
    if (!askedForNetwork) {
      askedForNetwork = true
      ActivityCompat.requestPermissions(activity, arrayOf(LOCAL_NETWORK), 0)
    }
    return false
  }

  /** looks for Cast devices while the app is on the screen, once the page of the shell is there */
  private fun findDevices() {
    if (!isShown) {
      return
    }
    devices?.let { return it.start() }
    val url = page?.url?.let(Uri::parse)
    if (url?.scheme == "http" && url.host == "127.0.0.1" && mayUseLocalNetwork()) {
      devices = CastDiscovery(activity.applicationContext, "http://${url.authority}").also { it.start() }
    } else {
      main.postDelayed(::findDevices, 1000)
    }
  }

  override fun onResume() {
    isShown = true
    main.post(::findDevices)
  }

  override fun onPause() {
    isShown = false
    devices?.stop()
  }

  override fun load(webView: WebView) {
    page = webView
    isShown = true
    main.post(::findDevices)
    Bridge.onCommand = { command -> main.post { trigger("command", JSObject().put("command", command)) } }
    val token = SessionToken(activity, ComponentName(activity, PlaybackService::class.java))
    val future = MediaController.Builder(activity, token).buildAsync()
    future.addListener({
      val connected = future.get()
      controller = connected
      currentItem = itemId(connected.currentMediaItem)
      connected.addListener(Events(connected))
      waiting.forEach { it(connected) }
      waiting.clear()
    }, ContextCompat.getMainExecutor(activity))
  }

  override fun onDestroy() {
    devices?.stop()
    Bridge.onCommand = null
    controller?.release()
    controller = null
  }

  private fun withController(invoke: Invoke, action: (MediaController) -> Unit) {
    main.post {
      val run = { player: MediaController ->
        try {
          action(player)
        } catch (e: Exception) {
          invoke.reject(e.message)
        }
      }
      controller?.let(run) ?: waiting.add(run)
    }
  }

  @Command
  fun getState(invoke: Invoke) = withController(invoke) { invoke.resolve(state(it)) }

  @Command
  fun load(invoke: Invoke) {
    val args = invoke.parseArgs(LoadArgs::class.java)
    withController(invoke) { player ->
      val item = args.item
      currentItem = item?.id
      if (item == null) {
        player.stop()
        player.clearMediaItems()
      } else {
        player.setMediaItem(item.toMediaItem(CoverProvider.authority(activity)), (args.position * 1000).toLong())
        player.prepare()
        player.playWhenReady = args.autoplay
      }
      invoke.resolve()
    }
  }

  @Command
  fun setNext(invoke: Invoke) {
    val args = invoke.parseArgs(NextArgs::class.java)
    withController(invoke) { player ->
      if (player.mediaItemCount > 0) {
        val after = player.currentMediaItemIndex + 1
        if (player.mediaItemCount > after) {
          player.removeMediaItems(after, player.mediaItemCount)
        }
        args.item?.let { player.addMediaItem(it.toMediaItem(CoverProvider.authority(activity))) }
      }
      invoke.resolve()
    }
  }

  @Command
  fun play(invoke: Invoke) = withController(invoke) {
    if (it.playbackState == Player.STATE_IDLE) it.prepare()
    it.play()
    invoke.resolve()
  }

  @Command
  fun pause(invoke: Invoke) = withController(invoke) {
    it.pause()
    invoke.resolve()
  }

  @Command
  fun seek(invoke: Invoke) {
    val args = invoke.parseArgs(SeekArgs::class.java)
    withController(invoke) {
      it.seekTo((args.position * 1000).toLong())
      invoke.resolve()
    }
  }

  @Command
  fun setVolume(invoke: Invoke) {
    val args = invoke.parseArgs(VolumeArgs::class.java)
    withController(invoke) {
      it.volume = args.volume.toFloat()
      invoke.resolve()
    }
  }

  /** where the service finds the collection for Android Auto and the songs it plays from there */
  @Command
  fun setLibrary(invoke: Invoke) {
    val args = invoke.parseArgs(LibraryArgs::class.java)
    val apiUrl = args.apiUrl
    val username = args.username
    Bridge.library = if (apiUrl == null || username == null) null else Library(apiUrl, username, args.password, args.token, CoverProvider.authority(activity))
    val serverUrl = args.serverUrl
    Store(activity).save(
      if (serverUrl == null || username == null) {
        null
      } else {
        SavedSession(serverUrl, args.protocol ?: "subsonic", username, args.password, args.account, args.accountType)
      }
    )
    invoke.resolve()
  }

  /** the sign-in of the last visit, so that the app stays signed in */
  @Command
  fun getSavedSession(invoke: Invoke) {
    Thread {
      val saved = Store(activity).load()
      invoke.resolve(JSObject().put("session", saved?.toJson()))
    }.start()
  }

  @Command
  fun chooseAccount(invoke: Invoke) {
    val intent = AccountManager.newChooseAccountIntent(null, null, ACCOUNT_TYPES, null, null, null, null)
    startActivityForResult(invoke, intent, "accountChosen")
  }

  @ActivityCallback
  fun accountChosen(invoke: Invoke, result: ActivityResult) {
    val name = result.data?.getStringExtra(AccountManager.KEY_ACCOUNT_NAME)
    val type = result.data?.getStringExtra(AccountManager.KEY_ACCOUNT_TYPE)
    if (name == null || type == null) {
      invoke.reject("No account was chosen")
      return
    }
    invoke.resolve(
      JSObject()
        .put("account", name)
        .put("accountType", type)
        .put("username", name.substringBeforeLast('@'))
        .put("serverUrl", "https://" + name.substringAfterLast('@'))
    )
  }

  /** the OpenCloud app renews an expired access token by itself; Android asks the user once to allow it */
  @Command
  fun getAuthToken(invoke: Invoke) {
    val args = invoke.parseArgs(AccountArgs::class.java)
    AccountManager.get(activity).getAuthToken(
      Account(args.account, args.accountType),
      accessToken(args.accountType),
      null,
      activity,
      { future ->
        try {
          invoke.resolve(JSObject().put("token", future.result.getString(AccountManager.KEY_AUTHTOKEN)))
        } catch (e: Exception) {
          invoke.reject(e.message)
        }
      },
      main
    )
  }

  @Command
  fun invalidateAuthToken(invoke: Invoke) {
    val args = invoke.parseArgs(AccountArgs::class.java)
    AccountManager.get(activity).invalidateAuthToken(args.accountType, args.token)
    invoke.resolve()
  }

  /**
   * Browses the collection as Android Auto does, through a browser of the session, and plays a
   * song of it: a check of the library without a car.
   */
  @Command
  fun browse(invoke: Invoke) {
    val args = invoke.parseArgs(BrowseArgs::class.java)
    val token = SessionToken(activity, ComponentName(activity, PlaybackService::class.java))
    val future = MediaBrowser.Builder(activity, token).buildAsync()
    future.addListener({
      val browser = future.get()
      val play = args.play
      if (play != null) {
        browser.setMediaItem(MediaItem.Builder().setMediaId(play).build())
        browser.prepare()
        browser.play()
        invoke.resolve()
        browser.release()
        return@addListener
      }
      val children = browser.getChildren(args.parentId.ifEmpty { Library.ROOT }, 0, 100, null)
      children.addListener({
        try {
          val items = app.tauri.plugin.JSArray()
          children.get().value.orEmpty().forEach {
            items.put(JSObject().put("id", it.mediaId).put("title", it.mediaMetadata.title?.toString()))
          }
          invoke.resolve(JSObject().put("items", items).put("result", children.get().resultCode))
        } catch (e: Exception) {
          invoke.reject(e.message)
        } finally {
          browser.release()
        }
      }, ContextCompat.getMainExecutor(activity))
    }, ContextCompat.getMainExecutor(activity))
  }

  /** the picker of Android for Cast devices, or the dialog of the connected one */
  @Command
  fun chooseCastDevice(invoke: Invoke) {
    main.post {
      val cast = try {
        CastContext.getSharedInstance(activity)
      } catch (e: Exception) {
        invoke.reject("Google Cast is not available on this device")
        return@post
      }
      val dialog = if (cast.sessionManager.currentCastSession?.isConnected == true) {
        MediaRouteControllerDialog(activity)
      } else {
        MediaRouteChooserDialog(activity).apply { routeSelector = cast.mergedSelector ?: MediaRouteSelector.EMPTY }
      }
      dialog.show()
      invoke.resolve()
    }
  }

  private inner class Events(private val player: MediaController) : Player.Listener {
    override fun onEvents(player: Player, events: Player.Events) {
      trigger("state", state(this.player))
    }

    override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
      val previous = currentItem
      currentItem = itemId(mediaItem)
      if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO && previous != null) {
        trigger("ended", JSObject().put("itemId", previous))
      }
      if (player.currentMediaItemIndex > 0) {
        player.removeMediaItems(0, player.currentMediaItemIndex)
      }
    }

    override fun onPlaybackStateChanged(playbackState: Int) {
      if (playbackState == Player.STATE_ENDED) {
        currentItem?.let { trigger("ended", JSObject().put("itemId", it)) }
      }
    }

    override fun onPlayerError(error: PlaybackException) {
      val item = itemId(player.currentMediaItem) ?: return
      trigger(
        "error",
        JSObject().put("itemId", item).put("reason", reason(error)).put("message", error.message ?: error.errorCodeName)
      )
      if (player.hasNextMediaItem()) {
        player.seekTo(player.nextMediaItemIndex, 0)
        player.prepare()
        player.play()
      } else {
        player.stop()
        trigger("ended", JSObject().put("itemId", item))
      }
    }
  }

  private fun state(player: Player): JSObject {
    val remote = player.deviceInfo.playbackType == DeviceInfo.PLAYBACK_TYPE_REMOTE
    val state = JSObject()
      .put("isPlaying", player.playWhenReady && player.playbackState != Player.STATE_ENDED && player.mediaItemCount > 0)
      .put(
        "position",
        JSObject()
          .put("seconds", player.currentPosition / 1000.0)
          .put("at", System.currentTimeMillis())
          .put("rate", if (player.isPlaying) player.playbackParameters.speed.toDouble() else 0.0)
      )
      .put("volume", player.volume.toDouble())
      .put(
        "capabilities",
        JSObject()
          .put("seek", player.isCommandAvailable(Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM))
          .put("gapless", true)
          .put("volume", if (remote) "remote" else "system")
      )
    itemId(player.currentMediaItem)?.let { state.put("itemId", it) }
    if (player.hasNextMediaItem()) {
      itemId(player.getMediaItemAt(player.nextMediaItemIndex))?.let { state.put("nextItemId", it) }
    }
    if (remote) {
      castDeviceName()?.let { state.put("castDevice", it) }
    }
    return state
  }

  private fun castDeviceName(): String? =
    try {
      CastContext.getSharedInstance(activity).sessionManager.currentCastSession?.castDevice?.friendlyName
    } catch (e: Exception) {
      null
    }
}

private fun itemId(item: MediaItem?): Long? =
  item?.mediaId?.takeIf { it.startsWith(ITEM) }?.removePrefix(ITEM)?.toLongOrNull()

private fun reason(error: PlaybackException): String =
  when (error.errorCode) {
    PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS ->
      if ((error.cause as? androidx.media3.datasource.HttpDataSource.InvalidResponseCodeException)?.responseCode in listOf(401, 403)) "auth" else "network"
    PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED,
    PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT,
    PlaybackException.ERROR_CODE_IO_FILE_NOT_FOUND -> "network"
    PlaybackException.ERROR_CODE_PARSING_CONTAINER_UNSUPPORTED,
    PlaybackException.ERROR_CODE_PARSING_CONTAINER_MALFORMED,
    PlaybackException.ERROR_CODE_DECODING_FORMAT_UNSUPPORTED,
    PlaybackException.ERROR_CODE_DECODING_FAILED -> "format"
    else -> "other"
  }

private fun Item.toMediaItem(covers: String): MediaItem =
  MediaItem.Builder()
    .setMediaId(ITEM + id)
    .setUri(url)
    .setMimeType(mimeType)
    .setRequestMetadata(
      MediaItem.RequestMetadata.Builder()
        .setMediaUri(Uri.parse(url))
        .setExtras(Bundle().apply {
          putString("mimeType", mimeType)
          putString("trackId", trackId)
        })
        .build()
    )
    .setMediaMetadata(
      MediaMetadata.Builder()
        .setTitle(title)
        .setArtist(artist)
        .setAlbumTitle(album)
        .setArtworkUri(coverArt?.let { CoverProvider.uri(covers, it) } ?: coverUrl?.let(Uri::parse))
        .setDurationMs(duration?.let { (it * 1000).toLong() })
        .setExtras(Bundle().apply { putString(REMOTE_COVER, coverUrl) })
        .setIsBrowsable(false)
        .setIsPlayable(true)
        .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC)
        .build()
    )
    .build()
