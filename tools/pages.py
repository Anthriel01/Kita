from pathlib import Path
import json, pymupdf
root = Path(__file__).resolve().parents[1]
books = []
cache = root/'.private'
cache.mkdir(exist_ok=True)
for id,(start,end,tr,prefix) in enumerate([
 (6,252,'Son Dilek','The Last Wish'),(4,345,'Kader Kılıcı','Sword'),
 (5,272,'Elflerin Kanı','Blood'),(4,294,'Nefret Çağı','Time'),
 (4,292,'Ateşle İmtihan','Baptism'),(5,380,'Kırlangıç Kulesi','The Tower'),
 (7,512,'Gölün Hanımı','The Lady'),(9,322,'Fırtına Mevsimi','Season')
],1):
    path, = (root/'witcher-books').glob(prefix+'*.pdf')
    doc = pymupdf.open(path)
    covers = root/'assets/covers'
    covers.mkdir(parents=True,exist_ok=True)
    doc[0].get_pixmap(matrix=pymupdf.Matrix(480/doc[0].rect.width,480/doc[0].rect.width)).save(str(covers/f'{id}.jpg'),jpg_quality=88)
    toc = [[n,title.strip(),p] for n,title,p in doc.get_toc() if start<=p<=end]
    books.append(dict(id=id,title=tr,file=path.name,pages=len(doc),start=start,end=end,toc=toc))
    with (cache/f'{id}.txt').open('w', encoding='utf8') as full,(cache/f'{id}-scan.txt').open('w', encoding='utf8') as short:
        for i in range(start,end+1):
            s = ' '.join(doc[i-1].get_text().split())
            print(i,s,sep='|',file=full)
            print(i,' … '.join([s[:82],s[len(s)//2:len(s)//2+96],s[-70:]]) if len(s)>260 else s,sep='|',file=short)
(root/'assets/books.json').write_text(json.dumps(books,ensure_ascii=False,indent=1),encoding='utf8')