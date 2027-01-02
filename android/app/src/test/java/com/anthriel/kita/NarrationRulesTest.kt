package com.anthriel.kita

import java.util.Locale
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NarrationRulesTest {
    private fun check(text: String? = "Merhaba.", voice: String? = "v", rate: Double? = 1.0) =
        NarrationRules.check(text, voice, rate)

    @Test
    fun countsUtf16UnitsUpToOneThousand() {
        assertNull(check(text = "a".repeat(1000)))
        assertNull(check(text = "😀".repeat(500)))
        assertEquals(NarrationFailure.BAD_TEXT, check(text = "a".repeat(1001)))
        assertEquals(NarrationFailure.BAD_TEXT, check(text = "😀".repeat(501)))
        assertEquals(NarrationFailure.BAD_TEXT, check(text = "  \n "))
        assertEquals(NarrationFailure.BAD_TEXT, check(text = null))
    }

    @Test
    fun requiresAVoiceAndARateInRange() {
        assertEquals(NarrationFailure.BAD_VOICE, check(voice = ""))
        assertEquals(NarrationFailure.BAD_VOICE, check(voice = null))
        listOf(0.6, 1.0, 1.6, 1.6000000000000003).forEach { assertNull(check(rate = it)) }
        listOf(0.59, 1.61, 0.0, Double.NaN, Double.POSITIVE_INFINITY, null).forEach {
            assertEquals(NarrationFailure.BAD_RATE, check(rate = it))
        }
    }

    @Test
    fun keepsOnlyInstalledOfflineVoices() {
        assertTrue(NarrationRules.isLocal(false, emptySet()))
        assertTrue(NarrationRules.isLocal(false, null))
        assertFalse(NarrationRules.isLocal(true, emptySet()))
        assertFalse(NarrationRules.isLocal(false, setOf("notInstalled")))
    }

    @Test
    fun namesVoicesInTurkishWithShortLanguageTags() {
        val entries = NarrationRules.catalogue(
            listOf("tr-b" to Locale("tur", "TUR"), "en-a" to Locale("en", "US"), "tr-a" to Locale("tr", "TR"), "tr-a" to Locale("tr", "TR")),
        )
        assertEquals(listOf("en-a", "tr-a", "tr-b"), entries.map { it.id })
        assertEquals(listOf("en-US", "tr-TR", "tr-TR"), entries.map { it.lang })
        assertEquals(listOf("Türkçe (Türkiye) · ses 1", "Türkçe (Türkiye) · ses 2"), entries.drop(1).map { it.name })
    }
}
