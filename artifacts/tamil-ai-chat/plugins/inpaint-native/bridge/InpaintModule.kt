package com.smk1.tamilaichat

import android.content.Intent
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap

class InpaintModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "InpaintStudio"

  @ReactMethod
  fun openInpaint(options: ReadableMap?, promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "The app screen is not available.")
      return
    }

    activity.runOnUiThread {
      try {
        val intent = Intent(activity, com.hcode91.stableandroid.MainActivity::class.java)
        options?.let { map ->
          if (map.hasKey("cloudApiBase") && !map.isNull("cloudApiBase")) {
            intent.putExtra("inpaint_cloud_api", map.getString("cloudApiBase"))
          }
          if (map.hasKey("customCharsJson") && !map.isNull("customCharsJson")) {
            intent.putExtra("inpaint_custom_chars_json", map.getString("customCharsJson"))
          }
          if (map.hasKey("photoStylesJson") && !map.isNull("photoStylesJson")) {
            intent.putExtra("inpaint_photo_styles_json", map.getString("photoStylesJson"))
          }
          if (map.hasKey("sourceUrl") && !map.isNull("sourceUrl")) {
            intent.putExtra("inpaint_source_url", map.getString("sourceUrl"))
          }
          if (map.hasKey("sourceUri") && !map.isNull("sourceUri")) {
            intent.putExtra("inpaint_source_uri", map.getString("sourceUri"))
          }
        }
        activity.startActivity(intent)
        promise.resolve(true)
      } catch (error: Throwable) {
        promise.reject("INPAINT_START", error.message ?: "Could not open Inpaint Studio.")
      }
    }
  }
}
