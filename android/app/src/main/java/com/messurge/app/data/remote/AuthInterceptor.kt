package com.messurge.app.data.remote

import com.google.gson.Gson
import com.messurge.app.data.local.TokenStorage
import okhttp3.Authenticator
import okhttp3.Interceptor
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.Route
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class AuthInterceptor @Inject constructor(
    private val tokenStorage: TokenStorage
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val original = chain.request()
        val path = original.url.encodedPath
        val isPublicAuth = path.endsWith("/auth/login") ||
            path.endsWith("/auth/register") ||
            path.endsWith("/auth/refresh") ||
            path.endsWith("/auth/verify-email") ||
            path.endsWith("/auth/forgot-password") ||
            path.endsWith("/auth/reset-password")

        val accessToken = tokenStorage.getAccessToken()
        val request = if (!isPublicAuth && !accessToken.isNullOrBlank()) {
            original.newBuilder()
                .header("Authorization", "Bearer $accessToken")
                .build()
        } else {
            original
        }
        return chain.proceed(request)
    }
}

@Singleton
class TokenAuthenticator @Inject constructor(
    private val tokenStorage: TokenStorage,
    private val gson: Gson
) : Authenticator {
    private val lock = Any()

    override fun authenticate(route: Route?, response: Response): Request? {
        if (response.request.url.encodedPath.endsWith("/auth/refresh")) {
            tokenStorage.clearTokens()
            return null
        }

        synchronized(lock) {
            val currentRefresh = tokenStorage.getRefreshToken() ?: return null
            val requestToken = response.request.header("Authorization")?.removePrefix("Bearer ")?.trim()
            val latestAccess = tokenStorage.getAccessToken()

            // Another concurrent request already rotated the token
            if (!latestAccess.isNullOrBlank() && latestAccess != requestToken) {
                return response.request.newBuilder()
                    .header("Authorization", "Bearer $latestAccess")
                    .build()
            }

            val baseUrl = tokenStorage.getApiBaseUrl()
            val client = OkHttpClient.Builder().build()
            val bodyJson = gson.toJson(RefreshTokenRequest(currentRefresh))
            val refreshReq = Request.Builder()
                .url("${baseUrl}auth/refresh")
                .post(bodyJson.toRequestBody("application/json".toMediaType()))
                .build()

            return try {
                client.newCall(refreshReq).execute().use { res ->
                    if (!res.isSuccessful) {
                        tokenStorage.clearTokens()
                        return null
                    }
                    val raw = res.body?.string() ?: return null
                    val parsed = gson.fromJson(raw, RefreshEnvelope::class.java)
                    val newTokens = parsed?.data?.tokens ?: return null
                    tokenStorage.saveTokens(newTokens.accessToken, newTokens.refreshToken)
                    response.request.newBuilder()
                        .header("Authorization", "Bearer ${newTokens.accessToken}")
                        .build()
                }
            } catch (_: Exception) {
                null
            }
        }
    }

    private data class RefreshEnvelope(val success: Boolean, val data: RefreshResponseData?)
}
