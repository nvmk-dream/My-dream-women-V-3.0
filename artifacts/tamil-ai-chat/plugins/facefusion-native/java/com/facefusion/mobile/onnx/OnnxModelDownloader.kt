package com.facefusion.mobile.onnx

import android.content.Context
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.facefusion.mobile.ModelDownload
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

data class OnnxRemoteSpec(
    val slot: OnnxSlot,
    val fileName: String,
    val repo: String,
    val remotePath: String,
    val bytes: Long,
    val sha256: String,
    val bestQualityNote: String,
    val includeInRecommendedBulk: Boolean,
) {
    val sizeMb: Int get() = ((bytes + (1024L * 512L)) / (1024L * 1024L)).toInt().coerceAtLeast(1)

    fun urlFor(source: String): String {
        val host = if (source == ModelDownload.SOURCE_MIRROR) "https://hf-mirror.com" else "https://huggingface.co"
        return "$host/$repo/resolve/main/$remotePath"
    }
}

object OnnxModelDownloader {
    val catalog: List<OnnxRemoteSpec> = listOf(
        OnnxRemoteSpec(
            slot = OnnxSlot.DETECTOR,
            fileName = "yoloface_8n.onnx",
            repo = "facefusion/models-3.0.0",
            remotePath = "yoloface_8n.onnx",
            bytes = 12_659_761L,
            sha256 = "821cdbb1e65fbbabdde7dd0933f754797a343e56fd962729c61ffcefcd135929",
            bestQualityNote = "yoloface_8n.onnx (~12 MB) • Best Multi-Face Detector",
            includeInRecommendedBulk = true,
        ),
        OnnxRemoteSpec(
            slot = OnnxSlot.RECOGNIZER,
            fileName = "w600k_r50.onnx",
            repo = "facefusion/models-3.0.0",
            remotePath = "arcface_w600k_r50.onnx",
            bytes = 174_388_474L,
            sha256 = "f1f79dc3b0b79a69f94799af1fffebff09fbd78fd96a275fd8f0cbbea23270d1",
            bestQualityNote = "arcface_w600k_r50.onnx (~166 MB) • Best Identity Core",
            includeInRecommendedBulk = true,
        ),
        OnnxRemoteSpec(
            slot = OnnxSlot.INSWAPPER,
            fileName = "inswapper_128.onnx",
            repo = "facefusion/models-3.0.0",
            remotePath = "inswapper_128.onnx",
            bytes = 555_303_150L,
            sha256 = "a290273ed497312095dac48cdef20feec9d5208298223dd01288ab202b54bea7",
            bestQualityNote = "inswapper_128.onnx (~530 MB) • Full FP32 128px",
            includeInRecommendedBulk = false,
        ),
        OnnxRemoteSpec(
            slot = OnnxSlot.HYPERSWAP,
            fileName = "hyperswap_1a_256.onnx",
            repo = "facefusion/models-3.3.0",
            remotePath = "hyperswap_1a_256.onnx",
            bytes = 402_742_682L,
            sha256 = "c0e98a8a03a238f461ed3d2570e426b49f46745ee400854a60dceeb70c246add",
            bestQualityNote = "hyperswap_1a_256.onnx (~384 MB) • Best Quality 256px",
            includeInRecommendedBulk = true,
        ),
        OnnxRemoteSpec(
            slot = OnnxSlot.ENHANCER,
            fileName = "gfpgan_1.4.onnx",
            repo = "facefusion/models-3.0.0",
            remotePath = "gfpgan_1.4.onnx",
            bytes = 340_299_087L,
            sha256 = "accc4757b26bdb89b32b4d3500d4f79c9dff97c1dd7c7104bf9dcb95e3311385",
            bestQualityNote = "gfpgan_1.4.onnx (~325 MB) • Best Quality 512px",
            includeInRecommendedBulk = false,
        ),
    )

    fun specFor(slot: OnnxSlot): OnnxRemoteSpec = catalog.first { it.slot == slot }

    var running by mutableStateOf(false); private set
    var currentSlot by mutableStateOf<OnnxSlot?>(null); private set
    var activeSlots by mutableStateOf<Set<OnnxSlot>>(emptySet()); private set
    var fileIndex by mutableStateOf(0); private set
    var fileCount by mutableStateOf(0); private set
    var currentLabel by mutableStateOf(""); private set
    var doneBytes by mutableStateOf(0L); private set
    var totalBytes by mutableStateOf(0L); private set
    var error by mutableStateOf<String?>(null); private set

    val progress: Float
        get() = if (totalBytes > 0L) (doneBytes.toDouble() / totalBytes.toDouble()).toFloat().coerceIn(0f, 1f) else 0f

    @Volatile
    private var cancelled = false

    fun cancel() {
        cancelled = true
    }

    fun missingRecommendedSpecs(ctx: Context): List<OnnxRemoteSpec> =
        catalog.filter { it.includeInRecommendedBulk && OnnxModelManager.fileFor(ctx, it.slot) == null }

    fun recommendedTotalMissingMb(ctx: Context): Int =
        missingRecommendedSpecs(ctx).sumOf { it.sizeMb }

    fun reset() {
        running = false
        currentSlot = null
        activeSlots = emptySet()
        fileIndex = 0
        fileCount = 0
        currentLabel = ""
        doneBytes = 0L
        totalBytes = 0L
        error = null
        cancelled = false
    }

    fun download(
        ctx: Context,
        specs: List<OnnxRemoteSpec>,
        source: String,
        onSlotDone: (OnnxSlot) -> Unit = {},
    ): String? {
        if (specs.isEmpty()) return null
        if (running) return "An ONNX download is already running."

        cancelled = false
        running = true
        error = null
        activeSlots = specs.map { it.slot }.toSet()
        fileCount = specs.size
        fileIndex = 0
        totalBytes = specs.sumOf { it.bytes }
        doneBytes = 0L

        return try {
            for ((idx, spec) in specs.withIndex()) {
                if (cancelled) {
                    error = "Cancelled"
                    return "Cancelled"
                }
                fileIndex = idx + 1
                currentSlot = spec.slot
                currentLabel = "${spec.slot.label} (${spec.fileName})"
                val err = fetchOne(ctx, spec, source)
                if (err != null) {
                    error = err
                    return err
                }
                onSlotDone(spec.slot)
            }
            null
        } catch (t: Throwable) {
            val msg = t.message ?: t.toString()
            error = msg
            msg
        } finally {
            running = false
            currentSlot = null
            activeSlots = emptySet()
        }
    }

    private fun fetchOne(ctx: Context, spec: OnnxRemoteSpec, source: String): String? {
        val dir = OnnxModelManager.slotDir(ctx, spec.slot)
        val part = File(dir, spec.fileName + ".part")
        val baseDone = doneBytes

        if (part.exists() && part.length() > spec.bytes) {
            part.delete()
        }

        var from = if (part.exists()) part.length() else 0L
        if (from == spec.bytes) {
            doneBytes = baseDone + from
            return verifyAndCommit(ctx, spec, part)
        }

        var conn: HttpURLConnection? = null
        try {
            val (openedConn, code) = openFollowingRedirects(spec.urlFor(source), from)
            conn = openedConn
            if (from > 0L && code != HttpURLConnection.HTTP_PARTIAL) {
                part.delete()
                from = 0L
            }
            if (code != HttpURLConnection.HTTP_OK && code != HttpURLConnection.HTTP_PARTIAL) {
                return "HTTP $code for ${spec.fileName}"
            }

            doneBytes = baseDone + from
            conn.inputStream.use { input ->
                FileOutputStream(part, from > 0L).use { out ->
                    val buf = ByteArray(1 shl 16)
                    while (true) {
                        if (cancelled) return "Cancelled"
                        val n = input.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        doneBytes += n
                    }
                }
            }
            if (cancelled) return "Cancelled"
            return verifyAndCommit(ctx, spec, part)
        } catch (t: Throwable) {
            return "${spec.fileName}: ${t.message ?: t.toString()}"
        } finally {
            conn?.disconnect()
        }
    }

    private fun openFollowingRedirects(startUrl: String, fromByte: Long): Pair<HttpURLConnection, Int> {
        var current = URL(startUrl)
        repeat(8) {
            val c = (current.openConnection() as HttpURLConnection).apply {
                instanceFollowRedirects = false
                connectTimeout = 30_000
                readTimeout = 60_000
                setRequestProperty("User-Agent", "FaceFusionMobile/1.0")
                if (fromByte > 0L) setRequestProperty("Range", "bytes=$fromByte-")
            }
            val code = c.responseCode
            if (code == HttpURLConnection.HTTP_MOVED_TEMP ||
                code == HttpURLConnection.HTTP_MOVED_PERM ||
                code == 307 ||
                code == 308
            ) {
                val loc = c.getHeaderField("Location")
                c.disconnect()
                if (loc.isNullOrBlank()) return c to code
                current = URL(current, loc)
            } else {
                return c to code
            }
        }
        error("Too many redirects for $startUrl")
    }

    private fun verifyAndCommit(ctx: Context, spec: OnnxRemoteSpec, part: File): String? {
        if (!part.exists() || part.length() != spec.bytes) {
            val gotLen = if (part.exists()) part.length() else 0L
            part.delete()
            return "${spec.fileName}: expected ${spec.bytes} bytes, got $gotLen"
        }
        val md = MessageDigest.getInstance("SHA-256")
        part.inputStream().use { s ->
            val buf = ByteArray(1 shl 20)
            while (true) {
                val n = s.read(buf)
                if (n < 0) break
                md.update(buf, 0, n)
            }
        }
        val digest = md.digest().joinToString("") { "%02x".format(it) }
        if (!digest.equals(spec.sha256, ignoreCase = true)) {
            part.delete()
            return "${spec.fileName}: checksum mismatch"
        }
        val committed = OnnxModelManager.commitDownloadedFile(ctx, spec.slot, part, spec.fileName)
            ?: return "${spec.fileName}: failed to load in ONNX Runtime"
        if (!committed.exists()) return "${spec.fileName}: save failed"
        return null
    }
}
