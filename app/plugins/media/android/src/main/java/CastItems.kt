package io.github.dschmidt.opencloud_music.media

import android.net.Uri
import androidx.media3.cast.DefaultMediaItemConverter
import androidx.media3.cast.MediaItemConverter
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import com.google.android.gms.cast.MediaQueueItem

/** hands a Cast device the cover URL of the server: it cannot read a content URI of the phone */
@UnstableApi
class CastItems : MediaItemConverter {
  private val default = DefaultMediaItemConverter()

  override fun toMediaQueueItem(mediaItem: MediaItem): MediaQueueItem {
    val cover = mediaItem.mediaMetadata.extras?.getString(REMOTE_COVER)?.let(Uri::parse)
    val item = mediaItem.buildUpon()
      .setMediaMetadata(mediaItem.mediaMetadata.buildUpon().setArtworkUri(cover).build())
      .build()
    return default.toMediaQueueItem(item)
  }

  override fun toMediaItem(mediaQueueItem: MediaQueueItem): MediaItem = default.toMediaItem(mediaQueueItem)
}
