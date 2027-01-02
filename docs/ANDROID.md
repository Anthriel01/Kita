# Kıta · Android

[Güncel imzalı APK’yı indir](https://github.com/Anthriel01/Kita/releases/latest/download/Kita.apk). İlk açılışta Spotify bağlantısı seçilir. Telefon kendi başına çalışır. Bilgisayara veya PDF yüklemeye gerek yoktur. Kitaplar, bölümler ve müzik seçimleri uygulamadadır. PDF metni, kişisel liste dökümü ve ses dosyaları pakete girmez. Yerel belgeleri üstteki klasör simgeli **Dosya aç** düğmesiyle açabilirsin. Sistem dosya seçicisi yalnızca seçtiğin dosyayı paylaşır. İstersen **Kitaplık → Klasörden aç** ile bir klasör seçebilirsin; Kıta yalnızca o klasörün doğrudan içindeki desteklenen dosyaları listeler, depolama izni istemez ve seçimi kalıcı olarak saklamaz. [Okuyucu ve sınırları](READER.md).

FB2 ve RTF dosyalarını **Dosya aç** veya **Klasörden aç** ile seçebilirsin. Dosya yöneticisi türü tanımazsa Android'in **Birlikte aç** listesinde Kıta görünmeyebilir. Çok sayfalı PDF'de dosya adına dokunup **Sayfa küçük resimleri** seçeneğini aç. Android Geri önce bu paneli kapatır.

## Belge seslendirme

**Dosya adı → Sesli oku** ile görünen metni dinleyebilirsin. Android’in varsayılan metin okuma motorunda yüklü olan ve internet gerektirmediği bildirilen sesler listelenir. Ses listesi boşsa sistemdeki metin okuma ayarlarını kontrol et. Seslendirme için Spotify hesabı gerekmez. Ekran kilitliyken veya uygulama arka plandayken okuma durur.

**Aa → Yazı ve paragraf** ile yüklediğin yazı tipi ve tercihlerin bu cihazda kalır. [Seslendirme, yazı ve dipnot kılavuzu](READER.md#sesli-okuma).

## Spotify App Remote

1. Spotify uygulamasını telefonuna kur ve giriş yap. Kıta'da sağ üstteki ayarlar düğmesini aç. Kaynak olarak **Spotify · App Remote** seç.
2. [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) içindeki normal uygulama kaydında Android SDK'yı seç. Soloist gerekmez. **Spotify bağlantısı** altında gösterilen üç değere dokunarak kopyala.
   - Paket adı `com.anthriel.kita.reader`
   - Redirect URI `com.anthriel.kita.reader://spotify-callback`
   - SHA-1 imzalanan APK'ya göre değişir. Kıta bunu Android'den okur. [Spotify imza kaydı](https://developer.spotify.com/personal/documentation/android/tutorials/application-fingerprints)
3. Dashboard'da değişiklikleri kaydet. Kıta'da **Client ID ekle** ile yalnızca 32 haneli Client ID'yi gir. Spotify uygulaması kumanda izni istediğinde onayla. **Client Secret**, parola ve OAuth belirteci girme. Kullanıcının cihazında App Remote'un kendi izin akışı kullanılır.
4. Kitabı ve basılı sayfayı seç. Oynatmaya başla. Android 13 veya daha yeni bir cihazda bildirim izni verirsen devam eden okuma oturumunu bildirimden duraklatabilirsin. Spotify başka bir parçaya geçtiğinde veya dışarıdan duraklatıldığında Kıta kendi kontrolünü bırakır.

Client ID bir uygulama tanımlayıcısıdır. Yine de Android giriş kutusunda maskelenir. Yerel olarak Android Keystore anahtarı ve AES-GCM ile saklanır. Web katmanına yalnızca kayıt durumu iletilir. Alan ekran görüntüsüne ve otomatik doldurmaya kapalıdır. **Kimliği unut** yerel kaydı ve anahtarı kaldırır. Spotify hesabındaki izinleri [bağlı uygulamalar](https://www.spotify.com/account/apps/) üzerinden ayrıca yönetebilirsin.

## Ücretsiz seçenekler

- **Spotify · Bağlantı** parçayı Spotify'a yönlendirir. Hesap istek üzerine çalamıyorsa App Remote yerine bunu kullan.
- **YouTube Music** Android'in müzik arama komutunu dener. Destek yoksa başlık ve sanatçıyla arama açılır.
- **MYT Müzik** [com.lmr.lfm](https://play.google.com/store/apps/details?id=com.lmr.lfm) uygulamasına arama komutu yollar. Sürüm desteklemiyorsa uygulamayı açar. **Parça adını kopyala** ile arama metnini aktarabilirsin.

Bu üç seçenek hesap anahtarı istemez. Oynat düğmesi dış uygulamayı açar. Sonucu, reklamları, kota ve arka plan oynatmasını ilgili uygulama yönetir. Kıta bu modlarda parçanın bittiğini okuyamaz. Otomatik sayfayı açıp **Sayacı başlat** ile sayfayı bağımsız takip edebilirsin. Başka uygulamadan dönünce geçen süre hesaba katılır. Parça değişimini **Başka parça** ile seçip oynat düğmesine dokun.

Kıta müzik indirmez. İstersen [Spotify'da çevrimdışı](https://support.spotify.com/us/article/listen-offline/) erişimi uygulamanın sunduğu şekilde kullan. Çevrimdışı parçalar ve uzaktan oynatma yetkisi Spotify hesabına ve cihaza bağlıdır.

## Cihazda tutulan veriler

Kitaplık bilgisi, yazar ve seri alanları, kapak küçük resimleri, kelime defteri ve isteğe bağlı okuma süresi uygulamanın kendi WebView deposunda kalır. Yeni Android izni gerekmez. Uygulamanın Android otomatik yedeklemesi kapalıdır; uygulamayı kaldırmak veya verisini silmek bunları da siler. Kitaplık yedeği bu dört kaydı içermez. Okuma süresi uygulama içinde ölçülür; Android’in kullanım istatistikleri izni istenmez.

## Derleme

Node.js 24, JDK 21, Android SDK 36 ile proje kökünde `npm ci` ve `npm run mobile` çalıştır. Gradle için `ANDROID_HOME` ve `JAVA_HOME` ayarlı olmalı. Sonra `android` klasöründe `.\gradlew.bat :app:assembleDebug` çalıştır. APK `app/build/outputs/apk/debug/app-debug.apk` konumunda oluşur. Debug paketi `com.anthriel.kita` kullanır. Yayın sürümü için `:app:assembleRelease` çalıştır ve APK’yı kendi yayın anahtarınla imzala. Ayarlarda gösterilen değerleri kullan. İmzayı değiştirdiğinde Dashboard'da SHA-1 kaydını güncelle.

Uygulama [Capacitor Android](https://capacitorjs.com/docs/android) ve [Spotify App Remote](https://developer.spotify.com/personal/documentation/android) kullanır. SDK'nın 0.8.0 AAR dosyası, derleme sırasında resmi GitHub sürümünden alınır ve SHA-256 ile doğrulanır. Paketlenen web dosyaları yerel arayüz, dosya okuyucu ve PDF işçisi, kitap/şarkı verileri, lisanslar ve tema görselleridir. `assets/theme` altındaki kaynaklar [görsel listesinde](ART.md) belirtilmiştir.