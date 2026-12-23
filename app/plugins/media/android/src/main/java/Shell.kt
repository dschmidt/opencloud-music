package io.github.dschmidt.opencloud_music.media

import android.content.Context
import java.io.File

/** the shell of the app, in Go: it translates an OpenCloud to Subsonic */
object Shell {
  private var origin: String? = null

  @JvmStatic
  private external fun start(web: String, music: String): String

  /** where the shell answers, started here when the page did not start one, as for Android Auto */
  @Synchronized
  fun origin(context: Context): String {
    origin?.let { return it }
    System.loadLibrary("musicshell")
    val web = File(context.cacheDir, "shell")
    val answer = start(web.path, File(web, "assets/apps/music").path)
    if (answer.startsWith("error: ")) {
      throw IllegalStateException(answer.removePrefix("error: "))
    }
    origin = answer
    return answer
  }
}
