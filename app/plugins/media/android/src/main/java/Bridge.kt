package io.github.dschmidt.opencloud_music.media

/**
 * What the plugin in the activity and the playback service share. Both run in one process; the
 * service outlives the page, so everything here may be missing.
 */
object Bridge {
  /** the web player, which decides what comes next and before: shuffle, queue and repeat are its own */
  @Volatile var onCommand: ((String) -> Unit)? = null

  @Volatile var library: Library? = null
}
