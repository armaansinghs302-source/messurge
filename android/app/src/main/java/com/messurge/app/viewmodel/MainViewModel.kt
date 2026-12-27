package com.messurge.app.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.messurge.app.data.remote.*
import com.messurge.app.data.repository.ApiResult
import com.messurge.app.data.repository.MessurgeRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

import com.messurge.app.data.local.UrlValidationResult

data class MainUiState(
    val loading: Boolean = false,
    val bannerMessage: String? = null,
    val bannerIsError: Boolean = false,
    val userMe: UserMeDto? = null,
    val wallet: SharedWalletResponse? = null,
    val transactions: List<WalletTransactionDto> = emptyList(),
    val earnings: List<RewardEventDto> = emptyList(),
    val instagramAccounts: List<InstagramAccountDto> = emptyList(),
    val maxLinkedIgAllowed: Int = 3,
    val selectedIgIdForPromotion: String? = null,
    val selectedIgAnalytics: IgAnalyticsDto? = null,
    val discoveryCards: List<DiscoveryCardDto> = emptyList(),
    val savedProfiles: List<SavedProfileItemDto> = emptyList(),
    val activeDiscoverySessionToken: String? = null,
    val activeDiscoveryProfileId: String? = null,
    val discoveryTimerSeconds: Int = 0,
    val minDiscoveryDurationSec: Int = 5,
    val selectedCategoryFilter: String = "",
    val selectedRegionFilter: String = "",
    val packages: List<PromotionPackageDto> = emptyList(),
    val subscriptionPlans: List<SubscriptionPlanDto> = emptyList(),
    val pointsPacks: List<PointsPackDto> = emptyList(),
    val campaigns: List<CampaignDto> = emptyList(),
    val selectedCampaign: CampaignDto? = null,
    val paymentOrders: List<PaymentOrderDto> = emptyList(),
    val activeCheckoutOrder: CreateOrderResponse? = null,
    val lastVerificationMsg: String? = null,
    val referrals: ReferralDashboardDto? = null,
    val notifications: List<NotificationItemDto> = emptyList(),
    val unreadNotificationsCount: Int = 0,
    val supportTickets: List<SupportTicketDto> = emptyList(),
    val privacyPolicy: LegalDocDto? = null,
    val termsDoc: LegalDocDto? = null,
    val apiBaseUrl: String = "",
    val connectionStatus: ConnectionStatus = ConnectionStatus.Unknown
)

@HiltViewModel
class MainViewModel @Inject constructor(
    private val repo: MessurgeRepository
) : ViewModel() {

    private val _state = MutableStateFlow(MainUiState(apiBaseUrl = repo.getApiBaseUrl()))
    val state: StateFlow<MainUiState> = _state.asStateFlow()

    private var timerJob: Job? = null

    fun clearBanner() {
        _state.update { it.copy(bannerMessage = null) }
    }

    private fun notify(msg: String, isError: Boolean = false) {
        _state.update { it.copy(bannerMessage = msg, bannerIsError = isError) }
    }

    fun loadDashboard() {
        viewModelScope.launch {
            _state.update { it.copy(loading = true) }
            val meRes = repo.fetchMe()
            val walletRes = repo.fetchWallet()
            val igRes = repo.fetchInstagramAccounts()
            val campRes = repo.fetchCampaigns()
            val pkgRes = repo.fetchPackages()
            val notifRes = repo.fetchNotifications()

            _state.update { prev ->
                val accounts = (igRes as? ApiResult.Success)?.data?.accounts ?: prev.instagramAccounts
                val defaultSelectedIg = prev.selectedIgIdForPromotion
                    ?: accounts.firstOrNull { it.isPrimary }?.id
                    ?: accounts.firstOrNull()?.id

                prev.copy(
                    loading = false,
                    userMe = (meRes as? ApiResult.Success)?.data ?: prev.userMe,
                    wallet = (walletRes as? ApiResult.Success)?.data ?: prev.wallet,
                    instagramAccounts = accounts,
                    maxLinkedIgAllowed = (igRes as? ApiResult.Success)?.data?.maxAllowed ?: prev.maxLinkedIgAllowed,
                    selectedIgIdForPromotion = defaultSelectedIg,
                    campaigns = (campRes as? ApiResult.Success)?.data ?: prev.campaigns,
                    packages = (pkgRes as? ApiResult.Success)?.data ?: prev.packages,
                    notifications = (notifRes as? ApiResult.Success)?.data?.items ?: prev.notifications,
                    unreadNotificationsCount = (notifRes as? ApiResult.Success)?.data?.unreadCount
                        ?: prev.unreadNotificationsCount
                )
            }
        }
    }

    fun selectIgForPromotion(id: String) {
        _state.update { it.copy(selectedIgIdForPromotion = id) }
    }

    // --- Instagram Accounts ---

    fun addInstagramAccount(
        username: String,
        displayName: String,
        bio: String,
        category: String,
        region: String,
        optedIn: Boolean,
        onAdded: () -> Unit
    ) {
        viewModelScope.launch {
            _state.update { it.copy(loading = true) }
            when (
                val res = repo.addInstagramAccount(
                    AddInstagramRequest(
                        username = username,
                        displayName = displayName,
                        bio = bio.ifBlank { null },
                        category = category,
                        region = region.ifBlank { null },
                        optedInForDiscovery = optedIn
                    )
                )
            ) {
                is ApiResult.Success -> {
                    _state.update { it.copy(loading = false) }
                    notify("Added @${res.data.username}. Confirm bio code ${res.data.verificationCode ?: ""} to verify.")
                    loadDashboard()
                    onAdded()
                }
                is ApiResult.Error -> {
                    _state.update { it.copy(loading = false) }
                    notify(res.message, true)
                }
            }
        }
    }

    fun verifyInstagramManual(id: String) {
        viewModelScope.launch {
            when (val res = repo.verifyInstagramManual(id)) {
                is ApiResult.Success -> {
                    notify("Verified ownership for @${res.data.username}.")
                    loadDashboard()
                }
                is ApiResult.Error -> notify(res.message, true)
            }
        }
    }

    fun setPrimaryInstagram(id: String) {
        viewModelScope.launch {
            when (val res = repo.setPrimaryInstagram(id)) {
                is ApiResult.Success -> {
                    notify("Set @${res.data.username} as primary profile.")
                    loadDashboard()
                }
                is ApiResult.Error -> notify(res.message, true)
            }
        }
    }

    fun deleteInstagramAccount(id: String) {
        viewModelScope.launch {
            when (val res = repo.deleteInstagramAccount(id)) {
                is ApiResult.Success -> {
                    notify("Unlinked Instagram profile.")
                    loadDashboard()
                }
                is ApiResult.Error -> notify(res.message, true)
            }
        }
    }

    fun loadIgAnalytics(id: String) {
        viewModelScope.launch {
            when (val res = repo.getInstagramAnalytics(id)) {
                is ApiResult.Success -> _state.update { it.copy(selectedIgAnalytics = res.data) }
                is ApiResult.Error -> notify(res.message, true)
            }
        }
    }

    // --- Discovery & Points Earning ---

    fun loadDiscoveryFeed(category: String = _state.value.selectedCategoryFilter, region: String = _state.value.selectedRegionFilter) {
        viewModelScope.launch {
            _state.update {
                it.copy(
                    loading = true,
                    selectedCategoryFilter = category,
                    selectedRegionFilter = region
                )
            }
            when (val res = repo.fetchDiscoveryFeed(category, region)) {
                is ApiResult.Success -> {
                    val cards = res.data.items
                    val minSec = res.data.rankingConfigSummary?.minDiscoveryDurationSec ?: 5
                    _state.update {
                        it.copy(
                            loading = false,
                            discoveryCards = cards,
                            minDiscoveryDurationSec = minSec
                        )
                    }
                    cards.firstOrNull()?.let { startTimedSession(it) }
                }
                is ApiResult.Error -> {
                    _state.update { it.copy(loading = false) }
                    notify(res.message, true)
                }
            }
        }
    }

    fun startTimedSession(card: DiscoveryCardDto) {
        timerJob?.cancel()
        viewModelScope.launch {
            _state.update {
                it.copy(
                    activeDiscoveryProfileId = card.id,
                    activeDiscoverySessionToken = null,
                    discoveryTimerSeconds = 0
                )
            }
            when (val res = repo.startDiscoverySession(card.id, card.campaignId)) {
                is ApiResult.Success -> {
                    _state.update { it.copy(activeDiscoverySessionToken = res.data.sessionToken) }
                    timerJob = viewModelScope.launch {
                        while (true) {
                            delay(1000)
                            _state.update { it.copy(discoveryTimerSeconds = it.discoveryTimerSeconds + 1) }
                        }
                    }
                }
                is ApiResult.Error -> Unit
            }
        }
    }

    fun claimCurrentDiscoveryReward() {
        val token = _state.value.activeDiscoverySessionToken ?: return
        val igId = _state.value.selectedIgIdForPromotion
        viewModelScope.launch {
            when (val res = repo.claimDiscoveryReward(token, igId)) {
                is ApiResult.Success -> {
                    val pts = res.data.rewardEvent?.pointsAwarded ?: 0
                    notify("+$pts points added to your shared wallet! New balance: ${res.data.walletBalance} pts")
                    _state.update { it.copy(activeDiscoverySessionToken = null) }
                    loadDashboard()
                }
                is ApiResult.Error -> notify(res.message, true)
            }
        }
    }

    fun visitInstagramProfile(card: DiscoveryCardDto, onOpenUrl: (String) -> Unit) {
        viewModelScope.launch {
            when (val res = repo.recordVisit(card.id, "IG_LINK_OPEN", card.campaignId)) {
                is ApiResult.Success -> {
                    onOpenUrl(res.data.instagramUrl ?: "https://www.instagram.com/${card.username}/")
                }
                is ApiResult.Error -> {
                    onOpenUrl("https://www.instagram.com/${card.username}/")
                }
            }
        }
    }

    fun skipCard(card: DiscoveryCardDto) {
        viewModelScope.launch {
            repo.skipProfile(card.id)
            val remaining = _state.value.discoveryCards.filterNot { it.id == card.id }
            _state.update { it.copy(discoveryCards = remaining) }
            remaining.firstOrNull()?.let { startTimedSession(it) }
        }
    }

    fun toggleSaveCard(card: DiscoveryCardDto) {
        viewModelScope.launch {
            val res = if (card.isSaved) repo.unsaveProfile(card.id) else repo.saveProfile(card.id)
            if (res is ApiResult.Success) {
                _state.update { prev ->
                    prev.copy(
                        discoveryCards = prev.discoveryCards.map {
                            if (it.id == card.id) it.copy(isSaved = !card.isSaved) else it
                        }
                    )
                }
            }
        }
    }

    fun loadSavedProfiles() {
        viewModelScope.launch {
            when (val res = repo.fetchSavedProfiles()) {
                is ApiResult.Success -> _state.update { it.copy(savedProfiles = res.data) }
                is ApiResult.Error -> notify(res.message, true)
            }
        }
    }

    fun reportProfile(profileId: String, reason: String, details: String?) {
        viewModelScope.launch {
            when (val res = repo.reportProfile(profileId, reason, details)) {
                is ApiResult.Success -> {
                    notify("Profile reported for safety review.")
                    _state.update { prev ->
                        prev.copy(discoveryCards = prev.discoveryCards.filterNot { it.id == profileId })
                    }
                }
                is ApiResult.Error -> notify(res.message, true)
            }
        }
    }

    // --- Wallet, Campaigns, Payments ---

    fun loadWalletDetails() {
        viewModelScope.launch {
            val w = repo.fetchWallet()
            val tx = repo.fetchTransactions()
            val earn = repo.fetchEarnings()
            _state.update { prev ->
                prev.copy(
                    wallet = (w as? ApiResult.Success)?.data ?: prev.wallet,
                    transactions = (tx as? ApiResult.Success)?.data?.items ?: prev.transactions,
                    earnings = (earn as? ApiResult.Success)?.data ?: prev.earnings
                )
            }
        }
    }

    fun promoteWithPoints(packageId: String, onCreated: () -> Unit) {
        val igId = _state.value.selectedIgIdForPromotion
        if (igId.isNullOrBlank()) {
            notify("Select a linked Instagram profile first.", true)
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(loading = true) }
            when (val res = repo.createCampaignWithPoints(igId, packageId)) {
                is ApiResult.Success -> {
                    _state.update { it.copy(loading = false, selectedCampaign = res.data.campaign) }
                    notify("Campaign activated! Shared wallet balance: ${res.data.walletBalance} pts")
                    loadDashboard()
                    onCreated()
                }
                is ApiResult.Error -> {
                    _state.update { it.copy(loading = false) }
                    notify(res.message, true)
                }
            }
        }
    }

    fun createGPayCampaignOrder(packageId: String, onOrderCreated: () -> Unit) {
        val igId = _state.value.selectedIgIdForPromotion
        if (igId.isNullOrBlank()) {
            notify("Select a linked Instagram profile first.", true)
            return
        }
        viewModelScope.launch {
            _state.update { it.copy(loading = true) }
            when (
                val res = repo.createGPayOrder(
                    purpose = "CAMPAIGN_PACKAGE",
                    igAccountId = igId,
                    packageId = packageId
                )
            ) {
                is ApiResult.Success -> {
                    _state.update { it.copy(loading = false, activeCheckoutOrder = res.data) }
                    onOrderCreated()
                }
                is ApiResult.Error -> {
                    _state.update { it.copy(loading = false) }
                    notify(res.message, true)
                }
            }
        }
    }

    fun createGPayPointsOrder(pointsPackSlug: String, onOrderCreated: () -> Unit) {
        viewModelScope.launch {
            _state.update { it.copy(loading = true) }
            when (val res = repo.createGPayOrder(purpose = "POINTS_PACK", pointsPackSlug = pointsPackSlug)) {
                is ApiResult.Success -> {
                    _state.update { it.copy(loading = false, activeCheckoutOrder = res.data) }
                    onOrderCreated()
                }
                is ApiResult.Error -> {
                    _state.update { it.copy(loading = false) }
                    notify(res.message, true)
                }
            }
        }
    }

    fun createGPaySubscriptionOrder(planId: String, onOrderCreated: () -> Unit) {
        viewModelScope.launch {
            _state.update { it.copy(loading = true) }
            when (val res = repo.createGPayOrder(purpose = "PREMIUM_SUBSCRIPTION", subscriptionPlanId = planId)) {
                is ApiResult.Success -> {
                    _state.update { it.copy(loading = false, activeCheckoutOrder = res.data) }
                    onOrderCreated()
                }
                is ApiResult.Error -> {
                    _state.update { it.copy(loading = false) }
                    notify(res.message, true)
                }
            }
        }
    }

    fun submitUtrReference(orderId: String, utr: String, note: String?, onSubmitted: () -> Unit) {
        viewModelScope.launch {
            _state.update { it.copy(loading = true) }
            when (val res = repo.submitUtr(orderId, utr, note)) {
                is ApiResult.Success -> {
                    _state.update {
                        it.copy(
                            loading = false,
                            lastVerificationMsg = res.data.verificationMessage
                        )
                    }
                    loadPaymentOrders()
                    onSubmitted()
                }
                is ApiResult.Error -> {
                    _state.update { it.copy(loading = false) }
                    notify(res.message, true)
                }
            }
        }
    }

    fun loadPaymentOrders() {
        viewModelScope.launch {
            val orders = repo.fetchPaymentOrders()
            val packs = repo.fetchPointsPacks()
            _state.update { prev ->
                prev.copy(
                    paymentOrders = (orders as? ApiResult.Success)?.data ?: prev.paymentOrders,
                    pointsPacks = (packs as? ApiResult.Success)?.data ?: prev.pointsPacks
                )
            }
        }
    }

    fun loadCampaignDetail(id: String) {
        viewModelScope.launch {
            when (val res = repo.fetchCampaignDetail(id)) {
                is ApiResult.Success -> _state.update { it.copy(selectedCampaign = res.data) }
                is ApiResult.Error -> notify(res.message, true)
            }
        }
    }

    fun toggleCampaignPause(c: CampaignDto) {
        viewModelScope.launch {
            val res = if (c.status == "ACTIVE") repo.pauseCampaign(c.id) else repo.resumeCampaign(c.id)
            if (res is ApiResult.Success) {
                _state.update { it.copy(selectedCampaign = res.data) }
                loadDashboard()
            } else if (res is ApiResult.Error) {
                notify(res.message, true)
            }
        }
    }

    // --- Referrals, Plans, Notifications, Support, Legal, Account Deletion ---

    fun loadReferrals() {
        viewModelScope.launch {
            when (val res = repo.fetchReferrals()) {
                is ApiResult.Success -> _state.update { it.copy(referrals = res.data) }
                is ApiResult.Error -> notify(res.message, true)
            }
        }
    }

    fun loadSubscriptionPlans() {
        viewModelScope.launch {
            when (val res = repo.fetchSubscriptionPlans()) {
                is ApiResult.Success -> _state.update { it.copy(subscriptionPlans = res.data) }
                is ApiResult.Error -> notify(res.message, true)
            }
        }
    }

    fun loadNotifications() {
        viewModelScope.launch {
            when (val res = repo.fetchNotifications()) {
                is ApiResult.Success -> _state.update {
                    it.copy(notifications = res.data.items, unreadNotificationsCount = res.data.unreadCount)
                }
                is ApiResult.Error -> notify(res.message, true)
            }
        }
    }

    fun markAllNotificationsRead() {
        viewModelScope.launch {
            repo.markAllNotificationsRead()
            loadNotifications()
        }
    }

    fun updateNotificationPrefs(
        notifyPoints: Boolean,
        notifyCampaigns: Boolean,
        notifyPayments: Boolean,
        notifyPromotions: Boolean
    ) {
        viewModelScope.launch {
            when (
                val res = repo.updateNotificationPrefs(
                    UpdateNotificationPrefsRequest(
                        notifyPoints = notifyPoints,
                        notifyCampaigns = notifyCampaigns,
                        notifyPayments = notifyPayments,
                        notifyPromotions = notifyPromotions
                    )
                )
            ) {
                is ApiResult.Success -> {
                    notify("Notification preferences saved.")
                    loadDashboard()
                }
                is ApiResult.Error -> notify(res.message, true)
            }
        }
    }

    fun loadSupportTickets() {
        viewModelScope.launch {
            when (val res = repo.fetchSupportTickets()) {
                is ApiResult.Success -> _state.update { it.copy(supportTickets = res.data) }
                is ApiResult.Error -> notify(res.message, true)
            }
        }
    }

    fun createSupportTicket(subject: String, category: String, message: String) {
        viewModelScope.launch {
            when (val res = repo.createSupportTicket(subject, category, message)) {
                is ApiResult.Success -> {
                    notify("Support ticket submitted.")
                    loadSupportTickets()
                }
                is ApiResult.Error -> notify(res.message, true)
            }
        }
    }

    fun loadLegalDocs() {
        viewModelScope.launch {
            val privacy = repo.fetchPrivacyPolicy()
            val terms = repo.fetchTerms()
            _state.update { prev ->
                prev.copy(
                    privacyPolicy = (privacy as? ApiResult.Success)?.data ?: prev.privacyPolicy,
                    termsDoc = (terms as? ApiResult.Success)?.data ?: prev.termsDoc
                )
            }
        }
    }

    fun updateProfile(displayName: String, bio: String, preferredRegion: String) {
        viewModelScope.launch {
            when (
                val res = repo.updateProfile(
                    UpdateProfileRequest(
                        displayName = displayName,
                        bio = bio.ifBlank { null },
                        preferredRegion = preferredRegion.ifBlank { null }
                    )
                )
            ) {
                is ApiResult.Success -> {
                    notify("Profile updated.")
                    loadDashboard()
                }
                is ApiResult.Error -> notify(res.message, true)
            }
        }
    }

    fun saveApiBaseUrl(url: String) {
        when (val res = repo.setApiBaseUrl(url)) {
            is UrlValidationResult.Valid -> {
                _state.update { it.copy(apiBaseUrl = res.normalizedUrl) }
                notify("API endpoint updated to ${res.normalizedUrl}")
                checkServerConnection()
            }
            is UrlValidationResult.Invalid -> {
                notify(res.reason, true)
            }
        }
    }

    fun checkServerConnection() {
        viewModelScope.launch {
            _state.update { it.copy(connectionStatus = ConnectionStatus.Checking) }
            when (val res = repo.checkConnection()) {
                is ApiResult.Success -> {
                    val db = res.data.database?.let { " • DB: $it" } ?: ""
                    _state.update {
                        it.copy(connectionStatus = ConnectionStatus.Connected("Connected (${res.data.status})$db"))
                    }
                }
                is ApiResult.Error -> {
                    _state.update {
                        it.copy(connectionStatus = ConnectionStatus.Disconnected(res.message))
                    }
                }
            }
        }
    }

    fun logout(onLoggedOut: () -> Unit) {
        viewModelScope.launch {
            repo.logout()
            onLoggedOut()
        }
    }

    fun deleteAccount(password: String, onDeleted: () -> Unit) {
        viewModelScope.launch {
            when (val res = repo.deleteAccount(password)) {
                is ApiResult.Success -> onDeleted()
                is ApiResult.Error -> notify(res.message, true)
            }
        }
    }
}
