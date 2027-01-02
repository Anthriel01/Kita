# Kıta ilerleme kaydı

## 1.8.0 (versionCode 10)

- FB2 ve RTF belgelerini Windows ve Android’de açma, klasörden seçme, arama ve metin seçimi.
- Çok sayfalı PDF’lerde belge menüsünden küçük resimlerle gezinme. Okunmamış sayfalar yalnızca açık seçimle görünür. Göz atmak gerçek konumu ve müziği değiştirmez.
- Küçük resimler açıkken yön tuşları arkadaki belgeyi çevirmez. **Buradan devam et** paneli kapatır ve yeni sınırı uygular. FB2 dipnot gövdesi tek başına ana metin sayılmaz. [Biçimler ve sınırlar](READER.md).
- Tip denetimi, 213 birim ve paket testi, 8 arayüz kontrolü, 95 okuyucu senaryosu ve 11 Kotlin testi geçti. 320 ve 900 px görünümleri kontrol edildi.
- İmzalı APK Android 15 emülatöründe 1.7.0 üzerine kuruldu. PDF konumu, ayraç, favori ve çevrimdışı kopya korundu. Küçük resim sınırı, göz atma, Android Geri, FB2 içindekileri, RTF Türkçe karakterleri, klasör seçimi ve dosya açma denendi. Fiziksel cihaz denenmedi.

## 1.7.0 (versionCode 9)

- Kitaplık: ad, yazar ve seriyle arama; liste/ızgara; seri sırası. Belge seçeneklerinde **Bilgi ve kapak** (elle bilgi; görselden veya ilk sayfadan kapak). Kayıtlar `catalog-v1`, `catalog-view-v1`, IndexedDB `kita-catalog`; raftan kaldırınca ve geçmiş temizlenince silinir.
- Kitaplık başlığında tek **•••** düğmesi: **Okuma süresi** (isteğe bağlı, kapalı başlar, `stats-v1`) ve **Sözcükler** (`words-v1`). Okuma ekranına yeni kalıcı düğme eklenmedi; alıntı araçlarına **Deftere ekle** geldi.
- Katalog, süre ve kelimeler yedeğe girmez. Sınırlar [READER.md](READER.md) içinde.
- Kod: `app/catalog-store.ts`, `app/reader-catalog.ts`, `app/stats-store.ts`, `app/reader-stats.ts`, `app/words-store.ts`, `app/reader-words.ts` ve stilleri; bağlantı `app/reader-shelf.ts`, `app/reader.ts`, `app/reader-quotes.ts`, `tools/reader-build.ts`.
- Hızlı belge değiştirirken eski pencerenin geciken kapanış olayının yeni belgeyi kapatması düzeltildi. Son koşuda tip denetimi, 185 birim ve paket testi, 8 arayüz kontrolü ve 88 okuyucu testi geçti. Dar ekran ve masaüstü görünümleri kontrol edildi.
- Mobil paket ve imzalı APK üretildi. Android 15 emülatöründe 1.6.0 üzerine kurulumda PDF konumu, ayracı, favori, çevrimdışı kopya ve Markdown vurgusu korundu. İlk sayfadan ve galeriden kapak, seri, ızgara, süre, sözcük kaydı ve kaynağa göz atma doğrulandı. Kurulu APK ile dağıtım dosyasının SHA-256 değerleri eşleşti. Fiziksel cihaz denenmedi.

## 1.6.0 (versionCode 8)

- **Kitaplık → Klasörden aç** (Dosya aç’ın yanında): kullanıcının seçtiği klasörün yalnızca doğrudan içindeki desteklenen dosyalar. Türkçe ad araması, tür süzgeci; en fazla 1.000 belge / 5.000 öğe, açma sınırı 80 MB. Yalnızca dokunulan dosya okunur. Kıta klasör iznini kalıcı hale getirmez. Klasör yolu ve liste kaydedilmez. Alt klasöre inilmez, kendiliğinden tarama yok. Okuma ekranı değişmedi.
- Masaüstünde salt okunur File System Access, Android’de `Documents.pickFolder` / `openFolderFile` / `closeFolder`.
- Kod: `app/folder-store.ts`, `app/reader-folder.ts`, `app/reader-folder.css`; `app/reader-shelf.ts`, `app/reader-shelf.css`, `tools/reader-build.ts`; Android tarafı `android/app/src/main/java/com/anthriel/kita/`.
- Tip denetimi, 135 birim ve paket testi, 80 okuyucu senaryosu ve ana arayüz kontrolleri geçti. Klasör seçicileri (masaüstü ve Android) sentetik taklitlerle denendi; 320 px ve masaüstü görüntüleri gözle kontrol edildi (`.private/ui-1.6/`).
- 11 Kotlin testi geçti. İmzalı APK Android 15 emülatöründe 1.5.0 üzerine kuruldu. Favori, sayfa konumu, ayraç ve not sayısı korundu. Temiz kurulumda sistem seçicisiyle alt klasör ve gizli dosyaların dışarıda kaldığı, ad ve tür filtreleri, seçimi iptal etme, boş klasör, PDF açma ve Geri denendi. Yalnızca açılan PDF geçmişe eklendi. Fiziksel telefon ve gerçek masaüstü klasör seçicisi denenmedi.

## 1.5.0 (versionCode 7)

- Uzun metinde spoiler sınırı sayfa sonundan görülen son satıra indi (EPUB, TXT, kaynak kodu, Markdown, HTML, DOCX, ODT, PPTX). Sayfa içi vurgu, eşleşme gezintisi ve belge araması aynı sınırı kullanır. Aramanın kendi kaydırması kalınan yeri değiştirmez. Tek sayfalık metinlerde de **Belgede ara** çıkar. PDF, CSV, TSV ve XLSX sayfa düzeyinde kaldı.
- PDF **Sayfa düzeni**: kenar kırpma ve yatay iki sayfalık taramayı alt alta bölme. Belge başına `pdfview-v1-<özet>`; yedeğe girmez. Okuma alanına yeni kalıcı düğme eklenmedi.
- Kod: `app/reader-boundary.ts`, `app/pdf-view.ts`, `app/pdf-view.css`; `app/reader.ts`, `app/reader-search.ts`, `app/formats.ts`, `tools/reader-build.ts`.
- Tip denetimi, 118 birim ve paket testi, 8 ana arayüz kontrolü ve 70 okuyucu senaryosu geçti. Android 15 emülatöründe 1.4.0’dan yükseltmede çevrimdışı PDF, konum, favori, parça bilgili ayraç notu ve vurgu korundu. Uzun TXT’de varsayılan arama ilerideki iki eşleşmeyi gizledi, tüm belge araması gösterdi. 320 ve 412 pikselde PDF düzeni, yeniden açma ve Android Geri denendi. Fiziksel telefon denenmedi.
- İlk Android denemesinde menüyü dikey kaydırmak kırpma değerini değiştirdi. Dokunma yönü ayrıldı ve regresyon testi eklendi. Düzeltilmiş imzalı pakette aynı hareket değeri korudu, yatay sürükleme ve sıfırlama çalıştı.
- Bilinen sınır: yaklaşık 1,3 milyon karakterlik tek sayfada panel açıp kapatmak bu bilgisayarda 60–100 ms sınır ölçümü yapıyor.

## 1.4.0 (versionCode 6)

- Alıntı ve vurgu: metin seçince dört renk, vurgusuz alıntı veya not. PDF’de metin görünümü. Kayıt `quotes-v1-<özet>`; `reader-v1-…` şeması değişmedi.
- Not merkezi: **Kitaplık → Notlar**. Bütün belgelerin ayraç notları, alıntıları ve vurguları; Türkçe arama, belge ve tür süzgeci. Rafta olmayan belge isimsiz görünür. Kayda gitmek göz atmadır.
- Yedekleme: **Kitaplık → Yedekleme**. Şifresiz JSON; belge adı yalnızca istenirse; içe aktarma yalnız ekler, çakışmada cihazdaki hali kalır. Android’de sistem dosya seçicisi (`BackupTransfer.kt`).
- Ayraç paneli belgenin alıntılarını listeler. Unutma onayı alıntıları da sayar; raftan kaldırma ve geçmiş temizleme korur.
- Okuma alanına yeni kalıcı düğme eklenmedi.
- Kod: `app/quote-store.ts`, `app/reader-quotes.ts`, `app/backup-store.ts`, `app/reader-backup.ts`, `app/notebook-store.ts`, `app/reader-notebook.ts`; `app/reader.ts`, `app/reader-shelf.ts`, `app/main.ts`, `app/formats.ts`.
- 84 birim ve paket testi, ana arayüz senaryoları, 60 okuyucu senaryosu, tip denetimi ve mobil paketleme geçti. Sentetik içerikle 320 px ve masaüstü görüntüleri gözle kontrol edildi (`.private/ui-1.4/`).
- İmzalı APK Android 15 emülatöründe 1.3.0 üzerine kuruldu. Çevrimdışı PDF, sayfa, favori, ayraç ve parçaya bağlı not korundu. Dokunarak Markdown vurgusu ve PDF metninden alıntı kaydedildi. Sistem dosya seçicisiyle alınan yedekte belge adı ve yolu yoktu. Silinen test vurgusu geri geldi, ikinci içe aktarma önizlemesinde yeni kayıt çıkmadı. Fiziksel telefon denenmedi.

## 1.3.0 (versionCode 5)

- Odaklı okuma: metne tek dokunuş çubukları gizler ve getirir. Çubukların yeri iç boşlukla tutulur; metin ve kaydırma konumu oynamaz. Escape ve Android geri sırası: panel, odak, belge. Sistem çubukları ve tarayıcı penceresi kalır.
- İçindekiler: PDF yer imleri, EPUB nav/NCX, DOCX/ODT başlık stilleri, Markdown/HTML başlıkları. Varsayılan liste okunan yerde biter; aynı sayfada yalnızca görüldüğü doğrulanan başlık gösterilir. Gezinme göz atma akışını kullanır. Sonraki başlığa kalan sayfa yalnızca veriden kesin çıkıyorsa yazılır.
- Kitaplık: ana ekrandan açılır. Son okunanlar, favoriler, listeler, isteğe bağlı çevrimdışı kopya. Yalnızca açılan belgeler; klasör taraması ve veri aktarma yok.
- Ana ekranda kitap seçme panelinin adı **Kitap seç** oldu; **Kitaplık** yeni belge ekranıdır. 320 px’te üst çubuk taşması giderildi.
- Kod: `app/reader-contents.ts`, `app/reader-outline.ts`, `app/reader-shelf.ts`, `app/reader-shelf.css`, `app/shelf-store.ts`; `app/reader.ts`, `app/main.ts`, `app/formats.ts`, `app/archives.ts`.
- 55 birim ve paket testi, 8 ana arayüz senaryosu, 50 okuyucu senaryosu ve mobil paketleme geçti. Sentetik belgelerle 320 px ve masaüstü görüntüleri gözle kontrol edildi (`.private/ui-1.3/`). İmzalı APK, Android 15 emülatöründe 1.2.1 üzerine kuruldu. PDF konumu, ayraç, not ve kayıtlı parça korundu. Favori, liste, yeniden başlatma sonrası çevrimdışı kopya, Markdown başlıkları, göz atma, odak ve Geri doğrulandı. Fiziksel cihazda denenmedi.

## 1.2.1 (versionCode 4)

Okuma ekranı sadeleştirildi; yeni özellik yok.

- Dosya işlemleri dosya adındaki belge menüsünde: başka dosya aç, konumu unut; PDF’de metin görünümü ve sayfa eşleme.
- **Aa** yalnızca görsel okuma ayarları.
- İki ayraç simgesi tek düğme oldu: işaretleme, not ve liste aynı panelde. İşaretlemek artık iki dokunuş.
- Kalıcı düğme sayısı çok sayfalı belgede 9’dan 8’e, tek sayfalıda 6’ya indi. Tek sayfada gezinme gizlenir.
- Paneller tek tek açılır. Escape veya Android geri açık paneli, sonraki basış belgeyi kapatır. Metne dokunmak yalnızca belge menüsü, Aa ve ayraç listesini kapatır; arama ve not açık kalır.
- Android geri düzeltmesi: ilk imzalı APK’da Android 15 emülatöründe geri, panel açıkken uygulamayı arka plana attı. Capacitor geri tuşunu web içeriğine iletmiyor. `DocumentsPlugin.kt` yalnız okuyucu açıkken `OnBackPressedCallback` ile devralıyor, `app/main.ts` bunu okuyucunun kapanışına bağlıyor.
- Kod: `app/reader-icons.ts`, `app/reader.ts`, `app/reader-notes.ts`, `app/index.html`, `app/reader.css`.
- 32 birim ve paket testi, 8 ana arayüz senaryosu, 39 okuyucu senaryosu (4’ü sadeleştirme, 1’i Android geri için yeni) ve mobil paketleme geçti. PDF ve tek sayfa Markdown 320 px ile masaüstünde gözle kontrol edildi. Android 15 emülatöründe imzalı APK ile dosya yöneticisinden açılan PDF’de ilk Geri menüyü, ikincisi belgeyi kapattı. Markdown notunda klavyeyi kapatınca metin korundu. 1.2.0’dan güncellemede PDF konumu ve ayraç korundu. Fiziksel cihazda denenmedi.

## 1.2.0 (versionCode 3)

- Spoiler korumalı belge araması: varsayılan olarak kaldığın sayfada biter, tüm belge yalnızca bilinçli seçimle. İptal edilebilir, en fazla 100 sonuç sayfası.
- Sayfa geçmişi ve göz atma: arama ve ayraç ziyareti gerçek konumu, kitap sayfasını ve müziği değiştirmez.
- Yerel notlu ayraçlar: not, karakter etiketi, parça, eşlenmiş PDF’de sahne bağlamı. 1.1.0 ayraçları aynen okunur. Konumu unutmak notları onaysız silmez.
- Yazı ailesi, satır aralığı ve metin genişliği ayarı.
- Kod: `app/reader-search.ts`, `app/reader-notes.ts`, `app/reader-store.ts`, `app/reader-text.ts`.
- 31 birim ve paket testi, 8 ana arayüz senaryosu, 34 okuyucu senaryosu geçti. İmzalı APK Android 15 emülatöründe denendi. PDF arama kapsamı, önizlemede not ve parça kaydı, tekrar açınca konum ve notların korunması, Markdown ve yazı ayarları doğrulandı. Fiziksel cihazda denenmedi.

## 1.1.0

- Yerel PDF, Markdown, EPUB, Office, CBZ, görsel ve metin okuyucusu. Android dosya seçimi ve Birlikte Aç, PC sürükle bırak ve Ctrl+O.
- Belgeye göre konum, ayraçlar, Türkçe sayfa içi arama, PDF metin görünümü, dört zemin ve isteğe bağlı sayfa eşlemesi.
- 26 birim ve paket testi, 8 ana arayüz senaryosu ve 21 okuyucu senaryosu geçti. Android 35 emülatöründe imzalı sürümle Markdown, PDF, dosya seçimi ve sayfa geçişi denendi.
- `npm run test:reader` okuyucu testlerini çalıştırır. [Sınırlar ve kullanım](READER.md). Fiziksel cihaz ve gerçek müzik hesabı akışı ayrıca doğrulanmalı.

## 1.0.0

- Sekiz kitap için 526 sahne ve 2.633 hikâye sayfası, 136 şarkı ve sekiz resimli tema.
- Windows üzerinde Spotifast ile otomatik oynatma, Spotify ve YouTube Music bağlantıları.
- Android üzerinde ilk açılışta Spotify bağlantısı, ayrıca App Remote, YouTube Music ve MYT.
- Ortak hız ve basılı sayfa ayarı. İsteğe bağlı sayfa başına 90 saniye.
- Genel pakette kişisel sohbet bağlantısı, kapak, PDF, sahne özeti veya müzik dosyası bulunmaz.

## Doğrulama

- `npm run check`, `npm test` ve `npm run test:ui`. Android için [derleme rehberi](ANDROID.md).
- Sürüm adayı 26 otomatik test ve 8 arayüz senaryosunu geçti. İmzalı APK Android 35 emülatöründe açıldı.
- Fiziksel cihazda Spotify yetkisi, şarkı geçişi ve kilit ekranı ayrıca denenmeli.
