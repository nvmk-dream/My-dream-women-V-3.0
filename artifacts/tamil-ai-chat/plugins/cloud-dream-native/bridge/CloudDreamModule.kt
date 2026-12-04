package com.smk1.tamilaichat

import android.content.Intent
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod

class CloudDreamModule(private val reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  override fun getName(): String = "CloudDreamStudio"

  @ReactMethod
  fun openCloudDream(promise: Promise) {
    val activity = reactContext.currentActivity
    if (activity == null) {
      promise.reject("NO_ACTIVITY", "The app screen is not available.")
      return
    }
    activity.runOnUiThread {
      try {
        val intent = Intent(activity, com.nvmkdream.clouddreamstudio.MainActivity::class.java)
        activity.startActivity(intent)
        promise.resolve(true)
      } catch (error: Throwable) {
        promise.reject("CLOUD_DREAM_START", error.message ?: "Could not open Cloud Dream Studio.")
      }
    }
  }
}
