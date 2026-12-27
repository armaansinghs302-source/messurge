package com.messurge.app.data.local

import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.RoomDatabase
import kotlinx.coroutines.flow.Flow

@Entity(tableName = "cached_wallet")
data class CachedWalletEntity(
    @PrimaryKey val id: String,
    val availableBalance: Int,
    val pendingBalance: Int,
    val totalEarned: Int,
    val totalSpent: Int,
    val updatedAtMillis: Long
)

@Entity(tableName = "cached_ig_accounts")
data class CachedIgAccountEntity(
    @PrimaryKey val id: String,
    val username: String,
    val displayName: String,
    val category: String,
    val isPrimary: Boolean,
    val verificationStatus: String,
    val followersDisplay: String,
    val messurgeScore: Double
)

@Entity(tableName = "cached_transactions")
data class CachedTransactionEntity(
    @PrimaryKey val id: String,
    val amount: Int,
    val transactionType: String,
    val source: String,
    val instagramUsername: String?,
    val createdAt: String
)

@Dao
interface MessurgeDao {
    @Query("SELECT * FROM cached_wallet LIMIT 1")
    fun observeWallet(): Flow<CachedWalletEntity?>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertWallet(wallet: CachedWalletEntity)

    @Query("SELECT * FROM cached_ig_accounts ORDER BY isPrimary DESC")
    fun observeIgAccounts(): Flow<List<CachedIgAccountEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun replaceIgAccounts(items: List<CachedIgAccountEntity>)

    @Query("DELETE FROM cached_ig_accounts")
    suspend fun clearIgAccounts()

    @Query("SELECT * FROM cached_transactions ORDER BY createdAt DESC LIMIT 50")
    fun observeTransactions(): Flow<List<CachedTransactionEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun replaceTransactions(items: List<CachedTransactionEntity>)

    @Query("DELETE FROM cached_transactions")
    suspend fun clearTransactions()

    @Query("DELETE FROM cached_wallet")
    suspend fun clearWallet()
}

@Database(
    entities = [CachedWalletEntity::class, CachedIgAccountEntity::class, CachedTransactionEntity::class],
    version = 1,
    exportSchema = false
)
abstract class MessurgeDatabase : RoomDatabase() {
    abstract fun messurgeDao(): MessurgeDao
}
