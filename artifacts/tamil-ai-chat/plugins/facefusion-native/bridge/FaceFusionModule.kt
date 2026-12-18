package com.smk1.tamilaichat

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.widget.Toast
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap

class FaceFusionModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "FaceFusionStudio"

  @ReactMethod
  fun openFaceFusion(promise: Promise) {
    launchFaceFusion(null, promise)
  }

  @ReactMethod
  fun openFaceFusionWithOptions(options: ReadableMap?, promise: Promise) {
    launchFaceFusion(options, promise)
  }

  private fun launchFaceFusion(options: ReadableMap?, promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "The app screen is not available.")
      return
    }
    activity.runOnUiThread {
      try {
        val intent = Intent(activity, com.facefusion.mobile.MainActivity::class.java).apply {
          addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
        }
        var charLabel = ""
        options?.let { map ->
          val prefs = activity.getSharedPreferences("character_prompt_bridge", Context.MODE_PRIVATE).edit()
          if (map.hasKey("sourceUrl") && !map.isNull("sourceUrl")) {
            val src = map.getString("sourceUrl").orEmpty()
            intent.putExtra("ff_source_url", src)
            prefs.putString("ff_source_url", src)
          }
          if (map.hasKey("targetUrl") && !map.isNull("targetUrl")) {
            val target = map.getString("targetUrl").orEmpty()
            intent.putExtra("ff_target_url", target)
            prefs.putString("ff_target_url", target)
          }
          if (map.hasKey("characterName") && !map.isNull("characterName")) {
            charLabel = map.getString("characterName").orEmpty()
            intent.putExtra("ff_character_name", charLabel)
            prefs.putString("last_character_name", charLabel)
          }
          if (map.hasKey("prompt") && !map.isNull("prompt")) {
            val prompt = map.getString("prompt")?.trim().orEmpty()
            if (prompt.isNotEmpty()) {
              intent.putExtra("ff_prompt", prompt)
              prefs.putString("last_prompt", prompt)
              val cm = activity.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
              cm?.setPrimaryClip(ClipData.newPlainText("Character Prompt", prompt))
            }
          }
          prefs.putLong("updated_at", System.currentTimeMillis()).apply()
        }
        if (charLabel.isNotEmpty()) {
          Toast.makeText(activity, "🔄 $charLabel Face Swap ready!", Toast.LENGTH_SHORT).show()
        }
        activity.startActivity(intent)
        promise.resolve(true)
      } catch (error: Throwable) {
        promise.reject("FACEFUSION_START", error.message ?: "Could not open FaceFusion Studio.")
      }
    }
  }

  @ReactMethod
  fun consumeCloudSyncTracks(promise: Promise) {
    try {
      val json = com.facefusion.mobile.cloud.AiGirlsCloudRepository.consumePendingSyncTracks(reactContext)
      promise.resolve(json)
    } catch (error: Throwable) {
      promise.resolve("[]")
    }
  }
}
