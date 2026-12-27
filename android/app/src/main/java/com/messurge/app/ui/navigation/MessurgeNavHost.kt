package com.messurge.app.ui.navigation

import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavType
import androidx.navigation.compose.*
import androidx.navigation.navArgument
import com.messurge.app.ui.screens.*
import com.messurge.app.ui.theme.*
import com.messurge.app.viewmodel.AuthViewModel
import com.messurge.app.viewmodel.MainViewModel

private data class BottomNavTab(
    val route: String,
    val label: String,
    val icon: ImageVector
)

private val bottomTabs = listOf(
    BottomNavTab("home", "Home", Icons.Default.Home),
    BottomNavTab("discover", "Discover", Icons.Default.Explore),
    BottomNavTab("promote", "Promote", Icons.Default.Campaign),
    BottomNavTab("wallet", "Wallet", Icons.Default.AccountBalanceWallet),
    BottomNavTab("profile", "Profile", Icons.Default.Person)
)

@Composable
fun MessurgeNavHost() {
    val navController = rememberNavController()
    val authViewModel: AuthViewModel = hiltViewModel()
    val mainViewModel: MainViewModel = hiltViewModel()

    val navBackStackEntry by navController.currentBackStackEntryAsState()
    val currentRoute = navBackStackEntry?.destination?.route
    val showBottomBar = currentRoute in bottomTabs.map { it.route }

    Scaffold(
        containerColor = DeepBlack,
        bottomBar = {
            if (showBottomBar) {
                NavigationBar(containerColor = Charcoal, contentColor = TextWhite) {
                    bottomTabs.forEach { tab ->
                        val selected = currentRoute == tab.route
                        NavigationBarItem(
                            selected = selected,
                            onClick = {
                                navController.navigate(tab.route) {
                                    popUpTo(navController.graph.findStartDestination().id) {
                                        saveState = true
                                    }
                                    launchSingleTop = true
                                    restoreState = true
                                }
                            },
                            icon = { Icon(tab.icon, contentDescription = tab.label) },
                            label = { Text(tab.label) },
                            colors = NavigationBarItemDefaults.colors(
                                selectedIconColor = PurpleGlow,
                                selectedTextColor = TextWhite,
                                indicatorColor = PurpleAccent.copy(alpha = 0.2f),
                                unselectedIconColor = TextMuted,
                                unselectedTextColor = TextMuted
                            )
                        )
                    }
                }
            }
        }
    ) { padding ->
        NavHost(
            navController = navController,
            startDestination = "splash",
            modifier = Modifier.padding(padding)
        ) {
            composable("splash") {
                SplashScreen(authViewModel) { target ->
                    val dest = if (target == "main") "home" else target
                    navController.navigate(dest) {
                        popUpTo("splash") { inclusive = true }
                    }
                }
            }
            composable("onboarding") {
                OnboardingScreen(authViewModel) {
                    navController.navigate("login") {
                        popUpTo("onboarding") { inclusive = true }
                    }
                }
            }
            composable("login") {
                LoginScreen(
                    authViewModel = authViewModel,
                    onLoginSuccess = { verified ->
                        val dest = if (verified) "home" else "verify_email"
                        navController.navigate(dest) {
                            popUpTo("login") { inclusive = true }
                        }
                    },
                    onGoRegister = { navController.navigate("register") },
                    onGoForgot = { navController.navigate("forgot_password") }
                )
            }
            composable("register") {
                RegisterScreen(
                    authViewModel = authViewModel,
                    onRegistered = {
                        navController.navigate("verify_email") {
                            popUpTo("register") { inclusive = true }
                        }
                    },
                    onGoLogin = { navController.popBackStack() }
                )
            }
            composable("verify_email") {
                EmailVerificationScreen(
                    authViewModel = authViewModel,
                    onVerified = {
                        navController.navigate("home") {
                            popUpTo(0) { inclusive = true }
                        }
                    },
                    onSkipForNow = {
                        navController.navigate("home") {
                            popUpTo(0) { inclusive = true }
                        }
                    }
                )
            }
            composable("forgot_password") {
                ForgotPasswordScreen(authViewModel) { navController.popBackStack() }
            }

            // Bottom Navigation Destinations
            composable("home") {
                HomeDashboardScreen(
                    vm = mainViewModel,
                    onGoDiscover = { navController.navigate("discover") },
                    onGoPromote = { navController.navigate("promote") },
                    onGoWallet = { navController.navigate("wallet") },
                    onGoAddIg = { navController.navigate("add_ig") },
                    onGoIgManager = { navController.navigate("ig_manager") },
                    onGoReferrals = { navController.navigate("referrals") },
                    onGoNotifications = { navController.navigate("notifications") },
                    onOpenCampaign = { id -> navController.navigate("campaign/$id") }
                )
            }
            composable("discover") {
                DiscoverScreen(mainViewModel)
            }
            composable("promote") {
                PromotePackagesScreen(
                    vm = mainViewModel,
                    onGoCheckout = { navController.navigate("payment_checkout") },
                    onOpenCampaign = { id -> navController.navigate("campaign/$id") },
                    onGoPaymentHistory = { navController.navigate("payment_history") },
                    onGoAddIg = { navController.navigate("add_ig") }
                )
            }
            composable("wallet") {
                SharedWalletScreen(
                    vm = mainViewModel,
                    onGoTransactions = { navController.navigate("wallet_transactions") },
                    onGoEarnings = { navController.navigate("wallet_earnings") },
                    onGoCheckout = { navController.navigate("payment_checkout") }
                )
            }
            composable("profile") {
                ProfileHubScreen(
                    vm = mainViewModel,
                    onNavigate = { route -> navController.navigate(route) },
                    onLoggedOut = {
                        authViewModel.markLoggedOut()
                        navController.navigate("login") {
                            popUpTo(0) { inclusive = true }
                        }
                    }
                )
            }

            // Secondary Screens
            composable("ig_manager") {
                InstagramManagerScreen(
                    vm = mainViewModel,
                    onBack = { navController.popBackStack() },
                    onAddAccount = { navController.navigate("add_ig") },
                    onOpenAnalytics = { id -> navController.navigate("ig_analytics/$id") }
                )
            }
            composable("add_ig") {
                AddInstagramScreen(mainViewModel) { navController.popBackStack() }
            }
            composable(
                route = "ig_analytics/{igId}",
                arguments = listOf(navArgument("igId") { type = NavType.StringType })
            ) { entry ->
                val igId = entry.arguments?.getString("igId") ?: ""
                InstagramAnalyticsScreen(igId, mainViewModel) { navController.popBackStack() }
            }
            composable(
                route = "campaign/{campaignId}",
                arguments = listOf(navArgument("campaignId") { type = NavType.StringType })
            ) { entry ->
                val cid = entry.arguments?.getString("campaignId") ?: ""
                CampaignDetailsScreen(cid, mainViewModel) { navController.popBackStack() }
            }
            composable("payment_checkout") {
                PaymentCheckoutScreen(
                    vm = mainViewModel,
                    onBack = { navController.popBackStack() },
                    onProceedToPending = { navController.navigate("payment_pending") }
                )
            }
            composable("payment_pending") {
                PaymentPendingScreen(
                    vm = mainViewModel,
                    onBack = { navController.popBackStack() },
                    onSubmitted = { navController.navigate("payment_confirmation") }
                )
            }
            composable("payment_confirmation") {
                PaymentConfirmationScreen(mainViewModel) {
                    navController.navigate("payment_history") {
                        popUpTo("promote")
                    }
                }
            }
            composable("payment_history") {
                PaymentHistoryScreen(mainViewModel) { navController.popBackStack() }
            }
            composable("wallet_transactions") {
                TransactionHistoryScreen(mainViewModel) { navController.popBackStack() }
            }
            composable("wallet_earnings") {
                PointsEarningHistoryScreen(mainViewModel) { navController.popBackStack() }
            }
            composable("referrals") {
                ReferralDashboardScreen(mainViewModel) { navController.popBackStack() }
            }
            composable("premium") {
                PremiumMembershipScreen(
                    vm = mainViewModel,
                    onBack = { navController.popBackStack() },
                    onGoCheckout = { navController.navigate("payment_checkout") }
                )
            }
            composable("notifications") {
                NotificationsScreen(mainViewModel) { navController.popBackStack() }
            }
            composable("settings") {
                SettingsScreen(mainViewModel) { navController.popBackStack() }
            }
            composable("support") {
                HelpSupportScreen(mainViewModel) { navController.popBackStack() }
            }
            composable("privacy") {
                LegalDocScreen("Privacy Policy", true, mainViewModel) { navController.popBackStack() }
            }
            composable("terms") {
                LegalDocScreen("Terms & Conditions", false, mainViewModel) { navController.popBackStack() }
            }
            composable("delete_account") {
                AccountDeletionScreen(mainViewModel, onBack = { navController.popBackStack() }) {
                    authViewModel.markLoggedOut()
                    navController.navigate("login") {
                        popUpTo(0) { inclusive = true }
                    }
                }
            }
        }
    }
}
