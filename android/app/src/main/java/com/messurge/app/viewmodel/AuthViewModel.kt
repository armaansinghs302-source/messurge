package com.messurge.app.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.messurge.app.data.repository.ApiResult
import com.messurge.app.data.repository.MessurgeRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class AuthUiState(
    val loading: Boolean = false,
    val error: String? = null,
    val message: String? = null,
    val isAuthenticated: Boolean = false,
    val emailVerified: Boolean = false,
    val pendingEmail: String = "",
    val devVerificationHint: String? = null,
    val devResetHint: String? = null,
    val onboardingCompleted: Boolean = false,
    val apiBaseUrl: String = ""
)

@HiltViewModel
class AuthViewModel @Inject constructor(
    private val repo: MessurgeRepository
) : ViewModel() {

    private val _uiState = MutableStateFlow(
        AuthUiState(
            isAuthenticated = repo.hasValidToken(),
            onboardingCompleted = repo.isOnboardingCompleted(),
            apiBaseUrl = repo.getApiBaseUrl()
        )
    )
    val uiState: StateFlow<AuthUiState> = _uiState.asStateFlow()

    fun setApiBaseUrl(url: String) {
        repo.setApiBaseUrl(url.trim())
        _uiState.update {
            it.copy(
                apiBaseUrl = repo.getApiBaseUrl(),
                message = "Backend API URL set to ${repo.getApiBaseUrl()}"
            )
        }
    }

    fun clearFeedback() {
        _uiState.update { it.copy(error = null, message = null) }
    }

    fun completeOnboarding() {
        repo.markOnboardingCompleted()
        _uiState.update { it.copy(onboardingCompleted = true) }
    }

    fun checkSession(onReady: (loggedIn: Boolean, verified: Boolean) -> Unit) {
        if (!repo.hasValidToken()) {
            onReady(false, false)
            return
        }
        viewModelScope.launch {
            when (val res = repo.fetchMe()) {
                is ApiResult.Success -> {
                    _uiState.update {
                        it.copy(
                            isAuthenticated = true,
                            emailVerified = res.data.emailVerified,
                            pendingEmail = res.data.email
                        )
                    }
                    onReady(true, res.data.emailVerified)
                }
                is ApiResult.Error -> {
                    _uiState.update { it.copy(isAuthenticated = false) }
                    onReady(false, false)
                }
            }
        }
    }

    fun login(email: String, password: String, onSuccess: (verified: Boolean) -> Unit) {
        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, error = null, message = null) }
            when (val res = repo.login(email, password)) {
                is ApiResult.Success -> {
                    _uiState.update {
                        it.copy(
                            loading = false,
                            isAuthenticated = true,
                            emailVerified = res.data.user.emailVerified,
                            pendingEmail = res.data.user.email
                        )
                    }
                    onSuccess(res.data.user.emailVerified)
                }
                is ApiResult.Error -> {
                    _uiState.update { it.copy(loading = false, error = res.message) }
                }
            }
        }
    }

    fun register(
        email: String,
        username: String,
        password: String,
        displayName: String,
        referralCode: String?,
        onSuccess: () -> Unit
    ) {
        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, error = null, message = null) }
            when (val res = repo.register(email, username, password, displayName, referralCode)) {
                is ApiResult.Success -> {
                    _uiState.update {
                        it.copy(
                            loading = false,
                            isAuthenticated = true,
                            emailVerified = res.data.user.emailVerified,
                            pendingEmail = res.data.user.email,
                            devVerificationHint = res.data.devVerificationToken
                        )
                    }
                    onSuccess()
                }
                is ApiResult.Error -> {
                    _uiState.update { it.copy(loading = false, error = res.message) }
                }
            }
        }
    }

    fun verifyEmail(token: String, onVerified: () -> Unit) {
        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, error = null) }
            when (val res = repo.verifyEmail(token)) {
                is ApiResult.Success -> {
                    _uiState.update {
                        it.copy(loading = false, emailVerified = true, message = "Email verified!")
                    }
                    onVerified()
                }
                is ApiResult.Error -> {
                    _uiState.update { it.copy(loading = false, error = res.message) }
                }
            }
        }
    }

    fun resendVerification(email: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, error = null, message = null) }
            when (val res = repo.resendVerification(email)) {
                is ApiResult.Success -> {
                    val devTok = res.data["devVerificationToken"]?.toString()
                    _uiState.update {
                        it.copy(
                            loading = false,
                            message = "Verification instructions sent.",
                            devVerificationHint = devTok ?: it.devVerificationHint
                        )
                    }
                }
                is ApiResult.Error -> {
                    _uiState.update { it.copy(loading = false, error = res.message) }
                }
            }
        }
    }

    fun forgotPassword(email: String) {
        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, error = null, message = null) }
            when (val res = repo.forgotPassword(email)) {
                is ApiResult.Success -> {
                    _uiState.update {
                        it.copy(
                            loading = false,
                            message = res.data.message,
                            devResetHint = res.data.devResetToken
                        )
                    }
                }
                is ApiResult.Error -> {
                    _uiState.update { it.copy(loading = false, error = res.message) }
                }
            }
        }
    }

    fun resetPassword(token: String, newPassword: String, onReset: () -> Unit) {
        viewModelScope.launch {
            _uiState.update { it.copy(loading = true, error = null) }
            when (val res = repo.resetPassword(token, newPassword)) {
                is ApiResult.Success -> {
                    _uiState.update { it.copy(loading = false, message = "Password updated. Sign in now.") }
                    onReset()
                }
                is ApiResult.Error -> {
                    _uiState.update { it.copy(loading = false, error = res.message) }
                }
            }
        }
    }

    fun markLoggedOut() {
        _uiState.update { it.copy(isAuthenticated = false, emailVerified = false) }
    }
}
