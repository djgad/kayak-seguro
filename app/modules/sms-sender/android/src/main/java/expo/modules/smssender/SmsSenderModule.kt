package expo.modules.smssender

import android.annotation.SuppressLint
import android.app.Activity
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.telephony.SmsManager
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

// Envía un SMS (de varias partes si hace falta) con SmsManager, sin abrir la app de mensajes.
// El resultado de cada parte llega por un PendingIntent (broadcast sólo para esta app).
class SmsSenderModule : Module() {
  private val handler = Handler(Looper.getMainLooper())
  private val seq = AtomicInteger(0)

  private val ctx: Context?
    get() = appContext.reactContext?.applicationContext

  private fun hasPermission(): Boolean {
    val c = ctx ?: return false
    return c.checkSelfPermission(android.Manifest.permission.SEND_SMS) == PackageManager.PERMISSION_GRANTED
  }

  private fun isSupported(): Boolean {
    val c = ctx ?: return false
    return try { c.packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY) } catch (e: Exception) { false }
  }

  @Suppress("DEPRECATION")
  private fun smsManager(c: Context): SmsManager? =
    if (Build.VERSION.SDK_INT >= 31) c.getSystemService(SmsManager::class.java) else SmsManager.getDefault()

  private fun errorName(code: Int): String = when (code) {
    SmsManager.RESULT_ERROR_GENERIC_FAILURE -> "generic_failure"
    SmsManager.RESULT_ERROR_RADIO_OFF -> "radio_off"
    SmsManager.RESULT_ERROR_NULL_PDU -> "null_pdu"
    SmsManager.RESULT_ERROR_NO_SERVICE -> "no_service"
    SmsManager.RESULT_ERROR_LIMIT_EXCEEDED -> "limit_exceeded"
    else -> "code_$code"
  }

  private fun result(ok: Boolean, error: String?, parts: Int, sentParts: Int, confirmed: Boolean): Map<String, Any?> =
    mapOf("ok" to ok, "error" to error, "parts" to parts, "sentParts" to sentParts, "confirmed" to confirmed)

  @SuppressLint("UnspecifiedRegisterReceiverFlag", "MissingPermission")
  private fun sendInternal(phone: String, text: String, promise: Promise) {
    val c = ctx
    if (c == null) { promise.resolve(result(false, "no_context", 0, 0, false)); return }
    if (!hasPermission()) { promise.resolve(result(false, "permission", 0, 0, false)); return }
    if (phone.isBlank() || text.isEmpty()) { promise.resolve(result(false, "empty", 0, 0, false)); return }
    val sms = try { smsManager(c) } catch (e: Exception) { null }
    if (sms == null) { promise.resolve(result(false, "no_sms_manager", 0, 0, false)); return }
    val parts: ArrayList<String> = try { sms.divideMessage(text) } catch (e: Exception) { arrayListOf(text) }
    val total = if (parts.isEmpty()) 1 else parts.size
    val id = seq.incrementAndGet()
    val action = "${c.packageName}.KAYAK_SMS_SENT.$id.${System.currentTimeMillis()}"
    val done = AtomicBoolean(false)
    val okCount = AtomicInteger(0)
    val reported = AtomicInteger(0)
    var firstError: String? = null
    var receiver: BroadcastReceiver? = null

    fun finish(ok: Boolean, error: String?, confirmed: Boolean) {
      if (!done.compareAndSet(false, true)) return
      try { receiver?.let { c.unregisterReceiver(it) } } catch (e: Exception) {}
      promise.resolve(result(ok, error, total, okCount.get(), confirmed))
    }

    val r = object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        if (resultCode == Activity.RESULT_OK) okCount.incrementAndGet() else if (firstError == null) firstError = errorName(resultCode)
        if (reported.incrementAndGet() >= total) finish(okCount.get() >= total, firstError, true)
      }
    }
    receiver = r
    try {
      if (Build.VERSION.SDK_INT >= 33) c.registerReceiver(r, IntentFilter(action), Context.RECEIVER_NOT_EXPORTED)
      else c.registerReceiver(r, IntentFilter(action))
    } catch (e: Exception) {
      receiver = null // sin receptor igual se envía; sólo no se confirma
    }

    val flags = PendingIntent.FLAG_ONE_SHOT or PendingIntent.FLAG_IMMUTABLE
    val intents = ArrayList<PendingIntent>()
    for (i in 0 until total) {
      val req = ((id % 100000) * 16 + i) and 0x7fffffff
      intents.add(PendingIntent.getBroadcast(c, req, Intent(action).setPackage(c.packageName), flags))
    }
    try {
      if (total <= 1) sms.sendTextMessage(phone, null, text, intents[0], null)
      else sms.sendMultipartTextMessage(phone, null, parts, intents, null)
    } catch (e: Exception) {
      finish(false, "exception: ${e.message ?: e.javaClass.simpleName}", false)
      return
    }
    if (receiver == null) { finish(true, null, false); return }
    // Sin respuesta de la red en 60 s: Android ya lo tiene en cola; se informa como no confirmado.
    handler.postDelayed({ finish(firstError == null, firstError, false) }, 60000L)
  }

  override fun definition() = ModuleDefinition {
    Name("SmsSender")

    Function("isSupported") { isSupported() }

    Function("hasPermission") { hasPermission() }

    AsyncFunction("send") { phone: String, text: String, promise: Promise ->
      try {
        sendInternal(phone, text, promise)
      } catch (e: Exception) {
        promise.resolve(result(false, "exception: ${e.message ?: e.javaClass.simpleName}", 0, 0, false))
      }
    }
  }
}
