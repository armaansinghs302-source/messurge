package com.messurge.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.messurge.app.ui.components.*
import com.messurge.app.ui.theme.*
import com.messurge.app.viewmodel.MainViewModel

@Composable
fun HomeDashboardScreen(
    vm: MainViewModel,
    onGoDiscover: () -> Unit,
    onGoPromote: () -> Unit,
    onGoWallet: () -> Unit,
    onGoAddIg: () -> Unit,
    onGoIgManager: () -> Unit,
    onGoReferrals: () -> Unit,
    onGoNotifications: () -> Unit,
    onOpenCampaign: (String) -> Unit
) {
    val state by vm.state.collectAsState()

    LaunchedEffect(Unit) {
        vm.loadDashboard()
    }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(DeepBlack)
            .padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp),
        contentPadding = PaddingValues(vertical = 16.dp)
    ) {
        // Header greeting & notifications
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        "Hello, ${state.userMe?.profile?.displayName ?: state.userMe?.username ?: "Creator"}",
                        style = MaterialTheme.typography.headlineMedium
                    )
                    Text(
                        "Discover profiles & grow organically",
                        style = MaterialTheme.typography.bodyMedium
                    )
                }
                BadgedBox(
                    badge = {
                        if (state.unreadNotificationsCount > 0) {
                            Badge(containerColor = PurpleAccent) {
                                Text("${state.unreadNotificationsCount}", color = TextWhite)
                            }
                        }
                    }
                ) {
                    IconButton(onClick = onGoNotifications) {
                        Icon(Icons.Default.Notifications, contentDescription = "Notifications", tint = TextWhite)
                    }
                }
            }
        }

        state.bannerMessage?.let { msg ->
            item { BannerMessage(msg, state.bannerIsError) }
        }

        // Shared Wallet Balance Hero Card
        item {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(22.dp))
                    .background(Brush.linearGradient(listOf(PurpleAccent.copy(alpha = 0.28f), ElectricBlue.copy(alpha = 0.22f))))
                    .clickable { onGoWallet() }
                    .padding(20.dp)
            ) {
                Column {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("Shared Points Wallet", color = TextWhite, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                        StatusChip("ONE WALLET • ALL PROFILES", NeonCyan)
                    }
                    Spacer(Modifier.height(10.dp))
                    Text(
                        "${state.wallet?.availableBalance ?: 0} pts",
                        fontSize = 34.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = TextWhite
                    )
                    Spacer(Modifier.height(4.dp))
                    Text(
                        "Earned: ${state.wallet?.totalEarned ?: 0} pts  •  Spent: ${state.wallet?.totalSpent ?: 0} pts",
                        fontSize = 12.sp,
                        color = TextMuted
                    )
                }
            }
        }

        // Quick shortcuts
        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                QuickActionTile(
                    icon = Icons.Default.Explore,
                    label = "Discover",
                    sub = "Earn pts",
                    modifier = Modifier.weight(1f),
                    onClick = onGoDiscover
                )
                QuickActionTile(
                    icon = Icons.Default.Campaign,
                    label = "Promote",
                    sub = "Boost IG",
                    modifier = Modifier.weight(1f),
                    onClick = onGoPromote
                )
                QuickActionTile(
                    icon = Icons.Default.Share,
                    label = "Referrals",
                    sub = "Invite",
                    modifier = Modifier.weight(1f),
                    onClick = onGoReferrals
                )
            }
        }

        // Linked Instagram Profiles Selector
        item {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    "Linked Instagram Profiles (${state.instagramAccounts.size}/${state.maxLinkedIgAllowed})",
                    style = MaterialTheme.typography.titleMedium
                )
                Text(
                    "Manage",
                    color = ElectricBlue,
                    fontSize = 13.sp,
                    modifier = Modifier.clickable { onGoIgManager() }
                )
            }
            Spacer(Modifier.height(8.dp))

            if (state.instagramAccounts.isEmpty()) {
                MessurgeCard(onClick = onGoAddIg) {
                    Text("No Instagram profile linked yet", fontWeight = FontWeight.SemiBold, color = TextWhite)
                    Spacer(Modifier.height(4.dp))
                    Text("Tap to link up to ${state.maxLinkedIgAllowed} Instagram handles without sharing your password.", style = MaterialTheme.typography.bodyMedium)
                }
            } else {
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    state.instagramAccounts.forEach { acc ->
                        val selected = acc.id == state.selectedIgIdForPromotion
                        MessurgeCard(
                            modifier = Modifier.width(210.dp),
                            borderColor = if (selected) PurpleAccent else BorderSubtle,
                            onClick = { vm.selectIgForPromotion(acc.id) }
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                AvatarInitials(acc.displayName, 36)
                                Spacer(Modifier.width(10.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Text("@${acc.username}", fontWeight = FontWeight.Bold, color = TextWhite, fontSize = 14.sp, maxLines = 1)
                                    Text(acc.category, fontSize = 11.sp, color = TextMuted)
                                }
                            }
                            Spacer(Modifier.height(8.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                if (selected) StatusChip("Selected", PurpleAccent)
                                StatusChip(
                                    if (acc.verificationStatus == "VERIFIED") "Verified" else "Pending",
                                    if (acc.verificationStatus == "VERIFIED") EmeraldSuccess else AmberWarning
                                )
                            }
                        }
                    }
                    if (state.instagramAccounts.size < state.maxLinkedIgAllowed) {
                        MessurgeCard(
                            modifier = Modifier.width(140.dp),
                            onClick = onGoAddIg
                        ) {
                            Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                                Icon(Icons.Default.AddCircleOutline, contentDescription = null, tint = ElectricBlue, modifier = Modifier.size(28.dp))
                                Spacer(Modifier.height(6.dp))
                                Text("Add IG Profile", fontSize = 12.sp, color = ElectricBlue, fontWeight = FontWeight.SemiBold)
                            }
                        }
                    }
                }
            }
        }

        // Active Campaigns
        item {
            Text("Active & Pending Campaigns", style = MaterialTheme.typography.titleMedium)
        }
        val shownCampaigns = state.campaigns.take(4)
        if (shownCampaigns.isEmpty()) {
            item {
                MessurgeCard {
                    Text("No campaigns yet", color = TextWhite, fontWeight = FontWeight.Medium)
                    Text("Select a linked Instagram profile above and tap Promote to launch your first campaign.", style = MaterialTheme.typography.bodyMedium)
                }
            }
        } else {
            items(shownCampaigns) { c ->
                MessurgeCard(onClick = { onOpenCampaign(c.id) }) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(c.name, fontWeight = FontWeight.SemiBold, color = TextWhite)
                        StatusChip(
                            c.status,
                            when (c.status) {
                                "ACTIVE" -> EmeraldSuccess
                                "PENDING" -> AmberWarning
                                else -> TextMuted
                            }
                        )
                    }
                    Spacer(Modifier.height(6.dp))
                    Text(
                        "${c.impressionsDelivered}/${c.maxImpressions} impressions • ${c.uniqueVisitsCount} unique visits • ${c.remainingHours}h left",
                        fontSize = 12.sp,
                        color = TextMuted
                    )
                }
            }
        }

        // Recent Shared Wallet Transactions
        item {
            Text("Recent Wallet Ledger", style = MaterialTheme.typography.titleMedium)
        }
        val recentTx = state.wallet?.recentTransactions?.take(5).orEmpty()
        if (recentTx.isEmpty()) {
            item {
                MessurgeCard {
                    Text("No wallet activity yet. Start discovering profiles to earn points!", style = MaterialTheme.typography.bodyMedium)
                }
            }
        } else {
            items(recentTx) { tx ->
                MessurgeCard {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(tx.source.replace("_", " "), fontSize = 13.sp, fontWeight = FontWeight.SemiBold, color = TextWhite)
                            tx.instagramAccount?.let {
                                Text("Profile: @${it.username}", fontSize = 11.sp, color = ElectricBlue)
                            }
                        }
                        Text(
                            text = if (tx.amount >= 0) "+${tx.amount} pts" else "${tx.amount} pts",
                            fontWeight = FontWeight.Bold,
                            color = if (tx.amount >= 0) EmeraldSuccess else AmberWarning
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun QuickActionTile(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    sub: String,
    modifier: Modifier = Modifier,
    onClick: () -> Unit
) {
    MessurgeCard(modifier = modifier, onClick = onClick) {
        Icon(icon, contentDescription = label, tint = PurpleGlow, modifier = Modifier.size(22.dp))
        Spacer(Modifier.height(8.dp))
        Text(label, fontWeight = FontWeight.Bold, fontSize = 14.sp, color = TextWhite)
        Text(sub, fontSize = 11.sp, color = TextMuted)
    }
}
