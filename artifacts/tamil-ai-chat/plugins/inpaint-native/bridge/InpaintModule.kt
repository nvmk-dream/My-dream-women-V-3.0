package com.smk1.tamilaichat

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.widget.Toast
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import java.io.File
import java.io.FileOutputStream
import kotlin.concurrent.thread
import kotlin.math.max
import kotlin.math.roundToInt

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
          if (map.hasKey("characterName") && !map.isNull("characterName")) {
            intent.putExtra("inpaint_character_name", map.getString("characterName"))
          }
          if (map.hasKey("sampleUrl") && !map.isNull("sampleUrl")) {
            intent.putExtra("inpaint_sample_url", map.getString("sampleUrl"))
          }
          if (map.hasKey("prompt") && !map.isNull("prompt")) {
            val prompt = map.getString("prompt")?.trim().orEmpty()
            if (prompt.isNotEmpty()) {
              intent.putExtra("inpaint_prompt", prompt)
              activity.getSharedPreferences("character_prompt_bridge", Context.MODE_PRIVATE)
                .edit()
                .putString("last_prompt", prompt)
                .putLong("updated_at", System.currentTimeMillis())
                .apply()
              val cm = activity.getSystemService(Context.CLIPBOARD_SERVICE) as? ClipboardManager
              cm?.setPrimaryClip(ClipData.newPlainText("Character Prompt", prompt))
              Toast.makeText(activity, "✨ Character prompt copied — ready to paste!", Toast.LENGTH_SHORT).show()
            }
          }
        }
        activity.startActivity(intent)
        promise.resolve(true)
      } catch (error: Throwable) {
        promise.reject("INPAINT_START", error.message ?: "Could not open Inpaint Studio.")
      }
    }
  }

  /**
   * Renders a square JPEG at [outSize]x[outSize] matching the crop preview box.
   * Supports zoom < 1.0 (padding margins with a soft blurred cover copy of the photo)
   * as well as zoom >= 1.0.
   */
  @ReactMethod
  fun renderSquareCrop(
    srcPath: String,
    destPath: String,
    leftRatio: Double,
    topRatio: Double,
    widthRatio: Double,
    heightRatio: Double,
    outSize: Int,
    blurBackground: Boolean,
    promise: Promise
  ) {
    thread(name = "avatar-square-crop") {
      var src: Bitmap? = null
      var out: Bitmap? = null
      var tiny: Bitmap? = null
      var blurred: Bitmap? = null
      try {
        val cleanSrc = srcPath.removePrefix("file://")
        val cleanDest = destPath.removePrefix("file://")
        val size = outSize.coerceIn(128, 2048)

        src = BitmapFactory.decodeFile(cleanSrc)
          ?: throw IllegalStateException("Could not decode image: $cleanSrc")

        out = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        canvas.drawColor(Color.parseColor("#0F172A"))

        val paint = Paint(Paint.FILTER_BITMAP_FLAG or Paint.ANTI_ALIAS_FLAG)
        val hasMargin = leftRatio > 0.001 || topRatio > 0.001 ||
          (leftRatio + widthRatio) < 0.999 || (topRatio + heightRatio) < 0.999

        if (blurBackground && hasMargin) {
          // Center-crop a square slice of the source, downscale tiny, upscale smoothly for soft blur
          val side = minOf(src.width, src.height).coerceAtLeast(1)
          val sx = ((src.width - side) / 2f).roundToInt()
          val sy = ((src.height - side) / 2f).roundToInt()
          val tinySize = 24
          tiny = Bitmap.createBitmap(tinySize, tinySize, Bitmap.Config.ARGB_8888)
          val tc = Canvas(tiny)
          tc.drawBitmap(src, Rect(sx, sy, sx + side, sy + side), Rect(0, 0, tinySize, tinySize), paint)
          blurred = Bitmap.createScaledBitmap(tiny, size, size, true)
          canvas.drawBitmap(blurred, 0f, 0f, paint)
          canvas.drawColor(Color.argb(72, 15, 23, 42))
        }

        val dstRect = RectF(
          (leftRatio * size).toFloat(),
          (topRatio * size).toFloat(),
          ((leftRatio + widthRatio) * size).toFloat(),
          ((topRatio + heightRatio) * size).toFloat()
        )
        canvas.drawBitmap(src, null, dstRect, paint)

        val outFile = File(cleanDest)
        outFile.parentFile?.mkdirs()
        FileOutputStream(outFile).use { fos ->
          out.compress(Bitmap.CompressFormat.JPEG, 92, fos)
        }
        promise.resolve("file://${outFile.absolutePath}")
      } catch (e: Throwable) {
        promise.reject("CROP_RENDER_ERR", e.message ?: "Square crop failed", e)
      } finally {
        try { tiny?.recycle() } catch (_: Throwable) {}
        try { blurred?.recycle() } catch (_: Throwable) {}
        try { src?.recycle() } catch (_: Throwable) {}
        try { out?.recycle() } catch (_: Throwable) {}
      }
    }
  }
}
