package com.messurge.app.ui.screens

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.messurge.app.data.remote.DiscoveryCardDto
import com.messurge.app.ui.components.*
import com.messurge.app.ui.theme.*
import com.messurge.app.viewmodel.MainViewModel

@Composable
fun DiscoverScreen(vm: MainViewModel) {
    val state by vm.state.collectAsState()
    val context = LocalContext.current
    var showSavedDialog by remember { mutableStateOf(false) }
    var reportTarget by remember { mutableStateOf<DiscoveryCardDto?>(null) }

    val categories = listOf("", "Design", "Photography", "Food", "Technology", "Fitness", "Fashion")

    LaunchedEffect(Unit) {
        if (state.discoveryCards.isEmpty()) {
            vm.loadDiscoveryFeed()
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(DeepBlack)
            .padding(16.dp)
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text("Discover Creators", style = MaterialTheme.typography.headlineMedium)
                Text("Genuine discovery • Voluntary follows only", style = MaterialTheme.typography.bodyMedium)
            }
            Row {
                IconButton(onClick = {
                    vm.loadSavedProfiles()
                    showSavedDialog = true
                }) {
                    Icon(Icons.Default.Bookmark, contentDescription = "Saved", tint = ElectricBlue)
                }
                IconButton(onClick = { vm.loadDiscoveryFeed() }) {
                    Icon(Icons.Default.Refresh, contentDescription = "Refresh", tint = TextWhite)
                }
            }
        }

        Spacer(Modifier.height(10.dp))

        // Category Filter Chips
        Row(
            modifier = Modifier.horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            categories.forEach { cat ->
                val active = state.selectedCategoryFilter == cat
                FilterChip(
                    selected = active,
                    onClick = { vm.loadDiscoveryFeed(category = cat) },
                    label = { Text(cat.ifBlank { "All" }) }
                )
            }
        }

        state.bannerMessage?.let {
            Spacer(Modifier.height(8.dp))
            BannerMessage(it, state.bannerIsError)
        }

        Spacer(Modifier.height(12.dp))

        val currentCard = state.discoveryCards.firstOrNull()
        if (state.loading) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = PurpleAccent)
            }
        } else if (currentCard == null) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                MessurgeCard {
                    Text("No new profiles in queue", style = MaterialTheme.typography.titleMedium)
                    Spacer(Modifier.height(6.dp))
                    Text(
                        "You have explored available opted-in profiles matching your filter or frequency cap.",
                        style = MaterialTheme.typography.bodyMedium
                    )
                    Spacer(Modifier.height(14.dp))
                    GradientButton("Reload Feed", onClick = { vm.loadDiscoveryFeed(category = "") })
                }
            }
        } else {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                MessurgeCard(
                    borderColor = if (currentCard.badge == "PROMOTED") PurpleAccent else BorderSubtle
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        StatusChip(
                            text = if (currentCard.badge == "PROMOTED") "Promoted" else "Recommended",
                            color = if (currentCard.badge == "PROMOTED") PurpleGlow else ElectricBlue
                        )
                        ScoreBadge(currentCard.messurgeScore)
                    }

                    Spacer(Modifier.height(16.dp))

                    Row(verticalAlignment = Alignment.CenterVertically) {
                        AvatarInitials(currentCard.displayName, 60)
                        Spacer(Modifier.width(14.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text("@${currentCard.username}", fontSize = 19.sp, fontWeight = FontWeight.Bold, color = TextWhite)
                            Text(currentCard.displayName, fontSize = 14.sp, color = TextMuted)
                            Spacer(Modifier.height(4.dp))
                            Text(
                                "${currentCard.category}${currentCard.region?.let { " • $it" } ?: ""}",
                                fontSize = 12.sp,
                                color = ElectricBlue
                            )
                        }
                    }

                    Spacer(Modifier.height(14.dp))
                    Text(
                        currentCard.bio ?: "Opted-in creator profile on MESSURGE.",
                        style = MaterialTheme.typography.bodyLarge
                    )

                    Spacer(Modifier.height(14.dp))
                    // Verified Follower Count or explicit "Not verified"
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = DarkSurface,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Text("Instagram Followers", fontSize = 12.sp, color = TextMuted)
                            Text(
                                if (currentCard.followersVerified && currentCard.followersCount != null)
                                    "${currentCard.followersCount} (Verified via Meta)"
                                else "Not verified",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = if (currentCard.followersVerified) EmeraldSuccess else TextMuted
                            )
                        }
                    }

                    Spacer(Modifier.height(16.dp))

                    // Genuine Session Reward Progress
                    val minSec = state.minDiscoveryDurationSec
                    val elapsed = state.discoveryTimerSeconds
                    val eligible = elapsed >= minSec && state.activeDiscoverySessionToken != null
                    Surface(
                        shape = RoundedCornerShape(12.dp),
                        color = ElevatedCard,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Column(modifier = Modifier.padding(12.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    if (eligible) "Discovery view verified! Claim points"
                                    else "Viewing profile (${elapsed}s / ${minSec}s)...",
                                    fontSize = 12.sp,
                                    color = if (eligible) EmeraldSuccess else TextMuted
                                )
                                if (eligible) {
                                    Button(
                                        onClick = { vm.claimCurrentDiscoveryReward() },
                                        colors = ButtonDefaults.buttonColors(containerColor = EmeraldSuccess),
                                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp)
                                    ) {
                                        Text("Claim Pts", fontSize = 12.sp, color = DeepBlack, fontWeight = FontWeight.Bold)
                                    }
                                }
                            }
                            Spacer(Modifier.height(6.dp))
                            LinearProgressIndicator(
                                progress = { (elapsed.toFloat() / minSec.coerceAtLeast(1)).coerceIn(0f, 1f) },
                                modifier = Modifier.fillMaxWidth(),
                                color = if (eligible) EmeraldSuccess else PurpleAccent,
                                trackColor = DeepBlack
                            )
                        }
                    }

                    Spacer(Modifier.height(16.dp))

                    GradientButton(
                        text = "Visit Instagram (@${currentCard.username})",
                        onClick = {
                            vm.visitInstagramProfile(currentCard) { url ->
                                val intent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                                context.startActivity(intent)
                            }
                        }
                    )

                    Spacer(Modifier.height(10.dp))

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedButton(
                            onClick = { vm.skipCard(currentCard) },
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(Icons.Default.SkipNext, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(4.dp))
                            Text("Skip")
                        }
                        OutlinedButton(
                            onClick = { vm.toggleSaveCard(currentCard) },
                            modifier = Modifier.weight(1f)
                        ) {
                            Icon(
                                if (currentCard.isSaved) Icons.Default.Bookmark else Icons.Default.BookmarkBorder,
                                contentDescription = null,
                                modifier = Modifier.size(16.dp)
                            )
                            Spacer(Modifier.width(4.dp))
                            Text(if (currentCard.isSaved) "Saved" else "Save")
                        }
                        OutlinedButton(
                            onClick = { reportTarget = currentCard },
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = CrimsonError)
                        ) {
                            Icon(Icons.Default.Flag, contentDescription = "Report", modifier = Modifier.size(16.dp))
                        }
                    }
                }

                Text(
                    "Note: Following on Instagram is always voluntary and never required to earn MESSURGE points.",
                    fontSize = 11.sp,
                    color = TextMuted
                )
            }
        }
    }

    // Report Dialog
    reportTarget?.let { target ->
        var selectedReason by remember { mutableStateOf("SPAM") }
        var details by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { reportTarget = null },
            title = { Text("Report @${target.username}") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    listOf("SPAM", "FAKE_PROMISE", "INAPPROPRIATE", "IMPERSONATION").forEach { r ->
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            RadioButton(selected = selectedReason == r, onClick = { selectedReason = r })
                            Text(r, color = TextWhite, fontSize = 13.sp)
                        }
                    }
                    OutlinedTextField(
                        value = details,
                        onValueChange = { details = it },
                        label = { Text("Details (optional)") }
                    )
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    vm.reportProfile(target.id, selectedReason, details)
                    reportTarget = null
                }) {
                    Text("Submit Report", color = CrimsonError)
                }
            },
            dismissButton = {
                TextButton(onClick = { reportTarget = null }) { Text("Cancel") }
            }
        )
    }

    // Saved Profiles Dialog
    if (showSavedDialog) {
        AlertDialog(
            onDismissRequest = { showSavedDialog = false },
            title = { Text("Saved Instagram Profiles") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (state.savedProfiles.isEmpty()) {
                        Text("No saved profiles yet.", color = TextMuted)
                    } else {
                        state.savedProfiles.forEach { item ->
                            Text("@${item.profile.username} • ${item.profile.category} (Score ${item.profile.messurgeScore.toInt()})", color = TextWhite, fontSize = 13.sp)
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showSavedDialog = false }) { Text("Close") }
            }
        )
    }
}
