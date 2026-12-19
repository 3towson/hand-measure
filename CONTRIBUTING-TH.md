# วิธีทำงานร่วมกันใน repo นี้ (ทีม Hand × Mouse Fit)

ทีม 3 คน: **มอส** แอปวัดมือ · **ไมร่า** โมเดลเมาส์ WLmouse Beast X V2 (medium) และ Beast X Mini V2 ·
**บุ้งกี๋** โมเดลเมาส์ Logitech G Pro X Superlight และ Razer Viper V3 Pro · งานถัดไปแบ่งตาม sprint ใน backlog

## เริ่มต้นครั้งแรก

1. สมัคร GitHub แล้วส่งชื่อผู้ใช้ให้มอส มอสจะเชิญเข้า repo (ต้องกดรับคำเชิญในอีเมลหรือที่ github.com/notifications)
2. ติดตั้ง [GitHub Desktop](https://desktop.github.com/) (ง่ายสุด ไม่ต้องพิมพ์คำสั่ง) และ Blender สำหรับคนทำโมเดล
3. GitHub Desktop → File → Clone repository → เลือก `3towson/hand-measure`

## กติกาหลัก

- **ห้าม push ตรงเข้า `main`** (ตั้งกฎไว้บน GitHub แล้ว) ทุกงานเข้า main ผ่าน **Pull Request (PR)** เท่านั้น
  เพราะทุกครั้งที่ main เปลี่ยน หน้าเว็บบน GitHub Pages จะเปลี่ยนทันที
- **1 งานใน backlog = 1 branch** ชื่อ `ชื่อ/รหัสงาน-คำอธิบาย` ภาษาอังกฤษตัวเล็ก คั่นด้วยขีดกลาง เช่น
  `myra/E3-01-beast-x-v2`, `bungkee/E3-03-g-pro-superlight`, `mos/E2-02-mat-photo-test`
- **branch อายุสั้น**: ทำเสร็จเปิด PR ภายในไม่กี่วัน งานใหญ่ให้แตกเป็นหลาย PR ที่แต่ละอันรวมได้เลย
- **ทำในโฟลเดอร์ของงานตัวเอง** (ตารางด้านล่าง) จะได้ไม่แก้ไฟล์ชนกัน

## ขั้นตอนทุกงาน (GitHub Desktop)

1. เลือก branch `main` แล้วกด **Fetch origin** / **Pull** ให้เป็นล่าสุด
2. **Branch → New branch** ตั้งชื่อตามกติกา (สร้างจาก main)
3. ทำงาน แล้ว commit เป็นช่วง ๆ ข้อความ commit บอกว่าทำอะไร
4. **Push origin** แล้วกด **Create Pull Request**
   - หัวข้อขึ้นต้นด้วยรหัสงาน เช่น `E3-01: โมเดล Beast X V2`
   - คำอธิบาย: ทำอะไร ทดสอบยังไง ผลเทียบกับ **เกณฑ์รับงาน** ของงานนั้น (คอลัมน์ acceptance criteria ใน backlog)
5. ขอคนในทีมรีวิว 1 คน (งานโค้ด มอสให้ Hermes ช่วยตรวจได้)
6. แก้ตามที่รีวิว แล้วรวมด้วย **Squash and merge** จากนั้นลบ branch
7. ถ้า main เปลี่ยนระหว่างที่ยังทำอยู่: **Branch → Update from main**

## โฟลเดอร์ของใคร

| โฟลเดอร์ | งาน | คน |
|---|---|---|
| `models/mouse/beast-x-v2/`, `models/mouse/beast-x-mini-v2/` | โมเดลเมาส์ WLmouse | ไมร่า |
| `models/mouse/g-pro-x-superlight/`, `models/mouse/viper-v3-pro/` | โมเดลเมาส์ Logitech, Razer | บุ้งกี๋ |
| `ios/`, `web/`, `tools/`, `mat/` | แอปวัดมือ โค้ดวัด แผ่นวัด | มอส |
| `planning/` | Product Backlog และ bot วางแผน | ทั้งทีม (มอสรัน bot) |
| มือ 3D, ท่าจับ, หน้าแสดงผล | ตั้งโฟลเดอร์เมื่อเริ่มงานนั้น | ตาม sprint |

## โมเดลเมาส์ 3D

อ่านกติกาเต็มใน `models/README.md` สรุปสั้น ๆ:
- commit ไฟล์ `model.glb` ที่ export แล้ว + `spec.json` (ขนาดจากผู้ผลิต) ในโฟลเดอร์รุ่นของตัวเอง
- ไฟล์งาน `.blend` เก็บใน Google Drive ของทีม (repo ไม่รับไฟล์ `.blend`) · ไฟล์ละไม่เกินราว 20 MB (GitHub รับไม่เกิน 100 MB)
- ทำแค่รูปทรง **ไม่ใส่โลโก้หรือลายของแบรนด์** (repo เปิดสาธารณะ)
- เช็กขนาดโมเดลกับสเปกผู้ผลิตให้ห่างไม่เกิน 1 มม. แล้วเขียนผลใน PR

## ห้าม commit เด็ดขาด

- รูปมือ ไฟล์สแกน หรือค่าที่วัดจากมือคนจริง (โฟลเดอร์ `scans/` ถูกตั้งให้ git ไม่สนใจอยู่แล้ว)
- รหัสผ่าน API key หรือ token ทุกชนิด
- ไฟล์ใหญ่เกิน 100 MB

## Backlog และ sprint

- Product Backlog อยู่ใน `planning/` (ไฟล์ `Product Backlog.xlsx` สำหรับ PM / Scrum Master)
- หยิบงานตาม sprint ปัจจุบัน ใช้รหัสงาน (เช่น E3-01) ในชื่อ branch และหัวข้อ PR
- งานเสร็จเมื่อผ่าน Definition of Done ในชีต DoD (เช่น ผ่านเกณฑ์รับงาน ไม่มีข้อมูลส่วนตัวใน repo)

## AI ช่วยงาน

มอสใช้ Claude Code เขียนโค้ด และ Hermes (ใช้เครดิตที่อาจารย์ให้ มีจำกัด) ตรวจโค้ดและรัน bot วางแผน
ถ้าใช้ AI ตัวอื่นช่วยงานเอง ห้ามส่งรูปมือหรือข้อมูลส่วนตัวของใครให้ AI
