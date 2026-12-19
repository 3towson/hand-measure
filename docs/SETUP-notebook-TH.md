# ตั้งค่าโน้ตบุ๊กสำหรับทำแอป "วัดมือ" ต่อ

> อัปเดต 2026-12-16 · ใช้กับโน้ตบุ๊ก Windows ที่ยังไม่มีอะไรติดตั้ง
> ครอบคลุมตั้งแต่ติดตั้งโปรแกรม ดึงโค้ด ติดตั้งแอปลง iPhone สแกนมือ ไปจนถึงให้ Claude Code ทำงานต่อบนโน้ตบุ๊ก

## ภาพรวม: อะไรอยู่ที่ไหน

| ที่ | ทำอะไร |
|---|---|
| GitHub `3towson/hand-measure` branch `main` | เก็บโค้ดทั้งหมด และสร้างไฟล์แอป (`HandMeasure.ipa`) ให้อัตโนมัติ เพราะต้องใช้ Mac ซึ่งเราไม่มี |
| โน้ตบุ๊ก | แก้โค้ด ทดสอบสูตรคำนวณกับไฟล์สแกน และติดตั้งแอปลง iPhone ด้วย Sideloadly |
| iPhone 13 Pro | สแกนมือด้วยแอป "วัดมือ" แล้วส่งไฟล์สแกนมาที่โน้ตบุ๊ก |

**ต้องมี:** โน้ตบุ๊ก Windows 10/11, iPhone รุ่น Pro ที่มี LiDAR พร้อมสายชาร์จที่ส่งข้อมูลได้, บัญชี GitHub `3towson`, Apple ID, บัญชี Claude แบบเสียเงิน (สำหรับ Claude Code)

---

## 1. ติดตั้งโปรแกรม (ทำครั้งเดียว)

เปิด **PowerShell** (กด Start พิมพ์ PowerShell) แล้ววางทีละบรรทัด:

```powershell
winget install --id Git.Git -e
winget install --id GitHub.cli -e
winget install --id Python.Python.3.12 -e
```

ปิด PowerShell แล้วเปิดใหม่ทุกครั้งหลังติดตั้ง จะได้รู้จักคำสั่งใหม่

| โปรแกรม | ใช้ทำอะไร | ติดตั้งยังไง |
|---|---|---|
| Git | ดึงและส่งโค้ดขึ้น GitHub (Claude Code ก็ใช้) | คำสั่งข้างบน |
| GitHub CLI (`gh`) | ล็อกอิน GitHub และดาวน์โหลดไฟล์แอปด้วยคำสั่งเดียว | คำสั่งข้างบน |
| Python 3.12 | รันสคริปต์สร้างและทดสอบสูตรคำนวณ | คำสั่งข้างบน |
| iTunes | ให้ Windows คุยกับ iPhone ได้ | **ต้องเป็นเวอร์ชันจากเว็บ Apple** apple.com/itunes/download/win64 ห้ามใช้จาก Microsoft Store |
| iCloud | Sideloadly ใช้ร่วมกับ iTunes | ลิงก์ "iCloud web Apple download" บนหน้า sideloadly.io ห้ามใช้จาก Microsoft Store |
| Sideloadly | ติดตั้งไฟล์แอปลง iPhone ด้วย Apple ID ฟรี | sideloadly.io → Windows 64-bit |
| Claude Code | ให้ Claude แก้โค้ดในโฟลเดอร์งานบนโน้ตบุ๊ก | ดูข้อ 8 |

ถ้ามี iTunes หรือ iCloud จาก Microsoft Store อยู่แล้ว ให้ถอนออกก่อน แล้วค่อยลงเวอร์ชันจากเว็บ Apple

### ตั้งชื่อผู้ commit และล็อกอิน GitHub

```powershell
git config --global user.name "ชื่อของคุณ"
git config --global user.email "อีเมล noreply ของ GitHub"
gh auth login
```

**อีเมลต้องเป็นแบบ noreply:** repo นี้เป็นสาธารณะ อีเมลที่ตั้งตรงนี้จะติดไปกับทุก commit และใครก็เห็นได้ หาอีเมลนี้ได้ที่ github.com → Settings → Emails → ติ๊ก **Keep my email addresses private** แล้วคัดลอกอีเมลแบบ `ตัวเลข+3towson@users.noreply.github.com` ที่หน้านั้นแสดง ติ๊ก **Block command line pushes that expose my email** ด้วย GitHub จะได้ปฏิเสธ push ที่ใช้อีเมลจริง

`gh auth login` ให้เลือก **GitHub.com → HTTPS → Yes (Authenticate Git) → Login with a web browser** แล้วกดยืนยันในเบราว์เซอร์เอง

---

## 2. ดึงโค้ดลงโน้ตบุ๊ก

```powershell
cd $HOME\Documents
git clone https://github.com/3towson/hand-measure.git
cd hand-measure
py -m pip install playwright
py -m playwright install chromium
```

โฟลเดอร์งานคือ `%USERPROFILE%\Documents\hand-measure` ทุกคำสั่งหลังจากนี้ให้รันในโฟลเดอร์นี้

**ถ้าเคย clone ไว้ก่อน 2026-12-16 และยังอยู่ที่ branch `ios-app`:** branch หลักย้ายไปเป็น `main` แล้ว ถ้ามีงานที่ยังไม่ได้ push ให้ commit และ push ก่อน แล้วรัน

```powershell
git fetch origin
git switch main
git pull
```

ดูว่าอยู่ branch ไหนด้วย `git branch --show-current` ต้องขึ้น `main`

**ระวัง: โน้ตบุ๊กเครื่องนี้มีโฟลเดอร์ Documents สองที่** เพราะเปิด OneDrive ไว้
- Documents ที่เห็นใน File Explorer คือ `OneDrive\Documents` ซึ่ง sync ขึ้นคลาวด์
- คู่มือนี้ใช้ `%USERPROFILE%\Documents` (ใน PowerShell คือ `$HOME\Documents`) ซึ่งอยู่**นอก** OneDrive ตั้งใจเก็บไว้ที่นี่ เพราะไฟล์สแกนเป็นรูปมือจริง ไม่ควรขึ้นคลาวด์ และ OneDrive มักทำให้ git มีปัญหา

เวลาต้องเปิดโฟลเดอร์นี้ใน File Explorer หรือในหน้าต่างเลือกไฟล์ (เช่นใน Sideloadly) ให้พิมพ์ `%USERPROFILE%\Documents` ในช่อง address ด้านบนแล้วกด Enter หรือพิมพ์ `explorer .` ใน PowerShell ที่อยู่ในโฟลเดอร์งาน **อย่ากดเข้า Documents จากแถบด้านซ้าย** เพราะจะไปเจอโฟลเดอร์ของ OneDrive

| ไฟล์/โฟลเดอร์ | คืออะไร |
|---|---|
| `web/measure.js` | สูตรคำนวณทั้งหมด ใช้ร่วมกันทั้งแอปและหน้าเว็บ |
| `index.html`, `web/` | หน้าเว็บ LiDAR (`web/stray.js` อ่านไฟล์ Stray Scanner, `web/style.css` หน้าตา) และส่วนที่แอปใช้อ่านสแกน (`web/engine_main.js`) |
| `ios/` | โค้ดแอป iPhone (Swift) |
| `tools/` | สคริปต์สร้างและทดสอบสูตรคำนวณ |
| `scans/` | ไฟล์สแกนของคุณ **ไม่ถูกส่งขึ้น GitHub** เพราะเป็นรูปมือจริงและ repo เป็นสาธารณะ |
| `ipa/` | ไฟล์แอปที่ดาวน์โหลดในข้อ 3 **ไม่ถูกส่งขึ้น GitHub** |
| `CLAUDE.md` | บันทึกสำหรับ Claude Code: โครงสร้าง วิธีทำงาน สถานะล่าสุด |

---

## 3. ดาวน์โหลดไฟล์แอปเวอร์ชันล่าสุด

GitHub จะสร้างไฟล์แอปให้ภายในราว 1 นาทีทุกครั้งที่มีการแก้โค้ดในโฟลเดอร์ `ios/`

```powershell
gh run list -w "Build iOS app" -b main -L 3
```

ดูบรรทัดบนสุด:
- `completed success` ดาวน์โหลดได้เลย
- `in_progress` หรือ `queued` รอให้เสร็จก่อน
- `completed failure` แปลว่าสร้างไม่ผ่าน ดูวิธีหาข้อผิดพลาดท้ายข้อ 7 ถ้าดาวน์โหลดตอนนี้จะได้เวอร์ชันก่อนหน้า ไม่ใช่โค้ดล่าสุด

ดาวน์โหลดจากรันล่าสุดที่สร้างผ่าน:

```powershell
$id = gh run list -w "Build iOS app" -b main -s success -L 1 --json databaseId -q ".[0].databaseId"
Remove-Item -Recurse -Force ipa -ErrorAction SilentlyContinue
gh run download $id -n HandMeasure-ipa -D ipa
```

จะได้ไฟล์ `%USERPROFILE%\Documents\hand-measure\ipa\HandMeasure.ipa` โฟลเดอร์ `ipa` ไม่ถูกส่งขึ้น GitHub เพราะ `.gitignore` กันไว้แล้ว อย่าลบบรรทัดนั้น

(อีกทาง: github.com/3towson/hand-measure → Actions → Build iOS app อันล่าสุดที่มีเครื่องหมายถูกสีเขียว → Artifacts → HandMeasure-ipa แล้วแตก zip ไว้ที่ `%USERPROFILE%\Documents\hand-measure\ipa`)

---

## 4. ติดตั้งแอปลง iPhone

1. ต่อ iPhone กับโน้ตบุ๊กด้วยสาย แล้วปลดล็อกจอ ถ้าขึ้น "เชื่อถือคอมพิวเตอร์นี้ไหม" กด **เชื่อถือ** แล้วใส่รหัสเครื่อง
2. เปิด iTunes ครั้งแรก รอจนเห็นรูป iPhone ด้านบน เพื่อเช็กว่าโน้ตบุ๊กเห็นเครื่องแล้ว จากนั้นปิด iTunes ได้
3. เปิด **Sideloadly** → ช่อง iDevice ต้องขึ้นชื่อ iPhone
4. กดรูป **IPA** พิมพ์ `%USERPROFILE%\Documents\hand-measure\ipa` ในช่อง address ด้านบนของหน้าต่างเลือกไฟล์ กด Enter แล้วเลือก `HandMeasure.ipa`
5. ช่อง **Apple ID** ใส่อีเมล Apple ID แล้วกด **Start**
6. ใส่รหัสผ่าน Apple ID เอง ถ้ามีรหัส 6 หลักเด้งที่ iPhone ให้ใส่ตามนั้น
7. รอจนขึ้น **Done** (กดปุ่ม ⇅ มุมขวาล่างของ Sideloadly เพื่อดูขั้นตอน)

**บน iPhone** ถ้าเปิดแอปแล้วขึ้น "นักพัฒนาที่ไม่ได้รับความเชื่อถือ":
ตั้งค่า → ทั่วไป → การจัดการ VPN และอุปกรณ์ → แตะ Apple ID ของคุณ → **เชื่อถือ**
โหมดนักพัฒนาเปิดไว้แล้วตั้งแต่ครั้งก่อน ไม่ต้องทำซ้ำ (ถ้าเคยปิด: ตั้งค่า → ความเป็นส่วนตัวและความปลอดภัย → โหมดนักพัฒนา → เปิด → รีสตาร์ต)

**ทุก 7 วัน แอปจะเปิดไม่ขึ้น** เพราะใช้ Apple ID ฟรี ให้ทำข้อ 4 ซ้ำ (ใช้ไฟล์ .ipa เดิมก็ได้) ไฟล์สแกนเก่าในแอปยังอยู่

---

## 5. สแกนมือบน iPhone

1. **โต๊ะ:** วางมือบนโต๊ะแข็งที่แบนราบ ปูผ้าหรือแผ่นรองเมาส์สีเข้มที่ไม่มันวาว อย่าวางบนที่นอนหรือผ้าห่ม
2. **แสง:** เปิดไฟห้องให้สว่าง หรือกดปุ่มไฟฉายในแอป ในที่มืดแอปมักหารอยพับข้อมือไม่เจอ
3. **ท่ามือ:** เลือก **หงายมือ** ในหน้าแรก วางมือขวาราบ ฝ่ามือขึ้น เหยียดนิ้วตรง นิ้วห่างกันนิดเดียวพอไม่ติดกัน **อย่ากางกว้าง** (กางนิ้วมากความกว้างมือจะเกินจริง แอปจะเตือนและไม่เก็บภาพเมื่อกางเกิน 60°) ถ้าวางหลังมือขึ้น แอปจะเตือนให้หงายมือ
4. **กล้อง:** ถือ iPhone ด้วยมือซ้าย สูงจากมือ 30–40 ซม. ให้เห็นทั้งมือ ข้อมือ และแขนช่วงสั้น ๆ
5. **ถ่ายกรอบมือ:** ถือมือถือตรงเหนือมือ รอจนขึ้น "พร้อมแล้ว กด ถ่ายกรอบมือ" แล้วกด (ปุ่มอยู่มุมซ้ายล่าง) แอปจะวาดกรอบตามขอบมือ ถ้าไม่ตรงกด **ถ่ายใหม่**
6. **เริ่มสแกน (3 รอบ):** วางแขนท่อนล่างราบบนโต๊ะแนวเดียวกับมือ ข้อมือตรง ไม่พาดขอบแผ่นรองเมาส์ กด **เริ่มสแกน** แล้วถือนิ่ง ๆ ตรงเหนือมือ ให้มืออยู่ในกรอบ แอปเก็บเฉพาะภาพที่ถือตรง (เอียงไม่เกิน 8°) สั่นเบา ๆ ทุกภาพ ครบ 12 ภาพคือจบ 1 รอบ (สั่นแรงหนึ่งครั้ง) จากนั้น**ยกมือขึ้นแล้ววางลงใหม่ให้ตรงกรอบ** แล้วกด **สแกนรอบ 2** ทำจนครบ 3 รอบ ผลที่ได้คือค่าเฉลี่ยของ 3 รอบ (ดูค่าแต่ละรอบได้ใต้ตาราง) ถ้าจะจบก่อน กด **จบที่ n รอบ** ระหว่างรอบมือต้องนิ่ง อย่าพลิกมือ ถ้ามืดเกินแอปจะเปิดไฟฉายให้
7. **ดูผล:** เมื่อเสร็จแอปจะแสดงตาราง ใส่ค่าที่วัดด้วยสายวัดในช่องข้าง ๆ เพื่อดูความคลาดได้
8. **ถ้าช่องความยาวมือเป็น "—":** แปลว่าหารอยพับข้อมือไม่เจอ ให้สแกนใหม่ในที่สว่างกว่าเดิม ถ้าสแกนแบบคว่ำมือ ช่องนี้จะเป็น "—" เสมอ เพราะไม่เห็นรอยพับข้อมือ
9. **ทดลองวัดความหนานิ้วด้วยกล้องหน้า:** หน้าแรก → ทดลอง → ความหนานิ้วด้วยกล้องหน้า หงายมือขวาบนโต๊ะ กด **เริ่ม** แล้วคว่ำหน้าจอลง ถือโทรศัพท์ให้กล้องหน้า (ขอบบนจอ) อยู่เหนือกลางฝ่ามือ สูงราว 25–30 ซม. ฟังเสียงบอก ครบ 30 ภาพเครื่องจะพูดว่า "เสร็จแล้ว" ยังไม่แสดงผลในแอป ไฟล์อยู่ใน Files → วัดมือ → FrontScans ดึงมาคอมด้วย `MSYS_NO_PATHCONV=1 pymobiledevice3 apps pull --documents com.threetowson.handmeasure.H2U99YFYXU /Documents/FrontScans scans/front` (ใน Git Bash) แล้ว `python tools/front_depth.py scans/front/FrontScans/<วันที่>`

---

## 6. ส่งไฟล์สแกนมาที่โน้ตบุ๊ก

1. ในหน้าผลของแอป กดปุ่มแชร์มุมขวาบน จะได้ไฟล์ `scan-วันที่.zip`
   (สแกนเก่าดูได้ในแอป Files → On My iPhone → วัดมือ → Scans)
2. ส่งไฟล์ zip มาที่โน้ตบุ๊กด้วยช่องทางที่สะดวก เช่น LINE Keep, อีเมลถึงตัวเอง, Google Drive หรือ OneDrive
3. บนโน้ตบุ๊ก วาง zip ไว้ใน `%USERPROFILE%\Documents\hand-measure\scans\` แล้วคลิกขวา → **Extract All**
4. ทดสอบสูตรคำนวณกับสแกนนั้น:

```powershell
py tools\test_engine.py scans\scan-2026-12-15_02-44-10
```

(ชื่อโฟลเดอร์เปลี่ยนตามไฟล์ที่แตกออกมา) จะได้ตัวเลขเดียวกับที่แอปแสดง พร้อมความยาวมือจากรอยพับของแต่ละภาพ

**ห้ามส่งโฟลเดอร์ `scans` ขึ้น GitHub** ไฟล์ `.gitignore` กันไว้แล้ว อย่าลบบรรทัดนั้น

---

## 7. รอบการแก้โค้ด

1. แก้สูตรคำนวณใน `web\measure.js` แล้วรัน `py tools\make_engine.py` เพื่อสร้างไฟล์คำนวณของแอปใหม่
2. ทดสอบกับทุกสแกนใน `scans\` ด้วย `py tools\test_engine.py ...` แล้วเทียบตัวเลขก่อนและหลังแก้
3. ส่งโค้ดขึ้น GitHub:

```powershell
git add -A
git status
```

เช็กรายชื่อไฟล์ที่ `git status` แสดง ต้องไม่มีไฟล์ใน `scans\` และไม่มีไฟล์ `.ipa` ถ้ามี ให้เอาออกด้วย `git restore --staged <ชื่อไฟล์>` ก่อน แล้วค่อย:

```powershell
git commit -m "อธิบายสั้น ๆ ว่าแก้อะไร"
git push
```

4. รอ GitHub สร้างไฟล์แอปราว 1 นาที แล้วทำข้อ 3 และข้อ 4 อีกครั้ง

ถ้าแก้โค้ด Swift แล้ว GitHub สร้างไม่ผ่าน ให้ดูข้อผิดพลาดด้วย `gh run view <เลขรัน> --log-failed`

---

## 8. ให้ Claude Code ทำงานต่อบนโน้ตบุ๊ก

ติดตั้ง (PowerShell):

```powershell
irm https://claude.ai/install.ps1 | iex
```

ปิดแล้วเปิด PowerShell ใหม่ ตรวจด้วย `claude --version` แล้วเริ่มใช้งาน:

```powershell
cd $HOME\Documents\hand-measure
claude
```

ครั้งแรกจะให้ล็อกอินด้วยบัญชี Claude (ทำเองในเบราว์เซอร์) หรือใช้แท็บ **Code** ในแอป Claude บนเดสก์ท็อปแล้วเลือกโฟลเดอร์ `%USERPROFILE%\Documents\hand-measure` ก็ได้

- **Claude Code ทำได้:** อ่าน `CLAUDE.md` เองทุกครั้งที่เริ่ม แก้โค้ด รันสคริปต์ทดสอบ ส่งโค้ดขึ้น GitHub ดูผลการสร้างแอป และดาวน์โหลดไฟล์ .ipa
- **คุณต้องทำเอง:** สแกนมือ ส่งไฟล์สแกนเข้า `scans\` กด Start ใน Sideloadly และใส่รหัส Apple ID / GitHub
- **เริ่มเรื่องใหม่ให้เริ่มรอบใหม่:** พิมพ์ `/clear` หรือเปิด `claude` ใหม่ แต่ละรอบจะสั้นและแม่นกว่าแชตยาว ๆ ส่วนสิ่งที่ต้องจำข้ามรอบให้บอก Claude ให้เขียนลง `CLAUDE.md`

ตัวอย่างคำสั่งแรก:

> อ่าน CLAUDE.md แล้วทดสอบทุกสแกนใน scans\ บอกผลเป็นตาราง เทียบกับค่าจากสายวัดใน scans\tape.txt

---

## 9. แก้ปัญหาที่เจอบ่อย

| อาการ | ลองทำ |
|---|---|
| Sideloadly ไม่เห็น iPhone | ปลดล็อกจอ, กดเชื่อถือคอมพิวเตอร์, เปลี่ยนสายหรือพอร์ต USB, เปิด iTunes ดูว่าเห็นเครื่องไหม, เช็กว่า iTunes/iCloud เป็นเวอร์ชันจากเว็บ Apple แล้วรีสตาร์ตโน้ตบุ๊ก |
| iTunes ก็ไม่เห็น iPhone | ไดรเวอร์ USB ของ Apple ยังไม่ลง: ลง iTunes จากเว็บ Apple ใหม่ หรือลงไดรเวอร์ Apple Mobile Device USB แบบเดียวกับที่ทำบนคอมตั้งโต๊ะ |
| เปิดแอปแล้วขึ้น "นักพัฒนาที่ไม่ได้รับความเชื่อถือ" | ทำตามข้อ 4 ส่วน "บน iPhone" |
| แอปเปิดไม่ขึ้นหลังผ่านไป 7 วัน | ติดตั้งใหม่ตามข้อ 4 |
| `claude`, `gh` หรือ `py` ไม่รู้จัก | ปิดแล้วเปิด PowerShell ใหม่ ถ้ายังไม่ได้ให้รีสตาร์ตโน้ตบุ๊ก |
| `gh run download` ไม่เจอไฟล์ | ยังไม่มีรันที่สร้างผ่านเลย หรือรันคำสั่งนอกโฟลเดอร์ `hand-measure` ดูด้วย `gh run list -w "Build iOS app" -b main -L 3` |
| ลงแอปใหม่แล้วแต่ไม่มีสิ่งที่เพิ่งแก้ | รันล่าสุดยังไม่เสร็จหรือสร้างไม่ผ่าน ข้อ 3 จึงโหลดเวอร์ชันก่อนหน้ามา ให้รอจนเสร็จหรือแก้จนสร้างผ่าน แล้วทำข้อ 3 ใหม่ |
| ทดสอบแล้วขึ้น `no manifest.json` | ชี้ไปที่โฟลเดอร์ที่แตก zip แล้ว ไม่ใช่ไฟล์ .zip |
| หาโฟลเดอร์ `hand-measure` ใน File Explorer ไม่เจอ | กำลังดูใน Documents ของ OneDrive ให้พิมพ์ `%USERPROFILE%\Documents` ในช่อง address แล้วกด Enter (ดูข้อ 2) |

---

## 10. ทำงานสลับคอมกับโน้ตบุ๊ก

สองเครื่องไม่ได้ต่อกันตรง ๆ งานส่งถึงกันผ่าน GitHub เท่านั้น

| อะไร | ข้ามเครื่องเองไหม | ทำยังไง |
|---|---|---|
| โค้ด, คู่มือ, `CLAUDE.md` | ได้ ผ่าน GitHub | push จากเครื่องหนึ่ง แล้ว pull ที่อีกเครื่อง |
| ไฟล์แอปใน `ipa\` | ไม่ได้ แต่โหลดใหม่ได้ | ทำข้อ 3 ที่เครื่องนั้น |
| ไฟล์สแกนและค่าสายวัดใน `scans\` | ไม่ได้ (ตั้งใจ เพราะเป็นข้อมูลมือจริง) | โหลด zip จาก LINE Keep หรือ Drive มาแตกใน `scans\` และคัดลอก `scans\tape.txt` ไปด้วย |
| memory และประวัติแชตของ Claude | ไม่ได้ แต่ละเครื่องแยกกัน | เรื่องที่อยากให้อีกเครื่องรู้ ให้ Claude เขียนลง `CLAUDE.md` แล้ว push ยกเว้นค่าที่วัดจากมือจริง |

**ทำทุกครั้ง:**
1. เริ่มงาน: รัน `git pull` ในโฟลเดอร์ `hand-measure` (หรือบอก Claude ให้ pull)
2. เลิกงาน: บอก Claude ว่า "commit แล้ว push"

ถ้าลืม push แล้วไปแก้ไฟล์เดียวกันที่อีกเครื่อง โค้ดสองเวอร์ชันจะชนกัน (conflict) ถ้าเจอ ให้ Claude ช่วยรวม

**ค่าสายวัด** เก็บใน `scans\tape.txt` หนึ่งบรรทัดต่อหนึ่งค่า: วันที่, ชื่อค่าแบบเดียวกับ `result.txt` ของแอป (เช่น `hand_length`), ค่าเป็น มม. และวิธีวัด ไฟล์นี้อยู่ใน `scans\` จึงไม่ขึ้น GitHub

---

## 11. Hermes (ตัวตรวจโค้ดและ bot วางแผน) บนอีกเครื่อง

Hermes ไม่ซิงก์ข้ามเครื่อง: แอป, provider, คีย์ของอาจารย์, โปรเจกต์ และประวัติ session อยู่ในเครื่องที่ตั้งเท่านั้น
ส่วนผลงาน (ผลรีวิวใน `reviews/`, backlog ใน `planning/out/`) อยู่ใน branch `hermes/review` บน GitHub ใช้ร่วมกันได้

ตั้งครั้งเดียวต่อเครื่อง:

1. ติดตั้ง **Hermes Agent** จาก Microsoft Store
2. Edit models → Add provider: ชื่อ `Aj.Plenoi-group`, Base URL `https://openrouter.ai/api/v1`, API key ของอาจารย์
   (**ใส่เอง** ห้ามส่งในแชท ห้ามใส่ในไฟล์ใน repo), โมเดล `openai/gpt-6-luna`, `deepseek/deepseek-v4.1-flash-1017`,
   `z-ai/glm-5.3-flash`, `tencent/hy4-flash`, `nvidia/nemotron-3.5-super-vl:free` (คีย์เดียวกันสองเครื่องใช้เครดิตก้อนเดียวกัน)
3. ปิดการ "ทบทวนตัวเอง" (self-improvement / background review) ในการตั้งค่า ประหยัดเครดิตได้ราว 1 ใน 4
4. ให้ Claude สร้างโฟลเดอร์ของ Hermes ข้างโฟลเดอร์ repo (ในโฟลเดอร์ repo):

       git fetch origin
       git worktree add ..\hand-measure-hermes hermes/review

   โฟลเดอร์นี้ไม่มี `scans\` ตั้งใจไว้ อย่าคัดลอกไฟล์สแกนเข้าไป (Hermes ส่งไฟล์ที่อ่านไปให้ AI ภายนอก)
5. ใน Hermes: New project → Add folder → เลือกโฟลเดอร์ `hand-measure-hermes` → ในแถบซ้ายเลือก branch `hermes/review`
   แล้วกด + เพื่อเปิด session ในโฟลเดอร์นั้น

ใช้งาน: ก่อนสั่ง Hermes ให้ `git pull` ในโฟลเดอร์ของ Hermes, หลัง Hermes ทำเสร็จให้ Claude ตรวจผลแล้ว push branch
`hermes/review` (เมื่อเจ้าของตกลง) · รีวิว: บอก Hermes ให้อ่าน `docs/agents/hermes-review.md` · ชุด bot วางแผน: `planning/AGENTS.md`
