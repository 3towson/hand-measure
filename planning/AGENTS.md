# AGENTS.md: กระบวนการทำงานของ bot ชุดทำ Product Backlog

> สำหรับ Hermes (ใช้ API ของอาจารย์) · ผลลัพธ์สุดท้าย: `planning/out/Product Backlog.xlsx` สำหรับพรีเซนต์ให้
> Project Manager / Scrum Master · ทำซ้ำได้ทุก sprint
> ข้อห้ามรวมของ repo (ห้ามเปิดรูปมือ ห้ามใส่คีย์ ฯลฯ) อยู่ใน `AGENTS.md` ที่รากของ repo และใช้กับ bot ทุกตัวด้วย

## bot ทั้ง 8 ตัว

| ลำดับ | bot (SOUL.md) | หน้าที่ | อ่าน | เขียน | โมเดล |
|---|---|---|---|---|---|
| 1 | `bots/01-feasibility` | ตรวจความเป็นไปได้ของไอเดีย, ขอบเขต MVP | BRIEF | `out/01-feasibility.md` | GLM 5.3 Flash |
| 2 | `bots/02-users` | persona, เส้นทางผู้ใช้, user story ดิบ | BRIEF, 01 | `out/02-users.md` | GLM 5.3 Flash |
| 3 | `bots/03-bmc` | Business Model Canvas | BRIEF, 01, 02 | `out/03-bmc.md` | GLM 5.3 Flash |
| 4 | `bots/04-tech-cost` | เทคโนโลยี ความยาก ค่าใช้จ่าย | BRIEF, 02, PLAN-TH บางส่วน | `out/04-tech-cost.md`, `out/04-costs.csv` | DeepSeek V4.1 Flash |
| 5 | `bots/05-risk-privacy` | ความเสี่ยง, PDPA | BRIEF, 02, 04 | `out/05-risks.md`, `out/05-risks.csv` | GLM 5.3 Flash |
| 6 | `bots/06-product-backlog` | รวมทุกอย่างเป็น backlog จัดลำดับ | BRIEF, 01–05, PLAN-TH | `out/backlog.csv`, `out/06-backlog-notes.md` | GPT-6 Luna |
| 7 | `bots/07-qa` | เกณฑ์รับงาน, Definition of Done | BRIEF, backlog.csv | คอลัมน์ `acceptance_criteria`, `out/07-dod.md` | GLM 5.3 Flash |
| 8 | `bots/08-sprint-planner` | แบ่ง sprint ตามกำลังทีม | BRIEF, backlog.csv | คอลัมน์ `sprint`, `out/sprint-plan.csv`, `out/08-sprint-notes.md` | DeepSeek V4.1 Flash |

bot 4 ตัวที่อาจารย์กำหนดคือลำดับ 1 (ความเป็นไปได้), 3 (BMC), 4 (เทคโนโลยีและค่าใช้จ่าย) และ 6 (Product Backlog)
ส่วนลำดับ 2, 5, 7, 8 เพิ่มเพื่อให้ backlog มีที่มาจากผู้ใช้จริง ครอบคลุม PDPA ตรวจได้ และแบ่งเป็น sprint ได้

ทุก path ในไฟล์นี้และใน SOUL.md นับจากรากของ repo (โฟลเดอร์ที่มี `planning/`, `docs/`, `web/`)

## ขั้นตอน

1. **เตรียม**: แก้ `planning/BRIEF.md` ให้ตรงกับสถานะล่าสุด (ทีม, งานที่เสร็จ, ข้อจำกัด, เรื่องที่ยังไม่รู้)
2. **รัน bot ตามลำดับ 1 → 8** ทีละตัว ตัวละ 1 session เลือกโมเดลตามตาราง ข้อความสั่งงาน:

       ทำงานตาม planning/bots/<ชื่อ bot>/SOUL.md ในฐานะ bot ตัวนั้น และทำตาม planning/AGENTS.md

   ถ้าใช้แท็บ BOTS ของ Hermes: สร้าง bot 8 ตัว ใส่เนื้อหา SOUL.md ของแต่ละตัวและตั้งโมเดลตามตาราง แล้วสั่งว่า "เริ่มงาน"
3. **ตรวจทุกขั้น** (คนในทีมดูเอง ไม่เสียเครดิต): เปิดไฟล์ที่ bot เพิ่งเขียน ถ้าผิดหรือขาด ให้สั่ง bot ตัวเดิมแก้ใน session เดิม
   อย่ารันตัวถัดไปบนผลที่ผิด
4. **สร้างไฟล์ Excel**: `python planning/make_backlog_xlsx.py` (ต้องมี `pip install openpyxl`) ได้
   `planning/out/Product Backlog.xlsx` มีชีต Summary, Backlog, Sprint Plan, BMC, Feasibility, Tech & Cost, Risks, DoD
5. **บันทึก**: commit โฟลเดอร์ `planning/out/` ใน branch ของ Hermes (`hermes/review` หรือ `hermes/planning`) ห้าม commit ลง main เอง
   เจ้าของ repo เป็นคนตัดสินว่าจะรวมเข้า main

## ทุก sprint (ไม่ต้องรันใหม่ทั้งหมด)

- ก่อน Sprint Planning: แก้ BRIEF (งานที่เสร็จ, สิ่งที่เปลี่ยน) แล้วรันเฉพาะ 6 → 7 → 8 และสร้าง Excel ใหม่
- รัน 1–5 ใหม่เฉพาะเมื่อไอเดีย กลุ่มผู้ใช้ หรือเทคโนโลยีเปลี่ยนมาก
- ตอน 6 รันซ้ำ: ให้ใช้ `out/backlog.csv` เดิมเป็นฐาน คง id เดิมของงานเดิม แก้ status ตามจริง และเพิ่มงานใหม่ต่อท้าย

## กติกาที่ bot ทุกตัวต้องทำตาม

- อ่านเฉพาะไฟล์ในช่อง "อ่าน" ของตัวเอง เขียนเฉพาะไฟล์ในช่อง "เขียน" ของตัวเอง
- เขียนเนื้อหาเป็นภาษาไทย ชื่อคอลัมน์ CSV เป็นภาษาอังกฤษตามที่ SOUL.md กำหนดตรงตัว (สคริปต์ Excel อ่านชื่อเหล่านี้)
- CSV เป็น UTF-8 อ่านและเขียนด้วยตัวอ่าน/ตัวเขียน CSV จริง
- ข้อมูลที่ไม่รู้ให้ตั้งเป็นสมมติฐานและเขียนกำกับว่า (สมมติฐาน) ห้ามแต่งตัวเลขหรือแหล่งอ้างอิง
- ห้ามเปิดไฟล์รูปภาพ ห้ามอ่าน `scans/`, `ipa/`, `ios/HandMeasure/Engine/engine.html`, `web/vendor/`
- 1 bot ต่อ 1 session จบงานแล้วหยุด ไม่วนลองซ้ำ ถ้าคำสั่งพังสองครั้ง ให้เขียนว่าพังตรงไหนแล้วหยุด

## เครดิต (ประมาณ 10 ดอลลาร์ต่อกลุ่ม)

รันครบ 8 ตัวหนึ่งรอบน่าจะใช้ราว 0.1–0.5 ดอลลาร์ ถ้าแต่ละตัวอ่านเฉพาะไฟล์ที่กำหนด ตัวที่แพงสุดคือ 6 (GPT-6 Luna)
เพราะอ่านผลของทุกตัว ราคาของแต่ละโมเดลอยู่ใน `docs/agents/hermes-review.md`
