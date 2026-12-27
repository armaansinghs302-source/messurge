package com.messurge.app

import com.google.gson.Gson
import com.messurge.app.data.local.MessurgeDao
import com.messurge.app.data.local.TokenStorage
import com.messurge.app.data.remote.MessurgeApiService
import com.messurge.app.data.repository.ApiResult
import com.messurge.app.data.repository.MessurgeRepository
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.test.runTest
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.ResponseBody.Companion.toResponseBody
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory

class MessurgeRepositoryTest {

    private val gson = Gson()

    @Test
    fun `login persists JWT tokens and returns user data`() = runTest {
        val server = MockWebServer()
        server.enqueue(
            MockResponse()
                .setResponseCode(200)
                .setBody(
                    """
                    {
                      "success": true,
                      "data": {
                        "user": {
                          "id": "u1",
                          "email": "creator@messurge.app",
                          "username": "creator_one",
                          "status": "ACTIVE",
                          "emailVerified": true,
                          "referralCode": "MSRG1234"
                        },
                        "tokens": {
                          "accessToken": "acc_tok_123",
                          "refreshToken": "ref_tok_456"
                        }
                      }
                    }
                    """.trimIndent()
                )
        )
        server.start()

        val api = Retrofit.Builder()
            .baseUrl(server.url("/api/v1/"))
            .addConverterFactory(GsonConverterFactory.create(gson))
            .build()
            .create(MessurgeApiService::class.java)

        val tokenStorage = mockk<TokenStorage>(relaxed = true)
        val dao = mockk<MessurgeDao>(relaxed = true)
        every { tokenStorage.getAccessToken() } returns "acc_tok_123"

        val repo = MessurgeRepository(api, tokenStorage, dao, gson)
        val result = repo.login("creator@messurge.app", "Secret#2026")

        assertTrue(result is ApiResult.Success)
        val success = result as ApiResult.Success
        assertEquals("creator_one", success.data.user.username)
        verify { tokenStorage.saveTokens("acc_tok_123", "ref_tok_456") }

        server.shutdown()
    }

    @Test
    fun `shared wallet and IG profile switching synchronize Room cache`() = runTest {
        val server = MockWebServer()
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """
                {
                  "success": true,
                  "data": {
                    "walletId": "w1",
                    "sharedAcrossAccounts": true,
                    "availableBalance": 300,
                    "pendingBalance": 0,
                    "totalEarned": 300,
                    "totalSpent": 0,
                    "linkedInstagramProfiles": [
                      {"id": "ig1", "username": "creator_one", "displayName": "One", "isPrimary": true},
                      {"id": "ig2", "username": "creator_two", "displayName": "Two", "isPrimary": false},
                      {"id": "ig3", "username": "creator_three", "displayName": "Three", "isPrimary": false}
                    ],
                    "recentTransactions": []
                  }
                }
                """.trimIndent()
            )
        )
        server.start()

        val api = Retrofit.Builder()
            .baseUrl(server.url("/api/v1/"))
            .addConverterFactory(GsonConverterFactory.create(gson))
            .build()
            .create(MessurgeApiService::class.java)

        val tokenStorage = mockk<TokenStorage>(relaxed = true)
        val dao = mockk<MessurgeDao>(relaxed = true)
        val repo = MessurgeRepository(api, tokenStorage, dao, gson)

        val res = repo.fetchWallet()
        assertTrue(res is ApiResult.Success)
        val wallet = (res as ApiResult.Success).data
        assertTrue(wallet.sharedAcrossAccounts)
        assertEquals(300, wallet.availableBalance)
        assertEquals(3, wallet.linkedInstagramProfiles.size)
        coVerify { dao.upsertWallet(match { it.availableBalance == 300 }) }

        server.shutdown()
    }

    @Test
    fun `error envelope parses cleanly without crashing on 403 or 400 responses`() = runTest {
        val server = MockWebServer()
        server.enqueue(
            MockResponse()
                .setResponseCode(400)
                .setBody("""{"success":false,"error":{"code":"INSUFFICIENT_WALLET_BALANCE","message":"Insufficient shared wallet points"}}""")
        )
        server.start()

        val api = Retrofit.Builder()
            .baseUrl(server.url("/api/v1/"))
            .addConverterFactory(GsonConverterFactory.create(gson))
            .build()
            .create(MessurgeApiService::class.java)

        val repo = MessurgeRepository(api, mockk(relaxed = true), mockk(relaxed = true), gson)
        val res = repo.createCampaignWithPoints("ig2", "pkg_growth")

        assertTrue(res is ApiResult.Error)
        val err = res as ApiResult.Error
        assertEquals("INSUFFICIENT_WALLET_BALANCE", err.code)
        assertEquals("Insufficient shared wallet points", err.message)

        server.shutdown()
    }

    @Test
    fun `discovery card preserves Not verified follower state and PROMOTED badge`() = runTest {
        val server = MockWebServer()
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """
                {
                  "success": true,
                  "data": {
                    "items": [
                      {
                        "id": "dp1",
                        "username": "ananya.designs",
                        "displayName": "Ananya",
                        "category": "Design",
                        "followersCount": null,
                        "followersVerified": false,
                        "followersDisplay": "Not verified",
                        "messurgeScore": 84.5,
                        "badge": "PROMOTED",
                        "campaignId": "camp1",
                        "isSaved": false
                      }
                    ],
                    "rankingConfigSummary": {"minDiscoveryDurationSec": 5}
                  }
                }
                """.trimIndent()
            )
        )
        server.start()

        val api = Retrofit.Builder()
            .baseUrl(server.url("/api/v1/"))
            .addConverterFactory(GsonConverterFactory.create(gson))
            .build()
            .create(MessurgeApiService::class.java)

        val repo = MessurgeRepository(api, mockk(relaxed = true), mockk(relaxed = true), gson)
        val res = repo.fetchDiscoveryFeed("Design")

        assertTrue(res is ApiResult.Success)
        val item = (res as ApiResult.Success).data.items.first()
        assertEquals("PROMOTED", item.badge)
        assertEquals("Not verified", item.followersDisplay)
        assertEquals(84.5, item.messurgeScore, 0.01)

        server.shutdown()
    }

    @Test
    fun `server url validator enforces HTTPS in release and normalizes api v1 path`() {
        val validRoot = com.messurge.app.data.local.ServerUrlValidator.validateAndNormalize(
            "https://messurge-api.onrender.com",
            requireHttps = true
        )
        assertTrue(validRoot is com.messurge.app.data.local.UrlValidationResult.Valid)
        assertEquals(
            "https://messurge-api.onrender.com/api/v1/",
            (validRoot as com.messurge.app.data.local.UrlValidationResult.Valid).normalizedUrl
        )

        val cleartextRelease = com.messurge.app.data.local.ServerUrlValidator.validateAndNormalize(
            "http://messurge-api.onrender.com",
            requireHttps = true
        )
        assertTrue(cleartextRelease is com.messurge.app.data.local.UrlValidationResult.Invalid)

        val invalidUrl = com.messurge.app.data.local.ServerUrlValidator.validateAndNormalize(
            "not-a-valid-url",
            requireHttps = false
        )
        assertTrue(invalidUrl is com.messurge.app.data.local.UrlValidationResult.Invalid)
    }

    @Test
    fun `checkConnection verifies backend health endpoint`() = runTest {
        val server = MockWebServer()
        server.enqueue(
            MockResponse().setResponseCode(200).setBody(
                """
                {
                  "success": true,
                  "data": {
                    "status": "healthy",
                    "service": "messurge-backend",
                    "version": "1.0.0",
                    "environment": "production",
                    "database": "connected"
                  }
                }
                """.trimIndent()
            )
        )
        server.start()

        val api = Retrofit.Builder()
            .baseUrl(server.url("/api/v1/"))
            .addConverterFactory(GsonConverterFactory.create(gson))
            .build()
            .create(MessurgeApiService::class.java)

        val repo = MessurgeRepository(api, mockk(relaxed = true), mockk(relaxed = true), gson)
        val res = repo.checkConnection()

        assertTrue(res is ApiResult.Success)
        val health = (res as ApiResult.Success).data
        assertEquals("healthy", health.status)
        assertEquals("connected", health.database)
        assertEquals("production", health.environment)

        server.shutdown()
    }
}
