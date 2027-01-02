# Dosya okuyucu

Klasör simgeli **Dosya aç** düğmesi tek bir dosya seçer. Masaüstünde Ctrl+O veya sürükleyip bırakma da çalışır. Android’de desteklenen türleri başka uygulamalardan **Birlikte aç** ile gönderebilirsin. Dosya sağlayıcısının tür bildirimine göre seçenek değişebilir. Örneğin Markdown dosyasını dosya yöneticisi tanımazsa Kıta içinden seç. Bir klasörün içinden seçmek için [Klasörden aç](#klasörden-aç).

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

- Metne dokunmak dipnotu, küçük resimleri, belge menüsünü, **Aa**’yı, İçindekiler’i ve ayraç listesini kapatır. Arama paneli ve not düzenleyicisi dokunuşla kapanmaz; yazdığın yanlışlıkla kaybolmasın diye açık kalır.
- Escape (Android’de geri) açık paneli kapatır; arama, not düzenleyicisi ve alıntı araçları da buna dahildir. Bir sonraki basış belgeyi kapatır.
- Not düzenleyicisini bu yolla kapatmak **Vazgeç** gibidir: kaydedilmemiş metin silinir.
- Android’de klavye açıksa ilk geri yalnızca klavyeyi kapatır.

## Sesli okuma

Okumak istediğin bölümü ekrana getir. **Dosya adı → Sesli oku** ile cihazda yüklü bir ses seç, hızı ayarla ve **Başlat** düğmesine dokun. PDF’de önce **Metin görünümü** seçeneğini aç. Yalnızca görüntü içeren sayfalarda seslendirme yoktur.

- Menü açıldığında ekranda görünen metin okunur. Göz atarken seslendirme yapılamaz. Arama seni başka bir satıra götürdüyse okuyucu kayıtlı yerine döner.
- Tanınan dipnot işaretleri ve dipnot panelindeki açıklamalar seslendirilmez. RTF’de metne gömülü dipnotlar ve kitapta dipnot olarak işaretlenmemiş açıklamalar normal metin gibi okunur.
- Hız 0,6× ile 1,6× arasında ayarlanır. **Duraklat** ve **Sürdür** ile bulunduğun kısa metin parçasının başından devam edersin. **Durdur** başa döner.
- Paneli kapatmak, belge veya sayfa değiştirmek okumayı durdurur. Uygulama arka planda veya ekran kilitliyken okumaz. Sonraki sayfaya otomatik geçmez. Müzik sesini kendiliğinden kısmaz.
- Kıta metni yalnızca tarayıcının veya Android ses motorunun yerel olarak bildirdiği sese verir. Çevrimdışı ses bulunamazsa cihazın ses ayarlarından bir ses paketi yükle ve paneli yeniden aç. Son seçilen ses ve hız cihazda hatırlanır.

## Yazı ve paragraf

**Aa → Yazı ve paragraf** altında metni sola ya da iki yana hizalayabilir, paragraflar arasındaki boşluğu ve ilk satır girintisini değiştirebilirsin. Heceleme için Türkçe veya İngilizce seçebilirsin. Sonuç tarayıcı ve cihazdaki sözlük desteğine bağlıdır. TXT, RTF ve PDF metin görünümü gibi düz metinlerde paragraf aralığı ve girinti uygulanmaz.

- **Kendi yazı tipin** alanından 10 MiB’a kadar bir TTF, OTF, WOFF veya WOFF2 dosyası seç. Yeni bir dosya öncekinin yerini alır. Yüklü yazı tipini **Kişisel yazı** seçeneğiyle tekrar kullanabilirsin.
- **Yazı tipini kaldır** dosyanın Kıta’daki kopyasını siler. **Paragraf ayarlarını sıfırla** yalnızca paragraf tercihlerini sıfırlar. Yazı tipi ve görünüm ayarları kitaplık yedeğine eklenmez.

## Dipnotlar

Metindeki dipnot işaretine dokun veya klavyede işarete odaklanıp Enter ya da boşluk tuşuna bas. Açıklama altta açılır. Kapatma düğmesi, Escape veya Android Geri ile metne dön. Sayfa ve müzik değişmez.

- EPUB’da `noteref` veya `doc-noteref` olarak işaretlenmiş yerel bağlantılar, FB2’de dipnot gövdesine bağlanan `note` işaretleri ve DOCX’te standart dipnotlar desteklenir.
- Açıklama en fazla 4.000 karakterlik düz metin olarak gösterilir. Görsel bağlantılar, dış adresler ve Word sonnotları desteklenmez. Kıta açıklamayı ana metne eklemez.

## Arama

**Ctrl+F** veya büyüteç açar. Kutuya yazdıkça açık sayfadaki eşleşmeler (uzun metinde okuma sınırına kadar, aşağıya bak) vurgulanır ve ilkine kaydırılır. Enter sıradakine geçer. PDF’de arama metin görünümüne geçer. Büyük ve küçük harf Türkçe kurallarıyla eşleşir (İ/i, I/ı).

**Belgede ara** düğmesi metin belgelerinde (tek sayfalık olsalar da) ve birden fazla sayfalı PDF ile tablolarda çıkar.

- Varsayılan kapsam **Okuduğum yere kadar**. Önceki sayfalar ve kaldığın sayfa taranır; sonraki sayfalar taranmaz.
- **Uzun metinde sınır ekranda gördüğün son satırdır.** EPUB, FB2, RTF, TXT, kaynak kodu, Markdown, HTML, DOCX, ODT ve PPTX’te kaldığın sayfa yalnızca okuma alanında tamamı görünmüş son satıra kadar taranır ve vurgulanır. Yarım görünen satır dahil edilmez. Yukarıda kalan satırlar dahildir.
- **PDF, CSV, TSV ve XLSX’te sınır sayfa düzeyindedir:** kaldığın sayfanın tamamı taranır.
- Sınır gerçek okuma yerine göredir. Göz atmak (sonuç, ayraç, alıntı, İçindekiler) ve aramanın eşleşmeye kaydırması onu ilerletmez. Kendin ilerledikçe genişler, geri kaydırınca geri gelir.
- Kaldığın sayfadan ileriye göz atarken uzun metinde sayfa içi vurgu yapılmaz.
- **Tüm belge** yalnızca sen seçtiğinde geçerlidir; açık sayfadaki vurgu da o zaman sınırsızdır. Arama panelini yeniden açınca kapsam korumaya döner.
- Her eşleşen sayfa tek sonuçtur. En fazla 100 sonuç sayfası gösterilir. Uzun tarama **Durdur** ile kesilir.
- Taranmış (görüntü) PDF sayfalarında metin bulunmaz. CBZ ve görsellerde belge araması yoktur. Satır sonunda tireyle bölünen sözcükler eşleşmeyebilir.

## PDF sayfa düzeni

PDF’nin belge menüsünde **Sayfa düzeni**. Yalnızca sayfa görünümünde çıkar; metin görünümü ve diğer biçimlerde yoktur.

- **İki sayfalık taramayı ayır:** yatay sayfalar alt alta iki yarı olur, önce sol sonra sağ. Dikey sayfalar bölünmez.
- **Kenar kırpma:** her kenardan en çok %25.
- Yalnızca ekrandaki çizim değişir. Dosya, sayfa numarası, basılı sayfa eşlemesi, ayraçlar ve alıntılar aynı kalır; bir PDF sayfasının iki yarısı tek sayfa sayılır.
- Ayar belge başına bu cihazda saklanır ve yedeğe girmez. **Düzeni sıfırla** veya **Kayıtlı konumu unut** siler.
- Okuma sırası her zaman soldan sağadır; otomatik boşluk algılama veya eğrilik düzeltme yoktur.

## PDF sayfa küçük resimleri

Çok sayfalı bir PDF’de dosya adına, ardından **Sayfa küçük resimleri** seçeneğine dokun. Örneğin bir haritaya dönmek için görünümünden tanıdığın sayfayı seç. **Kaldığım yere dön** seni okuduğun satıra geri götürür. **Buradan devam et** ile o sayfaya kalıcı olarak geçebilirsin.

- **Okuduğum yere kadar** açıkken Kıta ilerideki sayfaların küçük resimlerini oluşturmaz. **Tüm sayfalar** seçimi yalnızca panel kapanana kadar geçerlidir.
- Her grupta en fazla altı sayfa görünür. **Önceki** ve **Sonraki** ile grupları, klavyede yön tuşlarıyla sayfaları gez. Enter ile seç, Escape veya Android Geri ile paneli kapat.
- Küçük resimler PDF’nin özgün sayfalarını gösterir. Kenar kırpma ve çift sayfa ayarları okuyucuda uygulanır. Küçük resimler kitaplığa kaydedilmez.

## Sayfa geçmişi ve göz atma

Sayfa numarasıyla atlayınca alttaki **← Sayfa** düğmesi önceki yerine, aynı kaydırmayla döner.

Arama sonucu, ayraç, alıntı veya not merkezinden gitmek **göz atmadır**. Kayıtlı okuma konumun, ana ekrandaki kitap sayfası ve müzik değişmez. Arada başka sayfaları çevirebilirsin. **Kaldığım yere dön** seni ayrıldığın noktaya götürür. **Buradan devam et** açık sayfayı yeni konumun yapar. Göz atarken belgeyi kapatırsan sonraki açılış gerçek konumundan başlar. Ok tuşlarıyla veya sayfa numarasıyla normal ilerlemek okuma konumunu (ve aramanın sınırını) taşır. Geçmiş yalnızca belge açıkken tutulur.

## İçindekiler

Belge menüsünden açılır. Başlıklar belgenin kendi yapısından okunur; tahminle bölüm üretilmez.

| Dosya | Başlık kaynağı |
| --- | --- |
| PDF | Dosyanın yer imleri |
| EPUB | Gezinme (nav) veya NCX dosyası |
| FB2 | Ana metindeki bölüm başlıkları |
| DOCX, ODT | Başlık stilleri |
| Markdown, HTML | `h1`–`h6` başlıkları |

Diğer türlerde seçenek görünmez. Yer imi veya başlık yoksa bunu söyler.

- Varsayılan liste okuma konumunda biter: önceki sayfaların başlıkları ve açık sayfada ekranda görülmüş olanlar. Görüldüğü doğrulanamayan başlık gösterilmez. **Tüm başlıkları göster · spoiler olabilir** hepsini açar; panel yeniden açılınca koruma geri gelir.
- Başlığa gitmek göz atmadır: konum, arama sınırı ve müzik değişmez. **Kaldığım yere dön** veya **Buradan devam et** kullan. Aynı sayfadaki başlıklar da böyledir.
- Bölümdeki yerin ve sonraki başlığa kalan sayfa yalnızca başlık verisinden kesin çıkıyorsa yazılır. Buradaki “sayfa” okuyucunun sayfasıdır: EPUB’da bir bölüm dosyası olabilir. Tek sayfalık belgede sayı gösterilmez.
- Bir belgeden en fazla 1.000 başlık ve 8 derinlik alınır.

## Kitaplık

Ana ekranda **Kitaplık**. Rafta yalnızca Kıta’da başarıyla açılan belgeler görünür: **Son okunanlar**, **Favoriler**, **Listeler** ve **Notlar**. Klasör kendiliğinden taranmaz; [Klasörden aç](#klasörden-aç) ayrı ve isteğe bağlıdır.

- Son açılan dosya uygulama açık kaldığı sürece bellekten açılır. Diğerleri için dosyayı yeniden seçersin veya belge seçeneklerinden **Bu cihazda çevrimdışı sakla** ile bir kopya tutarsın. Kopya yalnızca sen isteyince saklanır ve silinebilir.
- Kaldığın yer, notlar ve alıntılar dosyanın içeriğinden tanınır; aynı dosyayı yeniden seçmek yeterlidir.
- **Raftan kaldır**, **Geçmişi temizle** ve çevrimdışı kopyayı silmek okuma konumlarını, ayraçları, notları ve alıntıları silmez. Onlar belge menüsündeki **Kayıtlı konumu unut** ile silinir.
- **Raftan kaldır** ve **Geçmişi temizle** elle girdiğin yazar ve seri bilgisini ve kapağı **siler**; onay ekranı bunu söyler. Kelime defteri ve okuma süresi durur.

### Arama, görünüm ve kapak

**Son okunanlar**, **Favoriler** ve liste içinde:

- Arama kutusu dosya adında, elle girdiğin yazarda ve seri adında Türkçe harf kurallarıyla arar. Belge içeriğinde aramaz ve arama sözcüğü saklanmaz.
- **Seri** düğmesi serileri ada, ciltleri sıra numarasına göre dizer; serisiz belgeler sona gelir. Yandaki düğme liste ve ızgara arasında geçer. İki seçim de hatırlanır.
- Belge seçenekleri → **Bilgi ve kapak**: yazar, seri ve serideki sıra (0–9999, ondalık olabilir). Bilgi dosyanın içinden veya internetten okunmaz; sen yazarsın. Yalnızca **Kaydet** yazar.
- Kapak, seçtiğin JPEG, PNG veya WebP görselden (15 MB ve 40 megapiksel sınırı) ya da **İlk sayfayı kapak yap** ile üretilir. İlk sayfa seçeneği PDF, EPUB, CBZ ve görsellerde, belge bu oturumda açıldıysa çıkar. İlk sayfada görsel yoksa (örneğin yalnızca metin olan EPUB) bunu söyler.
- En çok 360×540 pikselik bir JPEG kopyası cihazda ayrı bir depoda tutulur. Tarayıcı depolama daraldığında silebilir.

## Okuma süresi

**Kitaplık → ••• → Okuma süresi**. Varsayılan **kapalıdır**; açmadan hiçbir süre yazılmaz. Kapatmak yeni kaydı durdurur, geçmişi silmez; **İstatistikleri sil** ikinci bir onayla siler.

- Yalnızca görünür okuma sayılır. Yükleme, göz atma (sonuç, ayraç, alıntı, İçindekiler, sözcük kaynağı), açık panel ve alıntı araçları, kitaplık ekranı ve arka plandaki pencere sayılmaz. Odaklı okuma sayılır.
- 3 dakika kaydırma, dokunma veya tuş olmazsa sayım durur. Uzun süre dokunmadan okursan eksik sayılır; ekrana bakıp bakmadığın bilinemez. Rakamlar tahmindir.
- Bugün, son 7 gün, okunan gün sayısı ve belge başına toplam gösterilir. Son 90 gün saklanır; bir günde en çok 30 belge ayrı tutulur, kalanı **Diğer belgeler**dir.
- Kayıtta yalnızca gün, dosya içeriğinden türetilen anahtar ve süre vardır; belge adı, sayfa ve saat dökümü yoktur. Adlar yalnızca rafta duran belgeler için gösterilir.
- Süre dakikada bir ve sayfa gizlenince yazılır. Uygulama zorla kapatılırsa yaklaşık son bir dakika kaybolabilir.

## Kelime defteri

Metni seçince alıntı araçlarında **Deftere ekle** çıkar (en çok 80 karakterlik seçimlerde). Aynı defter **Kitaplık → ••• → Sözcükler** altında açılır; oradan elle de ekleyebilirsin.

- PDF’de seçim **Metin görünümünde** yapılır. Taranmış PDF, CBZ ve görsellerde seçim yoktur; elle ekleyebilirsin.
- Anlamı sen yazarsın (en çok 500 karakter). Sözlük, çeviri veya internet araması yoktur.
- Saklanan: sözcük, anlamın, “öğrendim” işaretin ve varsa kaynak belgenin anahtarıyla sayfa numarası. Çevresindeki cümle ve belge adı saklanmaz. En çok 1.000 kayıt; Türkçe büyük/küçük harf farkıyla aynı sözcük ikinci kez eklenmez.
- **Tümü**, **Tekrar** ve **Öğrendim** süzgeçleri ve arama vardır. Aralıklı tekrar zamanlaması veya hatırlatma yoktur. Silmek ikinci bir onay ister.
- Kaynağa dokunmak o sayfaya **göz atar**: konum, arama sınırı ve müzik değişmez. Dosya hazır değilse yeniden seçmen istenir. Liste yalnızca senin eklediğin sözcükleri gösterir; belgeden başka metin getirmez.
- Belgeyi raftan kaldırmak veya **Kayıtlı konumu unut** kelimeleri silmez; defterden tek tek silersin.

## Klasörden aç

**Kitaplık → Klasörden aç** (**Dosya aç**’ın yanında). Adımı açmak hiçbir şeyi taramaz; sistemin klasör seçicisi yalnızca sen **Klasör seç** düğmesine dokununca açılır.

- Yalnızca seçtiğin klasörün **doğrudan içindeki** desteklenen dosyalar listelenir. Alt klasörlere girilmez; noktayla başlayan gizli dosyalar gösterilmez.
- En fazla 1.000 desteklenen dosya listelenir ve en fazla 5.000 öğe incelenir.
- Liste ada göre Türkçe harf kurallarıyla (İ/i, I/ı) aranır ve dosya türüne göre süzülür.
- Yalnızca dokunduğun dosyanın içeriği okunur. Açma sınırı 80 MB.
- Klasör izni, klasör yolu ve dosya listesi kaydedilmez. **Geri**, Escape veya kitaplığı kapatmak listeyi bırakır; sonraki sefer klasörü yeniden seçersin. Rafa yalnızca açtığın belge girer.
- Masaüstünde tarayıcının klasör erişimi desteği gerekir (güncel Edge veya Chrome) ve yalnızca okuma izni istenir. Destek yoksa **Dosya aç** kullan.
- Android’de sistem klasör seçicisi kullanılır; depolama izni istenmez. Android 11 ve sonrasında sistem, depolama kökü ve İndirilenler gibi bazı klasörlerin seçilmesine izin vermeyebilir.

## Ayraçlar ve notlar

Alt çubuktaki ayraç düğmesi ayraç panelini açar: **Bu sayfayı işaretle** veya **İşareti kaldır**, **Not ekle** ve belgenin ayraç listesi. Açık sayfa işaretliyse düğmedeki simge dolu görünür. Nota 500 karaktere kadar metin, 40 karaktere kadar karakter etiketi ve istersen o anda seçili parçanın adı eklenir. Notlu sayfada işaret tek dokunuşla kaldırılmaz; listedeki silme veya not düzenleyicisindeki **Ayracı sil** ikinci bir onay ister.

PDF eşlemesi açıkken eklenen ya da ilk kez düzenlenen nota kitap, bölüm ve atmosfer bilgisi de yazılır. Eşleme kapalıyken bağlam eklenmez.

## Alıntı ve vurgular

Metni seçince alttaki araçlar açılır: dört renkten biriyle vurgula, **Alıntıla** (vurgusuz sakla) veya **Not ekle**. Boyalı metne dokunmak kaydı açar; renk ve not değiştirilir, **Sil** ikinci bir onay ister.

- PDF’de seçim **Metin görünümünde** yapılır. Görüntü PDF’lerde, CBZ ve görsellerde alıntı yoktur. Sayfada seçilebilir metin yoksa okuyucunun kendi uyarı cümlesi alıntılanamaz.
- Bir alıntı en çok 2.000 karakter, notu 500 karakter; belge başına en çok 1.000 kayıt. Aynı sayfadaki alıntılar ve ayraç notu ayrı tutulur.
- Kayıt, sayfadaki metin konumuna ve metnin kendisine bağlıdır. Metin tutmuyorsa başka yer boyanmaz.
- Ayraç panelindeki **Alıntılar ve vurgular** bu belgenin kayıtlarını listeler. Birine dokunmak o sayfaya göz atar ve kaydı açar; PDF metin görünümüne geçer, **Kaldığım yere dön** sayfa görünümünü geri getirir.
- Seçim odaklı okumayı açıp kapatmaz.

## Not merkezi

**Kitaplık → Notlar** bütün belgelerin notlu ayraçlarını (etiket, parça ve sahne bilgisiyle), alıntılarını ve vurgularını gösterir. Arama Türkçe harf kurallarıyla metin, not, etiket, parça, sahne ve belge adında yapılır; belgeye ve türe göre süzülür. Notsuz düz ayraçlar burada listelenmez.

- Rafta olmayan belgenin adı tutulmaz; **İsimsiz belge · a1b2c3** biçiminde, içeriğinden türetilen kısa bir kodla görünür.
- Bir kayda dokunmak o sayfaya göz atar. Dosya bu oturumda hazır veya cihazda saklıysa doğrudan açılır; değilse yeniden seçmen istenir. Seçtiğin dosya başka bir belgeyse kayda atlanmaz, o dosya kendi kaldığın yerinde açılır.
- Okuma konumu, spoiler sınırı ve müzik değişmez.
- Liste tüm belgelerdeki kayıtlarını gösterir; okumadığın sayfalardaki kendi notların da buradadır.

## Yedekleme

**Kitaplık → Yedekleme** (kitaplığın altındaki düğme). PC’de dosya indirilir ve dosya seçiciyle geri alınır; Android’de sistemin dosya seçicisi kullanılır.

- **Yedek şifresiz bir JSON dosyasıdır.** İçindekiler açık metin okunur: okuma konumları, ayraçlar, notlar (ekli parça ve sahne bilgisiyle), alıntı ve vurgular.
- Belge adları yalnızca **Kitaplık’taki belge adlarını da ekle** işaretlenirse yazılır. Belgelerin kendisi, çevrimdışı kopyalar, favoriler, listeler, görünüm ve müzik ayarları yedeğe girmez.
- **Yazar ve seri bilgisi, kapaklar, okuma süresi ve kelime defteri de yedeğe girmez.** Uygulama veya site verisi silinirse bunlar geri getirilemez.
- İçe aktarmadan önce özet gösterilir; onaylamadan hiçbir şey yazılmaz. Yalnızca eksikler eklenir. **Çakışmada bu cihazdaki konum, not ve alıntı korunur**; silme veya üzerine yazma yoktur.
- Dosya sınırı 20 MB. Bozuk veya beklenmeyen içerik taşıyan dosyanın tamamı reddedilir.

## Biçimler

| Dosya | Görünüm ve sınırlar |
| --- | --- |
| PDF | PDF.js ile sayfa görüntüsü veya dosyadaki metin katmanı. Parola ve taranmış sayfalarda OCR desteği yok. |
| EPUB | Kitabın içindekiler sırasındaki içerik belgeleri. Yayıncı stili ve etkileşimli içerik çalıştırılmaz. |
| FB2 | Sıkıştırılmamış FictionBook 2 dosyasında ana metin, bölüm başlıkları ve temel biçimler. Görseller ve bağlantı adresleri gösterilmez. Dipnot gövdesi yalnız işaretten açılır. En çok 20 MiB. |
| RTF | Düz metin, paragraflar, sekmeler ve satır sonları. Özgün sayfa düzeni, stiller, metin kutuları, üst ve alt bilgiler ile gömülü nesneler gösterilmez. En çok 8 MiB ve 4 milyon karakter. |
| Markdown, HTML | Başlık, liste, tablo, kod ve alıntılar. Dış bağlantı ve görsel yüklemesi kapalı. |
| TXT, LOG, JSON, XML, kaynak kodu | Salt okunur metin. UTF-8, işaretli UTF-16 ve Windows-1254. Uzun metinler parçalara bölünür. |
| CSV, TSV | Tablo, sayfada 150 veri satırı. Virgül, noktalı virgül veya sekme. |
| DOCX, ODT | Başlıklar, paragraflar, tablolar ve bazı gömülü görseller. Sayfalar basılı düzenle birebir eşleşmez. |
| PPTX | Slayt başına içerik önizlemesi. Animasyon, grafik ve özgün yerleşim korunmaz. |
| XLSX | Görünür sayfalardaki kayıtlı değerler. Formüller çalıştırılmaz. Sayfa başına en çok 2.000 satır, 100 sütun, 40.000 hücre. |
| CBZ, JPG, PNG, WebP, GIF | CBZ içindeki resimler doğal dosya adı sırasıyla gösterilir. |

Dosya başına 80 MiB, FB2 dışındaki düz metin dosyalarında 8 MiB sınırı vardır. HTML ve Markdown görünümleri en fazla 1,5 milyon karakter kabul eder. Şifreli arşivler, DRM, ZIP64, parçalı arşivler, CBR ve eski ikili Office biçimleri desteklenmez. Büyük veya bozuk belgeler bellek ve açılmış veri sınırları nedeniyle reddedilebilir. Güncel bir tarayıcı veya Android System WebView kullan.

## Müzik

Dosya açmak ana ekrandaki kitabı değiştirmez. Nota düğmesi seçili müzik kaynağını kullanır. PDF sayfasının müziği takip etmesi için ana ekranda eşleşen kitabı seç, otomatik sayfayı kapat ve PDF’yi aç. Belge menüsünde **… ile sayfayı eşle** seçeneğini işaretle. Okuyucu ham PDF sayfa numarasını kullanır. Başlık, kapak ve hikâye aralığı dışındaki sayfalar eşleştirilmez. Müzik durmuşsa nota düğmesiyle başlat. Spotify bağlantısı, YouTube Music ve MYT için her parçayı elle aç. Yeni belge açınca eşleme kapanır.

## Gizlilik

Dosya yerel olarak işlenir. Android, seçilen belgeyi uygulamanın özel önbelleğine geçici olarak kopyalar ve okuma tamamlandığında kopyayı kaldırır. Beklenmedik kapanıştan kalan kopyalar sonraki başlangıçta temizlenir. Bulut sağlayıcısından seçilen dosyayı sağlayıcı indirebilir.

Konum, ayraçlar, notlar ve alıntılar dosyanın boyutu ile başından ve sonundan alınan örneklerin özetiyle bu tarayıcıda veya cihazda tutulur. Aynı boyutta ve aynı başlangıç ve bitişe sahip dosyalar aynı kaydı paylaşabilir. Uygulama verisini veya site verisini silmek notları da siler; saklamak için **Yedekleme** ile dışa aktar. Android’in kendi otomatik yedeklemesi uygulama için kapalıdır.

Kitaplık için açılan belgenin adı, boyutu, türü, sayfa sayısı ve son açılış zamanı ile senin favori ve liste seçimlerin de aynı yerde tutulur. Çevrimdışı kopyayı o oturumda en son açtığın belge için oluşturabilirsin. Kopya cihazda kalır ve uygulama tarafından ayrıca şifrelenmez. Depolama alanı daraldığında tarayıcı kopyayı silebilir. Özgün dosyayı sakla.

Belge menüsündeki **Kayıtlı konumu unut** açık dosyanın konumunu ve PDF sayfa düzenini siler. Ayraç veya alıntı varsa önce sorar: yalnızca konumu unutabilir ya da ayraç, not ve alıntıları da silebilirsin. Unutulan konum o açılışta yeniden kaydedilmez.

**Klasörden aç** seçtiğin klasördeki adları yalnızca ekranda listelemek için bellekte tutar; kaydetmez ve göndermez.

Yazar ve seri bilgisi, kapak küçük resimleri, kelime defteri ve (açtıysan) okuma süresi de yalnızca bu tarayıcıda veya cihazda, ayrıca şifrelenmeden tutulur.

Dosya içeriği, dosya adı, arama sözcükleri, notlar, etiketler, alıntılar, katalog bilgisi, kapaklar, kelimeler ve okuma süresi sunucuya, sohbet bağlantısına veya müzik uygulamalarına iletilmez. Belge araması cihazda çalışır ve bağlantı açmaz. PDF eşlemesini açarsan seçili kitabın numarası ve eşleşen sayfa, müziği yönetmek için PC’de Kıta’nın yerel sunucusuna, Android’de uygulamanın yerel oynatıcısına aktarılır.
