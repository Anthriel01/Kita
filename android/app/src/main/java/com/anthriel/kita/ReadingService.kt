package com.anthriel.kita

import android.app.*
import android.os.*
import android.content.Intent
import androidx.core.app.NotificationCompat
import com.getcapacitor.JSObject
import com.spotify.android.appremote.api.SpotifyAppRemote
import org.json.JSONArray
import org.json.JSONObject

// Only an explicit reading session keeps App Remote alive with the screen locked.
class ReadingService : Service() {
    companion object {
        var remote: SpotifyAppRemote?=null
        private var running:ReadingService?=null
        private data class Bookmark(val book:Int,val page:Int,val duration:Long,val elapsed:Long)
        private var bookmark:Bookmark?=null
        @Volatile private var state=JSObject().apply {put("state","idle")}
        fun snapshot()=state
        fun clearStatus(){state=JSObject().apply{put("state","starting")}}
        fun stopSession(){
            if(running!=null)running?.finish()
            else {remote?.let { SpotifyAppRemote.disconnect(it) };remote=null}
        }
    }
    private val handler=Handler(Looper.getMainLooper())
    private var startingUntil=0L
    private var expectedEnd=0L
    private var revision=0
    private var cues=JSONArray()
    private var scene=0
    private var index=0
    private var book=0
    private var page=0
    private var duration=0L
    private var elapsed=0L
    private var last=0L
    private var expected=""
    private var lastPage=0
    private val cue get()=cues.getJSONObject(scene)
    private val songs get()=cue.getJSONArray("uris")
    private val now get()=SystemClock.elapsedRealtime()
    override fun onBind(intent:Intent?)=null
    override fun onCreate(){
        super.onCreate()
        running=this
        if(Build.VERSION.SDK_INT>=26)getSystemService(NotificationManager::class.java)
            .createNotificationChannel(NotificationChannel("reading","Okuma oturumu",NotificationManager.IMPORTANCE_LOW))
    }
    private fun notifyPage(){
        val flags=PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT
        val open=PendingIntent.getActivity(this,0,Intent(this,MainActivity::class.java),flags)
        val stop=PendingIntent.getService(this,1,Intent(this,ReadingService::class.java).setAction("pause"),flags)
        val notification=NotificationCompat.Builder(this,"reading").setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle("Kıta · Okuma oturumu").setContentText("Sayfa $page")
            .setContentIntent(open).setOngoing(true).setOnlyAlertOnce(true)
            .addAction(android.R.drawable.ic_media_pause,"Duraklat",stop).build()
        startForeground(17,notification)
        lastPage=page
    }
    override fun onStartCommand(intent:Intent?,flags:Int,startId:Int):Int {
        if(intent?.action=="pause"){finish();return START_NOT_STICKY}
        try{
            val data=JSONObject(intent?.getStringExtra("plan")?:error("plan"))
            val previous=expected
            val same=book==data.getInt("book") && page==data.getInt("page")
            book=data.getInt("book");page=data.getInt("page")
            notifyPage()
            val pace=data.optInt("seconds").takeIf{it in 30..600}?:0
            if(!same || duration!=pace*1000L){
                elapsed=bookmark?.takeIf { it.book==book && it.page==page && it.duration==pace*1000L }?.elapsed?:0L
            }
            bookmark=null
            duration=pace*1000L
            cues=data.getJSONArray("cues")
            scene=(0 until cues.length()).first{page in cues.getJSONObject(it).getInt("start")..cues.getJSONObject(it).getInt("end")}
            val uri=data.getString("uri")
            index=(0 until songs.length()).firstOrNull{songs.getString(it)==uri}?:0
            if(previous==uri && remote?.isConnected==true){
                last=now
                // Preserve an in-flight play callback across rapid page taps.
                if(startingUntil==0L){
                    handler.removeCallbacksAndMessages(null)
                    poll(++revision)
                }
            }else {
                handler.removeCallbacksAndMessages(null)
                switch()
            }
        }catch(_:Exception){fail()}
        return START_NOT_STICKY
    }
    private fun publish(status:String,error:String?=null){
        state=JSObject().apply {
            put("state",status);put("uri",expected)
            if(book>0)put("place",JSObject().apply{put("book",book);put("page",page)})
            put("remaining",((duration-elapsed).coerceAtLeast(0)+999)/1000)
            if(error!=null)put("error",error)
        }
    }
    private fun switch(){
        val client=remote?:return fail()
        val id=++revision
        expected=songs.getString(index)
        if(!Regex("spotify:track:[a-zA-Z0-9]{22}").matches(expected))return fail()
        publish("starting")
        startingUntil=now+10000
        expectedEnd=0
        handler.postDelayed({if(revision==id && startingUntil!=0L)fail()},10500)
        client.playerApi.playerState.setResultCallback { before->
            if(id!=revision)return@setResultCallback
            val command=if(before.track?.uri==expected && before.isPaused)client.playerApi.resume() else client.playerApi.play(expected)
            command.setResultCallback { if(id==revision){last=now;poll(id)} }
                .setErrorCallback {if(id==revision)fail()}
        }.setErrorCallback {if(id==revision)fail()}
    }
    private fun poll(id:Int){
        if(id!=revision)return
        val client=remote?:return fail()
        client.playerApi.playerState.setResultCallback { s->
            if(id!=revision)return@setResultCallback
            val atEnd=expectedEnd>0 && now in expectedEnd..(expectedEnd+2500L)
            if(!atEnd && (s.track?.uri!=expected || s.isPaused)){
                if(now<startingUntil)handler.postDelayed({poll(id)},300)
                else if(startingUntil!=0L)fail()
                else finish(false)
                return@setResultCallback
            }
            startingUntil=0L
            val stamp=now
            if(duration>0){
                elapsed+=stamp-last
                while(elapsed>=duration){
                    elapsed-=duration
                    if(page==cue.getInt("end") && scene==cues.length()-1){elapsed=0;finish();return@setResultCallback}
                    page++
                    if(page>cue.getInt("end")){scene++;index=0}
                }
            }
            last=stamp
            if(page!=lastPage)notifyPage()
            if(songs.getString(index)!=expected){switch();return@setResultCallback}
            publish("playing")
            val left=if((s.track?.duration?:0)>0)s.track.duration-s.playbackPosition else 5000L
            expectedEnd=if((s.track?.duration?:0)>0)stamp+left else 0L
            if(atEnd || left<=450){
                index=(index+1)%songs.length()
                switch()
            }else{
                val wait=minOf(2500L,left-380,if(duration>0)duration-elapsed else 2500L)
                handler.postDelayed({poll(id)},maxOf(80L,wait))
            }
        }.setErrorCallback { if(id==revision)fail() }
    }
    private fun fail()=finish(false,"Spotify bağlantısını ve seçili parçayı kontrol et.")
    private fun finish(pause:Boolean=true,message:String?=null){
        revision++
        handler.removeCallbacksAndMessages(null)
        bookmark=Bookmark(book,page,duration,elapsed)
        publish("paused",message)
        val client=remote
        remote=null
        if(client!=null){
            if(pause && client.isConnected && expected.isNotEmpty()){
                val uri=expected
                client.playerApi.playerState.setResultCallback { s->
                    if(s.track?.uri==uri&&!s.isPaused&&remote==null){
                        client.playerApi.pause().setResultCallback{SpotifyAppRemote.disconnect(client)}
                            .setErrorCallback{SpotifyAppRemote.disconnect(client)}
                    }else SpotifyAppRemote.disconnect(client)
                }.setErrorCallback{SpotifyAppRemote.disconnect(client)}
            }else SpotifyAppRemote.disconnect(client)
        }
        running=null
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }
    override fun onTaskRemoved(rootIntent:Intent?){finish()}
    override fun onDestroy(){
        if(running===this)finish()
        super.onDestroy()
    }
}