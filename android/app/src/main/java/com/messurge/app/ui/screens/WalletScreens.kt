package com.messurge.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.messurge.app.ui.components.*
import com.messurge.app.ui.theme.*
import com.messurge.app.viewmodel.MainViewModel

@Composable
fun SharedWalletScreen(
    vm: MainViewModel,
    onGoTransactions: () -> Unit,
    onGoEarnings: () -> Unit,
    onGoCheckout: () -> Unit
) {
    val state by vm.state.collectAsState()

    LaunchedEffect(Unit) {
        vm.loadWalletDetails()
        vm.loadPaymentOrders()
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
            Text("Shared Wallet", style = MaterialTheme.typography.headlineMedium)
            Text("One shared balance across all your linked Instagram accounts", style = MaterialTheme.typography.bodyMedium)
        }

        item {
            MessurgeCard(borderColor = PurpleAccent) {
                Text("Available Balance", fontSize = 13.sp, color = TextMuted)
                Spacer(Modifier.height(6.dp))
                Text("${state.wallet?.availableBalance ?: 0} pts", fontSize = 34.sp, fontWeight = FontWeight.ExtraBold, color = TextWhite)
                Spacer(Modifier.height(10.dp))
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Total Earned: ${state.wallet?.totalEarned ?: 0} pts", fontSize = 12.sp, color = EmeraldSuccess)
                    Text("Total Spent: ${state.wallet?.totalSpent ?: 0} pts", fontSize = 12.sp, color = AmberWarning)
                }
            }
        }

        item {
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                OutlinedButton(onClick = onGoTransactions, modifier = Modifier.weight(1f)) {
                    Text("Transaction Ledger", fontSize = 12.sp)
                }
                OutlinedButton(onClick = onGoEarnings, modifier = Modifier.weight(1f)) {
                    Text("Earning History", fontSize = 12.sp)
                }
            }
        }

        item {
            Text("Points Packages (Optional GPay Checkout)", style = MaterialTheme.typography.titleMedium)
        }
        items(state.pointsPacks) { pack ->
            MessurgeCard {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Column {
                        Text(pack.name, fontWeight = FontWeight.Bold, color = TextWhite)
                        Text("₹${pack.priceInr.toInt()} • Verified GPay reconciliation", fontSize = 12.sp, color = TextMuted)
                    }
                    Button(
                        onClick = { vm.createGPayPointsOrder(pack.slug, onGoCheckout) },
                        colors = ButtonDefaults.buttonColors(containerColor = ElectricBlue)
                    ) {
                        Text("Buy ₹${pack.priceInr.toInt()}", color = TextWhite, fontSize = 12.sp)
                    }
                }
            }
        }

        item {
            Text("Recent Ledger Entries", style = MaterialTheme.typography.titleMedium)
        }
        items(state.transactions.take(12)) { tx ->
            MessurgeCard {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(tx.transactionType.replace("_", " "), fontWeight = FontWeight.SemiBold, color = TextWhite, fontSize = 13.sp)
                        Text(tx.source, fontSize = 11.sp, color = TextMuted)
                        tx.instagramAccount?.let {
                            Text("Attributed IG: @${it.username}", fontSize = 11.sp, color = ElectricBlue)
                        }
                    }
                    Column(horizontalAlignment = androidx.compose.ui.Alignment.End) {
                        Text(
                            if (tx.amount >= 0) "+${tx.amount} pts" else "${tx.amount} pts",
                            fontWeight = FontWeight.Bold,
                            color = if (tx.amount >= 0) EmeraldSuccess else AmberWarning
                        )
                        Text("Bal: ${tx.balanceAfter}", fontSize = 11.sp, color = TextMuted)
                    }
                }
            }
        }
    }
}

@Composable
fun TransactionHistoryScreen(vm: MainViewModel, onBack: () -> Unit) {
    val state by vm.state.collectAsState()
    LaunchedEffect(Unit) { vm.loadWalletDetails() }

    Column(modifier = Modifier.fillMaxSize().background(DeepBlack)) {
        MessurgeTopBar(title = "Immutable Wallet Ledger", onBack = onBack)
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            items(state.transactions) { tx ->
                MessurgeCard {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(tx.transactionType, fontWeight = FontWeight.Bold, color = TextWhite, fontSize = 13.sp)
                            Text("Source: ${tx.source}", fontSize = 12.sp, color = TextMuted)
                            tx.instagramAccount?.let { Text("IG: @${it.username}", fontSize = 11.sp, color = ElectricBlue) }
                            Text("Status: ${tx.status}", fontSize = 11.sp, color = TextMuted)
                        }
                        Text(
                            if (tx.amount >= 0) "+${tx.amount}" else "${tx.amount}",
                            fontSize = 16.sp,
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
fun PointsEarningHistoryScreen(vm: MainViewModel, onBack: () -> Unit) {
    val state by vm.state.collectAsState()
    LaunchedEffect(Unit) { vm.loadWalletDetails() }

    Column(modifier = Modifier.fillMaxSize().background(DeepBlack)) {
        MessurgeTopBar(title = "Points Earning History", onBack = onBack)
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            items(state.earnings) { ev ->
                MessurgeCard {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(ev.rule?.name ?: "Eligible Activity", fontWeight = FontWeight.SemiBold, color = TextWhite)
                            Text(ev.status, fontSize = 12.sp, color = TextMuted)
                        }
                        Text("+${ev.pointsAwarded} pts", fontWeight = FontWeight.Bold, color = EmeraldSuccess)
                    }
                }
            }
        }
    }
}
