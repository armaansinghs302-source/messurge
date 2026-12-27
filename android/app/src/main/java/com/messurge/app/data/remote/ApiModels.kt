package com.messurge.app.data.remote

import com.google.gson.annotations.SerializedName

data class ApiEnvelope<T>(
    val success: Boolean,
    val data: T?,
    val error: ApiErrorBody? = null
)

data class ApiErrorBody(
    val code: String?,
    val message: String?
)

data class HealthStatusDto(
    val status: String,
    val service: String? = null,
    val version: String? = null,
    val environment: String? = null,
    val database: String? = null,
    val timestamp: String? = null
)

// --- Auth & User Models ---

data class RegisterRequest(
    val email: String,
    val username: String,
    val password: String,
    val displayName: String? = null,
    val referralCode: String? = null,
    val deviceFingerprint: String? = null,
    val deviceName: String? = null
)

data class LoginRequest(
    val email: String,
    val password: String,
    val deviceFingerprint: String? = null,
    val deviceName: String? = null
)

data class VerifyEmailRequest(val token: String)
data class ResendVerificationRequest(val email: String)
data class ForgotPasswordRequest(val email: String)
data class ResetPasswordRequest(val token: String, val newPassword: String)
data class RefreshTokenRequest(val refreshToken: String)
data class DeleteAccountRequest(val password: String, val confirmation: String = "DELETE_MY_ACCOUNT")

data class AuthTokensDto(
    val accessToken: String,
    val refreshToken: String
)

data class AuthUserDto(
    val id: String,
    val email: String,
    val username: String,
    val displayName: String? = null,
    val avatarUrl: String? = null,
    val status: String,
    val emailVerified: Boolean,
    val referralCode: String,
    val createdAt: String? = null
)

data class AuthResponseData(
    val user: AuthUserDto,
    val tokens: AuthTokensDto,
    val devVerificationToken: String? = null
)

data class RefreshResponseData(val tokens: AuthTokensDto)

data class ForgotPasswordData(
    val message: String,
    val devResetToken: String? = null
)

data class VerifyEmailData(
    val emailVerified: Boolean,
    val status: String,
    val alreadyVerified: Boolean
)

data class UserProfileDto(
    val id: String,
    val displayName: String,
    val avatarUrl: String? = null,
    val bio: String? = null,
    val preferredCategories: List<String> = emptyList(),
    val preferredRegion: String? = null,
    val preferredLanguage: String? = "en",
    val notifyPoints: Boolean = true,
    val notifyCampaigns: Boolean = true,
    val notifyPayments: Boolean = true,
    val notifyPromotions: Boolean = true,
    val notifySecurity: Boolean = true
)

data class WalletSummaryDto(
    val id: String? = null,
    val availableBalance: Int = 0,
    val pendingBalance: Int = 0,
    val totalEarned: Int = 0,
    val totalSpent: Int = 0
)

data class ActiveSubscriptionDto(
    val id: String,
    val status: String,
    val startsAt: String?,
    val expiresAt: String?,
    val plan: SubscriptionPlanDto?
)

data class UserMeDto(
    val id: String,
    val email: String,
    val username: String,
    val status: String,
    val emailVerified: Boolean,
    val referralCode: String,
    val registrationDate: String?,
    val profile: UserProfileDto?,
    val wallet: WalletSummaryDto?,
    val activeSubscription: ActiveSubscriptionDto?
)

data class UpdateProfileRequest(
    val displayName: String? = null,
    val bio: String? = null,
    val avatarUrl: String? = null,
    val preferredCategories: List<String>? = null,
    val preferredRegion: String? = null,
    val preferredLanguage: String? = null
)

data class UpdateNotificationPrefsRequest(
    val notifyPoints: Boolean? = null,
    val notifyCampaigns: Boolean? = null,
    val notifyPayments: Boolean? = null,
    val notifyPromotions: Boolean? = null,
    val notifySecurity: Boolean? = null
)

// --- Instagram Profiles ---

data class IgDiscoveryStatsDto(
    val id: String,
    val messurgeScore: Double,
    val totalImpressions: Int,
    val totalUniqueVisits: Int,
    val totalLinkOpens: Int,
    val totalSaves: Int,
    val optedIn: Boolean,
    val isEligible: Boolean
)

data class InstagramAccountDto(
    val id: String,
    val username: String,
    val displayName: String,
    val bio: String? = null,
    val category: String,
    val region: String? = null,
    val language: String? = "en",
    val profileImageUrl: String? = null,
    val isPrimary: Boolean,
    val optedInForDiscovery: Boolean,
    val verificationStatus: String,
    val verificationMethod: String? = null,
    val verificationCode: String? = null,
    val followersCount: Int? = null,
    val followersVerified: Boolean = false,
    val followersLastSyncedAt: String? = null,
    val followersDisplay: String? = "Not verified",
    val status: String,
    val messurgeScore: Double = 50.0,
    val discoveryProfile: IgDiscoveryStatsDto? = null,
    val verificationInstructions: String? = null
)

data class InstagramListResponse(
    val maxAllowed: Int,
    val currentCount: Int,
    val accounts: List<InstagramAccountDto>
)

data class AddInstagramRequest(
    val username: String,
    val displayName: String,
    val bio: String? = null,
    val category: String,
    val region: String? = null,
    val language: String? = "en",
    val profileImageUrl: String? = null,
    val optedInForDiscovery: Boolean = true
)

data class UpdateInstagramRequest(
    val displayName: String? = null,
    val bio: String? = null,
    val category: String? = null,
    val region: String? = null,
    val optedInForDiscovery: Boolean? = null
)

data class IgAnalyticsDto(
    val accountId: String,
    val username: String,
    val messurgeScore: Double,
    val followersDisplay: String,
    val followersLastSyncedAt: String?,
    val metrics: IgAnalyticsMetricsDto,
    val campaigns: List<CampaignDto>
)

data class IgAnalyticsMetricsDto(
    val impressions: Int,
    val uniqueVisits: Int,
    val instagramLinkOpens: Int,
    val saves: Int
)

// --- Wallet & Rewards ---

data class WalletLinkedProfileDto(
    val id: String,
    val username: String,
    val displayName: String,
    val isPrimary: Boolean
)

data class WalletTransactionDto(
    val id: String,
    val amount: Int,
    val balanceBefore: Int,
    val balanceAfter: Int,
    val transactionType: String,
    val source: String,
    val status: String,
    val createdAt: String,
    val instagramAccount: WalletLinkedProfileDto? = null,
    val campaign: CampaignRefDto? = null
)

data class CampaignRefDto(
    val id: String,
    val name: String,
    val status: String? = null
)

data class SharedWalletResponse(
    val walletId: String,
    val sharedAcrossAccounts: Boolean,
    val availableBalance: Int,
    val pendingBalance: Int,
    val totalEarned: Int,
    val totalSpent: Int,
    val linkedInstagramProfiles: List<WalletLinkedProfileDto>,
    val recentTransactions: List<WalletTransactionDto>
)

data class TransactionsPageDto(
    val items: List<WalletTransactionDto>
)

data class RewardRuleRefDto(
    val key: String,
    val name: String,
    val activityType: String
)

data class RewardEventDto(
    val id: String,
    val pointsAwarded: Int,
    val status: String,
    val createdAt: String,
    val rule: RewardRuleRefDto?,
    val instagramAccount: WalletLinkedProfileDto?
)

// --- Discovery ---

data class DiscoveryCardDto(
    val id: String,
    val username: String,
    val displayName: String,
    val bio: String? = null,
    val profileImageUrl: String? = null,
    val category: String,
    val region: String? = null,
    val language: String? = null,
    val followersCount: Int? = null,
    val followersVerified: Boolean = false,
    val followersLastSyncedAt: String? = null,
    val followersDisplay: String = "Not verified",
    val messurgeScore: Double = 50.0,
    val badge: String = "RECOMMENDED",
    val campaignId: String? = null,
    val isSaved: Boolean = false
)

data class RankingSummaryDto(val minDiscoveryDurationSec: Int = 5)

data class DiscoveryFeedResponse(
    val items: List<DiscoveryCardDto>,
    val rankingConfigSummary: RankingSummaryDto? = null
)

data class StartSessionRequest(
    val discoveryProfileId: String,
    val campaignId: String? = null
)

data class StartSessionResponse(
    val sessionId: String,
    val sessionToken: String,
    val startedAt: String
)

data class VisitRequest(
    val visitType: String,
    val campaignId: String? = null
)

data class VisitResponse(
    val recorded: Boolean,
    val instagramUrl: String? = null
)

data class ReportRequest(val reason: String, val details: String? = null)

data class ClaimRewardRequest(
    val sessionToken: String,
    val instagramAccountId: String? = null,
    val idempotencyKey: String
)

data class ClaimRewardResponse(
    val walletBalance: Int,
    val deduplicated: Boolean,
    val rewardEvent: RewardEventClaimedDto?
)

data class RewardEventClaimedDto(val id: String, val pointsAwarded: Int)

data class SavedProfileItemDto(val savedAt: String, val profile: DiscoveryCardDto)

// --- Packages, Campaigns & Payments ---

data class PromotionPackageDto(
    val id: String,
    val slug: String,
    val name: String,
    val description: String,
    val priceInrPaise: Int,
    val priceInr: Double,
    val pointsCost: Int?,
    val durationDays: Int,
    val maxImpressions: Int,
    val priorityWeight: Int,
    val exposureDisclaimer: String? = null
)

data class SubscriptionPlanDto(
    val id: String,
    val slug: String,
    val name: String,
    val description: String,
    val priceInrPaise: Int,
    val priceInr: Double = 0.0,
    val durationDays: Int,
    val dailyDiscoveryLimit: Int,
    val maxLinkedIgAccounts: Int,
    val advancedAnalytics: Boolean,
    val prioritySupport: Boolean,
    val disclaimer: String? = null
)

data class CreatePointsCampaignRequest(
    val instagramAccountId: String,
    val packageId: String,
    val name: String? = null,
    val idempotencyKey: String
)

data class CreatePointsCampaignResponse(
    val campaign: CampaignDto,
    val walletBalance: Int
)

data class CampaignMetricsDto(
    val impressions: Int = 0,
    val maxImpressions: Int = 0,
    val uniqueVisits: Int = 0,
    val instagramLinkOpens: Int = 0,
    val costPerVisitPoints: Double? = null
)

data class CampaignIgAccountDto(
    val id: String,
    val username: String,
    val displayName: String,
    val followersVerified: Boolean = false,
    val followersCount: Int? = null
)

data class CampaignDto(
    val id: String,
    val name: String,
    val status: String,
    val fundingSource: String,
    val pointsSpent: Int = 0,
    val amountPaidPaise: Int = 0,
    val maxImpressions: Int = 0,
    val impressionsDelivered: Int = 0,
    val uniqueVisitsCount: Int = 0,
    val linkOpensCount: Int = 0,
    val remainingHours: Double = 0.0,
    val startsAt: String? = null,
    val expiresAt: String? = null,
    val createdAt: String? = null,
    val instagramAccount: CampaignIgAccountDto? = null,
    @SerializedName("package") val promoPackage: PromotionPackageDto? = null,
    val metrics: CampaignMetricsDto? = null
)

data class CreatePaymentOrderRequest(
    val purpose: String,
    val paymentMethod: String = "GPAY_UPI",
    val instagramAccountId: String? = null,
    val packageId: String? = null,
    val pointsPackSlug: String? = null,
    val subscriptionPlanId: String? = null,
    val idempotencyKey: String
)

data class CheckoutInstructionsDto(
    val providerName: String,
    val mode: String,
    val requiresManualVerification: Boolean,
    val upiIntentUri: String?,
    val gpayConfigured: Boolean,
    val payeeLabel: String,
    val instructions: String
)

data class PaymentOrderDto(
    val id: String,
    val orderCode: String,
    val purpose: String,
    val amountPaise: Int,
    val amountInr: Double = 0.0,
    val paymentMethod: String,
    val status: String,
    val upiTransactionRef: String? = null,
    val pointsToCredit: Int = 0,
    val createdAt: String? = null,
    val verifiedAt: String? = null,
    val campaign: CampaignDto? = null,
    val checkoutInstructions: CheckoutInstructionsDto? = null
)

data class CreateOrderResponse(
    val payment: PaymentOrderDto,
    val campaign: CampaignDto?,
    val checkoutInstructions: CheckoutInstructionsDto
)

data class SubmitUtrRequest(
    val upiTransactionRef: String,
    val customerNote: String? = null
)

data class SubmitUtrResponse(
    val payment: PaymentOrderDto,
    val verificationMessage: String
)

// --- Referrals, Notifications, Support ---

data class ReferralStatsDto(
    val totalInvited: Int,
    val verifiedCount: Int,
    val rewardedCount: Int,
    val totalPointsEarned: Int
)

data class ReferralHistoryDto(
    val id: String,
    val referredUsername: String,
    val referredEmailVerified: Boolean,
    val status: String,
    val rewardPoints: Int,
    val createdAt: String
)

data class ReferralDashboardDto(
    val referralCode: String,
    val shareLink: String,
    val rewardPerVerifiedReferral: Int,
    val stats: ReferralStatsDto,
    val history: List<ReferralHistoryDto>
)

data class NotificationItemDto(
    val id: String,
    val type: String,
    val title: String,
    val body: String,
    val isRead: Boolean,
    val createdAt: String
)

data class NotificationsResponse(
    val unreadCount: Int,
    val items: List<NotificationItemDto>
)

data class DeviceTokenRequest(val token: String, val platform: String = "ANDROID")

data class SupportMessageDto(
    val id: String,
    val senderType: String,
    val message: String,
    val createdAt: String
)

data class SupportTicketDto(
    val id: String,
    val subject: String,
    val category: String,
    val status: String,
    val priority: String,
    val createdAt: String,
    val messages: List<SupportMessageDto> = emptyList()
)

data class CreateSupportTicketRequest(
    val subject: String,
    val category: String,
    val message: String,
    val priority: String = "MEDIUM"
)

data class SupportReplyRequest(val message: String)

data class LegalDocDto(val title: String, val updatedAt: String, val summary: String)
data class PointsPackDto(val slug: String, val name: String, val priceInrPaise: Int, val priceInr: Double, val points: Int)
