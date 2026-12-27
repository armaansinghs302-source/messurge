package com.messurge.app.data.remote

import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

interface MessurgeApiService {

    @GET("health")
    suspend fun getHealth(): Response<ApiEnvelope<HealthStatusDto>>

    // Auth
    @POST("auth/register")
    suspend fun register(@Body body: RegisterRequest): Response<ApiEnvelope<AuthResponseData>>

    @POST("auth/login")
    suspend fun login(@Body body: LoginRequest): Response<ApiEnvelope<AuthResponseData>>

    @POST("auth/verify-email")
    suspend fun verifyEmail(@Body body: VerifyEmailRequest): Response<ApiEnvelope<VerifyEmailData>>

    @POST("auth/resend-verification")
    suspend fun resendVerification(@Body body: ResendVerificationRequest): Response<ApiEnvelope<Map<String, Any>>>

    @POST("auth/forgot-password")
    suspend fun forgotPassword(@Body body: ForgotPasswordRequest): Response<ApiEnvelope<ForgotPasswordData>>

    @POST("auth/reset-password")
    suspend fun resetPassword(@Body body: ResetPasswordRequest): Response<ApiEnvelope<Map<String, Any>>>

    @POST("auth/refresh")
    suspend fun refreshToken(@Body body: RefreshTokenRequest): Response<ApiEnvelope<RefreshResponseData>>

    @POST("auth/logout")
    suspend fun logout(): Response<ApiEnvelope<Map<String, Any>>>

    // Users
    @GET("users/me")
    suspend fun getMe(): Response<ApiEnvelope<UserMeDto>>

    @PATCH("users/me")
    suspend fun updateMe(@Body body: UpdateProfileRequest): Response<ApiEnvelope<UserProfileDto>>

    @PATCH("users/me/notification-preferences")
    suspend fun updateNotificationPrefs(@Body body: UpdateNotificationPrefsRequest): Response<ApiEnvelope<Map<String, Boolean>>>

    @POST("users/me")
    suspend fun deleteAccountFallback(@Body body: DeleteAccountRequest): Response<ApiEnvelope<Map<String, Any>>>

    @retrofit2.http.HTTP(method = "DELETE", path = "users/me", hasBody = true)
    suspend fun deleteAccount(@Body body: DeleteAccountRequest): Response<ApiEnvelope<Map<String, Any>>>

    // Instagram Accounts
    @GET("instagram-accounts")
    suspend fun getInstagramAccounts(): Response<ApiEnvelope<InstagramListResponse>>

    @POST("instagram-accounts")
    suspend fun addInstagramAccount(@Body body: AddInstagramRequest): Response<ApiEnvelope<InstagramAccountDto>>

    @POST("instagram-accounts/{id}/verify-manual")
    suspend fun verifyInstagramManual(@Path("id") id: String): Response<ApiEnvelope<InstagramAccountDto>>

    @PATCH("instagram-accounts/{id}")
    suspend fun updateInstagramAccount(
        @Path("id") id: String,
        @Body body: UpdateInstagramRequest
    ): Response<ApiEnvelope<InstagramAccountDto>>

    @POST("instagram-accounts/{id}/set-primary")
    suspend fun setPrimaryInstagram(@Path("id") id: String): Response<ApiEnvelope<InstagramAccountDto>>

    @GET("instagram-accounts/{id}/analytics")
    suspend fun getInstagramAnalytics(@Path("id") id: String): Response<ApiEnvelope<IgAnalyticsDto>>

    @DELETE("instagram-accounts/{id}")
    suspend fun deleteInstagramAccount(@Path("id") id: String): Response<ApiEnvelope<Map<String, Any>>>

    // Shared Wallet & Rewards
    @GET("wallet")
    suspend fun getWallet(): Response<ApiEnvelope<SharedWalletResponse>>

    @GET("wallet/transactions")
    suspend fun getWalletTransactions(): Response<ApiEnvelope<TransactionsPageDto>>

    @GET("wallet/earnings")
    suspend fun getWalletEarnings(): Response<ApiEnvelope<List<RewardEventDto>>>

    // Discovery & Rewards
    @GET("discovery")
    suspend fun getDiscoveryFeed(
        @Query("category") category: String? = null,
        @Query("region") region: String? = null,
        @Query("limit") limit: Int = 10
    ): Response<ApiEnvelope<DiscoveryFeedResponse>>

    @POST("discovery/sessions/start")
    suspend fun startDiscoverySession(@Body body: StartSessionRequest): Response<ApiEnvelope<StartSessionResponse>>

    @POST("discovery/profiles/{id}/visit")
    suspend fun recordDiscoveryVisit(
        @Path("id") profileId: String,
        @Body body: VisitRequest
    ): Response<ApiEnvelope<VisitResponse>>

    @POST("discovery/profiles/{id}/skip")
    suspend fun skipDiscoveryProfile(
        @Path("id") profileId: String,
        @Body body: Map<String, String> = emptyMap()
    ): Response<ApiEnvelope<Map<String, Any>>>

    @POST("discovery/profiles/{id}/save")
    suspend fun saveDiscoveryProfile(@Path("id") profileId: String): Response<ApiEnvelope<Map<String, Any>>>

    @DELETE("discovery/profiles/{id}/save")
    suspend fun unsaveDiscoveryProfile(@Path("id") profileId: String): Response<ApiEnvelope<Map<String, Any>>>

    @GET("discovery/saved")
    suspend fun getSavedProfiles(): Response<ApiEnvelope<List<SavedProfileItemDto>>>

    @POST("discovery/profiles/{id}/report")
    suspend fun reportDiscoveryProfile(
        @Path("id") profileId: String,
        @Body body: ReportRequest
    ): Response<ApiEnvelope<Map<String, Any>>>

    @POST("rewards/claim")
    suspend fun claimDiscoveryReward(@Body body: ClaimRewardRequest): Response<ApiEnvelope<ClaimRewardResponse>>

    // Packages & Campaigns
    @GET("packages")
    suspend fun getPackages(): Response<ApiEnvelope<List<PromotionPackageDto>>>

    @GET("packages/subscription-plans")
    suspend fun getSubscriptionPlans(): Response<ApiEnvelope<List<SubscriptionPlanDto>>>

    @GET("campaigns")
    suspend fun getCampaigns(): Response<ApiEnvelope<List<CampaignDto>>>

    @GET("campaigns/{id}")
    suspend fun getCampaignDetail(@Path("id") id: String): Response<ApiEnvelope<CampaignDto>>

    @POST("campaigns/create-with-points")
    suspend fun createCampaignWithPoints(@Body body: CreatePointsCampaignRequest): Response<ApiEnvelope<CreatePointsCampaignResponse>>

    @POST("campaigns/{id}/pause")
    suspend fun pauseCampaign(@Path("id") id: String): Response<ApiEnvelope<CampaignDto>>

    @POST("campaigns/{id}/resume")
    suspend fun resumeCampaign(@Path("id") id: String): Response<ApiEnvelope<CampaignDto>>

    // Payments
    @GET("payments/points-packs")
    suspend fun getPointsPacks(): Response<ApiEnvelope<List<PointsPackDto>>>

    @POST("payments/orders")
    suspend fun createPaymentOrder(@Body body: CreatePaymentOrderRequest): Response<ApiEnvelope<CreateOrderResponse>>

    @POST("payments/orders/{id}/submit-utr")
    suspend fun submitUtr(
        @Path("id") orderId: String,
        @Body body: SubmitUtrRequest
    ): Response<ApiEnvelope<SubmitUtrResponse>>

    @GET("payments/orders")
    suspend fun getPaymentOrders(): Response<ApiEnvelope<List<PaymentOrderDto>>>

    @GET("payments/orders/{id}")
    suspend fun getPaymentOrder(@Path("id") orderId: String): Response<ApiEnvelope<PaymentOrderDto>>

    // Referrals, Notifications, Support & Legal
    @GET("referrals")
    suspend fun getReferrals(): Response<ApiEnvelope<ReferralDashboardDto>>

    @GET("notifications")
    suspend fun getNotifications(): Response<ApiEnvelope<NotificationsResponse>>

    @POST("notifications/{id}/read")
    suspend fun markNotificationRead(@Path("id") id: String): Response<ApiEnvelope<Map<String, Any>>>

    @POST("notifications/read-all")
    suspend fun markAllNotificationsRead(): Response<ApiEnvelope<Map<String, Any>>>

    @POST("notifications/device-token")
    suspend fun registerDeviceToken(@Body body: DeviceTokenRequest): Response<ApiEnvelope<Map<String, Any>>>

    @GET("support/tickets")
    suspend fun getSupportTickets(): Response<ApiEnvelope<List<SupportTicketDto>>>

    @POST("support/tickets")
    suspend fun createSupportTicket(@Body body: CreateSupportTicketRequest): Response<ApiEnvelope<SupportTicketDto>>

    @POST("support/tickets/{id}/messages")
    suspend fun replySupportTicket(
        @Path("id") id: String,
        @Body body: SupportReplyRequest
    ): Response<ApiEnvelope<SupportMessageDto>>

    @GET("legal/privacy-policy")
    suspend fun getPrivacyPolicy(): Response<ApiEnvelope<LegalDocDto>>

    @GET("legal/terms")
    suspend fun getTerms(): Response<ApiEnvelope<LegalDocDto>>
}
