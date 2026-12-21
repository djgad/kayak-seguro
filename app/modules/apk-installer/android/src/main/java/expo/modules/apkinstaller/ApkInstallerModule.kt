package expo.modules.apkinstaller

import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Abre el instalador del sistema con el APK descargado (content:// del FileProvider de expo-file-system).
class ApkInstallerModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ApkInstaller")

    Function("canRequestInstalls") {
      val ctx = appContext.reactContext ?: return@Function false
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) ctx.packageManager.canRequestPackageInstalls() else true
    }

    Function("openInstallSettings") {
      val ctx = appContext.reactContext ?: return@Function false
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return@Function false
      val i = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + ctx.packageName))
      i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      try { ctx.startActivity(i); true } catch (e: Exception) { false }
    }

    Function("install") { contentUri: String ->
      val ctx = appContext.reactContext ?: return@Function false
      if (!contentUri.startsWith("content://")) return@Function false
      val i = Intent(Intent.ACTION_VIEW)
      i.setDataAndType(Uri.parse(contentUri), "application/vnd.android.package-archive")
      i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      try { ctx.startActivity(i); true } catch (e: Exception) { false }
    }
  }
}
