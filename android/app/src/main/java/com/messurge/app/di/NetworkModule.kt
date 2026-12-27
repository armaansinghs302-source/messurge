package com.messurge.app.di

import android.content.Context
import androidx.room.Room
import com.google.gson.Gson
import com.google.gson.GsonBuilder
import com.messurge.app.data.local.MessurgeDao
import com.messurge.app.data.local.MessurgeDatabase
import com.messurge.app.data.local.TokenStorage
import com.messurge.app.data.remote.AuthInterceptor
import com.messurge.app.data.remote.MessurgeApiService
import com.messurge.app.data.remote.TokenAuthenticator
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.android.qualifiers.ApplicationContext
import dagger.hilt.components.SingletonComponent
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import retrofit2.converter.gson.GsonConverterFactory
import java.util.concurrent.TimeUnit
import javax.inject.Singleton

@Module
@InstallIn(SingletonComponent::class)
object NetworkModule {

    @Provides
    @Singleton
    fun provideGson(): Gson = GsonBuilder().create()

    @Provides
    @Singleton
    fun provideOkHttpClient(
        tokenStorage: TokenStorage,
        authInterceptor: AuthInterceptor,
        tokenAuthenticator: TokenAuthenticator
    ): OkHttpClient {
        val logging = HttpLoggingInterceptor().apply {
            level = HttpLoggingInterceptor.Level.BASIC
            redactHeader("Authorization")
        }
        return OkHttpClient.Builder()
            .addInterceptor { chain ->
                // Allow runtime server URL switching cleanly (scheme, host, port, and path prefix)
                val original = chain.request()
                val configuredBase = tokenStorage.getApiBaseUrl().toHttpUrlOrNull()
                val compiledBase = com.messurge.app.BuildConfig.API_BASE_URL.toHttpUrlOrNull()
                if (configuredBase != null && (original.url.scheme != configuredBase.scheme ||
                        original.url.host != configuredBase.host ||
                        original.url.port != configuredBase.port ||
                        (compiledBase != null && !original.url.encodedPath.startsWith(configuredBase.encodedPath)))
                ) {
                    val compiledPrefix = compiledBase?.encodedPath ?: "/api/v1/"
                    val relativeEndpoint = original.url.encodedPath.removePrefix(compiledPrefix).trimStart('/')
                    val newPath = configuredBase.encodedPath.trimEnd('/') + "/" + relativeEndpoint
                    val newUrl = original.url.newBuilder()
                        .scheme(configuredBase.scheme)
                        .host(configuredBase.host)
                        .port(configuredBase.port)
                        .encodedPath(newPath)
                        .build()
                    chain.proceed(original.newBuilder().url(newUrl).build())
                } else {
                    chain.proceed(original)
                }
            }
            .addInterceptor(authInterceptor)
            .addInterceptor(logging)
            .authenticator(tokenAuthenticator)
            .connectTimeout(20, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .build()
    }

    @Provides
    @Singleton
    fun provideRetrofit(
        okHttpClient: OkHttpClient,
        gson: Gson,
        tokenStorage: TokenStorage
    ): Retrofit {
        return Retrofit.Builder()
            .baseUrl(tokenStorage.getApiBaseUrl())
            .client(okHttpClient)
            .addConverterFactory(GsonConverterFactory.create(gson))
            .build()
    }

    @Provides
    @Singleton
    fun provideApiService(retrofit: Retrofit): MessurgeApiService =
        retrofit.create(MessurgeApiService::class.java)

    @Provides
    @Singleton
    fun provideDatabase(@ApplicationContext context: Context): MessurgeDatabase {
        return Room.databaseBuilder(context, MessurgeDatabase::class.java, "messurge_cache.db")
            .fallbackToDestructiveMigration()
            .build()
    }

    @Provides
    fun provideMessurgeDao(db: MessurgeDatabase): MessurgeDao = db.messurgeDao()
}
