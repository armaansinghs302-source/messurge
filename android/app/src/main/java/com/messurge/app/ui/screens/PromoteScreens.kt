package com.messurge.app.ui.screens

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.messurge.app.ui.components.*
import com.messurge.app.ui.theme.*
import com.messurge.app.viewmodel.MainViewModel

@Composable
fun PromotePackagesScreen(
    vm: MainViewModel,
    onGoCheckout: () -> Unit,
    onOpenCampaign: (String) -> Unit,
    onGoPaymentHistory: () -> Unit,
    onGoAddIg: () -> Unit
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
        verticalArrangement = Arrangement.spacedBy(12.dp),
        contentPadding = PaddingValues(vertical = 16.dp)
    ) {
        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                Column {
                    Text("Promote Profile", style = MaterialTheme.typography.headlineMedium)
                    Text("Shared Wallet: ${state.wallet?.availableBalance ?: 0} pts", color = NeonCyan, fontSize = 13.sp)
                }
                TextButton(onClick = onGoPaymentHistory) {
                    Text("Payment History", color = ElectricBlue)
                }
            }
        }

        state.bannerMessage?.let {
            item { BannerMessage(it, state.bannerIsError) }
        }

        // Select IG Account to Promote
        item {
            MessurgeCard {
                Text("1. Select Linked Instagram Profile", fontWeight = FontWeight.SemiBold, color = TextWhite)
                Spacer(Modifier.height(8.dp))
                if (state.instagramAccounts.isEmpty()) {
                    Text("Link an Instagram profile first to launch a campaign.", style = MaterialTheme.typography.bodyMedium)
                    Spacer(Modifier.height(8.dp))
                    GradientButton("Link Instagram Profile", onClick = onGoAddIg)
                } else {
                    state.instagramAccounts.forEach { acc ->
                        val selected = acc.id == state.selectedIgIdForPromotion
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { vm.selectIgForPromotion(acc.id) }
                                .padding(vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            RadioButton(selected = selected, onClick = { vm.selectIgForPromotion(acc.id) })
                            Column(modifier = Modifier.weight(1f)) {
                                Text("@${acc.username}", color = TextWhite, fontWeight = FontWeight.Medium)
                                Text("${acc.category} • ${acc.verificationStatus}", fontSize = 11.sp, color = TextMuted)
                            }
                        }
                    }
                }
            }
        }

        item {
            Text("2. Choose Promotion Package", style = MaterialTheme.typography.titleMedium)
            Text(
                "Exposure caps are maximum delivery allowances; followers remain voluntary and never guaranteed.",
                fontSize = 11.sp,
                color = TextMuted
            )
        }

        items(state.packages) { pkg ->
            MessurgeCard(borderColor = if (pkg.slug == "popular") PurpleAccent else BorderSubtle) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(pkg.name, fontSize = 18.sp, fontWeight = FontWeight.Bold, color = TextWhite)
                    StatusChip("₹${pkg.priceInr.toInt()} • ${pkg.durationDays}d", ElectricBlue)
                }
                Spacer(Modifier.height(6.dp))
                Text(pkg.description, style = MaterialTheme.typography.bodyMedium)
                Spacer(Modifier.height(10.dp))
                Text(
                    "Max Exposure: ${pkg.maxImpressions} impressions${pkg.pointsCost?.let { " • Or $it pts" } ?: ""}",
                    fontSize = 12.sp,
                    color = NeonCyan
                )
                Spacer(Modifier.height(12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    pkg.pointsCost?.let { pts ->
                        OutlinedButton(
                            onClick = {
                                vm.promoteWithPoints(pkg.id) {
                                    state.selectedCampaign?.id?.let(onOpenCampaign)
                                }
                            },
                            modifier = Modifier.weight(1f),
                            enabled = state.instagramAccounts.isNotEmpty()
                        ) {
                            Text("Use $pts Pts", fontSize = 12.sp)
                        }
                    }
                    Button(
                        onClick = { vm.createGPayCampaignOrder(pkg.id, onGoCheckout) },
                        modifier = Modifier.weight(1f),
                        colors = ButtonDefaults.buttonColors(containerColor = PurpleAccent),
                        enabled = state.instagramAccounts.isNotEmpty()
                    ) {
                        Text("Pay ₹${pkg.priceInr.toInt()} (GPay)", fontSize = 12.sp, color = TextWhite)
                    }
                }
            }
        }

        item {
            Spacer(Modifier.height(6.dp))
            Text("Your Campaigns", style = MaterialTheme.typography.titleMedium)
        }

        items(state.campaigns) { camp ->
            MessurgeCard(onClick = { onOpenCampaign(camp.id) }) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(camp.name, fontWeight = FontWeight.SemiBold, color = TextWhite)
                    StatusChip(camp.status, if (camp.status == "ACTIVE") EmeraldSuccess else AmberWarning)
                }
                Spacer(Modifier.height(6.dp))
                Text(
                    "${camp.impressionsDelivered}/${camp.maxImpressions} impressions • ${camp.uniqueVisitsCount} unique visits • ${camp.linkOpensCount} IG link opens",
                    fontSize = 12.sp,
                    color = TextMuted
                )
            }
        }
    }
}

@Composable
fun PaymentCheckoutScreen(
    vm: MainViewModel,
    onBack: () -> Unit,
    onProceedToPending: () -> Unit
) {
    val state by vm.state.collectAsState()
    val context = LocalContext.current
    val order = state.activeCheckoutOrder

    Column(modifier = Modifier.fillMaxSize().background(DeepBlack)) {
        MessurgeTopBar(title = "Checkout", onBack = onBack)
        if (order == null) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("No active checkout order.", color = TextMuted)
            }
        } else {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(14.dp)
            ) {
                MessurgeCard(borderColor = PurpleAccent) {
                    Text("Order ${order.payment.orderCode}", fontWeight = FontWeight.Bold, color = TextWhite, fontSize = 18.sp)
                    Spacer(Modifier.height(6.dp))
                    Text("Amount: ₹${order.payment.amountPaise / 100.0}", fontSize = 22.sp, fontWeight = FontWeight.ExtraBold, color = NeonCyan)
                    Spacer(Modifier.height(6.dp))
                    Text("Purpose: ${order.payment.purpose}", style = MaterialTheme.typography.bodyMedium)
                    order.campaign?.let {
                        Text("Campaign: ${it.name} (Status: ${it.status})", fontSize = 12.sp, color = AmberWarning)
                    }
                }

                MessurgeCard {
                    Text("Google Pay / UPI Payment Flow", fontWeight = FontWeight.SemiBold, color = TextWhite)
                    Spacer(Modifier.height(8.dp))
                    Text(order.checkoutInstructions.instructions, style = MaterialTheme.typography.bodyMedium)
                    Spacer(Modifier.height(10.dp))
                    Text(
                        "Important: Opening GPay does not verify payment. After paying, submit your 12-digit UTR reference for admin verification.",
                        fontSize = 12.sp,
                        color = AmberWarning
                    )
                }

                order.checkoutInstructions.upiIntentUri?.let { uriString ->
                    GradientButton(
                        text = "Pay via Google Pay / UPI App",
                        onClick = {
                            try {
                                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(uriString)))
                            } catch (_: Exception) {
                                // Handled gracefully if no UPI app installed on test device
                            }
                        }
                    )
                }

                GradientButton(
                    text = "I Have Completed Payment — Submit UTR",
                    onClick = onProceedToPending
                )
            }
        }
    }
}

@Composable
fun PaymentPendingScreen(
    vm: MainViewModel,
    onBack: () -> Unit,
    onSubmitted: () -> Unit
) {
    val state by vm.state.collectAsState()
    val order = state.activeCheckoutOrder?.payment
    var utr by remember { mutableStateOf("") }
    var note by remember { mutableStateOf("") }

    Column(modifier = Modifier.fillMaxSize().background(DeepBlack)) {
        MessurgeTopBar(title = "Submit Payment Reference", onBack = onBack)
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            state.bannerMessage?.let { BannerMessage(it, state.bannerIsError) }

            MessurgeCard(borderColor = AmberWarning) {
                Text("Verification Required", fontWeight = FontWeight.Bold, color = AmberWarning)
                Spacer(Modifier.height(6.dp))
                Text(
                    "Your campaign remains PENDING until an authorized payment administrator verifies incoming funds in owner GPay records.",
                    style = MaterialTheme.typography.bodyMedium
                )
            }

            OutlinedTextField(
                value = utr,
                onValueChange = { utr = it },
                label = { Text("12-digit UPI / UTR Transaction Reference") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = note,
                onValueChange = { note = it },
                label = { Text("Optional Note (e.g. GPay name)") },
                modifier = Modifier.fillMaxWidth()
            )

            GradientButton(
                text = "Submit for Verification",
                loading = state.loading,
                enabled = order != null && utr.trim().length >= 10,
                onClick = {
                    if (order != null) {
                        vm.submitUtrReference(order.id, utr, note, onSubmitted)
                    }
                }
            )
        }
    }
}

@Composable
fun PaymentConfirmationScreen(
    vm: MainViewModel,
    onDone: () -> Unit
) {
    val state by vm.state.collectAsState()
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(DeepBlack)
            .padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        StatusChip("PAYMENT VERIFICATION PENDING", AmberWarning)
        Spacer(Modifier.height(16.dp))
        Text("Reference Submitted", style = MaterialTheme.typography.headlineMedium)
        Spacer(Modifier.height(10.dp))
        Text(
            state.lastVerificationMsg
                ?: "Payment verification pending. Your promotion campaign will activate automatically once verified.",
            style = MaterialTheme.typography.bodyMedium
        )
        Spacer(Modifier.height(24.dp))
        GradientButton("View Payment History", onClick = onDone)
    }
}

@Composable
fun PaymentHistoryScreen(
    vm: MainViewModel,
    onBack: () -> Unit
) {
    val state by vm.state.collectAsState()
    LaunchedEffect(Unit) { vm.loadPaymentOrders() }

    Column(modifier = Modifier.fillMaxSize().background(DeepBlack)) {
        MessurgeTopBar(title = "Payment History", onBack = onBack)
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            items(state.paymentOrders) { ord ->
                MessurgeCard {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(ord.orderCode, fontWeight = FontWeight.Bold, color = TextWhite)
                        StatusChip(
                            ord.status,
                            when (ord.status) {
                                "PAID" -> EmeraldSuccess
                                "AWAITING_VERIFICATION", "PENDING" -> AmberWarning
                                else -> CrimsonError
                            }
                        )
                    }
                    Spacer(Modifier.height(6.dp))
                    Text("₹${ord.amountPaise / 100.0} • ${ord.paymentMethod} • ${ord.purpose}", fontSize = 13.sp, color = TextMuted)
                    ord.upiTransactionRef?.let {
                        Text("UTR Ref: $it", fontSize = 12.sp, color = ElectricBlue)
                    }
                    ord.campaign?.let {
                        Text("Campaign: ${it.name} (${it.status})", fontSize = 12.sp, color = TextMuted)
                    }
                }
            }
        }
    }
}

@Composable
fun CampaignDetailsScreen(
    campaignId: String,
    vm: MainViewModel,
    onBack: () -> Unit
) {
    val state by vm.state.collectAsState()
    LaunchedEffect(campaignId) { vm.loadCampaignDetail(campaignId) }
    val camp = state.selectedCampaign

    Column(modifier = Modifier.fillMaxSize().background(DeepBlack)) {
        MessurgeTopBar(title = "Campaign Analytics", onBack = onBack)
        if (camp == null) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator(color = PurpleAccent)
            }
        } else {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .verticalScroll(rememberScrollState())
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                MessurgeCard(borderColor = PurpleAccent) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(camp.name, style = MaterialTheme.typography.titleLarge)
                        StatusChip(camp.status, if (camp.status == "ACTIVE") EmeraldSuccess else AmberWarning)
                    }
                    Spacer(Modifier.height(6.dp))
                    camp.instagramAccount?.let {
                        Text("Target Instagram: @${it.username}", color = ElectricBlue, fontSize = 13.sp)
                        Text(
                            "Verified Follower Count: ${if (it.followersVerified && it.followersCount != null) it.followersCount else "Not verified"}",
                            color = TextMuted,
                            fontSize = 12.sp
                        )
                    }
                    Spacer(Modifier.height(8.dp))
                    Text("Remaining Duration: ${camp.remainingHours} hours", color = NeonCyan, fontSize = 13.sp)
                }

                // Metrics Grid
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    MetricBox("Impressions", "${camp.impressionsDelivered} / ${camp.maxImpressions}", Modifier.weight(1f))
                    MetricBox("Unique Visits", "${camp.uniqueVisitsCount}", Modifier.weight(1f))
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    MetricBox("IG Link Opens", "${camp.linkOpensCount}", Modifier.weight(1f))
                    MetricBox("Funding", camp.fundingSource, Modifier.weight(1f))
                }

                if (camp.status == "ACTIVE" || camp.status == "PAUSED") {
                    GradientButton(
                        text = if (camp.status == "ACTIVE") "Pause Campaign" else "Resume Campaign",
                        onClick = { vm.toggleCampaignPause(camp) }
                    )
                }

                Text(
                    "Impressions, unique profile visits, and Instagram link opens are tracked separately and never misrepresented as Instagram followers.",
                    fontSize = 11.sp,
                    color = TextMuted
                )
            }
        }
    }
}

@Composable
private fun MetricBox(label: String, value: String, modifier: Modifier = Modifier) {
    MessurgeCard(modifier = modifier) {
        Text(label, fontSize = 12.sp, color = TextMuted)
        Spacer(Modifier.height(4.dp))
        Text(value, fontSize = 18.sp, fontWeight = FontWeight.Bold, color = TextWhite)
    }
}
