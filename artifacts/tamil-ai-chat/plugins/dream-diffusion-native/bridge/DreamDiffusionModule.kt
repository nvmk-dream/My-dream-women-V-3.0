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

class DreamDiffusionModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "DreamDiffusionStudio"

  @ReactMethod
  fun openDreamDiffusion(promise: Promise) {
    launchDreamDiffusion(null, promise)
  }

  @ReactMethod
  fun openDreamDiffusionWithOptions(options: ReadableMap?, promise: Promise) {
    launchDreamDiffusion(options, promise)
  }

  private fun launchDreamDiffusion(options: ReadableMap?, promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "The app screen is not available.")
      return
    }
    activity.runOnUiThread {
      try {
        val intent = Intent(activity, com.dreamdiffusion.app.MainActivity::class.java)
        var copiedPrompt = false
        options?.let { map ->
          val prefs = activity.getSharedPreferences("character_prompt_bridge", Context.MODE_PRIVATE).edit()
          if (map.hasKey("prompt") && !map.isNull("prompt")) {
            val prompt = map.getString("prompt")?.trim().orEmpty()
            if (prompt.isNotEmpty()) {
              intent.putExtra("prompt", prompt)
              prefs.putString("last_prompt", prompt)
              val cm = activity.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
              cm?.setPrimaryClip(ClipData.newPlainText("Character Prompt", prompt))
              copiedPrompt = true
            }
          }
          if (map.hasKey("characterId") && !map.isNull("characterId")) {
            val cid = map.getString("characterId").orEmpty()
            intent.putExtra("character_id", cid)
            prefs.putString("last_character_id", cid)
          }
          if (map.hasKey("characterName") && !map.isNull("characterName")) {
            val name = map.getString("characterName").orEmpty()
            intent.putExtra("character_name", name)
            prefs.putString("last_character_name", name)
          }
          if (map.hasKey("faceUrl") && !map.isNull("faceUrl")) {
            val faceUrl = map.getString("faceUrl").orEmpty().trim()
            if (faceUrl.isNotEmpty()) {
              intent.putExtra("face_url", faceUrl)
              prefs.putString("last_face_url", faceUrl)
            }
          }
          val src = when {
            map.hasKey("sourceUrl") && !map.isNull("sourceUrl") -> map.getString("sourceUrl")
            map.hasKey("faceUrl") && !map.isNull("faceUrl") -> map.getString("faceUrl")
            map.hasKey("sampleUrl") && !map.isNull("sampleUrl") -> map.getString("sampleUrl")
            else -> null
          }.orEmpty().trim()
          if (src.isNotEmpty()) {
            intent.putExtra("dream_source_url", src)
            prefs.putString("last_source_url", src)
          }
          prefs.putLong("updated_at", System.currentTimeMillis()).apply()
        }
        if (copiedPrompt) {
          Toast.makeText(activity, "✨ Prompt & reference ready in Dream Diffusion!", Toast.LENGTH_SHORT).show()
        }
        activity.startActivity(intent)
        promise.resolve(true)
      } catch (error: Throwable) {
        promise.reject("DREAM_DIFFUSION_START", error.message ?: "Could not open Dream Diffusion.")
      }
    }
  }
}
