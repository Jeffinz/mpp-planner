# Work Planner

ระบบจัดการตารางงานประจำเดือน ทำงานบนเว็บเบราว์เซอร์ เก็บข้อมูลใน Firebase Firestore และซิงค์แบบเรียลไทม์
การเพิ่มงานคือการสร้างภารกิจ MPP: ฟอร์มเพิ่มงานเป็นฟอร์มภารกิจของ MPP เอง

## โครงสร้างโปรเจ็ค

```
mpp-planner/
├── index.html              หน้าหลัก โครงสร้าง UI และ modal
├── css/style.css           สไตล์ทั้งหมด
├── js/
│   ├── app.js              ตรรกะหน้าปฏิทิน งาน วันหยุด และการส่งเข้า MPP
│   ├── firebase-config.js  ค่า config ของ Firebase
│   ├── mpp-relay-config.js URL ของ relay Worker
│   └── domain/             กฎที่ไม่แตะ DOM/Firestore: calendar, mpp-form (schema ภารกิจ), mpp, mpp-relay-client
├── cloudflare/mpp-relay/   Worker ที่ถือ session MPP และตรวจ Firebase ID token
├── scripts/                check, backup, mpp-sync, test-rules, test-e2e
├── tests/                  unit (node --test), rules (emulator), e2e (Playwright)
├── docs/                   mpp-api.md (สรุป API ของ MPP) และ superpowers/ (spec, plan)
├── firestore.rules         rules ที่เปิดเฉพาะ uid เจ้าของ
└── gotchas.md              กับดักและข้อตัดสินใจ อ่านก่อนแก้โค้ด
```

## การใช้งาน

- เลือกเดือนและปีด้วยปุ่มลูกศรหรือ dropdown
- กด **เพิ่มงานใหม่** หรือกดช่อง "+ ว่าง" บนปฏิทิน เพื่อเพิ่มงาน
- ฟอร์มเพิ่มงานคือฟอร์มภารกิจ MPP: เลือกประเภทภารกิจ กรอกจังหวัด/อำเภอ/ตำบล/หมู่บ้าน
  ผู้รับรองและตำแหน่ง ประเภทหน่วยงานและรายการหน่วยงาน แล้วกรอกฟิลด์ของประเภทนั้น
  ทุกฟิลด์กรอกแยกในแต่ละงาน ไม่มีโปรไฟล์ที่ใช้ร่วมกัน
- กดบันทึก = บันทึกงานลง Firestore แล้วส่งเข้า MPP ทันทีในครั้งเดียว ไม่มีปุ่มส่งแยก
- สถานะการส่งแสดงใต้งาน: ส่งแล้ว / ส่งแล้วแต่ต้องตรวจสอบ / กำลังส่ง / ผิดพลาด / ไม่พบภารกิจนี้ใน MPP
  งานที่ส่งแล้วไม่ถูกส่งซ้ำเมื่อแก้ไข งานที่ผิดพลาดให้กดบันทึกอีกครั้งเพื่อลองใหม่
- งานที่ส่งเข้า MPP แล้วและมี id ของ MPP: กดบันทึกหลังแก้ = แก้ภารกิจใน MPP ด้วย; ประเภทภารกิจล็อก
  เปลี่ยนได้ด้วยการลบแล้วสร้างใหม่ งานที่ส่งก่อนมีการเก็บ id แก้ได้เฉพาะใน planner
- ส่วน **ไฟล์แนบ** ท้ายฟอร์ม: ประเภท 1 PDF 1 ไฟล์, 2–5 รูปไม่เกิน 2 ไฟล์, 6 วิดีโอ 1 ไฟล์ ส่งไป MPP ตอนสร้าง
  หรือตอนแก้ภารกิจประเภท 2–5 ที่ยังไม่มีไฟล์ ไฟล์ที่ MPP มีแล้วแสดงจาก URL ของ MPP และเพิ่ม/แทน/ลบไม่ได้
- ช่วงเวลามีสามแบบ: เช้า (08:30–12:00), บ่าย (13:00–16:30), ทั้งวัน (08:30–16:30) เมื่อเปลี่ยนช่วงเวลา ระบบจะเติมเวลาเริ่มและจบให้อัตโนมัติ ปรับแก้ได้
- กดที่งานเพื่อแก้ไขหรือลบ การแก้และการลบไปถึงภารกิจใน MPP ด้วย; การลบถามยืนยันพร้อมชื่องานและประเภทก่อนทุกครั้ง
  ถ้า MPP ลบไม่สำเร็จ งานยังอยู่ใน planner
- กดตัวเลขวันที่เพื่อตั้งหรือยกเลิกวันหยุดพิเศษ วันเสาร์และอาทิตย์เป็นวันหยุดอยู่แล้ว
  วันหยุดวันธรรมดาที่ตั้งจะถูกเพิ่มใน MPP ด้วย และเก็บ id ของ MPP ไว้; การยกเลิกถามยืนยันแล้วลบใน MPP ก่อน
  ถ้า MPP ลบไม่สำเร็จ วันหยุดยังอยู่ วันทำงานของวันเสาร์อาทิตย์ไม่ถูกส่งไป MPP
- ปุ่ม **วันหยุด** เปิดรายการวันหยุดของเดือนที่แสดงอยู่ พร้อมสถานะกับ MPP (อยู่ใน MPP แล้ว / ต้องตรวจ / ส่งไม่สำเร็จ / จาก MPP)
- ปุ่ม **จัดการข้อมูล** ลบงานทั้งหมด (วันหยุดจะไม่ถูกลบ)
- แถวที่ขึ้นต้นด้วย **MPP** คือภารกิจ วันหยุด และการพัฒนาตนเองที่ซิงค์มาจาก MPP แบบอ่านอย่างเดียว กดแก้ไม่ได้และไม่บล็อกการเพิ่มงาน

## การตั้งค่า

1. แก้ `js/firebase-config.js` ให้เป็นค่าของโปรเจ็ค Firebase ของคุณ
2. ใน Firebase console เปิดใช้งาน Cloud Firestore และสร้าง collection ชื่อ `tasks`, `holidays` และ `workdays` (สร้างอัตโนมัติเมื่อบันทึกข้อมูลครั้งแรก)
3. เปิด Firebase Authentication แบบ Google แล้ว deploy rules ด้วย `npx firebase deploy --only firestore:rules --project <project>`
4. Deploy relay Worker ใน `cloudflare/mpp-relay/` ด้วย `npx wrangler deploy` และตั้ง secrets
   `PROJECT_ID`, `ALLOWED_UID`, `MPP_USER`, `MPP_PASS` ด้วย `npx wrangler secret put <ชื่อ>`
   URL ของ Worker อยู่ใน `js/mpp-relay-config.js`

## การรันในเครื่อง

โมดูล JavaScript ต้องรันผ่าน HTTP server เปิดไฟล์โดยตรง (`file://`) จะไม่ทำงาน

```bash
npm install
npx http-server -p 4173 -s -c-1
```

แล้วเปิด `http://localhost:4173` (`-c-1` ปิด cache ไม่ให้เบราว์เซอร์ใช้ JS เวอร์ชันเก่า)

## การพัฒนา

- `npm run check` รัน lint, unit test (รวมเทสต์ของ relay Worker), rules test และ e2e ต้องผ่านก่อน commit
- `npm run backup` ดึงข้อมูลทุก collection เก็บเป็น JSON ใน `backups/` (ไม่เข้า git) ควรรันก่อนแก้ Security Rules หรือโครงสร้างข้อมูล
- `npm run mpp:sync` ดึงภารกิจและวันหยุดจาก MPP แบบอ่านอย่างเดียว เขียน `mpp-data.json` ที่รากโปรเจ็ค (ไม่เข้า git เพราะมีชื่อบุคคลจริง) ให้ planner อ่าน และเก็บสำเนาไว้ที่ `backups/mpp/` ต้องมี `MPP_USER` และ `MPP_PASS` ใน environment — สรุป API อยู่ที่ `docs/mpp-api.md`
- กฎของปฏิทินอยู่ใน `js/domain/` และไม่แตะ DOM หรือ Firestore จึงทดสอบได้ด้วย `node --test`

## ข้อควรทราบด้านความปลอดภัย

แอปต้องเข้าสู่ระบบด้วยบัญชี Google และ Firestore rules เปิดเฉพาะ collection `tasks`, `holidays`,
`workdays` ของ uid เจ้าของ (`fwFVnL8H3Fg0oxPsAaQvrtyFvPh2`) — ไม่มี collection โปรไฟล์

รหัสผ่าน MPP ไม่เคยอยู่ในเบราว์เซอร์หรือในไฟล์: เก็บเป็น secret ของ Worker เท่านั้น
ด่านที่กันจริงของ Worker คือ Firebase ID token: ตรวจลายเซ็นกับ JWKS ของ Google, ตรวจ `aud`/`iss`
และเทียบ uid กับ allowlist — request ที่ไม่มี token หรือ token ของ uid อื่นถูกปฏิเสธที่นั่น
origin (`https://jeffinz.github.io` และ `http://localhost:4173`) เป็นเพียง CORS hygiene ของเบราว์เซอร์
ไม่ใช่การยืนยันตัวตน: request ที่ไม่ส่ง header `Origin` (เช่น curl) ผ่าน origin check ได้
แต่ยังต้องมี token ที่ผ่านการตรวจเสมอ การส่งภารกิจเกิดเมื่อผู้ใช้กดบันทึกเท่านั้น

## สถานะและแผน

ใช้งานจริง: ปฏิทิน งาน วันหยุด และการสร้างภารกิจ MPP จากฟอร์มของ planner (ทางเดียว)
งานถัดไป (แก้/ลบ/แนบไฟล์/นำเข้า/วันหยุด/การพัฒนาตนเอง) อยู่ใน
`docs/superpowers/specs/2026-12-05-mpp-sync-and-redesign-design.md` ยังไม่เริ่มทำ
การเขียนใหม่ด้วย React ถูกยกเลิก (2026-12-13) แอปนี้คือ vanilla ES modules ต่อไป

`mpp-data.json` ถูก gitignore จึงไม่อยู่บน GitHub Pages: แถว **MPP** แบบอ่านอย่างเดียวเห็นเฉพาะตอนรันในเครื่อง
หลัง `npm run mpp:sync`
