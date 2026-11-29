package com.facefusion.mobile.onnx

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import ai.onnxruntime.TensorInfo
import android.content.Context
import android.graphics.Bitmap
import com.facefusion.mobile.SwapOptions
import java.io.File
import java.nio.FloatBuffer
import kotlin.math.abs

data class OnnxSwapResult(
    val bitmap: Bitmap? = null,
    val faces: Int = 0,
    val elapsedMs: Long = 0L,
    val modelLabel: String = "",
    val error: String? = null,
)

object OnnxSwapEngine {
    private const val ARCFACE_SIZE = 112
    private const val EMBEDDING_DIM = 512

    fun swapStill(
        ctx: Context,
        sourceBitmaps: List<Bitmap>,
        activeSourceIndex: Int,
        targetBitmap: Bitmap,
        opts: SwapOptions,
    ): OnnxSwapResult {
        val t0 = System.currentTimeMillis()
        val recFile = OnnxModelManager.fileFor(ctx, OnnxSlot.RECOGNIZER)
            ?: return OnnxSwapResult(error = "Upload w600k_r50.onnx (Recognizer) in Settings -> Models")
        val swapFile = OnnxModelManager.activeSwapperFile(ctx)
            ?: return OnnxSwapResult(error = "Upload inswapper_128.onnx or hyperswap_*.onnx in Settings -> Models")

        val detFile = OnnxModelManager.fileFor(ctx, OnnxSlot.DETECTOR)
        val enhFile = if (opts.faceEnhance) OnnxModelManager.fileFor(ctx, OnnxSlot.ENHANCER) else null

        val ortEnv = OnnxModelManager.ortEnv
        val detSession = detFile?.let { OnnxModelManager.getOrCreateSession(it) }
        val recSession = OnnxModelManager.getOrCreateSession(recFile)
            ?: return OnnxSwapResult(error = "Failed to load ${recFile.name}")
        val swapSession = OnnxModelManager.getOrCreateSession(swapFile)
            ?: return OnnxSwapResult(error = "Failed to load ${swapFile.name}")
        val enhSession = enhFile?.let { OnnxModelManager.getOrCreateSession(it) }

        val srcBitmap = sourceBitmaps.getOrNull(activeSourceIndex) ?: sourceBitmaps.firstOrNull()
            ?: return OnnxSwapResult(error = "No source face selected")

        val srcFaces = OnnxDetectors.detectFaces(ortEnv, detSession, srcBitmap, opts.detectorScore)
        val srcFace = srcFaces.maxByOrNull { it.box.width() * it.box.height() }
            ?: return OnnxSwapResult(error = "No face found in source photo")

        val tgtFacesRaw = OnnxDetectors.detectFaces(ortEnv, detSession, targetBitmap, opts.detectorScore)
        if (tgtFacesRaw.isEmpty()) {
            return OnnxSwapResult(faces = 0, elapsedMs = System.currentTimeMillis() - t0)
        }
        val tgtFaces = if (opts.largestOnly) {
            listOf(tgtFacesRaw.maxBy { it.box.width() * it.box.height() })
        } else {
            tgtFacesRaw
        }

        // Determine swapper input layout dynamically
        val (targetInputName, sourceInputName, cropSize) = inspectSwapperInputs(swapSession)
            ?: return OnnxSwapResult(error = "${swapFile.name} is not a recognized swapper ONNX graph")

        val isInswapper = cropSize == 128 || swapFile.name.lowercase().contains("inswapper")
        val emap = if (isInswapper) OnnxModelManager.extractEmap512(ctx, swapFile) else null

        // Extract source 512-D ArcFace identity vector
        val srcRawEmb = extractEmbedding(ortEnv, recSession, srcBitmap, srcFace)
        val srcNormEmb = OnnxFaceMath.l2Normalize(srcRawEmb)

        val outW = targetBitmap.width
        val outH = targetBitmap.height
        val composite = IntArray(outW * outH)
        targetBitmap.getPixels(composite, 0, outW, 0, 0, outW, outH)

        for (tgtFace in tgtFaces) {
            val blendedEmb = if (abs(opts.weight - 0.5f) > 0.02f) {
                val tgtNorm = OnnxFaceMath.l2Normalize(extractEmbedding(ortEnv, recSession, targetBitmap, tgtFace))
                val alpha = (opts.weight * 2f).coerceIn(0f, 1.5f)
                OnnxFaceMath.l2Normalize(FloatArray(EMBEDDING_DIM) { i ->
                    srcNormEmb[i] * alpha + tgtNorm[i] * (1f - alpha)
                })
            } else {
                srcNormEmb
            }

            val finalLatent = if (emap != null && emap.size == EMBEDDING_DIM * EMBEDDING_DIM) {
                val proj = FloatArray(EMBEDDING_DIM)
                for (col in 0 until EMBEDDING_DIM) {
                    var s = 0f
                    for (row in 0 until EMBEDDING_DIM) {
                        s += blendedEmb[row] * emap[row * EMBEDDING_DIM + col]
                    }
                    proj[col] = s
                }
                OnnxFaceMath.l2Normalize(proj)
            } else {
                blendedEmb
            }

            val forwardM = OnnxFaceMath.estimateNorm(tgtFace.landmarks5, cropSize)
            val alignedTarget = OnnxFaceMath.warpAffineCrop(targetBitmap, forwardM, cropSize)

            val swappedCrop = runSwapInference(
                ortEnv = ortEnv,
                session = swapSession,
                targetInputName = targetInputName,
                sourceInputName = sourceInputName,
                alignedTarget = alignedTarget,
                cropSize = cropSize,
                isHyperSwapStyle = !isInswapper,
                sourceLatent = finalLatent,
            )
            alignedTarget.recycle()

            val finalCrop = if (enhSession != null && opts.enhanceBlend > 0.01f) {
                val enhanced = runEnhancerInference(ortEnv, enhSession, swappedCrop, opts.enhanceBlend)
                swappedCrop.recycle()
                enhanced
            } else {
                swappedCrop
            }

            OnnxFaceMath.pasteBackFeathered(
                targetPixels = composite,
                targetW = outW,
                targetH = outH,
                swappedCrop = finalCrop,
                forwardMatrix = forwardM,
                maskBlur = opts.maskBlur,
                maskPadding = opts.maskPadding,
            )
            finalCrop.recycle()
        }

        val outBitmap = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888)
        outBitmap.setPixels(composite, 0, outW, 0, 0, outW, outH)
        return OnnxSwapResult(
            bitmap = outBitmap,
            faces = tgtFaces.size,
            elapsedMs = System.currentTimeMillis() - t0,
            modelLabel = swapFile.name,
        )
    }

    private fun extractEmbedding(
        ortEnv: OrtEnvironment,
        session: OrtSession,
        bitmap: Bitmap,
        face: OnnxFace,
    ): FloatArray {
        val m112 = OnnxFaceMath.estimateNorm(face.landmarks5, ARCFACE_SIZE)
        val aligned = OnnxFaceMath.warpAffineCrop(bitmap, m112, ARCFACE_SIZE)
        val hw = ARCFACE_SIZE * ARCFACE_SIZE
        val px = IntArray(hw)
        aligned.getPixels(px, 0, ARCFACE_SIZE, 0, 0, ARCFACE_SIZE, ARCFACE_SIZE)
        aligned.recycle()

        val buf = FloatBuffer.allocate(3 * hw)
        for (i in 0 until hw) {
            val c = px[i]
            buf.put(i, (((c ushr 16) and 0xFF) - 127.5f) / 127.5f)
            buf.put(hw + i, (((c ushr 8) and 0xFF) - 127.5f) / 127.5f)
            buf.put(2 * hw + i, ((c and 0xFF) - 127.5f) / 127.5f)
        }
        buf.rewind()

        val inputName = session.inputNames.first()
        val shape = longArrayOf(1L, 3L, ARCFACE_SIZE.toLong(), ARCFACE_SIZE.toLong())
        OnnxTensor.createTensor(ortEnv, buf, shape).use { t ->
            session.run(mapOf(inputName to t)).use { res ->
                val outT = res[0] as OnnxTensor
                val fb = outT.floatBuffer
                val out = FloatArray(EMBEDDING_DIM)
                fb.get(out, 0, minOf(fb.remaining(), EMBEDDING_DIM))
                return out
            }
        }
    }

    private fun inspectSwapperInputs(session: OrtSession): Triple<String, String, Int>? {
        var targetName: String? = null
        var sourceName: String? = null
        var cropSize = 256
        for ((name, info) in session.inputInfo) {
            val ti = info.info as? TensorInfo ?: continue
            val s = ti.shape
            if (s.size == 4 && s[1] == 3L) {
                targetName = name
                val h = s[2].toInt()
                if (h in 64..512) cropSize = h
            } else if (s.size == 2 && s.lastOrNull() == 512L) {
                sourceName = name
            }
        }
        if (targetName == null || sourceName == null) return null
        return Triple(targetName, sourceName, cropSize)
    }

    private fun runSwapInference(
        ortEnv: OrtEnvironment,
        session: OrtSession,
        targetInputName: String,
        sourceInputName: String,
        alignedTarget: Bitmap,
        cropSize: Int,
        isHyperSwapStyle: Boolean,
        sourceLatent: FloatArray,
    ): Bitmap {
        val hw = cropSize * cropSize
        val px = IntArray(hw)
        alignedTarget.getPixels(px, 0, cropSize, 0, 0, cropSize, cropSize)

        val tBuf = FloatBuffer.allocate(3 * hw)
        if (isHyperSwapStyle) {
            for (i in 0 until hw) {
                val c = px[i]
                tBuf.put(i, (((c ushr 16) and 0xFF) - 127.5f) / 127.5f)
                tBuf.put(hw + i, (((c ushr 8) and 0xFF) - 127.5f) / 127.5f)
                tBuf.put(2 * hw + i, ((c and 0xFF) - 127.5f) / 127.5f)
            }
        } else {
            for (i in 0 until hw) {
                val c = px[i]
                tBuf.put(i, ((c ushr 16) and 0xFF) / 255.0f)
                tBuf.put(hw + i, ((c ushr 8) and 0xFF) / 255.0f)
                tBuf.put(2 * hw + i, (c and 0xFF) / 255.0f)
            }
        }
        tBuf.rewind()

        val sBuf = FloatBuffer.wrap(sourceLatent)
        val tShape = longArrayOf(1L, 3L, cropSize.toLong(), cropSize.toLong())
        val sShape = longArrayOf(1L, EMBEDDING_DIM.toLong())

        OnnxTensor.createTensor(ortEnv, tBuf, tShape).use { tgtT ->
            OnnxTensor.createTensor(ortEnv, sBuf, sShape).use { srcT ->
                session.run(mapOf(targetInputName to tgtT, sourceInputName to srcT)).use { res ->
                    val outT = res[0] as OnnxTensor
                    val fb = outT.floatBuffer
                    val floats = FloatArray(minOf(fb.remaining(), 3 * hw))
                    fb.get(floats)
                    var minV = 0f
                    for (v in floats) if (v < minV) minV = v
                    val signedOut = isHyperSwapStyle || minV < -0.05f
                    val outPx = IntArray(hw)
                    if (signedOut) {
                        for (i in 0 until hw) {
                            val r = ((floats[i] * 0.5f + 0.5f).coerceIn(0f, 1f) * 255f + 0.5f).toInt().coerceIn(0, 255)
                            val g = ((floats[hw + i] * 0.5f + 0.5f).coerceIn(0f, 1f) * 255f + 0.5f).toInt().coerceIn(0, 255)
                            val b = ((floats[2 * hw + i] * 0.5f + 0.5f).coerceIn(0f, 1f) * 255f + 0.5f).toInt().coerceIn(0, 255)
                            outPx[i] = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
                        }
                    } else {
                        for (i in 0 until hw) {
                            val r = (floats[i].coerceIn(0f, 1f) * 255f + 0.5f).toInt().coerceIn(0, 255)
                            val g = (floats[hw + i].coerceIn(0f, 1f) * 255f + 0.5f).toInt().coerceIn(0, 255)
                            val b = (floats[2 * hw + i].coerceIn(0f, 1f) * 255f + 0.5f).toInt().coerceIn(0, 255)
                            outPx[i] = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
                        }
                    }
                    return Bitmap.createBitmap(cropSize, cropSize, Bitmap.Config.ARGB_8888).apply {
                        setPixels(outPx, 0, cropSize, 0, 0, cropSize, cropSize)
                    }
                }
            }
        }
    }

    private fun runEnhancerInference(
        ortEnv: OrtEnvironment,
        session: OrtSession,
        swappedCrop: Bitmap,
        blend: Float,
    ): Bitmap {
        val ti = session.inputInfo.values.firstOrNull()?.info as? TensorInfo
        val size = ti?.shape?.getOrNull(2)?.toInt()?.takeIf { it in 128..1024 } ?: 512
        val hw = size * size
        val up = Bitmap.createScaledBitmap(swappedCrop, size, size, true)
        val origPx = IntArray(hw)
        up.getPixels(origPx, 0, size, 0, 0, size, size)
        up.recycle()

        val buf = FloatBuffer.allocate(3 * hw)
        for (i in 0 until hw) {
            val c = origPx[i]
            buf.put(i, (((c ushr 16) and 0xFF) / 255f - 0.5f) / 0.5f)
            buf.put(hw + i, (((c ushr 8) and 0xFF) / 255f - 0.5f) / 0.5f)
            buf.put(2 * hw + i, ((c and 0xFF) / 255f - 0.5f) / 0.5f)
        }
        buf.rewind()

        val inputName = session.inputNames.first()
        val shape = longArrayOf(1L, 3L, size.toLong(), size.toLong())
        val outPx = IntArray(hw)
        val bAmt = blend.coerceIn(0f, 1f)
        val invB = 1f - bAmt
        OnnxTensor.createTensor(ortEnv, buf, shape).use { inT ->
            session.run(mapOf(inputName to inT)).use { res ->
                val outT = res[0] as OnnxTensor
                val fb = outT.floatBuffer
                val floats = FloatArray(minOf(fb.remaining(), 3 * hw))
                fb.get(floats)
                for (i in 0 until hw) {
                    val er = ((floats[i] * 0.5f + 0.5f).coerceIn(0f, 1f) * 255f)
                    val eg = ((floats[hw + i] * 0.5f + 0.5f).coerceIn(0f, 1f) * 255f)
                    val eb = ((floats[2 * hw + i] * 0.5f + 0.5f).coerceIn(0f, 1f) * 255f)
                    val oc = origPx[i]
                    val or = (oc ushr 16 and 0xFF).toFloat()
                    val og = (oc ushr 8 and 0xFF).toFloat()
                    val ob = (oc and 0xFF).toFloat()
                    val r = (er * bAmt + or * invB + 0.5f).toInt().coerceIn(0, 255)
                    val g = (eg * bAmt + og * invB + 0.5f).toInt().coerceIn(0, 255)
                    val b = (eb * bAmt + ob * invB + 0.5f).toInt().coerceIn(0, 255)
                    outPx[i] = (0xFF shl 24) or (r shl 16) or (g shl 8) or b
                }
            }
        }
        return Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888).apply {
            setPixels(outPx, 0, size, 0, 0, size, size)
        }
    }
}
