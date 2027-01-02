package com.anthriel.kita

import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

// Reads text aloud with installed, offline Android voices only. Nothing is logged or stored, and
// audio focus and the music session are left alone. All state is confined to the main thread.
@CapacitorPlugin(name = "Narration")
class NarrationPlugin : Plugin() {
    private val main = Handler(Looper.getMainLooper())
    private val clock = NarrationClock { delayMs, action ->
        val task = Runnable { action() }
        main.postDelayed(task, delayMs)
        val cancel: () -> Unit = { main.removeCallbacks(task) }
        cancel
    }
    private val gate: NarrationGate<TextToSpeech> = NarrationGate(clock, ::open) {
        it.stop()
        it.shutdown()
    }
    private val turn = NarrationTurn(clock) { reset() }
    private var hidden = false
    private var destroyed = false

    @PluginMethod fun voices(call: PluginCall) {
        main.post {
            if (destroyed) {
                reject(call, NarrationFailure.STOPPED)
                return@post
            }
            gate.use { engine ->
                val voices = engine?.let(::localVoices)
                if (voices == null) {
                    if (engine != null) reset()
                    reject(call, NarrationFailure.UNAVAILABLE)
                } else {
                    val list = JSArray()
                    NarrationRules.catalogue(voices.map { it.name to it.locale }).forEach {
                        list.put(JSObject().put("id", it.id).put("name", it.name).put("lang", it.lang))
                    }
                    call.resolve(JSObject().put("voices", list))
                }
            }
        }
    }

    @PluginMethod fun speak(call: PluginCall) {
        val text = call.getString("text")
        val voice = call.getString("voice")
        val rate = (call.data.opt("rate") as? Number)?.toDouble()
        val problem = NarrationRules.check(text, voice, rate)
        if (problem != null) {
            reject(call, problem)
            return
        }
        main.post {
            if (destroyed || hidden) {
                reject(call, if (destroyed) NarrationFailure.STOPPED else NarrationFailure.BACKGROUND)
                return@post
            }
            val id = turn.begin { failure -> if (failure == null) call.resolve() else reject(call, failure) }
            silence()
            gate.use { engine ->
                // Stopped or replaced while the engine was still starting.
                if (turn.isCurrent(id)) say(engine, id, text!!, voice!!, rate!!)
            }
        }
    }

    @PluginMethod fun stop(call: PluginCall) {
        main.post {
            turn.cancel(NarrationFailure.STOPPED)
            silence()
            call.resolve()
        }
    }

    override fun handleOnStart() {
        hidden = false
    }

    override fun handleOnStop() {
        hidden = true
        turn.cancel(NarrationFailure.BACKGROUND)
        silence()
    }

    override fun handleOnDestroy() {
        destroyed = true
        turn.cancel(NarrationFailure.STOPPED)
        gate.discard()
    }

    private fun open(ready: (Boolean) -> Unit): TextToSpeech {
        val engine = TextToSpeech(context.applicationContext) { status -> ready(status == TextToSpeech.SUCCESS) }
        engine.setOnUtteranceProgressListener(progress)
        return engine
    }

    // Called on a binder thread.
    private val progress = object : UtteranceProgressListener() {
        override fun onStart(id: String?) {
            main.post { turn.started(id) }
        }

        override fun onDone(id: String?) {
            main.post { turn.finish(id, null) }
        }

        override fun onStop(id: String?, interrupted: Boolean) {
            main.post { turn.finish(id, NarrationFailure.STOPPED) }
        }

        @Deprecated("Required by the base class.")
        override fun onError(id: String?) {
            main.post { failed(id, TextToSpeech.ERROR) }
        }

        override fun onError(id: String?, errorCode: Int) {
            main.post { failed(id, errorCode) }
        }
    }

    private fun failed(id: String?, errorCode: Int) {
        val failure = when (errorCode) {
            TextToSpeech.ERROR_NOT_INSTALLED_YET,
            TextToSpeech.ERROR_NETWORK,
            TextToSpeech.ERROR_NETWORK_TIMEOUT -> NarrationFailure.VOICE
            else -> NarrationFailure.ENGINE
        }
        if (turn.finish(id, failure) && errorCode == TextToSpeech.ERROR_SERVICE) reset()
    }

    private fun say(engine: TextToSpeech?, id: String, text: String, voice: String, rate: Double) {
        if (engine == null) {
            turn.finish(id, NarrationFailure.UNAVAILABLE)
            return
        }
        val failure = try {
            submit(engine, id, text, voice, rate)
        } catch (_: Exception) {
            NarrationFailure.ENGINE
        }
        if (failure == null) {
            turn.submitted(id, text.length, rate)
        } else {
            turn.finish(id, failure)
            if (failure == NarrationFailure.ENGINE) reset()
        }
    }

    // Never speaks unless the requested local voice is confirmed as the selected one,
    // so the engine's default (possibly a network voice) is not used.
    private fun submit(engine: TextToSpeech, id: String, text: String, voiceId: String, rate: Double): NarrationFailure? {
        val voices = localVoices(engine) ?: return NarrationFailure.ENGINE
        val voice = voices.firstOrNull { it.name == voiceId } ?: return NarrationFailure.VOICE
        if (engine.setVoice(voice) != TextToSpeech.SUCCESS || engine.voice?.name != voiceId) return NarrationFailure.VOICE
        if (engine.setSpeechRate(rate.toFloat()) != TextToSpeech.SUCCESS) return NarrationFailure.ENGINE
        val queued = engine.speak(text, TextToSpeech.QUEUE_FLUSH, null, id)
        return if (queued == TextToSpeech.SUCCESS) null else NarrationFailure.ENGINE
    }

    // Null when the engine cannot be asked; empty when it has no usable voice.
    private fun localVoices(engine: TextToSpeech): List<Voice>? = try {
        engine.voices?.filterNotNull()?.filter { NarrationRules.isLocal(it.isNetworkConnectionRequired, it.features) }
    } catch (_: Exception) {
        null
    }

    private fun silence() {
        runCatching { gate.engine?.stop() }
    }

    // Drops a broken engine so the next call connects again.
    private fun reset() {
        turn.cancel(NarrationFailure.ENGINE)
        gate.discard()
    }

    private fun reject(call: PluginCall, failure: NarrationFailure) {
        call.reject(failure.message, failure.code)
    }
}
