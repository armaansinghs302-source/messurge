package com.messurge.app.data.repository

import com.google.gson.Gson
import com.messurge.app.data.local.CachedIgAccountEntity
import com.messurge.app.data.local.CachedTransactionEntity
import com.messurge.app.data.local.CachedWalletEntity
import com.messurge.app.data.local.MessurgeDao
import com.messurge.app.data.local.TokenStorage
import com.messurge.app.data.remote.*
import retrofit2.Response
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

import com.messurge.app.data.local.UrlValidationResult

sealed class ApiResult<out T> {
    data class Success<T>(val data: T) : ApiResult<T>()
    data class Error(val message: String, val code: String? = null) : ApiResult<Nothing>()
}

@Singleton
class MessurgeRepository @Inject constructor(
    private val api: MessurgeApiService,
    private val tokenStorage: TokenStorage,
    private val dao: MessurgeDao,
    private val gson: Gson
) {
    fun hasValidToken(): Boolean = !tokenStorage.getAccessToken().isNullOrBlank()
    fun isOnboardingCompleted(): Boolean = tokenStorage.isOnboardingCompleted()
    fun markOnboardingCompleted() = tokenStorage.setOnboardingCompleted(true)
    fun getApiBaseUrl(): String = tokenStorage.getApiBaseUrl()
    fun setApiBaseUrl(url: String): UrlValidationResult = tokenStorage.setApiBaseUrl(url)
    fun resetApiBaseUrl(): String = tokenStorage.resetApiBaseUrl()

    suspend fun checkConnection(): ApiResult<HealthStatusDto> = safeCall { api.getHealth() }

    private fun <T> unwrap(response: Response<ApiEnvelope<T>>): ApiResult<T> {
        if (response.isSuccessful) {
            val body = response.body()
            if (body != null && body.success && body.data != null) {
                return ApiResult.Success(body.data)
            }
            return ApiResult.Error(body?.error?.message ?: "Empty response", body?.error?.code)
        }
        val errText = try {
            response.errorBody()?.string()
        } catch (_: Exception) {
            null
        }
        val parsed = try {
            if (!errText.isNullOrBlank()) gson.fromJson(errText, ApiEnvelope::class.java) else null
        } catch (_: Exception) {
            null
        }
        return ApiResult.Error(
            parsed?.error?.message ?: "Request failed (HTTP ${response.code()})",
            parsed?.error?.code
        )
    }

    private suspend fun <T> safeCall(block: suspend () -> Response<ApiEnvelope<T>>): ApiResult<T> {
        return try {
            unwrap(block())
        } catch (e: Exception) {
            ApiResult.Error(e.localizedMessage ?: "Network error. Check server connection.")
        }
    }

    suspend fun register(
        email: String,
        username: String,
        password: String,
        displayName: String,
        referralCode: String?
    ): ApiResult<AuthResponseData> {
        val res = safeCall {
            api.register(
                RegisterRequest(
                    email = email.trim(),
                    username = username.trim(),
                    password = password,
                    displayName = displayName.trim().ifBlank { null },
                    referralCode = referralCode?.trim()?.ifBlank { null }
                )
            )
        }
        if (res is ApiResult.Success) {
            tokenStorage.saveTokens(res.data.tokens.accessToken, res.data.tokens.refreshToken)
        }
        return res
    }

    suspend fun login(email: String, password: String): ApiResult<AuthResponseData> {
        val res = safeCall { api.login(LoginRequest(email.trim(), password)) }
        if (res is ApiResult.Success) {
            tokenStorage.saveTokens(res.data.tokens.accessToken, res.data.tokens.refreshToken)
        }
        return res
    }

    suspend fun verifyEmail(token: String) = safeCall { api.verifyEmail(VerifyEmailRequest(token.trim())) }
    suspend fun resendVerification(email: String) = safeCall { api.resendVerification(ResendVerificationRequest(email.trim())) }
    suspend fun forgotPassword(email: String) = safeCall { api.forgotPassword(ForgotPasswordRequest(email.trim())) }
    suspend fun resetPassword(token: String, newPassword: String) =
        safeCall { api.resetPassword(ResetPasswordRequest(token.trim(), newPassword)) }

    suspend fun logout() {
        try {
            api.logout()
        } catch (_: Exception) {
        } finally {
            tokenStorage.clearTokens()
            dao.clearWallet()
            dao.clearIgAccounts()
            dao.clearTransactions()
        }
    }

    suspend fun deleteAccount(password: String): ApiResult<Map<String, Any>> {
        val res = safeCall { api.deleteAccount(DeleteAccountRequest(password = password)) }
        if (res is ApiResult.Success) {
            tokenStorage.clearTokens()
            dao.clearWallet()
            dao.clearIgAccounts()
            dao.clearTransactions()
        }
        return res
    }

    suspend fun fetchMe(): ApiResult<UserMeDto> = safeCall { api.getMe() }
    suspend fun updateProfile(req: UpdateProfileRequest) = safeCall { api.updateMe(req) }
    suspend fun updateNotificationPrefs(req: UpdateNotificationPrefsRequest) =
        safeCall { api.updateNotificationPrefs(req) }

    suspend fun fetchInstagramAccounts(): ApiResult<InstagramListResponse> {
        val res = safeCall { api.getInstagramAccounts() }
        if (res is ApiResult.Success) {
            dao.clearIgAccounts()
            dao.replaceIgAccounts(
                res.data.accounts.map {
                    CachedIgAccountEntity(
                        id = it.id,
                        username = it.username,
                        displayName = it.displayName,
                        category = it.category,
                        isPrimary = it.isPrimary,
                        verificationStatus = it.verificationStatus,
                        followersDisplay = it.followersDisplay ?: "Not verified",
                        messurgeScore = it.messurgeScore
                    )
                }
            )
        }
        return res
    }

    suspend fun addInstagramAccount(req: AddInstagramRequest) = safeCall { api.addInstagramAccount(req) }
    suspend fun verifyInstagramManual(id: String) = safeCall { api.verifyInstagramManual(id) }
    suspend fun updateInstagramAccount(id: String, req: UpdateInstagramRequest) =
        safeCall { api.updateInstagramAccount(id, req) }
    suspend fun setPrimaryInstagram(id: String) = safeCall { api.setPrimaryInstagram(id) }
    suspend fun getInstagramAnalytics(id: String) = safeCall { api.getInstagramAnalytics(id) }
    suspend fun deleteInstagramAccount(id: String) = safeCall { api.deleteInstagramAccount(id) }

    suspend fun fetchWallet(): ApiResult<SharedWalletResponse> {
        val res = safeCall { api.getWallet() }
        if (res is ApiResult.Success) {
            dao.upsertWallet(
                CachedWalletEntity(
                    id = res.data.walletId,
                    availableBalance = res.data.availableBalance,
                    pendingBalance = res.data.pendingBalance,
                    totalEarned = res.data.totalEarned,
                    totalSpent = res.data.totalSpent,
                    updatedAtMillis = System.currentTimeMillis()
                )
            )
            dao.clearTransactions()
            dao.replaceTransactions(
                res.data.recentTransactions.map {
                    CachedTransactionEntity(
                        id = it.id,
                        amount = it.amount,
                        transactionType = it.transactionType,
                        source = it.source,
                        instagramUsername = it.instagramAccount?.username,
                        createdAt = it.createdAt
                    )
                }
            )
        }
        return res
    }

    suspend fun fetchTransactions() = safeCall { api.getWalletTransactions() }
    suspend fun fetchEarnings() = safeCall { api.getWalletEarnings() }

    suspend fun fetchDiscoveryFeed(category: String? = null, region: String? = null) =
        safeCall { api.getDiscoveryFeed(category = category?.ifBlank { null }, region = region?.ifBlank { null }, limit = 15) }

    suspend fun startDiscoverySession(profileId: String, campaignId: String?) =
        safeCall { api.startDiscoverySession(StartSessionRequest(profileId, campaignId)) }

    suspend fun recordVisit(profileId: String, visitType: String, campaignId: String?) =
        safeCall { api.recordDiscoveryVisit(profileId, VisitRequest(visitType, campaignId)) }

    suspend fun skipProfile(profileId: String) = safeCall { api.skipDiscoveryProfile(profileId) }
    suspend fun saveProfile(profileId: String) = safeCall { api.saveDiscoveryProfile(profileId) }
    suspend fun unsaveProfile(profileId: String) = safeCall { api.unsaveDiscoveryProfile(profileId) }
    suspend fun fetchSavedProfiles() = safeCall { api.getSavedProfiles() }
    suspend fun reportProfile(profileId: String, reason: String, details: String?) =
        safeCall { api.reportDiscoveryProfile(profileId, ReportRequest(reason, details)) }

    suspend fun claimDiscoveryReward(sessionToken: String, igAccountId: String?) =
        safeCall {
            api.claimDiscoveryReward(
                ClaimRewardRequest(
                    sessionToken = sessionToken,
                    instagramAccountId = igAccountId,
                    idempotencyKey = "rew_${UUID.randomUUID()}"
                )
            )
        }

    suspend fun fetchPackages() = safeCall { api.getPackages() }
    suspend fun fetchSubscriptionPlans() = safeCall { api.getSubscriptionPlans() }
    suspend fun fetchPointsPacks() = safeCall { api.getPointsPacks() }
    suspend fun fetchCampaigns() = safeCall { api.getCampaigns() }
    suspend fun fetchCampaignDetail(id: String) = safeCall { api.getCampaignDetail(id) }

    suspend fun createCampaignWithPoints(igAccountId: String, packageId: String) =
        safeCall {
            api.createCampaignWithPoints(
                CreatePointsCampaignRequest(
                    instagramAccountId = igAccountId,
                    packageId = packageId,
                    idempotencyKey = "camp_${UUID.randomUUID()}"
                )
            )
        }

    suspend fun pauseCampaign(id: String) = safeCall { api.pauseCampaign(id) }
    suspend fun resumeCampaign(id: String) = safeCall { api.resumeCampaign(id) }

    suspend fun createGPayOrder(
        purpose: String,
        igAccountId: String? = null,
        packageId: String? = null,
        pointsPackSlug: String? = null,
        subscriptionPlanId: String? = null
    ) = safeCall {
        api.createPaymentOrder(
            CreatePaymentOrderRequest(
                purpose = purpose,
                paymentMethod = "GPAY_UPI",
                instagramAccountId = igAccountId,
                packageId = packageId,
                pointsPackSlug = pointsPackSlug,
                subscriptionPlanId = subscriptionPlanId,
                idempotencyKey = "pay_${UUID.randomUUID()}"
            )
        )
    }

    suspend fun submitUtr(orderId: String, utr: String, note: String?) =
        safeCall { api.submitUtr(orderId, SubmitUtrRequest(utr.trim(), note?.trim()?.ifBlank { null })) }

    suspend fun fetchPaymentOrders() = safeCall { api.getPaymentOrders() }
    suspend fun fetchPaymentOrder(orderId: String) = safeCall { api.getPaymentOrder(orderId) }

    suspend fun fetchReferrals() = safeCall { api.getReferrals() }
    suspend fun fetchNotifications() = safeCall { api.getNotifications() }
    suspend fun markAllNotificationsRead() = safeCall { api.markAllNotificationsRead() }
    suspend fun registerDeviceToken(token: String) = safeCall { api.registerDeviceToken(DeviceTokenRequest(token)) }
    suspend fun fetchSupportTickets() = safeCall { api.getSupportTickets() }
    suspend fun createSupportTicket(subject: String, category: String, message: String) =
        safeCall { api.createSupportTicket(CreateSupportTicketRequest(subject, category, message)) }
    suspend fun replySupportTicket(id: String, message: String) =
        safeCall { api.replySupportTicket(id, SupportReplyRequest(message)) }
    suspend fun fetchPrivacyPolicy() = safeCall { api.getPrivacyPolicy() }
    suspend fun fetchTerms() = safeCall { api.getTerms() }
}
