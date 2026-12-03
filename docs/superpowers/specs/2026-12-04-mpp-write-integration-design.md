# MPP Write Integration — Design (ฉบับร่าง)

วันที่: 2026-12-04
สถานะ: รออนุมัติ

## บริบทและเป้าหมาย

MPP (`https://mpp.sbpac.go.th`) เป็นที่ที่งานของบัณฑิตอาสาต้องถูกลงบันทึก. ปัจจุบัน planner เป็นเพียงหน้าปฏิทินที่แสดงข้อมูล MPP แบบอ่านอย่างเดียว. เป้าหมายคือให้ planner เป็นหน้าฟอร์มหลัก: เพิ่มงานใน planner แล้วระบบสร้างภารกิจใน MPP ให้ตรงกัน พร้อมบอกสถานะว่าส่งสำเร็จหรือไม่

ความสำเร็จวัดจาก: เจ้าของเพิ่มงานหนึ่งครั้งใน planner แล้วเห็นภารกิจนั้นในหน้า MPP จริง โดยไม่ต้องกรอกฟอร์ม MPP ซ้ำ

## ข้อเท็จจริงที่ตรวจแล้ว

- MPP ไม่มี CORS และไม่มี public API. ต้องมี relay ฝั่ง server
- Worker บน Cloudflare ต่อ MPP ได้จริง: login สำเร็จ, `mission1_list` ตอบ HTTP 200, จำนวนตรงกับ sync ในเครื่อง (สไปก์ `mpp-reach-probe`)
- การเพิ่มภารกิจต้อง `GET` หน้าฟอร์มก่อนเพื่อเอา hidden `token`, แล้ว `POST` แบบ `multipart/form-data`
- `yr_bg` ส่งเป็น ค.ศ. (2027 = 2570) ทั้งใน list และ add form
- ฟิลด์บังคับต่างกันตามประเภท (1–6), ฟิลด์บรรยายมีตั้งแต่ 4 ถึง 15 ตัวต่อประเภท
- planner เก็บงานไว้แค่ 4 ฟิลด์: `project` (ข้อความ), `date`, `timeStart`, `timeEnd`, `slot`
- Firestore rules อนุญาตเฉพาะ collection `tasks`, `holidays`, `workdays` และเฉพาะ uid เจ้าของ

## ทางเลือกที่พิจารณา

**A. เพิ่มส่วน MPP ในฟอร์มงานของ planner (แนะนำ).** ฟอร์มเดิม + ส่วนพับได้ "รายละเอียด MPP" แสดงเมื่อติ๊ก "บันทึกเข้า MPP ด้วย". ค่าที่ซ้ำทุกงาน (จังหวัด/ตำบล/หมู่บ้าน/ผู้รับรอง/หน่วยงาน) เก็บเป็นโปรไฟล์ครั้งเดียว
**B. วิซาร์ดแยก "ส่งเข้า MPP" หลังสร้างงาน.** ฟอร์มเพิ่มงานเร็วเหมือนเดิม แต่ต้องเปิดหน้าสองชั้น และต้องเก็บ draft ระหว่างกลาง
**C. บอทอ่าน planner แล้วเดาฟิลด์ให้เอง.** ฟิลด์บรรยาย (ปัญหา, วัตถุประสงค์, ผลการดำเนินงาน) เดาไม่ได้ และการเดาแล้วส่งเข้าสู่ระบบราชการเป็นความเสี่ยง

เลือก A เพราะผู้ใช้กรอกงานที่ตัวเองทำอยู่แล้ว และบังคับให้เห็นว่ากำลังส่งอะไรเข้า MPP ก่อนกดบันทึก

## สถาปัตยกรรม

```
Planner (GitHub Pages, static)
   │  Firebase ID token
   ▼
Cloudflare Worker  mpp-relay
   │  MPP_USER / MPP_PASS (secrets)
   ▼
mpp.sbpac.go.th
```

- Worker ใหม่ `mpp-relay` แยกจากสไปก์, source อยู่ใน repo ที่ `cloudflare/mpp-relay/`, deploy ด้วย `wrangler deploy`
- credentials อยู่ใน Worker secrets เท่านั้น ไม่อยู่ใน browser, Firestore, หรือ git
- relay มี auth ของตัวเอง: ตรวจ Firebase ID token (RS256, JWKS ของ Google), ตรวจ `aud`, `iss`, และ uid ต้องตรง allowlist ใน secret

### API ของ relay

```
POST /missions            Authorization: Bearer <Firebase ID token>
body: { type: 1..6, entries: Array<[string, string]> }
→ { status: "success" | "time_out" | "dup_snd" | "duplc" | "error",
    message?, mppId? }

GET  /reference/:kind?...   (proxy อ่าน dropdown จาก api_core)
→ JSON array
```

- `POST /missions`: Worker login → `GET /mission/mission<N>_add` → ดึง `token` → ประกอบ multipart → `POST /api/mission/mission<N>_add` → คืน `status` ตามที่ MPP ตอบ (planner คำนวณ `yr_bg` เองจากวันที่ของงาน จึงไม่ส่ง `yr` แยก)
- หลังสำเร็จ Worker ดึง list ตามวันที่และหัวข้อเพื่อหา `id`; ถ้าไม่พบ คืน status เฉย ๆ ไม่ถือว่าล้มเหลว
- CORS: allow เฉพาะ origin `https://jeffinz.github.io` (เบราว์เซอร์ส่ง Origin โดยไม่มี path จึงครอบ `/mpp-planner/` อยู่แล้ว) และ `http://localhost:4173` พร้อม header `Authorization`, `Content-Type`

## โครงสร้างข้อมูล

`tasks/{id}` เพิ่มฟิลด์ (ไม่แตะฟิลด์เดิม):

```js
mpp: {
  type: 4,
  status: "sending" | "sent" | "error" | "needs_check",
  mppId?: "...",
  sentAt?: Timestamp,
  message?: "ข้อความจาก MPP หรือ network"
}
```

collection ใหม่ `mppProfile` เอกสารเดียว `default`:

```js
{
  provinceId, districtId, tambonId, mcode,
  supervisorName, supervisorPstn,
  typeOrgId, orgId
}
```

- แก้ไขผ่านหน้าตั้งค่าในปุ่ม "จัดการข้อมูล" ที่มีอยู่ ไม่ต้องเพิ่มหน้าจอใหม่
- ถ้ายังไม่มีโปรไฟล์ ฟอร์มงานซ่อนส่วน MPP และลิงก์ไปหน้าตั้งค่า
- `yr_bg` ไม่เก็บในโปรไฟล์ คำนวณจากวันที่ของงานทุกครั้ง

ต้องแก้ `firestore.rules`: เพิ่ม `"mppProfile"` ใน allowlist เดิม (ยัง owner-only)

## การแมปฟิลด์

ฟิลด์บังคับดึงมาจาก validator ของหน้าฟอร์มแต่ละประเภท (`js_script/mission/mission<N>_add.js`) เมื่อ 2026-12-04:

| ประเภท | ฟิลด์บังคับ (นอกจาก yr_bg/date_work/time_b/time_e/จังหวัด/อำเภอ/ตำบล/หมู่บ้าน/ผู้รับรอง) |
| --- | --- |
| 1 วิเคราะห์เชิงพื้นที่ | `topic`, `type_cnflct_id`, `cnflct_decs`, `type_cnflct_lv_id`, `type_cnflct_lv_decs`, `cnflct_axs[]` (≥1), `type_manage_id`, และตารางผู้มีส่วนได้ส่วนเสีย (เพิ่มแถวได้ ต้องกรอกทุกแถว) |
| 2 สื่อสาร | `topic`, `num_prtcpnt`, `rslt_act` |
| 3 ประสานความร่วมมือ | `topic`, `type_vlntr_id`, `type_cprtn_id`, `rslt_act` |
| 4 สนับสนุน ศอ.ต. | `type_org_id`, `prjct_name`, `obj_prjct`, `msn_vlntr`, `rslt_act`, `num_prtcpnt` |
| 5 จิตอาสา | `type_vlntr_id`, `type_org_id`, `act_name`, `obj_prjct`, `place`, `rslt_act` |
| 6 ของดีพื้นที่ | `type_org_id`, `topic`, `detail` |

หมายเหตุ:
- ทุกประเภทต้องมี `yr_bg`, `date_work`, `time_b`, `time_e`, `province_id`, `district_id`, `tambon_id`, `mcode`, `spvr_name`, `spvr_pstn`
- ไฟล์แนบ: ประเภท 1 รับ PDF, ประเภท 6 รับ mp4/mov/avi, ประเภท 2–5 รับรูปภาพ — ไม่บังคับใน validator (ยกเว้นเงื่อนไขที่ซ่อนอยู่ ต้องยืนยันด้วยการทดสอบจริง)
- ประเภท 1 มีฟิลด์ตามเงื่อนไข (`cnflct_othr` เมื่อเลือก "อื่น ๆ", แถว `stkhldr[...]`)

| มาจากไหน | ฟิลด์ MPP |
| --- | --- |
| ฟอร์มงาน | `date_work`, `time_b`, `time_e`, ชื่อเรื่องตามประเภท (`topic` / `prjct_name` / `act_name`) จาก `project` |
| โปรไฟล์ | `province_id`, `district_id`, `tambon_id`, `mcode`, `spvr_name`, `spvr_pstn`, `type_org_id`, `type_org_list_id`, `type_psn` |
| คำนวณจากวันที่งาน | `yr_bg` (ปีงบประมาณไทย ต.ค.–ก.ย. แปลงเป็น ค.ศ.) |
| ส่วน MPP ต่อประเภท | ฟิลด์บรรยายและตัวเลือกที่เหลือตามตาราง |

ทุกฟิลด์บังคับของประเภทที่เลือกต้องอยู่ในฟอร์มก่อนกดบันทึก. ฟิลด์ที่ MPP ไม่บังคับและ planner ไม่มี จะไม่ส่ง

`topic` เป็นข้อความอิสระ: validator ตรวจแค่ไม่ว่าง และ `api_core/list_topic` เป็นเพียง autocomplete ไม่ใช่ข้อบังคับ

## ลำดับการทำงานและความล้มเหลว

1. ผู้ใช้กรอกงาน + ส่วน MPP แล้วกดบันทึก
2. บันทึกงานลง Firestore ก่อนเป็นแหล่งความจริง (งานต้องไม่หายแม้ส่ง MPP ล้มเหลว)
3. ถ้าติ๊กส่ง MPP: ตั้ง `mpp.status = "sending"` แล้วเรียก relay
4. `success` → `sent` + `mppId` ถ้าหาได้; `time_out`/network/HTTP error → `error`
5. `dup_snd`/`duplc` → `needs_check` พร้อมข้อความ "MPP แจ้งว่าอาจมีรายการซ้ำ ให้ตรวจใน MPP ก่อนส่งใหม่" — ยังไม่รู้ความหมายแน่ชัด จึงไม่เดาว่าสำเร็จหรือล้มเหลว
6. ปุ่ม "ลองส่งใหม่" ในฟอร์มงาน เรียกซ้ำได้
7. ไม่มี retry อัตโนมัติเบื้องหลัง — ผู้ใช้ต้องเห็นและตัดสินใจเอง

## UI

ใน task modal เพิ่ม checkbox "บันทึกเข้า MPP ด้วย" (ค่าเริ่มต้นตามโปรไฟล์) แล้วแสดงส่วน:

```
[✓] บันทึกเข้า MPP ด้วย
    ประเภทภารกิจ      [สนับสนุน ศอ.ต. ▾]
    จังหวัด/อำเภอ/ตำบล [โปรไฟล์: ปัตตานี / เมือง / สะบารัง]
    หัวข้อ/รายละเอียด  (ดึงจากช่องรายละเอียดงาน)
    วัตถุประสงค์       [____________]
    ผลการดำเนินงาน     [____________]
    ...
```

งานที่ส่งแล้วแสดงป้ายสีข้างชื่อในปฏิทิน: กำลังส่ง / ส่งแล้ว / ต้องตรวจสอบ / ล้มเหลว (กดดูข้อความได้)

## สิ่งที่ไม่อยู่ในขอบเขต (รอบแรก)

- แก้ไข/ลบภารกิจใน MPP ตามการแก้ไข/ลบใน planner (ทางเดียว: สร้างเท่านั้น)
- อัปโหลดไฟล์แนบ (PDF/ภาพ/วิดีโอ)
- ซิงก์กลับ: ถ้ามีคนแก้ใน MPP ภายหลัง planner จะไม่ตาม
- หลายผู้ใช้ / หลายบัญชี MPP
- ตั้งวันหยุดใน MPP, self-development, ภารกิจที่ MPP สร้างเอง

## ความเสี่ยงและสิ่งที่ยังไม่รู้

- **รูปแบบ `date_work` ที่ MPP รับ** — ยังไม่ยืนยัน (datepicker ฝั่ง MPP เป็นภาษาไทย/พ.ศ.). ต้องทดสอบด้วยภารกิจจริง 1 รายการก่อนเปิดใช้จริง; เริ่มจาก `dd/mm/yyyy` (พ.ศ.) แล้ว fallback ISO
- `token` ในหน้า add อาจหมดอายุเร็ว ต้องดึงใหม่ทุกครั้ง (relay ทำอยู่แล้ว)
- ไม่รู้ว่า `*_add` คืน `id` หรือไม่; ถ้าไม่คืน การผูก `mppId` ต้องจับคู่จาก list ตามวันที่+หัวข้อ ซึ่งอาจกำกวม
- MPP อาจบล็อก IP ของ Cloudflare ในอนาคต (สไปก์ยังผ่าน)
- การส่งข้อมูลอัตโนมัติเข้าสู่ระบบราชการ: ต้องเป็นการกดยืนยันของผู้ใช้ทุกครั้ง ห้ามส่งเบื้องหลัง
- ฟิลด์บังคับฝั่ง server อาจมากกว่าที่ validator ฝั่ง client ตรวจ (ยังไม่ทดสอบเขียนจริง)

## แผนทดสอบ

- unit: ฟังก์ชันแมป task+profile → form fields ต่อประเภท; ตรวจว่าฟิลด์บังคับครบก่อนส่ง
- unit (Worker): ทดสอบด้วย `node --test` โดย mock `fetch` (login, add page, add, list) — ครอบ time_out, dup_snd, token หมดอายุ
- e2e: Playwright intercept `**/missions` — สำเร็จ, ล้มเหลว, ไม่ติ๊กส่ง; ตรวจว่างานยังอยู่แม้ส่งล้มเหลว
- live acceptance: เจ้าของสร้างภารกิจจริง 1 รายการผ่าน planner แล้วตรวจในหน้า MPP ด้วยตัวเอง

## การตัดสินใจที่ถือเป็นข้อสรุปของผม (แก้ได้)

- ทางเลือก A: ฟิลด์ MPP อยู่ในฟอร์มงาน
- โปรไฟล์แก้ผ่านหน้าตั้งค่าเดิม ไม่สร้างหน้าจอใหม่
- `yr_bg` คำนวณจากวันที่งาน
- `dup_snd`/`duplc` ถือเป็น "ต้องตรวจสอบ" ไม่ถือว่าสำเร็จหรือล้มเหลว
- `topic` เป็นข้อความอิสระ
- ติ๊กส่ง MPP เปิดเป็นค่าเริ่มต้นเมื่อมีโปรไฟล์ครบ

## คำถามที่ต้องตัดสินใจ

1. ~~**ขอบเขตรอบแรก:**~~ ตัดสินแล้ว: ทุกประเภท 1–6
2. ~~**การทดสอบเขียนจริง:**~~ ตัดสินแล้ว: อนุญาตสร้างภารกิจทดสอบ 1 รายการด้วยบัญชีจริง ตั้งชื่อให้จำง่าย ("ทดสอบระบบ planner — ลบได้") ลบผ่านหน้า MPP เองเมื่อเสร็จ
3. ~~**ที่อยู่ production:**~~ ตัดสินแล้ว: `https://jeffinz.github.io/mpp-planner/` (origin ที่ใส่ใน CORS) พร้อม `http://localhost:4173` สำหรับเครื่อง
