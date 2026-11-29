package com.facefusion.mobile.onnx

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.PointF
import android.graphics.RectF
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

data class OnnxFace(
    val box: RectF,
    val score: Float,
    val landmarks5: List<PointF>,
)

object OnnxFaceMath {
    private val ARCFACE_DST_112 = arrayOf(
        PointF(38.2946f, 51.6963f),
        PointF(73.5318f, 51.5014f),
        PointF(56.0252f, 71.7366f),
        PointF(41.5493f, 92.3655f),
        PointF(70.7299f, 92.2041f),
    )

    fun referenceTemplate(imageSize: Int): Array<PointF> {
        val ratio: Float
        val diffX: Float
        if (imageSize % 112 == 0) {
            ratio = imageSize / 112.0f
            diffX = 0.0f
        } else {
            ratio = imageSize / 128.0f
            diffX = 8.0f * ratio
        }
        return Array(5) { i ->
            PointF(ARCFACE_DST_112[i].x * ratio + diffX, ARCFACE_DST_112[i].y * ratio)
        }
    }

    fun estimateNorm(srcPoints: List<PointF>, imageSize: Int): FloatArray {
        val dstPoints = referenceTemplate(imageSize)
        val n = 5
        var sx = 0f; var sy = 0f; var dx = 0f; var dy = 0f
        for (i in 0 until n) {
            sx += srcPoints[i].x; sy += srcPoints[i].y
            dx += dstPoints[i].x; dy += dstPoints[i].y
        }
        sx /= n; sy /= n; dx /= n; dy /= n
        var numA = 0f; var numB = 0f; var denom = 0f
        for (i in 0 until n) {
            val u = srcPoints[i].x - sx
            val v = srcPoints[i].y - sy
            val xp = dstPoints[i].x - dx
            val yp = dstPoints[i].y - dy
            numA += u * xp + v * yp
            numB += u * yp - v * xp
            denom += u * u + v * v
        }
        if (denom < 1e-6f) return floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f)
        val a = numA / denom
        val b = numB / denom
        val tx = dx - (a * sx - b * sy)
        val ty = dy - (b * sx + a * sy)
        return floatArrayOf(a, -b, tx, b, a, ty)
    }

    fun invertAffine2x3(m: FloatArray): FloatArray {
        val det = m[0] * m[4] - m[1] * m[3]
        if (abs(det) < 1e-8f) return floatArrayOf(1f, 0f, 0f, 0f, 1f, 0f)
        val inv = 1.0f / det
        val i00 = m[4] * inv
        val i01 = -m[1] * inv
        val i10 = -m[3] * inv
        val i11 = m[0] * inv
        val i02 = -(i00 * m[2] + i01 * m[5])
        val i12 = -(i10 * m[2] + i11 * m[5])
        return floatArrayOf(i00, i01, i02, i10, i11, i12)
    }

    fun warpAffineCrop(src: Bitmap, m: FloatArray, dstSize: Int): Bitmap {
        val out = Bitmap.createBitmap(dstSize, dstSize, Bitmap.Config.ARGB_8888)
        val canvas = Canvas(out)
        val matrix = Matrix().apply {
            setValues(floatArrayOf(m[0], m[1], m[2], m[3], m[4], m[5], 0f, 0f, 1f))
        }
        val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        canvas.drawBitmap(src, matrix, paint)
        return out
    }

    fun l2Normalize(v: FloatArray): FloatArray {
        var sq = 0.0
        for (x in v) sq += (x * x).toDouble()
        val n = sqrt(sq).toFloat().coerceAtLeast(1e-12f)
        return FloatArray(v.size) { v[it] / n }
    }

    fun pasteBackFeathered(
        targetPixels: IntArray,
        targetW: Int,
        targetH: Int,
        swappedCrop: Bitmap,
        forwardMatrix: FloatArray,
        maskBlur: Float,
        maskPadding: List<Int>,
    ) {
        val cropW = swappedCrop.width
        val cropH = swappedCrop.height
        val cropPx = IntArray(cropW * cropH)
        swappedCrop.getPixels(cropPx, 0, cropW, 0, 0, cropW, cropH)

        val inv = invertAffine2x3(forwardMatrix)
        // Compute tight bounding box on target image from crop corners
        val corners = arrayOf(
            0f to 0f,
            (cropW - 1).toFloat() to 0f,
            0f to (cropH - 1).toFloat(),
            (cropW - 1).toFloat() to (cropH - 1).toFloat(),
        )
        var minX = targetW; var minY = targetH; var maxX = -1; var maxY = -1
        for ((cx, cy) in corners) {
            val tx = inv[0] * cx + inv[1] * cy + inv[2]
            val ty = inv[3] * cx + inv[4] * cy + inv[5]
            minX = min(minX, tx.toInt() - 2)
            minY = min(minY, ty.toInt() - 2)
            maxX = max(maxX, tx.toInt() + 2)
            maxY = max(maxY, ty.toInt() + 2)
        }
        val x0 = minX.coerceIn(0, targetW - 1)
        val y0 = minY.coerceIn(0, targetH - 1)
        val x1 = maxX.coerceIn(0, targetW - 1)
        val y1 = maxY.coerceIn(0, targetH - 1)

        val padTop = (maskPadding.getOrNull(0) ?: 0).coerceIn(0, 45) / 100f
        val padRight = (maskPadding.getOrNull(1) ?: 0).coerceIn(0, 45) / 100f
        val padBottom = (maskPadding.getOrNull(2) ?: 0).coerceIn(0, 45) / 100f
        val padLeft = (maskPadding.getOrNull(3) ?: 0).coerceIn(0, 45) / 100f
        val feather = (0.12f + maskBlur.coerceIn(0f, 1f) * 0.45f)

        val f0 = forwardMatrix[0]; val f1 = forwardMatrix[1]; val f2 = forwardMatrix[2]
        val f3 = forwardMatrix[3]; val f4 = forwardMatrix[4]; val f5 = forwardMatrix[5]

        val minU = cropW * (0.04f + padLeft)
        val maxU = cropW * (0.96f - padRight)
        val minV = cropH * (0.04f + padTop)
        val maxV = cropH * (0.96f - padBottom)
        val midU = (minU + maxU) * 0.5f
        val midV = (minV + maxV) * 0.5f
        val radU = ((maxU - minU) * 0.5f).coerceAtLeast(1f)
        val radV = ((maxV - minV) * 0.5f).coerceAtLeast(1f)

        for (y in y0..y1) {
            val rowOff = y * targetW
            for (x in x0..x1) {
                val u = f0 * x + f1 * y + f2
                val v = f3 * x + f4 * y + f5
                if (u <= 0f || v <= 0f || u >= cropW - 1f || v >= cropH - 1f) continue

                // Elliptical + box feather mask inside crop coordinates
                val nu = abs(u - midU) / radU
                val nv = abs(v - midV) / radV
                val dist = sqrt(nu * nu + nv * nv)
                val edgeStart = (1.0f - feather).coerceIn(0.15f, 0.98f)
                val alpha = when {
                    dist >= 1.0f -> 0.0f
                    dist <= edgeStart -> 1.0f
                    else -> {
                        val t = (1.0f - dist) / (1.0f - edgeStart)
                        t * t * (3f - 2f * t)
                    }
                }
                if (alpha <= 0.005f) continue

                // Bilinear sample from swappedCrop
                val iu = u.toInt().coerceIn(0, cropW - 2)
                val iv = v.toInt().coerceIn(0, cropH - 2)
                val fu = u - iu
                val fv = v - iv
                val idx = iv * cropW + iu
                val c00 = cropPx[idx]
                val c10 = cropPx[idx + 1]
                val c01 = cropPx[idx + cropW]
                val c11 = cropPx[idx + cropW + 1]

                val w00 = (1f - fu) * (1f - fv)
                val w10 = fu * (1f - fv)
                val w01 = (1f - fu) * fv
                val w11 = fu * fv

                val sr = ((c00 ushr 16 and 0xFF) * w00 + (c10 ushr 16 and 0xFF) * w10 +
                    (c01 ushr 16 and 0xFF) * w01 + (c11 ushr 16 and 0xFF) * w11)
                val sg = ((c00 ushr 8 and 0xFF) * w00 + (c10 ushr 8 and 0xFF) * w10 +
                    (c01 ushr 8 and 0xFF) * w01 + (c11 ushr 8 and 0xFF) * w11)
                val sb = ((c00 and 0xFF) * w00 + (c10 and 0xFF) * w10 +
                    (c01 and 0xFF) * w01 + (c11 and 0xFF) * w11)

                val dstC = targetPixels[rowOff + x]
                val dr = (dstC ushr 16 and 0xFF).toFloat()
                val dg = (dstC ushr 8 and 0xFF).toFloat()
                val db = (dstC and 0xFF).toFloat()

                val invA = 1f - alpha
                val nr = (sr * alpha + dr * invA + 0.5f).toInt().coerceIn(0, 255)
                val ng = (sg * alpha + dg * invA + 0.5f).toInt().coerceIn(0, 255)
                val nb = (sb * alpha + db * invA + 0.5f).toInt().coerceIn(0, 255)
                targetPixels[rowOff + x] = (0xFF shl 24) or (nr shl 16) or (ng shl 8) or nb
            }
        }
    }

    fun nms(faces: List<OnnxFace>, iouThresh: Float): List<OnnxFace> {
        val sorted = faces.sortedByDescending { it.score }
        val kept = mutableListOf<OnnxFace>()
        val suppressed = BooleanArray(sorted.size)
        for (i in sorted.indices) {
            if (suppressed[i]) continue
            val a = sorted[i]
            kept += a
            for (j in i + 1 until sorted.size) {
                if (suppressed[j]) continue
                if (iou(a.box, sorted[j].box) > iouThresh) suppressed[j] = true
            }
        }
        return kept
    }

    private fun iou(a: RectF, b: RectF): Float {
        val ix1 = max(a.left, b.left)
        val iy1 = max(a.top, b.top)
        val ix2 = min(a.right, b.right)
        val iy2 = min(a.bottom, b.bottom)
        val inter = max(0f, ix2 - ix1) * max(0f, iy2 - iy1)
        val union = a.width() * a.height() + b.width() * b.height() - inter
        return if (union > 0f) inter / union else 0f
    }
}
