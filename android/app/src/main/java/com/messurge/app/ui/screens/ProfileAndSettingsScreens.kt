package com.messurge.app.ui.screens

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.messurge.app.ui.components.*
import com.messurge.app.ui.theme.*
import com.messurge.app.viewmodel.MainViewModel

@Composable
fun ProfileHubScreen(
    vm: MainViewModel,
    onNavigate: (String) -> Unit,
    onLoggedOut: () -> Unit
) {
    val state by vm.state.collectAsState()
    LaunchedEffect(Unit) { vm.loadDashboard() }

    LazyColumn(
        modifier = Modifier
            .fillMaxSize()
            .background(DeepBlack)
            .padding(horizontal = 16.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
        contentPadding = PaddingValues(vertical = 16.dp)
    ) {
        item {
            MessurgeCard(borderColor = PurpleAccent) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    AvatarInitials(state.userMe?.profile?.displayName ?: state.userMe?.username ?: "U", 54)
                    Spacer(Modifier.width(14.dp))
                    Column(modifier = Modifier.weight(1f)) {
                        Text(state.userMe?.profile?.displayName ?: "Creator", style = MaterialTheme.typography.titleLarge)
                        Text("@${state.userMe?.username ?: ""} • ${state.userMe?.email ?: ""}", fontSize = 12.sp, color = TextMuted)
                        Spacer(Modifier.height(4.dp))
                        StatusChip(
                            if (state.userMe?.emailVerified == true) "Email Verified" else "Verification Pending",
                            if (state.userMe?.emailVerified == true) EmeraldSuccess else AmberWarning
                        )
                    }
                }
            }
        }

        val menu = listOf(
            Triple("Instagram Profile Manager", "Manage up to ${state.maxLinkedIgAllowed} linked profiles", "ig_manager"),
            Triple("Referrals & Invite Code", "Code: ${state.userMe?.referralCode ?: "—"}", "referrals"),
            Triple("Premium Membership", "Higher limits & analytics (no follower guarantees)", "premium"),
            Triple("Payment History", "Track GPay UTR verifications & orders", "payment_history"),
            Triple("Notifications", "${state.unreadNotificationsCount} unread", "notifications"),
            Triple("Settings & Profile Edit", "Edit display name, region & API URL", "settings"),
            Triple("Help & Support", "Submit and track support tickets", "support"),
            Triple("Privacy Policy", "Strict data isolation policy", "privacy"),
            Triple("Terms & Conditions", "Platform & discovery terms", "terms"),
            Triple("Delete Account", "Permanently close your MESSURGE account", "delete_account")
        )

        items(menu) { (title, sub, route) ->
            MessurgeCard(onClick = { onNavigate(route) }) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(title, fontWeight = FontWeight.SemiBold, color = if (route == "delete_account") CrimsonError else TextWhite)
                        Text(sub, fontSize = 12.sp, color = TextMuted)
                    }
                    Icon(Icons.Default.ChevronRight, contentDescription = null, tint = TextMuted)
                }
            }
        }

        item {
            Spacer(Modifier.height(6.dp))
            OutlinedButton(
                onClick = { vm.logout(onLoggedOut) },
                modifier = Modifier.fillMaxWidth()
            ) {
                Text("Sign Out", color = CrimsonError)
            }
        }
    }
}

@Composable
fun InstagramManagerScreen(
    vm: MainViewModel,
    onBack: () -> Unit,
    onAddAccount: () -> Unit,
    onOpenAnalytics: (String) -> Unit
) {
    val state by vm.state.collectAsState()
    LaunchedEffect(Unit) { vm.loadDashboard() }

    Column(modifier = Modifier.fillMaxSize().background(DeepBlack)) {
        MessurgeTopBar(
            title = "Instagram Accounts (${state.instagramAccounts.size}/${state.maxLinkedIgAllowed})",
            onBack = onBack,
            actions = {
                if (state.instagramAccounts.size < state.maxLinkedIgAllowed) {
                    IconButton(onClick = onAddAccount) {
                        Icon(Icons.Default.Add, contentDescription = "Add IG", tint = ElectricBlue)
                    }
                }
            }
        )
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            state.bannerMessage?.let { item { BannerMessage(it, state.bannerIsError) } }

            items(state.instagramAccounts) { acc ->
                MessurgeCard(borderColor = if (acc.isPrimary) PurpleAccent else BorderSubtle) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("@${acc.username}", fontWeight = FontWeight.Bold, fontSize = 16.sp, color = TextWhite)
                            Text("${acc.displayName} • ${acc.category}", fontSize = 12.sp, color = TextMuted)
                            Text("Followers: ${acc.followersDisplay ?: "Not verified"}", fontSize = 12.sp, color = TextMuted)
                        }
                        ScoreBadge(acc.messurgeScore)
                    }
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        if (acc.isPrimary) StatusChip("Primary", PurpleAccent)
                        StatusChip(
                            acc.verificationStatus,
                            if (acc.verificationStatus == "VERIFIED") EmeraldSuccess else AmberWarning
                        )
                    }
                    if (acc.verificationStatus != "VERIFIED" && acc.verificationCode != null) {
                        Spacer(Modifier.height(8.dp))
                        Text(
                            "Add code ${acc.verificationCode} to your Instagram bio, then tap Confirm Verification.",
                            fontSize = 12.sp,
                            color = ElectricBlue
                        )
                    }
                    Spacer(Modifier.height(10.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        if (acc.verificationStatus != "VERIFIED") {
                            Button(onClick = { vm.verifyInstagramManual(acc.id) }) {
                                Text("Confirm Verification", fontSize = 12.sp)
                            }
                        }
                        if (!acc.isPrimary) {
                            OutlinedButton(onClick = { vm.setPrimaryInstagram(acc.id) }) {
                                Text("Set Primary", fontSize = 12.sp)
                            }
                        }
                        OutlinedButton(onClick = { onOpenAnalytics(acc.id) }) {
                            Text("Analytics", fontSize = 12.sp)
                        }
                        IconButton(onClick = { vm.deleteInstagramAccount(acc.id) }) {
                            Icon(Icons.Default.Delete, contentDescription = "Remove", tint = CrimsonError)
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun AddInstagramScreen(
    vm: MainViewModel,
    onBack: () -> Unit
) {
    val state by vm.state.collectAsState()
    var username by remember { mutableStateOf("") }
    var displayName by remember { mutableStateOf("") }
    var bio by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("Design") }
    var region by remember { mutableStateOf("India") }
    var optedIn by remember { mutableStateOf(true) }

    Column(modifier = Modifier.fillMaxSize().background(DeepBlack)) {
        MessurgeTopBar(title = "Link Instagram Profile", onBack = onBack)
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            BannerMessage("Security Notice: MESSURGE NEVER asks for your Instagram password. Ownership is verified safely via bio code or official Meta OAuth.", false)
            state.bannerMessage?.let { BannerMessage(it, state.bannerIsError) }

            OutlinedTextField(value = username, onValueChange = { username = it }, label = { Text("Instagram Username (without @)") }, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(value = displayName, onValueChange = { displayName = it }, label = { Text("Public Display Name") }, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(value = category, onValueChange = { category = it }, label = { Text("Category (Design, Tech, Food, Fitness...)") }, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(value = region, onValueChange = { region = it }, label = { Text("Region (optional)") }, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(value = bio, onValueChange = { bio = it }, label = { Text("Short Promotional Bio") }, modifier = Modifier.fillMaxWidth())

            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = optedIn, onCheckedChange = { optedIn = it })
                Text("Opt in to appear in MESSURGE Discovery Feed", color = TextWhite, fontSize = 13.sp)
            }

            GradientButton(
                text = "Link Instagram Profile",
                loading = state.loading,
                enabled = username.isNotBlank() && displayName.isNotBlank() && category.isNotBlank(),
                onClick = {
                    vm.addInstagramAccount(username, displayName, bio, category, region, optedIn, onBack)
                }
            )
        }
    }
}

@Composable
fun InstagramAnalyticsScreen(
    igId: String,
    vm: MainViewModel,
    onBack: () -> Unit
) {
    val state by vm.state.collectAsState()
    LaunchedEffect(igId) { vm.loadIgAnalytics(igId) }
    val data = state.selectedIgAnalytics

    Column(modifier = Modifier.fillMaxSize().background(DeepBlack)) {
        MessurgeTopBar(title = "Profile Analytics", onBack = onBack)
        if (data == null) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = PurpleAccent)
            }
        } else {
            Column(modifier = Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                MessurgeCard(borderColor = PurpleAccent) {
                    Text("@${data.username}", style = MaterialTheme.typography.titleLarge)
                    Spacer(Modifier.height(6.dp))
                    ScoreBadge(data.messurgeScore)
                    Spacer(Modifier.height(6.dp))
                    Text("Instagram Followers: ${data.followersDisplay}", fontSize = 12.sp, color = TextMuted)
                }
                MessurgeCard {
                    Text("Impressions: ${data.metrics.impressions}", color = TextWhite)
                    Text("Unique Visits: ${data.metrics.uniqueVisits}", color = TextWhite)
                    Text("Instagram Link Opens: ${data.metrics.instagramLinkOpens}", color = TextWhite)
                    Text("Saves: ${data.metrics.saves}", color = TextWhite)
                }
            }
        }
    }
}

@Composable
fun ReferralDashboardScreen(vm: MainViewModel, onBack: () -> Unit) {
    val state by vm.state.collectAsState()
    val context = LocalContext.current
    LaunchedEffect(Unit) { vm.loadReferrals() }
    val ref = state.referrals

    Column(modifier = Modifier.fillMaxSize().background(DeepBlack)) {
        MessurgeTopBar(title = "Referral Program", onBack = onBack)
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            MessurgeCard(borderColor = PurpleAccent) {
                Text("Your Referral Code", fontSize = 12.sp, color = TextMuted)
                Text(ref?.referralCode ?: "—", fontSize = 26.sp, fontWeight = FontWeight.ExtraBold, color = NeonCyan)
                Spacer(Modifier.height(6.dp))
                Text("Earn +${ref?.rewardPerVerifiedReferral ?: 75} pts once your invited friend verifies their account.", style = MaterialTheme.typography.bodyMedium)
                Spacer(Modifier.height(12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedButton(
                        onClick = {
                            val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                            cm.setPrimaryClip(ClipData.newPlainText("Referral Code", ref?.referralCode ?: ""))
                        },
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Copy Code")
                    }
                    Button(
                        onClick = {
                            val intent = Intent(Intent.ACTION_SEND).apply {
                                type = "text/plain"
                                putExtra(Intent.EXTRA_TEXT, "Discover Instagram creators on MESSURGE! Join with code ${ref?.referralCode}: ${ref?.shareLink}")
                            }
                            context.startActivity(Intent.createChooser(intent, "Share Referral Link"))
                        },
                        modifier = Modifier.weight(1f)
                    ) {
                        Text("Share Link")
                    }
                }
            }

            ref?.stats?.let { st ->
                MessurgeCard {
                    Text("Invited: ${st.totalInvited}  •  Verified: ${st.verifiedCount}  •  Earned: ${st.totalPointsEarned} pts", color = TextWhite, fontWeight = FontWeight.SemiBold)
                }
            }

            ref?.history?.forEach { h ->
                MessurgeCard {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("@${h.referredUsername}", color = TextWhite, fontWeight = FontWeight.Medium)
                        StatusChip(h.status, if (h.status == "REWARDED") EmeraldSuccess else AmberWarning)
                    }
                }
            }
        }
    }
}

@Composable
fun PremiumMembershipScreen(
    vm: MainViewModel,
    onBack: () -> Unit,
    onGoCheckout: () -> Unit
) {
    val state by vm.state.collectAsState()
    LaunchedEffect(Unit) { vm.loadSubscriptionPlans() }

    Column(modifier = Modifier.fillMaxSize().background(DeepBlack)) {
        MessurgeTopBar(title = "Premium Membership", onBack = onBack)
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item {
                Text(
                    "Unlock higher daily discovery limits, extra linked Instagram accounts, and advanced analytics. Premium never promises or generates followers.",
                    style = MaterialTheme.typography.bodyMedium
                )
            }
            items(state.subscriptionPlans) { plan ->
                MessurgeCard(borderColor = PurpleAccent) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(plan.name, style = MaterialTheme.typography.titleLarge)
                        StatusChip("₹${plan.priceInr.toInt()} / ${plan.durationDays}d", ElectricBlue)
                    }
                    Spacer(Modifier.height(6.dp))
                    Text(plan.description, style = MaterialTheme.typography.bodyMedium)
                    Spacer(Modifier.height(8.dp))
                    Text("Up to ${plan.maxLinkedIgAccounts} Instagram accounts • ${plan.dailyDiscoveryLimit} daily discoveries", fontSize = 12.sp, color = NeonCyan)
                    Spacer(Modifier.height(12.dp))
                    GradientButton(
                        text = "Subscribe via GPay (₹${plan.priceInr.toInt()})",
                        onClick = { vm.createGPaySubscriptionOrder(plan.id, onGoCheckout) }
                    )
                }
            }
        }
    }
}

@Composable
fun NotificationsScreen(vm: MainViewModel, onBack: () -> Unit) {
    val state by vm.state.collectAsState()
    LaunchedEffect(Unit) { vm.loadNotifications() }

    Column(modifier = Modifier.fillMaxSize().background(DeepBlack)) {
        MessurgeTopBar(
            title = "Notifications",
            onBack = onBack,
            actions = {
                TextButton(onClick = { vm.markAllNotificationsRead() }) {
                    Text("Mark All Read", color = ElectricBlue, fontSize = 12.sp)
                }
            }
        )
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            items(state.notifications) { n ->
                MessurgeCard(borderColor = if (n.isRead) BorderSubtle else PurpleAccent) {
                    Text(n.title, fontWeight = FontWeight.Bold, color = TextWhite)
                    Spacer(Modifier.height(4.dp))
                    Text(n.body, style = MaterialTheme.typography.bodyMedium)
                }
            }
        }
    }
}

@Composable
fun SettingsScreen(vm: MainViewModel, onBack: () -> Unit) {
    val state by vm.state.collectAsState()
    var displayName by remember(state.userMe) { mutableStateOf(state.userMe?.profile?.displayName ?: "") }
    var bio by remember(state.userMe) { mutableStateOf(state.userMe?.profile?.bio ?: "") }
    var region by remember(state.userMe) { mutableStateOf(state.userMe?.profile?.preferredRegion ?: "") }
    var apiUrl by remember(state.apiBaseUrl) { mutableStateOf(state.apiBaseUrl) }

    var nPoints by remember(state.userMe) { mutableStateOf(state.userMe?.profile?.notifyPoints ?: true) }
    var nCamps by remember(state.userMe) { mutableStateOf(state.userMe?.profile?.notifyCampaigns ?: true) }
    var nPays by remember(state.userMe) { mutableStateOf(state.userMe?.profile?.notifyPayments ?: true) }
    var nPromos by remember(state.userMe) { mutableStateOf(state.userMe?.profile?.notifyPromotions ?: true) }

    Column(modifier = Modifier.fillMaxSize().background(DeepBlack)) {
        MessurgeTopBar(title = "Settings", onBack = onBack)
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            state.bannerMessage?.let { BannerMessage(it, state.bannerIsError) }

            Text("Profile Settings", style = MaterialTheme.typography.titleMedium)
            OutlinedTextField(value = displayName, onValueChange = { displayName = it }, label = { Text("Display Name") }, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(value = bio, onValueChange = { bio = it }, label = { Text("Bio") }, modifier = Modifier.fillMaxWidth())
            OutlinedTextField(value = region, onValueChange = { region = it }, label = { Text("Preferred Region") }, modifier = Modifier.fillMaxWidth())
            GradientButton("Save Profile", onClick = { vm.updateProfile(displayName, bio, region) })

            HorizontalDivider(color = BorderSubtle)
            Text("Notification Preferences", style = MaterialTheme.typography.titleMedium)
            PrefSwitch("Points Earned", nPoints) { nPoints = it }
            PrefSwitch("Campaign Updates", nCamps) { nCamps = it }
            PrefSwitch("Payment Verifications", nPays) { nPays = it }
            PrefSwitch("Promotion Opportunities", nPromos) { nPromos = it }
            OutlinedButton(onClick = { vm.updateNotificationPrefs(nPoints, nCamps, nPays, nPromos) }) {
                Text("Save Notification Preferences")
            }

            HorizontalDivider(color = BorderSubtle)
            Text("Server Endpoint & Connection Status", style = MaterialTheme.typography.titleMedium)
            when (val cs = state.connectionStatus) {
                is com.messurge.app.viewmodel.ConnectionStatus.Connected -> StatusChip(cs.summary, EmeraldSuccess)
                is com.messurge.app.viewmodel.ConnectionStatus.Checking -> Text("Checking backend health...", fontSize = 12.sp, color = TextMuted)
                is com.messurge.app.viewmodel.ConnectionStatus.Disconnected -> Text("Unreachable: ${cs.reason}", fontSize = 12.sp, color = AmberWarning)
                is com.messurge.app.viewmodel.ConnectionStatus.Unknown -> Text("Tap Test Connection to verify /api/v1/health", fontSize = 12.sp, color = TextMuted)
            }
            OutlinedTextField(value = apiUrl, onValueChange = { apiUrl = it }, label = { Text("Backend API URL") }, modifier = Modifier.fillMaxWidth())
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = { vm.saveApiBaseUrl(apiUrl) }, modifier = Modifier.weight(1f)) {
                    Text("Save & Test")
                }
                OutlinedButton(onClick = { vm.checkServerConnection() }, modifier = Modifier.weight(1f)) {
                    Text("Test Connection")
                }
            }
        }
    }
}

@Composable
private fun PrefSwitch(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(label, color = TextWhite)
        Switch(checked = checked, onCheckedChange = onChange)
    }
}

@Composable
fun LegalDocScreen(title: String, isPrivacy: Boolean, vm: MainViewModel, onBack: () -> Unit) {
    val state by vm.state.collectAsState()
    LaunchedEffect(Unit) { vm.loadLegalDocs() }
    val doc = if (isPrivacy) state.privacyPolicy else state.termsDoc

    Column(modifier = Modifier.fillMaxSize().background(DeepBlack)) {
        MessurgeTopBar(title = title, onBack = onBack)
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            MessurgeCard {
                Text(doc?.title ?: title, style = MaterialTheme.typography.titleLarge)
                Spacer(Modifier.height(8.dp))
                Text(
                    doc?.summary ?: if (isPrivacy)
                        "MESSURGE isolates all user wallets, payments, transactions, and private account details server-side. We never ask for Instagram passwords."
                    else
                        "MESSURGE is an Instagram discovery and exposure platform. Following is voluntary and unrewarded; no guaranteed followers are promised.",
                    style = MaterialTheme.typography.bodyLarge
                )
            }
        }
    }
}

@Composable
fun HelpSupportScreen(vm: MainViewModel, onBack: () -> Unit) {
    val state by vm.state.collectAsState()
    var subject by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("Billing") }
    var message by remember { mutableStateOf("") }

    LaunchedEffect(Unit) { vm.loadSupportTickets() }

    Column(modifier = Modifier.fillMaxSize().background(DeepBlack)) {
        MessurgeTopBar(title = "Help & Support", onBack = onBack)
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            state.bannerMessage?.let { item { BannerMessage(it, state.bannerIsError) } }

            item {
                MessurgeCard {
                    Text("New Support Ticket", fontWeight = FontWeight.Bold, color = TextWhite)
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(value = subject, onValueChange = { subject = it }, label = { Text("Subject") }, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(value = category, onValueChange = { category = it }, label = { Text("Category") }, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(value = message, onValueChange = { message = it }, label = { Text("Message") }, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(10.dp))
                    GradientButton(
                        text = "Submit Ticket",
                        enabled = subject.length >= 4 && message.length >= 5,
                        onClick = {
                            vm.createSupportTicket(subject, category, message)
                            subject = ""
                            message = ""
                        }
                    )
                }
            }

            items(state.supportTickets) { ticket ->
                MessurgeCard {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(ticket.subject, fontWeight = FontWeight.SemiBold, color = TextWhite)
                        StatusChip(ticket.status, ElectricBlue)
                    }
                    Spacer(Modifier.height(6.dp))
                    ticket.messages.forEach { m ->
                        Text("${m.senderType}: ${m.message}", fontSize = 12.sp, color = TextMuted)
                    }
                }
            }
        }
    }
}

@Composable
fun AccountDeletionScreen(
    vm: MainViewModel,
    onBack: () -> Unit,
    onDeleted: () -> Unit
) {
    val state by vm.state.collectAsState()
    var password by remember { mutableStateOf("") }
    var confirmed by remember { mutableStateOf(false) }

    Column(modifier = Modifier.fillMaxSize().background(DeepBlack)) {
        MessurgeTopBar(title = "Delete Account", onBack = onBack)
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            BannerMessage("Warning: Deleting your account permanently revokes sessions, unlinks your Instagram profiles, and cancels active promotions.", true)
            state.bannerMessage?.let { BannerMessage(it, state.bannerIsError) }

            OutlinedTextField(
                value = password,
                onValueChange = { password = it },
                label = { Text("Enter Current Password") },
                visualTransformation = PasswordVisualTransformation(),
                modifier = Modifier.fillMaxWidth()
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = confirmed, onCheckedChange = { confirmed = it })
                Text("I understand this action is irreversible", color = TextWhite, fontSize = 13.sp)
            }
            Button(
                onClick = { vm.deleteAccount(password, onDeleted) },
                enabled = confirmed && password.isNotBlank(),
                colors = ButtonDefaults.buttonColors(containerColor = CrimsonError),
                modifier = Modifier.fillMaxWidth().height(50.dp)
            ) {
                Text("Permanently Delete Account", color = TextWhite, fontWeight = FontWeight.Bold)
            }
        }
    }
}
