# วิธีทำงานร่วมกันใน repo นี้ (ทีม Hand Match)

ทีม 3 คน: **มอส** แอปวัดมือ · **ไมร่า** โมเดลเมาส์ WLmouse Beast X V2 (medium) และ Beast X Mini V2 ·
**บุ้งกี๋** โมเดลเมาส์ Logitech G Pro X Superlight และ Razer Viper V3 Pro · งานถัดไปแบ่งตาม sprint ใน backlog

## เริ่มต้นครั้งแรก

1. สมัคร GitHub แล้วส่งชื่อผู้ใช้ให้มอส มอสจะเชิญเข้า repo (ต้องกดรับคำเชิญในอีเมลหรือที่ github.com/notifications ภายใน 7 วัน)
2. ติดตั้งโปรแกรมตามหน้าที่ (ด้านล่าง)
3. GitHub Desktop → File → Clone repository → เลือก `3towson/hand-match`
   (ชื่อเดิมถึง 27 ธ.ค. 2026 คือ `hand-measure` ใครโคลนไว้แล้วใช้โฟลเดอร์เดิมต่อได้ GitHub ส่งต่อให้เอง)

## ติดตั้งอะไรบ้าง (ตามหน้าที่)

| หน้าที่ | ติดตั้ง | ไม่ต้องติดตั้ง |
|---|---|---|
| ไมร่า, บุ้งกี๋ (โมเดลเมาส์) | [GitHub Desktop](https://desktop.github.com/), [Blender](https://www.blender.org/download/) | Python, Node, Playwright, pymobiledevice3, Sideloadly และเครื่องมือในโฟลเดอร์ `tools/` (เป็นของแอปวัดมือ) |
| มอส (แอปวัดมือ) | ตาม `docs/SETUP-notebook-TH.md` | |

## ถ้าใช้ AI ช่วยงาน (Claude Code, Cursor, Codex, Gemini ฯลฯ)

AI จะอ่าน `AGENTS.md` เอง (Claude Code อ่าน `CLAUDE.md` ด้วย) ในนั้นบอกให้ AI ถามก่อนว่ากำลังช่วยใคร
ข้อความเริ่มงานที่วางให้ AI ได้เลย (เปิด AI ในโฟลเดอร์ repo ที่ clone มา):

ไมร่า:

    ฉันคือไมร่า ทำโมเดล 3D เมาส์ WLmouse Beast X V2 (medium) และ Beast X Mini V2 ในโปรเจกต์นี้
    อ่าน AGENTS.md, CONTRIBUTING-TH.md และ models/README.md แล้วช่วยฉันเริ่มงานแรก:
    สลับไป branch myra แล้วอัปเดตจาก main, หาขนาดจากเว็บผู้ผลิตมากรอก
    models/mouse/beast-x-v2/spec.json พร้อมลิงก์ที่มา, แล้วแนะนำวิธีทำโมเดลที่เหมาะกับฉัน
    ให้ฉันดูก่อน commit และ push ทุกครั้ง ห้าม push เข้า main ตอบเป็นภาษาไทย

บุ้งกี๋:

    ฉันคือบุ้งกี๋ ทำโมเดล 3D เมาส์ Logitech G Pro X Superlight และ Razer Viper V3 Pro ในโปรเจกต์นี้
    อ่าน AGENTS.md, CONTRIBUTING-TH.md และ models/README.md แล้วช่วยฉันเริ่มงานแรก:
    สลับไป branch bungkie แล้วอัปเดตจาก main, หาขนาดจากเว็บผู้ผลิตมากรอก
    models/mouse/g-pro-x-superlight/spec.json พร้อมลิงก์ที่มา, แล้วแนะนำวิธีทำโมเดลที่เหมาะกับฉัน
    ให้ฉันดูก่อน commit และ push ทุกครั้ง ห้าม push เข้า main ตอบเป็นภาษาไทย

AI ช่วยหาข้อมูล เขียนสคริปต์ Blender ขึ้นรูปจากขนาด เช็กไฟล์ และเปิด PR ได้ แต่ตรวจตัวเลขที่ AI หามาเองทุกครั้ง
(เทียบกับเว็บผู้ผลิต) และห้ามส่งรูปมือหรือข้อมูลส่วนตัวของใครให้ AI

## กติกาหลัก

- **ห้าม push ตรงเข้า `main`** (ตั้งกฎไว้บน GitHub แล้ว) ทุกงานเข้า main ผ่าน **Pull Request (PR)** เท่านั้น
  เพราะทุกครั้งที่ main เปลี่ยน หน้าเว็บบน GitHub Pages จะเปลี่ยนทันที
- **ไมร่าและบุ้งกี๋มี branch ประจำตัว** ชื่อ `myra` และ `bungkie` ใช้ทำงานและอัปเดตงานตัวเองได้ตลอด commit และ push
  ได้บ่อยเท่าที่อยาก (ไม่ต้องรอให้เสร็จ) และไม่ต้องลบ branch หลังรวม
- **มอส (แอปวัดมือ)** ใช้ branch สั้นต่องาน ชื่อ `mos/รหัสงาน-คำอธิบาย` เช่น `mos/E2-02-mat-photo-test` (ทดสอบแอปทีละงาน)
- **ทำในโฟลเดอร์ของงานตัวเอง** (ตารางด้านล่าง) จะได้ไม่แก้ไฟล์ชนกัน

## ขั้นตอนของไมร่าและบุ้งกี๋ (branch ประจำตัว, GitHub Desktop)

1. **ครั้งแรก**: Fetch origin แล้วที่ Current branch เลือก `myra` (หรือ `bungkie`) จาก origin
2. **ก่อนเริ่มงานทุกวัน**: **Branch → Update from main** เพื่อรับงานล่าสุดของคนอื่น
3. ทำงาน commit เป็นช่วง ๆ (ข้อความบอกว่าทำอะไร ใส่รหัสงานถ้ามี เช่น `E3-01: ขึ้นรูปส่วนหัวเมาส์`) แล้ว **Push origin**
   งานที่ push แล้วทีมเห็นได้ทันทีใน branch ของคุณ ยังไม่เข้า main
4. **งานชิ้นไหนพร้อมรวม** (เช่น โมเดล 1 รุ่นผ่านเกณฑ์ขนาด): **Create Pull Request** จาก branch ของคุณเข้า `main`
   - หัวข้อขึ้นต้นด้วยรหัสงาน เช่น `E3-01: โมเดล Beast X V2`
   - คำอธิบาย: ทำอะไร เช็กยังไง ผลเทียบกับ **เกณฑ์รับงาน** (acceptance criteria ใน backlog)
5. คนรีวิว (มอส) ตรวจแล้วรวมด้วย **Create a merge commit** (ไม่ใช้ squash เพื่อให้ branch ประจำตัวใช้ต่อได้ไม่ชนกัน)
6. รวมแล้วทำงานต่อใน branch เดิมได้เลย (ทำข้อ 2 ก่อนเริ่มงานรอบใหม่)

## ขั้นตอนของมอส (branch สั้นต่องาน)

1. เลือก branch `main` แล้วกด **Fetch origin** / **Pull** ให้เป็นล่าสุด
2. **Branch → New branch** ตั้งชื่อตามกติกา (สร้างจาก main)
3. ทำงาน แล้ว commit เป็นช่วง ๆ ข้อความ commit บอกว่าทำอะไร
4. **Push origin** แล้วกด **Create Pull Request**
   - หัวข้อขึ้นต้นด้วยรหัสงาน เช่น `E3-01: โมเดล Beast X V2`
   - คำอธิบาย: ทำอะไร ทดสอบยังไง ผลเทียบกับ **เกณฑ์รับงาน** ของงานนั้น (คอลัมน์ acceptance criteria ใน backlog)
5. ขอคนในทีมรีวิว 1 คน (งานโค้ด มอสให้ Hermes ช่วยตรวจได้)
6. แก้ตามที่รีวิว แล้วรวมด้วย **Squash and merge** จากนั้นลบ branch (branch `mos/...` เท่านั้น)
7. ถ้า main เปลี่ยนระหว่างที่ยังทำอยู่: **Branch → Update from main**

## โฟลเดอร์ของใคร

| โฟลเดอร์ | งาน | คน |
|---|---|---|
| `models/mouse/beast-x-v2/`, `models/mouse/beast-x-mini-v2/` | โมเดลเมาส์ WLmouse | ไมร่า |
| `models/mouse/g-pro-x-superlight/`, `models/mouse/viper-v3-pro/` | โมเดลเมาส์ Logitech, Razer | บุ้งกี๋ |
| `ios/`, `web/`, `tools/`, `mat/` | แอปวัดมือ โค้ดวัด แผ่นวัด | มอส |
| `planning/` | BRIEF และ Product Backlog | ทั้งทีม (มอสทำ backlog) |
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
- ดูและอัปเดตสถานะงานที่บอร์ดของทีม: https://github.com/users/3towson/projects/2 (เห็นเฉพาะคนที่มอสเชิญ)
- หยิบงานตาม sprint ปัจจุบัน ใช้รหัสงาน (เช่น E3-01) ในชื่อ branch และหัวข้อ PR
- งานเสร็จเมื่อผ่าน Definition of Done ในชีต DoD (เช่น ผ่านเกณฑ์รับงาน ไม่มีข้อมูลส่วนตัวใน repo)

## AI ของทีม

มอสใช้ Claude Code เขียนโค้ดแอป และ Hermes (ใช้เครดิตที่อาจารย์ให้ มีจำกัด อยู่บนเครื่องมอส) ตรวจโค้ดและช่วยทำ Product Backlog
อยากให้ Hermes ช่วยรีวิว PR ไหน บอกมอสพร้อมชื่อ branch
