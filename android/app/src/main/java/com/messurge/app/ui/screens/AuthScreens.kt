package com.messurge.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Explore
import androidx.compose.material.icons.filled.Wallet
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.messurge.app.ui.components.BannerMessage
import com.messurge.app.ui.components.GradientButton
import com.messurge.app.ui.components.MessurgeCard
import com.messurge.app.ui.components.MessurgeTopBar
import com.messurge.app.ui.components.StatusChip
import com.messurge.app.ui.theme.*
import com.messurge.app.viewmodel.AuthViewModel
import com.messurge.app.viewmodel.ConnectionStatus

@Composable
fun SplashScreen(
    authViewModel: AuthViewModel,
    onNavigate: (route: String) -> Unit
) {
    val state by authViewModel.uiState.collectAsState()

    LaunchedEffect(Unit) {
        authViewModel.checkSession { loggedIn, verified ->
            when {
                !state.onboardingCompleted && !loggedIn -> onNavigate("onboarding")
                !loggedIn -> onNavigate("login")
                !verified -> onNavigate("verify_email")
                else -> onNavigate("main")
            }
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(DeepBlack),
        contentAlignment = Alignment.Center
    ) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Box(
                modifier = Modifier
                    .size(84.dp)
                    .clip(RoundedCornerShape(24.dp))
                    .background(Brush.linearGradient(listOf(PurpleAccent, ElectricBlue))),
                contentAlignment = Alignment.Center
            ) {
                Text("M", fontSize = 40.sp, fontWeight = FontWeight.ExtraBold, color = TextWhite)
            }
            Spacer(Modifier.height(18.dp))
            Text("MESSURGE", fontSize = 26.sp, fontWeight = FontWeight.Bold, color = TextWhite, letterSpacing = 2.sp)
            Spacer(Modifier.height(6.dp))
            Text("Discover & Promote Instagram Profiles", fontSize = 13.sp, color = TextMuted)
            Spacer(Modifier.height(24.dp))
            CircularProgressIndicator(color = PurpleAccent, strokeWidth = 2.5.dp)
        }
    }
}

@Composable
fun OnboardingScreen(
    authViewModel: AuthViewModel,
    onDone: () -> Unit
) {
    var step by remember { mutableIntStateOf(0) }
    val slides = listOf(
        Triple(
            Icons.Default.Explore,
            "Legitimate Profile Discovery",
            "Explore real opted-in Instagram creators sorted by the 0–100 MESSURGE Score. Following is always voluntary—never forced or automated."
        ),
        Triple(
            Icons.Default.Wallet,
            "One Shared Points Wallet",
            "Link up to 3 Instagram profiles under one MESSURGE account. All points earned flow into one shared wallet to promote any profile."
        ),
        Triple(
            Icons.Default.AutoAwesome,
            "Transparent Promotions",
            "Launch exposure campaigns using shared points or verified GPay orders with real impression, visit, and click analytics."
        )
    )

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(DeepBlack)
            .padding(24.dp),
        verticalArrangement = Arrangement.SpaceBetween,
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
            TextButton(onClick = {
                authViewModel.completeOnboarding()
                onDone()
            }) {
                Text("Skip", color = TextMuted)
            }
        }

        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            val (icon, title, desc) = slides[step]
            Box(
                modifier = Modifier
                    .size(96.dp)
                    .clip(CircleShape)
                    .background(Brush.linearGradient(listOf(PurpleAccent.copy(alpha = 0.25f), ElectricBlue.copy(alpha = 0.25f)))),
                contentAlignment = Alignment.Center
            ) {
                Icon(icon, contentDescription = null, tint = NeonCyan, modifier = Modifier.size(44.dp))
            }
            Spacer(Modifier.height(28.dp))
            Text(title, style = MaterialTheme.typography.headlineMedium, textAlign = TextAlign.Center)
            Spacer(Modifier.height(12.dp))
            Text(desc, style = MaterialTheme.typography.bodyMedium, textAlign = TextAlign.Center)
        }

        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                repeat(slides.size) { i ->
                    Box(
                        modifier = Modifier
                            .height(8.dp)
                            .width(if (i == step) 26.dp else 8.dp)
                            .clip(CircleShape)
                            .background(if (i == step) PurpleAccent else BorderSubtle)
                    )
                }
            }
            Spacer(Modifier.height(24.dp))
            GradientButton(
                text = if (step < slides.lastIndex) "Next" else "Get Started",
                onClick = {
                    if (step < slides.lastIndex) step++
                    else {
                        authViewModel.completeOnboarding()
                        onDone()
                    }
                }
            )
        }
    }
}

@Composable
fun LoginScreen(
    authViewModel: AuthViewModel,
    onLoginSuccess: (verified: Boolean) -> Unit,
    onGoRegister: () -> Unit,
    onGoForgot: () -> Unit
) {
    val state by authViewModel.uiState.collectAsState()
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var showServerDialog by remember { mutableStateOf(false) }
    var serverUrlInput by remember(state.apiBaseUrl) { mutableStateOf(state.apiBaseUrl) }

    LaunchedEffect(Unit) {
        authViewModel.checkServerConnection()
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(DeepBlack)
            .verticalScroll(rememberScrollState())
            .padding(24.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Text("Welcome Back", style = MaterialTheme.typography.headlineLarge)
        Spacer(Modifier.height(6.dp))
        Text("Sign in to your MESSURGE account", style = MaterialTheme.typography.bodyMedium)
        Spacer(Modifier.height(14.dp))

        // Live Server Connection Status Strip
        MessurgeCard(
            borderColor = when (state.connectionStatus) {
                is ConnectionStatus.Connected -> EmeraldSuccess
                is ConnectionStatus.Disconnected -> AmberWarning
                else -> BorderSubtle
            },
            onClick = { showServerDialog = true }
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = when (val cs = state.connectionStatus) {
                            is ConnectionStatus.Connected -> cs.summary
                            is ConnectionStatus.Checking -> "Checking backend health..."
                            is ConnectionStatus.Disconnected -> "Server unreachable"
                            is ConnectionStatus.Unknown -> "Backend status unknown"
                        },
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = when (state.connectionStatus) {
                            is ConnectionStatus.Connected -> EmeraldSuccess
                            is ConnectionStatus.Disconnected -> AmberWarning
                            else -> TextWhite
                        }
                    )
                    Text(state.apiBaseUrl, fontSize = 11.sp, color = TextMuted, maxLines = 1)
                }
                Spacer(Modifier.width(8.dp))
                Text(
                    "Configure",
                    color = ElectricBlue,
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold
                )
            }
        }
        Spacer(Modifier.height(18.dp))

        state.error?.let {
            BannerMessage(it, isError = true)
            Spacer(Modifier.height(12.dp))
        }
        state.message?.let {
            BannerMessage(it, isError = false)
            Spacer(Modifier.height(12.dp))
        }

        OutlinedTextField(
            value = email,
            onValueChange = { email = it },
            label = { Text("Email") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(14.dp))
        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            label = { Text("Password") },
            visualTransformation = PasswordVisualTransformation(),
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(8.dp))
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Text(
                "Test Connection",
                color = TextMuted,
                fontSize = 12.sp,
                modifier = Modifier.clickable { authViewModel.checkServerConnection() }
            )
            Text(
                "Forgot Password?",
                color = ElectricBlue,
                fontSize = 13.sp,
                modifier = Modifier.clickable {
                    authViewModel.clearFeedback()
                    onGoForgot()
                }
            )
        }
        Spacer(Modifier.height(22.dp))
        GradientButton(
            text = "Sign In",
            loading = state.loading,
            enabled = email.isNotBlank() && password.isNotBlank(),
            onClick = { authViewModel.login(email, password, onLoginSuccess) }
        )
        Spacer(Modifier.height(18.dp))
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
            Text("New to MESSURGE? ", color = TextMuted, fontSize = 14.sp)
            Text(
                "Create Account",
                color = PurpleGlow,
                fontWeight = FontWeight.SemiBold,
                fontSize = 14.sp,
                modifier = Modifier.clickable {
                    authViewModel.clearFeedback()
                    onGoRegister()
                }
            )
        }
    }

    if (showServerDialog) {
        AlertDialog(
            onDismissRequest = {
                authViewModel.clearServerUrlError()
                showServerDialog = false
            },
            title = { Text("Backend Server URL") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "Enter your MESSURGE backend URL (release builds require https://, e.g. https://messurge-api.onrender.com/api/v1/).",
                        fontSize = 12.sp,
                        color = TextMuted
                    )
                    OutlinedTextField(
                        value = serverUrlInput,
                        onValueChange = {
                            serverUrlInput = it
                            authViewModel.clearServerUrlError()
                        },
                        label = { Text("API Base URL") },
                        isError = state.serverUrlError != null,
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    state.serverUrlError?.let { err ->
                        Text(err, color = CrimsonError, fontSize = 12.sp)
                    }
                    when (val cs = state.connectionStatus) {
                        is ConnectionStatus.Connected -> StatusChip(cs.summary, EmeraldSuccess)
                        is ConnectionStatus.Checking -> Text("Checking health...", fontSize = 12.sp, color = TextMuted)
                        is ConnectionStatus.Disconnected -> Text("Health check failed: ${cs.reason}", fontSize = 12.sp, color = AmberWarning)
                        is ConnectionStatus.Unknown -> Unit
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    authViewModel.setApiBaseUrl(serverUrlInput) {
                        showServerDialog = false
                    }
                }) {
                    Text("Save & Test")
                }
            },
            dismissButton = {
                Row {
                    TextButton(onClick = {
                        authViewModel.resetApiBaseUrl()
                        serverUrlInput = state.apiBaseUrl
                    }) {
                        Text("Reset")
                    }
                    TextButton(onClick = {
                        authViewModel.clearServerUrlError()
                        showServerDialog = false
                    }) {
                        Text("Cancel")
                    }
                }
            }
        )
    }
}

@Composable
fun RegisterScreen(
    authViewModel: AuthViewModel,
    onRegistered: () -> Unit,
    onGoLogin: () -> Unit
) {
    val state by authViewModel.uiState.collectAsState()
    var email by remember { mutableStateOf("") }
    var username by remember { mutableStateOf("") }
    var displayName by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var referralCode by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(DeepBlack)
            .verticalScroll(rememberScrollState())
            .padding(24.dp)
    ) {
        Text("Create Account", style = MaterialTheme.typography.headlineLarge)
        Spacer(Modifier.height(6.dp))
        Text(
            "Link up to 3 Instagram profiles under one shared points wallet. We never ask for your Instagram password.",
            style = MaterialTheme.typography.bodyMedium
        )
        Spacer(Modifier.height(20.dp))

        state.error?.let {
            BannerMessage(it, isError = true)
            Spacer(Modifier.height(12.dp))
        }

        OutlinedTextField(
            value = email,
            onValueChange = { email = it },
            label = { Text("Email Address") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = username,
            onValueChange = { username = it },
            label = { Text("MESSURGE Username (letters, numbers, _)") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = displayName,
            onValueChange = { displayName = it },
            label = { Text("Display Name") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = password,
            onValueChange = { password = it },
            label = { Text("Password (min 8 chars)") },
            visualTransformation = PasswordVisualTransformation(),
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(12.dp))
        OutlinedTextField(
            value = referralCode,
            onValueChange = { referralCode = it },
            label = { Text("Referral Code (Optional)") },
            singleLine = true,
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(22.dp))
        GradientButton(
            text = "Register",
            loading = state.loading,
            enabled = email.isNotBlank() && username.isNotBlank() && password.length >= 8,
            onClick = {
                authViewModel.register(email, username, password, displayName, referralCode, onRegistered)
            }
        )
        Spacer(Modifier.height(16.dp))
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
            Text("Already registered? ", color = TextMuted, fontSize = 14.sp)
            Text(
                "Sign In",
                color = ElectricBlue,
                fontWeight = FontWeight.SemiBold,
                modifier = Modifier.clickable {
                    authViewModel.clearFeedback()
                    onGoLogin()
                }
            )
        }
    }
}

@Composable
fun EmailVerificationScreen(
    authViewModel: AuthViewModel,
    onVerified: () -> Unit,
    onSkipForNow: () -> Unit
) {
    val state by authViewModel.uiState.collectAsState()
    var token by remember(state.devVerificationHint) { mutableStateOf(state.devVerificationHint ?: "") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(DeepBlack)
            .padding(24.dp),
        verticalArrangement = Arrangement.Center
    ) {
        Text("Verify Your Email", style = MaterialTheme.typography.headlineMedium)
        Spacer(Modifier.height(8.dp))
        Text(
            "Enter the verification token sent to ${state.pendingEmail.ifBlank { "your email" }} to activate onboarding rewards.",
            style = MaterialTheme.typography.bodyMedium
        )
        Spacer(Modifier.height(16.dp))

        state.devVerificationHint?.let {
            MessurgeCard(borderColor = ElectricBlue) {
                Text("Dev/Local Verification Token:", fontSize = 12.sp, color = ElectricBlue)
                Text(it, fontSize = 12.sp, color = TextWhite)
            }
            Spacer(Modifier.height(12.dp))
        }

        state.error?.let {
            BannerMessage(it, isError = true)
            Spacer(Modifier.height(12.dp))
        }
        state.message?.let {
            BannerMessage(it, isError = false)
            Spacer(Modifier.height(12.dp))
        }

        OutlinedTextField(
            value = token,
            onValueChange = { token = it },
            label = { Text("Verification Token") },
            modifier = Modifier.fillMaxWidth()
        )
        Spacer(Modifier.height(18.dp))
        GradientButton(
            text = "Verify Email",
            loading = state.loading,
            enabled = token.isNotBlank(),
            onClick = { authViewModel.verifyEmail(token, onVerified) }
        )
        Spacer(Modifier.height(10.dp))
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            TextButton(onClick = {
                if (state.pendingEmail.isNotBlank()) authViewModel.resendVerification(state.pendingEmail)
            }) {
                Text("Resend Token", color = ElectricBlue)
            }
            TextButton(onClick = onSkipForNow) {
                Text("Continue to App", color = TextMuted)
            }
        }
    }
}

@Composable
fun ForgotPasswordScreen(
    authViewModel: AuthViewModel,
    onBack: () -> Unit
) {
    val state by authViewModel.uiState.collectAsState()
    var email by remember { mutableStateOf("") }
    var resetToken by remember(state.devResetHint) { mutableStateOf(state.devResetHint ?: "") }
    var newPassword by remember { mutableStateOf("") }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(DeepBlack)
    ) {
        MessurgeTopBar(title = "Reset Password", onBack = onBack)
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            state.error?.let { BannerMessage(it, isError = true) }
            state.message?.let { BannerMessage(it, isError = false) }

            OutlinedTextField(
                value = email,
                onValueChange = { email = it },
                label = { Text("Account Email") },
                modifier = Modifier.fillMaxWidth()
            )
            GradientButton(
                text = "Send Reset Token",
                loading = state.loading,
                enabled = email.isNotBlank(),
                onClick = { authViewModel.forgotPassword(email) }
            )

            HorizontalDivider(color = BorderSubtle, modifier = Modifier.padding(vertical = 8.dp))

            OutlinedTextField(
                value = resetToken,
                onValueChange = { resetToken = it },
                label = { Text("Reset Token") },
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = newPassword,
                onValueChange = { newPassword = it },
                label = { Text("New Password (min 8 chars)") },
                visualTransformation = PasswordVisualTransformation(),
                modifier = Modifier.fillMaxWidth()
            )
            GradientButton(
                text = "Update Password",
                loading = state.loading,
                enabled = resetToken.isNotBlank() && newPassword.length >= 8,
                onClick = { authViewModel.resetPassword(resetToken, newPassword, onBack) }
            )
        }
    }
}
