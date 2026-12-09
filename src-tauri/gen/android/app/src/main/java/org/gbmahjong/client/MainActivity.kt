package org.gbmahjong.client

import android.os.Bundle
import android.os.Build
import android.content.pm.PackageManager
import android.view.View
import androidx.activity.enableEdgeToEdge
import androidx.core.graphics.Insets
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // Older WebViews report zero CSS safe-area insets for edge-to-edge windows.
    val content = findViewById<View>(android.R.id.content)
    val protectedAreas = WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val area = insets.getInsets(protectedAreas)
      view.setPadding(area.left, area.top, area.right, area.bottom)
      WindowInsetsCompat.Builder(insets).setInsets(protectedAreas, Insets.NONE).build()
    }
    ViewCompat.requestApplyInsets(content)
    // The practice server can be hosted on a nearby PC. Android 17 gates LAN
    // sockets separately from Internet access. Let the user keep Internet-only access.
    val permission = "android.permission.ACCESS_LOCAL_NETWORK"
    val settings = getSharedPreferences("network", MODE_PRIVATE)
    if (Build.VERSION.SDK_INT >= 37 && checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED &&
        !settings.getBoolean("lan_prompted", false)) {
      settings.edit().putBoolean("lan_prompted", true).apply()
      requestPermissions(arrayOf(permission), 1)
    }
  }
}
