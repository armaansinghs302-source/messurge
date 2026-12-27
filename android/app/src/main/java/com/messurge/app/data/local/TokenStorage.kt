package com.messurge.app.data.local

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.messurge.app.BuildConfig
import dagger.hilt.android.qualifiers.ApplicationContext
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import javax.inject.Inject
import javax.inject.Singleton

sealed class UrlValidationResult {
    data class Valid(val normalizedUrl: String) : UrlValidationResult()
    data class Invalid(val reason: String) : UrlValidationResult()
}

object ServerUrlValidator {
    fun validateAndNormalize(rawInput: String, requireHttps: Boolean): UrlValidationResult {
        val trimmed = rawInput.trim()
        if (trimmed.isEmpty()) {
            return UrlValidationResult.Invalid("Server URL cannot be empty.")
        }
        if (trimmed.any { it.isWhitespace() }) {
            return UrlValidationResult.Invalid("Server URL must not contain spaces.")
        }

        val parsed = trimmed.toHttpUrlOrNull()
            ?: return UrlValidationResult.Invalid("Enter a valid URL starting with https:// (or http:// in debug).")

        if (parsed.username.isNotEmpty() || parsed.password.isNotEmpty()) {
            return UrlValidationResult.Invalid("Server URL must not embed credentials.")
        }

        if (requireHttps && !parsed.isHttps) {
            return UrlValidationResult.Invalid("Release builds require an HTTPS backend URL (https://...).")
        }

        val currentPath = parsed.encodedPath.trimEnd('/')
        val normalizedPath = when {
            currentPath.isEmpty() -> "/api/v1/"
            currentPath.endsWith("/api/v1") -> "$currentPath/"
            else -> "$currentPath/api/v1/"
        }

        val finalUrl = parsed.newBuilder()
            .encodedPath(normalizedPath)
            .query(null)
            .fragment(null)
            .build()
            .toString()

        return UrlValidationResult.Valid(finalUrl)
    }
}

@Singleton
class TokenStorage @Inject constructor(
    @ApplicationContext context: Context
) {
    private val prefs: SharedPreferences = try {
        val masterKey = MasterKey.Builder(context)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            context,
            "messurge_secure_prefs",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
        )
    } catch (_: Exception) {
        context.getSharedPreferences("messurge_fallback_prefs", Context.MODE_PRIVATE)
    }

    fun saveTokens(accessToken: String, refreshToken: String) {
        prefs.edit()
            .putString(KEY_ACCESS_TOKEN, accessToken)
            .putString(KEY_REFRESH_TOKEN, refreshToken)
            .apply()
    }

    fun getAccessToken(): String? = prefs.getString(KEY_ACCESS_TOKEN, null)

    fun getRefreshToken(): String? = prefs.getString(KEY_REFRESH_TOKEN, null)

    fun clearTokens() {
        prefs.edit()
            .remove(KEY_ACCESS_TOKEN)
            .remove(KEY_REFRESH_TOKEN)
            .apply()
    }

    fun setOnboardingCompleted(done: Boolean) {
        prefs.edit().putBoolean(KEY_ONBOARDING_DONE, done).apply()
    }

    fun isOnboardingCompleted(): Boolean = prefs.getBoolean(KEY_ONBOARDING_DONE, false)

    fun getApiBaseUrl(): String {
        val saved = prefs.getString(KEY_API_BASE_URL, null)
        if (!saved.isNullOrBlank()) {
            val check = ServerUrlValidator.validateAndNormalize(saved, requireHttps = !BuildConfig.DEBUG)
            if (check is UrlValidationResult.Valid) return check.normalizedUrl
        }
        return BuildConfig.API_BASE_URL
    }

    fun setApiBaseUrl(url: String): UrlValidationResult {
        val result = ServerUrlValidator.validateAndNormalize(url, requireHttps = !BuildConfig.DEBUG)
        if (result is UrlValidationResult.Valid) {
            prefs.edit().putString(KEY_API_BASE_URL, result.normalizedUrl).apply()
        }
        return result
    }

    fun resetApiBaseUrl(): String {
        prefs.edit().remove(KEY_API_BASE_URL).apply()
        return BuildConfig.API_BASE_URL
    }

    companion object {
        private const val KEY_ACCESS_TOKEN = "access_token"
        private const val KEY_REFRESH_TOKEN = "refresh_token"
        private const val KEY_ONBOARDING_DONE = "onboarding_done"
        private const val KEY_API_BASE_URL = "api_base_url"
    }
}
