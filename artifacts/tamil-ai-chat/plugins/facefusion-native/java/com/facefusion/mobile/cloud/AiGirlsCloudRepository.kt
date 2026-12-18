package com.facefusion.mobile.cloud

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.provider.DocumentsContract
import android.util.LruCache
import androidx.documentfile.provider.DocumentFile
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.DataOutputStream
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

data class CloudCharacter(
    val id: String,
    val name: String,
    val colorHex: String,
    val letter: String,
    val isCommon: Boolean = false,
)

data class CloudPhotoStyle(
    val id: String,
    val name: String,
    val folderName: String,
)

data class CloudPhotoItem(
    val url: String,
    val thumbnailUrl: String,
    val publicId: String,
)

data class CloudUploadResult(
    val url: String,
    val publicId: String,
    val folder: String,
)

data class CharacterAvatarSlot(
    val label: String,
    val url: String,
)

object AiGirlsCloudRepository {
    private const val API_BASE = "https://my-dream-women-v-3-0.onrender.com"
    private const val CLOUDINARY_CLOUD = "dazmrxsyc"
    private const val CLOUDINARY_PRESET = "my_girls_upload"
    private const val SYNC_PREFS = "ff_cloud_sync"
    private const val KEY_PENDING_TRACKS = "pending_tracks"
    private const val SAVE_PREFS = "ff_save_prefs"
    private const val KEY_TREE_URI = "custom_folder_tree_uri"
    private const val KEY_TREE_LABEL = "custom_folder_label"

    private val thumbCache = object : LruCache<String, Bitmap>(24 * 1024 * 1024) {
        override fun sizeOf(key: String, value: Bitmap): Int = value.byteCount
    }

    private val baseCharacters = listOf(
        CloudCharacter("common", "Common", "#7C3AED", "C", isCommon = true),
        CloudCharacter("avatars", "Avatars", "#EC4899", "A", isCommon = true),
        CloudCharacter("kiruthika", "கிருத்திகா", "#FF6B9D", "கி"),
        CloudCharacter("priya", "ப்ரியா", "#E91E63", "ப்"),
        CloudCharacter("arya_machi", "லதா", "#FB8C00", "ல"),
        CloudCharacter("lakshmi", "காவ்யா", "#8E24AA", "கா"),
        CloudCharacter("divya", "திவ்யா மிஸ்", "#00897B", "தி"),
        CloudCharacter("ramya_wife", "மனைவி ராம்யா", "#388E3C", "ரா"),
        CloudCharacter("rani_mamiyar", "மாமியார் ராணி", "#5E35B1", "மா"),
        CloudCharacter("sudha", "சுதா", "#00ACC1", "ச"),
        CloudCharacter("anitha", "அனிதா", "#F4511E", "அ"),
        CloudCharacter("malar", "மலர்", "#EC407A", "மல"),
        CloudCharacter("sumathi", "சுமதி", "#FFA726", "சு"),
        CloudCharacter("maithili", "மைதிலி", "#26A69A", "மை"),
        CloudCharacter("selvi_wife", "மனைவி செல்வி", "#7CB342", "செ"),
        CloudCharacter("janani_ex", "முன்னாள் காதலி ஜானனி", "#EF5350", "ஜ"),
        CloudCharacter("kayal_machinichi", "மச்சினிச்சி கயல்", "#26C6DA", "க"),
        CloudCharacter("geetha", "கீதா", "#1976D2", "கீ"),
        CloudCharacter("gowri", "கௌரி", "#795548", "கௌ"),
        CloudCharacter("anu", "அனு", "#7C4DFF", "அ"),
        CloudCharacter("kallaatam", "கல்லாட்டம்", "#2E7D32", "க"),
    )

    private val defaultStyles = listOf(
        CloudPhotoStyle("normal", "Normal Photo", "normal"),
        CloudPhotoStyle("nude", "Nude 🔞", "nude"),
        CloudPhotoStyle("seminude", "Semi Nude", "seminude"),
        CloudPhotoStyle("cleavage", "Cleavage", "cleavage"),
        CloudPhotoStyle("highslit", "High Slit", "highslit"),
        CloudPhotoStyle("legs", "Legs Spread", "legs"),
        CloudPhotoStyle("saree", "Saree Tuck", "saree"),
        CloudPhotoStyle("sleeping", "Sleeping", "sleeping"),
    )

    fun folderFor(charId: String, styleId: String): String = when (charId) {
        "common" -> "my-girls/common"
        "avatars" -> "my-girls/avatars"
        else -> "my-girls/$charId/$styleId"
    }

    fun folderToTag(folder: String): String {
        val hex = folder.toByteArray(Charsets.UTF_8).joinToString("") { "%02x".format(it) }
        return "cfl_$hex"
    }

    private fun trackMetaKey(folder: String): String =
        "track_" + Regex("[^a-zA-Z0-9]").replace(folder, "_")

    private fun httpGetText(urlStr: String, timeoutMs: Int = 15000): String? {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = timeoutMs
            readTimeout = timeoutMs
            setRequestProperty("Accept", "application/json")
        }
        return try {
            if (conn.responseCode in 200..299) {
                conn.inputStream.bufferedReader(Charsets.UTF_8).use { it.readText() }
            } else null
        } catch (_: Throwable) {
            null
        } finally {
            conn.disconnect()
        }
    }

    private fun httpPostJson(urlStr: String, jsonBody: String, timeoutMs: Int = 20000): Boolean {
        val conn = (URL(urlStr).openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            doOutput = true
            connectTimeout = timeoutMs
            readTimeout = timeoutMs
            setRequestProperty("Content-Type", "application/json")
        }
        return try {
            conn.outputStream.use { it.write(jsonBody.toByteArray(Charsets.UTF_8)) }
            conn.responseCode in 200..299
        } catch (_: Throwable) {
            false
        } finally {
            conn.disconnect()
        }
    }

    suspend fun fetchCharacters(): List<CloudCharacter> = withContext(Dispatchers.IO) {
        val result = baseCharacters.toMutableList()
        val seen = result.map { it.id }.toMutableSet()

        fun mergeArray(arr: JSONArray?) {
            if (arr == null) return
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val id = obj.optString("id").trim()
                val name = obj.optString("name").trim()
                if (id.isEmpty() || name.isEmpty() || !seen.add(id)) continue
                val color = obj.optString("color", "#9333EA").ifEmpty { "#9333EA" }
                val letter = obj.optString("letter", name.take(1)).ifEmpty { name.take(1) }
                result.add(CloudCharacter(id, name, color, letter))
            }
        }

        val apiText = httpGetText("$API_BASE/api/cloudinary/meta?key=custom_chars", 12000)
        val parsedApi = apiText?.let { runCatching { JSONObject(it).optJSONArray("data") }.getOrNull() }
        if (parsedApi != null && parsedApi.length() > 0) {
            mergeArray(parsedApi)
        } else {
            val rawUrl = "https://res.cloudinary.com/$CLOUDINARY_CLOUD/raw/upload/my-girls/meta/custom_chars?_t=${System.currentTimeMillis()}"
            val rawText = httpGetText(rawUrl, 12000)
            val parsedRaw = rawText?.let { runCatching { JSONArray(it) }.getOrNull() }
            mergeArray(parsedRaw)
        }
        result
    }

    private val avatarSlotCache = HashMap<String, List<CharacterAvatarSlot>>()

    suspend fun fetchCharacterAvatars(charId: String, forceRefresh: Boolean = false): List<CharacterAvatarSlot> =
        withContext(Dispatchers.IO) {
            if (!forceRefresh) {
                synchronized(avatarSlotCache) {
                    avatarSlotCache[charId]?.let { return@withContext it }
                }
            }
            val metaKey = "persona_edit_$charId"
            var obj: JSONObject? = null
            val apiText = httpGetText("$API_BASE/api/cloudinary/meta?key=${URLEncoder.encode(metaKey, "UTF-8")}", 10000)
            if (apiText != null) {
                obj = runCatching { JSONObject(apiText).optJSONObject("data") }.getOrNull()
            }
            if (obj == null) {
                val rawUrl = "https://res.cloudinary.com/$CLOUDINARY_CLOUD/raw/upload/my-girls/meta/${URLEncoder.encode(metaKey, "UTF-8")}?_t=${System.currentTimeMillis()}"
                val rawText = httpGetText(rawUrl, 10000)
                if (rawText != null) {
                    obj = runCatching { JSONObject(rawText) }.getOrNull()
                }
            }
            val slots = mutableListOf<CharacterAvatarSlot>()
            val seen = HashSet<String>()
            fun addSlot(label: String, key: String) {
                val u = obj?.optString(key, "")?.trim().orEmpty()
                if ((u.startsWith("http://") || u.startsWith("https://")) && seen.add(u)) {
                    slots.add(CharacterAvatarSlot(label, u))
                }
            }
            addSlot("Main Avatar", "avatarPhotoUri")
            addSlot("Normal Mode", "normalAvatarUri")
            addSlot("Presana Mode", "presanaAvatarUri")
            synchronized(avatarSlotCache) {
                avatarSlotCache[charId] = slots
            }
            slots
        }

    suspend fun downloadUrlToCache(context: Context, rawUrl: String, prefix: String = "ff_bridge"): Result<Uri> =
        withContext(Dispatchers.IO) {
            runCatching {
                val clean = rawUrl.trim()
                when {
                    clean.startsWith("http://", ignoreCase = true) || clean.startsWith("https://", ignoreCase = true) -> {
                        val conn = (URL(clean).openConnection() as HttpURLConnection).apply {
                            requestMethod = "GET"
                            connectTimeout = 15000
                            readTimeout = 25000
                            instanceFollowRedirects = true
                        }
                        try {
                            if (conn.responseCode !in 200..299) {
                                error("HTTP ${conn.responseCode}")
                            }
                            val dir = File(context.cacheDir, "cloud_bridge").apply { mkdirs() }
                            val outFile = File(dir, "${prefix}_${System.currentTimeMillis()}.jpg")
                            BufferedInputStream(conn.inputStream).use { input ->
                                outFile.outputStream().use { output -> input.copyTo(output) }
                            }
                            if (!outFile.exists() || outFile.length() == 0L) error("Empty image")
                            Uri.fromFile(outFile)
                        } finally {
                            conn.disconnect()
                        }
                    }
                    clean.startsWith("file://", ignoreCase = true) -> Uri.parse(clean)
                    clean.startsWith("/") -> Uri.fromFile(File(clean))
                    else -> Uri.parse(clean)
                }
            }
        }

    suspend fun fetchPhotoStyles(): List<CloudPhotoStyle> = withContext(Dispatchers.IO) {
        val text = httpGetText("$API_BASE/api/photo-styles", 12000)
        if (text != null) {
            val arr = runCatching { JSONObject(text).optJSONArray("styles") }.getOrNull()
            if (arr != null) {
                val live = mutableListOf<CloudPhotoStyle>()
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    if (!o.optBoolean("isActive", true)) continue
                    val folderName = o.optString("folderName").trim()
                    val name = o.optString("name").trim()
                    if (folderName.isNotEmpty() && name.isNotEmpty()) {
                        live.add(CloudPhotoStyle(folderName, name, folderName))
                    }
                }
                if (live.isNotEmpty()) return@withContext live
            }
        }
        defaultStyles
    }

    private fun isImageUrl(url: String, resourceType: String): Boolean {
        if (resourceType == "raw" || resourceType == "video") return false
        if (url.contains("/raw/upload/") || url.contains("/video/upload/")) return false
        val lower = url.substringBefore('?').lowercase()
        if (lower.endsWith(".zip") || lower.endsWith(".pdf") || lower.endsWith(".json") ||
            lower.endsWith(".txt") || lower.endsWith(".mp4") || lower.endsWith(".mov")) {
            return false
        }
        return true
    }

    private fun makeThumbUrl(url: String): String {
        val idx = url.indexOf("/image/upload/")
        if (idx >= 0) {
            val prefix = url.substring(0, idx + "/image/upload/".length)
            val rest = url.substring(idx + "/image/upload/".length)
            if (!rest.startsWith("w_")) {
                return "${prefix}w_360,c_fill,q_auto,f_auto/$rest"
            }
        }
        return url
    }

    suspend fun fetchFolderPhotos(charId: String, styleId: String): List<CloudPhotoItem> = withContext(Dispatchers.IO) {
        val folder = folderFor(charId, styleId)
        val out = mutableListOf<CloudPhotoItem>()
        val seenIds = mutableSetOf<String>()

        fun addItem(url: String?, publicId: String?, resourceType: String = "image") {
            val u = url?.trim().orEmpty()
            val pid = publicId?.trim().orEmpty()
            if (u.isEmpty() || pid.isEmpty() || !isImageUrl(u, resourceType)) return
            if (seenIds.add(pid)) {
                out.add(CloudPhotoItem(url = u, thumbnailUrl = makeThumbUrl(u), publicId = pid))
            }
        }

        // 1. Primary: Render backend /api/cloudinary/list
        val encodedFolder = URLEncoder.encode(folder, "UTF-8")
        val apiResp = httpGetText("$API_BASE/api/cloudinary/list?folder=$encodedFolder", 15000)
        if (apiResp != null) {
            val arr = runCatching { JSONObject(apiResp).optJSONArray("images") }.getOrNull()
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    addItem(
                        o.optString("url"),
                        o.optString("public_id"),
                        o.optString("resource_type", "image"),
                    )
                }
                if (out.isNotEmpty()) return@withContext out
            }
        }

        // 2. Fallback: Direct Cloudinary raw meta track list
        val trackUrl = "https://res.cloudinary.com/$CLOUDINARY_CLOUD/raw/upload/my-girls/meta/${trackMetaKey(folder)}?_t=${System.currentTimeMillis()}"
        val trackResp = httpGetText(trackUrl, 12000)
        if (trackResp != null) {
            val arr = runCatching { JSONArray(trackResp) }.getOrNull()
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    addItem(o.optString("url"), o.optString("public_id"))
                }
                if (out.isNotEmpty()) return@withContext out
            }
        }

        // 3. Fallback: Cloudinary public tag list
        val tag = URLEncoder.encode(folderToTag(folder), "UTF-8")
        val tagResp = httpGetText("https://res.cloudinary.com/$CLOUDINARY_CLOUD/image/list/$tag.json", 12000)
        if (tagResp != null) {
            val arr = runCatching { JSONObject(tagResp).optJSONArray("resources") }.getOrNull()
            if (arr != null) {
                for (i in 0 until arr.length()) {
                    val o = arr.optJSONObject(i) ?: continue
                    val pid = o.optString("public_id")
                    if (pid.isNotEmpty()) {
                        addItem("https://res.cloudinary.com/$CLOUDINARY_CLOUD/image/upload/$pid", pid)
                    }
                }
            }
        }

        out
    }

    suspend fun loadThumbBitmap(url: String): Bitmap? = withContext(Dispatchers.IO) {
        thumbCache.get(url)?.let { return@withContext it }
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 12000
            readTimeout = 15000
        }
        try {
            if (conn.responseCode !in 200..299) return@withContext null
            val bytes = BufferedInputStream(conn.inputStream).use { it.readBytes() }
            val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, opts)
            var sample = 1
            while (opts.outWidth / sample > 480 || opts.outHeight / sample > 480) sample *= 2
            val decOpts = BitmapFactory.Options().apply {
                inSampleSize = sample
                inPreferredConfig = Bitmap.Config.ARGB_8888
            }
            val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, decOpts) ?: return@withContext null
            thumbCache.put(url, bmp)
            bmp
        } catch (_: Throwable) {
            null
        } finally {
            conn.disconnect()
        }
    }

    suspend fun downloadPhotoToCache(context: Context, photo: CloudPhotoItem): Result<Uri> = withContext(Dispatchers.IO) {
        runCatching {
            val dir = File(context.cacheDir, "cloud_picks").apply { mkdirs() }
            val clean = photo.url.substringBefore('?').lowercase()
            val ext = when {
                clean.endsWith(".png") -> "png"
                clean.endsWith(".webp") -> "webp"
                else -> "jpg"
            }
            val outFile = File(dir, "cloud_${System.currentTimeMillis()}.$ext")
            val conn = (URL(photo.url).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 20000
                readTimeout = 30000
            }
            try {
                if (conn.responseCode !in 200..299) {
                    error("Cloud download failed (HTTP ${conn.responseCode})")
                }
                conn.inputStream.use { inp ->
                    outFile.outputStream().use { out -> inp.copyTo(out) }
                }
            } finally {
                conn.disconnect()
            }
            if (outFile.length() == 0L) error("Downloaded image is empty")
            Uri.fromFile(outFile)
        }
    }

    suspend fun uploadBitmapToCloud(
        context: Context,
        bitmap: Bitmap,
        charId: String,
        styleId: String,
    ): Result<CloudUploadResult> = withContext(Dispatchers.IO) {
        runCatching {
            val folder = folderFor(charId, styleId)
            val tag = folderToTag(folder)

            httpPostJson(
                "$API_BASE/api/cloudinary/create-folder",
                JSONObject().put("folder", folder).toString(),
                timeoutMs = 10000,
            )

            val baos = ByteArrayOutputStream()
            if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, baos)) {
                error("PNG encode failed")
            }
            val imageBytes = baos.toByteArray()
            val fileName = "facefusion_${System.currentTimeMillis()}.png"

            val boundary = "----MdwCloudBoundary${System.currentTimeMillis()}"
            val endpoint = URL("https://api.cloudinary.com/v1_1/$CLOUDINARY_CLOUD/image/upload")
            val conn = (endpoint.openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                doOutput = true
                connectTimeout = 30000
                readTimeout = 60000
                setRequestProperty("Content-Type", "multipart/form-data; boundary=$boundary")
            }

            val respBody = try {
                DataOutputStream(conn.outputStream).use { out ->
                    fun writeField(name: String, value: String) {
                        out.writeBytes("--$boundary\r\n")
                        out.writeBytes("Content-Disposition: form-data; name=\"$name\"\r\n\r\n")
                        out.write(value.toByteArray(Charsets.UTF_8))
                        out.writeBytes("\r\n")
                    }
                    writeField("upload_preset", CLOUDINARY_PRESET)
                    writeField("folder", folder)
                    writeField("tags", tag)

                    out.writeBytes("--$boundary\r\n")
                    out.writeBytes("Content-Disposition: form-data; name=\"file\"; filename=\"$fileName\"\r\n")
                    out.writeBytes("Content-Type: image/png\r\n\r\n")
                    out.write(imageBytes)
                    out.writeBytes("\r\n--$boundary--\r\n")
                    out.flush()
                }
                val code = conn.responseCode
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
                if (code !in 200..299) {
                    val msg = runCatching { JSONObject(text).optJSONObject("error")?.optString("message") }.getOrNull()
                    error(msg ?: "Cloudinary upload HTTP $code")
                }
                text
            } finally {
                conn.disconnect()
            }

            val json = JSONObject(respBody)
            val secureUrl = json.optString("secure_url").trim()
            val publicId = json.optString("public_id").trim()
            if (secureUrl.isEmpty() || publicId.isEmpty()) {
                error("Cloudinary did not return URL")
            }

            httpPostJson(
                "$API_BASE/api/cloudinary/track",
                JSONObject()
                    .put("folder", folder)
                    .put("public_id", publicId)
                    .put("url", secureUrl)
                    .toString(),
                timeoutMs = 25000,
            )

            queueRnSyncTrack(context, folder, charId, styleId, publicId, secureUrl)

            CloudUploadResult(url = secureUrl, publicId = publicId, folder = folder)
        }
    }

    private fun queueRnSyncTrack(
        context: Context,
        folder: String,
        charId: String,
        styleId: String,
        publicId: String,
        url: String,
    ) {
        runCatching {
            val prefs = context.getSharedPreferences(SYNC_PREFS, Context.MODE_PRIVATE)
            val existingRaw = prefs.getString(KEY_PENDING_TRACKS, "[]") ?: "[]"
            val arr = JSONArray(existingRaw)
            arr.put(
                JSONObject()
                    .put("folder", folder)
                    .put("charId", charId)
                    .put("styleId", styleId)
                    .put("public_id", publicId)
                    .put("url", url)
            )
            prefs.edit().putString(KEY_PENDING_TRACKS, arr.toString()).apply()
        }
    }

    fun consumePendingSyncTracks(context: Context): String {
        val prefs = context.getSharedPreferences(SYNC_PREFS, Context.MODE_PRIVATE)
        val raw = prefs.getString(KEY_PENDING_TRACKS, "[]") ?: "[]"
        if (raw != "[]") {
            prefs.edit().remove(KEY_PENDING_TRACKS).apply()
        }
        return raw
    }

    fun getSavedCustomFolder(context: Context): Pair<Uri, String>? {
        val prefs = context.getSharedPreferences(SAVE_PREFS, Context.MODE_PRIVATE)
        val uriStr = prefs.getString(KEY_TREE_URI, null) ?: return null
        val label = prefs.getString(KEY_TREE_LABEL, null) ?: "Custom Folder"
        val uri = runCatching { Uri.parse(uriStr) }.getOrNull() ?: return null
        val hasPerm = context.contentResolver.persistedUriPermissions.any {
            it.uri == uri && it.isWritePermission
        }
        return if (hasPerm) uri to label else null
    }

    fun setSavedCustomFolder(context: Context, treeUri: Uri): String {
        val docId = runCatching { DocumentsContract.getTreeDocumentId(treeUri) }.getOrNull()
        val pretty = docId?.substringAfter(':', docId)?.ifBlank { docId }
            ?: DocumentFile.fromTreeUri(context, treeUri)?.name
            ?: "Selected Folder"
        context.getSharedPreferences(SAVE_PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_TREE_URI, treeUri.toString())
            .putString(KEY_TREE_LABEL, pretty)
            .apply()
        return pretty
    }

    suspend fun saveBitmapToTreeFolder(
        context: Context,
        treeUri: Uri,
        bitmap: Bitmap,
        displayName: String,
    ): Result<Uri> = withContext(Dispatchers.IO) {
        runCatching {
            val dir = DocumentFile.fromTreeUri(context, treeUri)
                ?: error("Cannot access selected folder")
            val doc = dir.createFile("image/png", displayName)
                ?: error("Folder refused creating file")
            context.contentResolver.openOutputStream(doc.uri)?.use { out ->
                if (!bitmap.compress(Bitmap.CompressFormat.PNG, 100, out)) {
                    error("PNG write failed")
                }
            } ?: error("Cannot open folder output stream")
            doc.uri
        }
    }

    suspend fun saveFileToTreeFolder(
        context: Context,
        treeUri: Uri,
        file: File,
        mimeType: String,
        displayName: String,
    ): Result<Uri> = withContext(Dispatchers.IO) {
        runCatching {
            val dir = DocumentFile.fromTreeUri(context, treeUri)
                ?: error("Cannot access selected folder")
            val doc = dir.createFile(mimeType, displayName)
                ?: error("Folder refused creating file")
            context.contentResolver.openOutputStream(doc.uri)?.use { out ->
                file.inputStream().use { inp -> inp.copyTo(out) }
            } ?: error("Cannot open folder output stream")
            doc.uri
        }
    }
}
