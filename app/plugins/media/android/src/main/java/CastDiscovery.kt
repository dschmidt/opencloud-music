package io.github.dschmidt.opencloud_music.media

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.Executors
import java.util.concurrent.Semaphore
import java.util.concurrent.TimeUnit
import org.json.JSONObject

private const val SERVICE = "_googlecast._tcp"

/**
 * Finds the Cast devices of the network for the shell, which may not ask the network itself on
 * Android. The shell at [origin] hears of every device that comes and goes.
 */
class CastDiscovery(context: Context, private val origin: String) {
  private val nsd = context.getSystemService(Context.NSD_SERVICE) as NsdManager
  private val background = Executors.newSingleThreadExecutor()
  /** Android resolves one service at a time */
  private val resolving = Semaphore(1)
  private val ids = ConcurrentHashMap<String, String>()
  private var listener: NsdManager.DiscoveryListener? = null

  fun start() {
    if (listener != null) {
      return
    }
    val discovery = object : NsdManager.DiscoveryListener {
      override fun onDiscoveryStarted(serviceType: String) {}

      override fun onDiscoveryStopped(serviceType: String) {}

      override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) {
        listener = null
      }

      override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}

      override fun onServiceFound(service: NsdServiceInfo) = resolve(service)

      override fun onServiceLost(service: NsdServiceInfo) {
        val id = ids.remove(service.serviceName) ?: return
        background.execute { send("DELETE", id, null) }
      }
    }
    listener = discovery
    nsd.discoverServices(SERVICE, NsdManager.PROTOCOL_DNS_SD, discovery)
  }

  fun stop() {
    listener?.let {
      try {
        nsd.stopServiceDiscovery(it)
      } catch (e: IllegalArgumentException) {
        // it never started
      }
    }
    listener = null
  }

  private fun resolve(service: NsdServiceInfo) = background.execute {
    if (!resolving.tryAcquire(5, TimeUnit.SECONDS)) {
      return@execute
    }
    @Suppress("DEPRECATION")
    nsd.resolveService(service, object : NsdManager.ResolveListener {
      override fun onResolveFailed(service: NsdServiceInfo, errorCode: Int) = resolving.release()

      override fun onServiceResolved(resolved: NsdServiceInfo) {
        resolving.release()
        background.execute { report(resolved) }
      }
    })
  }

  private fun report(service: NsdServiceInfo) {
    val text = { key: String -> service.attributes[key]?.toString(Charsets.UTF_8) }
    @Suppress("DEPRECATION")
    val host = service.host?.hostAddress ?: return
    val id = text("id") ?: return
    val name = text("fn") ?: return
    val address = if (host.contains(':')) "[$host]:${service.port}" else "$host:${service.port}"
    ids[service.serviceName] = id
    // the first bit of the capabilities says that the device shows video
    val audioOnly = text("ca")?.toIntOrNull()?.let { it and 1 == 0 } ?: false
    send(
      "PUT",
      id,
      JSONObject().put("name", name).put("model", text("md") ?: "").put("audioOnly", audioOnly).put("addr", address),
    )
  }

  private fun send(method: String, id: String, body: JSONObject?) {
    try {
      val url = URL("$origin/api/presentation/receivers/${URLEncoder.encode(id, "UTF-8")}")
      val connection = url.openConnection() as HttpURLConnection
      connection.requestMethod = method
      connection.connectTimeout = 2000
      connection.readTimeout = 2000
      if (body != null) {
        connection.doOutput = true
        connection.outputStream.use { it.write(body.toString().toByteArray()) }
      }
      connection.responseCode
      connection.disconnect()
    } catch (e: Exception) {
      // the shell is gone, as when the app closes
    }
  }
}
