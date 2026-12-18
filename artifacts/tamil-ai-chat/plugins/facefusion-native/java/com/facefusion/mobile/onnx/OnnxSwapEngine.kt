package com.facefusion.mobile.onnx

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import ai.onnxruntime.TensorInfo
import android.content.Context
import android.graphics.Bitmap
import android.graphics.PointF
import android.graphics.RectF
import com.facefusion.mobile.NativePipe
import com.facefusion.mobile.SwapOptions
import java.nio.FloatBuffer
import kotlin.math.abs

data class OnnxSwapResult(
    val bitmap: Bitmap? = null,
    val faces: Int = 0,
    val elapsedMs: Long = 0L,
    val modelLabel: String = "",
    val error: String? = null,
)

data class OnnxDetectedTarget(
    val box: RectF,
    val score: Float,
    val landmarks5: List<PointF>,
    val normEmbedding: FloatArray?,
)

data class OnnxAssignSpec(
    val targetEmbedding: FloatArray,
    val sourceIndex: Int, // < 0 means Keep Original
)

class OnnxPreparedContext(
    val ortEnv: OrtEnvironment,
    val detSession: OrtSession?,
    val recSession: OrtSession,
    val swapSession: OrtSession,
    val enhSession: OrtSession?,
    val targetInputName: String,
    val sourceInputName: String,
    val cropSize: Int,
    val isInswapper: Boolean,
    val emap: FloatArray?,
    val modelLabel: String,
    val sourceNormEmbeddings: List<FloatArray?>,
)

object OnnxSwapEngine {
    private const val ARCFACE_SIZE = 112
    private const val EMBEDDING_DIM = 512

    fun faceDistance(a: FloatArray, b: FloatArray): Float {
        if (a.size != EMBEDDING_DIM || b.size != EMBEDDING_DIM) return 1f
        var dot = 0.0
        for (i in 0 until EMBEDDING_DIM) {
            dot += a[i].toDouble() * b[i].toDouble()
        }
        return ((1.0 - dot) * 0.5).toFloat()
    }

    fun detectTargets(
        ctx: Context,
        bitmap: Bitmap,
        confThreshold: Float,
        extractEmbeddings: Boolean,
    ): List<OnnxDetectedTarget> {
        val ortEnv = OnnxModelManager.ortEnv
        val detFile = OnnxModelManager.fileFor(ctx, OnnxSlot.DETECTOR)
        val detSession = detFile?.let { OnnxModelManager.getOrCreateSession(it) }
        val faces = OnnxDetectors.detectFaces(ortEnv, detSession, bitmap, confThreshold)
            .sortedBy { it.box.left }
        if (faces.isEmpty()) return emptyList()

        val recSession = if (extractEmbeddings) {
            OnnxModelManager.fileFor(ctx, OnnxSlot.RECOGNIZER)?.let {
                OnnxModelManager.getOrCreateSession(it)
            }
        } else null

        return faces.map { f ->
            val emb = if (recSession != null) {
                runCatching {
                    OnnxFaceMath.l2Normalize(extractEmbedding(ortEnv, recSession, bitmap, f))
                }.getOrNull()
            } else null
            OnnxDetectedTarget(
                box = f.box,
                score = f.score,
                landmarks5 = f.landmarks5,
                normEmbedding = emb,
            )
        }
    }

    fun detectFaceBoxesOnly(
        ctx: Context,
        bitmap: Bitmap,
        confThreshold: Float,
    ): FloatArray? {
        val ortEnv = OnnxModelManager.ortEnv
        val detFile = OnnxModelManager.fileFor(ctx, OnnxSlot.DETECTOR)
        val detSession = detFile?.let { OnnxModelManager.getOrCreateSession(it) }
        val faces = OnnxDetectors.detectFaces(ortEnv, detSession, bitmap, confThreshold)
            .sortedBy { it.box.left }
        if (faces.isEmpty()) return null
        val out = FloatArray(faces.size * 5)
        for (i in faces.indices) {
            val f = faces[i]
            val o = i * 5
            out[o] = f.box.left
            out[o + 1] = f.box.top
            out[o + 2] = f.box.right
            out[o + 3] = f.box.bottom
            out[o + 4] = f.score
        }
        return out
    }

    fun prepareContext(
        ctx: Context,
        sourceBitmaps: List<Bitmap>,
        opts: SwapOptions,
    ): Pair<OnnxPreparedContext?, String?> {
        val recFile = OnnxModelManager.fileFor(ctx, OnnxSlot.RECOGNIZER)
            ?: return null to "Upload w600k_r50.onnx (Recognizer) in Settings -> Models"
        val swapFile = OnnxModelManager.activeSwapperFile(ctx)
            ?: return null to "Upload inswapper_128.onnx or hyperswap_*.onnx in Settings -> Models"

        val detFile = OnnxModelManager.fileFor(ctx, OnnxSlot.DETECTOR)
        val enhFile = if (opts.faceEnhance) OnnxModelManager.fileFor(ctx, OnnxSlot.ENHANCER) else null

        val ortEnv = OnnxModelManager.ortEnv
        val detSession = detFile?.let { OnnxModelManager.getOrCreateSession(it) }
        val recSession = OnnxModelManager.getOrCreateSession(recFile)
            ?: return null to "Failed to load ${recFile.name}"
        val swapSession = OnnxModelManager.getOrCreateSession(swapFile)
            ?: return null to "Failed to load ${swapFile.name}"
        val enhSession = enhFile?.let { OnnxModelManager.getOrCreateSession(it) }
        OnnxModelManager.markSignatureReady(ctx, opts.faceEnhance)

        val (targetInputName, sourceInputName, cropSize) = inspectSwapperInputs(swapSession)
            ?: return null to "${swapFile.name} is not a recognized swapper ONNX graph"

        val isInswapper = cropSize == 128 || swapFile.name.lowercase().contains("inswapper")
        val emap = if (isInswapper) OnnxModelManager.extractEmap512(ctx, swapFile) else null

        val srcEmbeddings = sourceBitmaps.map { srcBmp ->
            val srcFaces = OnnxDetectors.detectFaces(ortEnv, detSession, srcBmp, opts.detectorScore)
            val srcFace = srcFaces.maxByOrNull { it.box.width() * it.box.height() } ?: return@map null
            OnnxFaceMath.l2Normalize(extractEmbedding(ortEnv, recSession, srcBmp, srcFace))
        }

        return OnnxPreparedContext(
            ortEnv = ortEnv,
            detSession = detSession,
            recSession = recSession,
            swapSession = swapSession,
            enhSession = enhSession,
            targetInputName = targetInputName,
            sourceInputName = sourceInputName,
            cropSize = cropSize,
            isInswapper = isInswapper,
            emap = emap,
            modelLabel = swapFile.nameWithoutExtension,
            sourceNormEmbeddings = srcEmbeddings,
        ) to null
    }

    fun swapStill(
        ctx: Context,
        sourceBitmaps: List<Bitmap>,
        activeSourceIndex: Int,
        targetBitmap: Bitmap,
        opts: SwapOptions,
        assignMode: Boolean = false,
        assignments: List<OnnxAssignSpec> = emptyList(),
        unassignedKeepOriginal: Boolean = opts.unassignedKeepOriginal,
    ): OnnxSwapResult {
        val t0 = System.currentTimeMillis()
        val (prep, err) = prepareContext(ctx, sourceBitmaps, opts)
        if (prep == null) return OnnxSwapResult(error = err ?: "ONNX init failed")
        if (!assignMode && prep.sourceNormEmbeddings.getOrNull(activeSourceIndex) == null &&
            prep.sourceNormEmbeddings.firstOrNull() == null) {
            return OnnxSwapResult(error = "No face found in source photo")
        }
        return swapBitmapWithContext(
            prep = prep,
            targetBitmap = targetBitmap,
            activeSourceIndex = activeSourceIndex,
            assignMode = assignMode,
            assignments = assignments,
            unassignedKeepOriginal = unassignedKeepOriginal,
            opts = opts,
            startedAtMs = t0,
        )
    }

    fun swapBitmapWithContext(
        prep: OnnxPreparedContext,
        targetBitmap: Bitmap,
        activeSourceIndex: Int,
        assignMode: Boolean,
        assignments: List<OnnxAssignSpec>,
        unassignedKeepOriginal: Boolean,
        opts: SwapOptions,
        startedAtMs: Long = System.currentTimeMillis(),
    ): OnnxSwapResult {
        val tgtFacesRaw = OnnxDetectors.detectFaces(
            prep.ortEnv, prep.detSession, targetBitmap, opts.detectorScore
        ).sortedBy { it.box.left }

        if (tgtFacesRaw.isEmpty()) {
            return OnnxSwapResult(faces = 0, elapsedMs = System.currentTimeMillis() - startedAtMs)
        }
        val tgtFaces = if (!assignMode && opts.largestOnly) {
            listOf(tgtFacesRaw.maxBy { it.box.width() * it.box.height() })
        } else {
            tgtFacesRaw
        }

        val outW = targetBitmap.width
        val outH = targetBitmap.height
        val composite = IntArray(outW * outH)
        targetBitmap.getPixels(composite, 0, outW, 0, 0, outW, outH)

        var swappedCount = 0
        for (tgtFace in tgtFaces) {
            val needTgtEmb = assignMode || abs(opts.weight - 0.5f) > 0.02f
            val tgtNorm = if (needTgtEmb) {
                OnnxFaceMath.l2Normalize(
                    extractEmbedding(prep.ortEnv, prep.recSession, targetBitmap, tgtFace)
                )
            } else null

            val chosenSlot: Int = if (assignMode) {
                if (tgtNorm == null) {
                    if (unassignedKeepOriginal) continue else activeSourceIndex
                } else {
                    var bestD = opts.referenceDistance
                    var bestSpec: OnnxAssignSpec? = null
                    for (spec in assignments) {
                        val d = faceDistance(tgtNorm, spec.targetEmbedding)
                        if (d < bestD) {
                            bestD = d
                            bestSpec = spec
                        }
                    }
                    when {
                        bestSpec == null -> if (unassignedKeepOriginal) -1 else activeSourceIndex
                        bestSpec.sourceIndex < 0 -> -1
                        else -> bestSpec.sourceIndex
                    }
                }
            } else {
                activeSourceIndex
            }

            if (chosenSlot < 0) continue

            val srcNormEmb = prep.sourceNormEmbeddings.getOrNull(chosenSlot)
                ?: (if (!assignMode) prep.sourceNormEmbeddings.firstOrNull() else null)
                ?: continue

            val blendedEmb = if (abs(opts.weight - 0.5f) > 0.02f && tgtNorm != null) {
                val alpha = (opts.weight * 2f).coerceIn(0f, 1.5f)
                OnnxFaceMath.l2Normalize(FloatArray(EMBEDDING_DIM) { i ->
                    srcNormEmb[i] * alpha + tgtNorm[i] * (1f - alpha)
                })
            } else {
                srcNormEmb
            }

            val finalLatent = if (prep.emap != null && prep.emap.size == EMBEDDING_DIM * EMBEDDING_DIM) {
                val proj = FloatArray(EMBEDDING_DIM)
                for (col in 0 until EMBEDDING_DIM) {
                    var s = 0f
                    for (row in 0 until EMBEDDING_DIM) {
                        s += blendedEmb[row] * prep.emap[row * EMBEDDING_DIM + col]
                    }
                    proj[col] = s
                }
                OnnxFaceMath.l2Normalize(proj)
            } else {
                blendedEmb
            }

            val forwardM = OnnxFaceMath.estimateNorm(tgtFace.landmarks5, prep.cropSize)
            val alignedTarget = OnnxFaceMath.warpAffineCrop(targetBitmap, forwardM, prep.cropSize)

            val swappedCrop = runSwapInference(
                ortEnv = prep.ortEnv,
                session = prep.swapSession,
                targetInputName = prep.targetInputName,
                sourceInputName = prep.sourceInputName,
                alignedTarget = alignedTarget,
                cropSize = prep.cropSize,
                isHyperSwapStyle = !prep.isInswapper,
                sourceLatent = finalLatent,
            )
            alignedTarget.recycle()

            val finalCrop = if (prep.enhSession != null && opts.enhanceBlend > 0.01f) {
                val enhanced = runEnhancerInference(prep.ortEnv, prep.enhSession, swappedCrop, opts.enhanceBlend)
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
            swappedCount++
        }

        val outBmp = Bitmap.createBitmap(outW, outH, Bitmap.Config.ARGB_8888).apply {
            setPixels(composite, 0, outW, 0, 0, outW, outH)
        }
        return OnnxSwapResult(
            bitmap = outBmp,
            faces = if (assignMode) tgtFaces.size else swappedCount,
            elapsedMs = System.currentTimeMillis() - startedAtMs,
            modelLabel = prep.modelLabel,
        )
    }

    fun swapBgrFrame(
        prep: OnnxPreparedContext,
        bgr: ByteArray,
        w: Int,
        h: Int,
        activeSourceIndex: Int,
        assignMode: Boolean,
        assignments: List<OnnxAssignSpec>,
        unassignedKeepOriginal: Boolean,
        opts: SwapOptions,
    ): Int {
        val argb = NativePipe.bgrToArgb(bgr, w, h, w, h)
        val bmp = Bitmap.createBitmap(argb, w, h, Bitmap.Config.ARGB_8888)
        return try {
            val res = swapBitmapWithContext(
                prep = prep,
                targetBitmap = bmp,
                activeSourceIndex = activeSourceIndex,
                assignMode = assignMode,
                assignments = assignments,
                unassignedKeepOriginal = unassignedKeepOriginal,
                opts = opts,
            )
            val outBmp = res.bitmap ?: return 0
            val outPx = IntArray(w * h)
            outBmp.getPixels(outPx, 0, w, 0, 0, w, h)
            outBmp.recycle()
            val outBgr = NativePipe.argbToBgr(outPx, w, h)
            System.arraycopy(outBgr, 0, bgr, 0, minOf(bgr.size, outBgr.size))
            res.faces
        } finally {
            bmp.recycle()
        }
    }

    private fun extractEmbedding(
        ortEnv: OrtEnvironment,
        session: OrtSession,
        bmp: Bitmap,
        face: OnnxFace,
    ): FloatArray {
        val m = OnnxFaceMath.estimateNorm(face.landmarks5, ARCFACE_SIZE)
        val aligned = OnnxFaceMath.warpAffineCrop(bmp, m, ARCFACE_SIZE)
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
