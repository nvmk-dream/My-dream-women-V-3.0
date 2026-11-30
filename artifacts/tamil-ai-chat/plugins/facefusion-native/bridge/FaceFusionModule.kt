package com.smk1.tamilaichat

import android.content.Intent
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class FaceFusionModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {
  override fun getName(): String = "FaceFusionStudio"

  @ReactMethod
  fun openFaceFusion(promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "The app screen is not available.")
      return
    }
    activity.runOnUiThread {
      try {
        val intent = Intent(activity, com.facefusion.mobile.MainActivity::class.java)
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
