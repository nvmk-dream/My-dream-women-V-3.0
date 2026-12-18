package com.facefusion.mobile.onnx

import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import ai.onnxruntime.TensorInfo
import android.content.Context
import android.net.Uri
import android.provider.DocumentsContract
import android.provider.OpenableColumns
import com.facefusion.mobile.ModelPaths
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.ConcurrentHashMap

enum class OnnxSlot(
    val id: String,
    val canonicalName: String,
    val label: String,
    val hint: String,
    val requiredForSwap: Boolean,
    val uiRequiredColor: Boolean = requiredForSwap,
) {
    DETECTOR(
        id = "detector",
        canonicalName = "det_10g.onnx",
        label = "Detector (.onnx)",
        hint = "det_10g.onnx or yoloface_8n.onnx (optional: built-in fallback if absent)",
        requiredForSwap = false,
    ),
    RECOGNIZER(
        id = "recognizer",
        canonicalName = "w600k_r50.onnx",
        label = "Recognizer (.onnx)",
        hint = "w600k_r50.onnx / arcface_w600k_r50.onnx (512-D identity)",
        requiredForSwap = true,
    ),
    INSWAPPER(
        id = "inswapper",
        canonicalName = "inswapper_128.onnx",
        label = "InSwapper 128 (.onnx)",
        hint = "inswapper_128.onnx / inswapper_128_fp16.onnx",
        requiredForSwap = false,
    ),
    HYPERSWAP(
        id = "hyperswap",
        canonicalName = "hyperswap_custom.onnx",
        label = "HyperSwap 256 (.onnx)",
        hint = "hyperswap_1a_256.onnx / hyperswap_1b_256.onnx / hyperswap_1c_256.onnx",
        requiredForSwap = false,
        uiRequiredColor = true,
    ),
    ENHANCER(
        id = "enhancer",
        canonicalName = "gfpgan_1.4.onnx",
        label = "Face Enhancer (.onnx)",
        hint = "gfpgan_1.4.onnx / gpen_bfr_256.onnx / gpen_bfr_512.onnx (optional)",
        requiredForSwap = false,
    ),
}

data class OnnxSlotInfo(
    val slot: OnnxSlot,
    val file: File?,
    val actualFileName: String?,
    val bytes: Long,
    val inputSummary: String,
    val outputSummary: String,
    val valid: Boolean,
)

data class MobileImportResult(
    val importedOnnx: List<String> = emptyList(),
    val importedNative: List<String> = emptyList(),
    val skipped: List<String> = emptyList(),
    val errors: List<String> = emptyList(),
) {
    val totalImported: Int get() = importedOnnx.size + importedNative.size
    fun summaryText(): String = buildString {
        if (importedOnnx.isNotEmpty()) append("ONNX: ${importedOnnx.joinToString(", ")}")
        if (importedNative.isNotEmpty()) {
            if (isNotEmpty()) append(" | ")
            append("Native: ${importedNative.joinToString(", ")}")
        }
        if (isEmpty() && errors.isNotEmpty()) append(errors.first())
        else if (isEmpty()) append("No matching .onnx, .bin, or .ncnn.param files found.")
    }
}

object OnnxModelManager {
    private const val ONNX_DIR_NAME = "onnx"
    private const val EMAP_CACHE_NAME = "inswapper_emap_512x512.f32"
    private const val EMAP_FLOATS = 512 * 512
    private const val EMAP_BYTES = EMAP_FLOATS * 4

    data class PreloadResult(
        val ok: Boolean,
        val loadedLabels: List<String> = emptyList(),
        val elapsedMs: Long = 0L,
        val error: String? = null,
    )

    val ortEnv: OrtEnvironment by lazy { OrtEnvironment.getEnvironment() }
    private val sessions = ConcurrentHashMap<String, OrtSession>()
    private val metaCache = ConcurrentHashMap<String, Pair<String, String>>()
    @Volatile
    private var preloadedSignature: String? = null

    fun onnxDir(ctx: Context): File = File(ModelPaths.dir(ctx), ONNX_DIR_NAME).apply { mkdirs() }

    fun slotDir(ctx: Context, slot: OnnxSlot): File =
        File(onnxDir(ctx), slot.id).apply { mkdirs() }

    fun fileFor(ctx: Context, slot: OnnxSlot): File? {
        val sd = slotDir(ctx, slot)
        val exact = File(sd, slot.canonicalName)
        if (exact.exists() && exact.length() > 1024L) return exact
        return sd.listFiles()
            ?.filter { it.isFile && it.name.endsWith(".onnx", ignoreCase = true) && it.length() > 1024L }
            ?.maxByOrNull { it.lastModified() }
    }

    fun activeSwapperFile(ctx: Context): File? =
        fileFor(ctx, OnnxSlot.HYPERSWAP) ?: fileFor(ctx, OnnxSlot.INSWAPPER)

    fun hasSwapPipeline(ctx: Context): Boolean =
        fileFor(ctx, OnnxSlot.RECOGNIZER) != null && activeSwapperFile(ctx) != null

    fun missingLabels(ctx: Context): List<String> = buildList {
        if (fileFor(ctx, OnnxSlot.RECOGNIZER) == null) add("w600k_r50.onnx")
        if (activeSwapperFile(ctx) == null) add("inswapper_128.onnx or hyperswap_*.onnx")
    }

    fun statuses(ctx: Context): List<OnnxSlotInfo> = OnnxSlot.entries.map { slot ->
        val f = fileFor(ctx, slot)
        if (f != null && f.exists() && f.length() > 1024L) {
            val meta = inspectFileMeta(f)
            OnnxSlotInfo(
                slot = slot,
                file = f,
                actualFileName = f.name,
                bytes = f.length(),
                inputSummary = meta.first,
                outputSummary = meta.second,
                valid = meta.first != "Invalid ONNX",
            )
        } else {
            OnnxSlotInfo(
                slot = slot,
                file = null,
                actualFileName = null,
                bytes = 0L,
                inputSummary = "",
                outputSummary = "",
                valid = false,
            )
        }
    }

    private fun fileStamp(f: File?): String =
        if (f == null || !f.exists()) "-" else "${f.absolutePath}:${f.length()}:${f.lastModified()}"

    fun activeSignature(ctx: Context, includeEnhancer: Boolean): String? {
        val rec = fileFor(ctx, OnnxSlot.RECOGNIZER) ?: return null
        val swap = activeSwapperFile(ctx) ?: return null
        val det = fileFor(ctx, OnnxSlot.DETECTOR)
        val enh = if (includeEnhancer) fileFor(ctx, OnnxSlot.ENHANCER) else null
        return listOf(fileStamp(det), fileStamp(rec), fileStamp(swap), fileStamp(enh)).joinToString("|")
    }

    fun isPreloadedFor(ctx: Context, includeEnhancer: Boolean): Boolean {
        val sig = activeSignature(ctx, includeEnhancer) ?: return false
        return sessions.isNotEmpty() && preloadedSignature == sig
    }

    fun markSignatureReady(ctx: Context, includeEnhancer: Boolean) {
        if (sessions.isNotEmpty()) {
            preloadedSignature = activeSignature(ctx, includeEnhancer)
        }
    }

    fun preloadModels(ctx: Context, includeEnhancer: Boolean): PreloadResult {
        val t0 = System.currentTimeMillis()
        val recFile = fileFor(ctx, OnnxSlot.RECOGNIZER)
            ?: return PreloadResult(ok = false, error = "Upload w600k_r50.onnx (Recognizer)")
        val swapFile = activeSwapperFile(ctx)
            ?: return PreloadResult(ok = false, error = "Upload inswapper_128.onnx or hyperswap_*.onnx")
        val detFile = fileFor(ctx, OnnxSlot.DETECTOR)
        val enhFile = if (includeEnhancer) fileFor(ctx, OnnxSlot.ENHANCER) else null

        val loaded = mutableListOf<String>()
        detFile?.let {
            if (getOrCreateSession(it) != null) loaded += it.nameWithoutExtension
        }
        getOrCreateSession(recFile)
            ?: return PreloadResult(ok = false, error = "Failed to load ${recFile.name}")
        loaded += recFile.nameWithoutExtension

        val swapSes = getOrCreateSession(swapFile)
            ?: return PreloadResult(ok = false, error = "Failed to load ${swapFile.name}")
        loaded += swapFile.nameWithoutExtension

        val isInswapper = swapFile.name.lowercase().contains("inswapper")
        if (isInswapper) {
            extractEmap512(ctx, swapFile)
        } else {
            val ti = swapSes.inputInfo.values.firstOrNull { (it.info as? TensorInfo)?.shape?.size == 4 }?.info as? TensorInfo
            if (ti?.shape?.getOrNull(2) == 128L) extractEmap512(ctx, swapFile)
        }

        if (enhFile != null) {
            getOrCreateSession(enhFile)
                ?: return PreloadResult(ok = false, error = "Failed to load ${enhFile.name}")
            loaded += enhFile.nameWithoutExtension
        }
        preloadedSignature = activeSignature(ctx, includeEnhancer)
        return PreloadResult(
            ok = true,
            loadedLabels = loaded,
            elapsedMs = System.currentTimeMillis() - t0,
        )
    }

    fun commitDownloadedFile(ctx: Context, slot: OnnxSlot, partFile: File, destName: String): File? {
        preloadedSignature = null
        val destDir = slotDir(ctx, slot)
        destDir.listFiles()?.forEach { old ->
            if (!old.name.endsWith(".part")) {
                closeCachedSession(old)
                metaCache.remove(old.absolutePath)
                old.delete()
            }
        }
        val dest = File(destDir, destName)
        if (!partFile.renameTo(dest)) {
            partFile.copyTo(dest, overwrite = true)
            partFile.delete()
        }
        val session = getOrCreateSession(dest)
        if (session == null) {
            closeCachedSession(dest)
            dest.delete()
            return null
        }
        closeCachedSession(dest)
        if (slot == OnnxSlot.INSWAPPER) {
            File(onnxDir(ctx), EMAP_CACHE_NAME).delete()
            extractEmap512(ctx, dest)
        }
        inspectFileMeta(dest)
        return dest
    }

    fun deleteSlot(ctx: Context, slot: OnnxSlot) {
        preloadedSignature = null
        val sd = slotDir(ctx, slot)
        sd.listFiles()?.forEach { f ->
            closeCachedSession(f)
            metaCache.remove(f.absolutePath)
            f.delete()
        }
        if (slot == OnnxSlot.INSWAPPER) {
            File(onnxDir(ctx), EMAP_CACHE_NAME).delete()
        }
    }

    @Synchronized
    fun getOrCreateSession(file: File): OrtSession? {
        val key = "${file.absolutePath}:${file.length()}:${file.lastModified()}"
        sessions[key]?.let { return it }
        return runCatching {
            val opts = OrtSession.SessionOptions().apply {
                setOptimizationLevel(OrtSession.SessionOptions.OptLevel.BASIC_OPT)
                setIntraOpNumThreads(Runtime.getRuntime().availableProcessors().coerceIn(2, 4))
            }
            val s = ortEnv.createSession(file.absolutePath, opts)
            sessions[key] = s
            s
        }.getOrNull()
    }

    @Synchronized
    fun closeCachedSession(file: File) {
        val prefix = file.absolutePath + ":"
        sessions.keys.filter { it.startsWith(prefix) }.forEach { k ->
            runCatching { sessions.remove(k)?.close() }
        }
    }

    @Synchronized
    fun releaseAllSessions() {
        preloadedSignature = null
        sessions.values.forEach { runCatching { it.close() } }
        sessions.clear()
    }

    fun inspectFileMeta(file: File): Pair<String, String> {
        val key = "${file.absolutePath}:${file.length()}:${file.lastModified()}"
        metaCache[key]?.let { return it }
        val res = runCatching {
            val s = getOrCreateSession(file) ?: return@runCatching "Invalid ONNX" to ""
            val ins = s.inputInfo.entries.joinToString(", ") { (name, info) ->
                val ti = info.info as? TensorInfo
                "$name:${ti?.shape?.contentToString() ?: "?"}"
            }
            val outs = s.outputInfo.entries.joinToString(", ") { (name, info) ->
                val ti = info.info as? TensorInfo
                "$name:${ti?.shape?.contentToString() ?: "?"}"
            }
            ins to outs
        }.getOrElse { "Invalid ONNX" to (it.message ?: "") }
        metaCache[key] = res
        return res
    }

    fun inferSlotFromName(fileName: String): OnnxSlot? {
        val n = fileName.lowercase()
        if (!n.endsWith(".onnx")) return null
        return when {
            n.contains("det_10g") || n.contains("det_500m") || n.contains("retinaface") || n.contains("scrfd") || n.contains("yoloface") ->
                OnnxSlot.DETECTOR
            n.contains("w600k") || n.contains("arcface") || n.contains("glintr") ->
                OnnxSlot.RECOGNIZER
            n.contains("inswapper") ->
                OnnxSlot.INSWAPPER
            n.contains("hyperswap") || n.contains("simswap") || n.contains("ghost") || n.contains("swap") ->
                OnnxSlot.HYPERSWAP
            n.contains("gfpgan") || n.contains("gpen") || n.contains("codeformer") || n.contains("restore") ->
                OnnxSlot.ENHANCER
            else -> null
        }
    }

    fun inferSlotFromSession(file: File): OnnxSlot? = runCatching {
        val s = getOrCreateSession(file) ?: return null
        val inputs = s.inputInfo.values.mapNotNull { it.info as? TensorInfo }
        val outputs = s.outputInfo.values.mapNotNull { it.info as? TensorInfo }
        val has512In = inputs.any { it.shape.contentEquals(longArrayOf(1L, 3L, 112L, 112L)) }
        val has512Out = outputs.any { it.shape.lastOrNull() == 512L }
        val hasVecIn = inputs.any { it.shape.size == 2 && it.shape.lastOrNull() == 512L }
        val hasImg640 = inputs.any { it.shape.size == 4 && it.shape[2] == 640L && it.shape[3] == 640L }
        val hasImg128 = inputs.any { it.shape.size == 4 && it.shape[2] == 128L && it.shape[3] == 128L }
        val hasImg256 = inputs.any { it.shape.size == 4 && it.shape[2] == 256L && it.shape[3] == 256L }
        val hasImg512 = inputs.any { it.shape.size == 4 && it.shape[2] == 512L && it.shape[3] == 512L }
        when {
            hasImg640 -> OnnxSlot.DETECTOR
            has512In && has512Out -> OnnxSlot.RECOGNIZER
            hasVecIn && hasImg128 -> OnnxSlot.INSWAPPER
            hasVecIn && hasImg256 -> OnnxSlot.HYPERSWAP
            inputs.size == 1 && (hasImg512 || hasImg256) -> OnnxSlot.ENHANCER
            else -> null
        }
    }.getOrNull()

    fun isNativeModelFile(fileName: String): Boolean {
        val n = fileName.lowercase()
        return n.endsWith(".ncnn.param") || n.endsWith(".ncnn.bin") ||
            (n.endsWith(".bin") && (
                n.contains("_v68") || n.contains("_v73") || n.contains("_v79") ||
                    n.contains("_v81") || n.contains("yoloface") || n.contains("fan2d") ||
                    n.contains("arcface") || n.contains("hyperswap") || n.contains("gpen") ||
                    n.contains("nsfw") || n.contains("lp_") || n.contains("edtalk") ||
                    n.contains("wav2lip")
                ))
    }

    fun displayName(ctx: Context, uri: Uri): String {
        val queried = runCatching {
            ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                ?.use { c -> if (c.moveToFirst()) c.getString(0) else null }
        }.getOrNull()
        return queried ?: uri.lastPathSegment?.substringAfterLast('/') ?: "model_${System.currentTimeMillis()}"
    }

    fun importPickedFile(ctx: Context, uri: Uri, forcedSlot: OnnxSlot? = null): MobileImportResult {
        val rawName = displayName(ctx, uri)
        val lower = rawName.lowercase()

        if (!lower.endsWith(".onnx") && isNativeModelFile(lower)) {
            return importNativeFile(ctx, uri, rawName)
        }

        if (!lower.endsWith(".onnx") && forcedSlot == null) {
            return MobileImportResult(
                errors = listOf("Unsupported file '$rawName'. Please select a .onnx, .bin, or .ncnn.param model file.")
            )
        }

        val tmp = File(ctx.cacheDir, "import_probe_${System.nanoTime()}.onnx")
        return try {
            ctx.contentResolver.openInputStream(uri)?.use { input ->
                FileOutputStream(tmp).use { out -> input.copyTo(out, 64 * 1024) }
            } ?: return MobileImportResult(errors = listOf("Cannot open $rawName"))

            if (tmp.length() < 1024L) {
                tmp.delete()
                return MobileImportResult(errors = listOf("$rawName is empty or too small."))
            }

            // Validate by opening a real ONNX Runtime session
            val session = getOrCreateSession(tmp)
                ?: run {
                    tmp.delete()
                    return MobileImportResult(errors = listOf("$rawName is not a valid ONNX model."))
                }
            closeCachedSession(tmp)

            val slot = forcedSlot
                ?: inferSlotFromName(rawName)
                ?: inferSlotFromSession(tmp)
                ?: OnnxSlot.HYPERSWAP

            val destDir = slotDir(ctx, slot)
            destDir.listFiles()?.forEach { old ->
                closeCachedSession(old)
                metaCache.remove(old.absolutePath)
                old.delete()
            }

            val destName = when (slot) {
                OnnxSlot.DETECTOR -> if (lower.contains("yolo")) "yoloface_8n.onnx" else "det_10g.onnx"
                OnnxSlot.RECOGNIZER -> "w600k_r50.onnx"
                OnnxSlot.INSWAPPER -> "inswapper_128.onnx"
                OnnxSlot.HYPERSWAP -> rawName.replace(Regex("[^A-Za-z0-9._-]"), "_")
                OnnxSlot.ENHANCER -> if (lower.contains("gpen")) rawName.replace(Regex("[^A-Za-z0-9._-]"), "_") else "gfpgan_1.4.onnx"
            }
            val dest = File(destDir, destName)
            if (!tmp.renameTo(dest)) {
                tmp.copyTo(dest, overwrite = true)
                tmp.delete()
            }

            if (slot == OnnxSlot.INSWAPPER) {
                File(onnxDir(ctx), EMAP_CACHE_NAME).delete()
                extractEmap512(ctx, dest)
            }

            // Warm metadata cache for the newly saved file
            inspectFileMeta(dest)
            MobileImportResult(importedOnnx = listOf("${slot.label}: $destName"))
        } catch (t: Throwable) {
            tmp.delete()
            MobileImportResult(errors = listOf("$rawName: ${t.message ?: t.toString()}"))
        }
    }

    private fun importNativeFile(ctx: Context, uri: Uri, fileName: String): MobileImportResult {
        val safeName = fileName.substringAfterLast('/').substringAfterLast('\\')
        val destDir = ModelPaths.dir(ctx).apply { mkdirs() }
        val part = File(destDir, "$safeName.part")
        val dest = File(destDir, safeName)
        return try {
            ctx.contentResolver.openInputStream(uri)?.use { input ->
                FileOutputStream(part).use { out -> input.copyTo(out, 64 * 1024) }
            } ?: return MobileImportResult(errors = listOf("Cannot open $safeName"))
            dest.delete()
            if (!part.renameTo(dest)) {
                part.copyTo(dest, overwrite = true)
                part.delete()
            }
            MobileImportResult(importedNative = listOf(safeName))
        } catch (t: Throwable) {
            part.delete()
            MobileImportResult(errors = listOf("$safeName: ${t.message ?: t.toString()}"))
        }
    }

    fun importFromFolderTree(ctx: Context, treeUri: Uri): MobileImportResult {
        val onnxImported = mutableListOf<String>()
        val nativeImported = mutableListOf<String>()
        val skipped = mutableListOf<String>()
        val errors = mutableListOf<String>()

        val docId = runCatching { DocumentsContract.getTreeDocumentId(treeUri) }.getOrNull()
            ?: return MobileImportResult(errors = listOf("Invalid folder selection"))
        val childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, docId)
        val projection = arrayOf(
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
        )

        val candidates = mutableListOf<Pair<Uri, String>>()
        ctx.contentResolver.query(childrenUri, projection, null, null, null)?.use { c ->
            while (c.moveToNext()) {
                val childId = c.getString(0)
                val name = c.getString(1) ?: continue
                val mime = c.getString(2) ?: ""
                if (mime == DocumentsContract.Document.MIME_TYPE_DIR) continue
                val childUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, childId)
                candidates += childUri to name
            }
        }

        for ((childUri, name) in candidates) {
            val lower = name.lowercase()
            if (lower.endsWith(".onnx")) {
                val slot = inferSlotFromName(name)
                if (slot != null) {
                    val r = importPickedFile(ctx, childUri, slot)
                    onnxImported += r.importedOnnx
                    errors += r.errors
                } else {
                    // Inspect via session before skipping
                    val r = importPickedFile(ctx, childUri, null)
                    onnxImported += r.importedOnnx
                    errors += r.errors
                }
            } else if (isNativeModelFile(lower)) {
                val r = importNativeFile(ctx, childUri, name)
                nativeImported += r.importedNative
                errors += r.errors
            } else {
                skipped += name
            }
        }

        return MobileImportResult(
            importedOnnx = onnxImported,
            importedNative = nativeImported,
            skipped = skipped,
            errors = errors,
        )
    }

    fun extractEmap512(ctx: Context, inswapperFile: File): FloatArray? {
        if (!inswapperFile.exists()) return null
        val cache = File(onnxDir(ctx), EMAP_CACHE_NAME)
        if (cache.exists() && cache.length() == EMAP_BYTES.toLong()) {
            return runCatching {
                val out = FloatArray(EMAP_FLOATS)
                ByteBuffer.wrap(cache.readBytes()).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer().get(out)
                out
            }.getOrNull()
        }
        val extracted = runCatching { scanOnnxFor512x512Initializer(inswapperFile) }.getOrNull()
        if (extracted != null && extracted.size == EMAP_FLOATS) {
            runCatching {
                val bb = ByteBuffer.allocate(EMAP_BYTES).order(ByteOrder.LITTLE_ENDIAN)
                bb.asFloatBuffer().put(extracted)
                FileOutputStream(cache).use { it.write(bb.array()) }
            }
        }
        return extracted
    }

    private class ProtoReader(private val input: BufferedInputStream, private val limit: Long) {
        var bytesRead: Long = 0L; private set
        fun isEof(): Boolean = bytesRead >= limit
        private fun readByte(): Int {
            if (bytesRead >= limit) return -1
            val b = input.read()
            if (b >= 0) bytesRead++
            return b
        }
        fun readVarint64(): Long {
            var res = 0L; var shift = 0
            while (shift < 64) {
                val b = readByte()
                if (b < 0) break
                res = res or ((b.toLong() and 0x7FL) shl shift)
                if ((b and 0x80) == 0) break
                shift += 7
            }
            return res
        }
        fun readVarint32(): Int = readVarint64().toInt()
        fun skipBytes(n: Long) {
            var rem = n
            val buf = ByteArray(8192)
            while (rem > 0 && !isEof()) {
                val want = minOf(rem, buf.size.toLong()).toInt()
                val got = input.read(buf, 0, want)
                if (got <= 0) break
                bytesRead += got
                rem -= got
            }
        }
        fun readExact(n: Int): ByteArray {
            val out = ByteArray(n)
            var off = 0
            while (off < n) {
                val got = input.read(out, off, n - off)
                if (got <= 0) break
                bytesRead += got
                off += got
            }
            return out
        }
        fun skipField(wire: Int) {
            when (wire) {
                0 -> readVarint64()
                1 -> skipBytes(8)
                2 -> skipBytes(readVarint64())
                5 -> skipBytes(4)
                else -> skipBytes(limit - bytesRead)
            }
        }
        fun readString(): String {
            val len = readVarint32().coerceIn(0, 4096)
            return String(readExact(len), Charsets.UTF_8)
        }
    }

    private fun scanOnnxFor512x512Initializer(file: File): FloatArray? {
        var named: FloatArray? = null
        var last: FloatArray? = null
        BufferedInputStream(FileInputStream(file), 256 * 1024).use { bis ->
            val r = ProtoReader(bis, file.length())
            while (!r.isEof()) {
                val tag = r.readVarint32()
                if (tag <= 0) break
                val field = tag ushr 3
                val wire = tag and 7
                if (field == 7 && wire == 2) {
                    val gEnd = r.bytesRead + r.readVarint64()
                    while (r.bytesRead < gEnd && !r.isEof()) {
                        val gTag = r.readVarint32()
                        if (gTag <= 0) break
                        val gField = gTag ushr 3
                        val gWire = gTag and 7
                        if (gField == 5 && gWire == 2) {
                            val tLen = r.readVarint64()
                            val hit = parseTensor512(r, tLen)
                            if (hit != null) {
                                last = hit.second
                                val l = hit.first.lowercase()
                                if (l == "buffalo" || l.contains("emap")) named = hit.second
                            }
                        } else {
                            r.skipField(gWire)
                        }
                    }
                } else {
                    r.skipField(wire)
                }
            }
        }
        return named ?: last
    }

    private fun parseTensor512(r: ProtoReader, tLen: Long): Pair<String, FloatArray>? {
        if (tLen < EMAP_BYTES.toLong() || tLen > 1_315_000L) {
            r.skipBytes(tLen); return null
        }
        val tEnd = r.bytesRead + tLen
        val dims = mutableListOf<Long>()
        var name = ""
        var floats: FloatArray? = null
        var cursor = 0
        while (r.bytesRead < tEnd && !r.isEof()) {
            val tag = r.readVarint32()
            if (tag <= 0) break
            val field = tag ushr 3
            val wire = tag and 7
            when (field) {
                1 -> if (wire == 0) dims += r.readVarint64()
                else if (wire == 2) {
                    val end = r.bytesRead + r.readVarint32()
                    while (r.bytesRead < end) dims += r.readVarint64()
                } else r.skipField(wire)
                4 -> if (wire == 2) {
                    val bLen = r.readVarint64()
                    if ((dims.isEmpty() || (dims.size == 2 && dims[0] == 512L && dims[1] == 512L)) &&
                        bLen == EMAP_BYTES.toLong()
                    ) {
                        val raw = r.readExact(EMAP_BYTES)
                        val arr = FloatArray(EMAP_FLOATS)
                        ByteBuffer.wrap(raw).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer().get(arr)
                        floats = arr
                    } else r.skipBytes(bLen)
                } else if (wire == 5) {
                    if (dims.isEmpty() || (dims.size == 2 && dims[0] == 512L && dims[1] == 512L)) {
                        val arr = floats ?: FloatArray(EMAP_FLOATS).also { floats = it }
                        val raw4 = r.readExact(4)
                        if (cursor < EMAP_FLOATS) {
                            arr[cursor++] = ByteBuffer.wrap(raw4).order(ByteOrder.LITTLE_ENDIAN).float
                        }
                    } else r.skipField(wire)
                } else r.skipField(wire)
                8 -> if (wire == 2) name = r.readString() else r.skipField(wire)
                9 -> if (wire == 2) {
                    val bLen = r.readVarint64()
                    if ((dims.isEmpty() || (dims.size == 2 && dims[0] == 512L && dims[1] == 512L)) &&
                        bLen == EMAP_BYTES.toLong()
                    ) {
                        val raw = r.readExact(EMAP_BYTES)
                        val arr = FloatArray(EMAP_FLOATS)
                        ByteBuffer.wrap(raw).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer().get(arr)
                        floats = arr
                    } else r.skipBytes(bLen)
                } else r.skipField(wire)
                else -> r.skipField(wire)
            }
        }
        val f = floats ?: return null
        if (dims.size == 2 && dims[0] == 512L && dims[1] == 512L) return name to f
        return null
    }
}
