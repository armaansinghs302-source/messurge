package com.messurge.app.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.messurge.app.ui.theme.*

@Composable
fun MessurgeTopBar(
    title: String,
    onBack: (() -> Unit)? = null,
    actions: @Composable RowScope.() -> Unit = {}
) {
    Surface(color = DeepBlack) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 14.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            if (onBack != null) {
                IconButton(onClick = onBack, modifier = Modifier.size(36.dp)) {
                    Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back", tint = TextWhite)
                }
                Spacer(Modifier.width(8.dp))
            }
            Text(
                text = title,
                style = MaterialTheme.typography.titleLarge,
                modifier = Modifier.weight(1f)
            )
            Row(content = actions)
        }
    }
}

@Composable
fun MessurgeCard(
    modifier: Modifier = Modifier,
    borderColor: Color = BorderSubtle,
    onClick: (() -> Unit)? = null,
    content: @Composable ColumnScope.() -> Unit
) {
    val mod = modifier
        .fillMaxWidth()
        .clip(RoundedCornerShape(18.dp))
        .background(Charcoal)
        .border(1.dp, borderColor, RoundedCornerShape(18.dp))
        .let { if (onClick != null) it.clickable { onClick() } else it }
        .padding(16.dp)

    Column(modifier = mod, content = content)
}

@Composable
fun GradientButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    loading: Boolean = false
) {
    val brush = Brush.horizontalGradient(
        colors = if (enabled) listOf(PurpleAccent, ElectricBlue) else listOf(Color.DarkGray, Color.DarkGray)
    )
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(50.dp)
            .clip(RoundedCornerShape(14.dp))
            .background(brush)
            .clickable(enabled = enabled && !loading) { onClick() },
        contentAlignment = Alignment.Center
    ) {
        if (loading) {
            CircularProgressIndicator(modifier = Modifier.size(22.dp), color = TextWhite, strokeWidth = 2.dp)
        } else {
            Text(text = text, color = TextWhite, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
        }
    }
}

@Composable
fun StatusChip(text: String, color: Color) {
    Surface(
        shape = RoundedCornerShape(50),
        color = color.copy(alpha = 0.16f),
        border = BorderStroke(1.dp, color.copy(alpha = 0.45f))
    ) {
        Text(
            text = text,
            color = color,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
        )
    }
}

@Composable
fun ScoreBadge(score: Double) {
    val tint = when {
        score >= 80.0 -> EmeraldSuccess
        score >= 60.0 -> ElectricBlue
        else -> PurpleAccent
    }
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .clip(RoundedCornerShape(10.dp))
            .background(tint.copy(alpha = 0.15f))
            .border(1.dp, tint.copy(alpha = 0.5f), RoundedCornerShape(10.dp))
            .padding(horizontal = 10.dp, vertical = 5.dp)
    ) {
        Text("MESSURGE Score", fontSize = 10.sp, color = TextMuted)
        Spacer(Modifier.width(6.dp))
        Text("${score.toInt()}/100", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = tint)
    }
}

@Composable
fun AvatarInitials(name: String, sizeDp: Int = 46) {
    val letter = name.trim().firstOrNull()?.uppercaseChar()?.toString() ?: "M"
    Box(
        modifier = Modifier
            .size(sizeDp.dp)
            .clip(CircleShape)
            .background(Brush.linearGradient(listOf(PurpleAccent, ElectricBlue))),
        contentAlignment = Alignment.Center
    ) {
        Text(letter, color = TextWhite, fontWeight = FontWeight.Bold, fontSize = (sizeDp / 2.3).sp)
    }
}

@Composable
fun BannerMessage(message: String, isError: Boolean = false) {
    val color = if (isError) CrimsonError else EmeraldSuccess
    Surface(
        shape = RoundedCornerShape(12.dp),
        color = color.copy(alpha = 0.14f),
        border = BorderStroke(1.dp, color.copy(alpha = 0.45f)),
        modifier = Modifier.fillMaxWidth()
    ) {
        Text(
            text = message,
            color = if (isError) Color(0xFFFCA5A5) else Color(0xFF6EE7B7),
            fontSize = 13.sp,
            modifier = Modifier.padding(12.dp)
        )
    }
}
