# Kıta

Fiziksel kitabını okurken sahneye göre müzik seçer. Windows'ta Spotifast, Android'de Spotify App Remote kullanır. [Android kurulumu ve ücretsiz seçenekler](docs/ANDROID.md).

## Okuma ve müzik

- Parça bitince mevcut sahnenin atmosferinden farklı bir parça seçilir. Şarkı bitişi sayfayı değiştirmez. **Başka parça** ile beklemeden değiştirebilirsin.
- Varsayılan sayfa takibi elle. **Ayarlar → Otomatik sayfa** ile 90 saniye/sayfa önerilir. 30–600 saniye seçebilirsin. Bu ayar şarkının hızını değiştirmez. Duraklatınca okuma sayacı durur. Sayfa değiştirince yeni sayfanın süresi başlar. Kitabın sonunda durur.
- **Basılı sayfa farkı** her kitaba ayrı kaydedilir. Örneğin elindeki 1. sayfa dizinde 6 ise −5 gir. Farklı dizgilerde bu yaklaşık eşleme kayabilir. Okuma sohbetinden önce özellikle otomatik takipte konumunu doğrula.
- **Ayarlar → Tema** içinde Kıta, Witcher, Gotik, Macera, Doğa, Polisiye, Deniz ve Parşömen var. **Bu kitaba özel** işaretlenirse diğer kitapların tercihi korunur. Witcher teması Kaer Morhen, Kurt Okulu kılıçları ve sahneyi izleyen işaretleri kullanır. Diğer seçenekler renk ve simge temalarıdır.
- Uzaktan oynatmada kullanıcı başka bir müzik başlatırsa takip durabilir. Spotify'ın parça geçiş efekti şarkıyı erken değiştirirse otomatik geçişi denemek için efekti kapat.

## Bu bilgisayarda başlatma

Spotifast açıkken **Baslat.cmd** dosyasını çalıştır. Tarayıcıda [Kıta](http://127.0.0.1:43127) açılır. İlk açılışta müzik bekler. Kitap veya sayfa seçtiğinde başlar. Windows'ta Node.js 24 kullanılır.

- Kitabı değiştirmek için kapağa veya başlığa dokun. Kapak birinci PDF sayfasından gelir. Her kitabın son konumu bu tarayıcıda saklanır.
- Kitabının sayfasını girip Enter'a bas. Fark ayarlanmamışsa sayı 1 tabanlı PDF sırasıdır. Kaydırıcı, eksi/artı ve sağ/sol ok tuşları da kullanılabilir. Etkin aralık hikâye sayfalarıdır. Jenerik, reklam ve kitap sonu önizlemeleri dışarıda kalır.
- Oynat düğmesinin yanındaki tuşlar önceki ve sonraki sahneye gider. Kıta sahne boyunca farklı parçalar çalar. Duraklatmak veya sekmeyi normal biçimde kapatmak önceki tekrar ayarını geri yüklemeyi dener. Uygulama beklenmedik biçimde kapanırsa Spotifast tekrar ayarını kontrol et.
- **Çalma listesi → Kitap sırası** ile sahneye geç. **Bu sahne için** sekmesinden alternatif seç. Bu seçim tarayıcıda o sahne için saklanır. Yoğun veya vokalli ek seçenekler işaretlidir. **İlk seçim** varsayılana döner.
- **Seslendir** düğmesi Windows'un yerel İngilizce sesiyle görünen PDF sayfasını okur. Dar ekranda ses dalgası simgesine dokun. Seslendirme sürerken sayfa değişirse yeni sayfaya geçer. Okuma bitince kendi kendine sayfa çevirmez.


## Liste ve kaynaklar

Uygulamanın [sıralı listesi](referans/playlist.tsv) 8 kitap ve 526 sahne içerir. 13 atmosferde 107 ayrı varsayılan parça, isteğe bağlı seçeneklerle birlikte 136 farklı parça vardır. 38 sahnenin özel tema tercihi [motifs.json](assets/motifs.json) içinde. Diğer sahneler atmosfer havuzunda sırayla ilerler. Özel karakter ve mekân temaları ilgili sahnelere ayrılır.

Parçalar Spotify kimliğiyle, bu bilgisayardaki Spotifast oturumunda çalınır. Hesapta ek bir liste yaratılmaz. Ses dosyası indirilmez. Spotify Premium ve Spotifast'ta çalışan bir oynatma aygıtı gerekir. Katalog veya bölge nedeniyle açılmayan parçada **Bu sahne için** sekmesinden başka kayıt seçebilirsin. Spotifast varsayılan konumda değilse çalıştırılabilir dosya yolunu `SPOTIFAST_PATH` ile belirle.

Katalog kaynakları arasında [The Witcher 3](https://open.spotify.com/album/5GAHLnlyZGLpOSdYI1tQ3R), [Skyrim](https://open.spotify.com/album/25r7pEf31viAbsoVHC6bQ4) ve [Yüzük Kardeşliği](https://open.spotify.com/album/04rz93AqGy9JduzV3K81Dh) var. Eşleme müzik ve sahne tercihine dayanır. Ses sinyali analizi yapılmaz.

[Okuma dizini](referans/checkpoint.md) olay ipuçları içerir. Doğrudan açmak ilerideki sahneleri gösterebilir. Özetler yapay zekâ yardımıyla çıkarıldığı için soru yanıtlarken yerel metin esas alınır.

## Başka bir kurulumda


2. Aynı baskıları [kitap dizinindeki](assets/books.json) adlarla `witcher-books/` içine koy. Python ve PyMuPDF ile `py -3 tools/pages.py` çalıştır. Farklı baskı için sahne sınırlarını tekrar kontrol et.
3. `npm run index` ile sahne verisini, sohbet dizinini ve çalma listesini üret. `npm start` ile yalnızca yerel bağlantıları dinleyen sunucuyu aç.
4. `npm run check`, `npm test` ve Edge kuruluysa `npm run test:ui`. Arayüz testi sahte Spotifast ve sohbet yanıtıyla çalışır. Yerel metin hazırsa Windows seslendirmesini de sınar.

PDF'ler, yerel kapaklar, okuma konumu, düz metin ve dinleme profili Git dışında kalır. Uygulama çalışma anında tarayıcıya yalnızca sahne numaralarını, başlıkları ve parça bilgisini verir. Sohbet ve seslendirme isteklerini yerel sunucu işler.

## Android

`app/core.ts` ve `app/sequence.ts` iki platformun ortak kitap ve çalma planını oluşturur. Windows'ta `session.ts`, Android'de Kotlin `ReadingService` etkin oturumu yönetir. [Android yapılandırması](docs/ANDROID.md) ve [görseller](docs/ART.md).