package com.facefusion.mobile.onnx

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import ai.onnxruntime.TensorInfo
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PointF
import android.graphics.RectF
import android.media.FaceDetector
import java.nio.FloatBuffer
import kotlin.math.exp

object OnnxDetectors {
    private const val DET_SIZE = 640
    private val SCRFD_STRIDES = intArrayOf(8, 16, 32)
    private const val SCRFD_ANCHORS = 2

    fun detectFaces(
        ortEnv: OrtEnvironment,
        session: OrtSession?,
        bitmap: Bitmap,
        confThreshold: Float,
    ): List<OnnxFace> {
        if (session != null) {
            val isYolo = isYoloFaceSession(session)
            val onnxFaces = if (isYolo) {
                detectYoloFace(ortEnv, session, bitmap, confThreshold)
            } else {
                detectScrfd(ortEnv, session, bitmap, confThreshold)
            }
            if (onnxFaces.isNotEmpty()) return onnxFaces
            // Retry with lower threshold if user had strict score
            if (confThreshold > 0.25f) {
                val relaxed = if (isYolo) {
                    detectYoloFace(ortEnv, session, bitmap, 0.25f)
                } else {
                    detectScrfd(ortEnv, session, bitmap, 0.25f)
                }
                if (relaxed.isNotEmpty()) return relaxed
            }
        }
        return detectAndroidFallback(bitmap)
    }

    private fun isYoloFaceSession(session: OrtSession): Boolean {
        if (session.outputInfo.size == 1) return true
        val firstShape = (session.outputInfo.values.firstOrNull()?.info as? TensorInfo)?.shape
        return firstShape != null && firstShape.size == 3 &&
            (firstShape[1] == 20L || firstShape[2] == 20L)
    }

    private fun prepareLetterbox640(
        bitmap: Bitmap,
        zeroToOne: Boolean,
    ): Triple<FloatBuffer, Float, Pair<Float, Float>> {
        val origW = bitmap.width
        val origH = bitmap.height
        val scale = minOf(DET_SIZE.toFloat() / origW, DET_SIZE.toFloat() / origH)
        val newW = (origW * scale).toInt().coerceIn(1, DET_SIZE)
        val newH = (origH * scale).toInt().coerceIn(1, DET_SIZE)
        val padX = (DET_SIZE - newW) * 0.5f
        val padY = (DET_SIZE - newH) * 0.5f

        val canvasBmp = Bitmap.createBitmap(DET_SIZE, DET_SIZE, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(canvasBmp)
        canvas.drawColor(Color.BLACK)
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        canvas.drawBitmap(
            bitmap,
            null,
            RectF(padX, padY, padX + newW, padY + newH),
            paint,
        )

        val hw = DET_SIZE * DET_SIZE
        val px = IntArray(hw)
        canvasBmp.getPixels(px, 0, DET_SIZE, 0, 0, DET_SIZE, DET_SIZE)
        canvasBmp.recycle()

        val buf = FloatBuffer.allocate(3 * hw)
        if (zeroToOne) {
            for (i in 0 until hw) {
                val c = px[i]
                buf.put(i, ((c ushr 16) and 0xFF) / 255.0f)
                buf.put(hw + i, ((c ushr 8) and 0xFF) / 255.0f)
                buf.put(2 * hw + i, (c and 0xFF) / 255.0f)
            }
        } else {
            for (i in 0 until hw) {
                val c = px[i]
                buf.put(i, (((c ushr 16) and 0xFF) - 127.5f) / 128.0f)
                buf.put(hw + i, (((c ushr 8) and 0xFF) - 127.5f) / 128.0f)
                buf.put(2 * hw + i, ((c and 0xFF) - 127.5f) / 128.0f)
            }
        }
        buf.rewind()
        return Triple(buf, scale, padX to padY)
    }

    private fun detectScrfd(
        ortEnv: OrtEnvironment,
        session: OrtSession,
        bitmap: Bitmap,
        confThreshold: Float,
    ): List<OnnxFace> {
        val (buf, scale, pads) = prepareLetterbox640(bitmap, zeroToOne = false)
        val (padX, padY) = pads
        val origW = bitmap.width.toFloat()
        val origH = bitmap.height.toFloat()
        val inputName = session.inputNames.first()
        val shape = longArrayOf(1L, 3L, DET_SIZE.toLong(), DET_SIZE.toLong())

        val raw = mutableListOf<OnnxFace>()
        OnnxTensor.createTensor(ortEnv, buf, shape).use { tensor ->
            session.run(mapOf(inputName to tensor)).use { results ->
                val arrays = mutableListOf<FloatArray>()
                for (entry in results) {
                    val t = entry.value as? OnnxTensor ?: continue
                    val fb = t.floatBuffer
                    val arr = FloatArray(fb.remaining())
                    fb.get(arr)
                    arrays += arr
                }

                for (stride in SCRFD_STRIDES) {
                    val featW = DET_SIZE / stride
                    val featH = DET_SIZE / stride
                    val anchors = featW * featH * SCRFD_ANCHORS
                    val scores = arrays.firstOrNull { it.size == anchors } ?: continue
                    val bboxes = arrays.firstOrNull { it.size == anchors * 4 } ?: continue
                    val kps = arrays.firstOrNull { it.size == anchors * 10 }

                    var idx = 0
                    for (row in 0 until featH) {
                        val cy = row * stride.toFloat()
                        for (col in 0 until featW) {
                            val cx = col * stride.toFloat()
                            for (a in 0 until SCRFD_ANCHORS) {
                                var sc = scores[idx]
                                if (sc < 0f || sc > 1f) sc = 1f / (1f + exp(-sc))
                                if (sc >= confThreshold) {
                                    val bOff = idx * 4
                                    val l = bboxes[bOff] * stride
                                    val t = bboxes[bOff + 1] * stride
                                    val r = bboxes[bOff + 2] * stride
                                    val b = bboxes[bOff + 3] * stride
                                    val x1 = (((cx - l) - padX) / scale).coerceIn(0f, origW)
                                    val y1 = (((cy - t) - padY) / scale).coerceIn(0f, origH)
                                    val x2 = (((cx + r) - padX) / scale).coerceIn(0f, origW)
                                    val y2 = (((cy + b) - padY) / scale).coerceIn(0f, origH)
                                    if (x2 - x1 > 10f && y2 - y1 > 10f) {
                                        val box = RectF(x1, y1, x2, y2)
                                        val lm = if (kps != null) {
                                            val kOff = idx * 10
                                            List(5) { p ->
                                                val kx = (((cx + kps[kOff + p * 2] * stride) - padX) / scale)
                                                    .coerceIn(0f, origW)
                                                val ky = (((cy + kps[kOff + p * 2 + 1] * stride) - padY) / scale)
                                                    .coerceIn(0f, origH)
                                                PointF(kx, ky)
                                            }
                                        } else {
                                            geometricLandmarks(box)
                                        }
                                        raw += OnnxFace(box, sc, lm)
                                    }
                                }
                                idx++
                            }
                        }
                    }
                }
            }
        }
        return OnnxFaceMath.nms(raw, 0.40f)
    }

    private fun detectYoloFace(
        ortEnv: OrtEnvironment,
        session: OrtSession,
        bitmap: Bitmap,
        confThreshold: Float,
    ): List<OnnxFace> {
        val (buf, scale, pads) = prepareLetterbox640(bitmap, zeroToOne = true)
        val (padX, padY) = pads
        val origW = bitmap.width.toFloat()
        val origH = bitmap.height.toFloat()
        val inputName = session.inputNames.first()
        val shape = longArrayOf(1L, 3L, DET_SIZE.toLong(), DET_SIZE.toLong())

        val raw = mutableListOf<OnnxFace>()
        OnnxTensor.createTensor(ortEnv, buf, shape).use { tensor ->
            session.run(mapOf(inputName to tensor)).use { results ->
                val outT = results[0] as OnnxTensor
                val outShape = outT.info.shape
                val fb = outT.floatBuffer
                val data = FloatArray(fb.remaining())
                fb.get(data)

                val channelsFirst = outShape.size == 3 && outShape[1] <= 32L
                val numCh = (if (channelsFirst) outShape[1] else outShape.last()).toInt()
                val numAnchors = (if (channelsFirst) outShape[2] else outShape[1]).toInt()

                fun at(anchor: Int, ch: Int): Float =
                    if (channelsFirst) data[ch * numAnchors + anchor]
                    else data[anchor * numCh + ch]

                for (a in 0 until numAnchors) {
                    var sc = at(a, 4)
                    if (sc < 0f || sc > 1f) sc = 1f / (1f + exp(-sc))
                    if (sc < confThreshold) continue

                    val cx = at(a, 0)
                    val cy = at(a, 1)
                    val w = at(a, 2)
                    val h = at(a, 3)
                    val x1 = (((cx - w * 0.5f) - padX) / scale).coerceIn(0f, origW)
                    val y1 = (((cy - h * 0.5f) - padY) / scale).coerceIn(0f, origH)
                    val x2 = (((cx + w * 0.5f) - padX) / scale).coerceIn(0f, origW)
                    val y2 = (((cy + h * 0.5f) - padY) / scale).coerceIn(0f, origH)
                    if (x2 - x1 <= 10f || y2 - y1 <= 10f) continue

                    val box = RectF(x1, y1, x2, y2)
                    val lm = if (numCh >= 20) {
                        List(5) { p ->
                            val kx = ((at(a, 5 + p * 3) - padX) / scale).coerceIn(0f, origW)
                            val ky = ((at(a, 5 + p * 3 + 1) - padY) / scale).coerceIn(0f, origH)
                            PointF(kx, ky)
                        }
                    } else if (numCh >= 15) {
                        List(5) { p ->
                            val kx = ((at(a, 5 + p * 2) - padX) / scale).coerceIn(0f, origW)
                            val ky = ((at(a, 5 + p * 2 + 1) - padY) / scale).coerceIn(0f, origH)
                            PointF(kx, ky)
                        }
                    } else {
                        geometricLandmarks(box)
                    }
                    raw += OnnxFace(box, sc, lm)
                }
            }
        }
        return OnnxFaceMath.nms(raw, 0.40f)
    }

    private fun detectAndroidFallback(bitmap: Bitmap): List<OnnxFace> {
        val maxSide = 960
        val scale = minOf(1f, maxSide.toFloat() / maxOf(bitmap.width, bitmap.height))
        val rawW = (bitmap.width * scale).toInt().coerceAtLeast(16)
        val w = if (rawW % 2 == 0) rawW else rawW - 1
        val h = (bitmap.height * (w.toFloat() / bitmap.width)).toInt().coerceAtLeast(16)
        val rgb565 = Bitmap.createBitmap(w, h, Bitmap.Config.RGB_565)
        Canvas(rgb565).drawBitmap(bitmap, null, RectF(0f, 0f, w.toFloat(), h.toFloat()), null)

        val arr = arrayOfNulls<FaceDetector.Face>(8)
        val found = FaceDetector(w, h, 8).findFaces(rgb565, arr)
        rgb565.recycle()

        val invScale = bitmap.width.toFloat() / w.toFloat()
        val out = mutableListOf<OnnxFace>()
        val mid = PointF()
        for (i in 0 until found) {
            val f = arr[i] ?: continue
            f.getMidPoint(mid)
            val ed = f.eyesDistance() * invScale
            val mx = mid.x * invScale
            val my = mid.y * invScale
            val box = RectF(
                (mx - ed * 1.15f).coerceAtLeast(0f),
                (my - ed * 1.10f).coerceAtLeast(0f),
                (mx + ed * 1.15f).coerceAtMost(bitmap.width.toFloat()),
                (my + ed * 1.65f).coerceAtMost(bitmap.height.toFloat()),
            )
            val lm = listOf(
                PointF(mx - ed * 0.5f, my),
                PointF(mx + ed * 0.5f, my),
                PointF(mx, my + ed * 0.45f),
                PointF(mx - ed * 0.36f, my + ed * 0.92f),
                PointF(mx + ed * 0.36f, my + ed * 0.92f),
            )
            out += OnnxFace(box, f.confidence().coerceIn(0.4f, 0.99f), lm)
        }
        return out
    }

    private fun geometricLandmarks(b: RectF): List<PointF> {
        val w = b.width(); val h = b.height()
        return listOf(
            PointF(b.left + w * 0.32f, b.top + h * 0.36f),
            PointF(b.left + w * 0.68f, b.top + h * 0.36f),
            PointF(b.left + w * 0.50f, b.top + h * 0.57f),
            PointF(b.left + w * 0.35f, b.top + h * 0.77f),
            PointF(b.left + w * 0.65f, b.top + h * 0.77f),
        )
    }
}
