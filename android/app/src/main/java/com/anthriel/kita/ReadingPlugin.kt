package com.anthriel.kita

import android.os.Build
import android.app.AlertDialog
import android.app.SearchManager
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.MediaStore
import android.text.InputType
import android.view.WindowManager
import android.widget.EditText
import androidx.core.content.ContextCompat
import com.getcapacitor.*
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.spotify.android.appremote.api.*
import java.security.MessageDigest

@CapacitorPlugin(name="Reading",permissions=[
    Permission(alias="notifications",strings=["android.permission.POST_NOTIFICATIONS"])
])
class ReadingPlugin : Plugin() {
    @Volatile private var latestPlay:String?=null
    private val redirect get() = context.packageName + "://spotify-callback"
    private val store by lazy { ClientStore(context) }

    @Suppress("DEPRECATION")
    private fun details(): JSObject {
        val signature = context.packageManager.getPackageInfo(context.packageName,PackageManager.GET_SIGNATURES).signatures!!.first()
        val sha = MessageDigest.getInstance("SHA-1").digest(signature.toByteArray()).joinToString(":") { "%02X".format(it) }
        return JSObject().apply {
            put("fingerprint",sha); put("id",context.packageName); put("redirect",redirect)
            put("configured",store.read()!=null); put("installed",SpotifyAppRemote.isSpotifyInstalled(context))
        }
    }
    @PluginMethod fun info(call: PluginCall) { call.resolve(details()) }
    @PluginMethod fun setup(call: PluginCall) = activity.runOnUiThread {
        val input=EditText(activity).apply {
            hint="Client ID"; isSingleLine=true
            inputType=InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            if(android.os.Build.VERSION.SDK_INT>=26) importantForAutofill=android.view.View.IMPORTANT_FOR_AUTOFILL_NO_EXCLUDE_DESCENDANTS
        }
        val dialog=AlertDialog.Builder(activity).setTitle("Spotify · Client ID")
            .setMessage("Standart Dashboard kaydındaki Client ID’yi yapıştır. Client Secret veya parola girme.")
            .setView(input).setPositiveButton("Kaydet",null)
            .setNegativeButton("Vazgeç"){_,_->call.resolve(details())}
            .setOnCancelListener { call.resolve(details()) }.create()
        dialog.window?.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        dialog.show()
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
            try {
                store.save(input.text.toString().trim())
                input.text.clear()
                ReadingService.stopSession()
                dialog.dismiss();call.resolve(details())
            } catch(_: Exception) { input.error="32 haneli Client ID’yi kontrol et." }
        }
    }
    @PluginMethod fun forget(call:PluginCall) = activity.runOnUiThread {
        ReadingService.stopSession()
        store.forget();call.resolve(details())
    }
    @PluginMethod fun open(call:PluginCall) = activity.runOnUiThread {
        val query=call.getString("query").orEmpty().take(250)
        val provider=call.getString("provider")
        val pkg=when(provider){
            "youtube"->"com.google.android.apps.youtube.music"
            "myt"->"com.lmr.lfm"
            else->"com.spotify.music"
        }
        val manager=context.packageManager
        val request=Intent(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH).setPackage(pkg)
            .putExtra(SearchManager.QUERY,query).putExtra(MediaStore.EXTRA_MEDIA_FOCUS,"audio/*")
        val search=Intent(Intent.ACTION_SEARCH).setPackage(pkg).putExtra(SearchManager.QUERY,query)
        val id=call.getString("uri").orEmpty().substringAfterLast(":")
        val link=when(provider){
            "youtube"->"https://music.youtube.com/search?q="+Uri.encode(query)
            "myt"->null
            else->if(id.matches(Regex("[A-Za-z0-9]{22}")))"https://open.spotify.com/track/"+id else null
        }
        val candidates=mutableListOf<Intent>()
        if(provider!="spotify")candidates.add(request)
        if(link!=null)candidates.add(Intent(Intent.ACTION_VIEW,Uri.parse(link)).setPackage(pkg))
        if(provider=="myt")candidates.add(search)
        if(link!=null)candidates.add(Intent(Intent.ACTION_VIEW,Uri.parse(link)))
        for(intent in candidates){
            if(runCatching { activity.startActivity(intent) }.isSuccess) {call.resolve();return@runOnUiThread}
        }
        val launch=manager.getLaunchIntentForPackage(pkg)
        if(launch!=null && runCatching { activity.startActivity(launch) }.isSuccess){
            call.resolve(JSObject().apply { put("manual",true) })
        }else call.reject("Uygulama bulunamadı. Parça adını kopyalayıp müzik uygulamanda ara.")
    }
    @PluginMethod fun status(call:PluginCall){call.resolve(ReadingService.snapshot())}
    @PluginMethod fun pause(call:PluginCall) = activity.runOnUiThread {
        latestPlay=null
        ReadingService.stopSession()
        call.resolve(ReadingService.snapshot())
    }
    @PermissionCallback
    private fun afterPermission(call:PluginCall){ connect(call) }

    @PluginMethod fun play(call:PluginCall) {
        latestPlay=call.callbackId
        val prefs=context.getSharedPreferences("reading-settings",0)
        if(Build.VERSION.SDK_INT>=33 && !prefs.getBoolean("asked",false)
            && store.read()!=null && SpotifyAppRemote.isSpotifyInstalled(context)
            && getPermissionState("notifications")!=PermissionState.GRANTED){
            prefs.edit().putBoolean("asked",true).apply()
            requestPermissionForAlias("notifications",call,"afterPermission")
        }else connect(call)
    }
    private fun connect(call:PluginCall) = activity.runOnUiThread {
        if(latestPlay!=call.callbackId){call.resolve(ReadingService.snapshot());return@runOnUiThread}
        val id=store.read()
        if(id==null){call.reject("Ayarlar → Spotify bölümüne Client ID ekle.");return@runOnUiThread}
        if(!SpotifyAppRemote.isSpotifyInstalled(context)){
            call.reject("Telefonda Spotify uygulaması bulunamadı.");return@runOnUiThread
        }
        fun begin(remote:SpotifyAppRemote){
            if(latestPlay!=call.callbackId){
                if(ReadingService.remote!==remote)SpotifyAppRemote.disconnect(remote)
                call.resolve(ReadingService.snapshot())
                return
            }
            ReadingService.remote=remote
            ReadingService.clearStatus()
            val intent=Intent(context,ReadingService::class.java).putExtra("plan",call.data.toString())
            try{
                ContextCompat.startForegroundService(context,intent)
                call.resolve(JSObject().apply{put("state","starting")})
            } catch(_:Exception){ReadingService.stopSession();call.reject("Okuma oturumu başlatılamadı.")}
        }
        val connected=ReadingService.remote
        if(connected?.isConnected==true){begin(connected);return@runOnUiThread}
        val params=ConnectionParams.Builder(id).setRedirectUri(redirect).showAuthView(true).build()
        SpotifyAppRemote.connect(activity,params,object:Connector.ConnectionListener{
            override fun onConnected(remote:SpotifyAppRemote){
                remote.userApi.capabilities.setResultCallback { caps->
                    if(caps.canPlayOnDemand)begin(remote)
                    else {
                        SpotifyAppRemote.disconnect(remote)
                        call.reject("Hesabın belirli parçayı seçemiyor. Ayarlardan Spotify bağlantısı moduna geç.")
                    }
                }.setErrorCallback {
                    SpotifyAppRemote.disconnect(remote);call.reject("Spotify oynatma yetkisi doğrulanamadı.")
                }
            }
            override fun onFailure(error:Throwable){call.reject("Spotify bağlantısı kurulamadı. Client ID, paket adı, SHA-1 ve yönlendirme adresini kontrol et.")}
        })
    }
}