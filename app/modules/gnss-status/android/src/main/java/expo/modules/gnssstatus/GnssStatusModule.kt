package expo.modules.gnssstatus

import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.GnssStatus
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Lee los satélites GNSS que ve el teléfono (visibles, en uso, señal y constelaciones).
// Para que el chip GPS entregue datos pide posiciones al proveedor GPS mientras esté activo (start/stop).
class GnssStatusModule : Module() {
  private val handler = Handler(Looper.getMainLooper())
  private var running = false
  private var last: Map<String, Any?>? = null
  private var lastAccuracy: Double? = null
  private var lastFixAt: Long = 0L

  private val lm: LocationManager?
    get() = appContext.reactContext?.getSystemService(Context.LOCATION_SERVICE) as? LocationManager

  private fun hasPermission(): Boolean {
    val ctx = appContext.reactContext ?: return false
    return ctx.checkSelfPermission(android.Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
  }

  private fun constellationKey(t: Int): String = when (t) {
    GnssStatus.CONSTELLATION_GPS -> "gps"
    GnssStatus.CONSTELLATION_GLONASS -> "glonass"
    GnssStatus.CONSTELLATION_GALILEO -> "galileo"
    GnssStatus.CONSTELLATION_BEIDOU -> "beidou"
    GnssStatus.CONSTELLATION_QZSS -> "qzss"
    GnssStatus.CONSTELLATION_SBAS -> "sbas"
    else -> "otros"
  }

  private val callback = object : GnssStatus.Callback() {
    override fun onSatelliteStatusChanged(status: GnssStatus) {
      var used = 0
      var cn0Sum = 0.0
      val visibleBy = HashMap<String, Int>()
      val usedBy = HashMap<String, Int>()
      for (i in 0 until status.satelliteCount) {
        val k = constellationKey(status.getConstellationType(i))
        visibleBy[k] = (visibleBy[k] ?: 0) + 1
        if (status.usedInFix(i)) {
          used++
          cn0Sum += status.getCn0DbHz(i).toDouble()
          usedBy[k] = (usedBy[k] ?: 0) + 1
        }
      }
      last = mapOf(
        "visible" to status.satelliteCount,
        "used" to used,
        "avgCn0" to (if (used > 0) cn0Sum / used else null),
        "visibleBy" to visibleBy,
        "usedBy" to usedBy,
        "at" to System.currentTimeMillis()
      )
    }

    override fun onStopped() {
      last = null
    }
  }

  private val listener = object : LocationListener {
    override fun onLocationChanged(location: Location) {
      lastAccuracy = if (location.hasAccuracy()) location.accuracy.toDouble() else null
      lastFixAt = System.currentTimeMillis()
    }
    @Deprecated("Requerido por API < 29")
    override fun onStatusChanged(provider: String?, status: Int, extras: Bundle?) {}
    override fun onProviderEnabled(provider: String) {}
    override fun onProviderDisabled(provider: String) {}
  }

  @SuppressLint("MissingPermission")
  private fun startInternal(): Boolean {
    if (running) return true
    val m = lm ?: return false
    if (!hasPermission()) return false
    return try {
      m.registerGnssStatusCallback(callback, handler)
      if (m.isProviderEnabled(LocationManager.GPS_PROVIDER)) {
        m.requestLocationUpdates(LocationManager.GPS_PROVIDER, 2000L, 0f, listener, Looper.getMainLooper())
      }
      running = true
      true
    } catch (e: Exception) {
      false
    }
  }

  private fun stopInternal() {
    val m = lm
    try { m?.unregisterGnssStatusCallback(callback) } catch (e: Exception) {}
    try { m?.removeUpdates(listener) } catch (e: Exception) {}
    running = false
  }

  override fun definition() = ModuleDefinition {
    Name("GnssStatus")

    Function("start") {
      var ok = false
      val latch = java.util.concurrent.CountDownLatch(1)
      if (Looper.myLooper() == Looper.getMainLooper()) {
        ok = startInternal()
      } else {
        handler.post { ok = startInternal(); latch.countDown() }
        latch.await(2, java.util.concurrent.TimeUnit.SECONDS)
      }
      ok
    }

    Function("stop") {
      handler.post { stopInternal() }
      true
    }

    Function("getLast") {
      val m = lm
      val gpsOn = try { m?.isProviderEnabled(LocationManager.GPS_PROVIDER) ?: false } catch (e: Exception) { false }
      val base = HashMap<String, Any?>()
      last?.let { base.putAll(it) }
      base["running"] = running
      base["gpsEnabled"] = gpsOn
      base["permission"] = hasPermission()
      base["accuracy"] = lastAccuracy
      base["fixAgeMs"] = if (lastFixAt > 0) System.currentTimeMillis() - lastFixAt else null
      base
    }

    OnDestroy {
      handler.post { stopInternal() }
    }
  }
}
