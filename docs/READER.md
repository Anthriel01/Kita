# Dosya okuyucu

**Klasör** düğmesi bir dosya seçer. Masaüstünde Ctrl+O veya sürükleyip bırakma da çalışır. Android’de desteklenen türleri başka uygulamalardan **Birlikte aç** ile gönderebilirsin. Dosya sağlayıcısının tür bildirimine göre seçenek değişebilir. Örneğin Markdown dosyasını dosya yöneticisi tanımazsa Kıta içinden seç.

## Gezinme

Alt çubuktaki okları, sayfa numarasını veya klavyedeki sağ ve sol okları kullan. Tek sayfalı belgede sayfa denetimleri gizlenir.

## Odaklı okuma

Metne bir kez dokunmak (veya tıklamak) üst ve alt çubukları gizler; metin alanı genişler. Aynı hareket geri getirir. Metin ekranda yerinde kalır; konum, yakınlaştırma, göz atma, notlar ve müzik değişmez.

- Metin seçmek, kaydırmak, sürüklemek ve basılı tutmak geçiş yapmaz. Açık bir paneli kapatan dokunuş da yapmaz. Arama veya not açıkken dokunuş çubukları gizlemez.
- Escape (Android’de geri) önce açık paneli, sonra odaklı okumayı, en son belgeyi kapatır. Klavyede metin alanı seçiliyken Enter açıp kapatır; Sekme çubukları geri getirir. Panel açan kısayollar da geri getirir.
- Bu, uygulama içi tam ekrandır. Telefonun durum ve gezinme çubukları, masaüstünde tarayıcı penceresi ve sekmeleri yerinde kalır.

Okuyucuda dosyaya ait işler ile görünüm ayrıdır:

- **Dosya adı** belge menüsünü açar: **Başka dosya aç**, **İçindekiler** ve **Kayıtlı konumu unut**. PDF için ayrıca **Metin görünümü** ve **… ile sayfayı eşle** bulunur.
- **Aa** yalnızca görünümdür: boyut ve zemin; yüzdeye dokunmak boyutu sıfırlar. Metin görünümünde yazı ailesi, satır aralığı ve metin genişliği de seçilir. Bu üç ayar tüm belgeler için hatırlanır.

Aynı anda tek panel açıktır.

- Metne dokunmak yalnızca belge menüsünü, **Aa**’yı, İçindekiler’i ve ayraç listesini kapatır. Arama paneli ve not düzenleyicisi dokunuşla kapanmaz; yazdığın yanlışlıkla kaybolmasın diye açık kalır.
- Escape (Android’de geri) açık paneli kapatır; arama ve not düzenleyicisi de buna dahildir. Bir sonraki basış belgeyi kapatır.
- Not düzenleyicisini bu yolla kapatmak **Vazgeç** gibidir: kaydedilmemiş metin silinir.
- Android’de klavye açıksa ilk geri yalnızca klavyeyi kapatır.

## Arama

**Ctrl+F** veya büyüteç açar. Kutuya yazdıkça açık sayfadaki eşleşmeler vurgulanır ve ilkine kaydırılır. Enter sıradakine geçer. PDF’de arama metin görünümüne geçer. Büyük ve küçük harf Türkçe kurallarıyla eşleşir (İ/i, I/ı).

Birden fazla sayfalı metin belgelerinde ve PDF’de **Belgede ara** düğmesi de çıkar.

- Varsayılan kapsam **Okuduğum yere kadar**. 1. sayfadan kaldığın sayfaya kadar olan metin okunur. Sonraki sayfalar taranmaz.
- Sınır sayfa düzeyindedir. Kaldığın sayfanın tamamı, henüz gözünle ulaşmadığın satırları da içererek taranır. EPUB’da bir sayfa bütün bir bölümdür. TXT ve kaynak kodunda yaklaşık 60.000 karakterlik bir parçadır. Markdown ve HTML tek sayfadır: orada açık sayfa araması dosyanın tamamını kapsar, spoiler sınırı yoktur.
- **Tüm belge** yalnızca sen seçip aradığında taranır. Arama panelini yeniden açınca kapsam korumaya döner.
- Her eşleşen sayfa tek sonuçtur. En fazla 100 sonuç sayfası gösterilir. Uzun tarama **Durdur** ile kesilir.
- Taranmış (görüntü) PDF sayfalarında metin bulunmaz. CBZ ve görsellerde belge araması yoktur. Satır sonunda tireyle bölünen sözcükler eşleşmeyebilir.

## Sayfa geçmişi ve göz atma

Sayfa numarasıyla atlayınca alttaki **← Sayfa** düğmesi önceki yerine, aynı kaydırmayla döner.

Arama sonucu veya ayraçtan gitmek **göz atmadır**. Kayıtlı okuma konumun, ana ekrandaki kitap sayfası ve müzik değişmez. Arada başka sayfaları çevirebilirsin. **Kaldığım yere dön** seni ayrıldığın noktaya götürür. **Buradan devam et** açık sayfayı yeni konumun yapar. Göz atarken belgeyi kapatırsan sonraki açılış gerçek konumundan başlar. Ok tuşlarıyla veya sayfa numarasıyla normal ilerlemek okuma konumunu (ve aramanın sınırını) taşır. Geçmiş yalnızca belge açıkken tutulur.

## İçindekiler

Belge menüsünden açılır. Başlıklar belgenin kendi yapısından okunur; tahminle bölüm üretilmez.

| Dosya | Başlık kaynağı |
| --- | --- |
| PDF | Dosyanın yer imleri |
| EPUB | Gezinme (nav) veya NCX dosyası |
| DOCX, ODT | Başlık stilleri |
| Markdown, HTML | `h1`–`h6` başlıkları |

Diğer türlerde seçenek görünmez. Yer imi veya başlık yoksa bunu söyler.

- Varsayılan liste okuma konumunda biter: önceki sayfaların başlıkları ve açık sayfada ekranda görülmüş olanlar. Görüldüğü doğrulanamayan başlık gösterilmez. **Tüm başlıkları göster · spoiler olabilir** hepsini açar; panel yeniden açılınca koruma geri gelir.
- Başlığa gitmek göz atmadır: konum, arama sınırı ve müzik değişmez. **Kaldığım yere dön** veya **Buradan devam et** kullan. Aynı sayfadaki başlıklar da böyledir.
- Bölümdeki yerin ve sonraki başlığa kalan sayfa yalnızca başlık verisinden kesin çıkıyorsa yazılır. Buradaki “sayfa” okuyucunun sayfasıdır: EPUB’da bir bölüm dosyası olabilir. Tek sayfalık belgede sayı gösterilmez.
- Bir belgeden en fazla 1.000 başlık ve 8 derinlik alınır.

## Kitaplık

Ana ekranda **Kitaplık**. Yalnızca Kıta’da başarıyla açılan belgeler görünür: **Son okunanlar**, **Favoriler** ve **Listeler**. Klasör taraması ve içe/dışa aktarma yoktur.

- Son açılan dosya uygulama açık kaldığı sürece bellekten açılır. Diğerleri için dosyayı yeniden seçersin veya belge seçeneklerinden **Bu cihazda çevrimdışı sakla** ile bir kopya tutarsın. Kopya yalnızca sen isteyince saklanır ve silinebilir.
- Kaldığın yer ve notlar dosyanın içeriğinden tanınır; aynı dosyayı yeniden seçmek yeterlidir.
- **Raftan kaldır** ve **Geçmişi temizle** okuma konumlarını, ayraçları ve notları silmez. Onlar belge menüsündeki **Kayıtlı konumu unut** ile silinir.

## Ayraçlar ve notlar

Alt çubuktaki ayraç düğmesi ayraç panelini açar: **Bu sayfayı işaretle** veya **İşareti kaldır**, **Not ekle** ve belgenin ayraç listesi. Açık sayfa işaretliyse düğmedeki simge dolu görünür. Nota 500 karaktere kadar metin, 40 karaktere kadar karakter etiketi ve istersen o anda seçili parçanın adı eklenir. Notlu sayfada işaret tek dokunuşla kaldırılmaz; listedeki silme veya not düzenleyicisindeki **Ayracı sil** ikinci bir onay ister.

PDF eşlemesi açıkken eklenen ya da ilk kez düzenlenen nota kitap, bölüm ve atmosfer bilgisi de yazılır. Eşleme kapalıyken bağlam eklenmez.

## Biçimler

| Dosya | Görünüm ve sınırlar |
| --- | --- |
| PDF | PDF.js ile sayfa görüntüsü veya dosyadaki metin katmanı. Parola ve taranmış sayfalarda OCR desteği yok. |
| EPUB | Kitabın içindekiler sırasındaki içerik belgeleri. Yayıncı stili ve etkileşimli içerik çalıştırılmaz. |
| Markdown, HTML | Başlık, liste, tablo, kod ve alıntılar. Dış bağlantı ve görsel yüklemesi kapalı. |
| TXT, LOG, JSON, XML, kaynak kodu | Salt okunur metin. UTF-8, işaretli UTF-16 ve Windows-1254. Uzun metinler parçalara bölünür. |
| CSV, TSV | Tablo, sayfada 150 veri satırı. Virgül, noktalı virgül veya sekme. |
| DOCX, ODT | Başlıklar, paragraflar, tablolar ve bazı gömülü görseller. Sayfalar basılı düzenle birebir eşleşmez. |
| PPTX | Slayt başına içerik önizlemesi. Animasyon, grafik ve özgün yerleşim korunmaz. |
| XLSX | Görünür sayfalardaki kayıtlı değerler. Formüller çalıştırılmaz. Sayfa başına en çok 2.000 satır, 100 sütun, 40.000 hücre. |
| CBZ, JPG, PNG, WebP, GIF | CBZ içindeki resimler doğal dosya adı sırasıyla gösterilir. |

Dosya başına 80 MiB, metin tabanlı dosyalarda 8 MiB sınırı vardır. HTML ve Markdown görünümleri en fazla 1,5 milyon karakter kabul eder. Şifreli arşivler, DRM, ZIP64, parçalı arşivler, CBR ve eski ikili Office biçimleri desteklenmez. Büyük veya bozuk belgeler bellek ve açılmış veri sınırları nedeniyle reddedilebilir. Güncel bir tarayıcı veya Android System WebView kullan.

## Müzik

Dosya açmak ana ekrandaki kitabı değiştirmez. Nota düğmesi seçili müzik kaynağını kullanır. PDF sayfasının müziği takip etmesi için ana ekranda eşleşen kitabı seç, otomatik sayfayı kapat ve PDF’yi aç. Belge menüsünde **… ile sayfayı eşle** seçeneğini işaretle. Okuyucu ham PDF sayfa numarasını kullanır. Başlık, kapak ve hikâye aralığı dışındaki sayfalar eşleştirilmez. Müzik durmuşsa nota düğmesiyle başlat. Spotify bağlantısı, YouTube Music ve MYT için her parçayı elle aç. Yeni belge açınca eşleme kapanır.

## Gizlilik

Dosya yerel olarak işlenir. Android, seçilen belgeyi uygulamanın özel önbelleğine geçici olarak kopyalar ve okuma tamamlandığında kopyayı kaldırır. Beklenmedik kapanıştan kalan kopyalar sonraki başlangıçta temizlenir. Bulut sağlayıcısından seçilen dosyayı sağlayıcı indirebilir.

Konum, ayraçlar ve notlar dosyanın boyutu ile başından ve sonundan alınan örneklerin özetiyle bu tarayıcıda veya cihazda tutulur. Aynı boyutta ve aynı başlangıç ve bitişe sahip dosyalar aynı kaydı paylaşabilir. Uygulama verisini veya site verisini silmek notları da siler. Dışa aktarma ve yedek henüz yok. Android yedeklemesi uygulama için kapalıdır.

Kitaplık için açılan belgenin adı, boyutu, türü, sayfa sayısı ve son açılış zamanı ile senin favori ve liste seçimlerin de aynı yerde tutulur. Çevrimdışı kopyayı o oturumda en son açtığın belge için oluşturabilirsin. Kopya cihazda kalır ve uygulama tarafından ayrıca şifrelenmez. Depolama alanı daraldığında tarayıcı kopyayı silebilir. Özgün dosyayı sakla.

Belge menüsündeki **Kayıtlı konumu unut** açık dosyanın konumunu siler. Ayraç varsa önce sorar: yalnızca konumu unutabilir ya da ayraç ve notları da silebilirsin. Unutulan konum o açılışta yeniden kaydedilmez.

Dosya içeriği, dosya adı, arama sözcükleri, notlar ve etiketler sunucuya, sohbet bağlantısına veya müzik uygulamalarına iletilmez. Belge araması cihazda çalışır ve bağlantı açmaz. PDF eşlemesini açarsan seçili kitabın numarası ve eşleşen sayfa, müziği yönetmek için PC’de Kıta’nın yerel sunucusuna, Android’de uygulamanın yerel oynatıcısına aktarılır.
