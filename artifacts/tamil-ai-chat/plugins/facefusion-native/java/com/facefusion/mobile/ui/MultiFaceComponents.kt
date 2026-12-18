package com.facefusion.mobile.ui

import android.graphics.Bitmap
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Share
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.RangeSlider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.graphics.vector.path
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.smk1.tamilaichat.R
import com.facefusion.mobile.SwapOptions
import java.io.File
import kotlin.math.roundToInt

enum class SwapPageMode(val label: String) {
    PHOTO_SINGLE("Photo Face Swap"),
    VIDEO_SINGLE("Video Face Swap"),
    PHOTO_MULTI("Multiple Face Swap Photo"),
    VIDEO_MULTI("Multiple Face Swap Video"),
    ;

    val isMulti: Boolean get() = this == PHOTO_MULTI || this == VIDEO_MULTI
    val isVideo: Boolean get() = this == VIDEO_SINGLE || this == VIDEO_MULTI
}

private val LimeAccent = Color(0xFF9DE62B)
private val LimeBorder = Color(0xFF7CB821)
private val LimeBgTint = Color(0xFF84CC16).copy(alpha = 0.14f)
private val LimePillText = Color(0xFFBAE647)

private val IconTabPhoto: ImageVector by lazy {
    ImageVector.Builder("tab_photo", 24.dp, 24.dp, 24f, 24f).apply {
        path(fill = SolidColor(Color.Black)) {
            moveTo(21f, 19f); verticalLineTo(5f); curveTo(21f, 3.9f, 20.1f, 3f, 19f, 3f)
            horizontalLineTo(5f); curveTo(3.9f, 3f, 3f, 3.9f, 3f, 5f); verticalLineTo(19f)
            curveTo(3f, 20.1f, 3.9f, 21f, 5f, 21f); horizontalLineTo(19f)
            curveTo(20.1f, 21f, 21f, 20.1f, 21f, 19f); close()
            moveTo(8.5f, 13.5f); lineTo(11f, 16.51f); lineTo(14.5f, 12f)
            lineTo(19f, 18f); horizontalLineTo(5f); lineTo(8.5f, 13.5f); close()
        }
    }.build()
}

private val IconTabVideo: ImageVector by lazy {
    ImageVector.Builder("tab_video", 24.dp, 24.dp, 24f, 24f).apply {
        path(fill = SolidColor(Color.Black)) {
            moveTo(19f, 4f); horizontalLineTo(5f); curveTo(3.89f, 4f, 3f, 4.9f, 3f, 6f)
            verticalLineTo(18f); curveTo(3f, 19.1f, 3.89f, 20f, 5f, 20f); horizontalLineTo(19f)
            curveTo(20.1f, 20f, 21f, 19.1f, 21f, 18f); verticalLineTo(6f)
            curveTo(21f, 4.9f, 20.1f, 4f, 19f, 4f); close()
            moveTo(10f, 16.5f); verticalLineTo(7.5f); lineTo(16f, 12f); lineTo(10f, 16.5f); close()
        }
    }.build()
}

private val IconTabGroup: ImageVector by lazy {
    ImageVector.Builder("tab_group", 24.dp, 24.dp, 24f, 24f).apply {
        path(fill = SolidColor(Color.Black)) {
            moveTo(16f, 11f); curveTo(17.66f, 11f, 18.99f, 9.66f, 18.99f, 8f)
            curveTo(18.99f, 6.34f, 17.66f, 5f, 16f, 5f)
            curveTo(14.34f, 5f, 13f, 6.34f, 13f, 8f)
            curveTo(13f, 9.66f, 14.34f, 11f, 16f, 11f); close()
            moveTo(8f, 11f); curveTo(9.66f, 11f, 10.99f, 9.66f, 10.99f, 8f)
            curveTo(10.99f, 6.34f, 9.66f, 5f, 8f, 5f)
            curveTo(6.34f, 5f, 5f, 6.34f, 5f, 8f)
            curveTo(5f, 9.66f, 6.34f, 11f, 8f, 11f); close()
            moveTo(8f, 13f); curveTo(5.67f, 13f, 1f, 14.17f, 1f, 16.5f)
            verticalLineTo(19f); horizontalLineTo(15f); verticalLineTo(16.5f)
            curveTo(15f, 14.17f, 10.33f, 13f, 8f, 13f); close()
            moveTo(16f, 13f); curveTo(15.71f, 13f, 15.38f, 13.02f, 15.03f, 13.05f)
            curveTo(16.19f, 13.89f, 17f, 15.02f, 17f, 16.5f); verticalLineTo(19f)
            horizontalLineTo(23f); verticalLineTo(16.5f)
            curveTo(23f, 14.17f, 18.33f, 13f, 16f, 13f); close()
        }
    }.build()
}

private val IconTabGroupVideo: ImageVector by lazy {
    ImageVector.Builder("tab_group_video", 24.dp, 24.dp, 24f, 24f).apply {
        path(fill = SolidColor(Color.Black)) {
            moveTo(12f, 12f); curveTo(13.66f, 12f, 15f, 10.66f, 15f, 9f)
            curveTo(15f, 7.34f, 13.66f, 6f, 12f, 6f)
            curveTo(10.34f, 6f, 9f, 7.34f, 9f, 9f)
            curveTo(9f, 10.66f, 10.34f, 12f, 12f, 12f); close()
            moveTo(6f, 11f); curveTo(7.1f, 11f, 8f, 10.1f, 8f, 9f)
            curveTo(8f, 7.9f, 7.1f, 7f, 6f, 7f)
            curveTo(4.9f, 7f, 4f, 7.9f, 4f, 9f)
            curveTo(4f, 10.1f, 4.9f, 11f, 6f, 11f); close()
            moveTo(12f, 14f); curveTo(9.33f, 14f, 4f, 15.34f, 4f, 18f)
            verticalLineTo(20f); horizontalLineTo(16f); verticalLineTo(18f)
            curveTo(16f, 15.9f, 13.8f, 14f, 12f, 14f); close()
            moveTo(18f, 13f); verticalLineTo(20f); lineTo(23f, 16.5f); close()
        }
    }.build()
}

@Composable
fun SwapModeTabBar(
    mode: SwapPageMode,
    enabled: Boolean,
    onSelect: (SwapPageMode) -> Unit,
) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .horizontalScroll(rememberScrollState())
                .padding(horizontal = 8.dp, vertical = 7.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            SwapPageMode.entries.forEach { item ->
                val selected = item == mode
                val icon = when (item) {
                    SwapPageMode.PHOTO_SINGLE -> IconTabPhoto
                    SwapPageMode.VIDEO_SINGLE -> IconTabVideo
                    SwapPageMode.PHOTO_MULTI -> IconTabGroup
                    SwapPageMode.VIDEO_MULTI -> IconTabGroupVideo
                }
                Surface(
                    onClick = { if (enabled) onSelect(item) },
                    enabled = enabled,
                    shape = RoundedCornerShape(12.dp),
                    color = if (selected) LimeBgTint else MaterialTheme.colorScheme.surfaceVariant,
                    border = BorderStroke(
                        width = if (selected) 1.3.dp else 1.dp,
                        color = if (selected) LimeBorder else MaterialTheme.colorScheme.outlineVariant,
                    ),
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(7.dp),
                    ) {
                        Icon(
                            imageVector = icon,
                            contentDescription = item.label,
                            modifier = Modifier.size(16.dp),
                            tint = if (selected) LimeAccent else MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Text(
                            text = item.label,
                            fontSize = 12.sp,
                            fontWeight = if (selected) FontWeight.Bold else FontWeight.SemiBold,
                            color = if (selected) LimePillText else MaterialTheme.colorScheme.onSurface,
                            maxLines = 1,
                        )
                    }
                }
            }
        }
    }
}

@Composable
fun VidmageMultiFaceSection(
    mode: SwapPageMode,
    idle: Boolean,
    hasTarget: Boolean,
    isVideoTarget: Boolean,
    paneHeight: Dp,
    targetAspect: Float,
    targetThumb: Bitmap?,
    preview: PreviewUi,
    run: RunUi,
    zoom: ZoomState,
    personThumbs: List<Bitmap>,
    personAssignments: Map<Int, Int>,
    sourceThumbs: List<Bitmap>,
    selectedPerson: Int,
    unassignedKeepOriginal: Boolean,
    detectingFaces: Boolean,
    modelsMissing: Boolean,
    modelsMissingNote: String?,
    opts: SwapOptions,
    onOptsChange: (SwapOptions) -> Unit,
    onDownload: () -> Unit,
    onUploadOnnx: () -> Unit,
    onAutoDownloadOnnx: (() -> Unit)? = null,
    onPickTarget: () -> Unit,
    onPickTargetCloud: () -> Unit,
    onCapturePhoto: () -> Unit,
    onCaptureVideo: () -> Unit,
    onClearTarget: () -> Unit,
    onTapPersonCard: (Int) -> Unit,
    onClearPersonAssignment: (Int) -> Unit,
    onClearAllAssignments: () -> Unit,
    onRescanFaces: () -> Unit,
    onScanVideoFrame: () -> Unit,
    onOpenVideoCrop: () -> Unit,
    onSwapClick: () -> Unit,
    onCancelRun: () -> Unit,
    durationMs: Long,
    trimStartMs: Float,
    trimEndMs: Float,
    inputFps: Int,
    onTrimChange: (Float, Float, TrimEdge) -> Unit,
    onSavePreviewFrame: () -> Unit,
) {
    val isVideoMode = mode == SwapPageMode.VIDEO_MULTI
    val assignedCount = personAssignments.count { it.value in sourceThumbs.indices }

    val faceLabels = remember(personThumbs.size, personAssignments, sourceThumbs.size) {
        List(personThumbs.size) { idx ->
            val slot = personAssignments[idx]
            if (slot != null && slot in sourceThumbs.indices) "P${idx + 1} · S${slot + 1}"
            else "P${idx + 1} · KEEP"
        }
    }

    // 1. Top Preview Card (Target + Live Result / Output Video)
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (!hasTarget) {
                PreviewPane(
                    label = if (isVideoMode) "TARGET VIDEO" else "TARGET PHOTO",
                    height = paneHeight,
                    bitmap = null,
                    placeholder = if (isVideoMode) "Tap to upload a multi-face video"
                    else "Tap to upload a multi-face photo",
                    onClick = if (idle) onPickTarget else null,
                    actionIcon = Icons.Default.Add,
                ) {
                    if (idle) {
                        if (isVideoMode) {
                            IconButton(onCaptureVideo, Modifier.size(34.dp)) {
                                Icon(painterResource(R.drawable.ic_videocam), "Record video", Modifier.size(18.dp))
                            }
                        } else {
                            IconButton(onCapturePhoto, Modifier.size(34.dp)) {
                                Icon(painterResource(R.drawable.ic_photo_camera), "Take photo", Modifier.size(18.dp))
                            }
                        }
                    }
                }
            } else {
                val showResult = preview.swapped != null || modelsMissing || preview.busy || preview.note != null
                val portrait = targetAspect < 1f
                if (portrait && showResult) {
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        PreviewPane(
                            label = if (preview.timeLabel.isNotEmpty()) "ORIGINAL · ${preview.timeLabel}" else "ORIGINAL",
                            height = paneHeight,
                            bitmap = preview.original,
                            placeholder = "Reading...",
                            modifier = Modifier.weight(1f),
                            zoom = zoom,
                            faceBoxes = preview.faceBoxes,
                            faceLabels = faceLabels,
                            selectedFaceIndex = selectedPerson,
                            onPickFace = if (idle && personThumbs.isNotEmpty()) { x, y ->
                                val boxes = preview.faceBoxes
                                if (boxes != null) {
                                    for (i in 0 until boxes.size / 5) {
                                        val b = i * 5
                                        if (x >= boxes[b] && x <= boxes[b + 2] && y >= boxes[b + 1] && y <= boxes[b + 3]) {
                                            onTapPersonCard(i)
                                            break
                                        }
                                    }
                                }
                            } else null,
                        )
                        PreviewPane(
                            label = "SWAPPED RESULT",
                            height = paneHeight,
                            bitmap = preview.swapped,
                            placeholder = when {
                                modelsMissing -> ""
                                preview.note != null -> preview.note
                                preview.busy -> "Swapping..."
                                else -> "Tap Swap Face below"
                            },
                            modifier = Modifier.weight(1f),
                            zoom = zoom,
                            overlay = if (modelsMissing) {
                                {
                                    DownloadOverlay(
                                        onDownload = onDownload,
                                        note = modelsMissingNote,
                                        isOnnxMode = opts.isOnnx,
                                        onUploadOnnx = onUploadOnnx,
                                        onAutoDownloadOnnx = onAutoDownloadOnnx,
                                        onUseAutoDownload = if (opts.isOnnx) {
                                            { onOptsChange(opts.copy(swapper = "hyperswap")) }
                                        } else null,
                                    )
                                }
                            } else null,
                        ) {
                            if (!preview.busy && preview.swapped != null) {
                                IconButton(onSavePreviewFrame, enabled = idle, modifier = Modifier.size(32.dp)) {
                                    Icon(IconDownload, "Save frame", Modifier.size(17.dp))
                                }
                            }
                        }
                    }
                } else {
                    PreviewPane(
                        label = if (preview.swapped != null) "SWAPPED RESULT" else "MULTI-FACE TARGET",
                        height = paneHeight,
                        bitmap = preview.swapped ?: preview.original,
                        placeholder = when {
                            modelsMissing -> ""
                            preview.note != null -> preview.note
                            preview.busy -> "Swapping..."
                            else -> "Tap faces below to assign"
                        },
                        zoom = zoom,
                        faceBoxes = if (preview.swapped == null) preview.faceBoxes else null,
                        faceLabels = if (preview.swapped == null) faceLabels else null,
                        selectedFaceIndex = selectedPerson,
                        onPickFace = if (idle && preview.swapped == null && personThumbs.isNotEmpty()) { x, y ->
                            val boxes = preview.faceBoxes
                            if (boxes != null) {
                                for (i in 0 until boxes.size / 5) {
                                    val b = i * 5
                                    if (x >= boxes[b] && x <= boxes[b + 2] && y >= boxes[b + 1] && y <= boxes[b + 3]) {
                                        onTapPersonCard(i)
                                        break
                                    }
                                }
                            }
                        } else null,
                        overlay = if (modelsMissing) {
                            {
                                DownloadOverlay(
                                    onDownload = onDownload,
                                    note = modelsMissingNote,
                                    isOnnxMode = opts.isOnnx,
                                    onUploadOnnx = onUploadOnnx,
                                    onAutoDownloadOnnx = onAutoDownloadOnnx,
                                    onUseAutoDownload = if (opts.isOnnx) {
                                        { onOptsChange(opts.copy(swapper = "hyperswap")) }
                                    } else null,
                                )
                            }
                        } else null,
                    ) {
                        if (!preview.busy && preview.swapped != null) {
                            IconButton(onSavePreviewFrame, enabled = idle, modifier = Modifier.size(32.dp)) {
                                Icon(IconDownload, "Save", Modifier.size(17.dp))
                            }
                        }
                        if (idle) {
                            IconButton(onClearTarget, modifier = Modifier.size(32.dp)) {
                                Icon(Icons.Default.Delete, "Remove target", Modifier.size(17.dp))
                            }
                        }
                    }
                }
            }
        }
    }

    // 2. Vidmage-style Step 1 + Detected Faces Pair Grid + Step 2
    Surface(
        shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(
            modifier = Modifier.padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            // Step 1 Header
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(30.dp)
                        .clip(CircleShape)
                        .background(LimeBgTint)
                        .border(1.dp, LimeBorder, CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Text("1", fontWeight = FontWeight.Bold, color = LimeAccent, fontSize = 14.sp)
                }
                Text(
                    text = if (isVideoMode) "Upload a multi-face video" else "Upload a multi-face image",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold,
                    modifier = Modifier.weight(1f),
                )
                if (hasTarget && idle) {
                    TextButton(
                        onClick = if (isVideoMode) onScanVideoFrame else onRescanFaces,
                        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
                    ) {
                        Icon(Icons.Default.Refresh, null, Modifier.size(15.dp), tint = LimeAccent)
                        Spacer(Modifier.width(4.dp))
                        Text(
                            if (isVideoMode) "+ Scan frame" else "Re-scan",
                            fontSize = 12.sp,
                            color = LimeAccent,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }
            }

            // Circular target thumb + Change Image/Video + Cloud/Camera
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                modifier = Modifier.fillMaxWidth(),
            ) {
                Box(
                    modifier = Modifier
                        .size(52.dp)
                        .clip(CircleShape)
                        .background(MaterialTheme.colorScheme.surfaceVariant)
                        .border(1.5.dp, if (hasTarget) LimeBorder else MaterialTheme.colorScheme.outlineVariant, CircleShape)
                        .clickable(enabled = idle) { onPickTarget() },
                    contentAlignment = Alignment.Center,
                ) {
                    if (targetThumb != null) {
                        Image(
                            bitmap = targetThumb.asImageBitmap(),
                            contentDescription = "Target preview",
                            modifier = Modifier.size(52.dp).clip(CircleShape),
                            contentScale = ContentScale.Crop,
                        )
                    } else {
                        Icon(Icons.Default.Add, "Pick target", tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }

                OutlinedButton(
                    onClick = onPickTarget,
                    enabled = idle,
                    modifier = Modifier.weight(1f).height(46.dp),
                    shape = RoundedCornerShape(12.dp),
                    border = BorderStroke(1.3.dp, LimeBorder),
                    colors = ButtonDefaults.outlinedButtonColors(
                        contentColor = LimeAccent,
                    ),
                ) {
                    Text(
                        text = when {
                            isVideoMode && hasTarget -> "Change Video"
                            isVideoMode -> "Upload Video"
                            hasTarget -> "Change Image"
                            else -> "Upload Image"
                        },
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.sp,
                        maxLines = 1,
                    )
                }

                Surface(
                    onClick = { if (idle) onPickTargetCloud() },
                    enabled = idle,
                    shape = RoundedCornerShape(12.dp),
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.height(46.dp),
                ) {
                    Box(Modifier.padding(horizontal = 12.dp), contentAlignment = Alignment.Center) {
                        Icon(painterResource(R.drawable.ic_cloud), "Cloud", Modifier.size(18.dp))
                    }
                }
            }

            // Video Trim / Crop Minutes Panel (when video loaded)
            if (isVideoTarget && durationMs > 0) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                text = "Clip: ${fmt(trimStartMs)} – ${fmt(trimEndMs)} / ${fmt(durationMs.toFloat())}",
                                style = MaterialTheme.typography.labelMedium,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier.weight(1f),
                            )
                            TextButton(
                                onClick = onOpenVideoCrop,
                                enabled = idle,
                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 0.dp),
                            ) {
                                Text("Crop Minutes", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = LimeAccent)
                            }
                        }
                        RangeSlider(
                            value = trimStartMs..trimEndMs,
                            onValueChange = { r ->
                                val edge = if (r.start != trimStartMs) TrimEdge.Start else TrimEdge.End
                                onTrimChange(r.start, maxOf(r.endInclusive, r.start + 333f), edge)
                            },
                            valueRange = 0f..durationMs.toFloat(),
                            enabled = idle,
                            colors = SliderDefaults.colors(
                                thumbColor = LimeAccent,
                                activeTrackColor = LimeBorder,
                            ),
                        )
                        val effFps = if (opts.outputFps in 1..inputFps) opts.outputFps else inputFps
                        val estFrames = ((trimEndMs - trimStartMs) / 1000f * effFps).roundToInt()
                        Text(
                            text = if (isVideoMode) "Tip: Scrub slider to any timestamp & tap '+ Scan frame' to add people appearing later ($estFrames frames @ $effFps fps)"
                            else "$estFrames frames @ $effFps fps",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                }
            }

            // Detected Faces Grid (Vidmage Pair Cards: 2 per row)
            if (hasTarget) {
                if (detectingFaces) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        modifier = Modifier.padding(vertical = 6.dp),
                    ) {
                        CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp, color = LimeAccent)
                        Text("Scanning faces...", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                } else if (personThumbs.isEmpty()) {
                    Text(
                        text = if (isVideoMode) "No faces found on this frame. Scrub to a frame with faces and tap '+ Scan frame'."
                        else "No faces detected. Try lowering Detector score or tap Re-scan.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                } else {
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Text(
                            text = "Tap '+' next to any face you want to swap ($assignedCount/${personThumbs.size} assigned)",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.weight(1f),
                        )
                        if (assignedCount > 0 && idle) {
                            TextButton(
                                onClick = onClearAllAssignments,
                                contentPadding = PaddingValues(horizontal = 6.dp, vertical = 0.dp),
                            ) {
                                Text("Clear", fontSize = 12.sp)
                            }
                        }
                    }

                    val rows = personThumbs.indices.chunked(2)
                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        rows.forEach { rowIndices ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                rowIndices.forEach { idx ->
                                    val targetFaceBmp = personThumbs[idx]
                                    val assignedSlot = personAssignments[idx]
                                    val assignedSrcBmp = assignedSlot?.let { sourceThumbs.getOrNull(it) }
                                    val isAssigned = assignedSrcBmp != null
                                    val isSelected = idx == selectedPerson

                                    Surface(
                                        onClick = { if (idle) onTapPersonCard(idx) },
                                        enabled = idle,
                                        shape = RoundedCornerShape(16.dp),
                                        color = MaterialTheme.colorScheme.surfaceVariant,
                                        border = BorderStroke(
                                            width = if (isAssigned || isSelected) 1.3.dp else 1.dp,
                                            color = when {
                                                isAssigned -> LimeBorder
                                                isSelected -> MaterialTheme.colorScheme.primary
                                                else -> MaterialTheme.colorScheme.outlineVariant
                                            },
                                        ),
                                        modifier = Modifier.weight(1f),
                                    ) {
                                        Row(
                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 10.dp),
                                            horizontalArrangement = Arrangement.SpaceEvenly,
                                            verticalAlignment = Alignment.CenterVertically,
                                        ) {
                                            // Target Face Circle
                                            Box {
                                                Image(
                                                    bitmap = targetFaceBmp.asImageBitmap(),
                                                    contentDescription = "Person ${idx + 1}",
                                                    modifier = Modifier
                                                        .size(54.dp)
                                                        .clip(CircleShape)
                                                        .border(1.5.dp, MaterialTheme.colorScheme.outline, CircleShape),
                                                    contentScale = ContentScale.Crop,
                                                )
                                                Text(
                                                    text = "P${idx + 1}",
                                                    fontSize = 9.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    color = Color.White,
                                                    modifier = Modifier
                                                        .align(Alignment.TopStart)
                                                        .background(Color.Black.copy(alpha = 0.72f), CircleShape)
                                                        .padding(horizontal = 5.dp, vertical = 1.dp),
                                                )
                                            }

                                            // '+' or Assigned Source Face Circle
                                            Box {
                                                if (assignedSrcBmp != null) {
                                                    Image(
                                                        bitmap = assignedSrcBmp.asImageBitmap(),
                                                        contentDescription = "Assigned source for Person ${idx + 1}",
                                                        modifier = Modifier
                                                            .size(54.dp)
                                                            .clip(CircleShape)
                                                            .border(2.dp, LimeAccent, CircleShape),
                                                        contentScale = ContentScale.Crop,
                                                    )
                                                    if (idle) {
                                                        Box(
                                                            modifier = Modifier
                                                                .align(Alignment.TopEnd)
                                                                .size(20.dp)
                                                                .clip(CircleShape)
                                                                .background(FfRed)
                                                                .clickable { onClearPersonAssignment(idx) },
                                                            contentAlignment = Alignment.Center,
                                                        ) {
                                                            Icon(
                                                                Icons.Default.Close,
                                                                contentDescription = "Keep original for Person ${idx + 1}",
                                                                tint = Color.White,
                                                                modifier = Modifier.size(12.dp),
                                                            )
                                                        }
                                                    }
                                                } else {
                                                    Box(
                                                        modifier = Modifier
                                                            .size(54.dp)
                                                            .clip(CircleShape)
                                                            .background(MaterialTheme.colorScheme.surface)
                                                            .border(1.5.dp, MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.6f), CircleShape),
                                                        contentAlignment = Alignment.Center,
                                                    ) {
                                                        Icon(
                                                            Icons.Default.Add,
                                                            contentDescription = "Assign source to Person ${idx + 1}",
                                                            tint = MaterialTheme.colorScheme.onSurface,
                                                            modifier = Modifier.size(24.dp),
                                                        )
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                                if (rowIndices.size == 1) {
                                    Spacer(Modifier.weight(1f))
                                }
                            }
                        }
                    }

                    // Keep Original Toggle
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(top = 2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(
                                "Unassigned faces keep original",
                                style = MaterialTheme.typography.bodySmall,
                                fontWeight = FontWeight.SemiBold,
                            )
                            Text(
                                if (unassignedKeepOriginal) "Faces still showing '+' stay untouched"
                                else "Faces still showing '+' use Source 1",
                                style = MaterialTheme.typography.labelSmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Switch(
                            checked = unassignedKeepOriginal,
                            onCheckedChange = { onOptsChange(opts.copy(unassignedKeepOriginal = it)) },
                            enabled = idle,
                        )
                    }
                }
            }

            // Step 2 Header + Lime-Green "Swap Face" CTA
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(30.dp)
                        .clip(CircleShape)
                        .background(LimeBgTint)
                        .border(1.dp, LimeBorder, CircleShape),
                    contentAlignment = Alignment.Center,
                ) {
                    Text("2", fontWeight = FontWeight.Bold, color = LimeAccent, fontSize = 14.sp)
                }
                Text(
                    text = "Start your face swap",
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.Bold,
                )
            }

            val canSwap = idle && hasTarget && !modelsMissing &&
                (assignedCount > 0 || (!unassignedKeepOriginal && sourceThumbs.isNotEmpty()))

            if (!idle && run.busy) {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    if (run.progress > 0f && run.framesTotal > 0) {
                        LinearProgressIndicator(
                            progress = { run.progress.coerceIn(0f, 1f) },
                            modifier = Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp)),
                            color = LimeAccent,
                        )
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text(
                                "${run.framesDone}/${run.framesTotal} frames · ${"%.1fs".format(run.elapsedS)}",
                                style = MaterialTheme.typography.bodySmall,
                                modifier = Modifier.weight(1f),
                            )
                            OutlinedButton(onClick = onCancelRun, shape = RoundedCornerShape(10.dp)) {
                                Text("Cancel", color = FfRed)
                            }
                        }
                    } else {
                        LinearProgressIndicator(
                            modifier = Modifier.fillMaxWidth().height(8.dp).clip(RoundedCornerShape(4.dp)),
                            color = LimeAccent,
                        )
                    }
                }
            } else {
                Button(
                    onClick = onSwapClick,
                    enabled = canSwap,
                    modifier = Modifier.fillMaxWidth().height(50.dp),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = LimeAccent,
                        contentColor = Color(0xFF101805),
                        disabledContainerColor = LimeAccent.copy(alpha = 0.30f),
                        disabledContentColor = Color(0xFF101805).copy(alpha = 0.6f),
                    ),
                ) {
                    Text(
                        text = if (isVideoMode) "Swap Video Faces" else "Swap Face",
                        fontWeight = FontWeight.ExtraBold,
                        fontSize = 15.sp,
                    )
                }
            }

            if (hasTarget && assignedCount == 0 && unassignedKeepOriginal && idle) {
                Text(
                    text = "Assign at least 1 face above using '+' to enable Swap",
                    style = MaterialTheme.typography.labelSmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }

}

@Composable
fun MultiFaceSourcePickerDialog(
    personIndex: Int,
    personThumb: Bitmap?,
    sourceThumbs: List<Bitmap>,
    savedFaces: List<SavedFace>,
    assignedSlot: Int?,
    onSelectExistingSource: (Int) -> Unit,
    onUseSavedFace: (Uri) -> Unit,
    onPickGallery: () -> Unit,
    onPickCloud: () -> Unit,
    onCaptureCamera: () -> Unit,
    onKeepOriginal: () -> Unit,
    onDismiss: () -> Unit,
) {
    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(
                modifier = Modifier
                    .padding(18.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(14.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    if (personThumb != null) {
                        Image(
                            bitmap = personThumb.asImageBitmap(),
                            contentDescription = "Person ${personIndex + 1}",
                            modifier = Modifier
                                .size(48.dp)
                                .clip(CircleShape)
                                .border(1.5.dp, LimeBorder, CircleShape),
                            contentScale = ContentScale.Crop,
                        )
                    }
                    Column(Modifier.weight(1f)) {
                        Text(
                            "Replace Person ${personIndex + 1}",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                        )
                        Text(
                            "Choose a source face or keep original",
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.Default.Close, "Close")
                    }
                }

                // Upload / Pick New Source
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Button(
                        onClick = onPickGallery,
                        modifier = Modifier.weight(1f).height(44.dp),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = LimeAccent, contentColor = Color(0xFF101805)),
                    ) {
                        Icon(Icons.Default.Add, null, Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Gallery", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    }
                    OutlinedButton(
                        onClick = onPickCloud,
                        modifier = Modifier.weight(1f).height(44.dp),
                        shape = RoundedCornerShape(12.dp),
                    ) {
                        Icon(painterResource(R.drawable.ic_cloud), null, Modifier.size(16.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Cloud", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    }
                    OutlinedButton(
                        onClick = onCaptureCamera,
                        modifier = Modifier.height(44.dp),
                        shape = RoundedCornerShape(12.dp),
                        contentPadding = PaddingValues(horizontal = 12.dp),
                    ) {
                        Icon(painterResource(R.drawable.ic_photo_camera), "Camera", Modifier.size(18.dp))
                    }
                }

                // Already loaded sources
                if (sourceThumbs.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            "Loaded Source Faces",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            sourceThumbs.forEachIndexed { slotIdx, bmp ->
                                val active = assignedSlot == slotIdx
                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    modifier = Modifier.clickable { onSelectExistingSource(slotIdx) },
                                ) {
                                    Image(
                                        bitmap = bmp.asImageBitmap(),
                                        contentDescription = "Source ${slotIdx + 1}",
                                        modifier = Modifier
                                            .size(56.dp)
                                            .clip(RoundedCornerShape(12.dp))
                                            .border(
                                                if (active) 2.dp else 1.dp,
                                                if (active) LimeAccent else MaterialTheme.colorScheme.outlineVariant,
                                                RoundedCornerShape(12.dp),
                                            ),
                                        contentScale = ContentScale.Crop,
                                    )
                                    Spacer(Modifier.height(3.dp))
                                    Text("Source ${slotIdx + 1}", fontSize = 10.sp)
                                }
                            }
                        }
                    }
                }

                // Saved Faces Library
                if (savedFaces.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(
                            "Saved Faces",
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            savedFaces.forEach { sf ->
                                Image(
                                    bitmap = sf.thumb.asImageBitmap(),
                                    contentDescription = "Saved face",
                                    modifier = Modifier
                                        .size(52.dp)
                                        .clip(CircleShape)
                                        .border(1.dp, MaterialTheme.colorScheme.outlineVariant, CircleShape)
                                        .clickable { onUseSavedFace(sf.uri) },
                                    contentScale = ContentScale.Crop,
                                )
                            }
                        }
                    }
                }

                if (assignedSlot != null) {
                    OutlinedButton(
                        onClick = onKeepOriginal,
                        modifier = Modifier.fillMaxWidth().height(42.dp),
                        shape = RoundedCornerShape(12.dp),
                    ) {
                        Icon(painterResource(R.drawable.ic_person_off), null, Modifier.size(16.dp))
                        Spacer(Modifier.width(6.dp))
                        Text("Keep Original Face", fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }
    }
}

@Composable
fun VideoCropOnUploadDialog(
    videoName: String?,
    durationMs: Long,
    inputFps: Int,
    initialStartMs: Float,
    initialEndMs: Float,
    previewFrame: Bitmap?,
    onSeekPreview: (Float) -> Unit,
    onConfirmRange: (Float, Float) -> Unit,
    onDismiss: () -> Unit,
) {
    var startMs by remember(durationMs, initialStartMs) { mutableStateOf(initialStartMs.coerceIn(0f, durationMs.toFloat())) }
    var endMs by remember(durationMs, initialEndMs) {
        mutableStateOf(
            if (initialEndMs <= 0f) durationMs.toFloat()
            else initialEndMs.coerceIn(startMs + 333f, durationMs.toFloat())
        )
    }

    val totalF = durationMs.toFloat().coerceAtLeast(1000f)
    val selectedLenMs = (endMs - startMs).coerceAtLeast(0f)

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = MaterialTheme.colorScheme.surface,
            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Column(
                modifier = Modifier
                    .padding(18.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        Text(
                            "Crop Video Length",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.Bold,
                        )
                        if (!videoName.isNullOrBlank()) {
                            Text(
                                videoName,
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                        }
                    }
                    IconButton(onClick = onDismiss) {
                        Icon(Icons.Default.Close, "Close")
                    }
                }

                if (previewFrame != null) {
                    Image(
                        bitmap = previewFrame.asImageBitmap(),
                        contentDescription = "Selected frame preview",
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(160.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(MaterialTheme.colorScheme.surfaceVariant),
                        contentScale = ContentScale.Fit,
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "Range: ${fmt(startMs)} – ${fmt(endMs)}",
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.sp,
                    )
                    Text(
                        "Selected: ${fmt(selectedLenMs)} / ${fmt(totalF)}",
                        fontSize = 12.sp,
                        color = LimeAccent,
                        fontWeight = FontWeight.SemiBold,
                    )
                }

                RangeSlider(
                    value = startMs..endMs,
                    onValueChange = { r ->
                        val edgeMoved = if (r.start != startMs) r.start else r.endInclusive
                        startMs = r.start.coerceIn(0f, maxOf(0f, totalF - 333f))
                        endMs = maxOf(r.endInclusive, startMs + 333f).coerceAtMost(totalF)
                        onSeekPreview(edgeMoved)
                    },
                    valueRange = 0f..totalF,
                    colors = SliderDefaults.colors(
                        thumbColor = LimeAccent,
                        activeTrackColor = LimeBorder,
                    ),
                )

                // Quick Minute / Second Duration Presets (no limit — supports full length!)
                Text(
                    "Quick duration from start:",
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                val presets = listOf(
                    "Full" to durationMs,
                    "30s" to 30_000L,
                    "1 min" to 60_000L,
                    "2 min" to 120_000L,
                    "3 min" to 180_000L,
                    "5 min" to 300_000L,
                    "10 min" to 600_000L,
                ).filter { (label, ms) -> label == "Full" || ms <= durationMs }

                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    presets.forEach { (label, ms) ->
                        val newEnd = (startMs + ms.toFloat()).coerceAtMost(totalF)
                        val active = (label == "Full" && startMs < 200f && endMs >= totalF - 200f) ||
                            (label != "Full" && kotlin.math.abs((endMs - startMs) - ms.toFloat()) < 500f)
                        Surface(
                            onClick = {
                                if (label == "Full") {
                                    startMs = 0f
                                    endMs = totalF
                                    onSeekPreview(0f)
                                } else {
                                    endMs = newEnd.coerceAtLeast(startMs + 333f)
                                    onSeekPreview(endMs)
                                }
                            },
                            shape = RoundedCornerShape(10.dp),
                            color = if (active) LimeBgTint else MaterialTheme.colorScheme.surfaceVariant,
                            border = BorderStroke(1.dp, if (active) LimeBorder else MaterialTheme.colorScheme.outlineVariant),
                        ) {
                            Text(
                                text = label,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                                fontSize = 12.sp,
                                fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                color = if (active) LimeAccent else MaterialTheme.colorScheme.onSurface,
                            )
                        }
                    }
                }

                // Fine +/- 15s Steppers for precise minutes/seconds control
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    OutlinedButton(
                        onClick = {
                            startMs = (startMs - 15_000f).coerceAtLeast(0f)
                            onSeekPreview(startMs)
                        },
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(10.dp),
                        contentPadding = PaddingValues(horizontal = 6.dp),
                    ) { Text("-15s Start", fontSize = 11.sp) }
                    OutlinedButton(
                        onClick = {
                            startMs = (startMs + 15_000f).coerceAtMost(endMs - 333f).coerceAtLeast(0f)
                            onSeekPreview(startMs)
                        },
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(10.dp),
                        contentPadding = PaddingValues(horizontal = 6.dp),
                    ) { Text("+15s Start", fontSize = 11.sp) }
                    OutlinedButton(
                        onClick = {
                            endMs = (endMs - 15_000f).coerceAtLeast(startMs + 333f)
                            onSeekPreview(endMs)
                        },
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(10.dp),
                        contentPadding = PaddingValues(horizontal = 6.dp),
                    ) { Text("-15s End", fontSize = 11.sp) }
                    OutlinedButton(
                        onClick = {
                            endMs = (endMs + 15_000f).coerceAtMost(totalF)
                            onSeekPreview(endMs)
                        },
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(10.dp),
                        contentPadding = PaddingValues(horizontal = 6.dp),
                    ) { Text("+15s End", fontSize = 11.sp) }
                }

                val estFrames = (selectedLenMs / 1000f * inputFps).roundToInt()
                Text(
                    "Output estimate: $estFrames frames @ $inputFps fps",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    OutlinedButton(
                        onClick = { onConfirmRange(0f, totalF) },
                        modifier = Modifier.weight(1f).height(46.dp),
                        shape = RoundedCornerShape(12.dp),
                    ) {
                        Text("Use Full", fontWeight = FontWeight.SemiBold)
                    }
                    Button(
                        onClick = { onConfirmRange(startMs, endMs) },
                        modifier = Modifier.weight(1.4f).height(46.dp),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = LimeAccent, contentColor = Color(0xFF101805)),
                    ) {
                        Text("Use ${fmt(selectedLenMs)}", fontWeight = FontWeight.ExtraBold)
                    }
                }
            }
        }
    }
}

private fun fmt(ms: Float): String {
    val totalSec = (ms / 1000f).roundToInt().coerceAtLeast(0)
    val h = totalSec / 3600
    val m = (totalSec % 3600) / 60
    val s = totalSec % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%02d:%02d".format(m, s)
}
