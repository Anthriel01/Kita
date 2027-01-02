package com.anthriel.kita

import java.util.Locale

internal enum class NarrationFailure(val code: String, val message: String) {
    BAD_TEXT("NARRATION_INPUT", "Okunacak metin boş olamaz ve 1000 karakteri geçemez."),
    BAD_VOICE("NARRATION_INPUT", "Önce bir ses seç."),
    BAD_RATE("NARRATION_INPUT", "Okuma hızı 0,6 ile 1,6 arasında olmalı."),
    VOICE("NARRATION_VOICE", "Seçilen ses bu cihazda internetsiz kullanılamıyor. Yüklü başka bir ses seç."),
    UNAVAILABLE("NARRATION_UNAVAILABLE", "Ses motoru açılamadı. Android’in metin okuma ayarlarını kontrol et."),
    ENGINE("NARRATION_ENGINE", "Ses motoru metni okuyamadı. Yeniden dene."),
    TIMEOUT("NARRATION_TIMEOUT", "Ses motoru yanıt vermedi. Yeniden dene."),
    STOPPED("NARRATION_STOPPED", "Seslendirme durduruldu."),
    BACKGROUND("NARRATION_BACKGROUND", "Uygulama arka planda olduğu için seslendirme durdu."),
}

internal object NarrationRules {
    const val MAX_TEXT = 1000 // UTF-16 units, which is what String.length counts.
    private const val MIN_RATE = 0.6
    private const val MAX_RATE = 1.6
    private const val SLACK = 1e-6 // A slider adding up steps may overshoot an end by rounding.
    private const val NOT_INSTALLED = "notInstalled" // TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED

    private val turkish = Locale.forLanguageTag("tr-TR")
    private val languages by lazy { Locale.getISOLanguages().associateBy { iso3 { Locale(it).isO3Language } } }
    private val countries by lazy { Locale.getISOCountries().associateBy { iso3 { Locale("", it).isO3Country } } }

    data class Entry(val id: String, val name: String, val lang: String)

    fun check(text: String?, voice: String?, rate: Double?): NarrationFailure? = when {
        text == null || text.isBlank() || text.length > MAX_TEXT -> NarrationFailure.BAD_TEXT
        voice.isNullOrEmpty() -> NarrationFailure.BAD_VOICE
        rate == null || !(rate >= MIN_RATE - SLACK && rate <= MAX_RATE + SLACK) -> NarrationFailure.BAD_RATE
        else -> null
    }

    fun isLocal(needsNetwork: Boolean, features: Set<String>?): Boolean =
        !needsNetwork && features?.contains(NOT_INSTALLED) != true

    // Takes (voice id, locale) pairs that already passed isLocal.
    fun catalogue(voices: List<Pair<String, Locale>>): List<Entry> {
        val counts = HashMap<String, Int>()
        return voices.distinctBy { it.first }
            .map { (id, locale) -> id to short(locale) }
            .sortedWith(compareBy({ it.second.toLanguageTag() }, { it.first }))
            .map { (id, locale) ->
                val lang = locale.toLanguageTag()
                val number = (counts[lang] ?: 0) + 1
                counts[lang] = number
                Entry(id, "${locale.getDisplayName(turkish)} · ses $number", lang)
            }
    }

    private fun iso3(read: () -> String): String = runCatching(read).getOrDefault("")

    // Some engines report "tur_TUR"; a BCP 47 tag needs the short codes.
    private fun short(locale: Locale): Locale {
        val language = locale.language.takeIf { it.length != 3 } ?: languages[locale.language] ?: locale.language
        val country = locale.country.takeIf { it.length != 3 } ?: countries[locale.country] ?: locale.country
        return Locale(language, country, locale.variant)
    }
}
