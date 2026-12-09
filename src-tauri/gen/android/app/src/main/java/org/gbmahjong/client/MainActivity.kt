package org.gbmahjong.client

import android.os.Bundle
import android.os.Build
import android.content.pm.PackageManager
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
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
