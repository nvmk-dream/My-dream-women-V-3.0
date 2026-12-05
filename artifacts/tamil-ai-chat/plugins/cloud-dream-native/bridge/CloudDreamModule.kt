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

class CloudDreamModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "CloudDreamStudio"

  @ReactMethod
  fun openCloudDream(promise: Promise) {
    launchCloudDream(null, promise)
  }

  @ReactMethod
  fun openCloudDreamWithOptions(options: ReadableMap?, promise: Promise) {
    launchCloudDream(options, promise)
  }

  private fun launchCloudDream(options: ReadableMap?, promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "The app screen is not available.")
      return
    }
    activity.runOnUiThread {
      try {
        val intent = Intent(activity, com.nvmkdream.clouddreamstudio.MainActivity::class.java)
        var copiedPrompt = false
        options?.let { map ->
          val prefs = activity.getSharedPreferences("character_prompt_bridge", Context.MODE_PRIVATE).edit()
          if (map.hasKey("prompt") && !map.isNull("prompt")) {
            val prompt = map.getString("prompt")?.trim().orEmpty()
            if (prompt.isNotEmpty()) {
              intent.putExtra("cloud_dream_prompt", prompt)
              prefs.putString("last_prompt", prompt)
              val cm = activity.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
              cm?.setPrimaryClip(ClipData.newPlainText("Character Prompt", prompt))
              copiedPrompt = true
            }
          }
          if (map.hasKey("characterName") && !map.isNull("characterName")) {
            val name = map.getString("characterName").orEmpty()
            intent.putExtra("cloud_dream_character_name", name)
            prefs.putString("last_character_name", name)
          }
          if (map.hasKey("sourceUrl") && !map.isNull("sourceUrl")) {
            val src = map.getString("sourceUrl").orEmpty()
            intent.putExtra("cloud_dream_source_url", src)
            prefs.putString("last_source_url", src)
          }
          if (map.hasKey("sampleUrl") && !map.isNull("sampleUrl")) {
            val sample = map.getString("sampleUrl").orEmpty()
            intent.putExtra("cloud_dream_sample_url", sample)
            prefs.putString("last_sample_url", sample)
          }
          if (map.hasKey("faceUrl") && !map.isNull("faceUrl")) {
            val face = map.getString("faceUrl").orEmpty()
            intent.putExtra("cloud_dream_face_url", face)
            prefs.putString("last_face_url", face)
          }
          if (map.hasKey("dressUrl") && !map.isNull("dressUrl")) {
            val dress = map.getString("dressUrl").orEmpty()
            intent.putExtra("cloud_dream_dress_url", dress)
            prefs.putString("last_dress_url", dress)
          }
          prefs.putLong("updated_at", System.currentTimeMillis()).apply()
        }
        if (copiedPrompt) {
          Toast.makeText(activity, "✨ Prompt & samples loaded into Cloud Dream Studio!", Toast.LENGTH_SHORT).show()
        }
        activity.startActivity(intent)
        promise.resolve(true)
      } catch (error: Throwable) {
        promise.reject("CLOUD_DREAM_START", error.message ?: "Could not open Cloud Dream Studio.")
      }
    }
  }
}
