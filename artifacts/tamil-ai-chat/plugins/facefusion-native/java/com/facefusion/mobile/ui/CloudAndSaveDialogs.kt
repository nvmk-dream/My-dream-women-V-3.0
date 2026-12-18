package com.facefusion.mobile.ui

import android.graphics.Bitmap
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.facefusion.mobile.cloud.AiGirlsCloudRepository
import com.facefusion.mobile.cloud.CharacterAvatarSlot
import com.facefusion.mobile.cloud.CloudCharacter
import com.facefusion.mobile.cloud.CloudPhotoItem
import com.facefusion.mobile.cloud.CloudPhotoStyle
import com.facefusion.mobile.cloud.CloudUploadResult
import com.smk1.tamilaichat.R
import kotlinx.coroutines.launch

enum class CloudPickTarget { SOURCE, TARGET }

private enum class SavePopupStep { ROOT, GALLERY_FOLDER, CLOUD_CHAR, CLOUD_STYLE, CLOUD_CONFIRM }

private fun parseColorOrDefault(hex: String, fallback: Color): Color {
    return runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrElse { fallback }
}

@Composable
fun AiGirlsCloudPickerDialog(
    targetType: CloudPickTarget,
    onPickedUri: (Uri) -> Unit,
    onDismiss: () -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()

    var depth by remember { mutableIntStateOf(0) }
    var characters by remember { mutableStateOf<List<CloudCharacter>>(emptyList()) }
    var styles by remember { mutableStateOf<List<CloudPhotoStyle>>(emptyList()) }
    var photos by remember { mutableStateOf<List<CloudPhotoItem>>(emptyList()) }

    var selectedChar by remember { mutableStateOf<CloudCharacter?>(null) }
    var selectedStyle by remember { mutableStateOf<CloudPhotoStyle?>(null) }

    var loadingList by remember { mutableStateOf(true) }
    var downloadingPhoto by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }
    var refreshNonce by remember { mutableIntStateOf(0) }

    LaunchedEffect(refreshNonce) {
        loadingList = true
        errorMsg = null
        val chars = AiGirlsCloudRepository.fetchCharacters()
        val photoStyles = AiGirlsCloudRepository.fetchPhotoStyles()
        characters = chars
        styles = photoStyles
        if (depth == 2 && selectedChar != null) {
            val ch = selectedChar!!
            val stId = if (ch.isCommon) "common" else selectedStyle?.folderName ?: "normal"
            photos = AiGirlsCloudRepository.fetchFolderPhotos(ch.id, stId)
        }
        loadingList = false
    }

    LaunchedEffect(depth, selectedChar?.id, selectedStyle?.folderName) {
        if (depth == 2 && selectedChar != null) {
            loadingList = true
            errorMsg = null
            val ch = selectedChar!!
            val stId = if (ch.isCommon) "common" else selectedStyle?.folderName ?: "normal"
            photos = AiGirlsCloudRepository.fetchFolderPhotos(ch.id, stId)
            loadingList = false
        }
    }

    Dialog(
        onDismissRequest = { if (!downloadingPhoto) onDismiss() },
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth(0.94f)
                .heightIn(min = 380.dp, max = 640.dp),
            shape = RoundedCornerShape(24.dp),
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.5.dp, MaterialTheme.colorScheme.outline),
            shadowElevation = 10.dp,
        ) {
            Column(Modifier.fillMaxWidth().padding(16.dp)) {
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    if (depth > 0) {
                        IconButton(
                            onClick = {
                                if (depth == 2 && selectedChar?.isCommon == true) {
                                    depth = 0
                                    selectedChar = null
                                    selectedStyle = null
                                    photos = emptyList()
                                } else if (depth == 2) {
                                    depth = 1
                                    selectedStyle = null
                                    photos = emptyList()
                                } else {
                                    depth = 0
                                    selectedChar = null
                                }
                            },
                            enabled = !downloadingPhoto,
                            modifier = Modifier.size(36.dp),
                        ) {
                            Icon(
                                Icons.AutoMirrored.Filled.ArrowBack,
                                contentDescription = "Back",
                                tint = MaterialTheme.colorScheme.primary,
                            )
                        }
                    } else {
                        Surface(
                            modifier = Modifier.size(36.dp),
                            shape = CircleShape,
                            color = MaterialTheme.colorScheme.primaryContainer,
                        ) {
                            Box(contentAlignment = Alignment.Center) {
                                Icon(
                                    painterResource(R.drawable.ic_cloud),
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.primary,
                                    modifier = Modifier.size(20.dp),
                                )
                            }
                        }
                    }
                    Column(Modifier.weight(1f)) {
                        Text(
                            text = if (targetType == CloudPickTarget.SOURCE)
                                "Cloud Source Face" else "Cloud Target Image",
                            fontSize = 16.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                        val crumb = buildString {
                            append("AI Girls Cloud")
                            selectedChar?.let { append(" › ${it.name}") }
                            selectedStyle?.let { if (selectedChar?.isCommon != true) append(" › ${it.name}") }
                        }
                        Text(
                            text = crumb,
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.secondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    TextButton(
                        onClick = { refreshNonce++ },
                        enabled = !loadingList && !downloadingPhoto,
                    ) {
                        Text("Sync", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                    }
                    IconButton(
                        onClick = onDismiss,
                        enabled = !downloadingPhoto,
                        modifier = Modifier.size(34.dp),
                    ) {
                        Icon(Icons.Default.Close, contentDescription = "Close")
                    }
                }

                HorizontalDivider(Modifier.padding(vertical = 8.dp))

                if (errorMsg != null) {
                    Surface(
                        color = MaterialTheme.colorScheme.errorContainer,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp),
                    ) {
                        Text(
                            text = errorMsg!!,
                            color = MaterialTheme.colorScheme.onErrorContainer,
                            fontSize = 12.sp,
                            modifier = Modifier.padding(10.dp),
                        )
                    }
                }

                Box(
                    Modifier
                        .fillMaxWidth()
                        .weight(1f, fill = false)
                        .heightIn(min = 260.dp, max = 480.dp),
                ) {
                    when {
                        loadingList -> {
                            Column(
                                Modifier.fillMaxSize(),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.Center,
                            ) {
                                CircularProgressIndicator(color = MaterialTheme.colorScheme.primary)
                                Spacer(Modifier.height(10.dp))
                                Text(
                                    "Loading from Cloud...",
                                    fontSize = 13.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }

                        depth == 0 -> {
                            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                items(characters, key = { it.id }) { ch ->
                                    val badgeColor = parseColorOrDefault(ch.colorHex, MaterialTheme.colorScheme.primary)
                                    Surface(
                                        onClick = {
                                            selectedChar = ch
                                            selectedStyle = null
                                            depth = if (ch.isCommon) 2 else 1
                                        },
                                        shape = RoundedCornerShape(16.dp),
                                        color = if (ch.isCommon)
                                            MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.65f)
                                        else MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f),
                                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    ) {
                                        Row(
                                            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                                        ) {
                                            Surface(
                                                modifier = Modifier.size(38.dp),
                                                shape = CircleShape,
                                                color = badgeColor,
                                            ) {
                                                Box(contentAlignment = Alignment.Center) {
                                                    if (ch.isCommon) {
                                                        Icon(
                                                            painterResource(R.drawable.ic_folder),
                                                            contentDescription = null,
                                                            tint = Color.White,
                                                            modifier = Modifier.size(20.dp),
                                                        )
                                                    } else {
                                                        Text(
                                                            ch.letter,
                                                            color = Color.White,
                                                            fontWeight = FontWeight.Bold,
                                                            fontSize = 14.sp,
                                                        )
                                                    }
                                                }
                                            }
                                            Column(Modifier.weight(1f)) {
                                                Text(
                                                    ch.name,
                                                    fontWeight = FontWeight.Bold,
                                                    fontSize = 14.sp,
                                                    color = MaterialTheme.colorScheme.onSurface,
                                                )
                                                Text(
                                                    if (ch.id == "avatars") "my-girls/avatars" else if (ch.isCommon) "my-girls/common"
                                                    else "Select Photo Style Subfolder",
                                                    fontSize = 11.sp,
                                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                )
                                            }
                                            Text(
                                                "›",
                                                fontSize = 20.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = MaterialTheme.colorScheme.primary,
                                            )
                                        }
                                    }
                                }
                            }
                        }

                        depth == 1 -> {
                            LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                items(styles, key = { it.folderName }) { st ->
                                    Surface(
                                        onClick = {
                                            selectedStyle = st
                                            depth = 2
                                        },
                                        shape = RoundedCornerShape(16.dp),
                                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f),
                                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    ) {
                                        Row(
                                            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 11.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                                        ) {
                                            Surface(
                                                modifier = Modifier.size(34.dp),
                                                shape = CircleShape,
                                                color = MaterialTheme.colorScheme.primaryContainer,
                                            ) {
                                                Box(contentAlignment = Alignment.Center) {
                                                    Icon(
                                                        painterResource(R.drawable.ic_folder),
                                                        contentDescription = null,
                                                        tint = MaterialTheme.colorScheme.primary,
                                                        modifier = Modifier.size(18.dp),
                                                    )
                                                }
                                            }
                                            Column(Modifier.weight(1f)) {
                                                Text(
                                                    st.name,
                                                    fontWeight = FontWeight.Bold,
                                                    fontSize = 14.sp,
                                                    color = MaterialTheme.colorScheme.onSurface,
                                                )
                                                Text(
                                                    "my-girls/${selectedChar?.id}/${st.folderName}",
                                                    fontSize = 11.sp,
                                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                )
                                            }
                                            Text(
                                                "›",
                                                fontSize = 20.sp,
                                                fontWeight = FontWeight.Bold,
                                                color = MaterialTheme.colorScheme.primary,
                                            )
                                        }
                                    }
                                }
                            }
                        }

                        photos.isEmpty() -> {
                            Column(
                                Modifier.fillMaxSize().padding(20.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.Center,
                            ) {
                                Icon(
                                    painterResource(R.drawable.ic_cloud),
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.size(40.dp),
                                )
                                Spacer(Modifier.height(8.dp))
                                Text(
                                    "No photos in this Cloud folder yet",
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 14.sp,
                                    textAlign = TextAlign.Center,
                                )
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    "Upload photos in AI Girls Cloud or save a Face Swap output here.",
                                    fontSize = 12.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    textAlign = TextAlign.Center,
                                )
                            }
                        }

                        else -> {
                            LazyVerticalGrid(
                                columns = GridCells.Fixed(3),
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                                modifier = Modifier.fillMaxSize(),
                            ) {
                                items(photos, key = { it.publicId }) { photo ->
                                    CloudPhotoGridTile(
                                        photo = photo,
                                        enabled = !downloadingPhoto,
                                        onClick = {
                                            if (downloadingPhoto) return@CloudPhotoGridTile
                                            downloadingPhoto = true
                                            errorMsg = null
                                            scope.launch {
                                                val res = AiGirlsCloudRepository.downloadPhotoToCache(ctx, photo)
                                                downloadingPhoto = false
                                                res.onSuccess { uri ->
                                                    onPickedUri(uri)
                                                }.onFailure { err ->
                                                    errorMsg = err.message ?: "Download failed"
                                                }
                                            }
                                        },
                                    )
                                }
                            }
                        }
                    }

                    if (downloadingPhoto) {
                        Surface(
                            color = MaterialTheme.colorScheme.surface.copy(alpha = 0.88f),
                            modifier = Modifier.fillMaxSize(),
                        ) {
                            Column(
                                Modifier.fillMaxSize(),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.Center,
                            ) {
                                CircularProgressIndicator(color = MaterialTheme.colorScheme.primary)
                                Spacer(Modifier.height(10.dp))
                                Text(
                                    "Loading photo from Cloud...",
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 13.sp,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CloudPhotoGridTile(
    photo: CloudPhotoItem,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    var bmp by remember(photo.thumbnailUrl) { mutableStateOf<Bitmap?>(null) }
    LaunchedEffect(photo.thumbnailUrl) {
        bmp = AiGirlsCloudRepository.loadThumbBitmap(photo.thumbnailUrl)
    }
    Box(
        modifier = Modifier
            .aspectRatio(0.85f)
            .clip(RoundedCornerShape(12.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(12.dp))
            .clickable(enabled = enabled, onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        if (bmp != null) {
            Image(
                bitmap = bmp!!.asImageBitmap(),
                contentDescription = photo.publicId,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize(),
            )
        } else {
            CircularProgressIndicator(modifier = Modifier.size(20.dp), strokeWidth = 2.dp)
        }
    }
}

@Composable
fun SaveDestinationDialog(
    hasPhotoOutput: Boolean,
    hasVideoOutput: Boolean,
    previewBitmap: Bitmap?,
    customFolderLabel: String?,
    hasCustomFolder: Boolean,
    onPickCustomFolder: () -> Unit,
    onSaveToCustomFolder: () -> Unit,
    onSaveToDefaultGallery: () -> Unit,
    onUploadToCloud: suspend (charId: String, styleId: String) -> Result<CloudUploadResult>,
    onDismiss: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var step by remember { mutableStateOf(SavePopupStep.ROOT) }
    var characters by remember { mutableStateOf<List<CloudCharacter>>(emptyList()) }
    var styles by remember { mutableStateOf<List<CloudPhotoStyle>>(emptyList()) }
    var loadingCloudMeta by remember { mutableStateOf(false) }

    var pickedChar by remember { mutableStateOf<CloudCharacter?>(null) }
    var pickedStyle by remember { mutableStateOf<CloudPhotoStyle?>(null) }

    var uploading by remember { mutableStateOf(false) }
    var uploadError by remember { mutableStateOf<String?>(null) }
    var uploadSuccess by remember { mutableStateOf<CloudUploadResult?>(null) }

    LaunchedEffect(step) {
        if ((step == SavePopupStep.CLOUD_CHAR || step == SavePopupStep.CLOUD_STYLE) &&
            (characters.isEmpty() || styles.isEmpty())
        ) {
            loadingCloudMeta = true
            characters = AiGirlsCloudRepository.fetchCharacters()
            styles = AiGirlsCloudRepository.fetchPhotoStyles()
            loadingCloudMeta = false
        }
    }

    Dialog(
        onDismissRequest = { if (!uploading) onDismiss() },
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth(0.92f)
                .heightIn(max = 620.dp),
            shape = RoundedCornerShape(24.dp),
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.5.dp, MaterialTheme.colorScheme.outline),
            shadowElevation = 10.dp,
        ) {
            Column(Modifier.fillMaxWidth().padding(16.dp)) {
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    if (step != SavePopupStep.ROOT && !uploading) {
                        IconButton(
                            onClick = {
                                uploadError = null
                                uploadSuccess = null
                                step = when (step) {
                                    SavePopupStep.GALLERY_FOLDER -> SavePopupStep.ROOT
                                    SavePopupStep.CLOUD_CHAR -> SavePopupStep.ROOT
                                    SavePopupStep.CLOUD_STYLE -> SavePopupStep.CLOUD_CHAR
                                    SavePopupStep.CLOUD_CONFIRM ->
                                        if (pickedChar?.isCommon == true) SavePopupStep.CLOUD_CHAR
                                        else SavePopupStep.CLOUD_STYLE
                                    SavePopupStep.ROOT -> SavePopupStep.ROOT
                                }
                            },
                            modifier = Modifier.size(34.dp),
                        ) {
                            Icon(
                                Icons.AutoMirrored.Filled.ArrowBack,
                                contentDescription = "Back",
                                tint = MaterialTheme.colorScheme.primary,
                            )
                        }
                    }
                    Column(Modifier.weight(1f)) {
                        Text(
                            text = when (step) {
                                SavePopupStep.ROOT -> "Save Output To..."
                                SavePopupStep.GALLERY_FOLDER -> "Save Gallery → Folder"
                                SavePopupStep.CLOUD_CHAR -> "Save Cloud → Character"
                                SavePopupStep.CLOUD_STYLE -> "Save Cloud → Photo Style"
                                SavePopupStep.CLOUD_CONFIRM -> "Save to AI Girls Cloud"
                            },
                            fontSize = 17.sp,
                            fontWeight = FontWeight.ExtraBold,
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                        Text(
                            text = when (step) {
                                SavePopupStep.ROOT -> "Choose Mobile Gallery or AI Girls Cloud"
                                SavePopupStep.GALLERY_FOLDER -> "Mobile Custom Folder Select → Save"
                                SavePopupStep.CLOUD_CHAR -> "Select Character Folder (or Common)"
                                SavePopupStep.CLOUD_STYLE -> "${pickedChar?.name ?: ""} → Select Photo Style"
                                SavePopupStep.CLOUD_CONFIRM -> "Upload directly to Cloudinary Cloud"
                            },
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.secondary,
                        )
                    }
                    IconButton(
                        onClick = onDismiss,
                        enabled = !uploading,
                        modifier = Modifier.size(34.dp),
                    ) {
                        Icon(Icons.Default.Close, contentDescription = "Close")
                    }
                }

                HorizontalDivider(Modifier.padding(vertical = 10.dp))

                when (step) {
                    SavePopupStep.ROOT -> {
                        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            Surface(
                                onClick = { step = SavePopupStep.GALLERY_FOLDER },
                                shape = RoundedCornerShape(18.dp),
                                color = MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.55f),
                                border = BorderStroke(1.2.dp, MaterialTheme.colorScheme.outline),
                            ) {
                                Row(
                                    Modifier.fillMaxWidth().padding(14.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                                ) {
                                    Surface(
                                        modifier = Modifier.size(44.dp),
                                        shape = CircleShape,
                                        color = MaterialTheme.colorScheme.secondary,
                                    ) {
                                        Box(contentAlignment = Alignment.Center) {
                                            Icon(
                                                painterResource(R.drawable.ic_folder),
                                                contentDescription = null,
                                                tint = Color.White,
                                                modifier = Modifier.size(22.dp),
                                            )
                                        }
                                    }
                                    Column(Modifier.weight(1f)) {
                                        Text(
                                            "Save Gallery",
                                            fontWeight = FontWeight.ExtraBold,
                                            fontSize = 15.sp,
                                            color = MaterialTheme.colorScheme.onSurface,
                                        )
                                        Text(
                                            "Mobile Custom Folder Select → Save",
                                            fontSize = 12.sp,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                    Text("›", fontSize = 22.sp, fontWeight = FontWeight.Bold)
                                }
                            }

                            Surface(
                                onClick = {
                                    if (hasPhotoOutput) step = SavePopupStep.CLOUD_CHAR
                                },
                                enabled = hasPhotoOutput,
                                shape = RoundedCornerShape(18.dp),
                                color = if (hasPhotoOutput)
                                    MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.65f)
                                else MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.4f),
                                border = BorderStroke(
                                    1.2.dp,
                                    if (hasPhotoOutput) MaterialTheme.colorScheme.primary
                                    else MaterialTheme.colorScheme.outlineVariant,
                                ),
                            ) {
                                Row(
                                    Modifier.fillMaxWidth().padding(14.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                                ) {
                                    Surface(
                                        modifier = Modifier.size(44.dp),
                                        shape = CircleShape,
                                        color = if (hasPhotoOutput) MaterialTheme.colorScheme.primary
                                        else MaterialTheme.colorScheme.outline,
                                    ) {
                                        Box(contentAlignment = Alignment.Center) {
                                            Icon(
                                                painterResource(R.drawable.ic_cloud),
                                                contentDescription = null,
                                                tint = Color.White,
                                                modifier = Modifier.size(22.dp),
                                            )
                                        }
                                    }
                                    Column(Modifier.weight(1f)) {
                                        Text(
                                            "Save Cloud (AI Girls Cloud)",
                                            fontWeight = FontWeight.ExtraBold,
                                            fontSize = 15.sp,
                                            color = MaterialTheme.colorScheme.onSurface,
                                        )
                                        Text(
                                            if (hasPhotoOutput)
                                                "Character Folder → Photo Style Subfolder → Save"
                                            else if (hasVideoOutput)
                                                "Cloud save is for Photo output only"
                                            else "Swap a photo first to save to Cloud",
                                            fontSize = 12.sp,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                    if (hasPhotoOutput) {
                                        Text("›", fontSize = 22.sp, fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                        }
                    }

                    SavePopupStep.GALLERY_FOLDER -> {
                        Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                            Surface(
                                shape = RoundedCornerShape(16.dp),
                                color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                            ) {
                                Column(Modifier.fillMaxWidth().padding(14.dp)) {
                                    Text(
                                        "Selected Mobile Custom Folder",
                                        fontSize = 12.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = MaterialTheme.colorScheme.secondary,
                                    )
                                    Spacer(Modifier.height(4.dp))
                                    Text(
                                        text = if (hasCustomFolder && customFolderLabel != null)
                                            customFolderLabel
                                        else "No custom folder chosen yet",
                                        fontSize = 14.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = MaterialTheme.colorScheme.onSurface,
                                    )
                                }
                            }

                            OutlinedButton(
                                onClick = onPickCustomFolder,
                                modifier = Modifier.fillMaxWidth(),
                                shape = RoundedCornerShape(14.dp),
                            ) {
                                Icon(
                                    painterResource(R.drawable.ic_folder),
                                    contentDescription = null,
                                    modifier = Modifier.size(18.dp),
                                )
                                Spacer(Modifier.width(8.dp))
                                Text(
                                    if (hasCustomFolder) "Change Mobile Custom Folder"
                                    else "Select Mobile Custom Folder",
                                    fontWeight = FontWeight.Bold,
                                )
                            }

                            Button(
                                onClick = {
                                    onSaveToCustomFolder()
                                    onDismiss()
                                },
                                enabled = hasCustomFolder,
                                modifier = Modifier.fillMaxWidth(),
                                shape = RoundedCornerShape(14.dp),
                            ) {
                                Icon(IconDownload, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(8.dp))
                                Text("Save to Custom Folder", fontWeight = FontWeight.ExtraBold)
                            }

                            HorizontalDivider()

                            TextButton(
                                onClick = {
                                    onSaveToDefaultGallery()
                                    onDismiss()
                                },
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Text(
                                    if (hasVideoOutput && !hasPhotoOutput)
                                        "Or Save to Default Gallery (Movies/FaceFusion)"
                                    else "Or Save to Default Gallery (Pictures/FaceFusion)",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                )
                            }
                        }
                    }

                    SavePopupStep.CLOUD_CHAR -> {
                        if (loadingCloudMeta) {
                            Box(Modifier.fillMaxWidth().height(220.dp), contentAlignment = Alignment.Center) {
                                CircularProgressIndicator()
                            }
                        } else {
                            LazyColumn(
                                Modifier.fillMaxWidth().heightIn(max = 420.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                items(characters, key = { it.id }) { ch ->
                                    val badgeColor = parseColorOrDefault(ch.colorHex, MaterialTheme.colorScheme.primary)
                                    Surface(
                                        onClick = {
                                            pickedChar = ch
                                            pickedStyle = null
                                            uploadError = null
                                            uploadSuccess = null
                                            step = if (ch.isCommon) {
                                                SavePopupStep.CLOUD_CONFIRM
                                            } else {
                                                SavePopupStep.CLOUD_STYLE
                                            }
                                        },
                                        shape = RoundedCornerShape(14.dp),
                                        color = if (ch.isCommon)
                                            MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.6f)
                                        else MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f),
                                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    ) {
                                        Row(
                                            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(12.dp),
                                        ) {
                                            Surface(Modifier.size(36.dp), shape = CircleShape, color = badgeColor) {
                                                Box(contentAlignment = Alignment.Center) {
                                                    if (ch.isCommon) {
                                                        Icon(
                                                            painterResource(R.drawable.ic_folder),
                                                            contentDescription = null,
                                                            tint = Color.White,
                                                            modifier = Modifier.size(18.dp),
                                                        )
                                                    } else {
                                                        Text(ch.letter, color = Color.White, fontWeight = FontWeight.Bold)
                                                    }
                                                }
                                            }
                                            Text(
                                                ch.name,
                                                fontWeight = FontWeight.Bold,
                                                fontSize = 14.sp,
                                                modifier = Modifier.weight(1f),
                                            )
                                            Text("›", fontSize = 20.sp, color = MaterialTheme.colorScheme.primary)
                                        }
                                    }
                                }
                            }
                        }
                    }

                    SavePopupStep.CLOUD_STYLE -> {
                        if (loadingCloudMeta) {
                            Box(Modifier.fillMaxWidth().height(220.dp), contentAlignment = Alignment.Center) {
                                CircularProgressIndicator()
                            }
                        } else {
                            LazyColumn(
                                Modifier.fillMaxWidth().heightIn(max = 420.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp),
                            ) {
                                items(styles, key = { it.folderName }) { st ->
                                    Surface(
                                        onClick = {
                                            pickedStyle = st
                                            uploadError = null
                                            uploadSuccess = null
                                            step = SavePopupStep.CLOUD_CONFIRM
                                        },
                                        shape = RoundedCornerShape(14.dp),
                                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f),
                                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                    ) {
                                        Row(
                                            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 11.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                                        ) {
                                            Icon(
                                                painterResource(R.drawable.ic_folder),
                                                contentDescription = null,
                                                tint = MaterialTheme.colorScheme.primary,
                                                modifier = Modifier.size(20.dp),
                                            )
                                            Column(Modifier.weight(1f)) {
                                                Text(st.name, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                                Text(
                                                    "my-girls/${pickedChar?.id}/${st.folderName}",
                                                    fontSize = 11.sp,
                                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                                )
                                            }
                                            Text("›", fontSize = 20.sp, color = MaterialTheme.colorScheme.primary)
                                        }
                                    }
                                }
                            }
                        }
                    }

                    SavePopupStep.CLOUD_CONFIRM -> {
                        val charObj = pickedChar
                        val charId = charObj?.id ?: "common"
                        val styleId = if (charObj?.isCommon == true) "common" else pickedStyle?.folderName ?: "normal"
                        val targetFolder = AiGirlsCloudRepository.folderFor(charId, styleId)

                        Column(
                            Modifier.fillMaxWidth(),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(12.dp),
                        ) {
                            if (previewBitmap != null) {
                                Image(
                                    bitmap = previewBitmap.asImageBitmap(),
                                    contentDescription = "Output preview",
                                    contentScale = ContentScale.Fit,
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .height(170.dp)
                                        .clip(RoundedCornerShape(14.dp))
                                        .background(MaterialTheme.colorScheme.surfaceVariant),
                                )
                            }

                            Surface(
                                shape = RoundedCornerShape(14.dp),
                                color = MaterialTheme.colorScheme.secondaryContainer.copy(alpha = 0.6f),
                                modifier = Modifier.fillMaxWidth(),
                            ) {
                                Column(Modifier.padding(12.dp)) {
                                    Text(
                                        "Cloud Destination",
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = MaterialTheme.colorScheme.secondary,
                                    )
                                    Text(
                                        if (charObj?.id == "avatars") "Avatars" else if (charObj?.isCommon == true) "Common"
                                        else "${charObj?.name ?: charId} → ${pickedStyle?.name ?: styleId}",
                                        fontSize = 14.sp,
                                        fontWeight = FontWeight.ExtraBold,
                                    )
                                    Text(
                                        "Cloudinary folder: $targetFolder",
                                        fontSize = 11.sp,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }

                            if (uploadError != null) {
                                Surface(
                                    color = MaterialTheme.colorScheme.errorContainer,
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    Text(
                                        uploadError!!,
                                        color = MaterialTheme.colorScheme.onErrorContainer,
                                        fontSize = 12.sp,
                                        modifier = Modifier.padding(10.dp),
                                    )
                                }
                            }

                            if (uploadSuccess != null) {
                                Surface(
                                    color = Color(0xFFDCFCE7),
                                    shape = RoundedCornerShape(12.dp),
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    Row(
                                        Modifier.padding(12.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                                    ) {
                                        Icon(
                                            Icons.Default.Check,
                                            contentDescription = null,
                                            tint = Color(0xFF15803D),
                                        )
                                        Text(
                                            "Saved directly to Cloud ($targetFolder)!",
                                            color = Color(0xFF14532D),
                                            fontWeight = FontWeight.Bold,
                                            fontSize = 13.sp,
                                        )
                                    }
                                }
                                Button(
                                    onClick = onDismiss,
                                    modifier = Modifier.fillMaxWidth(),
                                    shape = RoundedCornerShape(14.dp),
                                ) {
                                    Text("Done", fontWeight = FontWeight.Bold)
                                }
                            } else {
                                Button(
                                    onClick = {
                                        if (uploading) return@Button
                                        uploading = true
                                        uploadError = null
                                        scope.launch {
                                            val res = onUploadToCloud(charId, styleId)
                                            uploading = false
                                            res.onSuccess { uploadSuccess = it }
                                                .onFailure { uploadError = it.message ?: "Cloud upload failed" }
                                        }
                                    },
                                    enabled = !uploading,
                                    modifier = Modifier.fillMaxWidth(),
                                    shape = RoundedCornerShape(14.dp),
                                ) {
                                    if (uploading) {
                                        CircularProgressIndicator(
                                            modifier = Modifier.size(18.dp),
                                            strokeWidth = 2.dp,
                                            color = Color.White,
                                        )
                                        Spacer(Modifier.width(8.dp))
                                        Text("Uploading to Cloud...", fontWeight = FontWeight.Bold)
                                    } else {
                                        Icon(
                                            painterResource(R.drawable.ic_cloud),
                                            contentDescription = null,
                                            modifier = Modifier.size(18.dp),
                                        )
                                        Spacer(Modifier.width(8.dp))
                                        Text("Save to Cloud", fontWeight = FontWeight.ExtraBold)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun OutputFullscreenDialog(
    bitmap: Bitmap,
    onDownload: () -> Unit,
    onDismiss: () -> Unit,
) {
    val zoom = remember { ZoomState() }
    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = Color.Black.copy(alpha = 0.94f),
        ) {
            Box(Modifier.fillMaxSize()) {
                Image(
                    bitmap = bitmap.asImageBitmap(),
                    contentDescription = "Output fullscreen preview",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier
                        .fillMaxSize()
                        .pointerInput(zoom) {
                            awaitEachGesture {
                                awaitFirstDown(requireUnconsumed = false)
                                do {
                                    val ev = awaitPointerEvent()
                                    val z = ev.calculateZoom()
                                    val pan = ev.calculatePan()
                                    if (z != 1f || pan != Offset.Zero) {
                                        zoom.transform(z, pan, size.width.toFloat(), size.height.toFloat())
                                        ev.changes.forEach { it.consume() }
                                    }
                                } while (ev.changes.any { it.pressed })
                            }
                        }
                        .pointerInput(zoom) {
                            detectTapGestures(onDoubleTap = { zoom.reset() })
                        }
                        .graphicsLayer {
                            scaleX = zoom.scale
                            scaleY = zoom.scale
                            translationX = zoom.offset.x
                            translationY = zoom.offset.y
                        },
                )
                Row(
                    Modifier
                        .align(Alignment.TopEnd)
                        .statusBarsPadding()
                        .padding(16.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Button(
                        onClick = {
                            onDismiss()
                            onDownload()
                        },
                        shape = RoundedCornerShape(14.dp),
                    ) {
                        Icon(IconDownload, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Download", fontWeight = FontWeight.Bold)
                    }
                    IconButton(
                        onClick = onDismiss,
                        modifier = Modifier.background(Color.White.copy(alpha = 0.16f), CircleShape),
                    ) {
                        Icon(Icons.Default.Close, contentDescription = "Close", tint = Color.White)
                    }
                }
            }
        }
    }
}

@Composable
fun CharacterAvatarPickerDialog(
    onPickedUri: (Uri) -> Unit,
    onDismiss: () -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var characters by remember { mutableStateOf<List<CloudCharacter>>(emptyList()) }
    var loadingList by remember { mutableStateOf(true) }
    var avatarMap by remember { mutableStateOf<Map<String, List<CharacterAvatarSlot>>>(emptyMap()) }
    var thumbMap by remember { mutableStateOf<Map<String, Bitmap>>(emptyMap()) }
    var busyCharId by remember { mutableStateOf<String?>(null) }
    var statusError by remember { mutableStateOf<String?>(null) }
    var choiceChar by remember { mutableStateOf<CloudCharacter?>(null) }
    var choiceSlots by remember { mutableStateOf<List<CharacterAvatarSlot>>(emptyList()) }

    LaunchedEffect(Unit) {
        loadingList = true
        val chars = AiGirlsCloudRepository.fetchCharacters().filter { !it.isCommon }
        characters = chars
        loadingList = false
        // Fetch saved avatar URLs + thumbnails lazily in background
        chars.forEach { ch ->
            launch {
                val slots = AiGirlsCloudRepository.fetchCharacterAvatars(ch.id)
                if (slots.isNotEmpty()) {
                    avatarMap = avatarMap + (ch.id to slots)
                    val firstUrl = slots.first().url
                    val bmp = AiGirlsCloudRepository.loadThumbBitmap(firstUrl)
                    if (bmp != null) {
                        thumbMap = thumbMap + (ch.id to bmp)
                    }
                }
            }
        }
    }

    fun pickSlotUrl(url: String, tag: String) {
        busyCharId = tag
        statusError = null
        scope.launch {
            val res = AiGirlsCloudRepository.downloadUrlToCache(context, url, "char_$tag")
            busyCharId = null
            res.onSuccess { uri ->
                choiceChar = null
                choiceSlots = emptyList()
                onPickedUri(uri)
            }.onFailure { err ->
                statusError = "Avatar load failed: ${err.message ?: "network error"}"
            }
        }
    }

    Dialog(onDismissRequest = { if (busyCharId == null) onDismiss() }) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = MaterialTheme.colorScheme.surface,
            tonalElevation = 6.dp,
            modifier = Modifier.fillMaxWidth().heightIn(max = 540.dp),
        ) {
            Column(Modifier.padding(16.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            text = choiceChar?.let { "${it.name} — Avatar தேர்வு" } ?: "Select Character",
                            fontWeight = FontWeight.ExtraBold,
                            fontSize = 16.sp,
                            color = MaterialTheme.colorScheme.onSurface,
                        )
                        Text(
                            text = if (choiceChar != null)
                                "Source Face-க்கு ஒரு avatar-ஐ தட்டுங்கள்"
                            else
                                "1 avatar → உடனே set • 2-3 avatars → choice",
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    TextButton(
                        onClick = {
                            if (choiceChar != null) {
                                choiceChar = null
                                choiceSlots = emptyList()
                            } else {
                                onDismiss()
                            }
                        },
                        enabled = busyCharId == null,
                    ) {
                        Text(if (choiceChar != null) "Back" else "Close")
                    }
                }

                if (statusError != null) {
                    Spacer(Modifier.height(6.dp))
                    Text(
                        text = statusError!!,
                        fontSize = 11.sp,
                        color = MaterialTheme.colorScheme.error,
                    )
                }

                Spacer(Modifier.height(10.dp))

                when {
                    loadingList -> {
                        Box(Modifier.fillMaxWidth().height(180.dp), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator(modifier = Modifier.size(28.dp), strokeWidth = 2.5.dp)
                        }
                    }
                    choiceChar != null -> {
                        val activeChar = choiceChar!!
                        Column(
                            modifier = Modifier.fillMaxWidth(),
                            verticalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            choiceSlots.forEach { slot ->
                                var slotBmp by remember(slot.url) { mutableStateOf<Bitmap?>(null) }
                                LaunchedEffect(slot.url) {
                                    slotBmp = AiGirlsCloudRepository.loadThumbBitmap(slot.url)
                                }
                                Surface(
                                    onClick = { if (busyCharId == null) pickSlotUrl(slot.url, activeChar.id) },
                                    shape = RoundedCornerShape(14.dp),
                                    color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f),
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    Row(
                                        modifier = Modifier.padding(10.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(60.dp)
                                                .clip(RoundedCornerShape(12.dp))
                                                .background(MaterialTheme.colorScheme.surface),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            if (slotBmp != null) {
                                                Image(
                                                    bitmap = slotBmp!!.asImageBitmap(),
                                                    contentDescription = slot.label,
                                                    contentScale = ContentScale.Crop,
                                                    modifier = Modifier.fillMaxSize(),
                                                )
                                            } else {
                                                CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                                            }
                                        }
                                        Column(Modifier.weight(1f)) {
                                            Text(slot.label, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                            Text("Tap to set as Source Face", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        }
                                        if (busyCharId == activeChar.id) {
                                            CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                                        } else {
                                            Text("›", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                                        }
                                    }
                                }
                            }
                        }
                    }
                    else -> {
                        LazyColumn(
                            modifier = Modifier.fillMaxWidth().weight(1f, fill = false),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            items(characters, key = { it.id }) { ch ->
                                val slots = avatarMap[ch.id]
                                val thumb = thumbMap[ch.id]
                                val accentColor = remember(ch.colorHex) {
                                    runCatching { Color(android.graphics.Color.parseColor(ch.colorHex)) }
                                        .getOrDefault(Color(0xFF9333EA))
                                }
                                Surface(
                                    onClick = {
                                        if (busyCharId != null) return@Surface
                                        statusError = null
                                        scope.launch {
                                            busyCharId = ch.id
                                            val resolved = slots ?: AiGirlsCloudRepository.fetchCharacterAvatars(ch.id, forceRefresh = true)
                                            if (resolved.isEmpty()) {
                                                busyCharId = null
                                                statusError = "${ch.name}: Profile Avatar எதுவும் save ஆகவில்லை"
                                            } else if (resolved.size == 1) {
                                                pickSlotUrl(resolved.first().url, ch.id)
                                            } else {
                                                busyCharId = null
                                                avatarMap = avatarMap + (ch.id to resolved)
                                                choiceChar = ch
                                                choiceSlots = resolved
                                            }
                                        }
                                    },
                                    shape = RoundedCornerShape(14.dp),
                                    color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f),
                                    modifier = Modifier.fillMaxWidth(),
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(44.dp)
                                                .clip(CircleShape)
                                                .background(accentColor.copy(alpha = 0.22f)),
                                            contentAlignment = Alignment.Center,
                                        ) {
                                            if (thumb != null) {
                                                Image(
                                                    bitmap = thumb.asImageBitmap(),
                                                    contentDescription = ch.name,
                                                    contentScale = ContentScale.Crop,
                                                    modifier = Modifier.fillMaxSize(),
                                                )
                                            } else {
                                                Text(
                                                    text = ch.letter,
                                                    fontWeight = FontWeight.ExtraBold,
                                                    fontSize = 15.sp,
                                                    color = accentColor,
                                                )
                                            }
                                        }
                                        Column(Modifier.weight(1f)) {
                                            Text(
                                                text = ch.name,
                                                fontWeight = FontWeight.Bold,
                                                fontSize = 14.sp,
                                                color = MaterialTheme.colorScheme.onSurface,
                                                maxLines = 1,
                                            )
                                            val sub = when {
                                                slots == null -> "Tap to load profile avatar"
                                                slots.isEmpty() -> "No avatar saved"
                                                slots.size == 1 -> "1 avatar • 1-tap set"
                                                else -> "${slots.size} avatars • Tap to choose"
                                            }
                                            Text(
                                                text = sub,
                                                fontSize = 11.sp,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                            )
                                        }
                                        if (busyCharId == ch.id) {
                                            CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                                        } else {
                                            Text("›", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
